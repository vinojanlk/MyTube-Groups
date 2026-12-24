// tests/storage.test.mjs - Tests storage.js against a mocked chrome.storage API
import test from 'node:test';
import assert from 'node:assert';

// ---- Minimal chrome.storage.local mock (callback + promise style) ----
const store = {};
globalThis.chrome = {
  runtime: { lastError: null },
  storage: {
    local: {
      get(key, cb) {
        const out = {};
        if (typeof key === 'string') out[key] = store[key];
        else if (Array.isArray(key)) key.forEach(k => out[k] = store[k]);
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

const storage = await import('../build/storage.js');

test('initStorage seeds empty data', async () => {
  await storage.initStorage();
  const d = await storage.loadData();
  assert.ok(d && typeof d.groups === 'object');
});

test('createGroup persists through reload from storage', async () => {
  const id = await storage.createGroup('Persisted');
  const groups = await storage.getAllGroups();
  assert.strictEqual(groups[id].name, 'Persisted');
  // Simulate reload: read raw store directly
  const raw = store['myTubeGroupsData'];
  assert.ok(raw.groups[id]);
});

test('nested group + channel assignment persist', async () => {
  const parent = await storage.createGroup('Parent');
  const child = await storage.createGroup('Child', parent);
  await storage.upsertChannel({ id: 'UCxyz', title: 'Chan', url: 'https://www.youtube.com/channel/UCxyz' });
  await storage.addChannelToGroup('UCxyz', child);
  const groups = await storage.getAllGroups();
  const channels = await storage.getAllChannels();
  assert.strictEqual(groups[child].parentId, parent);
  assert.ok(groups[child].channels.includes('UCxyz'));
  assert.ok(channels['UCxyz'].groups.includes(child));
});

test('exportData / importData roundtrip', async () => {
  const json = await storage.exportData();
  const ok = await storage.importData(json, 'replace');
  assert.strictEqual(ok, true);
  const channels = await storage.getAllChannels();
  assert.ok(channels['UCxyz']);
});

test('tag operations via storage', async () => {
  const t = await storage.createTag('Watch', '#00ff00');
  await storage.toggleChannelTag('UCxyz', t);
  const tags = await storage.getAllTags();
  assert.ok(tags[t].channelIds.includes('UCxyz'));
});

test('rename/delete group via storage', async () => {
  const g = await storage.createGroup('Temp');
  await storage.renameGroup(g, 'Temp2');
  assert.strictEqual((await storage.getAllGroups())[g].name, 'Temp2');
  await storage.deleteGroup(g);
  assert.strictEqual((await storage.getAllGroups())[g], undefined);
});
