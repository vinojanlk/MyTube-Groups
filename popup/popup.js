/* popup.js - TubeNexus AI lightweight settings popup
   Reuses existing storage, backup, snapshot, alerts, and watched modules.
   No unsupported settings or placeholder buttons. */

(function () {
  'use strict';

  const api = globalThis.browser || globalThis.chrome;
  const Core = globalThis.MyTubeCore;
  const Storage = globalThis.TubeNexusStorage || null;
  const Backup = globalThis.TubeNexusBackup;
  const Snapshot = globalThis.TubeNexusSnapshot;
  const Alerts = globalThis.TubeNexusAlerts;
  const Watched = globalThis.TubeNexusWatched;

  if (!api || !api.storage || !api.storage.local) {
    console.error('[TubeNexus][popup] storage API unavailable');
    return;
  }

  const STORAGE_KEY = (Core && Core.STORAGE_KEY) || 'myTubeGroupsData';

  // ---------- DOM elements ----------
  const els = {
    tabSettings: document.getElementById('tabSettings'),
    tabNotifications: document.getElementById('tabNotifications'),
    tabBackup: document.getElementById('tabBackup'),
    panelSettings: document.getElementById('panelSettings'),
    panelNotifications: document.getElementById('panelNotifications'),
    panelBackup: document.getElementById('panelBackup'),
    chkHideGroupIcons: document.getElementById('chkHideGroupIcons'),
    chkHideCounts: document.getElementById('chkHideCounts'),
    chkHideWatched: document.getElementById('chkHideWatched'),
    chkAutoTrackWatched: document.getElementById('chkAutoTrackWatched'),
    selWatchedThreshold: document.getElementById('selWatchedThreshold'),
    chkDarkTheme: document.getElementById('chkDarkTheme'),
    chkEnableNotifications: document.getElementById('chkEnableNotifications'),
    chkQuietHours: document.getElementById('chkQuietHours'),
    selQuietStart: document.getElementById('selQuietStart'),
    selQuietEnd: document.getElementById('selQuietEnd'),
    btnNotificationHistory: document.getElementById('btnNotificationHistory'),
    btnExportBackup: document.getElementById('btnExportBackup'),
    btnImportBackup: document.getElementById('btnImportBackup'),
    btnManageSnapshots: document.getElementById('btnManageSnapshots'),
    chkAutoSnapshots: document.getElementById('chkAutoSnapshots'),
    selSnapshotFrequency: document.getElementById('selSnapshotFrequency'),
    selSnapshotRetention: document.getElementById('selSnapshotRetention'),
    btnOpenDashboard: document.getElementById('btnOpenDashboard'),
    popupStatus: document.getElementById('popupStatus'),
    fileImport: document.getElementById('fileImport'),
  };

  const KEYS = {
    SETTINGS: STORAGE_KEY,
    WATCHED: 'myTubeWatchedData',
    ALERTS: 'myTubeAlertsData',
    SNAPSHOTS: 'myTubeSnapshotData',
  };

  // ---------- status toast ----------
  function setStatus(msg, kind = 'info') {
    const el = els.popupStatus;
    if (!el) return;
    el.textContent = msg;
    el.style.color = kind === 'ok' ? 'var(--accent-2)' : kind === 'err' ? 'var(--danger)' : 'var(--accent)';
    clearTimeout(setStatus._t);
    setStatus._t = setTimeout(() => { el.textContent = ''; }, 2500);
  }

  // ---------- storage helpers ----------
  async function get(key) {
    return new Promise((resolve, reject) => {
      api.storage.local.get(key, (res) => {
        const err = api.runtime && api.runtime.lastError;
        if (err) reject(new Error(err.message)); else resolve(res || {});
      });
    });
  }
  async function set(obj) {
    return new Promise((resolve, reject) => {
      api.storage.local.set(obj, () => {
        const err = api.runtime && api.runtime.lastError;
        if (err) reject(new Error(err.message)); else resolve();
      });
    });
  }

  // ---------- tab switching ----------
  function showPanel(panelId) {
    for (const [tabId, panelId2] of [
      ['tabSettings', 'panelSettings'],
      ['tabNotifications', 'panelNotifications'],
      ['tabBackup', 'panelBackup'],
    ]) {
      const tab = els[tabId];
      const panel = els[panelId2];
      const active = tabId === panelId.replace('panel', 'tab');
      if (active) {
        tab.setAttribute('aria-selected', 'true');
        tab.classList.add('active');
        panel.hidden = false;
        panel.setAttribute('aria-hidden', 'false');
      } else {
        tab.setAttribute('aria-selected', 'false');
        tab.classList.remove('active');
        panel.hidden = true;
        panel.setAttribute('aria-hidden', 'true');
      }
    }
  }

  for (const [tabId, panelId] of [
    ['tabSettings', 'panelSettings'],
    ['tabNotifications', 'panelNotifications'],
    ['tabBackup', 'panelBackup'],
  ]) {
    els[tabId].addEventListener('click', () => showPanel(panelId));
  }

  // ---------- load settings ----------
  async function loadSettings() {
    try {
      const raw = await get(KEYS.SETTINGS);
      const data = Core && Core.normalizeData ? Core.normalizeData(raw) : raw;
      const settings = data && data.settings ? data.settings : {};

      els.chkHideGroupIcons.checked = Boolean(settings.hideGroupIcons);
      els.chkHideCounts.checked = Boolean(settings.hideCounts);
      els.chkHideWatched.checked = Boolean(settings.hideWatched);
      els.chkDarkTheme.checked = Boolean(settings.darkMode !== false);
    } catch (e) {
      console.warn('[TubeNexus][popup] load settings', e.message);
    }

    // Watched settings
    try {
      const raw = await get(KEYS.WATCHED);
      const watched = Watched && Watched.normalizeSettings ? Watched.normalizeSettings(raw) : {};
      els.chkAutoTrackWatched.checked = Boolean(watched.autoTrackingEnabled);
      els.selWatchedThreshold.value = watched.completionThreshold || 85;
    } catch (e) {
      console.warn('[TubeNexus][popup] load watched', e.message);
    }

    // Alerts settings
    try {
      const raw = await get(KEYS.ALERTS);
      const alerts = Alerts && Alerts.normalizeAlertsSettings ? Alerts.normalizeAlertsSettings(raw) : null;
      // Use first enabled group as UI proxy, or defaults
      let anyEnabled = false;
      let firstCfg = null;
      if (alerts && alerts.groups) {
        for (const [gid, c] of Object.entries(alerts.groups)) {
          if (!firstCfg) firstCfg = c;
          if (c.enabled) anyEnabled = true;
        }
      }
      els.chkEnableNotifications.checked = anyEnabled || false;
      if (firstCfg && firstCfg.quietHours) {
        els.chkQuietHours.checked = Boolean(firstCfg.quietHours.enabled);
        const pad = (n) => String(n).padStart(2, '0');
        els.selQuietStart.value = pad(firstCfg.quietHours.startHour) + ':00';
        els.selQuietEnd.value = pad(firstCfg.quietHours.endHour) + ':00';
      }
    } catch (e) {
      console.warn('[TubeNexus][popup] load alerts', e.message);
    }

    // Snapshot settings
    try {
      const raw = await get(KEYS.SNAPSHOTS);
      const snap = Snapshot && Snapshot.normalizeSettings ? Snapshot.normalizeSettings(raw) : {};
      els.chkAutoSnapshots.checked = Boolean(snap.autoSnapshots);
      els.selSnapshotFrequency.value = snap.frequencyMinutes || 60;
      els.selSnapshotRetention.value = snap.retentionCount || 10;
    } catch (e) {
      console.warn('[TubeNexus][popup] load snapshots', e.message);
    }
  }

  // ---------- save settings ----------
  async function saveSettings() {
    try {
      const raw = await get(KEYS.SETTINGS);
      const data = Core && Core.normalizeData ? Core.normalizeData(raw) : raw;
      if (!data.settings) data.settings = {};

      data.settings.hideGroupIcons = els.chkHideGroupIcons.checked;
      data.settings.hideCounts = els.chkHideCounts.checked;
      data.settings.hideWatched = els.chkHideWatched.checked;
      data.settings.darkMode = els.chkDarkTheme.checked;

      await set({ [KEYS.SETTINGS]: Core && Core.normalizeData ? Core.normalizeData(data) : data });
      setStatus('Settings saved', 'ok');
    } catch (e) {
      setStatus('Failed to save settings: ' + e.message, 'err');
    }
  }

  async function saveWatched() {
    try {
      const obj = {
        autoTrackingEnabled: els.chkAutoTrackWatched.checked,
        completionThreshold: Number(els.selWatchedThreshold.value) || 85,
      };
      await set({ [KEYS.WATCHED]: obj });
      setStatus('Watched settings saved', 'ok');
    } catch (e) {
      setStatus('Failed to save watched settings: ' + e.message, 'err');
    }
  }

  async function saveAlerts() {
    try {
      const raw = await get(KEYS.ALERTS);
      const alerts = Alerts && Alerts.normalizeAlertsSettings ? Alerts.normalizeAlertsSettings(raw) : new (Alerts && Alerts.AlertsConfig)();
      if (!alerts) return;

      const enabled = els.chkEnableNotifications.checked;
      const quietEnabled = els.chkQuietHours.checked;
      const startH = Number(els.selQuietStart.value.split(':')[0]) || 22;
      const endH = Number(els.selQuietEnd.value.split(':')[0]) || 8;

      // Apply to all configured groups
      if (alerts.groups && alerts.groups.size > 0) {
        for (const [gid] of alerts.groups) {
          const c = alerts.get(gid);
          c.enabled = enabled;
          c.quietHours = { enabled: quietEnabled, startHour: startH, endHour: endH };
          alerts.set(gid, c);
        }
      } else {
        // No groups yet — create a default placeholder config so preferences persist
        alerts.enable('default');
        const c = alerts.get('default');
        c.quietHours = { enabled: quietEnabled, startHour: startH, endHour: endH };
        alerts.set('default', c);
      }

      await set({ [KEYS.ALERTS]: { alerts: alerts.toJSON() } });
      setStatus('Notification settings saved', 'ok');
    } catch (e) {
      setStatus('Failed to save notification settings: ' + e.message, 'err');
    }
  }

  async function saveSnapshots() {
    try {
      const obj = {
        autoSnapshots: els.chkAutoSnapshots.checked,
        frequencyMinutes: Number(els.selSnapshotFrequency.value) || 60,
        retentionCount: Number(els.selSnapshotRetention.value) || 10,
      };
      await set({ [KEYS.SNAPSHOTS]: obj });
      setStatus('Snapshot settings saved', 'ok');
    } catch (e) {
      setStatus('Failed to save snapshot settings: ' + e.message, 'err');
    }
  }

  // Wire up change handlers (debounced)
  function wireChange(el, fn) {
    el.addEventListener('change', () => { clearTimeout(wireChange._t); wireChange._t = setTimeout(fn, 400); });
    el.addEventListener('input', () => { clearTimeout(wireChange._t); wireChange._t = setTimeout(fn, 400); });
  }

  wireChange(els.chkHideGroupIcons, saveSettings);
  wireChange(els.chkHideCounts, saveSettings);
  wireChange(els.chkHideWatched, saveSettings);
  wireChange(els.chkDarkTheme, saveSettings);
  wireChange(els.chkAutoTrackWatched, saveWatched);
  wireChange(els.selWatchedThreshold, saveWatched);
  wireChange(els.chkEnableNotifications, saveAlerts);
  wireChange(els.chkQuietHours, saveAlerts);
  wireChange(els.selQuietStart, saveAlerts);
  wireChange(els.selQuietEnd, saveAlerts);
  wireChange(els.chkAutoSnapshots, saveSnapshots);
  wireChange(els.selSnapshotFrequency, saveSnapshots);
  wireChange(els.selSnapshotRetention, saveSnapshots);

  // ---------- actions ----------
  els.btnOpenDashboard.addEventListener('click', async () => {
    try {
      await api.tabs.create({ url: api.runtime.getURL('dashboard.html'), active: true });
      window.close();
    } catch (e) {
      setStatus('Cannot open dashboard: ' + e.message, 'err');
    }
  });

  els.btnNotificationHistory.addEventListener('click', async () => {
    try {
      await api.tabs.create({ url: api.runtime.getURL('dashboard.html#tab=alerts'), active: true });
      window.close();
    } catch (e) {
      setStatus('Cannot open history: ' + e.message, 'err');
    }
  });

  els.btnExportBackup.addEventListener('click', async () => {
    try {
      const raw = await new Promise((resolve, reject) => {
        api.storage.local.get(null, (res) => {
          const err = api.runtime && api.runtime.lastError;
          if (err) reject(new Error(err.message)); else resolve(res || {});
        });
      });
      let json;
      if (Backup && Backup.exportJson) {
        json = Backup.exportJson(raw);
      } else {
        json = JSON.stringify(raw, null, 2);
      }
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'tubenexus-ai-backup-' + new Date().toISOString().slice(0, 16).replace(/:/g, '-') + '.json';
      a.click();
      URL.revokeObjectURL(url);
      setStatus('Backup exported', 'ok');
    } catch (e) {
      setStatus('Export failed: ' + e.message, 'err');
    }
  });

  els.btnImportBackup.addEventListener('click', () => {
    els.fileImport.click();
  });

  els.fileImport.addEventListener('change', async (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const raw = JSON.parse(text);
      if (Backup && Backup.importJson) {
        const currentRaw = await new Promise((resolve, reject) => {
          api.storage.local.get(null, (res) => {
            const err = api.runtime && api.runtime.lastError;
            if (err) reject(new Error(err.message)); else resolve(res || {});
          });
        });
        const next = Backup.importJson(text, 'merge', currentRaw);
        await new Promise((resolve, reject) => {
          api.storage.local.set(next, () => {
            const err = api.runtime && api.runtime.lastError;
            if (err) reject(new Error(err.message)); else resolve();
          });
        });
      } else {
        await set({ [KEYS.SETTINGS]: raw });
      }
      setStatus('Backup imported', 'ok');
      event.target.value = '';
    } catch (e) {
      setStatus('Import failed: ' + e.message, 'err');
    }
  });

  els.btnManageSnapshots.addEventListener('click', async () => {
    try {
      await api.tabs.create({ url: api.runtime.getURL('dashboard.html#tab=snapshots'), active: true });
      window.close();
    } catch (e) {
      setStatus('Cannot open snapshots: ' + e.message, 'err');
    }
  });

  // ---------- init ----------
  loadSettings().catch((e) => console.warn('[TubeNexus][popup] init', e.message));

})();
