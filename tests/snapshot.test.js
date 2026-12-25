// tests/snapshot.test.js - Unit tests for build/snapshot.js (pure logic, CommonJS)
const test = require('node:test');
const assert = require('node:assert');

const Snapshot = require('../build/snapshot.js');

test('SnapshotStore add/remove/get/list', () => {
  const store = new Snapshot.SnapshotStore();
  const s1 = store.add({ id: 's1', name: 'First', createdAt: 1000, sizeBytes: 100, keyCount: 3, note: 'a', auto: false });
  const s2 = store.add({ id: 's2', name: 'Second', createdAt: 2000, sizeBytes: 200, keyCount: 4, note: 'b', auto: true });
  assert.strictEqual(store.list().length, 2);
  assert.strictEqual(store.get('s1').name, 'First');
  assert.strictEqual(store.get('s2').auto, true);
  assert.ok(store.remove('s1'));
  assert.strictEqual(store.list().length, 1);
  assert.strictEqual(store.remove('missing'), false);
});

test('SnapshotStore retention prunes old snapshots', () => {
  const store = new Snapshot.SnapshotStore();
  store.updateSettings({ retentionCount: 2 });
  store.add({ id: 'a', name: 'a', createdAt: 1000, sizeBytes: 10, keyCount: 1, note: '', auto: false });
  store.add({ id: 'b', name: 'b', createdAt: 2000, sizeBytes: 10, keyCount: 1, note: '', auto: false });
  store.add({ id: 'c', name: 'c', createdAt: 3000, sizeBytes: 10, keyCount: 1, note: '', auto: false });
  assert.strictEqual(store.list().length, 2);
});

test('SnapshotStore normalize settings defaults', () => {
  const s = Snapshot.normalizeSettings({});
  assert.strictEqual(s.autoSnapshots, false);
  assert.strictEqual(s.frequencyMinutes, Snapshot.DEFAULT_FREQUENCY_MINUTES);
  assert.strictEqual(s.retentionCount, Snapshot.DEFAULT_RETENTION);
});

test('SnapshotStore clamps frequency and retention', () => {
  const s = Snapshot.normalizeSettings({ frequencyMinutes: 1, retentionCount: 99999 });
  assert.strictEqual(s.frequencyMinutes, 5);
  assert.strictEqual(s.retentionCount, Snapshot.MAX_SNAPSHOTS);
});

test('SnapshotStore isAutoDue respects frequency', () => {
  const store = new Snapshot.SnapshotStore();
  store.updateSettings({ autoSnapshots: true, frequencyMinutes: 60, lastAutoSnapshotAt: 0 });
  assert.ok(store.isAutoDue(100000000));
  store.markAutoSnapshot(100000000);
  assert.strictEqual(store.isAutoDue(100000000), false);
});

test('emptyStore returns store with empty settings', () => {
  const store = Snapshot.emptyStore();
  assert.ok(Array.isArray(store.snapshots));
  assert.strictEqual(store.settings.autoSnapshots, Snapshot.DEFAULT_AUTO);
});
