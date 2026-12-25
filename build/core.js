/* core.js - Shared pure logic for TubeNexus AI (UMD: works in browser, content scripts, Node tests) */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MyTubeCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STORAGE_KEY = 'myTubeGroupsData';
  const DEFAULT_SETTINGS = { autoFetchInterval: 30, hideWatchedByDefault: true, darkMode: true };
  const DEFAULT_RADAR_CONFIG = {
    activeDays: 14,
    quietDays: 60,
    statuses: {
      active: { id: 'active', label: 'Active', icon: '🟢', color: '#22c55e' },
      quiet: { id: 'quiet', label: 'Quiet', icon: '🟡', color: '#eab308' },
      inactive: { id: 'inactive', label: 'Inactive', icon: '🔴', color: '#ef4444' },
      unknown: { id: 'unknown', label: 'Unknown', icon: '⚪', color: '#94a3b8' }
    }
  };

  function normalizeRadarConfig(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const activeDays = Number.isFinite(Number(src.activeDays)) && Number(src.activeDays) > 0 ? Number(src.activeDays) : DEFAULT_RADAR_CONFIG.activeDays;
    const quietDays = Number.isFinite(Number(src.quietDays)) && Number(src.quietDays) > activeDays ? Number(src.quietDays) : Math.max(activeDays + 1, DEFAULT_RADAR_CONFIG.quietDays);
    const statuses = {};
    for (const key of ['active', 'quiet', 'inactive', 'unknown']) {
      const base = DEFAULT_RADAR_CONFIG.statuses[key];
      const custom = src.statuses && src.statuses[key] && typeof src.statuses[key] === 'object' ? src.statuses[key] : {};
      statuses[key] = {
        id: key,
        label: String(custom.label || base.label).trim() || base.label,
        icon: String(custom.icon || base.icon),
        color: /^#[0-9a-f]{3,8}$/i.test(String(custom.color || '')) ? custom.color : base.color
      };
    }
    return { activeDays, quietDays, statuses };
  }

  function resolveChannelStatus(channel, radarConfig, now) {
    const cfg = normalizeRadarConfig(radarConfig);
    const ch = channel || {};
    const refNow = Number.isFinite(now) ? now : Date.now();
    const validIds = ['active', 'quiet', 'inactive', 'unknown'];

    if (ch.statusOverride && validIds.includes(ch.statusOverride)) {
      const meta = cfg.statuses[ch.statusOverride];
      return { id: meta.id, label: meta.label, icon: meta.icon, color: meta.color, isOverride: true, daysSince: null };
    }

    const published = Number.isFinite(ch.lastPublishedAt) ? ch.lastPublishedAt : null;
    if (published === null) {
      const meta = cfg.statuses.unknown;
      return { id: 'unknown', label: meta.label, icon: meta.icon, color: meta.color, isOverride: false, daysSince: null };
    }

    const daysSince = Math.max(0, (refNow - published) / 86400000);
    let statusId = 'inactive';
    if (daysSince <= cfg.activeDays) statusId = 'active';
    else if (daysSince <= cfg.quietDays) statusId = 'quiet';

    const meta = cfg.statuses[statusId];
    return { id: statusId, label: meta.label, icon: meta.icon, color: meta.color, isOverride: false, daysSince };
  }

  function uid(prefix) {
    return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }

  function normalizeData(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const groups = {};
    for (const [id, g] of Object.entries(src.groups || {})) {
      if (!g || typeof g !== 'object') continue;
      groups[id] = {
        id,
        name: String(g.name || 'Untitled group'),
        parentId: g.parentId && src.groups && src.groups[g.parentId] ? g.parentId : null,
        order: Number.isFinite(g.order) ? g.order : 0,
        channels: Array.isArray(g.channels) ? [...new Set(g.channels.filter((c) => typeof c === 'string'))] : [],
        tags: Array.isArray(g.tags) ? [...new Set(g.tags)] : [],
        collapsed: Boolean(g.collapsed),
        icon: typeof g.icon === 'string' ? g.icon : '',
        iconColor: /^#[0-9a-f]{3,8}$/i.test(String(g.iconColor || '')) ? String(g.iconColor) : '',
        iconHidden: Boolean(g.iconHidden)
      };
    }
    // Break cycles in parent links
    for (const id of Object.keys(groups)) {
      const seen = new Set([id]);
      let p = groups[id].parentId;
      while (p) {
        if (seen.has(p)) { groups[id].parentId = null; break; }
        seen.add(p);
        p = groups[p] ? groups[p].parentId : null;
      }
    }
    const channels = {};
    for (const [id, c] of Object.entries(src.channels || {})) {
      if (!c || typeof c !== 'object') continue;
      const watched = Array.isArray(c.watched) ? c.watched : (c.watched instanceof Set ? [...c.watched] : []);
      channels[id] = {
        id,
        title: String(c.title || id),
        url: String(c.url || (id.startsWith('UC') ? 'https://www.youtube.com/channel/' + id : 'https://www.youtube.com/' + id)),
        icon: String(c.icon || ''),
        handle: String(c.handle || ''),
        groups: Array.isArray(c.groups) ? [...new Set(c.groups.filter((g) => groups[g]))] : [],
        tags: Array.isArray(c.tags) ? [...new Set(c.tags)] : [],
        watched: [...new Set(watched)],
        lastFetched: c.lastFetched || null,
        lastPublishedAt: Number.isFinite(c.lastPublishedAt) ? c.lastPublishedAt : null,
        statusOverride: (c.statusOverride && ['active', 'quiet', 'inactive', 'unknown'].includes(c.statusOverride)) ? c.statusOverride : '',
        aiCategorized: Boolean(c.aiCategorized),
        aiCacheKey: c.aiCacheKey ? String(c.aiCacheKey) : ''
      };
    }
    // Keep group.channels and channel.groups consistent
    for (const g of Object.values(groups)) {
      g.channels = g.channels.filter((cid) => channels[cid]);
    }
    for (const c of Object.values(channels)) {
      c.groups = c.groups.filter((gid) => groups[gid]);
    }
    for (const gid of Object.keys(groups)) {
      for (const cid of groups[gid].channels) {
        if (channels[cid] && !channels[cid].groups.includes(gid)) channels[cid].groups.push(gid);
      }
    }
    for (const c of Object.values(channels)) {
      for (const gid of c.groups) {
        if (groups[gid] && !groups[gid].channels.includes(c.id)) groups[gid].channels.push(c.id);
      }
    }
    const tags = {};
    for (const [id, t] of Object.entries(src.tags || {})) {
      if (!t || typeof t !== 'object') continue;
      tags[id] = {
        id,
        name: String(t.name || 'Tag'),
        color: String(t.color || '#845EC2'),
        channelIds: Array.isArray(t.channelIds) ? [...new Set(t.channelIds.filter((c) => channels[c]))] : []
      };
    }
    const playlists = {};
    for (const [id, p] of Object.entries(src.playlists || {})) {
      if (!p || typeof p !== 'object') continue;
      playlists[id] = {
        id,
        title: String(p.title || 'Playlist'),
        url: String(p.url || ''),
        groupIds: Array.isArray(p.groupIds) ? p.groupIds : [],
        tagIds: Array.isArray(p.tagIds) ? p.tagIds : []
      };
    }
    return {
      groups,
      channels,
      tags,
      playlists,
      settings: Object.assign({}, DEFAULT_SETTINGS, src.settings || {})
    };
  }

  function emptyData() { return normalizeData({}); }

  // ---- Group operations (mutate the normalized data object, return result) ----
  function nextOrder(groups, parentId) {
    const siblings = Object.values(groups).filter((g) => g.parentId === (parentId || null));
    return siblings.reduce((m, g) => Math.max(m, g.order || 0), 0) + 1;
  }

  function createGroup(data, name, parentId) {
    const clean = String(name || '').trim();
    if (!clean) throw new Error('Group name is required');
    let pid = parentId || null;
    if (pid && !data.groups[pid]) pid = null;
    const id = uid('group');
    data.groups[id] = {
      id, name: clean, parentId: pid, order: nextOrder(data.groups, pid),
      channels: [], tags: [], collapsed: false,
      icon: '', iconColor: '', iconHidden: false
    };
    return id;
  }

  function setGroupIcon(data, groupId, opts) {
    const g = data.groups[groupId];
    if (!g) throw new Error('Group not found');
    const o = opts || {};
    if (o.icon !== undefined) g.icon = typeof o.icon === 'string' ? o.icon : '';
    if (o.iconColor !== undefined) {
      const c = String(o.iconColor || '').trim();
      g.iconColor = /^#[0-9a-f]{3,8}$/i.test(c) ? c : '';
    }
    if (o.iconHidden !== undefined) g.iconHidden = Boolean(o.iconHidden);
    return { icon: g.icon, iconColor: g.iconColor, iconHidden: g.iconHidden };
  }

  function renameGroup(data, groupId, name) {
    const clean = String(name || '').trim();
    if (!clean) throw new Error('Group name is required');
    if (!data.groups[groupId]) throw new Error('Group not found');
    data.groups[groupId].name = clean;
    return true;
  }

  function getDescendantIds(groups, groupId) {
    const out = [];
    const stack = [groupId];
    while (stack.length) {
      const cur = stack.pop();
      for (const g of Object.values(groups)) {
        if (g.parentId === cur) { out.push(g.id); stack.push(g.id); }
      }
    }
    return out;
  }

  function deleteGroup(data, groupId) {
    if (!data.groups[groupId]) return false;
    const ids = [groupId, ...getDescendantIds(data.groups, groupId)];
    const idSet = new Set(ids);
    for (const cid of ids) delete data.groups[cid];
    for (const c of Object.values(data.channels)) {
      c.groups = c.groups.filter((g) => !idSet.has(g));
    }
    for (const t of Object.values(data.tags)) {
      t.channelIds = t.channelIds.filter((c) => data.channels[c]);
    }
    return ids.length;
  }

  function moveGroup(data, groupId, newParentId) {
    if (!data.groups[groupId]) throw new Error('Group not found');
    const pid = newParentId || null;
    if (pid === groupId) throw new Error('A group cannot be its own parent');
    if (pid && !data.groups[pid]) throw new Error('Parent group not found');
    if (pid && getDescendantIds(data.groups, groupId).includes(pid)) throw new Error('Cannot move a group into its own descendant');
    data.groups[groupId].parentId = pid;
    data.groups[groupId].order = nextOrder(data.groups, pid);
    return true;
  }

  function reorderGroup(data, groupId, direction) {
    const g = data.groups[groupId];
    if (!g) return false;
    const siblings = Object.values(data.groups)
      .filter((s) => s.parentId === g.parentId)
      .sort((a, b) => (a.order || 0) - (b.order || 0) || a.name.localeCompare(b.name));
    const idx = siblings.findIndex((s) => s.id === groupId);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= siblings.length) return false;
    const other = siblings[swapIdx];
    const tmp = g.order;
    g.order = other.order;
    other.order = tmp;
    if (g.order === other.order) { g.order = swapIdx; other.order = idx; }
    return true;
  }

  function addChannelToGroup(data, channelId, groupId) {
    const g = data.groups[groupId];
    const c = data.channels[channelId];
    if (!g || !c) return false;
    if (!g.channels.includes(channelId)) g.channels.push(channelId);
    if (!c.groups.includes(groupId)) c.groups.push(groupId);
    return true;
  }

  function removeChannelFromGroup(data, channelId, groupId) {
    const g = data.groups[groupId];
    const c = data.channels[channelId];
    if (g) g.channels = g.channels.filter((x) => x !== channelId);
    if (c) c.groups = c.groups.filter((x) => x !== groupId);
    return true;
  }

  function setChannelGroups(data, channelId, groupIds) {
    const c = data.channels[channelId];
    if (!c) return false;
    const wanted = new Set((groupIds || []).filter((gid) => data.groups[gid]));
    for (const g of Object.values(data.groups)) {
      g.channels = g.channels.filter((x) => x !== channelId);
      if (wanted.has(g.id)) g.channels.push(channelId);
    }
    c.groups = [...wanted];
    return true;
  }

  function buildGroupTree(groups) {
    const nodes = Object.values(groups).map((g) => ({
      id: g.id, name: g.name, parentId: g.parentId, order: g.order || 0,
      channels: g.channels || [],
      icon: g.icon || '', iconColor: g.iconColor || '', iconHidden: Boolean(g.iconHidden),
      children: []
    }));
    const map = new Map(nodes.map((n) => [n.id, n]));
    const roots = [];
    for (const n of nodes) {
      if (n.parentId && map.has(n.parentId)) map.get(n.parentId).children.push(n);
      else roots.push(n);
    }
    const sort = (arr) => {
      arr.sort((a, b) => (a.order || 0) - (b.order || 0) || a.name.localeCompare(b.name));
      arr.forEach((n) => sort(n.children));
      return arr;
    };
    return sort(roots);
  }

  // ---- Channel operations ----
  function upsertChannel(data, info) {
    if (!info || !info.id) throw new Error('Channel id is required');
    const existing = data.channels[info.id] || { id: info.id, title: info.id, url: '', icon: '', handle: '', groups: [], tags: [], watched: [] };
    const merged = Object.assign({}, existing, {
      id: info.id,
      title: (info.title || existing.title || info.id).trim(),
      url: info.url || existing.url,
      icon: info.icon || existing.icon || '',
      handle: info.handle || existing.handle || ''
    });
    data.channels[info.id] = merged;
    return merged;
  }

  function removeChannel(data, channelId) {
    if (!data.channels[channelId]) return false;
    delete data.channels[channelId];
    for (const g of Object.values(data.groups)) g.channels = g.channels.filter((c) => c !== channelId);
    for (const t of Object.values(data.tags)) t.channelIds = t.channelIds.filter((c) => c !== channelId);
    return true;
  }

  // ---- Tags ----
  function createTag(data, name, color) {
    const clean = String(name || '').trim();
    if (!clean) throw new Error('Tag name is required');
    const id = uid('tag');
    data.tags[id] = { id, name: clean, color: color || '#845EC2', channelIds: [] };
    return id;
  }
  function renameTag(data, tagId, name) {
    if (!data.tags[tagId]) throw new Error('Tag not found');
    const clean = String(name || '').trim();
    if (!clean) throw new Error('Tag name is required');
    data.tags[tagId].name = clean;
    return true;
  }
  function deleteTag(data, tagId) {
    if (!data.tags[tagId]) return false;
    const id = tagId;
    delete data.tags[id];
    for (const c of Object.values(data.channels)) c.tags = c.tags.filter((t) => t !== id);
    return true;
  }
  function toggleChannelTag(data, channelId, tagId) {
    const c = data.channels[channelId];
    const t = data.tags[tagId];
    if (!c || !t) return false;
    const has = c.tags.includes(tagId);
    if (has) {
      c.tags = c.tags.filter((x) => x !== tagId);
      t.channelIds = t.channelIds.filter((x) => x !== channelId);
    } else {
      c.tags.push(tagId);
      if (!t.channelIds.includes(channelId)) t.channelIds.push(channelId);
    }
    return !has;
  }

  // ---- Backup / Import ----
  function sanitizeSettingsForExport(settings) {
    const copy = JSON.parse(JSON.stringify(settings || {}));
    (function stripKeys(obj) {
      if (!obj || typeof obj !== 'object') return;
      for (const k of Object.keys(obj)) {
        if (/apikey|api_key|secret|token/i.test(k)) {
          delete obj[k];
        } else if (obj[k] && typeof obj[k] === 'object') {
          stripKeys(obj[k]);
        }
      }
    })(copy);
    return copy;
  }

  function exportJson(data) {
    const norm = normalizeData(data);
    norm.settings = sanitizeSettingsForExport(norm.settings);
    return JSON.stringify(norm, null, 2);
  }
  function importJson(currentData, jsonString, mode) {
    let imported;
    try { imported = JSON.parse(jsonString); } catch (e) { throw new Error('Invalid JSON backup'); }
    if (!imported || typeof imported !== 'object') throw new Error('Invalid backup format');
    const normImported = normalizeData(imported);
    if (mode === 'replace') return normImported;
    const base = normalizeData(currentData);
    const mergedSettings = Object.assign({}, base.settings, normImported.settings);
    if (base.settings && base.settings.ai && base.settings.ai.apiKey &&
        (!normImported.settings || !normImported.settings.ai || !normImported.settings.ai.apiKey)) {
      mergedSettings.ai = Object.assign({}, mergedSettings.ai || {}, { apiKey: base.settings.ai.apiKey });
    }
    const merged = {
      groups: Object.assign({}, base.groups, normImported.groups),
      channels: Object.assign({}, base.channels, normImported.channels),
      tags: Object.assign({}, base.tags, normImported.tags),
      playlists: Object.assign({}, base.playlists, normImported.playlists),
      settings: mergedSettings
    };
    // merge groups on overlapping channels
    for (const [cid, c] of Object.entries(normImported.channels)) {
      if (base.channels[cid]) {
        merged.channels[cid].groups = [...new Set([...(base.channels[cid].groups || []), ...(c.groups || [])])];
      }
    }
    for (const [gid, g] of Object.entries(normImported.groups)) {
      if (base.groups[gid]) {
        merged.groups[gid].channels = [...new Set([...(base.groups[gid].channels || []), ...(g.channels || [])])];
      }
    }
    return normalizeData(merged);
  }

  // ---- Channel page extraction (DOM-dependent, accepts a Document) ----
  function extractChannelFromUrl(url) {
    let u;
    try { u = new URL(url, 'https://www.youtube.com'); } catch (e) { return null; }
    const path = u.pathname;
    let id = null;
    let handle = '';
    const channelMatch = path.match(/^\/channel\/(UC[\w-]+)/);
    if (channelMatch) id = channelMatch[1];
    const handleMatch = path.match(/^\/(@[\w.\-]+)/);
    if (handleMatch) handle = handleMatch[1];
    if (!id && handle) id = handle;
    if (!id && path.match(/^\/(c|user)\//)) {
      const m = path.match(/^\/(?:c|user)\/([\w.\-]+)/);
      if (m) { id = m[1]; handle = '@' + m[1]; }
    }
    if (!id) return null;
    return { id, handle, url: id.startsWith('UC') ? 'https://www.youtube.com/channel/' + id : 'https://www.youtube.com/' + id };
  }

  function extractChannelFromDocument(doc, href) {
    const pageUrl = href || (doc && doc.location ? doc.location.href : '');
    let info = extractChannelFromUrl(pageUrl) || { id: null, handle: '', url: '' };
    // Prefer canonical channel link
    const canonical = doc.querySelector('link[rel="canonical"]');
    if (canonical && canonical.href) {
      const c = extractChannelFromUrl(canonical.href);
      if (c && c.id.startsWith('UC')) info = Object.assign({}, info, c);
    }
    // Meta channel id
    const metaId = doc.querySelector('meta[itemprop="channelId"]') || doc.querySelector('meta[property="yt:channelId"]');
    if (metaId && metaId.content && metaId.content.startsWith('UC')) {
      info.id = metaId.content;
      info.url = 'https://www.youtube.com/channel/' + info.id;
    }
    if (!info.id) return null;
    let title = '';
    const ogTitle = doc.querySelector('meta[property="og:title"]');
    if (ogTitle && ogTitle.content) title = ogTitle.content;
    if (!title) {
      const nameEl = doc.querySelector('ytd-channel-name #text, #channel-name #text, yt-formatted-string#text');
      if (nameEl && nameEl.textContent) title = nameEl.textContent.trim();
    }
    if (!title && doc.title) title = doc.title.replace(/\s*-\s*YouTube\s*$/, '').trim();
    if (!title) title = info.handle || info.id;
    let icon = '';
    const avatar = doc.querySelector('ytd-channel-header #avatar img, #avatar img, yt-img-shadow#avatar img');
    if (avatar && (avatar.src || avatar.getAttribute('src'))) icon = avatar.src || avatar.getAttribute('src');
    if (!icon) {
      const ogImg = doc.querySelector('meta[property="og:image"]');
      if (ogImg && ogImg.content) icon = ogImg.content;
    }
    return {
      id: info.id,
      handle: info.handle || '',
      title,
      url: info.url,
      icon
    };
  }

  // ---- Pure helpers for content UI (DOM-free, unit-testable) ----
  // Flatten a buildGroupTree() result into preorder rows with depth.
  function flattenTree(roots, depth) {
    depth = depth || 0;
    const out = [];
    for (const n of roots || []) {
      out.push({
        id: n.id, name: n.name, parentId: n.parentId, depth,
        channelCount: (n.channels || []).length,
        icon: n.icon || '', iconColor: n.iconColor || '', iconHidden: Boolean(n.iconHidden)
      });
      if (n.children && n.children.length) out.push(...flattenTree(n.children, depth + 1));
    }
    return out;
  }

  function isChannelPageUrl(url) {
    try {
      const u = new URL(url, 'https://www.youtube.com');
      return /^\/(channel\/UC[\w-]+|@[\w.\-]+|c\/[\w.\-]+|user\/[\w.\-]+)/.test(u.pathname);
    } catch (e) { return false; }
  }

  // Stable page key used to guard injection across SPA navigations.
  function pageKeyFromUrl(url) {
    let u;
    try { u = new URL(url, 'https://www.youtube.com'); } catch (e) { return null; }
    const ch = u.pathname.match(/^\/(channel\/UC[\w-]+|@[\w.\-]+|c\/[\w.\-]+|user\/[\w.\-]+)/);
    if (ch) return 'channel:' + ch[1].replace(/^(channel\/)/, '');
    const v = u.searchParams.get('v');
    if (u.pathname === '/watch' && v) return 'watch:' + v;
    return 'page:' + u.pathname;
  }

  // DOM-free channel info extraction from already-collected signals.
  function extractChannelInfoFromMeta(o) {
    o = o || {};
    let id = o.channelId || null;
    let handle = o.handle || '';
    const fromUrl = o.url ? extractChannelFromUrl(o.url) : null;
    if (!id && o.canonical) { const c = extractChannelFromUrl(o.canonical); if (c && c.id.startsWith('UC')) id = c.id; }
    if (!id && fromUrl) { id = fromUrl.id; handle = handle || fromUrl.handle; }
    if (!id) return null;
    const isUC = id.startsWith('UC');
    const url = o.url || (isUC ? 'https://www.youtube.com/channel/' + id : 'https://www.youtube.com/' + id);
    let title = (o.title || '').trim();
    if (!title) title = handle || id;
    return { id, handle: handle || (fromUrl ? fromUrl.handle : ''), title, url, icon: o.icon || '' };
  }

  // ---- Dashboard helpers (pure, DOM-free) ----
  // Evaluate auto-tagging rules against a channel. Rules: [{id,name,type,value,tagId}]
  function autoTagMatch(channel, rules) {
    const out = [];
    const c = channel || {};
    for (const r of rules || []) {
      if (!r || !r.tagId || !r.value) continue;
      const hay = r.type === 'url-contains' ? String(c.url || '') : String(c.title || '');
      if (hay.toLowerCase().includes(String(r.value).toLowerCase())) out.push(r);
    }
    return out;
  }

  // Parse + normalize an import payload without applying it. Throws on invalid JSON.
  function importPreview(jsonString) {
    let raw;
    try { raw = JSON.parse(jsonString); } catch (e) { throw new Error('Invalid JSON file'); }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Not a MyTube Groups backup');
    const data = normalizeData(raw);
    return {
      ok: true,
      counts: {
        groups: Object.keys(data.groups).length,
        channels: Object.keys(data.channels).length,
        tags: Object.keys(data.tags).length,
        playlists: Object.keys(data.playlists).length
      },
      data
    };
  }

  // Filter/sort channels for the channels table (supports unlimited boolean smart filters + Channel Radar).
  function filterChannels(channels, opts) {
    const o = opts || {};
    const q = String(o.query || '').trim().toLowerCase();

    const incGroups = Array.isArray(o.groupIds) ? o.groupIds.filter(Boolean) : [];
    if (o.groupId && !incGroups.includes(o.groupId)) incGroups.push(o.groupId);
    const excGroups = Array.isArray(o.excludeGroupIds) ? o.excludeGroupIds.filter(Boolean) : [];

    const incTags = Array.isArray(o.tagIds) ? o.tagIds.filter(Boolean) : [];
    if (o.tagId && !incTags.includes(o.tagId)) incTags.push(o.tagId);
    const excTags = Array.isArray(o.excludeTagIds) ? o.excludeTagIds.filter(Boolean) : [];

    const statusSet = new Set(
      (Array.isArray(o.statusIds) ? o.statusIds : (o.status ? [o.status] : [])).filter(Boolean)
    );

    const groupMode = o.groupMode === 'all' ? 'all' : 'any';
    const tagMode = o.tagMode === 'all' ? 'all' : 'any';
    const unassignedOnly = Boolean(o.unassignedOnly);
    const uncategorizedOnly = Boolean(o.uncategorizedOnly);
    const radarCfg = o.radarConfig ? normalizeRadarConfig(o.radarConfig) : DEFAULT_RADAR_CONFIG;
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    const needStatus = statusSet.size > 0 || o.sort === 'status';

    const statusCache = needStatus ? new Map() : null;
    const getStatus = (c) => {
      if (statusCache && statusCache.has(c.id)) return statusCache.get(c.id);
      const s = resolveChannelStatus(c, radarCfg, now);
      if (statusCache) statusCache.set(c.id, s);
      return s;
    };

    let list = Object.values(channels || {});

    if (q || incGroups.length || excGroups.length || incTags.length || excTags.length || unassignedOnly || uncategorizedOnly || statusSet.size) {
      list = list.filter((c) => {
        const cGroups = c.groups || [];
        const cTags = c.tags || [];

        if (q) {
          const title = String(c.title || '').toLowerCase();
          const url = String(c.url || '').toLowerCase();
          const handle = String(c.handle || '').toLowerCase();
          if (!title.includes(q) && !url.includes(q) && !handle.includes(q)) return false;
        }

        if (unassignedOnly && cGroups.length > 0) return false;
        if (uncategorizedOnly && (c.aiCategorized || cTags.length > 0)) return false;

        if (incGroups.length) {
          if (groupMode === 'all') {
            for (let i = 0; i < incGroups.length; i++) if (!cGroups.includes(incGroups[i])) return false;
          } else {
            let hit = false;
            for (let i = 0; i < incGroups.length; i++) if (cGroups.includes(incGroups[i])) { hit = true; break; }
            if (!hit) return false;
          }
        }
        if (excGroups.length) {
          for (let i = 0; i < excGroups.length; i++) if (cGroups.includes(excGroups[i])) return false;
        }

        if (incTags.length) {
          if (tagMode === 'all') {
            for (let i = 0; i < incTags.length; i++) if (!cTags.includes(incTags[i])) return false;
          } else {
            let hit = false;
            for (let i = 0; i < incTags.length; i++) if (cTags.includes(incTags[i])) { hit = true; break; }
            if (!hit) return false;
          }
        }
        if (excTags.length) {
          for (let i = 0; i < excTags.length; i++) if (cTags.includes(excTags[i])) return false;
        }

        if (statusSet.size) {
          if (!statusSet.has(getStatus(c).id)) return false;
        }

        return true;
      });
    }

    const byName = (a, b) => String(a.title || '').localeCompare(String(b.title || ''));
    if (o.sort === 'recent') {
      list.sort((a, b) => (b.lastFetched || 0) - (a.lastFetched || 0) || byName(a, b));
    } else if (o.sort === 'activity') {
      list.sort((a, b) => (b.lastPublishedAt || 0) - (a.lastPublishedAt || 0) || byName(a, b));
    } else if (o.sort === 'status') {
      const rank = { active: 0, quiet: 1, inactive: 2, unknown: 3 };
      list.sort((a, b) => (rank[getStatus(a).id] - rank[getStatus(b).id]) || byName(a, b));
    } else {
      list.sort(byName);
    }
    return list;
  }

  // Parse '#group=<id>' style deep links.
  function parseHashTarget(hash) {
    const out = { groupId: null };
    if (!hash || typeof hash !== 'string') return out;
    const m = hash.replace(/^#/, '').split('&').find((p) => p.startsWith('group='));
    if (m) out.groupId = decodeURIComponent(m.slice(6)) || null;
    return out;
  }

  // Mount registry: guarantees one mount per page key (duplicate-injection prevention).
  function MountRegistry() {
    const mounted = new Map();
    return {
      claim(key, node) {
        if (mounted.has(key)) return false;
        mounted.set(key, node || true);
        return true;
      },
      release(key) {
        const had = mounted.has(key);
        mounted.delete(key);
        return had;
      },
      has(key) { return mounted.has(key); },
      get(key) { return mounted.get(key); },
      keys() { return [...mounted.keys()]; },
      clear() { mounted.clear(); }
    };
  }

  return {
    STORAGE_KEY, DEFAULT_SETTINGS, DEFAULT_RADAR_CONFIG,
    uid, normalizeData, emptyData, normalizeRadarConfig, resolveChannelStatus,
    createGroup, renameGroup, setGroupIcon, deleteGroup, getDescendantIds, moveGroup, reorderGroup,
    addChannelToGroup, removeChannelFromGroup, setChannelGroups, buildGroupTree,
    upsertChannel, removeChannel,
    createTag, renameTag, deleteTag, toggleChannelTag,
    exportJson, importJson,
    extractChannelFromUrl, extractChannelFromDocument,
    flattenTree, isChannelPageUrl, pageKeyFromUrl, extractChannelInfoFromMeta, MountRegistry,
    autoTagMatch, importPreview, filterChannels, parseHashTarget
  };
});
