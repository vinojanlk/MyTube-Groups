/* build/snapshot.js - Nexus Sync local snapshot manager (UMD).
 *
 * Manages local backup snapshots: create/list/delete, auto-snapshots with
 * configurable frequency and retention, safety snapshots before destructive
 * operations, restore preview, and merge/replace restore. No DOM dependencies.
 *
 * Storage key for snapshot metadata: myTubeSnapshotData
 *   { snapshots: [{ id, name, createdAt, sizeBytes, keyCount, note }], settings: { autoSnapshots, frequencyMinutes, retentionCount } }
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.TubeNexusSnapshot = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SNAPSHOT_KEY = 'myTubeSnapshotData';
  const DEFAULT_AUTO = false;
  const DEFAULT_FREQUENCY_MINUTES = 60;
  const DEFAULT_RETENTION = 10;
  const MAX_SNAPSHOTS = 100;
  const SNAPSHOT_NAME_PREFIX = 'tubenexus-snapshot-';

  function uid(prefix) {
    return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }

  function emptySettings() {
    return {
      autoSnapshots: DEFAULT_AUTO,
      frequencyMinutes: DEFAULT_FREQUENCY_MINUTES,
      retentionCount: DEFAULT_RETENTION,
    };
  }

  function emptyStore() {
    return { snapshots: [], settings: emptySettings() };
  }

  // ---- SnapshotStore: in-memory snapshot metadata + persistence wiring ----
  class SnapshotStore {
    constructor() {
      this.snapshots = []; // array of snapshot metadata objects
      this.settings = emptySettings();
      this._saveFn = null; // set externally: (payload) => Promise<void>
      this._dirty = false;
      this._writeTimer = null;
    }

    setSave(fn) { this._saveFn = fn; }
    async save() {
      if (!this._saveFn) return;
      const payload = { snapshots: [...this.snapshots], settings: Object.assign({}, this.settings) };
      await this._saveFn({ [SNAPSHOT_KEY]: payload });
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
      const data = src[SNAPSHOT_KEY];
      if (!data || typeof data !== 'object') return 0;
      this.snapshots = Array.isArray(data.snapshots) ? [...data.snapshots] : [];
      this.settings = Object.assign({}, emptySettings(), data.settings);
      return this.snapshots.length;
    }

    normalizeSnapshot(snap) {
      return {
        id: snap.id || uid('snap'),
        name: String(snap.name || SNAPSHOT_NAME_PREFIX + Date.now()),
        createdAt: Number.isFinite(snap.createdAt) ? snap.createdAt : Date.now(),
        sizeBytes: Number.isFinite(snap.sizeBytes) ? snap.sizeBytes : 0,
        keyCount: Number.isFinite(snap.keyCount) ? snap.keyCount : 0,
        note: String(snap.note || ''),
        auto: Boolean(snap.auto),
      };
    }

    add(snap) {
      const entry = this.normalizeSnapshot(snap);
      this.snapshots.unshift(entry);
      const keep = Math.max(1, Math.min(MAX_SNAPSHOTS, Number(this.settings.retentionCount) || DEFAULT_RETENTION));
      while (this.snapshots.length > keep) this.snapshots.pop();
      this.scheduleSave();
      return entry;
    }

    remove(snapshotId) {
      const idx = this.snapshots.findIndex((s) => s.id === snapshotId);
      if (idx < 0) return false;
      this.snapshots.splice(idx, 1);
      this.scheduleSave();
      return true;
    }

    get(snapshotId) {
      return this.snapshots.find((s) => s.id === snapshotId) || null;
    }

    list() {
      return [...this.snapshots].sort((a, b) => b.createdAt - a.createdAt);
    }

    updateSettings(patch) {
      this.settings = Object.assign({}, this.settings, patch || {});
      if (this.settings.retentionCount) {
        const keep = Math.max(1, Math.min(MAX_SNAPSHOTS, Number(this.settings.retentionCount) || DEFAULT_RETENTION));
        while (this.snapshots.length > keep) this.snapshots.pop();
      }
      this.scheduleSave();
      return Object.assign({}, this.settings);
    }

    applyRetention() {
      const keep = Math.max(1, Math.min(MAX_SNAPSHOTS, Number(this.settings.retentionCount) || DEFAULT_RETENTION));
      while (this.snapshots.length > keep) this.snapshots.pop();
      this.scheduleSave();
    }

    // ---- Auto-snapshot due check ----
    isAutoDue(now) {
      if (!this.settings.autoSnapshots) return false;
      const last = this.settings.lastAutoSnapshotAt || 0;
      const due = now - last >= this.settings.frequencyMinutes * 60 * 1000;
      return due;
    }

    markAutoSnapshot(now) {
      this.settings.lastAutoSnapshotAt = Number.isFinite(now) ? now : Date.now();
      this.scheduleSave();
    }
  }

  // ---- Create a snapshot from raw per-key storage data ----
  // `raw` is the per-key storage object; `tubeNexusBackup` is the TubeNexusBackup module
  // (used to assemble + size the backup payload).
  async function createSnapshot(raw, tubeNexusBackup, opts = {}) {
    const name = opts.name || SNAPSHOT_NAME_PREFIX + new Date().toISOString().slice(0, 16).replace(/:/g, '-');
    const note = opts.note || '';
    const auto = Boolean(opts.auto);

    const backupJson = tubeNexusBackup.exportJson(raw);
    const sizeBytes = new TextEncoder().encode(backupJson).length;

    // Count keys present.
    let keyCount = 0;
    for (const k of tubeNexusBackup.ALL_STORAGE_KEYS) {
      if (raw && raw[k] !== undefined) keyCount++;
    }

    const entry = {
      id: uid('snap'),
      name,
      createdAt: Date.now(),
      sizeBytes,
      keyCount,
      note,
      auto,
      backupJson, // include payload so restore can work offline
    };

    return entry;
  }

  // ---- Restore preview: inspect a snapshot's backup payload without applying ----
  function restorePreview(snapshotEntry) {
    const json = snapshotEntry && snapshotEntry.backupJson;
    if (!json) throw new Error('Snapshot has no backup payload');
    return tubeNexusBackupImportPreview(json);
  }

  function tubeNexusBackupImportPreview(jsonString) {
    // Reuse TubeNexusBackup.importPreview if available on globalThis.
    const TubeNexusBackup = globalThis.TubeNexusBackup;
    if (!TubeNexusBackup || !TubeNexusBackup.importPreview) {
      throw new Error('TubeNexusBackup module not loaded');
    }
    return TubeNexusBackup.importPreview(jsonString);
  }

  // ---- Apply a snapshot restore: returns normalized per-key data ----
  function applySnapshot(snapshotEntry, mode = 'replace', currentRaw, tubeNexusBackup) {
    const json = snapshotEntry && snapshotEntry.backupJson;
    if (!json) throw new Error('Snapshot has no backup payload');
    const TubeNexusBackup = globalThis.TubeNexusBackup;
    if (!TubeNexusBackup || !TubeNexusBackup.importJson) {
      throw new Error('TubeNexusBackup module not loaded');
    }
    return TubeNexusBackup.importJson(json, mode, currentRaw);
  }

  // ---- Default settings validation ----
  function normalizeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
      autoSnapshots: Boolean(src.autoSnapshots),
      frequencyMinutes: Number.isFinite(Number(src.frequencyMinutes)) && Number(src.frequencyMinutes) > 0
        ? Math.max(5, Math.min(10080, Number(src.frequencyMinutes))) : DEFAULT_FREQUENCY_MINUTES,
      retentionCount: Number.isFinite(Number(src.retentionCount)) && Number(src.retentionCount) > 0
        ? Math.max(1, Math.min(MAX_SNAPSHOTS, Number(src.retentionCount))) : DEFAULT_RETENTION,
    };
  }

  return {
    SNAPSHOT_KEY,
    DEFAULT_AUTO, DEFAULT_FREQUENCY_MINUTES, DEFAULT_RETENTION, MAX_SNAPSHOTS,
    emptyStore, emptySettings, normalizeSettings,
    SnapshotStore,
    createSnapshot, restorePreview, applySnapshot,
  };
});
