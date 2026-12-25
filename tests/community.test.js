// tests/community.test.js - Unit tests for TubeNexus AI Community Posts Engine
const test = require('node:test');
const assert = require('node:assert');
const Community = require('../build/community.js');

test('Community: exports expected constants', () => {
  assert.strictEqual(Community.SOURCE_FALLBACK, 'fallback');
  assert.strictEqual(Community.SOURCE_OFFICIAL, 'official');
  assert.strictEqual(Community.POST_STATUS_UNREAD, 'unread');
  assert.strictEqual(Community.POST_STATUS_READ, 'read');
  assert.strictEqual(Community.STORAGE_KEY, 'myTubeCommunityReadData');
  assert.ok(Community.DEFAULT_TTL_MS > 0);
  assert.ok(Community.DEFAULT_CONCURRENCY > 0);
});

test('Community: channelPostsUrl builds channel posts URL', () => {
  const url = Community.channelPostsUrl('UCxyz123');
  assert.strictEqual(url, 'https://www.youtube.com/channel/UCxyz123/posts');
});

test('Community: parseCommunityPost parses valid post', () => {
  const raw = {
    id: 'post1',
    channelId: 'UCxyz123',
    channelName: 'Test Channel',
    channelAvatar: 'https://example.com/avatar.jpg',
    publishedAt: '2026-01-01T00:00:00Z',
    pubMs: 1767225600000,
    text: 'Hello community!',
    images: ['https://example.com/img1.jpg'],
    postUrl: 'https://www.youtube.com/post/post1',
    engagement: { likes: 10, comments: 2 },
    source: 'fallback',
    status: 'unread',
  };
  const p = Community.parseCommunityPost(raw);
  assert.strictEqual(p.id, 'post1');
  assert.strictEqual(p.channelId, 'UCxyz123');
  assert.strictEqual(p.channelName, 'Test Channel');
  assert.strictEqual(p.channelAvatar, 'https://example.com/avatar.jpg');
  assert.strictEqual(p.text, 'Hello community!');
  assert.deepStrictEqual(p.images, ['https://example.com/img1.jpg']);
  assert.strictEqual(p.postUrl, 'https://www.youtube.com/post/post1');
  assert.strictEqual(p.engagement.likes, 10);
  assert.strictEqual(p.engagement.comments, 2);
  assert.strictEqual(p.source, 'fallback');
  assert.strictEqual(p.status, 'unread');
  assert.strictEqual(p.pubMs, 1767225600000);
});

test('Community: parseCommunityPost rejects missing id or channelId', () => {
  assert.strictEqual(Community.parseCommunityPost({ channelId: 'UC1', text: 'x' }), null);
  assert.strictEqual(Community.parseCommunityPost({ id: 'p1', text: 'x' }), null);
  assert.strictEqual(Community.parseCommunityPost(null), null);
  assert.strictEqual(Community.parseCommunityPost({}), null);
});

test('Community: parseCommunityPost applies defaults', () => {
  const p = Community.parseCommunityPost({ id: 'p1', channelId: 'c1' });
  assert.strictEqual(p.text, '');
  assert.deepStrictEqual(p.images, []);
  assert.strictEqual(p.engagement.likes, 0);
  assert.strictEqual(p.engagement.comments, 0);
  assert.strictEqual(p.source, 'fallback');
  assert.strictEqual(p.status, 'unread');
  assert.strictEqual(p.pubMs, null);
});

test('Community: dedupeCommunityPosts removes duplicates by id', () => {
  const posts = [
    Community.parseCommunityPost({ id: 'p1', channelId: 'c1', text: 'a', pubMs: 100 }),
    Community.parseCommunityPost({ id: 'p2', channelId: 'c1', text: 'b', pubMs: 200 }),
    Community.parseCommunityPost({ id: 'p1', channelId: 'c2', text: 'a dup', pubMs: 50 }),
  ];
  const deduped = Community.dedupeCommunityPosts(posts);
  assert.strictEqual(deduped.length, 2);
  const p1 = deduped.find((p) => p.id === 'p1');
  // Keeps earliest publication (pubMs 50)
  assert.strictEqual(p1.text, 'a dup');
});

test('Community: filterCommunityPosts by query', () => {
  const posts = [
    Community.parseCommunityPost({ id: 'p1', channelId: 'c1', channelName: 'Alpha', text: 'Hello world', pubMs: 100 }),
    Community.parseCommunityPost({ id: 'p2', channelId: 'c1', channelName: 'Beta', text: 'Goodbye world', pubMs: 200 }),
  ];
  const filtered = Community.filterCommunityPosts(posts, { query: 'hello' });
  assert.strictEqual(filtered.length, 1);
  assert.strictEqual(filtered[0].id, 'p1');
});

test('Community: filterCommunityPosts by channelId', () => {
  const posts = [
    Community.parseCommunityPost({ id: 'p1', channelId: 'c1', text: 'a', pubMs: 100 }),
    Community.parseCommunityPost({ id: 'p2', channelId: 'c2', text: 'b', pubMs: 200 }),
  ];
  const filtered = Community.filterCommunityPosts(posts, { channelId: 'c2' });
  assert.strictEqual(filtered.length, 1);
  assert.strictEqual(filtered[0].id, 'p2');
});

test('Community: filterCommunityPosts by status', () => {
  const posts = [
    Community.parseCommunityPost({ id: 'p1', channelId: 'c1', text: 'a', pubMs: 100, status: 'read' }),
    Community.parseCommunityPost({ id: 'p2', channelId: 'c1', text: 'b', pubMs: 200, status: 'unread' }),
  ];
  const filtered = Community.filterCommunityPosts(posts, { status: 'unread' });
  assert.strictEqual(filtered.length, 1);
  assert.strictEqual(filtered[0].id, 'p2');
});

test('Community: filterCommunityPosts by date range', () => {
  const posts = [
    Community.parseCommunityPost({ id: 'p1', channelId: 'c1', text: 'a', pubMs: 100 }),
    Community.parseCommunityPost({ id: 'p2', channelId: 'c1', text: 'b', pubMs: 200 }),
    Community.parseCommunityPost({ id: 'p3', channelId: 'c1', text: 'c', pubMs: 300 }),
  ];
  const filtered = Community.filterCommunityPosts(posts, { afterMs: 150, beforeMs: 250 });
  assert.strictEqual(filtered.length, 1);
  assert.strictEqual(filtered[0].id, 'p2');
});

test('Community: sortCommunityPosts newest first', () => {
  const posts = [
    Community.parseCommunityPost({ id: 'p1', channelId: 'c1', text: 'a', pubMs: 100 }),
    Community.parseCommunityPost({ id: 'p2', channelId: 'c1', text: 'b', pubMs: 300 }),
    Community.parseCommunityPost({ id: 'p3', channelId: 'c1', text: 'c', pubMs: 200 }),
  ];
  const sorted = Community.sortCommunityPosts(posts, 'newest');
  assert.deepStrictEqual(sorted.map((p) => p.id), ['p2', 'p3', 'p1']);
});

test('Community: sortCommunityPosts oldest first', () => {
  const posts = [
    Community.parseCommunityPost({ id: 'p1', channelId: 'c1', text: 'a', pubMs: 100 }),
    Community.parseCommunityPost({ id: 'p2', channelId: 'c1', text: 'b', pubMs: 300 }),
  ];
  const sorted = Community.sortCommunityPosts(posts, 'oldest');
  assert.deepStrictEqual(sorted.map((p) => p.id), ['p1', 'p2']);
});

test('Community: CommunityCache set/get/clear', () => {
  const cache = new Community.CommunityCache(50);
  cache.set('c1', [{ id: 'p1', channelId: 'c1', text: 'x' }]);
  assert.ok(cache.has('c1'));
  const got = cache.get('c1');
  assert.strictEqual(got.length, 1);
  assert.strictEqual(got[0].id, 'p1');

  cache.clear();
  assert.strictEqual(cache.size(), 0);
  assert.strictEqual(cache.has('c1'), false);
});

test('Community: CommunityReadStore markRead/isRead', () => {
  const store = new Community.CommunityReadStore();
  assert.strictEqual(store.isRead('p1'), false);
  assert.strictEqual(store.markRead('p1'), true);
  assert.strictEqual(store.isRead('p1'), true);
  assert.strictEqual(store.markRead('p1'), false); // already read
  assert.strictEqual(store.size(), 1);
});

test('Community: CommunityReadStore markUnread', () => {
  const store = new Community.CommunityReadStore();
  store.markRead('p1');
  assert.strictEqual(store.markUnread('p1'), true);
  assert.strictEqual(store.isRead('p1'), false);
  assert.strictEqual(store.markUnread('p1'), false); // already unread
});

test('Community: CommunityReadStore export/import roundtrip', () => {
  const store = new Community.CommunityReadStore();
  store.markRead('p1');
  store.markRead('p2');
  const exported = store.export();
  assert.ok(Number.isFinite(exported.p1.readAt) && exported.p1.readAt > 0);

  const store2 = new Community.CommunityReadStore();
  store2.import({ myTubeCommunityReadData: exported });
  assert.strictEqual(store2.size(), 2);
  assert.strictEqual(store2.isRead('p1'), true);
  assert.strictEqual(store2.isRead('p2'), true);
});

test('Community: defaultFetchFn returns empty fallback', async () => {
  const posts = await Community.defaultFetchFn('UCxyz123');
  assert.deepStrictEqual(posts, []);
});

test('Community: fetchGroupCommunityPosts with no channels returns empty', async () => {
  const result = await Community.fetchGroupCommunityPosts({}, 'g1', Community.defaultFetchFn, { concurrency: 1 });
  assert.deepStrictEqual(result.posts, []);
  assert.deepStrictEqual(result.channelIds, []);
});

test('Community: fetchGroupCommunityPosts deduplicates across channels', async () => {
  const sharedPost = { id: 'shared', channelId: 'c1', text: 'shared post', pubMs: 100 };
  const fetchFn = async (channelId) => {
    if (channelId === 'c1') return [Community.parseCommunityPost(sharedPost)];
    if (channelId === 'c2') return [Community.parseCommunityPost({ ...sharedPost, channelId: 'c2' })];
    return [];
  };
  const groups = {
    g1: { id: 'g1', name: 'G1', parentId: null, channels: ['c1', 'c2'] },
  };
  const result = await Community.fetchGroupCommunityPosts(groups, 'g1', fetchFn, { concurrency: 2 });
  assert.strictEqual(result.posts.length, 1); // deduped by id
  assert.deepStrictEqual(result.channelIds, ['c1', 'c2']);
});

test('Community: fetchGroupCommunityPosts handles cancellation', async () => {
  const controller = new AbortController();
  const fetchFn = async () => {
    return new Promise((resolve, reject) => {
      if (controller.signal.aborted) { reject(new Error('Aborted')); return; }
      controller.signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
      setTimeout(() => resolve([]), 5000);
    });
  };
  const groups = {
    g1: { id: 'g1', name: 'G1', parentId: null, channels: ['c1'] },
  };
  const promise = Community.fetchGroupCommunityPosts(groups, 'g1', fetchFn, { signal: controller.signal, concurrency: 1 });
  setTimeout(() => controller.abort(), 50);
  const result = await promise;
  assert.ok(result.errors.size > 0, 'expected abort error recorded');
  assert.strictEqual(result.posts.length, 0);
});

test('Community: fetchGroupCommunityPosts includes nested subgroup channels', async () => {
  let called = [];
  const fetchFn = async (channelId) => {
    called.push(channelId);
    return [];
  };
  const groups = {
    g1: { id: 'g1', name: 'Parent', parentId: null, channels: ['c1'] },
    g2: { id: 'g2', name: 'Child', parentId: 'g1', channels: ['c2'] },
    g3: { id: 'g3', name: 'Unrelated', parentId: null, channels: ['c3'] },
  };
  await Community.fetchGroupCommunityPosts(groups, 'g1', fetchFn, { concurrency: 2 });
  assert.ok(called.includes('c1'));
  assert.ok(called.includes('c2'));
  assert.ok(!called.includes('c3'));
});
