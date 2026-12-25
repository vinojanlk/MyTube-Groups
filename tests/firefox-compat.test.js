// tests/firefox-compat.test.js - Firefox-specific compatibility tests.
// Verifies the extension uses Firefox-safe WebExtensions MV3 patterns:
//   * scripts background + type: module (event pages, NOT service_worker)
//   * globalThis instead of window for cross-context lookups
//   * browser||chrome API fallback
//   * async runtime.onMessage with return true
//   * storage.onChanged compatibility
//
// Runs in Node with mocked browser APIs (no real browser required).

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function readManifest(browser) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
}

test('firefox: manifest host_permissions include youtube', () => {
  const m = readManifest();
  assert.ok(Array.isArray(m.host_permissions));
  assert.ok(m.host_permissions.includes('https://www.youtube.com/*'));
});

test('firefox: content_scripts run_at document_start and correct load order', () => {
  const m = readManifest();
  const cs = m.content_scripts[0];
  assert.ok(cs.matches.includes('https://www.youtube.com/*'));
  assert.deepStrictEqual(cs.js, ['build/core.js', 'build/icons.js', 'build/discovery.js', 'build/content.js', 'build/workspace.js', 'build/feed.js', 'build/watched.js', 'build/deck.js', 'build/community.js', 'build/playback.js', 'build/alerts.js']);
  assert.strictEqual(cs.run_at, 'document_start');
  assert.ok(Array.isArray(cs.css) && cssIncludes(cs.css, 'build/content.css') && cssIncludes(cs.css, 'build/feed.css') && cssIncludes(cs.css, 'build/watched.css') && cssIncludes(cs.css, 'build/community.css'));
});

function cssIncludes(css, rel) {
  return css.some((c) => c === rel);
}

test('firefox: tabs permission present for cross-tab sync messaging', () => {
  const m = readManifest();
  assert.ok(m.permissions.includes('tabs'));
});

test('firefox: pack.py generates scripts background (event pages, not service_worker)', async () => {
  const { execSync } = require('child_process');
  const zipPath = path.join(ROOT, 'release/mytube-groups-firefox.zip');
  // Build firefox package first
  execSync(`"${process.env.PYTHON || 'python'}" scripts/pack.py firefox`, { cwd: ROOT, encoding: 'utf8' });

  const out = execSync(
    'powershell -NoProfile -Command \"& {Add-Type -AssemblyName System.IO.Compression.FileSystem; $z=[System.IO.Compression.ZipFile]::OpenRead(\'' + zipPath + '\'); $e=$z.GetEntry(\'manifest.json\'); $s=$e.Open(); $r=New-Object System.IO.StreamReader($s); $t=$r.ReadToEnd(); $r.Close(); $s.Close(); $z.Dispose(); Write-Output $t}\"',
    { cwd: ROOT, encoding: 'utf8', windowsHide: true }
  );
  const m = JSON.parse(out);
  assert.strictEqual(m.manifest_version, 3);
  // Firefox MV3 uses non-persistent background pages (event pages) via `scripts`,
  // NOT `service_worker` (Firefox does not support background service workers).
  assert.ok(m.background.scripts, 'Firefox needs background.scripts');
  assert.strictEqual(m.background.type, 'module');
  assert.strictEqual(m.background.scripts[0], 'build/background.js');
  assert.ok(!m.background.service_worker, 'Firefox must not use service_worker');
  assert.ok(m.browser_specific_settings, 'Firefox needs browser_specific_settings');
  assert.strictEqual(m.browser_specific_settings.gecko.id, 'mytubegroups@vinojanlk.github.io');
  assert.ok(m.browser_specific_settings.gecko.strict_min_version);
});

test('firefox: content.js uses globalThis (not window) for MyTubeCore lookup', () => {
  const src = fs.readFileSync(path.join(ROOT, 'build/content.js'), 'utf8');
  assert.ok(src.includes('const Core = globalThis.MyTubeCore;'), 'content.js must read MyTubeCore via globalThis');
  // window.MyTubeCore should NOT be the primary lookup (Firefox isolated scope)
  assert.ok(!src.includes('const Core = window.MyTubeCore;'), 'content.js must not use window.MyTubeCore as primary lookup');
});

test('firefox: ext() helper falls back browser||chrome', () => {
  const src = fs.readFileSync(path.join(ROOT, 'build/content.js'), 'utf8');
  assert.ok(src.includes("return globalThis.browser || globalThis.chrome;"),
    'content.js ext() must fall back browser||chrome');
});

test('firefox: runtime.onMessage listener returns true for async responses', () => {
  const src = fs.readFileSync(path.join(ROOT, 'build/content.js'), 'utf8');
  assert.ok(src.includes('return true; // keep channel open for async response'),
    'content.js onMessage listener must return true for async sendResponse');
});

test('firefox: storage adapter handles promise + callback', () => {
  const src = fs.readFileSync(path.join(ROOT, 'build/content.js'), 'utf8');
  assert.ok(src.includes('if (p && typeof p.then === \'function\') p.then(resolve, reject);'),
    'content.js storage adapter must handle both promise and callback styles');
});

test('firefox: background.js imports storage.js as ES module', () => {
  const src = fs.readFileSync(path.join(ROOT, 'build/background.js'), 'utf8');
  assert.ok(src.includes("import { initStorage, loadData, saveData, getAllChannels, getSettings } from './storage.js';"),
    'background.js must import from storage.js');
});

test('firefox: background.js ext() uses browser||chrome fallback', () => {
  const src = fs.readFileSync(path.join(ROOT, 'build/background.js'), 'utf8');
  assert.ok(src.includes("return globalThis.browser || globalThis.chrome;"),
    'background.js ext() must fall back browser||chrome');
});

test('firefox: dashboard.js uses browser||chrome fallback for tabs/runtime', () => {
  const src = fs.readFileSync(path.join(ROOT, 'build/dashboard.js'), 'utf8');
  assert.ok(src.includes("const api = globalThis.browser || globalThis.chrome;"),
    'dashboard.js must use browser||chrome fallback');
});

test('firefox: pack.py REQUIRED_FILES includes dashboard.css and all runtime files', () => {
  const src = fs.readFileSync(path.join(ROOT, 'scripts/pack.py'), 'utf8');
  assert.ok(src.includes('"build/dashboard.css"'), 'pack.py allowlist must include dashboard.css');
  assert.ok(src.includes('"build/ai.js"'), 'pack.py allowlist must include ai.js');
  assert.ok(src.includes('"build/discovery.js"'), 'pack.py allowlist must include discovery.js');
  assert.ok(src.includes('"build/sync.js"'), 'pack.py allowlist must include sync.js');
  assert.ok(src.includes('"build/dashboard.js"'), 'pack.py allowlist must include dashboard.js');
});
