/* feed.js - Nexus Feed core video feed logic (UMD: works in browser, content scripts, Node tests)
 *
 * Pure, testable logic for fetching and organizing YouTube videos from group member
 * channels using authorized public RSS feeds. No DOM, no fabrication of metadata.
 * Follows the same UMD factory pattern as core.js / icons.js.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.TubeNexusFeed = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const RSS_BASE = 'https://www.youtube.com/feeds/videos.xml?channel_id=';

  // Default cache TTL: 10 minutes (milliseconds). Cached results shown immediately.
  const DEFAULT_TTL_MS = 10 * 60 * 1000;
  // Default concurrency limit: batch size for parallel channel feeds.
  const DEFAULT_CONCURRENCY = 5;

  // ---- RSS XML parser (DOM-free, regex-based like background.js) ----
  function parseRSSFeed(xmlText) {
    if (!xmlText || typeof xmlText !== 'string') return [];
    const items = [];
    const itemRe = /<entry\b[\s\S]*?<\/entry>|<item\b[\s\S]*?<\/item>/g;
    const blocks = xmlText.match(itemRe) || [];
    for (const block of blocks) {
      const pick = (tag) => {
        const m = block.match(new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)<\\/' + tag + '>'));
        return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim() : '';
      };
      const link = (block.match(/<link[^>]*href="([^"]+)"/) || block.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '';
      const title = pick('title');
      const published = pick('published') || pick('pubDate') || '';
      const videoIdMatch = link.match(/[?&]v=([\w-]+)/) || block.match(/<yt:videoId>([\w-]+)<\/yt:videoId>/);
      const thumbnail = (block.match(/<media:thumbnail[^>]*url="([^"]+)"/) || [])[1] || '';
      const pubMs = published ? new Date(published).getTime() : null;
      items.push({
        id: videoIdMatch ? videoIdMatch[1] : link,
        title: title || 'Unknown',
        link,
        pubDate: pubMs ? new Date(pubMs).toISOString() : null,
        pubMs: pubMs || null,
        thumbnail,
        source: 'rss'
      });
    }
    return items;
  }

  // Collect channel IDs for a group including all nested descendants.
  function getGroupChannelIds(groups, groupId) {
    const channelIds = new Set();
    const groupIds = [groupId].concat(getDescendantIds(groups, groupId));
    for (const gid of groupIds) {
      const g = groups[gid];
      if (g && g.channels) {
        for (const cid of g.channels) channelIds.add(cid);
      }
    }
    return [...channelIds];
  }

  // Flatten nested subgroup IDs recursively (reused internally; mirrors core.js getDescendantIds).
  function getDescendantIds(groups, groupId) {
    const out = [];
    const stack = [groupId];
    const seen = new Set([groupId]);
    while (stack.length) {
      const cur = stack.pop();
      for (const g of Object.values(groups || {})) {
        if (g.parentId === cur && !seen.has(g.id)) {
          seen.add(g.id);
          out.push(g.id);
          stack.push(g.id);
        }
      }
    }
    return out;
  }

  // Deduplicate videos by video ID across channels, keeping the earliest publication.
  function dedupeVideos(videos) {
    const byId = new Map();
    for (const v of videos) {
      const existing = byId.get(v.id);
      if (!existing) {
        byId.set(v.id, v);
      } else if (v.pubMs && (!existing.pubMs || v.pubMs < existing.pubMs)) {
        byId.set(v.id, v);
      }
    }
    return [...byId.values()];
  }

  // ---- Cache ----
  // Structure: { channelId: { ts, videos } }
  class FeedCache {
    constructor(ttlMs = DEFAULT_TTL_MS) {
      this.ttlMs = ttlMs;
      this.store = new Map();
    }
    get(channelId) {
      const entry = this.store.get(channelId);
      if (!entry) return null;
      const now = Date.now();
      if (now - entry.ts > this.ttlMs) {
        this.store.delete(channelId);
        return null;
      }
      return entry.videos;
    }
    set(channelId, videos) {
      this.store.set(channelId, { ts: Date.now(), videos: [...videos] });
    }
    has(channelId) {
      const entry = this.store.get(channelId);
      if (!entry) return false;
      if (Date.now() - entry.ts > this.ttlMs) {
        this.store.delete(channelId);
        return false;
      }
      return true;
    }
    clear() {
      this.store.clear();
    }
    size() {
      return this.store.size;
    }
  }

  // ---- Concurrency-limited fetching with deduplication ----
  // Fetches feeds for many channels, limiting concurrency and avoiding duplicate
  // simultaneous requests for the same channel.
  async function fetchChannelFeeds(channelIds, fetchFn, opts) {
    const o = opts || {};
    const concurrency = Math.max(1, Number(o.concurrency) || DEFAULT_CONCURRENCY);
    const signal = o.signal;
    const cache = o.cache || new FeedCache();
    const results = new Map(); // channelId -> videos[]
    const errors = new Map();  // channelId -> error message

    // Track in-flight requests to dedupe concurrent fetches for the same channel.
    const inflight = new Map(); // channelId -> Promise

    async function fetchOne(channelId) {
      // Return cached result if available and not stale.
      if (cache.has(channelId)) {
        results.set(channelId, cache.get(channelId));
        return;
      }
      // Deduplicate identical in-flight requests.
      if (inflight.has(channelId)) {
        try {
          const v = await inflight.get(channelId);
          results.set(channelId, v);
        } catch (e) {
          errors.set(channelId, e && e.message ? e.message : String(e));
        }
        return;
      }

      const promise = (async () => {
        if (signal && signal.aborted) throw new Error('Aborted');
        const videos = await fetchFn(channelId);
        cache.set(channelId, videos);
        return videos;
      })();

      inflight.set(channelId, promise);
      try {
        const v = await promise;
        results.set(channelId, v);
      } catch (e) {
        errors.set(channelId, e && e.message ? e.message : String(e));
      } finally {
        inflight.delete(channelId);
      }
    }

    // Run with concurrency limiting.
    const queue = [...channelIds];
    let idx = 0;
    const workers = [];
    for (let w = 0; w < concurrency; w++) {
      workers.push((async () => {
        while (idx < queue.length) {
          const id = queue[idx++];
          if (signal && signal.aborted) break;
          await fetchOne(id);
        }
      })());
    }
    await Promise.all(workers);

    return { results, errors };
  }

  // Fetch all videos for a group (channels + nested subgroups), deduped across channels.
  async function fetchGroupVideos(groups, groupId, fetchFn, opts) {
    const o = opts || {};
    const channelIds = getGroupChannelIds(groups, groupId);
    const { results, errors } = await fetchChannelFeeds(channelIds, fetchFn, o);

    // Flatten all videos into one array.
    let all = [];
    for (const v of results.values()) all.push(...v);

    // Dedupe by video ID across channels.
    all = dedupeVideos(all);

    // Sort: newest first by default, or per o.sort.
    const sort = o.sort || 'newest';
    if (sort === 'newest') {
      all.sort((a, b) => (b.pubMs || 0) - (a.pubMs || 0) || String(a.title || '').localeCompare(String(b.title || '')));
    } else if (sort === 'oldest') {
      all.sort((a, b) => (a.pubMs || 0) - (b.pubMs || 0) || String(a.title || '').localeCompare(String(b.title || '')));
    } else if (sort === 'title') {
      all.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
    } else if (sort === 'channel') {
      all.sort((a, b) => String(a.channelTitle || '').localeCompare(String(b.channelTitle || '')) ||
                         String(a.title || '').localeCompare(String(b.title || '')));
    }

    return { videos: all, channelIds, errors };
  }

  // ---- Filtering helpers (DOM-free, operates on video objects) ----
  function filterVideos(videos, opts) {
    const o = opts || {};
    const q = String(o.query || '').trim().toLowerCase();

    let list = [...(videos || [])];

    if (q) {
      list = list.filter((v) => {
        const title = String(v.title || '').toLowerCase();
        const channel = String(v.channelTitle || '').toLowerCase();
        return title.includes(q) || channel.includes(q);
      });
    }

    // Date range filters
    if (o.afterMs) {
      list = list.filter((v) => v.pubMs && v.pubMs >= o.afterMs);
    }
    if (o.beforeMs) {
      list = list.filter((v) => v.pubMs && v.pubMs <= o.beforeMs);
    }

    // Content type filters
    if (o.shortsOnly) {
      // RSS doesn't expose duration; flag videos whose link/title suggests shorts.
      list = list.filter((v) => String(v.link || '').includes('/shorts/') || String(v.title || '').toLowerCase().includes('shorts'));
    }
    if (o.excludeShorts) {
      list = list.filter((v) => !String(v.link || '').includes('/shorts/') && !String(v.title || '').toLowerCase().includes('shorts'));
    }
    if (o.liveOnly) {
      list = list.filter((v) => String(v.title || '').toLowerCase().includes('live'));
    }
    if (o.upcomingOnly) {
      list = list.filter((v) => String(v.title || '').toLowerCase().includes('upcoming') || String(v.title || '').toLowerCase().includes('premiere'));
    }

    return list;
  }

  function sortVideos(videos, sort) {
    const list = [...(videos || [])];
    if (sort === 'newest') {
      list.sort((a, b) => (b.pubMs || 0) - (a.pubMs || 0) || String(a.title || '').localeCompare(String(b.title || '')));
    } else if (sort === 'oldest') {
      list.sort((a, b) => (a.pubMs || 0) - (b.pubMs || 0) || String(a.title || '').localeCompare(String(b.title || '')));
    } else if (sort === 'shortest') {
      // Duration unknown from RSS; stable by title.
      list.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
    } else if (sort === 'longest') {
      list.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
    } else if (sort === 'mostViewed') {
      // View count unknown from RSS; stable by title.
      list.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
    } else if (sort === 'channel') {
      list.sort((a, b) => String(a.channelTitle || '').localeCompare(String(b.channelTitle || '')) ||
                         String(a.title || '').localeCompare(String(b.title || '')));
    } else if (sort === 'title') {
      list.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
    }
    return list;
  }

  // Indicate which sort fields are actually covered by RSS data.
  function sortCoverage() {
    return {
      newest: true,
      oldest: true,
      title: true,
      channel: true,
      shortest: false, // duration not available from RSS
      longest: false,  // duration not available from RSS
      mostViewed: false // view count not available from RSS
    };
  }

  return {
    RSS_BASE,
    DEFAULT_TTL_MS,
    DEFAULT_CONCURRENCY,
    parseRSSFeed,
    getGroupChannelIds,
    getDescendantIds,
    dedupeVideos,
    FeedCache,
    fetchChannelFeeds,
    fetchGroupVideos,
    filterVideos,
    sortVideos,
    sortCoverage
  };
});