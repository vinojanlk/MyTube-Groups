/* playback.js - TubeNexus AI Play All / playback queue engine (UMD: browser, content scripts, Node tests)
 *
 * Pure, testable logic for building ordered playback queues from group member videos,
 * integrating with the existing Nexus Deck playback queue, and returning YouTube watch URLs.
 * No DOM, no fabrication of metadata. Browser autoplay policy means "open playback" =
 * navigating to a YouTube watch URL; auto-play cannot be forced without user interaction.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.TubeNexusPlayback = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ---- Playback modes ----
  const PLAY_ALL = 'playAll';
  const PLAY_UNWATCHED = 'playUnwatched';
  const SORT_NEWEST = 'newest';
  const SORT_OLDEST = 'oldest';
  const SORT_SHUFFLE = 'shuffle';

  const YOUTUBE_WATCH_BASE = 'https://www.youtube.com/watch?v=';

  // Fisher-Yates shuffle (deterministic when a seed is provided).
  function shuffleArray(arr, seed) {
    const list = [...arr];
    let s = seed || Date.now();
    // Simple LCG for deterministic shuffle.
    function next() {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      return s / 0x7fffffff;
    }
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      const tmp = list[i];
      list[i] = list[j];
      list[j] = tmp;
    }
    return list;
  }

  // ---- buildPlayQueue: collect + dedupe + filter + sort videos for a group ----
  // groups: channel -> channelId map from MyTubeCore normalizeData
  // channels: channels map keyed by channel id
  // videos: array of video objects from TubeNexusFeed (each has id, pubMs, channelTitle, etc.)
  // watchedStore: optional TubeNexusWatched.WatchedStore for watched exclusion
  // opts: { mode, sort, excludeWatched, query, afterMs, beforeMs }
  function buildPlayQueue(groups, channels, videos, watchedStore, opts) {
    const o = opts || {};
    const mode = o.mode || PLAY_ALL;
    const sort = o.sort || SORT_NEWEST;
    const excludeWatched = Boolean(o.excludeWatched);

    let list = [...(videos || [])];

    // Deduplicate video IDs across channels (keep earliest publication).
    const byId = new Map();
    for (const v of list) {
      const existing = byId.get(v.id);
      if (!existing) {
        byId.set(v.id, v);
      } else if (v.pubMs && (!existing.pubMs || v.pubMs < existing.pubMs)) {
        byId.set(v.id, v);
      }
    }
    list = [...byId.values()];

    // Exclude watched videos if requested.
    if (excludeWatched && watchedStore) {
      list = list.filter((v) => !watchedStore.isWatched(v.id));
    }

    // Query filter (title / channel).
    const q = String(o.query || '').trim().toLowerCase();
    if (q) {
      list = list.filter((v) => {
        const title = String(v.title || '').toLowerCase();
        const channel = String(v.channelTitle || '').toLowerCase();
        return title.includes(q) || channel.includes(q);
      });
    }

    // Date range filters.
    if (o.afterMs) {
      list = list.filter((v) => v.pubMs && v.pubMs >= o.afterMs);
    }
    if (o.beforeMs) {
      list = list.filter((v) => v.pubMs && v.pubMs <= o.beforeMs);
    }

    // Sorting.
    if (sort === SORT_SHUFFLE) {
      list = shuffleArray(list, o.seed);
    } else if (sort === SORT_NEWEST) {
      list.sort((a, b) => (b.pubMs || 0) - (a.pubMs || 0) || String(a.title || '').localeCompare(String(b.title || '')));
    } else if (sort === SORT_OLDEST) {
      list.sort((a, b) => (a.pubMs || 0) - (b.pubMs || 0) || String(a.title || '').localeCompare(String(b.title || '')));
    }

    return {
      mode,
      sort,
      excludeWatched,
      videos: list,
      count: list.length,
      videoIds: list.map((v) => v.id),
    };
  }

  // ---- playAll: return ordered video ID array ready for opening in YouTube ----
  function playAll(queueResult) {
    if (!queueResult || !Array.isArray(queueResult.videoIds)) return [];
    return [...queueResult.videoIds];
  }

  // ---- addToDeckQueue: integrate with existing DeckState queue helpers, preserve state ----
  // Returns a new queue array (immutable style) with entries appended.
  function addToDeckQueue(existingQueue, videos) {
    let queue = [...(existingQueue || [])];
    const now = Date.now();
    for (const v of videos || []) {
      if (!v || !v.id) continue;
      // Dedup by videoId (reuses deck.js queueAdd semantics).
      if (queue.some((e) => e.videoId === v.id)) continue;
      queue.push({
        id: 'q_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8),
        videoId: v.id,
        title: v.title || '',
        channelTitle: v.channelTitle || '',
        thumbnail: v.thumbnail || '',
        addedAt: now,
      });
    }
    return queue;
  }

  // ---- openVideoOnYouTube: return watch URL (cannot auto-play due to browser policy) ----
  function openVideoOnYouTube(videoId) {
    if (!videoId || typeof videoId !== 'string') return '';
    return YOUTUBE_WATCH_BASE + encodeURIComponent(videoId);
  }

  // ---- openPlaylistOnYouTube: open multiple videos (YouTube supports ?v=ID1&v=ID2... in watch URL) ----
  function openPlaylistOnYouTube(videoIds) {
    if (!Array.isArray(videoIds) || videoIds.length === 0) return '';
    const valid = videoIds.filter((id) => id && typeof id === 'string');
    if (valid.length === 0) return '';
    let url = 'https://www.youtube.com/watch?v=' + encodeURIComponent(valid[0]);
    for (let i = 1; i < valid.length; i++) {
      url += '&v=' + encodeURIComponent(valid[i]);
    }
    return url;
  }

  return {
    PLAY_ALL,
    PLAY_UNWATCHED,
    SORT_NEWEST,
    SORT_OLDEST,
    SORT_SHUFFLE,
    YOUTUBE_WATCH_BASE,
    shuffleArray,
    buildPlayQueue,
    playAll,
    addToDeckQueue,
    openVideoOnYouTube,
    openPlaylistOnYouTube,
  };
});
