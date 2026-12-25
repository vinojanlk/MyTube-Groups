// tests/packaging.test.js - Automated validation of the built release packages.
// Runs against scripts/pack.py output: both ZIPs, per-browser manifests,
// entry allowlist and exclusion of proprietary / scratch / git metadata.

const assert = require('node:assert');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const REQUIRED = [
  'manifest.json',
  'dashboard.html',
  'build/core.js',
  'build/icons.js',
  'build/ai.js',
  'build/discovery.js',
  'build/storage.js',
  'build/sync.js',
  'build/dashboard.js',
  'build/dashboard.css',
  'build/content.js',
  'build/content.css',
  'build/workspace.js',
  'build/feed.js',
  'build/feed.css',
  'build/watched.js',
  'build/watched.css',
  'build/deck.js',
  'build/deck.css',
  'build/community.js',
  'build/community.css',
  'build/background.js',
  'build/backup.js',
  'build/snapshot.js',
  'build/playback.js',
  'build/alerts.js',
  'icons/icon_16.png',
  'icons/icon_32.png',
  'icons/icon_48.png',
  'icons/icon_128.png',
  'icons/icon_256.png',
  'popup/popup.html',
  'popup/popup.css',
  'popup/popup.js',
];

const FORBIDDEN_TOKENS = ['META-INF/', '.git/', '.zip', 'app.js', 'utf.js', 'ut.js', 'patreon'];

function zipNames(zipPath) {
  const JSZip = require('node:zlib');
  // Avoid adding a dependency: parse zip central directory with the OS zip tools.
  const out = execSync('powershell -NoProfile -Command \"& {Add-Type -AssemblyName System.IO.Compression.FileSystem; $a=[System.IO.Compression.ZipFile]::OpenRead(\'' + zipPath + '\'); $a.Entries | ForEach-Object { $_.FullName }; $a.Dispose()}\"', {
    cwd: ROOT,
    encoding: 'utf8',
    windowsHide: true,
  });
  return out.trim().split(/\r?\n/).filter(Boolean);
}

test('pack.py builds both ZIPs and pack-zip.ps1 delegates to it', () => {
  const ps = fs.readFileSync(path.join(ROOT, 'scripts/pack-zip.ps1'), 'utf8');
  assert.ok(ps.includes('pack.py'), 'PowerShell script must delegate to pack.py');
});

test('Chrome ZIP contains exactly the allowlisted files', () => {
  const names = zipNames(path.join(ROOT, 'release/mytube-groups-chrome.zip'));
  for (const rel of REQUIRED) assert.ok(names.includes(rel), 'Chrome ZIP missing ' + rel);
  assert.strictEqual(names.length, REQUIRED.length, 'Chrome ZIP has extra entries: ' + JSON.stringify(names));
  for (const name of names) {
    for (const token of FORBIDDEN_TOKENS) assert.ok(!name.includes(token), 'forbidden token ' + token + ' in ' + name);
  }
});

test('Firefox ZIP contains exactly the allowlisted files', () => {
  const names = zipNames(path.join(ROOT, 'release/mytube-groups-firefox.zip'));
  for (const rel of REQUIRED) assert.ok(names.includes(rel), 'Firefox ZIP missing ' + rel);
  assert.strictEqual(names.length, REQUIRED.length, 'Firefox ZIP has extra entries');
  for (const name of names) {
    for (const token of FORBIDDEN_TOKENS) assert.ok(!name.includes(token), 'forbidden token ' + token + ' in ' + name);
  }
});

test('Chrome manifest uses service_worker background', () => {
  const names = zipNames(path.join(ROOT, 'release/mytube-groups-chrome.zip'));
  assert.ok(names.includes('manifest.json'));
  const zipPath = path.join(ROOT, 'release/mytube-groups-chrome.zip');
  const out = execSync(
    'powershell -NoProfile -Command \"& {Add-Type -AssemblyName System.IO.Compression.FileSystem; $z=[System.IO.Compression.ZipFile]::OpenRead(\'' + zipPath + '\'); $e=$z.GetEntry(\'manifest.json\'); $s=$e.Open(); $r=New-Object System.IO.StreamReader($s); $t=$r.ReadToEnd(); $r.Close(); $s.Close(); $z.Dispose(); Write-Output $t}\"',
    { cwd: ROOT, encoding: 'utf8', windowsHide: true }
  );
  const m = JSON.parse(out);
  assert.strictEqual(m.manifest_version, 3);
  assert.ok(m.background.service_worker, 'Chrome needs service_worker');
  assert.strictEqual(m.background.type, 'module');
  assert.strictEqual(m.background.service_worker, 'build/background.js');
  assert.ok(!m.browser_specific_settings, 'Chrome ZIP must not carry gecko settings');
  const js = m.content_scripts[0].js;
  assert.deepStrictEqual(js, ['build/core.js', 'build/icons.js', 'build/discovery.js', 'build/content.js', 'build/workspace.js', 'build/feed.js', 'build/watched.js', 'build/deck.js', 'build/community.js', 'build/playback.js', 'build/alerts.js']);
});

test('Firefox manifest uses scripts background + gecko id', () => {
  const zipPath = path.join(ROOT, 'release/mytube-groups-firefox.zip');
  const out = execSync(
    'powershell -NoProfile -Command \"& {Add-Type -AssemblyName System.IO.Compression.FileSystem; $z=[System.IO.Compression.ZipFile]::OpenRead(\'' + zipPath + '\'); $e=$z.GetEntry(\'manifest.json\'); $s=$e.Open(); $r=New-Object System.IO.StreamReader($s); $t=$r.ReadToEnd(); $r.Close(); $s.Close(); $z.Dispose(); Write-Output $t}\"',
    { cwd: ROOT, encoding: 'utf8', windowsHide: true }
  );
  const m = JSON.parse(out);
  // Firefox MV3 uses non-persistent background pages (event pages) via `scripts`,
  // NOT `service_worker` (Firefox does not support background service workers).
  assert.ok(m.background.scripts, 'Firefox needs background.scripts');
  assert.strictEqual(m.background.type, 'module');
  assert.strictEqual(m.background.scripts[0], 'build/background.js');
  assert.ok(!m.background.service_worker, 'Firefox must not use service_worker');
  assert.ok(m.browser_specific_settings, 'Firefox needs browser_specific_settings');
  assert.strictEqual(m.browser_specific_settings.gecko.id, 'mytubegroups@vinojanlk.github.io');
});

test('manifest.json keeps host URLs out of permissions', () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  for (const p of m.permissions || []) {
    assert.ok(!p.includes('://') && !p.startsWith('*'), 'host URL in permissions: ' + p);
  }
  assert.ok(m.host_permissions && m.host_permissions.includes('https://www.youtube.com/*'));
});

test('generated manifests use numeric version format', () => {
  // Numeric version regex: 1-4 dot-separated non-negative integers, no leading zeros (except "0").
  const versionRe = /^(0|[1-9][0-9]{0,8})(\.(0|[1-9][0-9]{0,8})){0,3}$/;

  for (const zipFile of ['mytube-groups-chrome.zip', 'mytube-groups-firefox.zip']) {
    const zipPath = path.join(ROOT, 'release', zipFile);
    const out = execSync(
      'powershell -NoProfile -Command \"& {Add-Type -AssemblyName System.IO.Compression.FileSystem; $z=[System.IO.Compression.ZipFile]::OpenRead(\'' + zipPath + '\'); $e=$z.GetEntry(\'manifest.json\'); $s=$e.Open(); $r=New-Object System.IO.StreamReader($s); $t=$r.ReadToEnd(); $r.Close(); $s.Close(); $z.Dispose(); Write-Output $t}\"',
      { cwd: ROOT, encoding: 'utf8', windowsHide: true }
    );
    const m = JSON.parse(out);
    assert.ok(versionRe.test(m.version),
      zipFile + ' manifest version "' + m.version + '" is not numeric dot-separated format');
    // version_name, if present, may contain non-numeric text (e.g. "0.9.0 Beta").
    if (m.version_name) {
      assert.strictEqual(typeof m.version_name, 'string');
    }
  }
});
