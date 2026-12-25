// tests/playback.test.js - Unit tests for TubeNexus AI Play All engine.
// Pure, DOM-free unit tests for TubeNexusPlayback.
// Runs in Node.

const test = require('node:test');
const assert = require('node:assert');

// Load playback.js UMD into the current (Node) context so TubeNexusPlayback is exposed
// on the same globalThis.
(function () {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const src = fs.readFileSync(require('node:path').join(__dirname, '..', 'build', 'playback.js'), 'utf8');
  vm.runInThisContext(src);
})();

const Playback = globalThis.TubeNexusPlayback;

const videos = [
  { id: 'v1', title: 'Alpha', pubMs: 1000, channelTitle: 'Ch A', thumbnail: '' },
  { id: 'v2', title: 'Beta', pubMs: 2000, channelTitle: 'Ch B', thumbnail: '' },
  { id: 'v3', title: 'Gamma', pubMs: 1500, channelTitle: 'Ch A', thumbnail: '' },
  { id: 'v2dup', title: 'Beta (dup channel)', pubMs: 2500, channelTitle: 'Ch C', thumbnail: '', id: 'v2' }, // same id as v2
  { id: 'v4', title: 'Delta', pubMs: 3000, channelTitle: 'Ch D', thumbnail: '' },
];

const watchedStore = {
  isWatched: (vid) => vid === 'v1' || vid === 'v4',
};

test('playback: buildPlayQueue dedupes video IDs', () => {
  const result = Playback.buildPlayQueue({}, {}, videos, null, { mode: Playback.PLAY_ALL, sort: Playback.SORT_NEWEST });
  // v2 appears twice (v2 and v2dup) -> dedup to one
  const ids = result.videos.map((v) => v.id);
  assert.strictEqual(ids.filter((id) => id === 'v2').length, 1);
  assert.strictEqual(result.count, 4);
});

test('playback: buildPlayQueue newest first', () => {
  const result = Playback.buildPlayQueue({}, {}, videos, null, { mode: Playback.PLAY_ALL, sort: Playback.SORT_NEWEST });
  assert.deepStrictEqual(result.videoIds, ['v4', 'v2', 'v3', 'v1']);
});

test('playback: buildPlayQueue oldest first', () => {
  const result = Playback.buildPlayQueue({}, {}, videos, null, { mode: Playback.PLAY_ALL, sort: Playback.SORT_OLDEST });
  assert.deepStrictEqual(result.videoIds, ['v1', 'v3', 'v2', 'v4']);
});

test('playback: buildPlayQueue excludes watched', () => {
  const result = Playback.buildPlayQueue({}, {}, videos, watchedStore, { mode: Playback.PLAY_UNWATCHED, sort: Playback.SORT_NEWEST, excludeWatched: true });
  assert.deepStrictEqual(result.videoIds, ['v2', 'v3']);
});

test('playback: buildPlayQueue shuffle is deterministic with seed', () => {
  const r1 = Playback.buildPlayQueue({}, {}, videos, null, { mode: Playback.PLAY_ALL, sort: Playback.SORT_SHUFFLE, seed: 123 });
  const r2 = Playback.buildPlayQueue({}, {}, videos, null, { mode: Playback.PLAY_ALL, sort: Playback.SORT_SHUFFLE, seed: 123 });
  assert.deepStrictEqual(r1.videoIds, r2.videoIds);
  assert.strictEqual(r1.videoIds.length, 4);
});

test('playback: buildPlayQueue query filter', () => {
  const result = Playback.buildPlayQueue({}, {}, videos, null, { mode: Playback.PLAY_ALL, sort: Playback.SORT_NEWEST, query: 'alpha' });
  assert.deepStrictEqual(result.videoIds, ['v1']);
});

test('playback: buildPlayQueue date range filter', () => {
  const result = Playback.buildPlayQueue({}, {}, videos, null, { mode: Playback.PLAY_ALL, sort: Playback.SORT_NEWEST, afterMs: 1400, beforeMs: 2600 });
  assert.deepStrictEqual(result.videoIds, ['v2', 'v3']);
});

test('playback: playAll returns ordered video ID array', () => {
  const q = Playback.buildPlayQueue({}, {}, videos, null, { mode: Playback.PLAY_ALL, sort: Playback.SORT_NEWEST });
  const ids = Playback.playAll(q);
  assert.deepStrictEqual(ids, q.videoIds);
});

test('playback: addToDeckQueue dedups and appends entries', () => {
  const existing = [{ id: 'q1', videoId: 'v1', title: 'Existing' }];
  const next = Playback.buildPlayQueue({}, {}, videos, null, { mode: Playback.PLAY_ALL, sort: Playback.SORT_NEWEST });
  const queue = Playback.addToDeckQueue(existing, next.videos);
  // v1 already in queue, should not duplicate; v2,v3,v4 added
  const v1count = queue.filter((e) => e.videoId === 'v1').length;
  assert.strictEqual(v1count, 1);
  assert.strictEqual(queue.length, 4); // v1 + v2 + v3 + v4
  assert.strictEqual(queue[0].videoId, 'v1'); // preserve existing queue state first
});

test('playback: openVideoOnYouTube returns watch URL', () => {
  assert.strictEqual(Playback.openVideoOnYouTube('abc123'), 'https://www.youtube.com/watch?v=abc123');
  assert.strictEqual(Playback.openVideoOnYouTube(''), '');
  assert.strictEqual(Playback.openVideoOnYouTube(null), '');
});

test('playback: openPlaylistOnYouTube builds multi-video URL', () => {
  const url = Playback.openPlaylistOnYouTube(['v1', 'v2', 'v3']);
  assert.ok(url.startsWith('https://www.youtube.com/watch?v=v1'));
  assert.ok(url.includes('&v=v2'));
  assert.ok(url.includes('&v=v3'));
  assert.strictEqual(Playback.openPlaylistOnYouTube([]), '');
});

test('playback: constants exported', () => {
  assert.strictEqual(Playback.PLAY_ALL, 'playAll');
  assert.strictEqual(Playback.PLAY_UNWATCHED, 'playUnwatched');
  assert.strictEqual(Playback.SORT_NEWEST, 'newest');
  assert.strictEqual(Playback.SORT_OLDEST, 'oldest');
  assert.strictEqual(Playback.SORT_SHUFFLE, 'shuffle');
});
