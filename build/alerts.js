/* alerts.js - TubeNexus AI Nexus Alerts notification engine (UMD: browser, content scripts, Node tests)
 *
 * Optional group-specific new-video notifications. Reuses existing RSS / feed caching
 * infrastructure (TubeNexusFeed) and storage architecture. Pure, testable logic with
 * no DOM. Notification permission is requested only when a user enables the feature;
 * historical uploads are never notified on first setup.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.TubeNexusAlerts = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ---- Storage key ----
  const ALERTS_STORAGE_KEY = 'myTubeAlertsData';

  // ---- Defaults ----
  const DEFAULT_CHECK_INTERVAL_MINUTES = 30;
  const DEFAULT_QUIET_HOURS_ENABLED = false;
  const DEFAULT_QUIET_HOURS_START = 22; // 22:00
  const DEFAULT_QUIET_HOURS_END = 8;    // 08:00
  const DEFAULT_MAX_HISTORY = 200;

  // Quiet-hours check: returns true if now is within [start, end) wrapping midnight.
  function inQuietHours(now, enabled, startHour, endHour) {
    if (!enabled) return false;
    const h = now.getHours();
    const start = Math.max(0, Math.min(23, Number(startHour) || 0));
    const end = Math.max(0, Math.min(23, Number(endHour) || 0));
    if (start === end) return false; // disabled / full-day edge
    if (start < end) return h >= start && h < end;
    // wraps midnight: e.g. 22 -> 8
    return h >= start || h < end;
  }

  // ---- AlertsConfig: per-group notification settings ----
  class AlertsConfig {
    constructor() {
      // groupId -> { enabled, intervalMinutes, lastCheckedMs, quietHours }
      this.groups = new Map();
    }
    static defaults() {
      return {
        enabled: false,
        intervalMinutes: DEFAULT_CHECK_INTERVAL_MINUTES,
        lastCheckedMs: null,
        quietHours: {
          enabled: DEFAULT_QUIET_HOURS_ENABLED,
          startHour: DEFAULT_QUIET_HOURS_START,
          endHour: DEFAULT_QUIET_HOURS_END,
        },
      };
    }
    get(groupId) {
      return this.groups.get(groupId) || Object.assign({}, AlertsConfig.defaults());
    }
    set(groupId, cfg) {
      const d = Object.assign({}, AlertsConfig.defaults(), cfg || {});
      d.lastCheckedMs = d.lastCheckedMs || null;
      this.groups.set(groupId, d);
    }
    enable(groupId) {
      const c = this.get(groupId);
      c.enabled = true;
      // Do NOT seed lastCheckedMs here: the first check establishes the baseline
      // using `now` as the cutoff so historical uploads are never notified.
      this.set(groupId, c);
    }
    disable(groupId) {
      const c = this.get(groupId);
      c.enabled = false;
      this.set(groupId, c);
    }
    setInterval(groupId, minutes) {
      const c = this.get(groupId);
      c.intervalMinutes = Math.max(1, Math.min(10080, Number(minutes) || DEFAULT_CHECK_INTERVAL_MINUTES));
      this.set(groupId, c);
    }
    setQuietHours(groupId, enabled, startHour, endHour) {
      const c = this.get(groupId);
      c.quietHours = {
        enabled: Boolean(enabled),
        startHour: Math.max(0, Math.min(23, Number(startHour) || DEFAULT_QUIET_HOURS_START)),
        endHour: Math.max(0, Math.min(23, Number(endHour) || DEFAULT_QUIET_HOURS_END)),
      };
      this.set(groupId, c);
    }
    markChecked(groupId, ts) {
      const c = this.get(groupId);
      c.lastCheckedMs = Number.isFinite(ts) ? ts : Date.now();
      this.set(groupId, c);
    }
    shouldCheck(groupId, now) {
      const c = this.get(groupId);
      if (!c.enabled) return false;
      if (!c.lastCheckedMs) return true; // first run: check, but only NEW videos notified
      const due = now - c.lastCheckedMs >= c.intervalMinutes * 60 * 1000;
      return due;
    }
    allEnabled() {
      const out = [];
      for (const [gid, c] of this.groups) if (c.enabled) out.push(gid);
      return out;
    }
    toJSON() {
      const out = {};
      for (const [gid, c] of this.groups) out[gid] = c;
      return out;
    }
    static fromJSON(raw) {
      const cfg = new AlertsConfig();
      const src = raw && typeof raw === 'object' ? raw : {};
      for (const [gid, c] of Object.entries(src)) {
        if (!c || typeof c !== 'object') continue;
        cfg.set(gid, c);
      }
      return cfg;
    }
  }

  // ---- AlertsHistory: notification history with dedup + unread counters ----
  class AlertsHistory {
    constructor() {
      // entries: [{ id, groupId, groupName, videoId, videoTitle, channelTitle, videoUrl, notifiedAt, read }]
      this.entries = [];
      // unreadCount[groupId] -> number
      this.unreadCount = new Map();
      // dedup set: "groupId:videoId"
      this._dedup = new Set();
    }
    static fromJSON(raw) {
      const h = new AlertsHistory();
      const src = raw && typeof raw === 'object' ? raw : {};
      if (Array.isArray(src.entries)) {
        for (const e of src.entries) {
          if (!e || !e.videoId || !e.groupId) continue;
          h.entries.push(Object.assign({}, e));
          h._dedup.add(e.groupId + ':' + e.videoId);
          if (!e.read) {
            h.unreadCount.set(e.groupId, (h.unreadCount.get(e.groupId) || 0) + 1);
          }
        }
      }
      // trim to max
      while (h.entries.length > DEFAULT_MAX_HISTORY) {
        const old = h.entries.shift();
        if (old && !old.read) {
          const n = h.unreadCount.get(old.groupId) || 0;
          h.unreadCount.set(old.groupId, Math.max(0, n - 1));
        }
      }
      return h;
    }
    add(groupId, groupName, videoId, videoTitle, channelTitle, videoUrl, notifiedAt) {
      const key = groupId + ':' + videoId;
      if (this._dedup.has(key)) return false; // duplicate prevention
      const entry = {
        id: 'alert_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8),
        groupId,
        groupName,
        videoId,
        videoTitle: videoTitle || '',
        channelTitle: channelTitle || '',
        videoUrl: videoUrl || '',
        notifiedAt: Number.isFinite(notifiedAt) ? notifiedAt : Date.now(),
        read: false,
      };
      this.entries.push(entry);
      this._dedup.add(key);
      this.unreadCount.set(groupId, (this.unreadCount.get(groupId) || 0) + 1);
      // trim excess
      while (this.entries.length > DEFAULT_MAX_HISTORY) {
        const old = this.entries.shift();
        if (old && !old.read) {
          const n = this.unreadCount.get(old.groupId) || 0;
          this.unreadCount.set(old.groupId, Math.max(0, n - 1));
        }
      }
      return true;
    }
    markRead(groupId) {
      let n = 0;
      for (const e of this.entries) {
        if (e.groupId === groupId && !e.read) {
          e.read = true;
          n++;
        }
      }
      if (n > 0) this.unreadCount.set(groupId, 0);
      return n;
    }
    markReadEntry(entryId) {
      for (const e of this.entries) {
        if (e.id === entryId && !e.read) {
          e.read = true;
          const n = Math.max(0, (this.unreadCount.get(e.groupId) || 0) - 1);
          this.unreadCount.set(e.groupId, n);
          return true;
        }
      }
      return false;
    }
    getUnread(groupId) {
      return this.unreadCount.get(groupId) || 0;
    }
    getHistory(groupId, limit) {
      let list = this.entries.filter((e) => !groupId || e.groupId === groupId);
      list = list.slice().sort((a, b) => (b.notifiedAt || 0) - (a.notifiedAt || 0));
      if (Number.isFinite(limit)) list = list.slice(0, limit);
      return list;
    }
    clear(groupId) {
      if (groupId) {
        for (const e of this.entries) if (e.groupId === groupId && !e.read) {
          const n = Math.max(0, (this.unreadCount.get(groupId) || 0) - 1);
          this.unreadCount.set(groupId, n);
        }
        this.entries = this.entries.filter((e) => e.groupId !== groupId);
        this._dedup = new Set(this.entries.map((e) => e.groupId + ':' + e.videoId));
      } else {
        this.entries = [];
        this.unreadCount.clear();
        this._dedup.clear();
      }
    }
    toJSON() {
      return { entries: this.entries };
    }
  }

  // ---- checkForNewVideos: fetch feed, compare vs lastChecked, return only NEW videos ----
  // groups: MyTubeCore groups map; groupId: target group
  // fetchFn: (channelId) => Promise<video[]> (TubeNexusFeed.fetchChannelFeeds style)
  // config: AlertsConfig; watchedStore: optional TubeNexusWatched.WatchedStore
  // now: current timestamp; feedCache: optional TubeNexusFeed.FeedCache
  async function checkForNewVideos(groups, groupId, fetchFn, config, opts) {
    const o = opts || {};
    const watchedStore = o.watchedStore || null;
    const feedCache = o.feedCache || null;
    const now = Number.isFinite(o.now) ? o.now : Date.now();

    const cfg = config.get(groupId);
    if (!cfg.enabled) return { videos: [], groupId, checked: false, reason: 'not enabled' };
    if (!config.shouldCheck(groupId, now)) return { videos: [], groupId, checked: false, reason: 'not due' };
    if (inQuietHours(new Date(now), cfg.quietHours.enabled, cfg.quietHours.startHour, cfg.quietHours.endHour)) {
      return { videos: [], groupId, checked: false, reason: 'quiet hours' };
    }

    const channelIds = (groups && groups[groupId] && groups[groupId].channels)
      ? [...groups[groupId].channels]
      : [];
    // Include nested subgroup channels via TubeNexusFeed.getGroupChannelIds if available.
    let allChannelIds = channelIds;
    if (typeof globalThis !== 'undefined' && globalThis.TubeNexusFeed &&
        typeof globalThis.TubeNexusFeed.getGroupChannelIds === 'function') {
      allChannelIds = globalThis.TubeNexusFeed.getGroupChannelIds(groups, groupId);
    }

    const { results, errors } = await globalThis.TubeNexusFeed.fetchChannelFeeds(allChannelIds, fetchFn, {
      concurrency: o.concurrency || 5,
      signal: o.signal,
      cache: feedCache,
    });

    // Flatten + dedupe.
    let all = [];
    for (const v of results.values()) all.push(...v);
    const byId = new Map();
    for (const v of all) {
      if (!byId.has(v.id)) byId.set(v.id, v);
    }
    all = [...byId.values()];

    // Only videos published AFTER lastChecked are "new". On the very first
    // check (lastCheckedMs null) the cutoff is `now` itself, so historical
    // uploads are never notified when notifications are first enabled.
    const lastChecked = cfg.lastCheckedMs != null ? cfg.lastCheckedMs : now;
    const newest = lastChecked;
    const newVideos = all.filter((v) => v.pubMs && v.pubMs > lastChecked);

    // Exclude watched if option set.
    const excludeWatched = Boolean(o.excludeWatched);
    const filtered = excludeWatched && watchedStore
      ? newVideos.filter((v) => !watchedStore.isWatched(v.id))
      : newVideos;

    // Sort newest first.
    filtered.sort((a, b) => (b.pubMs || 0) - (a.pubMs || 0) || String(a.title || '').localeCompare(String(b.title || '')));

    // Update lastChecked to now (mark this check point). Only future uploads notified next time.
    config.markChecked(groupId, now);

    return {
      videos: filtered,
      groupId,
      checked: true,
      errors,
      newestPubMs: newest,
    };
  }

  // ---- combineNotifications: batch multiple uploads into one notification payload ----
  function combineNotifications(groupId, groupName, newVideos) {
    if (!Array.isArray(newVideos) || newVideos.length === 0) return null;
    const count = newVideos.length;
    const latest = newVideos[0];
    return {
      groupId,
      groupName,
      videoId: latest.id,
      videoTitle: latest.title || 'New video',
      channelTitle: latest.channelTitle || '',
      videoUrl: 'https://www.youtube.com/watch?v=' + encodeURIComponent(latest.id),
      notifiedAt: Date.now(),
      count, // combined count
      body: count === 1
        ? (latest.title || 'New video')
        : count + ' new video' + (count > 1 ? 's' : '') + ' from ' + (groupName || 'group'),
    };
  }

  // ---- requestNotificationPermission: only when user enables feature ----
  function requestNotificationPermission() {
    if (typeof globalThis === 'undefined' || !globalThis.Notification) {
      return Promise.resolve({ granted: false, error: 'Notification API unavailable' });
    }
    const perm = globalThis.Notification.permission;
    if (perm === 'granted') return Promise.resolve({ granted: true });
    if (perm === 'denied') return Promise.resolve({ granted: false, error: 'Notifications denied by user' });
    return globalThis.Notification.requestPermission().then((result) => ({ granted: result === 'granted' }));
  }

  // ---- showNotification: display a notification (mockable in tests) ----
  function showNotification(title, options, impl) {
    const notifyFn = impl || (typeof globalThis !== 'undefined' && globalThis.Notification
      ? globalThis.Notification.bind(globalThis)
      : null);
    if (!notifyFn) return null;
    return new notifyFn(title, options || {});
  }

  // ---- normalizeSettings / persist helpers ----
  function normalizeAlertsSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const alerts = src.alerts || {};
    const cfg = new AlertsConfig();
    if (alerts.groups && typeof alerts.groups === 'object') {
      for (const [gid, c] of Object.entries(alerts.groups)) cfg.set(gid, c);
    }
    return cfg;
  }
  function alertsPayload(config, history) {
    return {
      alerts: {
        groups: config.toJSON(),
        entries: history.toJSON().entries,
      },
    };
  }

  return {
    ALERTS_STORAGE_KEY,
    DEFAULT_CHECK_INTERVAL_MINUTES,
    DEFAULT_QUIET_HOURS_ENABLED,
    DEFAULT_QUIET_HOURS_START,
    DEFAULT_QUIET_HOURS_END,
    DEFAULT_MAX_HISTORY,
    inQuietHours,
    AlertsConfig,
    AlertsHistory,
    checkForNewVideos,
    combineNotifications,
    requestNotificationPermission,
    showNotification,
    normalizeAlertsSettings,
    alertsPayload,
  };
});
