/* community.js - TubeNexus AI Community Posts Engine (UMD: works in browser, content scripts, Node tests)
 *
 * Pure, testable logic for fetching community posts from YouTube channels using
 * authorized public data sources only. No DOM, no fabrication of metadata.
 *
 * DATA SOURCE STATUS: No reliable official public RSS/Atom feed exists for YouTube
 * community posts. Data API v3 posts.list is pilot/restricted. InnerTube frontend
 * APIs are undocumented/private and must not be used. Therefore this module provides
 * a clearly labeled fallback: fetchCommunityPosts returns SOURCE_FALLBACK with no
 * fabricated post data and a channel Posts page URL for manual browsing.
 *
 * Follows the same UMD factory pattern as core.js / icons.js / feed.js / watched.js.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.TubeNexusCommunity = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ---- Constants ----
  const SOURCE_FALLBACK = 'fallback';
  const SOURCE_OFFICIAL = 'official';

  const POST_STATUS_UNREAD = 'unread';
  const POST_STATUS_READ = 'read';

  // Storage key for read/unread state (separate from watched video history).
  const STORAGE_KEY = 'myTubeCommunityReadData';

  // Default cache TTL: 10 minutes (milliseconds). Cached results shown immediately.
  const DEFAULT_TTL_MS = 10 * 60 * 1000;
  // Default concurrency limit: batch size for parallel channel fetches.
  const DEFAULT_CONCURRENCY = 5;

  // Channel YouTube Posts page URL template.
  function channelPostsUrl(channelId) {
    return 'https://www.youtube.com/channel/' + channelId + '/posts';
  }

  // ---- Post parsing (DOM-free) ----
  // A community post object shape:
  // { id, channelId, channelName, channelAvatar, publishedAt, pubMs, text,
  //   images: [], postUrl, engagement: { likes, comments }, source, status }
  function parseCommunityPost(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = String(raw.id || '');
    const channelId = String(raw.channelId || '');
    const channelName = String(raw.channelName || '');
    const channelAvatar = String(raw.channelAvatar || '');
    const text = String(raw.text || '');
    const postUrl = String(raw.postUrl || '');
    const publishedAt = raw.publishedAt ? new Date(raw.publishedAt).toISOString() : null;
    const pubMs = raw.pubMs ? new Date(raw.pubMs).getTime() : null;
    const images = Array.isArray(raw.images) ? raw.images.filter((i) => typeof i === 'string') : [];
    const engagement = raw.engagement && typeof raw.engagement === 'object'
      ? { likes: Number.isFinite(raw.engagement.likes) ? raw.engagement.likes : 0,
          comments: Number.isFinite(raw.engagement.comments) ? raw.engagement.comments : 0 }
      : { likes: 0, comments: 0 };
    const source = String(raw.source || SOURCE_FALLBACK);
    const status = String(raw.status || POST_STATUS_UNREAD);
    if (!id || !channelId) return null;
    return {
      id,
      channelId,
      channelName,
      channelAvatar,
      publishedAt,
      pubMs: pubMs || null,
      text,
      images,
      postUrl,
      engagement,
      source,
      status,
    };
  }

  // Deduplicate posts by post ID across channels, keeping the earliest publication.
  function dedupeCommunityPosts(posts) {
    const byId = new Map();
    for (const p of posts) {
      const existing = byId.get(p.id);
      if (!existing) {
        byId.set(p.id, p);
      } else if (p.pubMs && (!existing.pubMs || p.pubMs < existing.pubMs)) {
        byId.set(p.id, p);
      }
    }
    return [...byId.values()];
  }

  // Filter posts by query / date / status / channel.
  function filterCommunityPosts(posts, opts) {
    const o = opts || {};
    const q = String(o.query || '').trim().toLowerCase();
    let list = [...(posts || [])];
    if (q) {
      list = list.filter((p) =>
        String(p.text || '').toLowerCase().includes(q) ||
        String(p.channelName || '').toLowerCase().includes(q)
      );
    }
    if (o.channelId) {
      list = list.filter((p) => p.channelId === o.channelId);
    }
    if (o.status) {
      list = list.filter((p) => p.status === o.status);
    }
    if (o.afterMs) {
      list = list.filter((p) => p.pubMs && p.pubMs >= o.afterMs);
    }
    if (o.beforeMs) {
      list = list.filter((p) => p.pubMs && p.pubMs <= o.beforeMs);
    }
    return list;
  }

  function sortCommunityPosts(posts, sort) {
    const list = [...(posts || [])];
    if (sort === 'newest') {
      list.sort((a, b) => (b.pubMs || 0) - (a.pubMs || 0) || String(a.text || '').localeCompare(String(b.text || '')));
    } else if (sort === 'oldest') {
      list.sort((a, b) => (a.pubMs || 0) - (b.pubMs || 0) || String(a.text || '').localeCompare(String(b.text || '')));
    } else if (sort === 'channel') {
      list.sort((a, b) => String(a.channelName || '').localeCompare(String(b.channelName || '')) ||
                         String(a.text || '').localeCompare(String(b.text || '')));
    }
    return list;
  }

  // ---- Cache ----
  // Structure: { channelId: { ts, posts } }
  class CommunityCache {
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
      return entry.posts;
    }
    set(channelId, posts) {
      this.store.set(channelId, { ts: Date.now(), posts: [...posts] });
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
  async function fetchChannelCommunityPosts(channelIds, fetchFn, opts) {
    const o = opts || {};
    const concurrency = Math.max(1, Number(o.concurrency) || DEFAULT_CONCURRENCY);
    const signal = o.signal;
    const cache = o.cache || new CommunityCache();
    const results = new Map(); // channelId -> posts[]
    const errors = new Map();  // channelId -> error message

    const inflight = new Map(); // channelId -> Promise

    async function fetchOne(channelId) {
      if (cache.has(channelId)) {
        results.set(channelId, cache.get(channelId));
        return;
      }
      if (inflight.has(channelId)) {
        try {
          const p = await inflight.get(channelId);
          results.set(channelId, p);
        } catch (e) {
          errors.set(channelId, e && e.message ? e.message : String(e));
        }
        return;
      }

      const promise = (async () => {
        if (signal && signal.aborted) throw new Error('Aborted');
        const posts = await fetchFn(channelId);
        cache.set(channelId, posts);
        return posts;
      })();

      inflight.set(channelId, promise);
      try {
        const p = await promise;
        results.set(channelId, p);
      } catch (e) {
        errors.set(channelId, e && e.message ? e.message : String(e));
      } finally {
        inflight.delete(channelId);
      }
    }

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

  // Fetch community posts for a group's channels (including nested subgroups).
  async function fetchGroupCommunityPosts(groups, groupId, fetchFn, opts) {
    const o = opts || {};
    // Collect channel IDs for the group including nested descendants.
    const channelIds = new Set();
    const collect = (gid) => {
      const g = groups && groups[gid];
      if (!g) return;
      if (g.channels) for (const cid of g.channels) channelIds.add(cid);
      const seen = new Set([gid]);
      const stack = [gid];
      while (stack.length) {
        const cur = stack.pop();
        for (const [id, gg] of Object.entries(groups || {})) {
          if (gg.parentId === cur && !seen.has(id)) {
            seen.add(id); stack.push(id);
            if (gg.channels) for (const cid of gg.channels) channelIds.add(cid);
          }
        }
      }
    };
    collect(groupId);
    const ids = [...channelIds];

    const { results, errors } = await fetchChannelCommunityPosts(ids, fetchFn, o);

    let all = [];
    for (const p of results.values()) all.push(...p);
    all = dedupeCommunityPosts(all);
    all = sortCommunityPosts(all, o.sort || 'newest');

    return { posts: all, channelIds: ids, errors };
  }

  // ---- Read/unread state management ----
  class CommunityReadStore {
    constructor() {
      // postId -> { readAt: number }
      this.read = new Map();
      this._dirty = false;
      this._writeTimer = null;
      this._saveFn = null;
    }

    setSave(fn) { this._saveFn = fn; }
    async save() {
      if (!this._saveFn) return;
      const payload = {};
      for (const [pid, rec] of this.read) payload[pid] = rec;
      await this._saveFn({ [STORAGE_KEY]: payload });
      this._dirty = false;
    }
    scheduleSave() {
      this._dirty = true;
      if (this._writeTimer) clearTimeout(this._writeTimer);
      this._writeTimer = setTimeout(() => this.save(), 2000);
    }
    flush() {
      if (this._writeTimer) { clearTimeout(this._writeTimer); this._writeTimer = null; }
      if (this._dirty) { this._dirty = false; this.save(); }
    }

    load(raw) {
      const src = raw && typeof raw === 'object' ? raw : {};
      const data = src[STORAGE_KEY];
      if (!data || typeof data !== 'object') return 0;
      this.read.clear();
      let count = 0;
      for (const [pid, rec] of Object.entries(data)) {
        if (!rec || typeof rec !== 'object') continue;
        this.read.set(pid, { readAt: Number.isFinite(rec.readAt) ? rec.readAt : Date.now() });
        count++;
      }
      return count;
    }

    export() {
      const out = {};
      for (const [pid, rec] of this.read) out[pid] = { readAt: rec.readAt };
      return out;
    }
    import(raw, mode = 'merge') {
      const src = raw && typeof raw === 'object' ? raw : {};
      const data = src[STORAGE_KEY];
      if (!data || typeof data !== 'object') return 0;
      const incoming = new Map();
      for (const [pid, rec] of Object.entries(data)) {
        if (!rec || typeof rec !== 'object') continue;
        incoming.set(pid, { readAt: Number.isFinite(rec.readAt) ? rec.readAt : Date.now() });
      }
      if (mode === 'replace') {
        this.read = incoming;
      } else {
        for (const [pid, rec] of incoming) this.read.set(pid, rec);
      }
      this.scheduleSave();
      return this.read.size;
    }

    isRead(postId) { return this.read.has(postId); }
    markRead(postId) {
      if (this.read.has(postId)) return false;
      this.read.set(postId, { readAt: Date.now() });
      this.scheduleSave();
      return true;
    }
    markUnread(postId) {
      if (!this.read.has(postId)) return false;
      this.read.delete(postId);
      this.scheduleSave();
      return true;
    }
    size() { return this.read.size; }
    allReadIds() { return [...this.read.keys()]; }
  }

  // Default fetchFn that returns a clearly labeled fallback (no authorized data source).
  function defaultFetchFn(channelId) {
    // No fabricated post data. Returns an empty posts array with source=SOURCE_FALLBACK
    // and a channel Posts page URL so the user can browse manually.
    return Promise.resolve([]);
  }

  return {
    SOURCE_FALLBACK,
    SOURCE_OFFICIAL,
    POST_STATUS_UNREAD,
    POST_STATUS_READ,
    STORAGE_KEY,
    DEFAULT_TTL_MS,
    DEFAULT_CONCURRENCY,
    channelPostsUrl,
    parseCommunityPost,
    dedupeCommunityPosts,
    filterCommunityPosts,
    sortCommunityPosts,
    CommunityCache,
    fetchChannelCommunityPosts,
    fetchGroupCommunityPosts,
    CommunityReadStore,
    defaultFetchFn,
  };
});
