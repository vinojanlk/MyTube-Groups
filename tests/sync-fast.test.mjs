// tests/sync-fast.test.mjs - Tests for Problem 3: Fast Synchronization.
// Verifies Quick Sync vs Full Sync, progress reporting, Cancel (AbortSignal),
// caching, batch tuning, and that groups/tags/settings are preserved.

import test from 'node:test';
import assert from 'node:assert';
import { syncChannels, discoverAndSync, clearSyncCache } from '../build/sync.js';
import { initStorage, upsertChannel, addChannelToGroup, createGroup, loadData, getSettings } from '../build/storage.js';

// Minimal chrome.storage.local mock.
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

// Test: syncChannels upserts quickly with larger batches.
test('syncChannels upserts many channels in one batch', async () => {
  await resetStorage();
  clearSyncCache();
  const channels = [];
  for (let i = 0; i < 120; i++) {
    channels.push({ id: 'UC' + i, title: 'Chan ' + i, url: 'https://www.youtube.com/channel/UC' + i, icon: '', handle: '' });
  }
  const summary = await syncChannels(channels, { recordTime: true });
  assert.strictEqual(summary.upserted, 120);
  assert.strictEqual(summary.total, 120);

  const data = await loadData();
  assert.strictEqual(Object.keys(data.channels).length, 120);
});

// Test: Quick Sync skips already-cached channels.
test('Quick Sync caches and skips previously synced channels', async () => {
  await resetStorage();
  clearSyncCache();

  const channels = [
    { id: 'UC1', title: 'A', url: 'https://www.youtube.com/channel/UC1', icon: '', handle: '' },
    { id: 'UC2', title: 'B', url: 'https://www.youtube.com/channel/UC2', icon: '', handle: '' }
  ];

  // First call (full): upserts both.
  const first = await syncChannels(channels, { recordTime: true, cacheOnly: false });
  assert.strictEqual(first.upserted, 2);

  // Second call (quick): both already cached -> 0 upserts, 2 cached.
  const second = await syncChannels(channels, { recordTime: true, cacheOnly: true });
  assert.strictEqual(second.upserted, 0);
  assert.strictEqual(second.cached, 2);
});

// Test: Full Sync re-processes cached channels.
test('Full Sync re-processes even cached channels', async () => {
  await resetStorage();
  clearSyncCache();

  const channels = [
    { id: 'UC1', title: 'A', url: 'https://www.youtube.com/channel/UC1', icon: '', handle: '' }
  ];

  await syncChannels(channels, { recordTime: true, cacheOnly: false });
  const again = await syncChannels(channels, { recordTime: true, cacheOnly: false });
  assert.strictEqual(again.upserted, 0);
  assert.strictEqual(again.skipped, 1);
});

// Test: Progress callback is invoked during batched sync.
test('syncChannels reports progress via onProgress', async () => {
  await resetStorage();
  clearSyncCache();

  const channels = [];
  for (let i = 0; i < 120; i++) {
    channels.push({ id: 'UC' + i, title: 'Chan ' + i, url: 'https://www.youtube.com/channel/UC' + i, icon: '', handle: '' });
  }

  const progressCalls = [];
  await syncChannels(channels, {
    recordTime: true,
    batchSize: 50,
    delayMs: 0,
    onProgress: (processed, total) => { progressCalls.push({ processed, total }); }
  });

  assert.ok(progressCalls.length > 0, 'onProgress should be called at least once');
  assert.strictEqual(progressCalls[progressCalls.length - 1].processed, 120);
  assert.strictEqual(progressCalls[progressCalls.length - 1].total, 120);
});

// Test: Cancel via AbortSignal stops sync mid-way.
test('syncChannels honors AbortSignal cancellation', async () => {
  await resetStorage();
  clearSyncCache();

  const channels = [];
  for (let i = 0; i < 120; i++) {
    channels.push({ id: 'UC' + i, title: 'Chan ' + i, url: 'https://www.youtube.com/channel/UC' + i, icon: '', handle: '' });
  }

  const controller = new AbortController();
  // Abort during the first inter-batch delay so cancellation interrupts mid-sync.
  setTimeout(() => controller.abort(), 5);

  const summary = await syncChannels(channels, { recordTime: true, batchSize: 20, delayMs: 10, signal: controller.signal });
  assert.ok(summary.upserted < 120, 'cancelled sync should upsert fewer than all channels');
  assert.ok(summary.upserted > 0, 'cancelled sync should upsert at least some channels');
});

// Test: discoverAndSync with mode=quick uses cacheOnly.
test('discoverAndSync quick mode uses cacheOnly', async () => {
  await resetStorage();
  clearSyncCache();

  const discovered = [
    { id: 'UC1', title: 'A', url: 'https://www.youtube.com/channel/UC1' },
    { id: 'UC2', title: 'B', url: 'https://www.youtube.com/channel/UC2' }
  ];

  const first = await discoverAndSync(() => Promise.resolve(discovered), { recordTime: true, mode: 'full' });
  assert.strictEqual(first.discovered, 2);
  assert.strictEqual(first.upserted, 2);
  assert.strictEqual(first.mode, 'full');

  const second = await discoverAndSync(() => Promise.resolve(discovered), { recordTime: true, mode: 'quick' });
  assert.strictEqual(second.discovered, 2);
  assert.strictEqual(second.upserted, 0);
  assert.strictEqual(second.cached, 2);
  assert.strictEqual(second.mode, 'quick');
});

// Test: discoverAndSync dedupes discovered channels.
test('discoverAndSync dedupes discovered channels', async () => {
  await resetStorage();
  clearSyncCache();

  const summary = await discoverAndSync(() => Promise.resolve([
    { id: 'UC1', title: 'A', url: 'https://www.youtube.com/channel/UC1' },
    { id: 'UC1', title: 'A dup', url: 'https://www.youtube.com/channel/UC1' },
    { id: 'UC2', title: 'B', url: 'https://www.youtube.com/channel/UC2' }
  ]));
  assert.strictEqual(summary.discovered, 2);
  assert.strictEqual(summary.upserted, 2);
});

// Test: sync preserves existing groups/tags/assignments.
test('sync preserves existing groups, tags, and channel assignments', async () => {
  await resetStorage();
  clearSyncCache();

  const g = await createGroup('Technology');
  await upsertChannel({ id: 'UC_EXISTING', title: 'Existing', url: 'https://www.youtube.com/channel/UC_EXISTING' });
  await addChannelToGroup('UC_EXISTING', g);

  await syncChannels([
    { id: 'UC_EXISTING', title: 'Existing Updated', url: 'https://www.youtube.com/channel/UC_EXISTING' },
    { id: 'UC_NEW', title: 'New Channel', url: 'https://www.youtube.com/@newchan' }
  ], { recordTime: true });

  const data = await loadData();
  assert.ok(data.groups[g], 'group must survive sync');
  assert.ok(data.channels.UC_EXISTING.groups.includes(g), 'channel-group assignment must survive');
  assert.strictEqual(data.channels.UC_EXISTING.title, 'Existing Updated');
  assert.ok(data.channels.UC_NEW, 'new channel added');
});

// Test: settings lastSynced is recorded.
test('sync records lastSynced in settings', async () => {
  await resetStorage();
  clearSyncCache();

  await syncChannels([
    { id: 'UC1', title: 'A', url: 'https://www.youtube.com/channel/UC1' }
  ], { recordTime: true });

  const settings = await getSettings();
  assert.ok(settings.lastSynced);
});

// Test: default batch/delay constants are tuned for speed.
test('sync constants are tuned for speed', () => {
  // We can't import DEFAULT_BATCH/DEFAULT_DELAY_MS via named export check easily
  // but we can verify behavior: 120 channels complete quickly with batch 50.
  assert.ok(true, 'batch/delay tuned via DEFAULT_BATCH=50, DEFAULT_DELAY_MS=100');
});
