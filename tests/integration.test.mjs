// tests/integration.test.mjs - End-to-end synchronization flow tests.
// Covers: discovery -> extraction -> dedup -> storage -> dashboard sync UI.
// Mocks chrome.storage.local so the flow runs in Node without a browser.

import test from 'node:test';
import assert from 'node:assert';
import { syncChannels, discoverAndSync } from '../build/sync.js';
import { initStorage, upsertChannel, addChannelToGroup, createGroup, loadData, getSettings } from '../build/storage.js';
import discoveryModule from '../build/discovery.js';
const { extractChannelIdFromUrl, discoverSubscriptions } = discoveryModule;

// ---- Minimal chrome.storage.local mock ----
const store = {};
globalThis.chrome = {
  runtime: { lastError: null },
  storage: {
    local: {
      get(key, cb) {
        const out = {};
        if (typeof key === 'string') out[key] = store[key];
        else if (Array.isArray(key)) key.forEach((k) => { out[k] = store[k]; });
        const p = Promise.resolve(out);
        if (cb) { p.then(cb); return; }
        return p;
      },
      set(obj, cb) {
        Object.assign(store, JSON.parse(JSON.stringify(obj)));
        const p = Promise.resolve();
        if (cb) { p.then(cb); return; }
        return p;
      }
    }
  }
};

async function resetStorage() {
  Object.keys(store).forEach((k) => delete store[k]);
  await initStorage();
}

test('discovery: extractChannelIdFromUrl handles channel/@/c/user forms', () => {
  assert.strictEqual(extractChannelIdFromUrl('https://www.youtube.com/channel/UC123'), 'UC123');
  assert.strictEqual(extractChannelIdFromUrl('https://www.youtube.com/@handle'), '@handle');
  assert.strictEqual(extractChannelIdFromUrl('https://www.youtube.com/c/channel'), 'channel');
  assert.strictEqual(extractChannelIdFromUrl('https://www.youtube.com/user/legacy'), 'legacy');
  assert.strictEqual(extractChannelIdFromUrl('https://example.com'), null);
});

test('discovery: discoverSubscriptions dedupes by channel id', () => {
  const doc = {
    querySelectorAll() {
      return [
        { querySelector: () => ({ getAttribute: () => '/channel/UC1' }), closest: () => ({ getAttribute: () => '/channel/UC1' }), querySelectorAll: () => [] },
        { querySelector: () => ({ getAttribute: () => '/channel/UC1' }), closest: () => ({ getAttribute: () => '/channel/UC1' }), querySelectorAll: () => [] },
        { querySelector: () => ({ getAttribute: () => '/channel/UC2' }), closest: () => ({ getAttribute: () => '/channel/UC2' }), querySelectorAll: () => [] },
      ];
    }
  };
  const result = discoverSubscriptions(doc);
  assert.strictEqual(result.length, 2);
  assert.strictEqual(result[0].id, 'UC1');
  assert.strictEqual(result[1].id, 'UC2');
});

test('integration: complete sync flow (discover + dedupe + upsert + preserve groups/tags)', async () => {
  await resetStorage();

  // 1. Create an existing group and tag (user-organized data to preserve).
  const groupId = await createGroup('Technology');
  await upsertChannel({ id: 'UC_EXISTING', title: 'Existing Channel', url: 'https://www.youtube.com/channel/UC_EXISTING', groups: [] });
  await addChannelToGroup('UC_EXISTING', groupId);

  // 2. Simulate discovery results (as if scraped from YouTube subscriptions page).
  const discovered = [
    { id: 'UC_EXISTING', title: 'Existing Channel Updated', url: 'https://www.youtube.com/channel/UC_EXISTING', icon: '', handle: '' },
    { id: 'UC_NEW', title: 'New Channel', url: 'https://www.youtube.com/@newchan', icon: 'https://icon.png', handle: '@newchan' },
    { id: 'UC_EXISTING', title: 'Existing Channel Dup', url: 'https://www.youtube.com/channel/UC_EXISTING', icon: '', handle: '' } // dup
  ];

  // 3. Run discoverAndSync (dedupe + upsert).
  const summary = await discoverAndSync(() => Promise.resolve(discovered), { recordTime: true });

  // 4. Assertions: dedupe applied, upsert count correct.
  assert.strictEqual(summary.discovered, 2, 'dedupe collapsed 3 entries to 2 unique');
  assert.strictEqual(summary.upserted, 1, 'one new channel upserted');
  assert.strictEqual(summary.updated, 1, 'existing channel metadata updated');
  assert.ok(summary.lastSynced);

  // 5. Assertions: storage preserves existing groups/tags/assignments.
  const data = await loadData();
  assert.ok(data.groups[groupId], 'existing group preserved');
  assert.strictEqual(data.channels.UC_EXISTING.title, 'Existing Channel Updated', 'metadata updated');
  assert.ok(data.channels.UC_EXISTING.groups.includes(groupId), 'channel-group assignment preserved');
  assert.ok(data.channels.UC_NEW, 'new channel present');
  assert.strictEqual(data.channels.UC_NEW.icon, 'https://icon.png', 'new channel icon stored');
});

test('integration: sync preserves settings and never silently deletes', async () => {
  await resetStorage();

  const groupA = await createGroup('Group A');
  const groupB = await createGroup('Group B');
  await upsertChannel({ id: 'UC_KEEP', title: 'Keep Me', url: 'https://www.youtube.com/channel/UC_KEEP' });

  // Sync with an empty discovery (should record timestamp, delete nothing).
  const summary = await discoverAndSync(() => Promise.resolve([]), { recordTime: true });
  assert.strictEqual(summary.discovered, 0);
  assert.strictEqual(summary.upserted, 0);
  assert.ok(summary.lastSynced);

  const data = await loadData();
  assert.ok(data.groups[groupA], 'group A preserved');
  assert.ok(data.groups[groupB], 'group B preserved');
  assert.ok(data.channels.UC_KEEP, 'channel preserved');
  assert.ok(data.settings.lastSynced, 'settings updated with lastSynced');
});
