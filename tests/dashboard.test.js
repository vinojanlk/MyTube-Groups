// tests/dashboard.test.js - Dashboard logic, data integrity and markup hygiene.
// Runs against core.js pure helpers plus storage.js backed by a mocked chrome.storage.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const Core = require('../build/core.js');

// ---- Minimal chrome.storage.local mock (callback + promise style) ----
const store = {};
globalThis.chrome = {
  runtime: { lastError: null },
  storage: {
    local: {
      get(key, cb) {
        const out = {};
        if (typeof key === 'string') out[key] = store[key];
        else if (Array.isArray(key)) key.forEach((k) => { out[k] = store[k]; });
        const p = Promise.resolve(out);
        if (cb) { p.then(cb); return; }
        return p;
      },
      set(obj, cb) {
        Object.assign(store, JSON.parse(JSON.stringify(obj)));
        const p = Promise.resolve();
        if (cb) { p.then(cb); return; }
        return p;
      }
    }
  }
};

let storage = null;
async function getStorage() {
  if (!storage) storage = await import('../build/storage.js');
  return storage;
}

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/* ---------------------------------------------------- markup hygiene */

test('dashboard.html has no inline script bodies', () => {
  const html = read('dashboard.html');
  const inline = html.match(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/gi) || [];
  assert.deepStrictEqual(inline, [], 'inline <script> blocks break the MV3 script-src CSP');
});

test('dashboard.html has no inline event handlers', () => {
  const html = read('dashboard.html');
  const handlers = html.match(/\son[a-z]+\s*=/gi) || [];
  assert.deepStrictEqual(handlers, [], 'inline on*= handlers are blocked by MV3 CSP');
});

test('dashboard.html loads core.js before the dashboard module', () => {
  const html = read('dashboard.html');
  const coreIndex = html.indexOf('src="build/core.js"');
  const dashIndex = html.indexOf('src="build/dashboard.js"');
  assert.ok(coreIndex > -1, 'core.js must be loaded as a classic script');
  assert.ok(dashIndex > -1, 'dashboard.js must be loaded');
  assert.ok(coreIndex < dashIndex, 'core.js must execute before dashboard.js');
  assert.match(html.slice(dashIndex - 60, dashIndex + 40), /type="module"/);
});

test('dashboard.html links the external stylesheet', () => {
  const html = read('dashboard.html');
  assert.ok(html.includes('href="build/dashboard.css"'));
  assert.ok(fs.existsSync(path.join(ROOT, 'build/dashboard.css')));
});

test('every element id used by dashboard.js exists in dashboard.html', () => {
  const js = read('build/dashboard.js');
  const html = read('dashboard.html');
  const ids = new Set();
  for (const m of js.matchAll(/\$\('([A-Za-z0-9_-]+)'\)/g)) ids.add(m[1]);
  const missing = [...ids].filter((id) => !html.includes('id="' + id + '"'));
  assert.deepStrictEqual(missing, [], 'dashboard.js references missing elements: ' + missing.join(', '));
});

test('dashboard.js avoids blocking browser dialogs', () => {
  const js = read('build/dashboard.js');
  assert.ok(!/\bwindow\.(prompt|confirm|alert)\s*\(/.test(js), 'use the styled dialog instead');
  assert.ok(!/(^|[^.\w])(prompt|confirm|alert)\s*\(/.test(js.replace(/\/\/.*$/gm, '')), 'no bare prompt/confirm/alert calls');
});

test('dashboard.js sets user text with textContent or escaping helpers', () => {
  const js = read('build/dashboard.js');
  assert.ok(js.includes('function esc('), 'a string escaper must exist for innerHTML templates');
  // Any group/tag/user-derived name interpolated into innerHTML must go via esc().
  const lines = js.split('\n').filter((l) => l.includes('innerHTML') && l.includes('${'));
  assert.deepStrictEqual(lines, [], 'use plain string concatenation with esc(), not ${} in innerHTML');
});

/* ----------------------------------------------------- filterChannels */

const channels = {
  UC1: { id: 'UC1', title: 'Beta Tech', url: 'https://www.youtube.com/@beta', groups: ['g1'], tags: ['t1'], lastFetched: 300 },
  UC2: { id: 'UC2', title: 'Alpha Music', url: 'https://www.youtube.com/@alpha', groups: ['g1', 'g2'], tags: [], lastFetched: 100 },
  UC3: { id: 'UC3', title: 'Gamma Cooking', url: 'https://www.youtube.com/@gamma', groups: [], tags: ['t1', 't2'], lastFetched: 200 }
};

test('filterChannels matches title case-insensitively', () => {
  const out = Core.filterChannels(channels, { query: 'alpha' });
  assert.deepStrictEqual(out.map((c) => c.id), ['UC2']);
  assert.deepStrictEqual(Core.filterChannels(channels, { query: 'MUSIC' }).map((c) => c.id), ['UC2']);
});

test('filterChannels matches on url text', () => {
  assert.deepStrictEqual(Core.filterChannels(channels, { query: 'gamma' }).map((c) => c.id), ['UC3']);
});

test('filterChannels filters by group', () => {
  assert.deepStrictEqual(Core.filterChannels(channels, { groupId: 'g2' }).map((c) => c.id), ['UC2']);
});

test('filterChannels filters by tag', () => {
  assert.deepStrictEqual(Core.filterChannels(channels, { tagId: 't2' }).map((c) => c.id), ['UC3']);
});

test('filterChannels combines query, group and tag', () => {
  const out = Core.filterChannels(channels, { groupId: 'g1', tagId: 't1', query: 'beta' });
  assert.deepStrictEqual(out.map((c) => c.id), ['UC1']);
  assert.deepStrictEqual(Core.filterChannels(channels, { groupId: 'g2', tagId: 't1' }), []);
});

test('filterChannels sorts by name and by recency', () => {
  assert.deepStrictEqual(
    Core.filterChannels(channels, { sort: 'name' }).map((c) => c.id),
    ['UC2', 'UC1', 'UC3']
  );
  assert.deepStrictEqual(
    Core.filterChannels(channels, { sort: 'recent' }).map((c) => c.id),
    ['UC1', 'UC3', 'UC2']
  );
});

test('filterChannels tolerates empty and missing input', () => {
  assert.deepStrictEqual(Core.filterChannels({}, {}), []);
  assert.deepStrictEqual(Core.filterChannels(null, null), []);
});

/* ------------------------------------------------------- importPreview */

const validBackup = JSON.stringify({
  groups: {
    g1: { id: 'g1', name: 'Root', parentId: null, order: 0, channels: ['UC1'], tags: [], collapsed: false },
    g2: { id: 'g2', name: 'Nested', parentId: 'g1', order: 0, channels: [], tags: [], collapsed: false }
  },
  channels: { UC1: { id: 'UC1', title: 'Beta Tech', url: 'https://www.youtube.com/@beta', groups: ['g1'], tags: [] } },
  tags: { t1: { id: 't1', name: 'Weekly', color: '#00ffcc', channelIds: ['UC1'] } },
  playlists: { pl1: { id: 'pl1', title: 'List', url: 'https://www.youtube.com/playlist?list=pl1', groupIds: [], tagIds: [] } },
  settings: { autoFetchInterval: 30, hideWatchedByDefault: true, darkMode: true }
});

test('importPreview reports accurate counts', () => {
  const preview = Core.importPreview(validBackup);
  assert.strictEqual(preview.ok, true);
  assert.deepStrictEqual(preview.counts, { groups: 2, channels: 1, tags: 1, playlists: 1 });
  assert.ok(preview.data.groups.g2);
});

test('importPreview rejects malformed JSON', () => {
  assert.throws(() => Core.importPreview('{not json'), /Invalid JSON/);
  assert.throws(() => Core.importPreview(''), /Invalid JSON/);
});

test('importPreview rejects non-backup payloads', () => {
  assert.throws(() => Core.importPreview('[]'), /Not a MyTube Groups backup/);
  assert.throws(() => Core.importPreview('null'), /Not a MyTube Groups backup/);
});

test('importPreview normalises a backup with dangling parents', () => {
  const bad = JSON.stringify({
    groups: { g1: { id: 'g1', name: 'Orphan', parentId: 'ghost' } },
    channels: {}, tags: {}, playlists: {}
  });
  const preview = Core.importPreview(bad);
  assert.strictEqual(preview.data.groups.g1.parentId, null);
});

/* ------------------------------------------------------ parseHashTarget */

test('parseHashTarget reads a group deep link', () => {
  assert.deepStrictEqual(Core.parseHashTarget('#group=group_abc'), { groupId: 'group_abc' });
});

test('parseHashTarget reads group from a multi-param hash', () => {
  assert.deepStrictEqual(Core.parseHashTarget('#tab=channels&group=g9'), { groupId: 'g9' });
});

test('parseHashTarget decodes and returns null when absent', () => {
  assert.deepStrictEqual(Core.parseHashTarget('#group=a%20b'), { groupId: 'a b' });
  assert.deepStrictEqual(Core.parseHashTarget(''), { groupId: null });
  assert.deepStrictEqual(Core.parseHashTarget('#other=1'), { groupId: null });
  assert.deepStrictEqual(Core.parseHashTarget(undefined), { groupId: null });
});

/* ------------------------------------------------------- autoTagMatch */

test('autoTagMatch matches on title text', () => {
  const rules = [
    { id: 'r1', tagId: 't1', type: 'title-contains', value: 'tech' },
    { id: 'r2', tagId: 't2', type: 'title-contains', value: 'gardening' }
  ];
  const hits = Core.autoTagMatch(channels.UC1, rules);
  assert.deepStrictEqual(hits.map((r) => r.tagId), ['t1']);
});

test('autoTagMatch matches on url for url-contains rules', () => {
  const rules = [{ id: 'r1', tagId: 't3', type: 'url-contains', value: '@gamma' }];
  assert.deepStrictEqual(Core.autoTagMatch(channels.UC3, rules).map((r) => r.tagId), ['t3']);
});

test('autoTagMatch ignores incomplete rules and empty input', () => {
  const rules = [{ id: 'r1', type: 'title-contains', value: 'tech' }, null, { id: 'r2', tagId: 't1', value: '' }];
  assert.deepStrictEqual(Core.autoTagMatch(channels.UC1, rules), []);
  assert.deepStrictEqual(Core.autoTagMatch(null, null), []);
});

/* ------------------------------------------------- bulk ops + integrity */

test('bulkAddToGroup assigns many channels at once', async () => {
  const s = await getStorage();
  await s.initStorage();
  const g = await s.createGroup('Bulk target');
  await s.upsertChannel({ id: 'UCa', title: 'A', url: 'https://www.youtube.com/@a' });
  await s.upsertChannel({ id: 'UCb', title: 'B', url: 'https://www.youtube.com/@b' });

  const count = await s.bulkAddToGroup(['UCa', 'UCb'], g);
  assert.strictEqual(count, 2);

  const groups = await s.getAllGroups();
  const chans = await s.getAllChannels();
  assert.deepStrictEqual(groups[g].channels.sort(), ['UCa', 'UCb']);
  assert.ok(chans.UCa.groups.includes(g));
  assert.ok(chans.UCb.groups.includes(g));
});

test('bulkRemoveFromGroup unassigns without deleting channels', async () => {
  const s = await getStorage();
  const groups = await s.getAllGroups();
  const g = Object.keys(groups).find((id) => groups[id].name === 'Bulk target');

  await s.bulkRemoveFromGroup(['UCa'], g);
  const after = await s.getAllGroups();
  const chans = await s.getAllChannels();

  assert.deepStrictEqual(after[g].channels, ['UCb']);
  assert.ok(!chans.UCa.groups.includes(g));
  assert.ok(chans.UCa, 'channel record must survive group removal');
});

test('bulkAddTag keeps channel and tag sides symmetric', async () => {
  const s = await getStorage();
  const tag = await s.createTag('Bulk tag', '#123456');
  const count = await s.bulkAddTag(['UCa', 'UCb'], tag);
  assert.strictEqual(count, 2);

  const tags = await s.getAllTags();
  const chans = await s.getAllChannels();
  assert.deepStrictEqual(tags[tag].channelIds.sort(), ['UCa', 'UCb']);
  assert.ok(chans.UCa.tags.includes(tag));
  assert.ok(chans.UCb.tags.includes(tag));

  // Idempotent: re-adding must not duplicate ids.
  await s.bulkAddTag(['UCa'], tag);
  const again = await s.getAllTags();
  assert.deepStrictEqual(again[tag].channelIds.sort(), ['UCa', 'UCb']);
});

test('setChannelGroups replaces membership exactly', async () => {
  const s = await getStorage();
  const g1 = await s.createGroup('Set A');
  const g2 = await s.createGroup('Set B');

  await s.setChannelGroups('UCa', [g1, g2]);
  let chans = await s.getAllChannels();
  assert.deepStrictEqual(chans.UCa.groups.sort(), [g1, g2].sort());

  await s.setChannelGroups('UCa', [g2]);
  chans = await s.getAllChannels();
  assert.deepStrictEqual(chans.UCa.groups, [g2]);

  const groups = await s.getAllGroups();
  assert.ok(!groups[g1].channels.includes('UCa'), 'old group must drop the channel');
  assert.ok(groups[g2].channels.includes('UCa'));
});

test('bulk operations survive a reload from storage', async () => {
  const s = await getStorage();
  const raw = store[Core.STORAGE_KEY];
  assert.ok(raw, 'data must be written to the storage key');

  // Fresh read simulates reopening the dashboard.
  const reloaded = await s.loadData();
  const chans = reloaded.channels;
  assert.ok(chans.UCa && chans.UCb);
  assert.ok(Object.values(reloaded.groups).some((g) => g.channels.includes('UCb')));
});

test('deleting a nested group unassigns its channels but keeps them', async () => {
  const s = await getStorage();
  const parent = await s.createGroup('Del parent');
  const child = await s.createGroup('Del child', parent);
  await s.upsertChannel({ id: 'UCc', title: 'C', url: 'https://www.youtube.com/@c' });
  await s.bulkAddToGroup(['UCc'], child);

  await s.deleteGroup(parent);

  const groups = await s.getAllGroups();
  const chans = await s.getAllChannels();
  assert.strictEqual(groups[parent], undefined);
  assert.strictEqual(groups[child], undefined);
  assert.ok(chans.UCc, 'channel must not be deleted with the group');
  assert.deepStrictEqual(chans.UCc.groups, []);
});

test('import merge keeps existing groups and adds incoming ones', async () => {
  const s = await getStorage();
  const before = Object.keys(await s.getAllGroups()).length;

  await s.importData(validBackup, 'merge');
  const groups = await s.getAllGroups();

  assert.ok(groups.g1 && groups.g2, 'incoming groups present');
  assert.ok(Object.keys(groups).length >= before, 'existing groups preserved');
});

test('import replace discards prior data', async () => {
  const s = await getStorage();
  await s.importData(validBackup, 'replace');
  const groups = await s.getAllGroups();
  const chans = await s.getAllChannels();

  assert.deepStrictEqual(Object.keys(groups).sort(), ['g1', 'g2']);
  assert.deepStrictEqual(Object.keys(chans), ['UC1']);
});

test('import rejects an invalid payload and leaves data untouched', async () => {
  const s = await getStorage();
  const before = JSON.stringify(await s.loadData());
  await assert.rejects(() => s.importData('{broken', 'merge'));
  const after = JSON.stringify(await s.loadData());
  assert.strictEqual(after, before, 'failed import must not mutate stored data');
});

/* ------------------------------------------------------ export roundtrip */

test('exported backup re-imports into identical counts', async () => {
  const s = await getStorage();
  const json = await s.exportData();
  const preview = Core.importPreview(json);
  const data = await s.loadData();

  assert.strictEqual(preview.counts.groups, Object.keys(data.groups).length);
  assert.strictEqual(preview.counts.channels, Object.keys(data.channels).length);
  assert.strictEqual(preview.counts.tags, Object.keys(data.tags).length);
});
