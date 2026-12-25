/* watched.js - TubeNexus AI Watched History Engine (UMD)
 *
 * Local-only watched-video management. Stable YouTube video IDs, timestamps,
 * bulk undo, duplicate prevention, and group intelligence counters.
 * Follows the same UMD factory pattern as core.js / icons.js / feed.js.
 * No data is transmitted to Gemini or any external service.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.TubeNexusWatched = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STORAGE_KEY = 'myTubeWatchedData';

  // Default auto-detection completion threshold: 85% of video duration.
  const DEFAULT_THRESHOLD = 85;
  // Debounce ms between storage writes to prevent repeated writes.
  const WRITE_DEBOUNCE_MS = 2000;
  // Max undo stack depth.
  const MAX_UNDO_DEPTH = 50;

  // ---- WatchedStore: in-memory watched history with persistence ----
  class WatchedStore {
    constructor() {
      // videoId -> { watchedAt: number, channelId: string | null }
      this.history = new Map();
      // channelId -> Set(videoId) for fast per-channel lookup
      this.byChannel = new Map();
      this._dirty = false;
      this._writeTimer = null;
      this._undoStack = [];
      this._saveFn = null; // set externally (content script / background)
    }

    // ---- Persistence wiring ----
    setSave(fn) { this._saveFn = fn; }
    async save() {
      if (!this._saveFn) return;
      const payload = {};
      for (const [vid, rec] of this.history) payload[vid] = rec;
      await this._saveFn({ [STORAGE_KEY]: payload });
      this._dirty = false;
    }
    scheduleSave() {
      this._dirty = true;
      if (this._writeTimer) clearTimeout(this._writeTimer);
      this._writeTimer = setTimeout(() => this.save(), WRITE_DEBOUNCE_MS);
    }
    flush() {
      if (this._writeTimer) { clearTimeout(this._writeTimer); this._writeTimer = null; }
      if (this._dirty) { this._dirty = false; this.save(); }
    }

    // ---- Load from raw payload ----
    load(raw) {
      const src = raw && typeof raw === 'object' ? raw : {};
      const data = src[STORAGE_KEY];
      if (!data || typeof data !== 'object') return 0;
      this.history.clear();
      this.byChannel.clear();
      let count = 0;
      for (const [vid, rec] of Object.entries(data)) {
        if (!rec || typeof rec !== 'object') continue;
        const watchedAt = Number.isFinite(rec.watchedAt) ? rec.watchedAt : Date.now();
        const channelId = typeof rec.channelId === 'string' ? rec.channelId : null;
        this.history.set(vid, { watchedAt, channelId });
        if (channelId) {
          let set = this.byChannel.get(channelId);
          if (!set) { set = new Set(); this.byChannel.set(channelId, set); }
          set.add(vid);
        }
        count++;
      }
      return count;
    }

    // ---- Export / import ----
    export() {
      const out = {};
      for (const [vid, rec] of this.history) out[vid] = { watchedAt: rec.watchedAt, channelId: rec.channelId };
      return out;
    }
    import(raw, mode = 'merge') {
      const src = raw && typeof raw === 'object' ? raw : {};
      const data = src[STORAGE_KEY];
      if (!data || typeof data !== 'object') return 0;
      const incoming = new Map();
      for (const [vid, rec] of Object.entries(data)) {
        if (!rec || typeof rec !== 'object') continue;
        incoming.set(vid, { watchedAt: Number.isFinite(rec.watchedAt) ? rec.watchedAt : Date.now(),
          channelId: typeof rec.channelId === 'string' ? rec.channelId : null });
      }
      if (mode === 'replace') {
        this.history = incoming;
      } else {
        for (const [vid, rec] of incoming) this.history.set(vid, rec);
      }
      this.rebuildByChannel();
      this.scheduleSave();
      return this.history.size;
    }
    rebuildByChannel() {
      this.byChannel.clear();
      for (const [vid, rec] of this.history) {
        if (rec.channelId) {
          let set = this.byChannel.get(rec.channelId);
          if (!set) { set = new Set(); this.byChannel.set(rec.channelId, set); }
          set.add(vid);
        }
      }
    }

    // ---- Query ----
    isWatched(videoId) { return this.history.has(videoId); }
    get(videoId) { return this.history.get(videoId) || null; }
    size() { return this.history.size; }
    getWatchedForChannel(channelId) {
      const set = this.byChannel.get(channelId);
      return set ? new Set(set) : new Set();
    }
    allWatchedIds() { return [...this.history.keys()]; }

    // ---- Mutations ----
    markWatched(videoId, channelId = null, watchedAt = null) {
      if (this.history.has(videoId)) return false; // duplicate prevention
      const ts = Number.isFinite(watchedAt) ? watchedAt : Date.now();
      const rec = { watchedAt: ts, channelId };
      this.history.set(videoId, rec);
      if (channelId) {
        let set = this.byChannel.get(channelId);
        if (!set) { set = new Set(); this.byChannel.set(channelId, set); }
        set.add(videoId);
      }
      this.scheduleSave();
      return true;
    }

    markUnwatched(videoId) {
      const rec = this.history.get(videoId);
      if (!rec) return false;
      this.history.delete(videoId);
      if (rec.channelId) {
        const set = this.byChannel.get(rec.channelId);
        if (set) { set.delete(videoId); if (set.size === 0) this.byChannel.delete(rec.channelId); }
      }
      this.scheduleSave();
      return true;
    }

    // Bulk mark watched with undo snapshot.
    bulkMarkWatched(entries) {
      // entries: [{ videoId, channelId, watchedAt }]
      const snapshot = { type: 'bulkMark', entries: [], timestamp: Date.now() };
      let added = 0;
      for (const e of entries || []) {
        if (!e || !e.videoId) continue;
        if (this.history.has(e.videoId)) continue; // skip duplicates
        snapshot.entries.push({ videoId: e.videoId, channelId: e.channelId || null, watchedAt: e.watchedAt || null });
        this.markWatched(e.videoId, e.channelId || null, e.watchedAt || null);
        added++;
      }
      if (added > 0) {
        this._pushUndo(snapshot);
      }
      return added;
    }

    // Undo last bulk operation.
    undo() {
      const last = this._popUndo();
      if (!last) return 0;
      let undone = 0;
      for (const e of last.entries) {
        if (this.markUnwatched(e.videoId)) undone++;
      }
      return undone;
    }

    canUndo() { return this._undoStack.length > 0; }

    _pushUndo(snapshot) {
      this._undoStack.push(snapshot);
      while (this._undoStack.length > MAX_UNDO_DEPTH) this._undoStack.shift();
    }
    _popUndo() { return this._undoStack.pop(); }
    clearUndo() { this._undoStack = []; }
  }

  // ---- Group intelligence ----
  // Count unwatched videos for a group from feed data (video IDs available).
  // Includes nested subgroup videos, deduplicates.
  function unwatchedCountForGroup(groupId, groups, channels, watchedStore, feedVideoIdsByChannel) {
    const channelIds = new Set();
    function collect(gid) {
      const g = groups && groups[gid];
      if (!g) return;
      channelIds.add(gid);
      if (g.channels) for (const cid of g.channels) channelIds.add(cid);
      // nested subgroups: collect descendant groups too
      if (groups) {
        const seen = new Set([gid]);
        const stack = [gid];
        while (stack.length) {
          const cur = stack.pop();
          const cg = groups[cur];
          if (!cg) continue;
          // find children of cur
          for (const [id, gg] of Object.entries(groups)) {
            if (gg.parentId === cur && !seen.has(id)) { seen.add(id); stack.push(id); channelIds.add(id); if (gg.channels) for (const cid of gg.channels) channelIds.add(cid); }
          }
        }
      }
    }
    collect(groupId);

    const unwatchedIds = new Set();
    for (const cid of channelIds) {
      const vids = feedVideoIdsByChannel && feedVideoIdsByChannel[cid] ? feedVideoIdsByChannel[cid] : [];
      for (const vid of vids) {
        if (!watchedStore.isWatched(vid)) unwatchedIds.add(vid);
      }
    }
    return unwatchedIds.size;
  }

  // ---- Auto-detection helpers ----
  // Estimate playback progress from a YouTube video element.
  // Returns 0-100 or null if not determinable.
  function estimateProgress(videoEl) {
    if (!videoEl || typeof videoEl.duration !== 'number') return null;
    const duration = videoEl.duration;
    if (!duration || duration <= 0) return null;
    const current = typeof videoEl.currentTime === 'number' ? videoEl.currentTime : 0;
    return Math.min(100, Math.max(0, (current / duration) * 100));
  }

  function isShortsUrl(href) {
    return typeof href === 'string' && href.includes('/shorts/');
  }

  const DEFAULT_SETTINGS = {
    autoTrackingEnabled: false,
    completionThreshold: DEFAULT_THRESHOLD,
    dimWatched: false,
    hideWatched: false,
  };

  function normalizeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
      autoTrackingEnabled: Boolean(src.autoTrackingEnabled),
      completionThreshold: Number.isFinite(Number(src.completionThreshold)) && Number(src.completionThreshold) > 0 && Number(src.completionThreshold) <= 100
        ? Number(src.completionThreshold) : DEFAULT_THRESHOLD,
      dimWatched: Boolean(src.dimWatched),
      hideWatched: Boolean(src.hideWatched),
    };
  }

  return {
    STORAGE_KEY,
    DEFAULT_THRESHOLD,
    WRITE_DEBOUNCE_MS,
    WatchedStore,
    unwatchedCountForGroup,
    estimateProgress,
    isShortsUrl,
    DEFAULT_SETTINGS,
    normalizeSettings,
  };
});
