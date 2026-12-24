// build/sync.js - Subscription synchronization engine for MyTube Groups
// Merges discovered YouTube subscriptions into local storage without
// deleting or overwriting user-organized groups, tags, or settings.
//
// Imported as an ES module from content.js / background.js / dashboard.js.

import { mutate, getSettings, updateSettings } from './storage.js';

const LAST_SYNC_KEY = 'lastSynced';

const DEFAULT_BATCH = 20;
const DEFAULT_DELAY_MS = 600; // throttle between batches to avoid rapid writes

// Throttled sequential save: batch upserts so concurrent-write errors are
// minimised and storage writes are paced.
async function saveInBatches(channels, batchSize = DEFAULT_BATCH, delayMs = DEFAULT_DELAY_MS) {
  let upserted = 0;
  let updated = 0;
  let skipped = 0;

  for (let i = 0; i < channels.length; i += batchSize) {
    const batch = channels.slice(i, i + batchSize);
    const result = await mutate((data) => {
      const Core = globalThis.MyTubeCore;
      const existing = data.channels || {};
      let batchUpserted = 0;
      let batchUpdated = 0;

      for (const ch of batch) {
        const prev = existing[ch.id];
        Core.upsertChannel(data, ch);
        if (!prev) batchUpserted++;
        else {
          const changed =
            prev.title !== ch.title ||
            prev.url !== ch.url ||
            prev.icon !== ch.icon ||
            prev.handle !== ch.handle;
          if (changed) batchUpdated++;
        }
      }
      return { upserted: batchUpserted, updated: batchUpdated };
    });

    upserted += result.upserted;
    updated += result.updated;
    skipped += batch.length - result.upserted - result.updated;

    // Delay between batches (except after the last).
    if (i + batchSize < channels.length && delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  return { upserted, updated, skipped, total: channels.length };
}

// Record / clear the last sync timestamp in settings.
async function recordSyncTime() {
  await updateSettings({ lastSynced: Date.now() });
}

// Merge discovered channels into storage.
// channels: array of { id, title, url, icon, handle } from discovery.
// options: { batchSize, delayMs, recordTime }
async function syncChannels(channels, options = {}) {
  if (!channels || !channels.length) {
    await recordSyncTime();
    return {
      upserted: 0,
      updated: 0,
      skipped: 0,
      total: 0,
      lastSynced: Date.now()
    };
  }

  const batchSize = options.batchSize || DEFAULT_BATCH;
  const delayMs = options.delayMs !== undefined ? options.delayMs : DEFAULT_DELAY_MS;

  const summary = await saveInBatches(channels, batchSize, delayMs);

  // Record the sync timestamp so the dashboard can show "last synced".
  if (options.recordTime !== false) {
    await recordSyncTime();
  }

  return Object.assign({}, summary, { lastSynced: Date.now() });
}

// Discover + sync in one operation, using the provided discovery function.
// discoverFn: () => Promise<Array<channelInfo>> (e.g. page-scraped results).
async function discoverAndSync(discoverFn, options = {}) {
  let discovered = [];
  try {
    discovered = await discoverFn();
  } catch (e) {
    throw new Error('Discovery failed: ' + (e && e.message ? e.message : String(e)));
  }

  const deduped = [];
  const seen = new Set();
  for (const ch of discovered) {
    if (ch && ch.id && !seen.has(ch.id)) {
      seen.add(ch.id);
      deduped.push(ch);
    }
  }

  const summary = await syncChannels(deduped, options);
  return Object.assign({}, summary, { discovered: deduped.length });
}

// Return a summary of the last sync (timestamp + channel count).
async function getLastSyncInfo() {
  const settings = await getSettings();
  const data = await mutate((d) => d);
  return {
    lastSynced: settings.lastSynced || null,
    channelCount: Object.keys(data.channels || {}).length,
    groupCount: Object.keys(data.groups || {}).length
  };
}

export {
  syncChannels,
  discoverAndSync,
  getLastSyncInfo,
  recordSyncTime,
  saveInBatches,
  LAST_SYNC_KEY
};
