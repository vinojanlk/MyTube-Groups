// tests/deck.test.js - Nexus Deck regression tests.
// Pure, DOM-free unit tests for the DeckState / column / layout / queue logic.
// Runs in Node with mocked TubeNexusFeed / MyTubeCore / TubeNexusWatched globals.

const test = require('node:test');
const assert = require('node:assert');

// Load deck.js UMD into the current (Node) context so TubeNexusDeck is exposed
// on the same globalThis, avoiding cross-realm array comparison issues.
(function () {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const src = fs.readFileSync(require('node:path').join(__dirname, '..', 'build', 'deck.js'), 'utf8');

  // Globals that deck.js references at call time (same realm as this test file).
  globalThis.TubeNexusFeed = {
    getGroupChannelIds: (groups, gid) => {
      const out = new Set();
      const seen = new Set([gid]);
      const stack = [gid];
      while (stack.length) {
        const cur = stack.pop();
        const g = groups && groups[cur];
        if (g && g.channels) for (const c of g.channels) out.add(c);
        if (groups) for (const [id, gg] of Object.entries(groups)) if (gg.parentId === cur && !seen.has(id)) { seen.add(id); stack.push(id); if (gg.channels) for (const c of gg.channels) out.add(c); }
      }
      return [...out];
    },
    dedupeVideos: (videos) => [...new Map(videos.map((v) => [v.id, v])).values()],
    filterVideos: (videos, opts) => videos,
    sortVideos: (videos, sort) => [...videos].sort((a, b) => (b.pubMs || 0) - (a.pubMs || 0)),
    fetchChannelFeeds: async (channelIds, fetchFn, opts) => {
      const results = new Map(); const errors = new Map();
      for (const id of channelIds) {
        try { results.set(id, await fetchFn(id)); } catch (e) { errors.set(id, e.message); }
      }
      return { results, errors };
    },
  };
  globalThis.TubeNexusWatched = {
    WatchedStore: class { constructor(){this.history=new Map();this.byChannel=new Map();} isWatched(v){return this.history.has(v);} markWatched(v,c,t){if(this.history.has(v)) return false; this.history.set(v,{watchedAt:t||Date.now(),channelId:c}); if(c){let s=this.byChannel.get(c);if(!s){s=new Set();this.byChannel.set(c,s);} s.add(v);} return true;} markUnwatched(v){const r=this.history.get(v); if(!r) return false; this.history.delete(v); if(r.channelId){const s=this.byChannel.get(r.channelId); if(s){s.delete(v); if(s.size===0) this.byChannel.delete(r.channelId);} } return true;} scheduleSave(){}},
    normalizeSettings: (r) => {
      const src = r || {};
      let threshold = Number(src.completionThreshold);
      if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 100) threshold = 85;
      return {
        autoTrackingEnabled: Boolean(src.autoTrackingEnabled),
        completionThreshold: threshold,
        dimWatched: Boolean(src.dimWatched),
        hideWatched: Boolean(src.hideWatched),
      };
    },
  };

  vm.runInThisContext(src);
})();

const Deck = globalThis.TubeNexusDeck;
const assertThrows = (fn, msg) => assert.throws(fn, msg);
const fakeFeedCache = { has: () => false, get: () => null, set: () => {} };

test('deck: DeckState defaults', () => {
  const s = new Deck.DeckState();
  assert.strictEqual(s.columns.size, 0);
  assert.deepStrictEqual(s.columnOrder, []);
  assert.strictEqual(s.activeLayoutId, null);
  assert.deepStrictEqual(s.queue, []);
});

test('deck: defaultColumn / defaultLayout', () => {
  const c = Deck.defaultColumn({ title: 'Test', width: 400 });
  assert.strictEqual(c.title, 'Test');
  assert.strictEqual(c.width, 400);
  assert.ok(c.id);
  assert.strictEqual(c.source, Deck.SOURCE_GROUP);

  const l = Deck.defaultLayout({ name: 'Layout A' });
  assert.strictEqual(l.name, 'Layout A');
  assert.ok(l.id);
});

test('deck: add / remove column', () => {
  const s = new Deck.DeckState();
  const id = Deck.defaultColumn({ title: 'A' }).id;
  s.columns.set(id, Deck.defaultColumn({ title: 'A', id }));
  s.columnOrder.push(id);
  assert.strictEqual(s.columns.size, 1);
  s.columns.delete(id);
  s.columnOrder = s.columnOrder.filter((x) => x !== id);
  assert.strictEqual(s.columns.size, 0);
});

test('deck: MAX_COLUMNS limit', () => {
  const s = new Deck.DeckState();
  for (let i = 0; i < Deck.MAX_COLUMNS; i++) {
    const c = Deck.defaultColumn({ title: 'C' + i, id: 'c' + i });
    s.columns.set(c.id, c);
    s.columnOrder.push(c.id);
  }
  assert.strictEqual(s.columns.size, Deck.MAX_COLUMNS);
  assert.strictEqual(Deck.MAX_COLUMNS, 30);
});

test('deck: reorderColumns', () => {
  const order = ['a', 'b', 'c', 'd'];
  let r = Deck.reorderColumns(order, 0, 2);
  assert.deepStrictEqual(r, ['b', 'c', 'a', 'd']);
  r = Deck.reorderColumns(order, 3, 0);
  assert.deepStrictEqual(r, ['d', 'a', 'b', 'c']);
  // out of range unchanged
  r = Deck.reorderColumns(order, -1, 1);
  assert.deepStrictEqual(r, order);
});

test('deck: adjustColumnWidth clamps', () => {
  const cols = new Map([['c1', Deck.defaultColumn({ id: 'c1', width: 200 })]]);
  let out = Deck.adjustColumnWidth(cols, 'c1', 500);
  assert.strictEqual(out.get('c1').width, 500);
  out = Deck.adjustColumnWidth(cols, 'c1', 50); // below min
  assert.strictEqual(out.get('c1').width, Deck.MIN_COLUMN_WIDTH);
  out = Deck.adjustColumnWidth(cols, 'c1', 9999); // above max
  assert.strictEqual(out.get('c1').width, 1200);
  // unknown id unchanged
  out = Deck.adjustColumnWidth(cols, 'nope', 300);
  assert.strictEqual(out.get('c1').width, 1200);
});

test('deck: resolveChannelIdsForColumn group', () => {
  const data = {
    groups: {
      g1: { id: 'g1', channels: ['ch1', 'ch2'], parentId: null },
      g2: { id: 'g2', channels: ['ch3'], parentId: 'g1' },
    },
    channels: { ch1: {}, ch2: {}, ch3: {} },
  };
  const col = Deck.defaultColumn({ source: Deck.SOURCE_GROUP, sourceId: 'g1' });
  const ids = Deck.resolveChannelIdsForColumn(col, data);
  assert.ok(ids.includes('ch1'));
  assert.ok(ids.includes('ch2'));
  assert.ok(ids.includes('ch3'));
});

test('deck: resolveChannelIdsForColumn channel', () => {
  const data = { groups: {}, channels: { ch9: {} } };
  const col = Deck.defaultColumn({ source: Deck.SOURCE_CHANNEL, sourceId: 'ch9' });
  const ids = Deck.resolveChannelIdsForColumn(col, data);
  assert.deepStrictEqual(ids, ['ch9']);
});

test('deck: resolveChannelIdsForColumn tags AND', () => {
  const data = {
    groups: {},
    channels: {
      c1: { id: 'c1', tags: ['t1', 't2'] },
      c2: { id: 'c2', tags: ['t1'] },
      c3: { id: 'c3', tags: ['t2'] },
    },
  };
  const col = Deck.defaultColumn({ source: Deck.SOURCE_TAGS, sourceIds: ['t1', 't2'] });
  const ids = Deck.resolveChannelIdsForColumn(col, data);
  assert.deepStrictEqual(ids, ['c1']);
});

test('deck: fetchColumnVideos empty source', async () => {
  const col = Deck.defaultColumn({ source: Deck.SOURCE_GROUP, sourceId: 'missing' });
  const result = await Deck.fetchColumnVideos(col, { groups: {}, channels: {} }, fakeFeedCache, async () => [], {});
  assert.deepStrictEqual(result.videos, []);
});

test('deck: queueAdd / queueRemove / queueReorder / queueClear / queuePlayNext', () => {
  let q = Deck.queueAdd([], { videoId: 'v1', title: 'T1' });
  assert.strictEqual(q.length, 1);
  q = Deck.queueAdd(q, { videoId: 'v2', title: 'T2' });
  assert.strictEqual(q.length, 2);
  // duplicate ignored
  q = Deck.queueAdd(q, { videoId: 'v1', title: 'T1' });
  assert.strictEqual(q.length, 2);

  q = Deck.queueRemove(q, 'v1');
  assert.strictEqual(q.length, 1);
  assert.strictEqual(q[0].videoId, 'v2');

  q = Deck.queueAdd(q, { videoId: 'v3', title: 'T3' });
  q = Deck.queueReorder(q, 1, 0);
  assert.strictEqual(q[0].videoId, 'v3');

  q = Deck.queuePlayNext(q, 'v2');
  assert.strictEqual(q[0].videoId, 'v2');

  q = Deck.queueClear(q);
  assert.strictEqual(q.length, 0);
});

test('deck: saveLayout / deleteLayout', () => {
  let layouts = new Map();
  layouts = Deck.saveLayout(layouts, { id: 'l1', name: 'One' });
  assert.strictEqual(layouts.size, 1);
  assert.strictEqual(layouts.get('l1').name, 'One');
  layouts = Deck.saveLayout(layouts, { id: 'l1', name: 'One Updated' });
  assert.strictEqual(layouts.size, 1);
  assert.strictEqual(layouts.get('l1').name, 'One Updated');
  layouts = Deck.deleteLayout(layouts, 'l1');
  assert.strictEqual(layouts.size, 0);
});

test('deck: filterOutWatched / countUnwatched', () => {
  const store = new (globalThis.TubeNexusWatched.WatchedStore)();
  store.markWatched('v1');
  const videos = [{ id: 'v1' }, { id: 'v2' }, { id: 'v3' }];
  const filtered = Deck.filterOutWatched(videos, store);
  assert.deepStrictEqual(filtered.map((v) => v.id), ['v2', 'v3']);
  assert.strictEqual(Deck.countUnwatched(videos, store), 2);
  assert.strictEqual(Deck.countUnwatched(videos, null), 3);
});

test('deck: filterOutWatched no store returns all', () => {
  const videos = [{ id: 'v1' }, { id: 'v2' }];
  assert.deepStrictEqual(Deck.filterOutWatched(videos, null).map((v) => v.id), ['v1', 'v2']);
});

test('deck: normalizeSettings clamps threshold', () => {
  const s = globalThis.TubeNexusWatched.normalizeSettings({ completionThreshold: 150 });
  assert.strictEqual(s.completionThreshold, 85);
  const s2 = globalThis.TubeNexusWatched.normalizeSettings({ completionThreshold: 50 });
  assert.strictEqual(s2.completionThreshold, 50);
});

// Integration-ish: DeckState export/import roundtrip
test('deck: DeckState load roundtrip', () => {
  const s = new Deck.DeckState();
  const c = Deck.defaultColumn({ title: 'X', source: Deck.SOURCE_CHANNEL, sourceId: 'ch1' });
  s.columns.set(c.id, c);
  s.columnOrder.push(c.id);
  s.layouts.set('l1', Deck.defaultLayout({ id: 'l1', name: 'L1' }));
  s.activeLayoutId = 'l1';
  s.queue = Deck.queueAdd([], { videoId: 'vq', title: 'Q' });

  const exported = s.export();
  assert.strictEqual(exported.columns.length, 1);
  assert.strictEqual(exported.queue.length, 1);
  assert.strictEqual(exported.activeLayoutId, 'l1');

  const s2 = new Deck.DeckState();
  const loaded = s2.load({ [Deck.DECK_STORAGE_KEY]: exported, [Deck.PLAYBACK_QUEUE_KEY]: exported.queue });
  assert.strictEqual(loaded, 1);
  assert.strictEqual(s2.columns.size, 1);
  assert.strictEqual(s2.activeLayoutId, 'l1');
  assert.strictEqual(s2.queue.length, 1);
});

test('deck: constants', () => {
  assert.strictEqual(Deck.DEFAULT_COLUMN_WIDTH, 320);
  assert.strictEqual(Deck.MIN_COLUMN_WIDTH, 180);
  assert.strictEqual(Deck.SOURCE_GROUP, 'group');
  assert.strictEqual(Deck.SOURCE_CHANNEL, 'channel');
  assert.strictEqual(Deck.SOURCE_TAGS, 'tags');
  assert.strictEqual(Deck.SOURCE_SMART_FILTER, 'smartFilter');
  assert.strictEqual(Deck.SOURCE_PLAYLIST, 'playlist');
});
