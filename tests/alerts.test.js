// tests/alerts.test.js - Unit tests for TubeNexus AI Nexus Alerts engine.
// Pure, DOM-free unit tests for TubeNexusAlerts.
// Runs in Node with mocked TubeNexusFeed and Notification API.

const test = require('node:test');
const assert = require('node:assert');

// Load alerts.js UMD into the current (Node) context so TubeNexusAlerts is exposed
// on the same globalThis.
(function () {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const src = fs.readFileSync(require('node:path').join(__dirname, '..', 'build', 'alerts.js'), 'utf8');

  // Mock TubeNexusFeed.fetchChannelFeeds so checkForNewVideos is testable without network.
  globalThis.TubeNexusFeed = {
    fetchChannelFeeds: async (channelIds, fetchFn, opts) => {
      const results = new Map(); const errors = new Map();
      for (const id of channelIds) {
        try { results.set(id, await fetchFn(id)); } catch (e) { errors.set(id, e.message); }
      }
      return { results, errors };
    },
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
  };

  vm.runInThisContext(src);
})();

const Alerts = globalThis.TubeNexusAlerts;

const now = Date.now();
const oneHourAgo = now - 60 * 60 * 1000;
const twoHoursAgo = now - 2 * 60 * 60 * 1000;
const oneHourFromNow = now + 60 * 60 * 1000;

const groups = {
  g1: { id: 'g1', name: 'Tech Channels', channels: ['ch1', 'ch2'] },
  g2: { id: 'g2', name: 'Music Channels', channels: ['ch3'] },
  g3: { id: 'g3', name: 'Nested Parent', channels: ['ch4'] },
  g4: { id: 'g4', name: 'Child', parentId: 'g3', channels: ['ch5'] },
};

const videosByChannel = {
  ch1: [
    { id: 'nv1', title: 'New Video 1', pubMs: oneHourAgo, channelTitle: 'Ch 1' },
    { id: 'hv1', title: 'Historical Video', pubMs: twoHoursAgo, channelTitle: 'Ch 1' },
  ],
  ch2: [
    { id: 'nv2', title: 'New Video 2', pubMs: oneHourAgo + 1000, channelTitle: 'Ch 2' },
  ],
  ch3: [],
  ch4: [
    { id: 'nv3', title: 'New Video 3', pubMs: oneHourAgo + 2000, channelTitle: 'Ch 4' },
  ],
  ch5: [
    { id: 'nv4', title: 'Nested New Video', pubMs: oneHourAgo + 3000, channelTitle: 'Ch 5' },
  ],
};

function makeFetchFn() {
  return async (channelId) => [...(videosByChannel[channelId] || [])];
}

test('alerts: AlertsConfig defaults and get/set', () => {
  const cfg = new Alerts.AlertsConfig();
  const d = cfg.get('g1');
  assert.strictEqual(d.enabled, false);
  assert.strictEqual(d.intervalMinutes, Alerts.DEFAULT_CHECK_INTERVAL_MINUTES);
  assert.strictEqual(d.lastCheckedMs, null);

  cfg.set('g1', { enabled: true, intervalMinutes: 60 });
  const d2 = cfg.get('g1');
  assert.strictEqual(d2.enabled, true);
  assert.strictEqual(d2.intervalMinutes, 60);
});

test('alerts: AlertsConfig.enable does not seed lastCheckedMs (baseline set on first check)', () => {
  const cfg = new Alerts.AlertsConfig();
  cfg.enable('g1');
  const d = cfg.get('g1');
  assert.strictEqual(d.enabled, true);
  assert.strictEqual(d.lastCheckedMs, null); // baseline established on first check
});

test('alerts: AlertsConfig.shouldCheck first run returns true', () => {
  const cfg = new Alerts.AlertsConfig();
  cfg.enable('g1');
  assert.strictEqual(cfg.shouldCheck('g1', now), true);
});

test('alerts: AlertsConfig.shouldCheck returns false before interval due', () => {
  const cfg = new Alerts.AlertsConfig();
  cfg.set('g1', { enabled: true, intervalMinutes: 120, lastCheckedMs: now - 30 * 60 * 1000 }); // 30 min ago
  assert.strictEqual(cfg.shouldCheck('g1', now), false);
});

test('alerts: AlertsConfig.shouldCheck returns true after interval due', () => {
  const cfg = new Alerts.AlertsConfig();
  cfg.set('g1', { enabled: true, intervalMinutes: 30, lastCheckedMs: now - 40 * 60 * 1000 }); // 40 min ago
  assert.strictEqual(cfg.shouldCheck('g1', now), true);
});

test('alerts: AlertsConfig.disable', () => {
  const cfg = new Alerts.AlertsConfig();
  cfg.enable('g1');
  cfg.disable('g1');
  assert.strictEqual(cfg.get('g1').enabled, false);
  assert.strictEqual(cfg.shouldCheck('g1', now), false);
});

test('alerts: AlertsHistory dedup prevents duplicate notifications', () => {
  const h = new Alerts.AlertsHistory();
  assert.strictEqual(h.add('g1', 'G1', 'v1', 'T1', 'C1', 'url1', now), true);
  assert.strictEqual(h.add('g1', 'G1', 'v1', 'T1', 'C1', 'url1', now), false); // dup
  assert.strictEqual(h.getUnread('g1'), 1);
});

test('alerts: AlertsHistory unread counters and markRead', () => {
  const h = new Alerts.AlertsHistory();
  h.add('g1', 'G1', 'v1', 'T1', 'C1', 'u1', now);
  h.add('g1', 'G1', 'v2', 'T2', 'C2', 'u2', now);
  h.add('g2', 'G2', 'v3', 'T3', 'C3', 'u3', now);
  assert.strictEqual(h.getUnread('g1'), 2);
  assert.strictEqual(h.getUnread('g2'), 1);
  const n = h.markRead('g1');
  assert.strictEqual(n, 2);
  assert.strictEqual(h.getUnread('g1'), 0);
  assert.strictEqual(h.getUnread('g2'), 1);
});

test('alerts: AlertsHistory getHistory sorted newest first', () => {
  const h = new Alerts.AlertsHistory();
  h.add('g1', 'G1', 'v1', 'T1', 'C1', 'u1', now - 1000);
  h.add('g1', 'G1', 'v2', 'T2', 'C2', 'u2', now);
  const hist = h.getHistory('g1');
  assert.strictEqual(hist[0].videoId, 'v2');
  assert.strictEqual(hist[1].videoId, 'v1');
});

test('alerts: combineNotifications batches multiple uploads', () => {
  const n = Alerts.combineNotifications('g1', 'Tech', [
    { id: 'v1', title: 'Video A', channelTitle: 'Ch A' },
    { id: 'v2', title: 'Video B', channelTitle: 'Ch B' },
  ]);
  assert.ok(n);
  assert.strictEqual(n.count, 2);
  assert.ok(n.body.includes('2 new videos'));
  assert.strictEqual(n.videoId, 'v1');

  const single = Alerts.combineNotifications('g1', 'Tech', [
    { id: 'v1', title: 'Solo Video', channelTitle: 'Ch A' },
  ]);
  assert.strictEqual(single.count, 1);
  assert.strictEqual(single.body, 'Solo Video');

  assert.strictEqual(Alerts.combineNotifications('g1', 'Tech', []), null);
});

test('alerts: inQuietHours respects enabled and wrap-around', () => {
  const d23 = new Date(2026, 0, 1, 23, 0); // 23:00
  const d2 = new Date(2026, 0, 1, 2, 0);   // 02:00
  const d12 = new Date(2026, 0, 1, 12, 0); // 12:00

  assert.strictEqual(Alerts.inQuietHours(d23, true, 22, 8), true);
  assert.strictEqual(Alerts.inQuietHours(d2, true, 22, 8), true);
  assert.strictEqual(Alerts.inQuietHours(d12, true, 22, 8), false);
  assert.strictEqual(Alerts.inQuietHours(d23, false, 22, 8), false);
});

test('alerts: checkForNewVideos returns only new videos, excludes historical', async () => {
  const cfg = new Alerts.AlertsConfig();
  cfg.enable('g1');
  cfg.markChecked('g1', twoHoursAgo); // last checked 2 hours ago

  const result = await Alerts.checkForNewVideos(groups, 'g1', makeFetchFn(), cfg, { now });
  assert.strictEqual(result.checked, true);
  // nv1, nv2 are after lastChecked (2h ago); hv1 is before -> excluded
  const ids = result.videos.map((v) => v.id).sort();
  assert.ok(ids.includes('nv1'));
  assert.ok(ids.includes('nv2'));
  assert.ok(!ids.includes('hv1'));
});

test('alerts: checkForNewVideos includes nested subgroup channels', async () => {
  const cfg = new Alerts.AlertsConfig();
  cfg.enable('g3'); // parent with nested child g4
  cfg.markChecked('g3', twoHoursAgo);

  const result = await Alerts.checkForNewVideos(groups, 'g3', makeFetchFn(), cfg, { now });
  const ids = result.videos.map((v) => v.id);
  assert.ok(ids.includes('nv3'), 'parent channel new video included');
  assert.ok(ids.includes('nv4'), 'nested child channel new video included');
});

test('alerts: checkForNewVideos respects quiet hours', async () => {
  const cfg = new Alerts.AlertsConfig();
  cfg.enable('g1');
  cfg.setQuietHours('g1', true, 22, 8);

  // 23:00 on Jan 1 2026 - inside quiet hours 22:00-08:00
  const quietNow = new Date(2026, 0, 1, 23, 0).getTime();
  const twoHoursAgo = quietNow - 2 * 60 * 60 * 1000;
  cfg.markChecked('g1', twoHoursAgo);

  const result = await Alerts.checkForNewVideos(groups, 'g1', makeFetchFn(), cfg, { now: quietNow });
  assert.strictEqual(result.checked, false);
  assert.strictEqual(result.reason, 'quiet hours');
  assert.deepStrictEqual(result.videos, []);
});

test('alerts: checkForNewVideos skips disabled group', async () => {
  const cfg = new Alerts.AlertsConfig();
  // g1 not enabled
  const result = await Alerts.checkForNewVideos(groups, 'g1', makeFetchFn(), cfg, { now });
  assert.strictEqual(result.checked, false);
  assert.strictEqual(result.reason, 'not enabled');
});

test('alerts: checkForNewVideos excludes watched when option set', async () => {
  const cfg = new Alerts.AlertsConfig();
  cfg.enable('g1');
  cfg.markChecked('g1', twoHoursAgo);

  const watchedStore = { isWatched: (vid) => vid === 'nv1' };
  const result = await Alerts.checkForNewVideos(groups, 'g1', makeFetchFn(), cfg, { now, watchedStore, excludeWatched: true });
  const ids = result.videos.map((v) => v.id);
  assert.ok(!ids.includes('nv1'), 'watched video excluded');
  assert.ok(ids.includes('nv2'), 'unwatched video included');
});

test('alerts: checkForNewVideos not due before interval', async () => {
  const cfg = new Alerts.AlertsConfig();
  cfg.enable('g1');
  cfg.markChecked('g1', now - 10 * 60 * 1000); // 10 min ago, interval 30 min default
  const result = await Alerts.checkForNewVideos(groups, 'g1', makeFetchFn(), cfg, { now });
  assert.strictEqual(result.checked, false);
  assert.strictEqual(result.reason, 'not due');
});

test('alerts: requestNotificationPermission granted when already granted', async () => {
  const orig = globalThis.Notification;
  globalThis.Notification = { permission: 'granted' };
  try {
    const r = await Alerts.requestNotificationPermission();
    assert.strictEqual(r.granted, true);
  } finally {
    globalThis.Notification = orig;
  }
});

test('alerts: alertsPayload serializes config + history', () => {
  const cfg = new Alerts.AlertsConfig();
  cfg.enable('g1');
  const h = new Alerts.AlertsHistory();
  h.add('g1', 'G1', 'v1', 'T1', 'C1', 'u1', now);
  const payload = Alerts.alertsPayload(cfg, h);
  assert.ok(payload.alerts);
  assert.ok(payload.alerts.groups.g1);
  assert.strictEqual(payload.alerts.groups.g1.enabled, true);
  assert.strictEqual(payload.alerts.entries.length, 1);
});

test('alerts: constants exported', () => {
  assert.strictEqual(Alerts.DEFAULT_CHECK_INTERVAL_MINUTES, 30);
  assert.strictEqual(Alerts.DEFAULT_QUIET_HOURS_START, 22);
  assert.strictEqual(Alerts.DEFAULT_QUIET_HOURS_END, 8);
  assert.strictEqual(Alerts.DEFAULT_MAX_HISTORY, 200);
  assert.strictEqual(Alerts.ALERTS_STORAGE_KEY, 'myTubeAlertsData');
});
