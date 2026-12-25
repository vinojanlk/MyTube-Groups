// storage.js - Cross-browser local storage layer for MyTube Groups
// Uses core.js for data model / normalization. Works on Chrome MV3 and Firefox.

import './core.js';
import './backup.js';

const Core = globalThis.MyTubeCore;
const Backup = globalThis.TubeNexusBackup;
const STORAGE_KEY = Core.STORAGE_KEY;

function api() {
  const a = globalThis.browser || globalThis.chrome;
  if (!a || !a.storage || !a.storage.local) throw new Error('Extension storage API not available');
  return a;
}

function localGet(key) {
  return new Promise((resolve, reject) => {
    try {
      const a = api();
      const p = a.storage.local.get(key, (res) => {
        const err = a.runtime && a.runtime.lastError;
        if (err) reject(new Error(err.message || String(err))); else resolve(res || {});
      });
      if (p && typeof p.then === 'function') p.then(resolve, reject);
    } catch (e) { reject(e); }
  });
}

function localSet(obj) {
  return new Promise((resolve, reject) => {
    try {
      const a = api();
      const p = a.storage.local.set(obj, () => {
        const err = a.runtime && a.runtime.lastError;
        if (err) reject(new Error(err.message || String(err))); else resolve();
      });
      if (p && typeof p.then === 'function') p.then(resolve, reject);
    } catch (e) { reject(e); }
  });
}

async function loadData() {
  const raw = await localGet(STORAGE_KEY);
  return Core.normalizeData(raw[STORAGE_KEY]);
}

async function saveData(data) {
  await localSet({ [STORAGE_KEY]: Core.normalizeData(data) });
  return data;
}

async function mutate(fn) {
  const data = await loadData();
  const result = await fn(data);
  await saveData(data);
  return result;
}

async function initStorage() {
  const raw = await localGet(STORAGE_KEY);
  if (!raw[STORAGE_KEY]) await localSet({ [STORAGE_KEY]: Core.emptyData() });
}

const ALL_STORAGE_KEYS = [
  Core.STORAGE_KEY,
  'myTubeWatchedData',
  'myTubeDeckData',
  'myTubePlaybackQueue',
  'myTubeCommunityReadData',
  'myTubeAlertsData',
  'myTubeSnapshotData',
];

function localGetAll() {
  return new Promise((resolve, reject) => {
    try {
      const a = api();
      const p = a.storage.local.get(null, (res) => {
        const err = a.runtime && a.runtime.lastError;
        if (err) reject(new Error(err.message || String(err))); else resolve(res || {});
      });
      if (p && typeof p.then === 'function') p.then(resolve, reject);
    } catch (e) { reject(e); }
  });
}

function localSetAll(obj) {
  return new Promise((resolve, reject) => {
    try {
      const a = api();
      const p = a.storage.local.set(obj, () => {
        const err = a.runtime && a.runtime.lastError;
        if (err) reject(new Error(err.message || String(err))); else resolve();
      });
      if (p && typeof p.then === 'function') p.then(resolve, reject);
    } catch (e) { reject(e); }
  });
}

async function getAllStorage() {
  const raw = await localGetAll();
  return raw;
}

async function setAllStorage(raw) {
  await localSetAll(raw);
  return raw;
}

const getAllGroups = () => loadData().then((d) => d.groups);
const getAllChannels = () => loadData().then((d) => d.channels);
const getAllTags = () => loadData().then((d) => d.tags);
const getAllPlaylists = () => loadData().then((d) => d.playlists);
const getSettings = () => loadData().then((d) => d.settings);
const getChannel = (id) => loadData().then((d) => d.channels[id] || null);

const createGroup = (name, parentId = null) => mutate((d) => Core.createGroup(d, name, parentId));
const renameGroup = (groupId, newName) => mutate((d) => Core.renameGroup(d, groupId, newName));
const deleteGroup = (groupId) => mutate((d) => Core.deleteGroup(d, groupId));
const moveGroup = (groupId, newParentId) => mutate((d) => Core.moveGroup(d, groupId, newParentId));
const reorderGroup = (groupId, direction) => mutate((d) => Core.reorderGroup(d, groupId, direction));
const addChannelToGroup = (channelId, groupId) => mutate((d) => Core.addChannelToGroup(d, channelId, groupId));
const removeChannelFromGroup = (channelId, groupId) => mutate((d) => Core.removeChannelFromGroup(d, channelId, groupId));
const setChannelGroups = (channelId, groupIds) => mutate((d) => Core.setChannelGroups(d, channelId, groupIds));
const upsertChannel = (info) => mutate((d) => Core.upsertChannel(d, info));
const removeChannel = (channelId) => mutate((d) => Core.removeChannel(d, channelId));
const updateChannelWatched = (channelId, videoId, watched) => mutate((d) => {
  const c = d.channels[channelId];
  if (!c) return false;
  const set = new Set(c.watched || []);
  if (watched) set.add(videoId); else set.delete(videoId);
  c.watched = [...set];
  return true;
});
const getChannelWatchedVideos = (channelId) => loadData().then((d) => new Set((d.channels[channelId] && d.channels[channelId].watched) || []));
const createTag = (name, color = '#845EC2') => mutate((d) => Core.createTag(d, name, color));
const renameTag = (tagId, name) => mutate((d) => Core.renameTag(d, tagId, name));
const deleteTag = (tagId) => mutate((d) => Core.deleteTag(d, tagId));
const toggleChannelTag = (channelId, tagId) => mutate((d) => Core.toggleChannelTag(d, channelId, tagId));
const addChannelToTag = (channelId, tagId) => mutate((d) => {
  const c = d.channels[channelId]; const t = d.tags[tagId];
  if (!c || !t) return false;
  if (!c.tags.includes(tagId)) c.tags.push(tagId);
  if (!t.channelIds.includes(channelId)) t.channelIds.push(channelId);
  return true;
});
const removeChannelFromTag = (channelId, tagId) => mutate((d) => {
  const c = d.channels[channelId]; const t = d.tags[tagId];
  if (t) t.channelIds = t.channelIds.filter((x) => x !== channelId);
  if (c) c.tags = c.tags.filter((x) => x !== tagId);
  return true;
});
const addPlaylist = (playlistId, title, url, groupIds = [], tagIds = []) => mutate((d) => {
  d.playlists[playlistId] = { id: playlistId, title, url, groupIds, tagIds };
  return playlistId;
});
const removePlaylist = (playlistId) => mutate((d) => { delete d.playlists[playlistId]; return true; });
const updateSettings = (patch) => mutate((d) => { d.settings = Object.assign({}, d.settings, patch); return d.settings; });
const exportData = () => loadData().then((d) => Core.exportJson(d));
const importData = (jsonString, mode = 'merge') => mutate((d) => {
  const next = Core.importJson(d, jsonString, mode);
  Object.keys(d).forEach((k) => delete d[k]);
  Object.assign(d, next);
  return true;
});

async function exportAllData() {
  const raw = await getAllStorage();
  return Backup.exportJson(raw);
}

async function importAllData(jsonString, mode = 'merge') {
  const currentRaw = await getAllStorage();
  const next = Backup.importJson(jsonString, mode, currentRaw);
  await setAllStorage(next);
  return next;
}

const bulkAddToGroup = (channelIds, groupId) => mutate((d) => {
  let n = 0;
  for (const cid of channelIds || []) if (Core.addChannelToGroup(d, cid, groupId)) n++;
  return n;
});
const bulkRemoveFromGroup = (channelIds, groupId) => mutate((d) => {
  let n = 0;
  for (const cid of channelIds || []) if (d.channels[cid] && d.groups[groupId]) { Core.removeChannelFromGroup(d, cid, groupId); n++; }
  return n;
});
const bulkAddTag = (channelIds, tagId) => mutate((d) => {
  let n = 0;
  for (const cid of channelIds || []) {
    const c = d.channels[cid]; const t = d.tags[tagId];
    if (!c || !t) continue;
    if (!c.tags.includes(tagId)) c.tags.push(tagId);
    if (!t.channelIds.includes(cid)) t.channelIds.push(cid);
    n++;
  }
  return n;
});

export {
  initStorage, loadData, saveData, mutate,
  getAllGroups, createGroup, renameGroup, deleteGroup, moveGroup, reorderGroup,
  addChannelToGroup, removeChannelFromGroup, setChannelGroups,
  getAllChannels, getChannel, upsertChannel, removeChannel, updateChannelWatched, getChannelWatchedVideos,
  getAllTags, createTag, renameTag, deleteTag, toggleChannelTag, addChannelToTag, removeChannelFromTag,
  getAllPlaylists, addPlaylist, removePlaylist,
  getSettings, updateSettings,
  bulkAddToGroup, bulkRemoveFromGroup, bulkAddTag,
  exportData, importData,
  getAllStorage, setAllStorage, ALL_STORAGE_KEYS,
  localGetAll, localSetAll,
  exportAllData, importAllData,
};
