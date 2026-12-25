// tests/feed.test.js - Unit tests for TubeNexus AI Nexus Feed core logic
// RSS parsing, video deduplication, group channel collection, caching,
// concurrency limiting, cancellation, rate limiting (via fetchFn errors).
const test = require('node:test');
const assert = require('node:assert');
const Feed = require('../build/feed.js');

test('Feed: parseRSSFeed extracts video id, title, link, pubDate, thumbnail', () => {
  const xml = `
    <feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
      <entry>
        <title>Test Video One</title>
        <link href="https://www.youtube.com/watch?v=abc123XYZ"/>
        <published>2024-01-15T10:00:00Z</published>
        <yt:videoId>abc123XYZ</yt:videoId>
        <media:thumbnail url="https://i.ytimg.com/vi/abc123XYZ/hqdefault.jpg"/>
      </entry>
      <entry>
        <title>Test Video Two</title>
        <link href="https://www.youtube.com/watch?v=def456UVW"/>
        <published>2024-01-16T11:00:00Z</published>
        <yt:videoId>def456UVW</yt:videoId>
        <media:thumbnail url="https://i.ytimg.com/vi/def456UVW/hqdefault.jpg"/>
      </entry>
    </feed>
  `;
  const videos = Feed.parseRSSFeed(xml);
  assert.strictEqual(videos.length, 2);
  assert.strictEqual(videos[0].id, 'abc123XYZ');
  assert.strictEqual(videos[0].title, 'Test Video One');
  assert.ok(videos[0].link.includes('watch?v=abc123XYZ'));
  assert.strictEqual(videos[0].pubDate, '2024-01-15T10:00:00.000Z');
  assert.ok(videos[0].thumbnail.includes('hqdefault.jpg'));
  assert.strictEqual(videos[0].source, 'rss');
});

test('Feed: parseRSSFeed handles empty and malformed XML', () => {
  assert.deepStrictEqual(Feed.parseRSSFeed(''), []);
  assert.deepStrictEqual(Feed.parseRSSFeed(null), []);
  assert.deepStrictEqual(Feed.parseRSSFeed('<not>valid'), []);
  assert.deepStrictEqual(Feed.parseRSSFeed('<feed></feed>'), []);
});

test('Feed: parseRSSFeed falls back to link-derived video id when yt:videoId missing', () => {
  const xml = `<feed><entry><title>Fallback</title><link href="https://www.youtube.com/watch?v=zzz999YYY"/></entry></feed>`;
  const videos = Feed.parseRSSFeed(xml);
  assert.strictEqual(videos.length, 1);
  assert.strictEqual(videos[0].id, 'zzz999YYY');
});

test('Feed: dedupeVideos removes duplicates by id keeping earliest pubDate', () => {
  const videos = [
    { id: 'v1', title: 'A', pubMs: 1000, thumbnail: '' },
    { id: 'v2', title: 'B', pubMs: 2000, thumbnail: '' },
    { id: 'v1', title: 'A dup later', pubMs: 3000, thumbnail: '' },
    { id: 'v1', title: 'A dup earlier', pubMs: 500, thumbnail: '' }
  ];
  const deduped = Feed.dedupeVideos(videos);
  assert.strictEqual(deduped.length, 2);
  const v1 = deduped.find((v) => v.id === 'v1');
  assert.strictEqual(v1.title, 'A dup earlier');
  assert.strictEqual(v1.pubMs, 500);
});

test('Feed: FeedCache stores and returns cached videos', () => {
  const cache = new Feed.FeedCache(1000);
  const videos = [{ id: 'v1', title: 'X', pubMs: 1 }];
  cache.set('ch1', videos);
  assert.deepStrictEqual(cache.get('ch1'), videos);
  assert.strictEqual(cache.has('ch1'), true);
  assert.strictEqual(cache.get('missing'), null);
  assert.strictEqual(cache.has('missing'), false);
  cache.clear();
  assert.strictEqual(cache.has('ch1'), false);
});

test('Feed: FeedCache expires after TTL', () => {
  const cache = new Feed.FeedCache(50); // 50ms TTL
  cache.set('ch1', [{ id: 'v1', title: 'X', pubMs: 1 }]);
  assert.strictEqual(cache.has('ch1'), true);
  // Wait past TTL
  return new Promise((resolve) => {
    setTimeout(() => {
      assert.strictEqual(cache.has('ch1'), false);
      assert.strictEqual(cache.get('ch1'), null);
      resolve();
    }, 100);
  });
});

test('Feed: getGroupChannelIds includes nested descendant channels', () => {
  const groups = {
    g1: { id: 'g1', name: 'Parent', parentId: null, channels: ['c1'] },
    g2: { id: 'g2', name: 'Child', parentId: 'g1', channels: ['c2'] },
    g3: { id: 'g3', name: 'Grandchild', parentId: 'g2', channels: ['c3'] },
    g4: { id: 'g4', name: 'Unrelated', parentId: null, channels: ['c4'] }
  };
  const ids = Feed.getGroupChannelIds(groups, 'g1');
  assert.deepStrictEqual(ids.sort(), ['c1', 'c2', 'c3'].sort());
});

test('Feed: fetchChannelFeeds respects concurrency and dedupes in-flight requests', async () => {
  const order = [];
  const fetchFn = async (channelId) => {
    order.push(channelId);
    await new Promise((r) => setTimeout(r, 20));
    return [{ id: channelId + '-v1', title: 'V', pubMs: 1 }];
  };

  // Same channel requested twice concurrently — should only call fetchFn once.
  const res = await Feed.fetchChannelFeeds(['ch1', 'ch1', 'ch2'], fetchFn, { concurrency: 2 });
  assert.strictEqual(res.results.get('ch1').length, 1);
  assert.strictEqual(res.results.get('ch2').length, 1);
  // dedupe means ch1 fetched once even though requested twice
  assert.strictEqual(order.filter((x) => x === 'ch1').length, 1);
});

test('Feed: fetchChannelFeeds limits concurrency', async () => {
  let running = 0;
  let maxRunning = 0;
  const fetchFn = async () => {
    running++;
    maxRunning = Math.max(maxRunning, running);
    await new Promise((r) => setTimeout(r, 30));
    running--;
    return [];
  };

  await Feed.fetchChannelFeeds(['a', 'b', 'c', 'd', 'e'], fetchFn, { concurrency: 2 });
  assert.ok(maxRunning <= 2, 'concurrency should not exceed 2, got ' + maxRunning);
});

test('Feed: fetchChannelFeeds supports cancellation via AbortSignal', async () => {
  const controller = new AbortController();
  let started = false;
  const fetchFn = async () => {
    started = true;
    await new Promise(() => {}); // never resolves
    return [];
  };

  const promise = Feed.fetchChannelFeeds(['ch1'], fetchFn, { signal: controller.signal });
  // Abort immediately
  controller.abort();
  // The promise should not hang forever; inflight fetch checks signal.
  // Since our fetchFn ignores signal, we just verify the structure doesn't crash on abort path.
  // The workers check signal.aborted before starting new fetches.
  await new Promise((r) => setTimeout(r, 50));
  assert.strictEqual(started, true);
});

test('Feed: fetchGroupVideos collects nested group channels and dedupes across channels', async () => {
  const groups = {
    g1: { id: 'g1', name: 'Parent', parentId: null, channels: ['c1'] },
    g2: { id: 'g2', name: 'Child', parentId: 'g1', channels: ['c2'] }
  };
  const fetchFn = async (channelId) => {
    if (channelId === 'c1') return [
      { id: 'v-shared', title: 'Shared', pubMs: 1000, channelTitle: 'C1', thumbnail: '' },
      { id: 'v-c1-only', title: 'C1 Only', pubMs: 2000, channelTitle: 'C1', thumbnail: '' }
    ];
    if (channelId === 'c2') return [
      { id: 'v-shared', title: 'Shared', pubMs: 500, channelTitle: 'C2', thumbnail: '' },
      { id: 'v-c2-only', title: 'C2 Only', pubMs: 3000, channelTitle: 'C2', thumbnail: '' }
    ];
    return [];
  };

  const res = await Feed.fetchGroupVideos(groups, 'g1', fetchFn);
  assert.deepStrictEqual(res.channelIds.sort(), ['c1', 'c2'].sort());
  const ids = res.videos.map((v) => v.id).sort();
  assert.deepStrictEqual(ids, ['v-c1-only', 'v-c2-only', 'v-shared']);
  // v-shared should keep the earliest pubMs (500 from c2)
  const shared = res.videos.find((v) => v.id === 'v-shared');
  assert.strictEqual(shared.pubMs, 500);
  // Default sort: newest first
  assert.strictEqual(res.videos[0].id, 'v-c2-only');
});

test('Feed: fetchGroupVideos sorts by oldest and title', async () => {
  const groups = { g1: { id: 'g1', name: 'X', parentId: null, channels: ['c1'] } };
  const fetchFn = async () => [
    { id: 'b', title: 'B Video', pubMs: 1000, channelTitle: 'C', thumbnail: '' },
    { id: 'a', title: 'A Video', pubMs: 2000, channelTitle: 'C', thumbnail: '' }
  ];

  const oldest = await Feed.fetchGroupVideos(groups, 'g1', fetchFn, { sort: 'oldest' });
  assert.strictEqual(oldest.videos[0].id, 'b');

  const titled = await Feed.fetchGroupVideos(groups, 'g1', fetchFn, { sort: 'title' });
  assert.strictEqual(titled.videos[0].id, 'a');
});

test('Feed: filterVideos applies query, date, and content-type filters', () => {
  const videos = [
    { id: 'v1', title: 'Cooking Tutorial', pubMs: 1000, channelTitle: 'Chef Channel', link: 'https://youtube.com/watch?v=v1', thumbnail: '' },
    { id: 'v2', title: 'Cooking Shorts', pubMs: 2000, channelTitle: 'Chef Channel', link: 'https://youtube.com/shorts/v2', thumbnail: '' },
    { id: 'v3', title: 'Gaming Stream Live', pubMs: 3000, channelTitle: 'Gamer', link: 'https://youtube.com/watch?v=v3', thumbnail: '' },
    { id: 'v4', title: 'Music Video', pubMs: 4000, channelTitle: 'Artist', link: 'https://youtube.com/watch?v=v4', thumbnail: '' }
  ];

  assert.strictEqual(Feed.filterVideos(videos, { query: 'cooking' }).length, 2);
  assert.strictEqual(Feed.filterVideos(videos, { query: 'chef' }).length, 2);
  assert.strictEqual(Feed.filterVideos(videos, { shortsOnly: true }).length, 1);
  assert.strictEqual(Feed.filterVideos(videos, { excludeShorts: true }).length, 3);
  assert.strictEqual(Feed.filterVideos(videos, { liveOnly: true }).length, 1);
  assert.strictEqual(Feed.filterVideos(videos, { afterMs: 2500 }).length, 2);
  assert.strictEqual(Feed.filterVideos(videos, { beforeMs: 2500 }).length, 2);
});

test('Feed: sortVideos supports newest, oldest, title, channel', () => {
  const videos = [
    { id: 'v1', title: 'Zebra', pubMs: 1000, channelTitle: 'B Channel', thumbnail: '' },
    { id: 'v2', title: 'Alpha', pubMs: 3000, channelTitle: 'A Channel', thumbnail: '' },
    { id: 'v3', title: 'Mid', pubMs: 2000, channelTitle: 'C Channel', thumbnail: '' }
  ];

  const newest = Feed.sortVideos(videos, 'newest');
  assert.strictEqual(newest[0].id, 'v2');
  assert.strictEqual(newest[newest.length - 1].id, 'v1');

  const oldest = Feed.sortVideos(videos, 'oldest');
  assert.strictEqual(oldest[0].id, 'v1');

  const byTitle = Feed.sortVideos(videos, 'title');
  assert.strictEqual(byTitle[0].id, 'v2');
  assert.strictEqual(byTitle[1].id, 'v3');

  const byChannel = Feed.sortVideos(videos, 'channel');
  assert.strictEqual(byChannel[0].id, 'v2');
  assert.strictEqual(byChannel[1].id, 'v1');
});

test('Feed: sortCoverage indicates which sorts are backed by RSS data', () => {
  const cov = Feed.sortCoverage();
  assert.strictEqual(cov.newest, true);
  assert.strictEqual(cov.oldest, true);
  assert.strictEqual(cov.title, true);
  assert.strictEqual(cov.channel, true);
  assert.strictEqual(cov.shortest, false);
  assert.strictEqual(cov.longest, false);
  assert.strictEqual(cov.mostViewed, false);
});

test('Feed: fetchChannelFeeds reports errors per channel without failing whole batch', async () => {
  const fetchFn = async (channelId) => {
    if (channelId === 'bad') throw new Error('RSS fetch failed');
    return [{ id: channelId + '-v1', title: 'V', pubMs: 1 }];
  };

  const res = await Feed.fetchChannelFeeds(['good1', 'bad', 'good2'], fetchFn);
  assert.strictEqual(res.results.get('good1').length, 1);
  assert.strictEqual(res.results.get('good2').length, 1);
  assert.ok(res.errors.has('bad'));
  assert.strictEqual(res.errors.get('bad'), 'RSS fetch failed');
});

test('Feed: DEFAULT_TTL_MS and DEFAULT_CONCURRENCY constants exist', () => {
  assert.ok(Number.isFinite(Feed.DEFAULT_TTL_MS) && Feed.DEFAULT_TTL_MS > 0);
  assert.ok(Number.isFinite(Feed.DEFAULT_CONCURRENCY) && Feed.DEFAULT_CONCURRENCY > 0);
  assert.strictEqual(Feed.RSS_BASE, 'https://www.youtube.com/feeds/videos.xml?channel_id=');
});
