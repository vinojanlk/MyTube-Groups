// tests/watched.test.js - Unit tests for TubeNexus AI Watched History Engine
const test = require('node:test');
const assert = require('node:assert');
const Watched = require('../build/watched.js');

test('Watched: WatchedStore exports with expected constants', () => {
  assert.strictEqual(Watched.DEFAULT_THRESHOLD, 85);
  assert.ok(Watched.WRITE_DEBOUNCE_MS > 0);
  assert.ok(Watched.WatchedStore);
  assert.strictEqual(Watched.DEFAULT_SETTINGS.autoTrackingEnabled, false);
  assert.strictEqual(Watched.DEFAULT_SETTINGS.completionThreshold, 85);
});

test('Watched: normalizeSettings applies defaults and clamps threshold', () => {
  const s = Watched.normalizeSettings({ autoTrackingEnabled: true, completionThreshold: 90 });
  assert.strictEqual(s.autoTrackingEnabled, true);
  assert.strictEqual(s.completionThreshold, 90);

  const clamped = Watched.normalizeSettings({ completionThreshold: 200 });
  assert.strictEqual(clamped.completionThreshold, 85);

  const zero = Watched.normalizeSettings({ completionThreshold: 0 });
  assert.strictEqual(zero.completionThreshold, 85);

  const empty = Watched.normalizeSettings(null);
  assert.strictEqual(empty.autoTrackingEnabled, false);
});

test('Watched: markWatched and isWatched', () => {
  const store = new Watched.WatchedStore();
  assert.strictEqual(store.isWatched('v1'), false);
  assert.strictEqual(store.markWatched('v1', 'ch1', 1000), true);
  assert.strictEqual(store.isWatched('v1'), true);
  const rec = store.get('v1');
  assert.strictEqual(rec.channelId, 'ch1');
  assert.strictEqual(rec.watchedAt, 1000);
});

test('Watched: duplicate prevention on markWatched', () => {
  const store = new Watched.WatchedStore();
  store.markWatched('v1', 'ch1', 1000);
  assert.strictEqual(store.markWatched('v1', 'ch1', 2000), false);
  assert.strictEqual(store.size(), 1);
});

test('Watched: markUnwatched', () => {
  const store = new Watched.WatchedStore();
  store.markWatched('v1', 'ch1', 1000);
  assert.strictEqual(store.markUnwatched('v1'), true);
  assert.strictEqual(store.isWatched('v1'), false);
  assert.strictEqual(store.markUnwatched('v1'), false); // already unwatched
});

test('Watched: getWatchedForChannel', () => {
  const store = new Watched.WatchedStore();
  store.markWatched('v1', 'ch1', 1000);
  store.markWatched('v2', 'ch1', 2000);
  store.markWatched('v3', 'ch2', 3000);
  const ch1 = store.getWatchedForChannel('ch1');
  assert.ok(ch1.has('v1') && ch1.has('v2') && !ch1.has('v3'));
  assert.deepStrictEqual([...store.getWatchedForChannel('ch3')], []);
});

test('Watched: bulkMarkWatched with dedup', () => {
  const store = new Watched.WatchedStore();
  store.markWatched('v1', 'ch1', 1000); // existing
  const added = store.bulkMarkWatched([
    { videoId: 'v2', channelId: 'ch1', watchedAt: 2000 },
    { videoId: 'v3', channelId: 'ch1', watchedAt: 3000 },
    { videoId: 'v1', channelId: 'ch1', watchedAt: 4000 }, // duplicate, skipped
    { videoId: 'v4', channelId: 'ch2', watchedAt: 4000 },
  ]);
  assert.strictEqual(added, 3);
  assert.strictEqual(store.size(), 4);
  assert.strictEqual(store.canUndo(), true);
});

test('Watched: undo bulk operation', () => {
  const store = new Watched.WatchedStore();
  store.bulkMarkWatched([
    { videoId: 'v1', channelId: 'ch1' },
    { videoId: 'v2', channelId: 'ch1' },
  ]);
  assert.strictEqual(store.size(), 2);
  const undone = store.undo();
  assert.strictEqual(undone, 2);
  assert.strictEqual(store.size(), 0);
  assert.strictEqual(store.canUndo(), false);
});

test('Watched: undo returns 0 when nothing to undo', () => {
  const store = new Watched.WatchedStore();
  assert.strictEqual(store.undo(), 0);
});

test('Watched: export and import roundtrip', () => {
  const store = new Watched.WatchedStore();
  store.markWatched('v1', 'ch1', 1000);
  store.markWatched('v2', 'ch2', 2000);
  const exported = store.export();
  assert.strictEqual(exported.v1.channelId, 'ch1');
  assert.strictEqual(exported.v1.watchedAt, 1000);

  const store2 = new Watched.WatchedStore();
  store2.import({ myTubeWatchedData: exported });
  assert.strictEqual(store2.size(), 2);
  assert.strictEqual(store2.isWatched('v1'), true);
  assert.strictEqual(store2.get('v2').channelId, 'ch2');
});

test('Watched: import replace mode', () => {
  const store = new Watched.WatchedStore();
  store.markWatched('v1', 'ch1', 1000);
  store.import({ myTubeWatchedData: { v2: { watchedAt: 2000, channelId: 'ch2' } } }, 'replace');
  assert.strictEqual(store.size(), 1);
  assert.strictEqual(store.isWatched('v1'), false);
  assert.strictEqual(store.isWatched('v2'), true);
});

test('Watched: unwatchedCountForGroup includes nested subgroups and dedupes', () => {
  const groups = {
    g1: { id: 'g1', name: 'Parent', parentId: null, channels: ['c1'] },
    g2: { id: 'g2', name: 'Child', parentId: 'g1', channels: ['c2'] },
    g3: { id: 'g3', name: 'Unrelated', parentId: null, channels: ['c3'] },
  };
  const channels = {
    c1: { id: 'c1', title: 'C1' },
    c2: { id: 'c2', title: 'C2' },
    c3: { id: 'c3', title: 'C3' },
  };
  const feedVideoIdsByChannel = {
    c1: ['v1', 'v2'],
    c2: ['v2', 'v3'], // v2 shared with c1
    c3: ['v4'],
  };
  const store = new Watched.WatchedStore();
  store.markWatched('v1', 'c1', 1000); // v1 watched

  // g1 includes c1 (v1 watched, v2 unwatched) + c2 (v2 shared unwatched, v3 unwatched)
  const count = Watched.unwatchedCountForGroup('g1', groups, channels, store, feedVideoIdsByChannel);
  assert.strictEqual(count, 2); // v2, v3 unwatched

  // g3 only has c3 -> v4 unwatched
  const count3 = Watched.unwatchedCountForGroup('g3', groups, channels, store, feedVideoIdsByChannel);
  assert.strictEqual(count3, 1);
});

test('Watched: unwatchedCountForGroup with empty feed data', () => {
  const store = new Watched.WatchedStore();
  const count = Watched.unwatchedCountForGroup('g1', {}, {}, store, {});
  assert.strictEqual(count, 0);
});

test('Watched: estimateProgress from video element', () => {
  const el = { duration: 600, currentTime: 510 };
  assert.strictEqual(Watched.estimateProgress(el), 85);
  const el2 = { duration: 0, currentTime: 10 };
  assert.strictEqual(Watched.estimateProgress(el2), null);
  assert.strictEqual(Watched.estimateProgress(null), null);
});

test('Watched: isShortsUrl', () => {
  assert.strictEqual(Watched.isShortsUrl('https://www.youtube.com/shorts/abc123'), true);
  assert.strictEqual(Watched.isShortsUrl('https://www.youtube.com/watch?v=abc123'), false);
  assert.strictEqual(Watched.isShortsUrl('https://www.youtube.com/channel/UCx'), false);
});

test('Watched: scheduleSave and flush', async () => {
  let saved = null;
  const store = new Watched.WatchedStore();
  store.setSave(async (payload) => { saved = payload; return; });
  store.markWatched('v1', 'ch1', 1000);
  // scheduleSave triggers debounce; flush forces immediate save
  store.flush();
  assert.ok(saved);
  assert.strictEqual(saved.myTubeWatchedData.v1.watchedAt, 1000);
  assert.strictEqual(store._dirty, false);
});

test('Watched: load from raw payload', () => {
  const store = new Watched.WatchedStore();
  const n = store.load({ myTubeWatchedData: {
    v1: { watchedAt: 1000, channelId: 'ch1' },
    v2: { watchedAt: 2000, channelId: 'ch2' },
    v3: { watchedAt: 3000, channelId: null },
  } });
  assert.strictEqual(n, 3);
  assert.strictEqual(store.size(), 3);
  assert.strictEqual(store.isWatched('v3'), true);
  assert.deepStrictEqual([...store.getWatchedForChannel('ch1')], ['v1']);
});
