// storage.js - Local storage management for MyTube Groups
// All data stored in chrome.storage.local with JSON backup/import support

const STORAGE_KEY = 'myTubeGroupsData';

// Default structure when no data exists
const DEFAULT_DATA = {
  groups: {},          // { [groupId]: { name, parentId, channels: [channelId], tags: [tagId] } }
  channels: {},        // { [channelId]: { title, url, icon, lastFetched, watched: Set, playlists: [playlistId] } }
  tags: {},            // { [tagId]: { name, color, channels: [channelId] } }
  playlists: {},       // { [playlistId]: { title, url, groups: [groupId], tags: [tagId] } }
  settings: {
    autoFetchInterval: 30,    // minutes
    hideWatchedByDefault: true,
    darkMode: true
  }
};

// Initialize storage with defaults if empty
async function initStorage() {
  const existing = await chrome.storage.local.get(STORAGE_KEY);
  if (!existing[STORAGE_KEY] || JSON.stringify(existing[STORAGE_KEY]) === JSON.stringify(DEFAULT_DATA)) {
    await chrome.storage.local.set({ [STORAGE_KEY]: JSON.parse(JSON.stringify(DEFAULT_DATA)) });
  }
}

// --- Groups ---

async function getAllGroups() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  return data[STORAGE_KEY]?.groups || {};
}

async function createGroup(name, parentId = null) {
  await initStorage();
  const groups = await getAllGroups();
  const groupId = `group_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  groups[groupId] = { name, parentId, channels: [], tags: [] };
  await chrome.storage.local.set({ [STORAGE_KEY]: { groups } });
  return groupId;
}

async function renameGroup(groupId, newName) {
  await initStorage();
  const groups = await getAllGroups();
  if (groups[groupId]) {
    groups[groupId].name = newName;
    await chrome.storage.local.set({ [STORAGE_KEY]: { groups } });
  }
}

async function deleteGroup(groupId) {
  await initStorage();
  const groups = await getAllGroups();
  const group = groups[groupId];
  if (!group) return false;

  // Remove group from all channels and tags
  for (const [channelId, channel] of Object.entries(await getAllChannels())) {
    channel.groups = channel.groups.filter(g => g !== groupId);
  }
  for (const [tagId, tag] of Object.entries(await getAllTags())) {
    tag.channels = tag.channels.filter(c => c !== groupId);
  }

  delete groups[groupId];
  await chrome.storage.local.set({ [STORAGE_KEY]: { groups } });
  return true;
}

async function addChannelToGroup(channelId, groupId) {
  await initStorage();
  const groups = await getAllGroups();
  if (!groups[groupId]) return false;
  if (!groups[groupId].channels.includes(channelId)) {
    groups[groupId].channels.push(channelId);
    await chrome.storage.local.set({ [STORAGE_KEY]: { groups } });
  }
  return true;
}

async function removeChannelFromGroup(channelId, groupId) {
  await initStorage();
  const groups = await getAllGroups();
  if (groups[groupId]) {
    groups[groupId].channels = groups[groupId].channels.filter(c => c !== channelId);
    await chrome.storage.local.set({ [STORAGE_KEY]: { groups } });
  }
  return true;
}

// --- Channels ---

async function getAllChannels() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  return data[STORAGE_KEY]?.channels || {};
}

async function addChannel(channelId, title, url, icon = '') {
  await initStorage();
  const channels = await getAllChannels();
  channels[channelId] = { title, url, icon, watched: new Set(), playlists: [] };
  await chrome.storage.local.set({ [STORAGE_KEY]: { channels } });
  return channelId;
}

async function updateChannelWatched(channelId, videoId, watched) {
  await initStorage();
  const channels = await getAllChannels();
  if (channels[channelId]) {
    if (watched) {
      channels[channelId].watched.add(videoId);
    } else {
      channels[channelId].watched.delete(videoId);
    }
    await chrome.storage.local.set({ [STORAGE_KEY]: { channels } });
  }
}

async function getChannelWatchedVideos(channelId) {
  const channels = await getAllChannels();
  return channels[channelId]?.watched || new Set();
}

async function getChannel(channelId) {
  const channels = await getAllChannels();
  return channels[channelId] || null;
}

// --- Tags ---

async function getAllTags() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  return data[STORAGE_KEY]?.tags || {};
}

async function createTag(name, color = '#845EC2', channelIds = []) {
  await initStorage();
  const tags = await getAllTags();
  const tagId = `tag_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  tags[tagId] = { name, color, channelIds };
  await chrome.storage.local.set({ [STORAGE_KEY]: { tags } });
  return tagId;
}

async function addChannelToTag(channelId, tagId) {
  await initStorage();
  const tags = await getAllTags();
  if (!tags[tagId]) return false;
  if (!tags[tagId].channelIds.includes(channelId)) {
    tags[tagId].channelIds.push(channelId);
    await chrome.storage.local.set({ [STORAGE_KEY]: { tags } });
  }
  return true;
}

async function removeChannelFromTag(channelId, tagId) {
  await initStorage();
  const tags = await getAllTags();
  if (tags[tagId]) {
    tags[tagId].channelIds = tags[tagId].channelIds.filter(c => c !== channelId);
    await chrome.storage.local.set({ [STORAGE_KEY]: { tags } });
  }
  return true;
}

// --- Playlists ---

async function getAllPlaylists() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  return data[STORAGE_KEY]?.playlists || {};
}

async function addPlaylist(playlistId, title, url, groupIds = [], tagIds = []) {
  await initStorage();
  const playlists = await getAllPlaylists();
  playlists[playlistId] = { title, url, groupIds, tagIds };
  await chrome.storage.local.set({ [STORAGE_KEY]: { playlists } });
  return playlistId;
}

async function removePlaylist(playlistId) {
  await initStorage();
  const playlists = await getAllPlaylists();
  delete playlists[playlistId];
  await chrome.storage.local.set({ [STORAGE_KEY]: { playlists } });
  return true;
}

// --- Settings ---

async function getSettings() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  return data[STORAGE_KEY]?.settings || DEFAULT_DATA.settings;
}

async function updateSettings(settings) {
  await initStorage();
  const current = await getSettings();
  const updated = { ...current, ...settings };
  const data = await chrome.storage.local.get(STORAGE_KEY);
  data[STORAGE_KEY].settings = updated;
  await chrome.storage.local.set(data);
}

// --- Export / Import Backup ---

async function exportData() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  return JSON.stringify(data[STORAGE_KEY], null, 2);
}

async function importData(jsonString) {
  try {
    const imported = JSON.parse(jsonString);
    await initStorage();
    const current = await getAllChannels();
    const currentGroups = await getAllGroups();
    const currentTags = await getAllTags();
    const currentPlaylists = await getAllPlaylists();

    // Merge imported data with existing (imported takes precedence for conflicts)
    if (imported.groups) currentGroups.groups = imported.groups;
    if (imported.channels) current.channels = imported.channels;
    if (imported.tags) currentTags.tags = imported.tags;
    if (imported.playlists) currentPlaylists.playlists = imported.playlists;

    // Store merged data
    await chrome.storage.local.set({
      [STORAGE_KEY]: {
        groups: currentGroups.groups,
        channels: current.channels,
        tags: currentTags.tags,
        playlists: currentPlaylists.playlists,
        settings: imported.settings || current.settings
      }
    });
    return true;
  } catch (error) {
    console.error('Import error:', error);
    return false;
  }
}

export {
  initStorage,
  getAllGroups,
  createGroup,
  renameGroup,
  deleteGroup,
  addChannelToGroup,
  removeChannelFromGroup,
  getAllChannels,
  addChannel,
  updateChannelWatched,
  getChannelWatchedVideos,
  getChannel,
  getAllTags,
  createTag,
  addChannelToTag,
  removeChannelFromTag,
  getAllPlaylists,
  addPlaylist,
  removePlaylist,
  getSettings,
  updateSettings,
  exportData,
  importData
};