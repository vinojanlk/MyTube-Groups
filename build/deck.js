/* deck.js - Nexus Deck multi-column video management workspace (UMD)
 *
 * Pure, testable deck/layout state management with no DOM dependencies.
 * Reuses: TubeNexusFeed (fetch + cache), TubeNexusWatched (watched state),
 * MyTubeCore (groups/tags/playlists), TubeNexusIcons (icon rendering).
 * All network requests are concurrency-limited and deduplicated via the shared
 * FeedCache. Columns refresh independently; off-screen columns lazy-load.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.TubeNexusDeck = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULT_COLUMN_WIDTH = 320;
  const MIN_COLUMN_WIDTH = 180;
  const MAX_COLUMNS = 30;
  const DECK_STORAGE_KEY = 'myTubeDeckData';
  const PLAYBACK_QUEUE_KEY = 'myTubePlaybackQueue';
  const DEFAULT_PAGE_SIZE = 50;

  const SOURCE_GROUP = 'group';
  const SOURCE_CHANNEL = 'channel';
  const SOURCE_GROUPS = 'groups';
  const SOURCE_TAGS = 'tags';
  const SOURCE_SMART_FILTER = 'smartFilter';
  const SOURCE_PLAYLIST = 'playlist';
  const SOURCE_COMMUNITY_POSTS = 'communityPosts';

  const SORT_NEWEST = 'newest';
  const SORT_OLDEST = 'oldest';
  const SORT_TITLE = 'title';
  const SORT_CHANNEL = 'channel';

  // ---- UID ----
  function uid(prefix) {
    return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }

  // ---- Defaults ----
  function defaultColumn(opts) {
    const o = opts || {};
    return {
      id: o.id || uid('col'),
      title: o.title || 'Column',
      source: o.source || SOURCE_GROUP,
      sourceId: o.sourceId || null,
      sourceIds: o.sourceIds || [],
      icon: o.icon || '',
      iconColor: o.iconColor || '',
      collapsed: Boolean(o.collapsed),
      width: Number.isFinite(o.width) && o.width >= MIN_COLUMN_WIDTH ? o.width : DEFAULT_COLUMN_WIDTH,
      sort: o.sort || SORT_NEWEST,
      filter: Object.assign({}, o.filter || {}),
      hideWatched: Boolean(o.hideWatched),
      order: Number.isFinite(o.order) ? o.order : 0,
    };
  }

  function defaultLayout(opts) {
    const o = opts || {};
    return {
      id: o.id || uid('layout'),
      name: o.name || 'Deck Layout',
      columns: o.columns || [],
      createdAt: Number.isFinite(o.createdAt) ? o.createdAt : Date.now(),
      updatedAt: Number.isFinite(o.updatedAt) ? o.updatedAt : Date.now(),
    };
  }

  // ---- DeckState: in-memory deck + column configs + layout + playback queue ----
  class DeckState {
    constructor() {
      this.columns = new Map();   // id -> ColumnConfig
      this.columnOrder = [];      // ids in visual order
      this.layouts = new Map();   // id -> DeckLayout
      this.activeLayoutId = null;
      this.queue = [];            // playback queue entries
      this._dirty = false;
      this._writeTimer = null;
      this._saveFn = null;
    }

    setSave(fn) { this._saveFn = fn; }
    async save() {
      if (!this._saveFn) return;
      const payload = {
        columns: [...this.columns.values()],
        columnOrder: [...this.columnOrder],
        layouts: [...this.layouts.values()],
        activeLayoutId: this.activeLayoutId,
        queue: [...this.queue],
      };
      await this._saveFn({ [DECK_STORAGE_KEY]: payload, [PLAYBACK_QUEUE_KEY]: [...this.queue] });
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
      const deck = src[DECK_STORAGE_KEY];
      if (!deck || typeof deck !== 'object') return 0;
      this.columns.clear();
      this.columnOrder = [];
      const cols = deck.columns;
      if (Array.isArray(cols)) {
        for (const c of cols) {
          if (!c || !c.id) continue;
          this.columns.set(c.id, Object.assign({}, defaultColumn(), c));
        }
      }
      if (Array.isArray(deck.columnOrder)) {
        this.columnOrder = deck.columnOrder.filter((id) => this.columns.has(id));
      } else {
        this.columnOrder = [...this.columns.keys()];
      }
      this.layouts.clear();
      if (Array.isArray(deck.layouts)) {
        for (const l of deck.layouts) {
          if (!l || !l.id) continue;
          this.layouts.set(l.id, Object.assign({}, defaultLayout(), l));
        }
      }
      this.activeLayoutId = deck.activeLayoutId || null;
      if (this.activeLayoutId && !this.layouts.has(this.activeLayoutId)) {
        this.activeLayoutId = null;
      }
      this.queue = [];
      const q = src[PLAYBACK_QUEUE_KEY];
      if (Array.isArray(q)) {
        for (const e of q) {
          if (e && e.videoId) this.queue.push(Object.assign({}, e));
        }
      }
      return this.columns.size;
    }

    export() {
      return {
        columns: [...this.columns.values()],
        columnOrder: [...this.columnOrder],
        layouts: [...this.layouts.values()],
        activeLayoutId: this.activeLayoutId,
        queue: [...this.queue],
      };
    }
  }

  // ---- Column source resolution: given a column config + data, return channel IDs ----
  function resolveChannelIdsForColumn(column, data) {
    const ch = new Set();
    const s = column.source;
    if (s === SOURCE_GROUP) {
      if (column.sourceId && data.groups && data.groups[column.sourceId]) {
        const ids = TubeNexusFeed.getGroupChannelIds(data.groups, column.sourceId);
        for (const id of ids) ch.add(id);
      }
    } else if (s === SOURCE_CHANNEL) {
      if (column.sourceId && data.channels && data.channels[column.sourceId]) ch.add(column.sourceId);
    } else if (s === SOURCE_GROUPS) {
      for (const gid of column.sourceIds || []) {
        if (data.groups && data.groups[gid]) {
          const ids = TubeNexusFeed.getGroupChannelIds(data.groups, gid);
          for (const id of ids) ch.add(id);
        }
      }
    } else if (s === SOURCE_TAGS) {
      // channels that have ALL of the selected tagIds (AND) by default
      const tagIds = column.sourceIds || [];
      for (const [cid, c] of Object.entries(data.channels || {})) {
        const cTags = c.tags || [];
        if (tagIds.length && tagIds.every((t) => cTags.includes(t))) ch.add(cid);
      }
    } else if (s === SOURCE_SMART_FILTER) {
      // smart filter ids map to group/tag/filter combos stored in layouts; fallback: no channels
      if (column.sourceId && data.smartFilters && data.smartFilters[column.sourceId]) {
        const sf = data.smartFilters[column.sourceId];
        // merge groups + tags
        for (const gid of sf.groupIds || []) {
          if (data.groups && data.groups[gid]) {
            const ids = TubeNexusFeed.getGroupChannelIds(data.groups, gid);
            for (const id of ids) ch.add(id);
          }
        }
        const tagIds = sf.tagIds || [];
        for (const c of Object.values(data.channels || {})) {
          const cTags = c.tags || [];
          if (tagIds.length && tagIds.every((t) => cTags.includes(t))) ch.add(c.id);
        }
      }
    } else if (s === SOURCE_PLAYLIST) {
      if (column.sourceId && data.playlists && data.playlists[column.sourceId]) {
        const p = data.playlists[column.sourceId];
        for (const gid of p.groupIds || []) {
          if (data.groups && data.groups[gid]) {
            const ids = TubeNexusFeed.getGroupChannelIds(data.groups, gid);
            for (const id of ids) ch.add(id);
          }
        }
      }
    } else if (s === SOURCE_COMMUNITY_POSTS) {
      // Community posts are not tied to channel IDs; resolved separately via TubeNexusCommunity.
      // No channel IDs to add here.
    }
    return [...ch];
  }

  // ---- Fetch videos for a column, reusing shared FeedCache + concurrency limits ----
  async function fetchColumnVideos(column, data, feedCache, fetchFn, opts) {
    const o = opts || {};
    const signal = o.signal;
    const channelIds = resolveChannelIdsForColumn(column, data);
    if (channelIds.length === 0) {
      return { videos: [], channelIds: [], errors: {} };
    }
    const { results, errors } = await TubeNexusFeed.fetchChannelFeeds(channelIds, fetchFn, {
      concurrency: o.concurrency || 5,
      signal,
      cache: feedCache,
    });
    let all = [];
    for (const v of results.values()) all.push(...v);
    all = TubeNexusFeed.dedupeVideos(all);
    all = TubeNexusFeed.filterVideos(all, column.filter || {});
    all = TubeNexusFeed.sortVideos(all, column.sort || SORT_NEWEST);
    return { videos: all, channelIds, errors };
  }

  // ---- Watched-state helpers ----
  function filterOutWatched(videos, watchedStore) {
    if (!watchedStore) return videos;
    return videos.filter((v) => !watchedStore.isWatched(v.id));
  }
  function countUnwatched(videos, watchedStore) {
    if (!watchedStore) return videos.length;
    return videos.filter((v) => !watchedStore.isWatched(v.id)).length;
  }

  // ---- Playback queue ----
  function queueAdd(queue, entry) {
    if (!entry || !entry.videoId) return queue;
    const copy = [...queue];
    if (copy.some((e) => e.videoId === entry.videoId)) return copy;
    copy.push({
      id: entry.id || uid('q'),
      videoId: entry.videoId,
      title: entry.title || '',
      channelTitle: entry.channelTitle || '',
      thumbnail: entry.thumbnail || '',
      addedAt: Number.isFinite(entry.addedAt) ? entry.addedAt : Date.now(),
    });
    return copy;
  }
  function queueRemove(queue, videoId) {
    return queue.filter((e) => e.videoId !== videoId);
  }
  function queueReorder(queue, fromIndex, toIndex) {
    const copy = [...queue];
    if (fromIndex < 0 || fromIndex >= copy.length || toIndex < 0 || toIndex >= copy.length) return copy;
    const [moved] = copy.splice(fromIndex, 1);
    copy.splice(toIndex, 0, moved);
    return copy;
  }
  function queueClear() { return []; }
  function queuePlayNext(queue, videoId) {
    const copy = [...queue];
    const idx = copy.findIndex((e) => e.videoId === videoId);
    if (idx <= 0) return copy;
    const [moved] = copy.splice(idx, 1);
    copy.unshift(moved);
    return copy;
  }

  // ---- Layout persistence ----
  function saveLayout(layouts, layout) {
    const copy = new Map(layouts);
    const now = Date.now();
    const entry = Object.assign({}, defaultLayout({ id: layout.id || uid('layout'), name: layout.name }), layout);
    entry.updatedAt = now;
    if (!entry.createdAt) entry.createdAt = now;
    copy.set(entry.id, entry);
    return copy;
  }
  function deleteLayout(layouts, layoutId) {
    const copy = new Map(layouts);
    copy.delete(layoutId);
    return copy;
  }

  // ---- Column reorder ----
  function reorderColumns(columnOrder, fromIndex, toIndex) {
    const copy = [...columnOrder];
    if (fromIndex < 0 || fromIndex >= copy.length || toIndex < 0 || toIndex >= copy.length) return copy;
    const [moved] = copy.splice(fromIndex, 1);
    copy.splice(toIndex, 0, moved);
    return copy;
  }

  // ---- Column width adjustment ----
  function adjustColumnWidth(columns, columnId, width) {
    const copy = new Map(columns);
    const c = copy.get(columnId);
    if (!c) return copy;
    c.width = Math.max(MIN_COLUMN_WIDTH, Math.min(1200, Math.floor(width)));
    copy.set(columnId, c);
    return copy;
  }

  return {
    DECK_STORAGE_KEY,
    PLAYBACK_QUEUE_KEY,
    DEFAULT_COLUMN_WIDTH,
    MIN_COLUMN_WIDTH,
    MAX_COLUMNS,
    SOURCE_GROUP, SOURCE_CHANNEL, SOURCE_GROUPS, SOURCE_TAGS, SOURCE_SMART_FILTER, SOURCE_PLAYLIST, SOURCE_COMMUNITY_POSTS,
    SORT_NEWEST, SORT_OLDEST, SORT_TITLE, SORT_CHANNEL,
    defaultColumn, defaultLayout,
    DeckState,
    resolveChannelIdsForColumn,
    fetchColumnVideos,
    filterOutWatched, countUnwatched,
    queueAdd, queueRemove, queueReorder, queueClear, queuePlayNext,
    saveLayout, deleteLayout,
    reorderColumns, adjustColumnWidth,
    uid,
  };
});
