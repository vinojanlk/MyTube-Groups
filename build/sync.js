// build/sync.js - Subscription synchronization engine for MyTube Groups
// Merges discovered YouTube subscriptions into local storage without
// deleting or overwriting user-organized groups, tags, or settings.
//
// Imported as an ES module from content.js / background.js / dashboard.js.

import { mutate, getSettings, updateSettings } from './storage.js';

const LAST_SYNC_KEY = 'lastSynced';

// Tuned for speed: larger batches and shorter delays mean fewer storage
// round-trips and a much faster sync for large subscription collections.
const DEFAULT_BATCH = 50;
const DEFAULT_DELAY_MS = 100; // throttle between batches to avoid rapid writes

// Cache of channel IDs that were synced in the current process.
// Used by Quick Sync to skip re-checking channels that haven't changed.
const syncedCache = new Set();

// Throttled sequential save: batch upserts so concurrent-write errors are
// minimised and storage writes are paced.
// onProgress: (processed, total) => void, called after each batch.
async function saveInBatches(channels, batchSize = DEFAULT_BATCH, delayMs = DEFAULT_DELAY_MS, onProgress, signal) {
  let upserted = 0;
  let updated = 0;
  let skipped = 0;

  for (let i = 0; i < channels.length; i += batchSize) {
    // Honor cancellation.
    if (signal && signal.aborted) break;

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

    // Report progress after each batch.
    if (onProgress) {
      const processed = Math.min(i + batch.length, channels.length);
      onProgress(processed, channels.length);
    }

    // Delay between batches (except after the last).
    if (i + batchSize < channels.length && delayMs > 0) {
      if (signal && signal.aborted) break;
      await new Promise((resolve, reject) => {
        const t = setTimeout(resolve, delayMs);
        if (signal) signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
      });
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
// options: { batchSize, delayMs, recordTime, onProgress, signal, cacheOnly }
//   cacheOnly: when true, only add channels not already in syncedCache (Quick Sync).
async function syncChannels(channels, options = {}) {
  if (!channels || !channels.length) {
    await recordSyncTime();
    return {
      upserted: 0,
      updated: 0,
      skipped: 0,
      total: 0,
      lastSynced: Date.now(),
      cached: 0
    };
  }

  const batchSize = options.batchSize || DEFAULT_BATCH;
  const delayMs = options.delayMs !== undefined ? options.delayMs : DEFAULT_DELAY_MS;
  const onProgress = options.onProgress;
  const signal = options.signal || null;
  const cacheOnly = options.cacheOnly === true;

  // Quick Sync: filter out channels already seen in this session.
  let toSync = channels;
  let cached = 0;
  if (cacheOnly) {
    toSync = [];
    for (const ch of channels) {
      if (ch && ch.id) {
        if (syncedCache.has(ch.id)) {
          cached++;
        } else {
          toSync.push(ch);
          syncedCache.add(ch.id);
        }
      }
    }
  } else {
    // Full Sync: mark everything as seen for future Quick Sync calls.
    for (const ch of channels) {
      if (ch && ch.id) syncedCache.add(ch.id);
    }
  }

  if (!toSync.length) {
    await recordSyncTime();
    return {
      upserted: 0,
      updated: 0,
      skipped: 0,
      total: channels.length,
      lastSynced: Date.now(),
      cached
    };
  }

  const summary = await saveInBatches(toSync, batchSize, delayMs, onProgress, signal);

  // Record the sync timestamp so the dashboard can show "last synced".
  if (options.recordTime !== false) {
    await recordSyncTime();
  }

  return Object.assign({}, summary, {
    lastSynced: Date.now(),
    cached
  });
}

// Discover + sync in one operation, using the provided discovery function.
// discoverFn: () => Promise<Array<channelInfo>> (e.g. page-scraped results).
// options: { mode ('quick'|'full'), batchSize, delayMs, recordTime,
//           onProgress, signal, alreadySeen }
async function discoverAndSync(discoverFn, options = {}) {
  const mode = options.mode || 'full';
  const cacheOnly = mode === 'quick';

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

  const summary = await syncChannels(deduped, {
    batchSize: options.batchSize,
    delayMs: options.delayMs,
    recordTime: options.recordTime,
    onProgress: options.onProgress,
    signal: options.signal,
    cacheOnly
  });

  return Object.assign({}, summary, { discovered: deduped.length, mode });
}

// Clear the per-session sync cache (call when user data changes externally).
function clearSyncCache() {
  syncedCache.clear();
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
  clearSyncCache,
  LAST_SYNC_KEY,
  DEFAULT_BATCH,
  DEFAULT_DELAY_MS
};