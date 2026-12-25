/* build/backup.js - Nexus Sync: complete backup & restore engine for TubeNexus AI.
 *
 * Pure, testable logic (UMD factory) with no DOM dependencies. Collects data from
 * all local extension storage keys, strips credentials, supports merge/replace import,
 * schema migration, validation, and Chrome<->Firefox portability.
 *
 * Storage keys preserved:
 *   myTubeGroupsData        - groups, channels, tags, playlists, settings
 *   myTubeWatchedData       - watched video history
 *   myTubeDeckData          - Nexus Deck columns/layouts/queue
 *   myTubePlaybackQueue     - playback queue entries
 *   myTubeCommunityReadData - community post read/unread state
 *   myTubeAlertsData        - Nexus Alerts per-group config + history
 *
 * Credentials are NEVER exported: API keys, OAuth tokens, secrets are stripped.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.TubeNexusBackup = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ---- Storage keys ----
  const GROUPS_KEY = 'myTubeGroupsData';
  const WATCHED_KEY = 'myTubeWatchedData';
  const DECK_KEY = 'myTubeDeckData';
  const QUEUE_KEY = 'myTubePlaybackQueue';
  const COMMUNITY_KEY = 'myTubeCommunityReadData';
  const ALERTS_KEY = 'myTubeAlertsData';

  const ALL_STORAGE_KEYS = [GROUPS_KEY, WATCHED_KEY, DECK_KEY, QUEUE_KEY, COMMUNITY_KEY, ALERTS_KEY];

  // ---- Backup format version ----
  const BACKUP_VERSION = 2;

  // ---- Credential key patterns (stripped from export) ----
  const CREDENTIAL_PATTERN = /apikey|api_key|secret|token|client_secret|oauth/i;

  // ---- Defaults for each data block (used by migration/validation) ----
  function emptyGroupsBlock() {
    return { groups: {}, channels: {}, tags: {}, playlists: {}, settings: {} };
  }
  function emptyWatchedBlock() { return {}; }
  function emptyDeckBlock() { return { columns: [], columnOrder: [], layouts: [], activeLayoutId: null, queue: [] }; }
  function emptyQueueBlock() { return []; }
  function emptyCommunityBlock() { return {}; }
  function emptyAlertsBlock() { return { groups: {}, history: [] }; }

  // ---- Recursive credential stripping ----
  function stripCredentials(obj) {
    const copy = JSON.parse(JSON.stringify(obj || {}));
    (function strip(o) {
      if (!o || typeof o !== 'object') return;
      for (const k of Object.keys(o)) {
        if (CREDENTIAL_PATTERN.test(String(k))) {
          delete o[k];
        } else if (o[k] && typeof o[k] === 'object') {
          strip(o[k]);
        }
      }
    })(copy);
    return copy;
  }

  // ---- Assemble a full backup payload from raw per-key storage data ----
  // `raw` is an object keyed by storage key -> value (as returned by storage.local.get).
  function assembleBackup(raw) {
    const src = raw || {};
    const groupsRaw = src[GROUPS_KEY] || {};
    const watchedRaw = src[WATCHED_KEY] || {};
    const deckRaw = src[DECK_KEY] || {};
    const queueRaw = src[QUEUE_KEY] || [];
    const communityRaw = src[COMMUNITY_KEY] || {};
    const alertsRaw = src[ALERTS_KEY] || {};

    const groupsBlock = Object.assign({}, groupsRaw);
    if (groupsBlock.settings && typeof groupsBlock.settings === 'object') {
      groupsBlock.settings = stripCredentials(groupsBlock.settings);
    }

    const watchedBlock = stripCredentials(watchedRaw);
    const deckBlock = Object.assign({}, deckRaw);
    if (deckBlock.queue) delete deckBlock.queue; // queue stored separately under QUEUE_KEY
    const queueBlock = Array.isArray(queueRaw) ? [...queueRaw] : [];
    const communityBlock = stripCredentials(communityRaw);
    const alertsBlock = Object.assign({}, alertsRaw);
    if (alertsBlock.settings) alertsBlock.settings = stripCredentials(alertsBlock.settings);

    return {
      version: BACKUP_VERSION,
      createdAt: Date.now(),
      source: 'tubenexus-ai',
      data: {
        [GROUPS_KEY]: groupsBlock,
        [WATCHED_KEY]: watchedBlock,
        [DECK_KEY]: deckBlock,
        [QUEUE_KEY]: queueBlock,
        [COMMUNITY_KEY]: communityBlock,
        [ALERTS_KEY]: alertsBlock,
      },
    };
  }

  // ---- Validate a parsed backup object ----
  // Returns { ok: true, errors: [] } or { ok: false, errors: [...] }.
  function validateBackup(backup) {
    const errors = [];
    if (!backup || typeof backup !== 'object' || Array.isArray(backup)) {
      return { ok: false, errors: ['Backup is not a JSON object'] };
    }
    if (backup.version === undefined || backup.version === null) {
      errors.push('Missing backup version');
    } else if (Number(backup.version) !== BACKUP_VERSION) {
      // Allow older versions; migration handles them. Not a hard error.
    }
    if (!backup.data || typeof backup.data !== 'object' || Array.isArray(backup.data)) {
      errors.push('Missing backup data block');
      return { ok: false, errors };
    }
    const data = backup.data;
    // Each block should be an object (or array for queue).
    const objectBlocks = [GROUPS_KEY, WATCHED_KEY, DECK_KEY, COMMUNITY_KEY, ALERTS_KEY];
    for (const key of objectBlocks) {
      if (data[key] !== undefined && (typeof data[key] !== 'object' || Array.isArray(data[key]) || data[key] === null)) {
        errors.push('Block ' + key + ' must be an object');
      }
    }
    if (data[QUEUE_KEY] !== undefined && !Array.isArray(data[QUEUE_KEY])) {
      errors.push('Block ' + QUEUE_KEY + ' must be an array');
    }
    // Credential check: no exported API keys/secrets/tokens.
    const flat = JSON.stringify(data);
    if (CREDENTIAL_PATTERN.test(flat)) {
      errors.push('Backup contains credential-like keys (apiKey/secret/token) — refusing');
    }
    return { ok: errors.length === 0, errors };
  }

  // ---- Schema migration: bring older backup versions up to current ----
  function migrateBackup(backup) {
    if (!backup || typeof backup !== 'object') return backup;
    const version = Number(backup.version || 1);
    const migrated = JSON.parse(JSON.stringify(backup));
    if (version < 2) {
      // v1 had no version field / different shape; ensure all blocks exist.
      if (!migrated.data) migrated.data = {};
      const ensure = (key, def) => {
        if (migrated.data[key] === undefined) migrated.data[key] = def;
      };
      ensure(GROUPS_KEY, emptyGroupsBlock());
      ensure(WATCHED_KEY, emptyWatchedBlock());
      ensure(DECK_KEY, emptyDeckBlock());
      ensure(QUEUE_KEY, emptyQueueBlock());
      ensure(COMMUNITY_KEY, emptyCommunityBlock());
      ensure(ALERTS_KEY, emptyAlertsBlock());
      // Strip credentials on migrated v1 data.
      if (migrated.data[GROUPS_KEY] && migrated.data[GROUPS_KEY].settings) {
        migrated.data[GROUPS_KEY].settings = stripCredentials(migrated.data[GROUPS_KEY].settings);
      }
      migrated.version = BACKUP_VERSION;
      migrated.createdAt = migrated.createdAt || Date.now();
    }
    return migrated;
  }

  // ---- Normalize data blocks for import ----
  function normalizeGroupsBlock(block) {
    if (!block || typeof block !== 'object') return emptyGroupsBlock();
    const b = Object.assign({}, block);
    b.groups = b.groups && typeof b.groups === 'object' ? b.groups : {};
    b.channels = b.channels && typeof b.channels === 'object' ? b.channels : {};
    b.tags = b.tags && typeof b.tags === 'object' ? b.tags : {};
    b.playlists = b.playlists && typeof b.playlists === 'object' ? b.playlists : {};
    b.settings = b.settings && typeof b.settings === 'object' ? b.settings : {};
    b.settings = stripCredentials(b.settings);
    return b;
  }

  // ---- Export: produce JSON string from raw per-key storage data ----
  function exportJson(raw) {
    const backup = assembleBackup(raw);
    const validated = validateBackup(backup);
    if (!validated.ok) {
      throw new Error('Backup validation failed: ' + validated.errors.join('; '));
    }
    return JSON.stringify(backup, null, 2);
  }

  // ---- Import: parse, validate, migrate, and return normalized per-key data ----
  // mode: 'replace' | 'merge'
  // currentRaw: existing raw per-key storage data (for merge mode)
  function importJson(jsonString, mode = 'merge', currentRaw) {
    let parsed;
    try { parsed = JSON.parse(jsonString); } catch (e) { throw new Error('Invalid JSON backup'); }
    const migrated = migrateBackup(parsed);
    const validated = validateBackup(migrated);
    if (!validated.ok) {
      throw new Error('Invalid backup format: ' + validated.errors.join('; '));
    }

    const data = migrated.data || {};
    const groupsBlock = normalizeGroupsBlock(data[GROUPS_KEY]);
    const watchedBlock = data[WATCHED_KEY] !== undefined ? stripCredentials(data[WATCHED_KEY]) : emptyWatchedBlock();
    const deckBlock = data[DECK_KEY] !== undefined ? Object.assign({}, emptyDeckBlock(), data[DECK_KEY]) : emptyDeckBlock();
    const queueBlock = data[QUEUE_KEY] !== undefined ? (Array.isArray(data[QUEUE_KEY]) ? [...data[QUEUE_KEY]] : []) : emptyQueueBlock();
    const communityBlock = data[COMMUNITY_KEY] !== undefined ? stripCredentials(data[COMMUNITY_KEY]) : emptyCommunityBlock();
    const alertsBlock = data[ALERTS_KEY] !== undefined ? Object.assign({}, emptyAlertsBlock(), data[ALERTS_KEY]) : emptyAlertsBlock();

    if (mode === 'replace') {
      return {
        [GROUPS_KEY]: groupsBlock,
        [WATCHED_KEY]: watchedBlock,
        [DECK_KEY]: deckBlock,
        [QUEUE_KEY]: queueBlock,
        [COMMUNITY_KEY]: communityBlock,
        [ALERTS_KEY]: alertsBlock,
      };
    }

    // Merge mode: combine with current data.
    const cur = currentRaw || {};
    const curGroups = cur[GROUPS_KEY] || emptyGroupsBlock();
    const curWatched = cur[WATCHED_KEY] || emptyWatchedBlock();
    const curDeck = cur[DECK_KEY] || emptyDeckBlock();
    const curQueue = cur[QUEUE_KEY] || emptyQueueBlock();
    const curCommunity = cur[COMMUNITY_KEY] || emptyCommunityBlock();
    const curAlerts = cur[ALERTS_KEY] || emptyAlertsBlock();

    // Deep-merge groups block (groups/channels/tags/playlists/settings).
    const mergedGroups = Object.assign({}, normalizeGroupsBlock(curGroups), groupsBlock);
    mergedGroups.groups = Object.assign({}, curGroups.groups, groupsBlock.groups);
    mergedGroups.channels = Object.assign({}, curGroups.channels, groupsBlock.channels);
    mergedGroups.tags = Object.assign({}, curGroups.tags, groupsBlock.tags);
    mergedGroups.playlists = Object.assign({}, curGroups.playlists, groupsBlock.playlists);
    mergedGroups.settings = Object.assign({}, curGroups.settings, groupsBlock.settings);
    // Preserve local API key on merge if incoming didn't supply one.
    if (curGroups.settings && curGroups.settings.ai && curGroups.settings.ai.apiKey &&
        (!groupsBlock.settings || !groupsBlock.settings.ai || !groupsBlock.settings.ai.apiKey)) {
      mergedGroups.settings.ai = Object.assign({}, mergedGroups.settings.ai || {}, { apiKey: curGroups.settings.ai.apiKey });
    }

    // Merge watched: incoming adds to existing.
    const mergedWatched = Object.assign({}, curWatched, watchedBlock);
    // Merge deck: replace deck block wholesale (layout config).
    const mergedDeck = deckBlock;
    // Merge queue: append unique entries.
    const mergedQueue = [...curQueue];
    for (const e of queueBlock) {
      if (e && e.videoId && !mergedQueue.some((q) => q.videoId === e.videoId)) mergedQueue.push(e);
    }
    // Merge community read state.
    const mergedCommunity = Object.assign({}, curCommunity, communityBlock);
    // Merge alerts: per-group config + append history.
    const mergedAlerts = Object.assign({}, curAlerts, alertsBlock);
    mergedAlerts.groups = Object.assign({}, curAlerts.groups, alertsBlock.groups);
    const curHist = Array.isArray(curAlerts.history) ? curAlerts.history : [];
    const newHist = Array.isArray(alertsBlock.history) ? alertsBlock.history : [];
    const seenHist = new Set();
    const mergedHistory = [];
    for (const h of [...curHist, ...newHist]) {
      const key = h && typeof h === 'object' ? (h.groupId + ':' + h.videoId + ':' + (h.timestamp || 0)) : String(h);
      if (!seenHist.has(key)) { seenHist.add(key); mergedHistory.push(h); }
    }
    mergedAlerts.history = mergedHistory.slice(-200);

    return {
      [GROUPS_KEY]: mergedGroups,
      [WATCHED_KEY]: mergedWatched,
      [DECK_KEY]: mergedDeck,
      [QUEUE_KEY]: mergedQueue,
      [COMMUNITY_KEY]: mergedCommunity,
      [ALERTS_KEY]: mergedAlerts,
    };
  }

  // ---- Preview: summarize a backup file without applying it ----
  function importPreview(jsonString) {
    let parsed;
    try { parsed = JSON.parse(jsonString); } catch (e) { throw new Error('Invalid JSON file'); }
    const migrated = migrateBackup(parsed);
    const validated = validateBackup(migrated);
    if (!validated.ok) {
      throw new Error('Invalid backup: ' + validated.errors.join('; '));
    }
    const data = migrated.data || {};
    const g = data[GROUPS_KEY] || {};
    const w = data[WATCHED_KEY] || {};
    const d = data[DECK_KEY] || {};
    const c = data[COMMUNITY_KEY] || {};
    const a = data[ALERTS_KEY] || {};
    const q = data[QUEUE_KEY] || [];
    return {
      ok: true,
      version: migrated.version,
      createdAt: migrated.createdAt,
      counts: {
        groups: Object.keys(g.groups || {}).length,
        channels: Object.keys(g.channels || {}).length,
        tags: Object.keys(g.tags || {}).length,
        playlists: Object.keys(g.playlists || {}).length,
        watched: Object.keys(w).length,
        deckColumns: Array.isArray(d.columns) ? d.columns.length : 0,
        deckLayouts: Array.isArray(d.layouts) ? d.layouts.length : 0,
        queue: Array.isArray(q) ? q.length : 0,
        community: Object.keys(c).length,
        alerts: Array.isArray(a.history) ? a.history.length : 0,
      },
      data,
    };
  }

  return {
    GROUPS_KEY, WATCHED_KEY, DECK_KEY, QUEUE_KEY, COMMUNITY_KEY, ALERTS_KEY, ALL_STORAGE_KEYS,
    BACKUP_VERSION,
    assembleBackup, validateBackup, migrateBackup, stripCredentials,
    exportJson, importJson, importPreview,
    emptyGroupsBlock, emptyWatchedBlock, emptyDeckBlock, emptyQueueBlock, emptyCommunityBlock, emptyAlertsBlock,
    normalizeGroupsBlock,
  };
});
