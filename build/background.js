// background.js - Service worker / event page for TubeNexus AI
// Uses the shared storage.js architecture (chrome/browser fallback). No undefined refs.

import { initStorage, loadData, saveData, getAllChannels, getSettings } from './storage.js';

const RSS_BASE = 'https://www.youtube.com/feeds/videos.xml?channel_id=';
const DEFAULT_FETCH_INTERVAL = 30; // minutes

function ext() {
  return globalThis.browser || globalThis.chrome;
}
function extFetch(url, opts) {
  // Both Chrome MV3 and Firefox expose global fetch in the worker/event page.
  return fetch(url, opts);
}
function manifestVersion() {
  try { return ext().runtime.getManifest().version; } catch (e) { return '0.0.0'; }
}

async function setupAlarms() {
  const a = ext();
  if (!a || !a.alarms) return;
  const settings = await getSettings().catch(() => ({ autoFetchInterval: DEFAULT_FETCH_INTERVAL }));
  const minutes = Math.max(5, Number(settings.autoFetchInterval) || DEFAULT_FETCH_INTERVAL);
  await a.alarms.clearAll();
  a.alarms.create('fetchFeeds', { periodInMinutes: minutes });
  a.alarms.create('healthCheck', { periodInMinutes: 5 });
}

// Parse RSS XML. In a service worker there is no DOM, so use a regex-based extractor.
function parseRSSFeed(xmlText) {
  const items = [];
  const itemRe = /<entry\b[\s\S]*?<\/entry>|<item\b[\s\S]*?<\/item>/g;
  const blocks = xmlText.match(itemRe) || [];
  for (const block of blocks) {
    const pick = (tag) => {
      const m = block.match(new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)<\\/' + tag + '>'));
      return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim() : '';
    };
    const link = (block.match(/<link[^>]*href="([^"]+)"/) || block.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '';
    const title = pick('title');
    const published = pick('published') || pick('pubDate');
    const videoIdMatch = link.match(/[?&]v=([\w-]+)/) || block.match(/<yt:videoId>([\w-]+)<\/yt:videoId>/);
    items.push({
      id: videoIdMatch ? videoIdMatch[1] : link,
      title: title || 'Unknown',
      link,
      pubDate: published,
      thumbnail: (block.match(/<media:thumbnail[^>]*url="([^"]+)"/) || [])[1] || ''
    });
  }
  return items;
}

async function fetchChannelFeed(channelId) {
  try {
    const res = await extFetch(RSS_BASE + channelId, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const text = await res.text();
    const videos = parseRSSFeed(text);
    const data = await loadData();
    if (data.channels[channelId]) {
      data.channels[channelId].lastFetched = Date.now();
    }
    await saveData(data);
    return videos.length;
  } catch (e) {
    console.error('Feed fetch failed for', channelId, e && e.message);
    return 0;
  }
}

async function fetchAllFeeds() {
  const channels = await getAllChannels();
  const ids = Object.keys(channels);
  for (let i = 0; i < ids.length; i += 5) {
    await Promise.all(ids.slice(i, i + 5).map((id) => fetchChannelFeed(id)));
    await new Promise((r) => setTimeout(r, 1000));
  }
}

async function performHealthCheck() {
  const channels = await getAllChannels().catch(() => ({}));
  console.log('TubeNexus AI health:', {
    timestamp: Date.now(),
    channelCount: Object.keys(channels).length,
    version: manifestVersion()
  });
}

// Auto-discovery: open a temp tab on YouTube subscriptions page, discover channels,
// close the tab, and return results. Runs in background where chrome.tabs API is valid.
// Timeout helper for background cross-tab messaging.
function withTimeoutBg(promise, ms, what) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(what + ' timed out after ' + ms + 'ms')), ms);
  });
  return Promise.race([promise, timeout]).then((v) => { clearTimeout(timer); return v; });
}

// Track the active temp-tab discovery so it can be aborted from cancelSyncFlow.
let activeAutoDiscoverTabId = null;

async function handleAutoDiscover() {
  const e = ext();
  if (!e || !e.tabs) {
    return { error: 'Browser tabs API unavailable in background.' };
  }

  const subUrl = 'https://www.youtube.com/feed/channels';
  let tab;
  try {
    tab = await e.tabs.create({ url: subUrl, active: false });
    activeAutoDiscoverTabId = tab.id;
    console.log('[TubeNexus][diag] handleAutoDiscover: created temp tab id=' + tab.id);
  } catch (err) {
    console.error('[TubeNexus][diag] handleAutoDiscover: tab creation failed', err && err.message);
    return { error: 'Could not open subscriptions tab: ' + (err && err.message ? err.message : String(err)) };
  }

  let channels = [];
  let lastError = null;
  const maxPolls = 60; // ~15 seconds at 250ms
  try {
    for (let p = 0; p < maxPolls; p++) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      let updated;
      try {
        updated = await e.tabs.get(tab.id);
      } catch (err) {
        console.log('[TubeNexus][diag] handleAutoDiscover: tab gone', tab.id);
        break; // tab closed or gone
      }
      if (!updated || updated.status !== 'complete') continue;

      // Ask the content script in the temp tab to discover subscriptions.
      try {
        const result = await withTimeoutBg(e.tabs.sendMessage(tab.id, { type: 'mytube-discover-subscriptions' }), 5000, 'temp-tab discovery');
        if (result && !result.error && result.channels) {
          channels = result.channels;
          console.log('[TubeNexus][diag] handleAutoDiscover: discovered ' + channels.length + ' channels from tab ' + tab.id);
          break;
        }
        lastError = result && result.error ? result.error : 'no channels returned';
        console.log('[TubeNexus][diag] handleAutoDiscover: poll ' + p + ' result=', result);
      } catch (err) {
        lastError = err && err.message ? err.message : String(err);
        console.log('[TubeNexus][diag] handleAutoDiscover: poll ' + p + ' sendMessage failed:', lastError);
        // Tab may not be ready yet; keep polling.
      }
    }
  } finally {
    // Always close only the tab we created.
    try {
      await e.tabs.remove(tab.id);
      console.log('[TubeNexus][diag] handleAutoDiscover: closed temp tab id=' + tab.id);
      if (activeAutoDiscoverTabId === tab.id) activeAutoDiscoverTabId = null;
    } catch (err) {
      console.error('[TubeNexus][diag] handleAutoDiscover: tab close failed', tab.id, err && err.message);
    }
  }

  if (channels.length) {
    return { channels };
  }
  return { error: lastError || 'No subscriptions discovered from temp tab' };
}

// Shared sync controller: finds an existing YouTube subscriptions tab or
// creates a temporary one, runs discovery, and returns channels.
// Used by dashboard, native workspace, and popup alike.
async function handleSyncSubscriptions(msg) {
  const e = ext();
  if (!e || !e.tabs) {
    return { error: 'Browser tabs API unavailable in background.' };
  }

  const mode = (msg && msg.mode) || 'full';

  // 1. Try an existing YouTube subscriptions tab first (no new tab needed).
  let existingTabs = [];
  try {
    existingTabs = await e.tabs.query({ url: 'https://www.youtube.com/feed/channels' });
  } catch (err) {
    existingTabs = [];
  }

  for (const tab of existingTabs || []) {
    if (tab && tab.id) {
      try {
        const result = await withTimeoutBg(
          e.tabs.sendMessage(tab.id, { type: 'mytube-discover-subscriptions' }),
          10000,
          'existing-subscriptions-tab discovery'
        );
        if (result && !result.error && result.channels) {
          console.log('[TubeNexus][diag] handleSyncSubscriptions: discovered ' +
            result.channels.length + ' channels from existing tab ' + tab.id);
          return { channels: result.channels, mode };
        }
      } catch (err) {
        console.log('[TubeNexus][diag] handleSyncSubscriptions: existing tab ' +
          tab.id + ' failed:', err && err.message);
      }
    }
  }

  // 2. No usable existing tab — create a temporary subscriptions tab.
  const subUrl = 'https://www.youtube.com/feed/channels';
  let tab;
  try {
    tab = await e.tabs.create({ url: subUrl, active: false });
    activeAutoDiscoverTabId = tab.id;
    console.log('[TubeNexus][diag] handleSyncSubscriptions: created temp tab id=' + tab.id);
  } catch (err) {
    console.error('[TubeNexus][diag] handleSyncSubscriptions: tab creation failed', err && err.message);
    return { error: 'Could not open subscriptions tab: ' + (err && err.message ? err.message : String(err)) };
  }

  let channels = [];
  let lastError = null;
  const maxPolls = 60; // ~15 seconds at 250ms
  try {
    for (let p = 0; p < maxPolls; p++) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      let updated;
      try {
        updated = await e.tabs.get(tab.id);
      } catch (err) {
        break; // tab gone
      }
      if (!updated || updated.status !== 'complete') continue;

      try {
        const result = await withTimeoutBg(
          e.tabs.sendMessage(tab.id, { type: 'mytube-discover-subscriptions' }),
          5000,
          'temp-tab discovery'
        );
        if (result && !result.error && result.channels) {
          channels = result.channels;
          console.log('[TubeNexus][diag] handleSyncSubscriptions: discovered ' +
            channels.length + ' channels from temp tab ' + tab.id);
          break;
        }
        lastError = result && result.error ? result.error : 'no channels returned';
      } catch (err) {
        lastError = err && err.message ? err.message : String(err);
      }
    }
  } finally {
    try {
      await e.tabs.remove(tab.id);
      console.log('[TubeNexus][diag] handleSyncSubscriptions: closed temp tab id=' + tab.id);
      if (activeAutoDiscoverTabId === tab.id) activeAutoDiscoverTabId = null;
    } catch (err) {
      console.error('[TubeNexus][diag] handleSyncSubscriptions: tab close failed', tab.id, err && err.message);
    }
  }

  if (channels.length) {
    return { channels, mode };
  }
  return { error: lastError || 'No subscriptions discovered from temp tab' };
}

const e = ext();
if (e && e.runtime && e.runtime.onInstalled) {
  e.runtime.onInstalled.addListener(async () => {
    try { await initStorage(); } catch (err) { console.error(err); }
    await setupAlarms();
  });
}
if (e && e.runtime && e.runtime.onMessage) {
  e.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === 'mytube-open-manager') {
      try {
        const url = e.runtime.getURL('dashboard.html' + (msg.groupId ? ('#group=' + encodeURIComponent(msg.groupId)) : ''));
        if (e.tabs && e.tabs.create) e.tabs.create({ url });
        else if (typeof window !== 'undefined' && window.open) window.open(url, '_blank');
      } catch (err) { console.error('open-manager', err); }
    }
    if (msg && msg.type === 'mytube-auto-discover') {
      handleAutoDiscover().then((result) => {
        try { sendResponse(result); } catch (err) { console.error('auto-discover response', err); }
      });
      return true; // async response via sendResponse
    }
    if (msg && msg.type === 'mytube-abort-discovery') {
      // Cancel in-flight temp-tab discovery by closing the tab we created.
      if (activeAutoDiscoverTabId) {
        try {
          e.tabs.remove(activeAutoDiscoverTabId).catch(() => {});
          console.log('[TubeNexus][diag] background: aborted temp-tab discovery id=' + activeAutoDiscoverTabId);
        } catch (err) {}
        activeAutoDiscoverTabId = null;
      }
      sendResponse({ ok: true });
      return true;
    }
    if (msg && msg.type === 'mytube-sync-subscriptions') {
      handleSyncSubscriptions(msg).then((result) => {
        try { sendResponse(result); } catch (err) { console.error('sync-subscriptions response', err); }
      });
      return true;
    }
    return false;
  });
}
if (e && e.alarms && e.alarms.onAlarm) {
  e.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name === 'fetchFeeds') await fetchAllFeeds();
    else if (alarm.name === 'healthCheck') await performHealthCheck();
  });
}

export { fetchAllFeeds, fetchChannelFeed, parseRSSFeed, performHealthCheck, setupAlarms };
