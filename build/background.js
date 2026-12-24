// background.js - Background service worker for MyTube Groups
// Fetches YouTube RSS feeds, manages alarms, and handles storage

const RSS_BASE = 'https://www.youtube.com/feeds/videos.xml?channel_id=';
const FETCH_INTERVAL = 30; // minutes - configurable via settings

let fetchTimeout = null;

// Initialize on install
chrome.runtime.onInstalled.addListener(async () => {
  await chrome.storage.local.set({
    myTubeGroupsVersion: '1.0.0'
  });
  setupAlarms();
});

// Setup periodic alarms for feed fetching
function setupAlarms() {
  chrome.alarms.clearAll();

  // Main fetch alarm - every 30 minutes
  chrome.alarms.create('fetchFeeds', { periodInMinutes: FETCH_INTERVAL });

  // Quick health check alarm - every 5 minutes
  chrome.alarms.create('healthCheck', { periodInMinutes: 5 });
}

// Handle alarm events
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'fetchFeeds') {
    await fetchAllFeeds();
  } else if (alarm.name === 'healthCheck') {
    await performHealthCheck();
  }
});

// Fetch all channels' RSS feeds
async function fetchAllFeeds() {
  try {
    const channels = await storage.getAllChannels();
    const channelIds = Object.keys(channels);

    if (channelIds.length === 0) return;

    // Fetch in batches to avoid overwhelming
    const batchSize = 5;
    for (let i = 0; i < channelIds.length; i += batchSize) {
      const batch = channelIds.slice(i, i + batchSize);
      await Promise.all(batch.map(channelId => fetchChannelFeed(channelId)));
      // Small delay between batches
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  } catch (error) {
    console.error('Error fetching feeds:', error);
  }
}

// Fetch RSS feed for a single channel
async function fetchChannelFeed(channelId) {
  try {
    const response = await fetch(`${RSS_BASE}${channelId}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const text = await response.text();
    const videos = parseRSSFeed(text);

    // Update channel with fetched videos
    await storage.updateChannelVideos(channelId, videos);
  } catch (error) {
    console.error(`Error fetching feed for channel ${channelId}:`, error);
  }
}

// Parse RSS XML feed into video entries
function parseRSSFeed(xmlText) {
  const parser = new DOMParser();
  const xml = parser.parseFromString(xmlText, 'application/xml');

  if (xml.querySelector('parsererror')) {
    throw new Error('Invalid RSS feed');
  }

  const items = xml.querySelectorAll('item');
  const videos = [];

  items.forEach(item => {
    const title = item.querySelector('title')?.textContent || 'Unknown';
    const description = item.querySelector('description')?.textContent || '';
    const link = item.querySelector('link')?.textContent || '';
    const pubDate = item.querySelector('pubDate')?.textContent || '';
    const thumbnail = item.querySelector('thumbnail')?.getAttribute('url') || '';

    videos.push({
      id: generateVideoId(link),
      title,
      description,
      link,
      pubDate,
      thumbnail
    });
  });

  // Sort by publication date (newest first)
  videos.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));

  return videos;
}

// Generate a unique video ID from the YouTube link
function generateVideoId(link) {
  const match = link?.match(/\/v\/([^?]+)|\\?v=([^&]+)/);
  return match ? match[1] || match[2] : link;
}

// Update channel's video cache
async function updateChannelVideos(channelId, newVideos) {
  try {
    const channels = await storage.getAllChannels();
    const channel = channels[channelId];
    if (!channel) return;

    // Merge new videos with existing, deduplicate by ID
    const existingIds = new channel.videos || [];
    const allVideos = [...new Set([...existingIds, ...newVideos.map(v => v.id)])];

    // Keep only the most recent videos (limit to 100)
    const limitedVideos = allVideos.slice(0, 100);

    channels[channelId].videos = limitedVideos;
    channels[channelId].lastFetched = Date.now();

    await storage.setAllChannels(channels);
  } catch (error) {
    console.error(`Error updating videos for channel ${channelId}:`, error);
  }
}

// Perform health check (log stats, etc.)
async function performHealthCheck() {
  const stats = {
    timestamp: Date.now(),
    channelCount: (await storage.getAllChannels()).length,
    version: await getManifestVersion()
  };
  console.log('MyTube Groups Health Check:', stats);
}

// Get current manifest version
async function getManifestVersion() {
  const result = await chrome.runtime.getManifest();
  return result.version;
}

export { fetchAllFeeds, fetchChannelFeed, parseRSSFeed, updateChannelVideos, performHealthCheck, setupAlarms };
