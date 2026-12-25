// tests/sync.test.js - Unit tests for build/backup.js (pure logic, CommonJS)
const test = require('node:test');
const assert = require('node:assert');

const Backup = require('../build/backup.js');

function freshRaw() {
  return {
    [Backup.GROUPS_KEY]: { groups: {}, channels: {}, tags: {}, playlists: {}, settings: {} },
    [Backup.WATCHED_KEY]: {},
    [Backup.DECK_KEY]: { columns: [], columnOrder: [], layouts: [], activeLayoutId: null, queue: [] },
    [Backup.QUEUE_KEY]: [],
    [Backup.COMMUNITY_KEY]: {},
    [Backup.ALERTS_KEY]: { groups: {}, history: [] },
  };
}

test('assembleBackup produces a valid payload with all keys', () => {
  const raw = freshRaw();
  raw[Backup.GROUPS_KEY].settings = { apiKey: 'secret123', theme: 'dark' };
  raw[Backup.WATCHED_KEY] = { vid1: { watchedAt: 1 } };
  const backup = Backup.assembleBackup(raw);
  assert.strictEqual(backup.version, Backup.BACKUP_VERSION);
  assert.strictEqual(backup.source, 'tubenexus-ai');
  assert.ok(backup.createdAt);
  assert.ok(backup.data[Backup.GROUPS_KEY]);
  assert.ok(backup.data[Backup.WATCHED_KEY]);
  assert.ok(backup.data[Backup.DECK_KEY]);
  assert.ok(backup.data[Backup.QUEUE_KEY]);
  assert.ok(backup.data[Backup.COMMUNITY_KEY]);
  assert.ok(backup.data[Backup.ALERTS_KEY]);
});

test('stripCredentials removes api keys from export', () => {
  const raw = freshRaw();
  raw[Backup.GROUPS_KEY].settings = { theme: 'dark', apiKey: 'sk-123', clientSecret: 'abc' };
  const out = Backup.stripCredentials(raw[Backup.GROUPS_KEY]);
  assert.strictEqual(out.settings.theme, 'dark');
  assert.strictEqual(out.settings.apiKey, undefined);
  assert.strictEqual(out.settings.clientSecret, undefined);
});

test('exportJson produces JSON and strips credentials', () => {
  const raw = freshRaw();
  raw[Backup.GROUPS_KEY].settings = { apiKey: 'must-not-export' };
  const json = Backup.exportJson(raw);
  const parsed = JSON.parse(json);
  assert.ok(parsed.version);
  assert.ok(parsed.data[Backup.GROUPS_KEY]);
  assert.strictEqual(parsed.data[Backup.GROUPS_KEY].settings.apiKey, undefined);
});

test('validateBackup rejects missing data block', () => {
  const res = Backup.validateBackup({ version: 2 });
  assert.strictEqual(res.ok, false);
  assert.ok(res.errors.length > 0);
});

test('validateBackup rejects credential-like keys', () => {
  const bad = {
    version: Backup.BACKUP_VERSION,
    createdAt: Date.now(),
    data: {
      [Backup.GROUPS_KEY]: { groups: {}, channels: {}, tags: {}, playlists: {}, settings: { apiKey: 'x' } },
    },
  };
  const res = Backup.validateBackup(bad);
  assert.strictEqual(res.ok, false);
  assert.ok(res.errors.some((e) => /credential/.test(e)));
});

test('migrateBackup upgrades v1-style backup to v2', () => {
  const v1 = {
    data: {
      [Backup.GROUPS_KEY]: { groups: { g1: { id: 'g1', name: 'G' } }, channels: {}, tags: {}, playlists: {}, settings: { apiKey: 'k' } },
      [Backup.WATCHED_KEY]: {},
      [Backup.DECK_KEY]: { columns: [], layouts: [], queue: [] },
      [Backup.QUEUE_KEY]: [],
      [Backup.COMMUNITY_KEY]: {},
      [Backup.ALERTS_KEY]: { groups: {}, history: [] },
    },
  };
  const migrated = Backup.migrateBackup(v1);
  assert.strictEqual(migrated.version, Backup.BACKUP_VERSION);
  assert.strictEqual(migrated.data[Backup.GROUPS_KEY].settings.apiKey, undefined);
  assert.ok(migrated.data[Backup.ALERTS_KEY]);
});

test('importJson round-trip: replace mode', () => {
  const raw = freshRaw();
  raw[Backup.GROUPS_KEY].groups = { g1: { id: 'g1', name: 'Group 1' } };
  raw[Backup.GROUPS_KEY].channels = { c1: { id: 'c1', title: 'Chan 1', groups: ['g1'] } };
  raw[Backup.WATCHED_KEY] = { vid1: { watchedAt: Date.now() } };
  const json = Backup.exportJson(raw);

  const imported = Backup.importJson(json, 'replace');
  assert.ok(imported[Backup.GROUPS_KEY].groups.g1);
  assert.ok(imported[Backup.WATCHED_KEY].vid1);
  assert.strictEqual(imported[Backup.GROUPS_KEY].settings.apiKey, undefined);
});

test('importJson merge mode preserves existing data and adds incoming', () => {
  const raw = freshRaw();
  raw[Backup.GROUPS_KEY].groups = { g1: { id: 'g1', name: 'Existing' } };
  const currentRaw = freshRaw();
  currentRaw[Backup.GROUPS_KEY].groups = { g0: { id: 'g0', name: 'Current' } };
  const json = Backup.exportJson(raw);
  const merged = Backup.importJson(json, 'merge', currentRaw);
  assert.ok(merged[Backup.GROUPS_KEY].groups.g1);
  assert.ok(merged[Backup.GROUPS_KEY].groups.g0);
});

test('importJson merge mode preserves local api key', () => {
  const raw = freshRaw();
  raw[Backup.GROUPS_KEY].settings = { theme: 'dark' };
  const currentRaw = freshRaw();
  currentRaw[Backup.GROUPS_KEY].settings = { apiKey: 'local-key', theme: 'light' };
  const json = Backup.exportJson(raw);
  const merged = Backup.importJson(json, 'merge', currentRaw);
  assert.strictEqual(merged[Backup.GROUPS_KEY].settings.apiKey, 'local-key');
  assert.strictEqual(merged[Backup.GROUPS_KEY].settings.theme, 'dark');
});

test('importJson invalid JSON throws', () => {
  assert.throws(() => Backup.importJson('not json'), /Invalid JSON/);
});

test('importPreview summarizes a backup', () => {
  const raw = freshRaw();
  raw[Backup.GROUPS_KEY].groups = { g1: { id: 'g1', name: 'G' } };
  raw[Backup.GROUPS_KEY].channels = { c1: { id: 'c1', title: 'C' } };
  const json = Backup.exportJson(raw);
  const prev = Backup.importPreview(json);
  assert.strictEqual(prev.ok, true);
  assert.strictEqual(prev.counts.groups, 1);
  assert.strictEqual(prev.counts.channels, 1);
});

test('validateBackup queue must be array', () => {
  const bad = {
    version: Backup.BACKUP_VERSION,
    data: {
      [Backup.GROUPS_KEY]: { groups: {}, channels: {}, tags: {}, playlists: {}, settings: {} },
      [Backup.WATCHED_KEY]: {},
      [Backup.DECK_KEY]: {},
      [Backup.QUEUE_KEY]: 'not-array',
      [Backup.COMMUNITY_KEY]: {},
      [Backup.ALERTS_KEY]: {},
    },
  };
  const res = Backup.validateBackup(bad);
  assert.strictEqual(res.ok, false);
});

test('ALL_STORAGE_KEYS lists all expected keys', () => {
  assert.ok(Backup.ALL_STORAGE_KEYS.includes(Backup.GROUPS_KEY));
  assert.ok(Backup.ALL_STORAGE_KEYS.includes(Backup.WATCHED_KEY));
  assert.ok(Backup.ALL_STORAGE_KEYS.includes(Backup.DECK_KEY));
  assert.ok(Backup.ALL_STORAGE_KEYS.includes(Backup.QUEUE_KEY));
  assert.ok(Backup.ALL_STORAGE_KEYS.includes(Backup.COMMUNITY_KEY));
  assert.ok(Backup.ALL_STORAGE_KEYS.includes(Backup.ALERTS_KEY));
  assert.strictEqual(Backup.ALL_STORAGE_KEYS.length, 6);
});
