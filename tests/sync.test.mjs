// tests/sync.test.mjs - Tests for build/sync.js (synchronization engine)
// Mocks chrome.storage.local and exercises merge/dedup/batch behaviour.

import test from 'node:test';
import assert from 'node:assert';
import { syncChannels, discoverAndSync, getLastSyncInfo } from '../build/sync.js';
import { initStorage, upsertChannel, addChannelToGroup, createGroup, loadData, getSettings } from '../build/storage.js';

// ---- Minimal chrome.storage.local mock ----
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

async function resetStorage() {
  Object.keys(store).forEach((k) => delete store[k]);
  await initStorage();
}

test('syncChannels upserts new channels and records lastSynced', async () => {
  await resetStorage();
  const channels = [
    { id: 'UC1', title: 'Alpha', url: 'https://www.youtube.com/channel/UC1', icon: '', handle: '' },
    { id: 'UC2', title: 'Beta', url: 'https://www.youtube.com/@beta', icon: '', handle: '@beta' }
  ];
  const summary = await syncChannels(channels, { recordTime: true });
  assert.strictEqual(summary.upserted, 2);
  assert.strictEqual(summary.updated, 0);
  assert.strictEqual(summary.total, 2);
  assert.ok(summary.lastSynced);

  const data = await loadData();
  assert.ok(data.channels.UC1);
  assert.strictEqual(data.channels.UC1.title, 'Alpha');
  assert.strictEqual(data.channels.UC2.title, 'Beta');
});

test('syncChannels updates metadata on existing channels', async () => {
  await resetStorage();
  await upsertChannel({ id: 'UC1', title: 'Old Name', url: 'https://www.youtube.com/channel/UC1' });
  const summary = await syncChannels([
    { id: 'UC1', title: 'New Name', url: 'https://www.youtube.com/channel/UC1', icon: 'https://icon.png', handle: '@new' }
  ], { recordTime: true });
  assert.strictEqual(summary.upserted, 0);
  assert.strictEqual(summary.updated, 1);

  const data = await loadData();
  assert.strictEqual(data.channels.UC1.title, 'New Name');
  assert.strictEqual(data.channels.UC1.icon, 'https://icon.png');
  assert.strictEqual(data.channels.UC1.handle, '@new');
});

test('syncChannels skips identical channels', async () => {
  await resetStorage();
  await upsertChannel({ id: 'UC1', title: 'Same', url: 'https://www.youtube.com/channel/UC1' });
  const summary = await syncChannels([
    { id: 'UC1', title: 'Same', url: 'https://www.youtube.com/channel/UC1', icon: '', handle: '' }
  ], { recordTime: true });
  assert.strictEqual(summary.skipped, 1);
  assert.strictEqual(summary.upserted, 0);
  assert.strictEqual(summary.updated, 0);
});

test('discoverAndSync dedupes discovered channels', async () => {
  await resetStorage();
  const summary = await discoverAndSync(() => Promise.resolve([
    { id: 'UC1', title: 'A', url: 'https://www.youtube.com/channel/UC1' },
    { id: 'UC1', title: 'A dup', url: 'https://www.youtube.com/channel/UC1' },
    { id: 'UC2', title: 'B', url: 'https://www.youtube.com/channel/UC2' }
  ]));
  assert.strictEqual(summary.discovered, 2);
  assert.strictEqual(summary.upserted, 2);

  const data = await loadData();
  assert.strictEqual(Object.keys(data.channels).length, 2);
});

test('syncChannels with empty array records lastSynced only', async () => {
  await resetStorage();
  const summary = await syncChannels([], { recordTime: true });
  assert.strictEqual(summary.total, 0);
  assert.strictEqual(summary.upserted, 0);
  assert.ok(summary.lastSynced);

  const settings = await getSettings();
  assert.ok(settings.lastSynced);
});

test('getLastSyncInfo returns timestamp and counts', async () => {
  await resetStorage();
  await syncChannels([
    { id: 'UC1', title: 'A', url: 'https://www.youtube.com/channel/UC1' }
  ], { recordTime: true });
  const info = await getLastSyncInfo();
  assert.ok(info.lastSynced);
  assert.strictEqual(info.channelCount, 1);
});

test('discoverAndSync propagates discovery errors', async () => {
  await resetStorage();
  await assert.rejects(
    () => discoverAndSync(() => { throw new Error('boom'); }),
    /Discovery failed: boom/
  );
});

test('syncChannels preserves existing groups/tags (never deletes)', async () => {
  await resetStorage();
  const g = await createGroup('My Group');
  await upsertChannel({ id: 'UC1', title: 'A', url: 'https://www.youtube.com/channel/UC1' });
  await addChannelToGroup('UC1', g);

  await syncChannels([
    { id: 'UC1', title: 'A Updated', url: 'https://www.youtube.com/channel/UC1' },
    { id: 'UC2', title: 'B', url: 'https://www.youtube.com/channel/UC2' }
  ]);

  const data = await loadData();
  assert.ok(data.groups[g], 'group must survive sync');
  assert.ok(data.channels.UC1.groups.includes(g), 'channel-group assignment must survive');
  assert.strictEqual(data.channels.UC1.title, 'A Updated');
  assert.ok(data.channels.UC2, 'new channel added');
});
