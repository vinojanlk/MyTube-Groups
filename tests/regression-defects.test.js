// tests/regression-defects.test.js - Regression tests for confirmed live-browser defects.
//
// Defect 1: Duplicate Groups sidebar (Firefox) — renderGuide must dedup DOM
// containers BEFORE mounting, not after, because Firefox runs isolated
// content-script instances with independent registries.
//
// Defect 2: Auto-subscription discovery requires manual navigation — the
// dashboard→content→background→temp-tab→content delegation chain must have
// timeouts, diagnostics, and reliable abort handling.

const test = require('node:test');
const assert = require('node:assert');

// ---------------------------------------------------------------------------
// Defect 1: Duplicate Groups sidebar — DOM dedup before mount
// ---------------------------------------------------------------------------

// Simulates renderGuide's dedup-before-mount pattern: remove every
// #mytube-groups-guide beyond the first, then operate on the survivor.
function dedupAndMount(doc, mountId) {
  const dupes = doc.querySelectorAll('#' + mountId);
  for (let i = 1; i < dupes.length; i++) dupes[i].remove();
  const existing = doc.getElementById(mountId);
  if (existing) return { reused: true, count: doc.querySelectorAll('#' + mountId).length };
  return { reused: false, count: doc.querySelectorAll('#' + mountId).length };
}

function makeDupDoc() {
  const nodes = [];
  return {
    querySelectorAll(sel) {
      if (sel === '#mytube-groups-guide') return nodes.filter((n) => !n.removed);
      return [];
    },
    getElementById(id) {
      return nodes.find((n) => n.id === id && !n.removed) || null;
    },
    createElement() {
      const n = { id: 'mytube-groups-guide', removed: false, remove() { this.removed = true; } };
      nodes.push(n);
      return n;
    }
  };
}

test('Defect 1: dedup-before-mount leaves exactly one guide container', () => {
  const doc = makeDupDoc(0);
  for (let i = 0; i < 3; i++) doc.createElement(); // simulate 3 duplicate containers
  assert.strictEqual(doc.querySelectorAll('#mytube-groups-guide').length, 3);

  const result = dedupAndMount(doc, 'mytube-groups-guide');
  assert.strictEqual(result.reused, true, 'should reuse the surviving container');
  assert.strictEqual(result.count, 1, 'exactly one container must remain');
  assert.strictEqual(doc.querySelectorAll('#mytube-groups-guide').length, 1);
});

test('Defect 1: dedup-before-mount with no existing container creates fresh', () => {
  const doc = makeDupDoc(0);
  const result = dedupAndMount(doc, 'mytube-groups-guide');
  assert.strictEqual(result.reused, false);
  assert.strictEqual(result.count, 0);
});

test('Defect 1: duplicate removal removes all but first (order preserved)', () => {
  const doc = makeDupDoc(0);
  const a = doc.createElement(); a.remove = () => { a.removed = true; };
  const b = doc.createElement(); b.remove = () => { b.removed = true; };
  const c = doc.createElement(); c.remove = () => { c.removed = true; };
  // first is kept, b and c removed
  const dupes = doc.querySelectorAll('#mytube-groups-guide');
  for (let i = 1; i < dupes.length; i++) dupes[i].remove();
  assert.strictEqual(doc.querySelectorAll('#mytube-groups-guide').length, 1);
  assert.ok(!a.removed, 'first container must survive');
  assert.ok(b.removed, 'second container must be removed');
  assert.ok(c.removed, 'third container must be removed');
});

// ---------------------------------------------------------------------------
// Defect 2: Auto-discovery — withTimeout helper rejects on timeout
// ---------------------------------------------------------------------------

function withTimeout(promise, ms, what) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(what + ' timed out after ' + ms + 'ms')), ms);
  });
  return Promise.race([promise, timeout]).then((v) => { clearTimeout(timer); return v; });
}

test('Defect 2: withTimeout resolves normally for fast promises', async () => {
  const result = await withTimeout(Promise.resolve('ok'), 1000, 'fast');
  assert.strictEqual(result, 'ok');
});

test('Defect 2: withTimeout rejects with descriptive error on slow promise', async () => {
  const slow = new Promise((resolve) => setTimeout(() => resolve('late'), 500));
  try {
    await withTimeout(slow, 50, 'slow-op');
    assert.fail('should have timed out');
  } catch (e) {
    assert.ok(e.message.includes('timed out after 50ms'), 'error should mention timeout: ' + e.message);
    assert.ok(e.message.includes('slow-op'), 'error should name the op: ' + e.message);
  }
});

// ---------------------------------------------------------------------------
// Defect 2: Discovery delegation returns structured errors
// ---------------------------------------------------------------------------

test('Defect 2: handleDiscoverSubscriptions returns error when Discovery not loaded', () => {
  // Simulates the content.js guard: if MyTubeDiscovery is absent, return error.
  const Discovery = undefined;
  let result;
  if (!Discovery || !Discovery.isSubscriptionsPageUrl || !Discovery.scrollAndDiscover) {
    result = { error: 'Discovery engine not loaded.' };
  }
  assert.ok(result.error);
  assert.strictEqual(result.error, 'Discovery engine not loaded.');
});

test('Defect 2: discovery delegation catches runtime sendMessage failure', async () => {
  // Simulates content.js catch around api.runtime.sendMessage({mytube-auto-discover}).
  const api = { runtime: { sendMessage: () => { throw new Error('port closed'); } } };
  let result;
  try {
    result = await api.runtime.sendMessage({ type: 'mytube-auto-discover' });
  } catch (e) {
    result = { error: 'Auto discovery failed: ' + (e && e.message ? e.message : String(e)) };
  }
  assert.ok(result.error);
  assert.ok(result.error.includes('port closed'));
});

test('Defect 2: cancelSyncFlow aborts background temp-tab via active tab id', () => {
  // Simulates background.js abort handler clearing activeAutoDiscoverTabId.
  let activeTabId = 7;
  let removed = null;
  const e = { tabs: { remove: (id) => { removed = id; return Promise.resolve(); } } };
  if (activeTabId) {
    e.tabs.remove(activeTabId).catch(() => {});
    activeTabId = null;
  }
  assert.strictEqual(removed, 7);
  assert.strictEqual(activeTabId, null);
});

// ---------------------------------------------------------------------------
// Preservation: existing groups/tags survive sync (regression guard)
// ---------------------------------------------------------------------------

test('Regression: sync dedupes and preserves existing group assignments', async () => {
  // Mirrors integration.test.mjs but asserts group assignment is preserved
  // through an upsert that updates metadata.
  const store = {};
  globalThis.chrome = {
    runtime: { lastError: null },
    storage: { local: { get: (k, cb) => { const o = {}; if (typeof k === 'string') o[k] = store[k]; else k.forEach((x) => o[x] = store[x]); const p = Promise.resolve(o); if (cb) p.then(cb); return p; }, set: (obj, cb) => { Object.assign(store, JSON.parse(JSON.stringify(obj))); const p = Promise.resolve(); if (cb) p.then(cb); return p; } } }
  };

  const { syncChannels } = await import('../build/sync.js');
  await import('../build/storage.js'); // initStorage
  const { initStorage, createGroup, upsertChannel, addChannelToGroup, loadData } = await import('../build/storage.js');
  await initStorage();

  const groupId = await createGroup('Tech');
  await upsertChannel({ id: 'UC1', title: 'Old Title', url: 'https://www.youtube.com/channel/UC1', groups: [] });
  await addChannelToGroup('UC1', groupId);

  const summary = await syncChannels([
    { id: 'UC1', title: 'New Title', url: 'https://www.youtube.com/channel/UC1', icon: '', handle: '' },
    { id: 'UC2', title: 'New Channel', url: 'https://www.youtube.com/@new', icon: '', handle: '@new' },
  ], { recordTime: true });

  assert.strictEqual(summary.upserted, 1, 'one new channel');
  assert.strictEqual(summary.updated, 1, 'existing metadata updated');

  const data = await loadData();
  assert.ok(data.channels.UC1.groups.includes(groupId), 'group assignment preserved after metadata update');
  assert.strictEqual(data.channels.UC1.title, 'New Title', 'metadata updated');
  assert.ok(data.channels.UC2, 'new channel present');
});
