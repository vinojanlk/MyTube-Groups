// dashboard.js - TubeNexus AI management dashboard.
// Original implementation. Consumes only Core (pure logic) and storage.js.
// All state is read from local extension storage; nothing is uploaded.

import {
  initStorage, loadData, mutate,
  createGroup, renameGroup, deleteGroup, moveGroup,
  setChannelGroups, upsertChannel,
  createTag, renameTag, deleteTag, updateSettings,
  exportData, importData,
  bulkAddToGroup, bulkRemoveFromGroup, bulkAddTag,
  getAllStorage, setAllStorage, ALL_STORAGE_KEYS,
  exportAllData, importAllData,
} from './storage.js';

import { syncChannels, discoverAndSync, getLastSyncInfo } from './sync.js';
import './backup.js';
import './snapshot.js';
import {
  fetchGeminiModels,
  testGeminiConnection,
  categorizeChannelsBatch,
  applyApprovedSuggestions
} from './ai.js';

const Core = globalThis.MyTubeCore;
const Backup = globalThis.TubeNexusBackup;
const Snapshot = globalThis.TubeNexusSnapshot;

if (!Core) {
  // core.js is loaded as a classic script before this module; fail loudly if not.
  throw new Error('MyTubeCore is unavailable - build/core.js must load before dashboard.js');
}

/* ---------------------------------------------------------------- state */

const state = {
  data: null,
  view: 'groups',
  selectedGroupId: null,
  expanded: new Set(),
  selection: new Set(),
  query: '',
  filterGroup: '',
  filterTag: '',
  filterGroups: new Set(),
  excludeGroups: new Set(),
  filterTags: new Set(),
  excludeTags: new Set(),
  groupMode: 'any',
  tagMode: 'any',
  unassignedOnly: false,
  uncategorizedOnly: false,
  filterStatuses: new Set(),
  chipQuery: '',
  sort: 'name',
  pendingImport: null,
  syncAbort: null,

  // AI Intelligence Center state
  aiSettings: { provider: 'gemini', model: '', apiKey: '', lang: 'en', batchSize: 25, instructions: '' },
  aiConsentGiven: false,
  aiAbort: null,
  aiSuggestions: [],
  aiUsage: { cached: 0, categorized: 0, fallback: 0 }
};

const $ = (id) => document.getElementById(id);

const els = {
  app: $('app'),
  search: $('globalSearch'),
  statGroups: $('statGroups'),
  statChannels: $('statChannels'),
  statTags: $('statTags'),
  btnCollapse: $('btnCollapse'),
  btnExpand: $('btnExpand'),
  btnTheme: $('btnTheme'),
  themeLabel: $('themeLabel'),
  navItems: [],

  // AI Intelligence Center
  navAI: $('navAI'),
  aiProvider: $('aiProvider'),
  aiModel: $('aiModel'),
  aiApiKey: $('aiApiKey'),
  btnToggleMask: $('btnToggleMask'),
  btnTestConnection: $('btnTestConnection'),
  btnClearKey: $('btnClearKey'),
  aiHint: $('aiHint'),
  aiStatusText: $('aiStatusText'),
  aiConsent: $('aiConsent'),
  aiLang: $('aiLang'),
  aiBatchSize: $('aiBatchSize'),
  aiInstructions: $('aiInstructions'),
  btnAutoCategorize: $('btnAutoCategorize'),
  btnCancelAI: $('btnCancelAI'),
  aiProgress: $('aiProgress'),
  aiProgressText: $('aiProgressText'),
  aiPendingCount: $('aiPendingCount'),
  aiPreviewList: $('aiPreviewList'),
  aiApplyGroups: $('aiApplyGroups'),
  btnFilterUncategorized: $('btnFilterUncategorized'),
  btnApproveSelected: $('btnApproveSelected'),
  btnDismissAll: $('btnDismissAll'),
  aiCacheCount: $('aiCacheCount'),
  aiCategorizedCount: $('aiCategorizedCount'),
  aiFallbackCount: $('aiFallbackCount'),

  tree: $('groupTree'),
  treeHint: $('groupTreeHint'),
  groupEmpty: $('groupEmpty'),
  btnNewGroup: $('btnNewGroup'),

  paneEmpty: $('groupPaneEmpty'),
  paneBody: $('groupPaneBody'),
  paneCrumb: $('groupPaneCrumb'),
  paneTitle: $('groupPaneTitle'),
  paneMeta: $('groupPaneMeta'),
  paneChannels: $('groupPaneChannels'),
  paneNoChannels: $('groupPaneNoChannels'),
  btnGroupIcon: $('btnGroupIcon'),
  btnGroupRename: $('btnGroupRename'),
  btnGroupSub: $('btnGroupSub'),
  btnGroupDelete: $('btnGroupDelete'),
  btnGroupAddChannels: $('btnGroupAddChannels'),

  filterGroup: $('filterGroup'),
  filterTag: $('filterTag'),
  sortChannels: $('sortChannels'),
  btnClearFilters: $('btnClearFilters'),
  channelCountBadge: $('channelCountBadge'),
  savedFiltersSelect: $('savedFiltersSelect'),
  btnSaveFilter: $('btnSaveFilter'),
  btnDeleteSavedFilter: $('btnDeleteSavedFilter'),
  btnToggleUnassigned: $('btnToggleUnassigned'),
  btnToggleUncategorized: $('btnToggleUncategorized'),
  filterGroupMode: $('filterGroupMode'),
  filterTagMode: $('filterTagMode'),
  radarStatusChips: $('radarStatusChips'),
  smartChipSearch: $('smartChipSearch'),
  smartChipPicker: $('smartChipPicker'),
  activeFilterChips: $('activeFilterChips'),
  btnRefreshRadar: $('btnRefreshRadar'),
  btnConfigureRadar: $('btnConfigureRadar'),
  btnAddChannel: $('btnAddChannel'),
  btnSyncSubscriptions: $('btnSyncSubscriptions'),
  syncStatus: $('syncStatus'),
  syncStatusText: $('syncStatusText'),
  syncMode: $('syncMode'),
  btnCancelSync: $('btnCancelSync'),

  // Backup & Data Center
  btnCreateBackup: $('btnCreateBackup'),
  btnRefreshBackupStats: $('btnRefreshBackupStats'),
  backupGroups: $('backupGroups'),
  backupChannels: $('backupChannels'),
  backupTags: $('backupTags'),
  backupWatched: $('backupWatched'),
  backupDeckColumns: $('backupDeckColumns'),
  backupQueue: $('backupQueue'),
  backupCommunity: $('backupCommunity'),
  backupAlerts: $('backupAlerts'),
  btnCreateSnapshot: $('btnCreateSnapshot'),
  chkAutoSnapshot: $('chkAutoSnapshot'),
  autoFrequency: $('autoFrequency'),
  autoFreqDisplay: $('autoFreqDisplay'),
  retentionCount: $('retentionCount'),
  retentionDisplay: $('retentionDisplay'),
  snapshotTable: $('snapshotTable'),
  snapshotBody: $('snapshotBody'),
  snapshotEmpty: $('snapshotEmpty'),
  storageTable: $('storageTable'),
  storageBody: $('storageBody'),
  btnClearStorage: $('btnClearStorage'),

  bulkBar: $('bulkBar'),
  bulkCount: $('bulkCount'),
  bulkGroupSelect: $('bulkGroupSelect'),
  bulkTagSelect: $('bulkTagSelect'),
  btnBulkAddGroup: $('btnBulkAddGroup'),
  btnBulkRemoveGroup: $('btnBulkRemoveGroup'),
  btnBulkAddTag: $('btnBulkAddTag'),
  btnBulkClear: $('btnBulkClear'),

  chkAll: $('chkAll'),
  channelsBody: $('channelsBody'),
  channelsEmpty: $('channelsEmpty'),

  tagList: $('tagList'),
  tagsEmpty: $('tagsEmpty'),
  btnNewTag: $('btnNewTag'),

  btnExport: $('btnExport'),
  fileDrop: $('fileDrop'),
  importFile: $('importFile'),
  importPanel: $('importPanel'),
  importFileName: $('importFileName'),
  importCounts: $('importCounts'),
  importError: $('importError'),
  btnApplyImport: $('btnApplyImport'),
  btnCancelImport: $('btnCancelImport'),
  backupGroups: $('backupGroups'),
  backupChannels: $('backupChannels'),
  backupTags: $('backupTags'),

  dialogHost: $('dialogHost'),
  toastHost: $('toastHost')
};

/* --------------------------------------------------------------- helpers */

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

const sortByName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''));

// Resolve a group plus its ancestor chain (root first) for breadcrumbs.
function groupChain(groups, groupId) {
  const chain = [];
  const seen = new Set();
  let cur = groups[groupId];
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.unshift(cur);
    cur = cur.parentId ? groups[cur.parentId] : null;
  }
  return chain;
}

function safeColor(color) {
  return /^#[0-9a-f]{3,8}$/i.test(String(color || '')) ? color : '#845EC2';
}

function avatarMarkup(channel, size) {
  const cls = size === 'sm' ? 'avatar sm' : 'avatar';
  const initial = esc(String(channel.title || channel.id || '?').trim().charAt(0).toUpperCase() || '?');
  const icon = String(channel.icon || '');
  const isImage = /^https:\/\//i.test(icon);
  return '<span class="' + cls + '">' +
    (isImage ? '<img src="' + esc(icon) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : initial) +
    '</span>';
}

function currentList() {
  const groupIds = [...state.filterGroups];
  if (state.filterGroup && !groupIds.includes(state.filterGroup)) groupIds.push(state.filterGroup);
  const tagIds = [...state.filterTags];
  if (state.filterTag && !tagIds.includes(state.filterTag)) tagIds.push(state.filterTag);

  return Core.filterChannels(state.data.channels, {
    query: state.query,
    groupIds,
    excludeGroupIds: [...state.excludeGroups],
    groupMode: state.groupMode,
    tagIds,
    excludeTagIds: [...state.excludeTags],
    tagMode: state.tagMode,
    unassignedOnly: state.unassignedOnly,
    uncategorizedOnly: state.uncategorizedOnly,
    statusIds: [...state.filterStatuses],
    radarConfig: state.data.settings && state.data.settings.radar,
    sort: state.sort
  });
}

/* ---------------------------------------------------------------- toast */

function toast(message, kind) {
  const node = document.createElement('div');
  node.className = 'toast' + (kind === 'error' ? ' error' : '');
  node.textContent = message;
  els.toastHost.appendChild(node);
  setTimeout(() => {
    node.classList.add('out');
    setTimeout(() => node.remove(), 220);
  }, 2600);
}

/* -------------------------------------------------------------- dialogs */

// Promise-based modal dialog. Replaces window.prompt / window.confirm.
function openDialog(opts) {
  const dlg = document.createElement('dialog');
  dlg.className = 'modal' + (opts.wide ? ' wide' : '');

  const head = document.createElement('div');
  head.className = 'modal-head';
  const heading = document.createElement('h2');
  heading.textContent = opts.title;
  head.appendChild(heading);
  if (opts.description) {
    const desc = document.createElement('p');
    desc.className = 'modal-desc';
    desc.textContent = opts.description;
    head.appendChild(desc);
  }
  dlg.appendChild(head);

  const body = document.createElement('div');
  body.className = 'modal-body';
  dlg.appendChild(body);

  const inputs = {};
  for (const field of opts.fields || []) {
    const wrap = document.createElement('label');
    wrap.className = 'modal-field';
    const label = document.createElement('span');
    label.textContent = field.label;
    wrap.appendChild(label);

    let input;
    if (field.type === 'select') {
      input = document.createElement('select');
      for (const opt of field.options || []) {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.label;
        input.appendChild(o);
      }
      input.value = field.value == null ? '' : field.value;
    } else if (field.type === 'color') {
      input = document.createElement('input');
      input.type = 'color';
      input.value = safeColor(field.value);
    } else {
      input = document.createElement('input');
      input.type = field.type === 'url' ? 'url' : 'text';
      input.value = field.value || '';
      if (field.placeholder) input.placeholder = field.placeholder;
    }
    input.name = field.name;
    wrap.appendChild(input);
    body.appendChild(wrap);
    inputs[field.name] = input;
  }

  if (opts.renderBody) opts.renderBody(body, inputs);

  const error = document.createElement('p');
  error.className = 'modal-error';
  error.hidden = true;
  body.appendChild(error);

  const foot = document.createElement('div');
  foot.className = 'modal-foot';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'btn ghost';
  cancel.textContent = opts.cancelLabel || 'Cancel';
  const ok = document.createElement('button');
  ok.type = 'button';
  ok.className = 'btn ' + (opts.danger ? 'danger-text' : 'primary');
  ok.textContent = opts.confirmLabel || 'Save';
  foot.appendChild(cancel);
  foot.appendChild(ok);
  dlg.appendChild(foot);

  els.dialogHost.appendChild(dlg);

  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      if (dlg.open) dlg.close();
      dlg.remove();
      resolve(value);
    };

    cancel.addEventListener('click', () => done(null));
    dlg.addEventListener('cancel', (event) => { event.preventDefault(); done(null); });
    dlg.addEventListener('close', () => { if (!settled) { settled = true; resolve(null); } });

    ok.addEventListener('click', () => {
      const values = {};
      for (const name of Object.keys(inputs)) values[name] = inputs[name].value;

      let problem = null;
      for (const field of opts.fields || []) {
        if (field.required && !String(values[field.name] || '').trim()) {
          problem = field.label + ' is required';
          break;
        }
      }
      if (!problem && opts.collect) problem = opts.collect(values);

      if (problem) {
        error.textContent = problem;
        error.hidden = false;
        return;
      }
      done(values);
    });

    dlg.showModal();
    const first = body.querySelector('input:not([type="checkbox"]), select');
    if (first) { first.focus(); if (first.select) first.select(); }
    else ok.focus();
  });
}

function confirmDialog(title, description, confirmLabel) {
  return openDialog({ title, description, confirmLabel: confirmLabel || 'Confirm', danger: true })
    .then((value) => value !== null);
}

/* --------------------------------------------------------------- render */

function renderAll() {
  renderStats();
  renderTree();
  renderPane();
  renderChannels();
  renderTags();
  renderBackupStats();
  renderBackupOverview();
  renderFilterOptions();
  renderSnapshots();
  storageUsageFlow();
}

function renderStats() {
  const groups = state.data.groups;
  const channels = state.data.channels;
  const tags = state.data.tags;
  els.statGroups.textContent = Object.keys(groups).length;
  els.statChannels.textContent = Object.keys(channels).length;
  els.statTags.textContent = Object.keys(tags).length;
}

function buildTreeRows(roots, groups, depth, out) {
  for (const node of roots) {
    const group = groups[node.id];
    if (!group) continue;
    const hasChildren = Boolean(node.children && node.children.length);
    out.push({ group, depth, hasChildren });
    if (hasChildren && state.expanded.has(node.id)) {
      buildTreeRows(node.children, groups, depth + 1, out);
    }
  }
  return out;
}

function renderTree() {
  const groups = state.data.groups;
  const total = Object.keys(groups).length;

  els.groupEmpty.hidden = total > 0;
  els.treeHint.textContent = total ? total + (total === 1 ? ' group' : ' groups') : '';

  const rows = buildTreeRows(Core.buildGroupTree(groups), groups, 0, [])
    .filter((row) => !state.query || row.group.name.toLowerCase().includes(state.query));

  els.tree.textContent = '';
  const frag = document.createDocumentFragment();

  for (const row of rows) {
    const li = document.createElement('li');
    li.setAttribute('role', 'treeitem');

    const line = document.createElement('div');
    line.className = 'tree-row' + (state.selectedGroupId === row.group.id ? ' selected' : '');
    line.style.paddingLeft = (6 + row.depth * 16) + 'px';
    line.draggable = true;
    line.dataset.groupId = row.group.id;

    const expanded = state.expanded.has(row.group.id);
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'tree-toggle' + (row.hasChildren ? (expanded ? ' open' : '') : ' leaf');
    toggle.dataset.toggle = row.group.id;
    toggle.setAttribute('aria-label', expanded ? 'Collapse group' : 'Expand group');
    toggle.innerHTML = '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

    const Icons = globalThis.TubeNexusIcons;
    const iconSpan = document.createElement('span');
    iconSpan.className = 'tree-icon';
    iconSpan.innerHTML = Icons
      ? Icons.renderIconMarkup(row.group.icon, { size: 15, color: row.group.iconColor, hidden: row.group.iconHidden, className: 'tn-group-icon' })
      : '';

    const name = document.createElement('span');
    name.className = 'tree-name';
    name.textContent = row.group.name;

    const count = document.createElement('span');
    count.className = 'tree-count';
    count.textContent = String((row.group.channels || []).length);

    const actions = document.createElement('span');
    actions.className = 'tree-actions';
    actions.innerHTML =
      '<button type="button" class="icon-btn subtle" data-act="icon" data-id="' + esc(row.group.id) + '" title="Change icon" aria-label="Change icon">' +
        '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/></svg></button>' +
      '<button type="button" class="icon-btn subtle" data-act="add-sub" data-id="' + esc(row.group.id) + '" title="Add subgroup" aria-label="Add subgroup">' +
        '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>' +
      '<button type="button" class="icon-btn subtle" data-act="rename" data-id="' + esc(row.group.id) + '" title="Rename group" aria-label="Rename group">' +
        '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><path d="M4 20h4l10-10-4-4L4 16z"/></svg></button>' +
      '<button type="button" class="icon-btn subtle" data-act="delete" data-id="' + esc(row.group.id) + '" title="Delete group" aria-label="Delete group">' +
        '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg></button>';

    line.appendChild(toggle);
    if (!row.group.iconHidden) line.appendChild(iconSpan);
    line.appendChild(name);
    line.appendChild(count);
    line.appendChild(actions);
    li.appendChild(line);
    frag.appendChild(li);
  }

  els.tree.appendChild(frag);

  if (total > 0) {
    const drop = document.createElement('div');
    drop.className = 'root-drop';
    drop.textContent = 'Drop here to move a group to the top level';
    els.tree.appendChild(drop);
  }
}

function renderPane() {
  const groups = state.data.groups;
  const group = state.selectedGroupId ? groups[state.selectedGroupId] : null;

  if (!group) {
    els.paneEmpty.hidden = false;
    els.paneBody.hidden = true;
    return;
  }

  els.paneEmpty.hidden = true;
  els.paneBody.hidden = false;

  const chain = groupChain(groups, group.id);
  els.paneCrumb.textContent = chain.slice(0, -1).map((g) => g.name).join(' / ');
  const Icons = globalThis.TubeNexusIcons;
  const iconHtml = Icons && !group.iconHidden
    ? Icons.renderIconMarkup(group.icon, { size: 18, color: group.iconColor, hidden: group.iconHidden, className: 'tn-group-icon pane-icon' }) + ' '
    : '';
  els.paneTitle.innerHTML = iconHtml + esc(group.name);

  const subgroupCount = Object.values(groups).filter((g) => g.parentId === group.id).length;
  const channelCount = (group.channels || []).length;
  els.paneMeta.textContent = channelCount + (channelCount === 1 ? ' channel' : ' channels') +
    ' - ' + subgroupCount + (subgroupCount === 1 ? ' subgroup' : ' subgroups');

  els.paneChannels.textContent = '';
  const list = (group.channels || []).map((id) => state.data.channels[id]).filter(Boolean);
  els.paneNoChannels.hidden = list.length > 0;

  if (!list.length) return;

  const frag = document.createDocumentFragment();
  for (const channel of list) {
    const li = document.createElement('li');
    li.className = 'channel-row-item is-hover-row';
    li.innerHTML = avatarMarkup(channel) +
      '<div class="channel-main">' +
        '<a class="channel-title" href="' + esc(channel.url || '#') + '" target="_blank" rel="noopener noreferrer">' + esc(channel.title) + '</a>' +
        '<span class="channel-sub">' + esc(channel.handle || channel.id) + '</span>' +
      '</div>' +
      '<button type="button" class="icon-btn subtle" data-act="remove-from-group" data-id="' + esc(channel.id) + '" title="Remove from this group" aria-label="Remove from this group">' +
        '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><path d="M6 12h12"/></svg></button>';
    frag.appendChild(li);
  }
  els.paneChannels.appendChild(frag);
}

function chipForGroup(group) {
  const Icons = globalThis.TubeNexusIcons;
  const iconHtml = Icons && !group.iconHidden && group.icon
    ? Icons.renderIconMarkup(group.icon, { size: 12, color: group.iconColor, hidden: group.iconHidden, className: 'tn-group-icon' })
    : '';
  return '<span class="chip group-chip">' + iconHtml + esc(group.name) + '</span>';
}

function chipForTag(tag) {
  return '<span class="chip"><span class="dot" style="background:' + safeColor(tag.color) + '"></span>' + esc(tag.name) + '</span>';
}

function renderChannels() {
  const groups = state.data.groups;
  const tags = state.data.tags;
  const radarCfg = Core.normalizeRadarConfig(state.data.settings && state.data.settings.radar);
  const totalChannels = Object.keys(state.data.channels).length;
  const list = currentList();

  if (els.channelCountBadge) {
    els.channelCountBadge.textContent = list.length === totalChannels
      ? totalChannels + (totalChannels === 1 ? ' channel' : ' channels')
      : list.length + ' of ' + totalChannels + ' channels';
  }

  // Forget selections that are no longer visible.
  const visible = new Set(list.map((c) => c.id));
  for (const id of [...state.selection]) if (!visible.has(id)) state.selection.delete(id);

  if (totalChannels === 0) {
    els.channelsEmpty.hidden = false;
    els.channelsEmpty.querySelector('.empty-title').textContent = 'No channels yet';
  } else if (list.length === 0) {
    els.channelsEmpty.hidden = false;
    els.channelsEmpty.querySelector('.empty-title').textContent = 'No channels match these filters';
  } else {
    els.channelsEmpty.hidden = true;
  }

  els.channelsBody.textContent = '';
  const frag = document.createDocumentFragment();

  for (const channel of list) {
    const tr = document.createElement('tr');
    if (state.selection.has(channel.id)) tr.classList.add('selected');

    const groupIds = channel.groups || [];
    const tagIds = channel.tags || [];

    const groupChips = groupIds.map((id) => groups[id]).filter(Boolean).slice(0, 3).map(chipForGroup).join('');
    const extraGroups = groupIds.length - Math.min(3, groupIds.filter((id) => groups[id]).length);
    const tagChips = tagIds.map((id) => tags[id]).filter(Boolean).slice(0, 3).map(chipForTag).join('');
    const extraTags = tagIds.length - Math.min(3, tagIds.filter((id) => tags[id]).length);
    const watched = (channel.watched || []).length;
    const radar = Core.resolveChannelStatus(channel, radarCfg);

    tr.innerHTML =
      '<td class="col-check"><input type="checkbox" data-check="' + esc(channel.id) + '"' +
        (state.selection.has(channel.id) ? ' checked' : '') +
        ' aria-label="Select ' + esc(channel.title) + '"></td>' +
      '<td><div class="cell-channel">' + avatarMarkup(channel) +
        '<div class="channel-main">' +
          '<a class="channel-title" href="' + esc(channel.url || '#') + '" target="_blank" rel="noopener noreferrer">' + esc(channel.title) + '</a>' +
          '<span class="channel-sub">' + esc(channel.handle || channel.id) + '</span>' +
        '</div></div></td>' +
      '<td><div class="chips">' + (groupChips || '<span class="chip-none">None</span>') +
        (extraGroups > 0 ? '<span class="chip more">+' + extraGroups + '</span>' : '') + '</div></td>' +
      '<td><div class="chips">' + (tagChips || '<span class="chip-none">None</span>') +
        (extraTags > 0 ? '<span class="chip more">+' + extraTags + '</span>' : '') + '</div></td>' +
      '<td class="col-status">' +
        '<button type="button" class="radar-badge" data-act="set-radar" data-id="' + esc(channel.id) + '" title="Channel Radar status (click to override)">' +
          '<span class="radar-dot" style="background:' + safeColor(radar.color) + '"></span>' +
          '<span>' + esc(radar.icon + ' ' + radar.label) + '</span>' +
          (radar.isOverride ? '<span class="radar-override">★</span>' : '') +
        '</button>' +
        (watched ? ' <span class="chip more">' + watched + 'w</span>' : '') +
      '</td>' +
      '<td class="col-actions"><button type="button" class="icon-btn subtle" data-act="edit-channel" data-id="' + esc(channel.id) + '" title="Manage groups" aria-label="Manage groups for ' + esc(channel.title) + '">' +
        '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/></svg></button></td>';

    frag.appendChild(tr);
  }

  els.channelsBody.appendChild(frag);

  els.chkAll.checked = list.length > 0 && list.every((c) => state.selection.has(c.id));
  els.chkAll.indeterminate = state.selection.size > 0 && !els.chkAll.checked;

  renderBulkBar();
}

function renderBulkBar() {
  const n = state.selection.size;
  els.bulkBar.hidden = n === 0;
  els.bulkCount.textContent = n + (n === 1 ? ' channel selected' : ' channels selected');
  els.btnBulkAddGroup.disabled = n === 0;
  els.btnBulkRemoveGroup.disabled = n === 0;
  els.btnBulkAddTag.disabled = n === 0;
}

function renderTags() {
  const channels = state.data.channels;
  const tags = Object.values(state.data.tags).sort(sortByName);

  els.tagsEmpty.hidden = tags.length > 0;
  els.tagList.textContent = '';

  const frag = document.createDocumentFragment();

  for (const tag of tags) {
    const ids = (tag.channelIds || []).filter((id) => channels[id]);
    const card = document.createElement('div');
    card.className = 'tag-card';

    const preview = ids.slice(0, 4).map((id) => {
      const channel = channels[id];
      return '<li class="channel-row-item is-hover-row">' + avatarMarkup(channel, 'sm') +
        '<div class="channel-main"><span class="channel-sub" style="color:var(--text);font-size:12px">' + esc(channel.title) + '</span></div>' +
        '<button type="button" class="icon-btn subtle" data-act="untag" data-tag="' + esc(tag.id) + '" data-id="' + esc(id) + '" title="Remove tag" aria-label="Remove tag from ' + esc(channel.title) + '">' +
          '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><path d="M6 12h12"/></svg></button></li>';
    }).join('');

    card.innerHTML =
      '<div class="tag-card-head">' +
        '<span class="tag-swatch" style="background:' + safeColor(tag.color) + '"></span>' +
        '<span class="tag-name">' + esc(tag.name) + '</span>' +
        '<span class="tag-meta">' + ids.length + (ids.length === 1 ? ' channel' : ' channels') + '</span>' +
      '</div>' +
      (preview
        ? '<ul class="tag-channels channel-list">' + preview + '</ul>'
        : '<p class="tag-meta">No channels tagged yet.</p>') +
      '<div class="tag-actions">' +
        '<button type="button" class="btn small ghost" data-act="assign-tag" data-tag="' + esc(tag.id) + '">Assign channels</button>' +
        '<button type="button" class="btn small ghost" data-act="rename-tag" data-tag="' + esc(tag.id) + '">Edit</button>' +
        '<button type="button" class="btn small ghost danger-text" data-act="delete-tag" data-tag="' + esc(tag.id) + '">Delete</button>' +
      '</div>';

    frag.appendChild(card);
  }

  els.tagList.appendChild(frag);
}

function renderBackupStats() {
  els.backupGroups.textContent = Object.keys(state.data.groups).length;
  els.backupChannels.textContent = Object.keys(state.data.channels).length;
  els.backupTags.textContent = Object.keys(state.data.tags).length;
}

function renderFilterOptions() {
  const flat = Core.flattenTree(Core.buildGroupTree(state.data.groups));

  const groupOptions = flat.map((row) => ({
    value: row.id,
    label: '\u00A0\u00A0'.repeat(row.depth) + row.name
  }));

  const tagOptions = Object.values(state.data.tags).sort(sortByName)
    .map((tag) => ({ value: tag.id, label: tag.name }));

  const fill = (select, items, noneLabel, keep) => {
    const previous = keep ? select.value : '';
    select.textContent = '';
    const none = document.createElement('option');
    none.value = '';
    none.textContent = noneLabel;
    select.appendChild(none);
    for (const item of items) {
      const option = document.createElement('option');
      option.value = item.value;
      option.textContent = item.label;
      select.appendChild(option);
    }
    if (previous && items.some((item) => item.value === previous)) select.value = previous;
  };

  fill(els.filterGroup, groupOptions, 'All groups', true);
  els.filterGroup.value = state.filterGroup;

  fill(els.filterTag, tagOptions, 'All tags', true);
  els.filterTag.value = state.filterTag;

  fill(els.bulkGroupSelect, groupOptions, 'Choose group', true);
  fill(els.bulkTagSelect, tagOptions, 'Choose tag', true);

  renderSmartFilters();
}

function renderSmartFilters() {
  if (!state.data) return;
  const radarCfg = Core.normalizeRadarConfig(state.data.settings && state.data.settings.radar);

  if (els.btnToggleUnassigned) {
    els.btnToggleUnassigned.setAttribute('aria-pressed', state.unassignedOnly ? 'true' : 'false');
    els.btnToggleUnassigned.classList.toggle('active', state.unassignedOnly);
  }
  if (els.btnToggleUncategorized) {
    els.btnToggleUncategorized.setAttribute('aria-pressed', state.uncategorizedOnly ? 'true' : 'false');
    els.btnToggleUncategorized.classList.toggle('active', state.uncategorizedOnly);
  }
  if (els.filterGroupMode) els.filterGroupMode.value = state.groupMode;
  if (els.filterTagMode) els.filterTagMode.value = state.tagMode;

  if (els.radarStatusChips) {
    els.radarStatusChips.textContent = '';
    for (const id of ['active', 'quiet', 'inactive', 'unknown']) {
      const st = radarCfg.statuses[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip filter-chip' + (state.filterStatuses.has(id) ? ' active' : '');
      btn.dataset.radarStatus = id;
      btn.innerHTML = '<span class="dot" style="background:' + safeColor(st.color) + '"></span>' + esc(st.icon + ' ' + st.label);
      els.radarStatusChips.appendChild(btn);
    }
  }

  if (els.smartChipPicker) {
    const q = state.chipQuery.trim().toLowerCase();
    els.smartChipPicker.textContent = '';
    const frag = document.createDocumentFragment();

    for (const g of Object.values(state.data.groups).sort(sortByName)) {
      if (q && !g.name.toLowerCase().includes(q)) continue;
      const inc = state.filterGroups.has(g.id);
      const exc = state.excludeGroups.has(g.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip filter-chip' + (inc ? ' active' : '') + (exc ? ' excluded' : '');
      btn.dataset.chipKind = 'group';
      btn.dataset.chipId = g.id;
      btn.innerHTML = '📁 ' + esc(g.name) + '<span class="chip-not" data-chip-not="group:' + esc(g.id) + '" title="Exclude (NOT)">×</span>';
      frag.appendChild(btn);
    }

    for (const t of Object.values(state.data.tags).sort(sortByName)) {
      if (q && !t.name.toLowerCase().includes(q)) continue;
      const inc = state.filterTags.has(t.id);
      const exc = state.excludeTags.has(t.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip filter-chip' + (inc ? ' active' : '') + (exc ? ' excluded' : '');
      btn.dataset.chipKind = 'tag';
      btn.dataset.chipId = t.id;
      btn.innerHTML = '<span class="dot" style="background:' + safeColor(t.color) + '"></span>' + esc(t.name) +
        '<span class="chip-not" data-chip-not="tag:' + esc(t.id) + '" title="Exclude (NOT)">×</span>';
      frag.appendChild(btn);
    }
    els.smartChipPicker.appendChild(frag);
  }

  if (els.activeFilterChips) {
    els.activeFilterChips.textContent = '';
    const active = [];
    for (const id of state.filterGroups) if (state.data.groups[id]) active.push({ kind: 'group', mode: 'in', id, label: 'Group: ' + state.data.groups[id].name });
    for (const id of state.excludeGroups) if (state.data.groups[id]) active.push({ kind: 'group', mode: 'not', id, label: 'NOT Group: ' + state.data.groups[id].name });
    for (const id of state.filterTags) if (state.data.tags[id]) active.push({ kind: 'tag', mode: 'in', id, label: 'Tag: ' + state.data.tags[id].name });
    for (const id of state.excludeTags) if (state.data.tags[id]) active.push({ kind: 'tag', mode: 'not', id, label: 'NOT Tag: ' + state.data.tags[id].name });
    for (const id of state.filterStatuses) active.push({ kind: 'status', mode: 'in', id, label: 'Status: ' + radarCfg.statuses[id].label });
    if (state.unassignedOnly) active.push({ kind: 'flag', mode: 'in', id: 'unassigned', label: 'Unassigned only' });
    if (state.uncategorizedOnly) active.push({ kind: 'flag', mode: 'in', id: 'uncategorized', label: 'Uncategorized only' });

    els.activeFilterChips.hidden = active.length === 0;
    for (const item of active) {
      const span = document.createElement('button');
      span.type = 'button';
      span.className = 'chip filter-chip ' + (item.mode === 'not' ? 'excluded' : 'active');
      span.dataset.removeActive = item.kind + ':' + item.mode + ':' + item.id;
      span.textContent = item.label + ' ×';
      els.activeFilterChips.appendChild(span);
    }
  }

  if (els.savedFiltersSelect) {
    const saved = Array.isArray(state.data.settings && state.data.settings.savedFilters) ? state.data.settings.savedFilters : [];
    const prev = els.savedFiltersSelect.value;
    els.savedFiltersSelect.textContent = '';
    const def = document.createElement('option');
    def.value = '';
    def.textContent = saved.length ? 'Choose saved filter' : 'No saved filters';
    els.savedFiltersSelect.appendChild(def);
    for (const sf of saved) {
      const o = document.createElement('option');
      o.value = sf.id;
      o.textContent = sf.name;
      els.savedFiltersSelect.appendChild(o);
    }
    if (prev && saved.some((s) => s.id === prev)) els.savedFiltersSelect.value = prev;
    if (els.btnDeleteSavedFilter) els.btnDeleteSavedFilter.hidden = !els.savedFiltersSelect.value;
  }
}

/* ----------------------------------------------------------------- view */

function setView(view) {
  state.view = view;
  for (const section of document.querySelectorAll('.view')) {
    section.hidden = section.dataset.view !== view;
  }
  for (const item of els.navItems) {
    if (item.dataset.view === view) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
}

/* --------------------------------------------------------------- reload */

async function reload() {
  state.data = await loadData();
  for (const id of [...state.expanded]) if (!state.data.groups[id]) state.expanded.delete(id);
  if (state.selectedGroupId && !state.data.groups[state.selectedGroupId]) state.selectedGroupId = null;
  for (const id of [...state.selection]) if (!state.data.channels[id]) state.selection.delete(id);
  renderAll();
}

/* -------------------------------------------------------------- groups */

async function createGroupFlow(parentId) {
  const parent = parentId ? state.data.groups[parentId] : null;
  const result = await openDialog({
    title: parent ? 'New subgroup' : 'New group',
    description: parent ? 'Created inside "' + parent.name + '".' : 'Groups can be nested as deep as you like.',
    fields: [{ name: 'name', label: 'Group name', required: true }],
    confirmLabel: 'Create'
  });
  if (!result) return;

  try {
    const id = await createGroup(result.name.trim(), parentId || null);
    if (parentId) state.expanded.add(parentId);
    if (id) {
      state.selectedGroupId = id;
      state.expanded.add(id);
    }
    await reload();
    toast('Group created');
  } catch (err) {
    toast(err.message || 'Could not create group', 'error');
  }
}

async function renameGroupFlow(groupId) {
  const group = state.data.groups[groupId];
  if (!group) return;
  const result = await openDialog({
    title: 'Rename group',
    fields: [{ name: 'name', label: 'Group name', value: group.name, required: true }],
    confirmLabel: 'Rename'
  });
  if (!result) return;

  try {
    await renameGroup(groupId, result.name.trim());
    await reload();
    toast('Group renamed');
  } catch (err) {
    toast(err.message || 'Could not rename group', 'error');
  }
}

async function openIconStudioFlow(groupId) {
  const Icons = globalThis.TubeNexusIcons;
  const group = state.data.groups[groupId];
  if (!group || !Icons) return;

  let draftIcon = group.icon || '';
  let draftColor = group.iconColor || '#8b7cf6';
  let draftHidden = Boolean(group.iconHidden);
  let activeTab = 'library';
  let activeCat = 'All';
  let searchQuery = '';
  let page = 1;
  let onlineItems = [];
  let onlineHasMore = false;
  let onlineTotal = 0;

  const studioState = () => Object.assign({ recents: [], favorites: [] }, (state.data.settings && state.data.settings.iconStudio) || {});

  const result = await openDialog({
    title: 'Icon Studio — ' + group.name,
    description: 'Choose from the offline library, emoji picker, optional Iconify online search, or upload a local PNG/JPEG/WebP image.',
    wide: true,
    confirmLabel: 'Apply icon',
    renderBody(body) {
      const root = document.createElement('div');
      root.className = 'icon-studio';
      root.innerHTML =
        '<div class="is-preview-bar">' +
          '<div class="is-preview-box" id="isPreviewBox"></div>' +
          '<div class="is-preview-meta">' +
            '<strong id="isPreviewName">' + esc(group.name) + '</strong>' +
            '<span class="is-sub" id="isPreviewVal"></span>' +
          '</div>' +
          '<label class="is-color-label">Color <input type="color" id="isColor" value="' + safeColor(draftColor) + '"></label>' +
          '<label class="is-hide-label"><input type="checkbox" id="isHide"' + (draftHidden ? ' checked' : '') + '> Hide icon</label>' +
          '<button type="button" class="btn small ghost" id="isReset">Default</button>' +
        '</div>' +
        '<div class="is-tabs" role="tablist">' +
          '<button type="button" class="btn small is-tab active" data-is-tab="library">Library</button>' +
          '<button type="button" class="btn small is-tab" data-is-tab="emoji">Emoji</button>' +
          '<button type="button" class="btn small is-tab" data-is-tab="online">Online</button>' +
          '<button type="button" class="btn small is-tab" data-is-tab="upload">Upload</button>' +
        '</div>' +
        '<div id="isQuickRow" class="is-quick-row"></div>' +
        '<div id="isSearchRow" class="is-search-row">' +
          '<input type="text" id="isSearch" placeholder="Search icons…" aria-label="Search icons">' +
          '<button type="button" class="btn small ghost" id="isSearchBtn" hidden>Search</button>' +
        '</div>' +
        '<div id="isCats" class="is-cats"></div>' +
        '<div id="isGrid" class="is-grid"></div>' +
        '<div id="isFooterRow" class="is-footer-row">' +
          '<span id="isStatus" class="is-sub"></span>' +
          '<button type="button" class="btn small ghost" id="isLoadMore" hidden>Load more</button>' +
        '</div>' +
        '<div id="isUploadPanel" class="is-upload-panel" hidden>' +
          '<input type="file" id="isFileInput" accept="image/png,image/jpeg,image/webp">' +
          '<p class="is-sub">PNG, JPEG, or WebP up to 2 MB. Resized and compressed locally in your browser (never uploaded).</p>' +
          '<p class="is-error" id="isUploadErr" hidden></p>' +
        '</div>' +
        '<p class="is-license">Bundled SVG geometry inspired by Lucide (ISC) &amp; Tabler (MIT). Optional online search uses Iconify API.</p>';
      body.appendChild(root);

      const previewBox = root.querySelector('#isPreviewBox');
      const previewVal = root.querySelector('#isPreviewVal');
      const colorInput = root.querySelector('#isColor');
      const hideInput = root.querySelector('#isHide');
      const resetBtn = root.querySelector('#isReset');
      const quickRow = root.querySelector('#isQuickRow');
      const searchRow = root.querySelector('#isSearchRow');
      const searchInput = root.querySelector('#isSearch');
      const searchBtn = root.querySelector('#isSearchBtn');
      const catsEl = root.querySelector('#isCats');
      const gridEl = root.querySelector('#isGrid');
      const statusEl = root.querySelector('#isStatus');
      const loadMoreBtn = root.querySelector('#isLoadMore');
      const uploadPanel = root.querySelector('#isUploadPanel');
      const fileInput = root.querySelector('#isFileInput');
      const uploadErr = root.querySelector('#isUploadErr');

      const updatePreview = () => {
        if (draftHidden) {
          previewBox.innerHTML = '<span class="is-sub">Hidden</span>';
          previewVal.textContent = 'Icon hidden for this group';
        } else {
          previewBox.innerHTML = Icons.renderIconMarkup(draftIcon, { size: 28, color: draftColor, className: 'tn-group-icon' });
          previewVal.textContent = draftIcon ? (draftIcon.startsWith('data:') ? 'Custom image (local)' : draftIcon) : 'Default folder';
        }
      };

      const renderQuick = () => {
        const st = studioState();
        quickRow.textContent = '';
        const makeStrip = (title, items) => {
          if (!items.length) return;
          const wrap = document.createElement('div');
          wrap.className = 'is-strip';
          wrap.innerHTML = '<span class="is-label">' + title + '</span>';
          for (const val of items.slice(0, 8)) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'is-cell small' + (draftIcon === val ? ' selected' : '');
            btn.dataset.iconVal = val;
            btn.title = val;
            btn.innerHTML = Icons.renderIconMarkup(val, { size: 16, color: draftColor, className: 'tn-group-icon' });
            wrap.appendChild(btn);
          }
          quickRow.appendChild(wrap);
        };
        makeStrip('Favorites', st.favorites || []);
        makeStrip('Recent', st.recents || []);
      };

      const renderCats = () => {
        catsEl.textContent = '';
        if (activeTab !== 'library') { catsEl.hidden = true; return; }
        catsEl.hidden = false;
        const cats = ['All', ...Icons.getCategories()];
        for (const c of cats) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'chip filter-chip' + (activeCat === c ? ' active' : '');
          b.textContent = c;
          b.addEventListener('click', () => { activeCat = c; page = 1; renderGrid(); });
          catsEl.appendChild(b);
        }
      };

      const makeIconCell = (val, label) => {
        const st = studioState();
        const isFav = (st.favorites || []).includes(val);
        const wrap = document.createElement('div');
        wrap.className = 'is-cell-wrap';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'is-cell' + (draftIcon === val ? ' selected' : '');
        btn.dataset.iconVal = val;
        btn.title = label;
        btn.innerHTML = Icons.renderIconMarkup(val, { size: 20, color: draftColor, className: 'tn-group-icon' });
        const fav = document.createElement('button');
        fav.type = 'button';
        fav.className = 'is-fav' + (isFav ? ' active' : '');
        fav.dataset.favVal = val;
        fav.title = isFav ? 'Remove from favorites' : 'Add to favorites';
        fav.textContent = isFav ? '★' : '☆';
        wrap.appendChild(btn);
        wrap.appendChild(fav);
        return wrap;
      };

      const renderGrid = async (append) => {
        uploadPanel.hidden = activeTab !== 'upload';
        searchRow.hidden = activeTab === 'upload';
        searchBtn.hidden = activeTab !== 'online';
        renderCats();

        if (activeTab === 'upload') {
          gridEl.textContent = '';
          loadMoreBtn.hidden = true;
          statusEl.textContent = 'Select a local image to resize & preview.';
          return;
        }

        if (activeTab === 'emoji') {
          gridEl.textContent = '';
          loadMoreBtn.hidden = true;
          const q = searchQuery.trim().toLowerCase();
          let count = 0;
          for (const [catName, list] of Object.entries(Icons.EMOJI_CATEGORIES)) {
            if (q && !catName.toLowerCase().includes(q)) continue;
            for (const em of list) {
              gridEl.appendChild(makeIconCell(em, catName + ' ' + em));
              count++;
            }
          }
          statusEl.textContent = count + ' emojis';
          return;
        }

        if (activeTab === 'online') {
          if (!append) gridEl.textContent = '';
          if (!searchQuery.trim()) {
            loadMoreBtn.hidden = true;
            statusEl.textContent = 'Enter a keyword and click Search to query Iconify online.';
            return;
          }
          for (const it of onlineItems) {
            if (!append || gridEl.querySelectorAll('[data-icon-val]').length < onlineItems.length) {
              gridEl.appendChild(makeIconCell(it.value, it.id));
            }
          }
          loadMoreBtn.hidden = !onlineHasMore;
          statusEl.textContent = onlineItems.length + ' of ' + onlineTotal + ' online results';
          return;
        }

        // Offline library
        const res = await Icons.searchIcons({ query: searchQuery, category: activeCat, page, pageSize: 24 });
        if (!append) gridEl.textContent = '';
        for (const it of res.items) {
          gridEl.appendChild(makeIconCell(it.value, it.name));
        }
        loadMoreBtn.hidden = !res.hasMore;
        statusEl.textContent = Math.min(page * 24, res.total) + ' of ' + res.total + ' bundled icons' + (res.cached ? ' (cached)' : '');
      };

      const runOnlineSearch = async (append) => {
        if (!searchQuery.trim()) return;
        statusEl.textContent = 'Searching Iconify…';
        try {
          const res = await Icons.searchIconifyOnline({ query: searchQuery.trim(), page: append ? page : 1, pageSize: 24 });
          if (append) onlineItems = [...onlineItems, ...res.items];
          else { page = 1; onlineItems = res.items; gridEl.textContent = ''; }
          onlineHasMore = res.hasMore;
          onlineTotal = res.total;
          for (const it of res.items) gridEl.appendChild(makeIconCell(it.value, it.id));
          loadMoreBtn.hidden = !onlineHasMore;
          statusEl.textContent = onlineItems.length + ' of ' + onlineTotal + ' online results' + (res.cached ? ' (cached)' : '');
        } catch (err) {
          statusEl.textContent = err.message || 'Online search failed';
        }
      };

      root.addEventListener('click', async (ev) => {
        const tabBtn = ev.target.closest('[data-is-tab]');
        if (tabBtn) {
          activeTab = tabBtn.dataset.isTab;
          page = 1;
          for (const t of root.querySelectorAll('[data-is-tab]')) t.classList.toggle('active', t === tabBtn);
          renderGrid(false);
          return;
        }
        const favBtn = ev.target.closest('[data-fav-val]');
        if (favBtn) {
          ev.stopPropagation();
          const val = favBtn.dataset.favVal;
          const out = Icons.toggleFavoriteIcon(state.data.settings, val);
          state.data.settings = out.settings;
          await updateSettings({ iconStudio: out.settings.iconStudio });
          favBtn.classList.toggle('active', out.favorited);
          favBtn.textContent = out.favorited ? '★' : '☆';
          renderQuick();
          return;
        }
        const pick = ev.target.closest('[data-icon-val]');
        if (pick) {
          draftIcon = pick.dataset.iconVal;
          draftHidden = false;
          hideInput.checked = false;
          updatePreview();
          for (const c of root.querySelectorAll('.is-cell')) c.classList.toggle('selected', c.dataset.iconVal === draftIcon);
        }
      });

      colorInput.addEventListener('input', () => {
        draftColor = colorInput.value;
        updatePreview();
        renderQuick();
      });
      hideInput.addEventListener('change', () => {
        draftHidden = hideInput.checked;
        updatePreview();
      });
      resetBtn.addEventListener('click', () => {
        draftIcon = '';
        draftColor = '';
        draftHidden = false;
        hideInput.checked = false;
        updatePreview();
      });
      searchInput.addEventListener('input', () => {
        searchQuery = searchInput.value;
        if (activeTab !== 'online') { page = 1; renderGrid(false); }
      });
      searchBtn.addEventListener('click', () => runOnlineSearch(false));
      loadMoreBtn.addEventListener('click', () => {
        page++;
        if (activeTab === 'online') runOnlineSearch(true);
        else renderGrid(true);
      });
      fileInput.addEventListener('change', async () => {
        uploadErr.hidden = true;
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        try {
          const dataUrl = await Icons.compressImageToDataUrl(file, { maxSize: 64, quality: 0.82 });
          draftIcon = dataUrl;
          draftHidden = false;
          hideInput.checked = false;
          updatePreview();
          statusEl.textContent = 'Custom image ready (compressed locally).';
        } catch (err) {
          uploadErr.textContent = err.message || 'Invalid image';
          uploadErr.hidden = false;
        }
      });

      updatePreview();
      renderQuick();
      renderGrid(false);
    }
  });

  if (!result) return;
  try {
    await mutate((d) => {
      Core.setGroupIcon(d, groupId, {
        icon: draftIcon,
        iconColor: draftColor,
        iconHidden: draftHidden
      });
      if (draftIcon && !draftHidden) {
        d.settings = Icons.recordRecentIcon(d.settings, draftIcon);
      }
      return true;
    });
    await reload();
    toast('Group icon updated');
  } catch (err) {
    toast(err.message || 'Could not update icon', 'error');
  }
}

async function deleteGroupFlow(groupId) {
  const group = state.data.groups[groupId];
  if (!group) return;

  const descendants = Core.getDescendantIds(state.data.groups, groupId);
  const detail = descendants.length
    ? 'This also deletes ' + descendants.length + ' nested subgroup' + (descendants.length === 1 ? '' : 's') + '.'
    : 'No nested subgroups.';

  const ok = await confirmDialog(
    'Delete "' + group.name + '"?',
    detail + ' Channels are not deleted, only unassigned from the group.',
    'Delete group'
  );
  if (!ok) return;

  try {
    await deleteGroup(groupId);
    if (!state.selectedGroupId || state.selectedGroupId === groupId || descendants.includes(state.selectedGroupId)) {
      state.selectedGroupId = group.parentId || null;
    }
    await reload();
    toast('Group deleted');
  } catch (err) {
    toast(err.message || 'Could not delete group', 'error');
  }
}

async function moveGroupFlow(groupId, newParentId) {
  if (groupId === newParentId) return;
  if (newParentId && Core.getDescendantIds(state.data.groups, groupId).includes(newParentId)) {
    toast('A group cannot be moved inside its own subgroup', 'error');
    return;
  }
  try {
    await moveGroup(groupId, newParentId || null);
    if (newParentId) state.expanded.add(newParentId);
    await reload();
    toast(newParentId ? 'Group moved' : 'Moved to top level');
  } catch (err) {
    toast(err.message || 'Could not move group', 'error');
  }
}

/* ------------------------------------------------------------ channels */

async function addChannelFlow() {
  const result = await openDialog({
    title: 'Add channel',
    description: 'Paste a YouTube channel URL. The channel record is stored locally in this browser.',
    fields: [{
      name: 'url',
      label: 'Channel URL or handle',
      type: 'url',
      placeholder: 'https://www.youtube.com/@handle',
      required: true
    }],
    confirmLabel: 'Add',
    collect(values) {
      return Core.extractChannelFromUrl(values.url.trim())
        ? null
        : 'That does not look like a YouTube channel URL';
    }
  });
  if (!result) return;

  const info = Core.extractChannelFromUrl(result.url.trim());
  if (!info) { toast('Could not read that channel URL', 'error'); return; }

  try {
    await upsertChannel({
      id: info.id,
      title: info.handle || info.id,
      url: info.url || result.url.trim(),
      handle: info.handle || '',
      icon: '',
      lastFetched: Date.now()
    });
    if (state.filterGroup) await bulkAddToGroup([info.id], state.filterGroup);
    await reload();
    toast('Channel added');
  } catch (err) {
    toast(err.message || 'Could not add channel', 'error');
  }
}

/* ------------------------------------------------------------ sync */

async function renderSyncStatus() {
  els.syncStatus.hidden = true;
  els.syncStatusText.textContent = '';
  els.syncStatus.classList.remove('syncing');
  els.syncStatus.classList.remove('error');
  try {
    const info = await getLastSyncInfo();
    if (info.lastSynced) {
      const when = new Date(info.lastSynced).toLocaleString();
      els.syncStatusText.textContent = 'Last synced: ' + when + ' · ' +
        info.channelCount + ' channel' + (info.channelCount === 1 ? '' : 's');
      els.syncStatus.hidden = false;
    }
  } catch (err) {
    // Silently ignore - sync status is informational only.
  }
}



async function syncSubscriptionsFlow() {
  const mode = els.syncMode ? els.syncMode.value : 'full';

  els.syncStatus.hidden = false;
  els.syncStatus.classList.add('syncing');
  els.syncStatus.classList.remove('error');
  els.btnSyncSubscriptions.disabled = true;
  if (els.btnCancelSync) els.btnCancelSync.hidden = false;
  if (els.syncMode) els.syncMode.disabled = true;

  state.syncAbort = new AbortController();
  const signal = state.syncAbort.signal;

// Timeout helper for dashboard messaging.
function withTimeout(promise, ms, what) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(what + ' timed out after ' + ms + 'ms')), ms);
  });
  return Promise.race([promise, timeout]).then((v) => { clearTimeout(timer); return v; });
}

  let processed = 0;
  let total = 0;

  try {
    // Direct manual discovery: requires an active YouTube subscriptions tab.
    const api = globalThis.browser || globalThis.chrome;
    if (!api || !api.tabs || !api.runtime) {
      throw new Error('Browser tabs API unavailable');
    }

    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url) {
      throw new Error('No active tab found.');
    }

    // Require the user to be on YouTube's subscriptions page.
    if (!/^https:\/\/(www\.)?youtube\.com\/feed\/channels/i.test(tab.url)) {
      throw new Error("Open YouTube's subscriptions page first (https://www.youtube.com/feed/channels), then click Sync.");
    }

    // Signal that discovery is starting.
    els.syncStatusText.textContent = 'Discovering subscriptions…';
    console.log('[TubeNexus][diag] syncSubscriptionsFlow: sending mytube-discover-subscriptions to active tab ' + tab.id + ' (mode=' + mode + ')');

    const response = await withTimeout(
      new Promise((resolve, reject) => {
        api.tabs.sendMessage(tab.id, { type: 'mytube-discover-subscriptions' }, (result) => {
          const err = api.runtime && api.runtime.lastError;
          if (err) reject(new Error(err.message));
          else resolve(result);
        });
      }),
      10000,
      'active-tab discovery'
    );

    if (!response || response.error) {
      const msg = response && response.error ? response.error : 'No response from background sync controller';
      console.error('[TubeNexus][diag] syncSubscriptionsFlow: discovery failed', { mode, error: msg });
      throw new Error(msg);
    }

    console.log('[TubeNexus][diag] syncSubscriptionsFlow: discovery returned ' + (response.channels ? response.channels.length : 0) + ' channels');

    const channels = response.channels || [];
    total = channels.length;

    if (!channels.length) {
      await recordSyncTime();
      els.syncStatus.classList.remove('syncing');
      els.syncStatusText.textContent = 'No subscriptions found on this page.';
      els.btnSyncSubscriptions.disabled = false;
      if (els.btnCancelSync) els.btnCancelSync.hidden = true;
      if (els.syncMode) els.syncMode.disabled = false;
      state.syncAbort = null;
      setTimeout(() => { els.syncStatus.hidden = true; }, 2500);
      await renderSyncStatus();
      await reload();
      return;
    }

    // Persist through the shared storage API (groups, tags and settings preserved).
    const summary = await syncChannels(channels, {
      recordTime: true,
      mode,
      batchSize: 50,
      delayMs: 100,
      signal,
      onProgress: (processedCount, totalCount) => {
        processed = processedCount;
        total = totalCount;
        if (signal.aborted) return;
        els.syncStatusText.textContent = 'Synced ' + processed + ' of ' + total + ' channels…';
      }
    });

    if (signal.aborted) {
      els.syncStatus.classList.remove('syncing');
      els.syncStatusText.textContent = 'Sync cancelled.';
      els.btnSyncSubscriptions.disabled = false;
      if (els.btnCancelSync) els.btnCancelSync.hidden = true;
      if (els.syncMode) els.syncMode.disabled = false;
      state.syncAbort = null;
      setTimeout(() => { els.syncStatus.hidden = true; }, 2000);
      await renderSyncStatus();
      await reload();
      return;
    }

    els.syncStatus.classList.remove('syncing');
    els.syncStatusText.textContent = 'Synced ' + summary.upserted + ' new · ' +
      summary.updated + ' updated · ' + summary.skipped + ' unchanged' +
      (summary.cached ? ' · ' + summary.cached + ' cached' : '');
    setTimeout(() => { els.syncStatus.hidden = true; }, 3000);
    await renderSyncStatus();
    await reload();
    toast('Subscription sync complete');
  } catch (err) {
    els.syncStatus.classList.remove('syncing');
    els.syncStatusText.textContent = 'Sync failed: ' + (err.message || String(err));
    els.syncStatus.classList.add('error');
    setTimeout(() => { els.syncStatus.hidden = true; els.syncStatus.classList.remove('error'); }, 5000);
    toast('Sync failed: ' + (err.message || String(err)), 'error');
  } finally {
    els.btnSyncSubscriptions.disabled = false;
    if (els.btnCancelSync) els.btnCancelSync.hidden = true;
    if (els.syncMode) els.syncMode.disabled = false;
    state.syncAbort = null;
  }
}

async function cancelSyncFlow() {
  if (state.syncAbort) {
    state.syncAbort.abort();
  }
  // Abort any in-progress discovery across all tabs and the background temp-tab discovery.
  const api = globalThis.browser || globalThis.chrome;
  if (api && api.tabs && api.runtime) {
    console.log('[TubeNexus][diag] cancelSyncFlow: broadcasting abort to all tabs and background');
    try {
      const tabs = await api.tabs.query({});
      for (const tab of tabs || []) {
        if (tab && tab.id) {
          api.tabs.sendMessage(tab.id, { type: 'mytube-abort-discovery' }).catch(() => {});
        }
      }
    } catch (e) {
      console.error('[TubeNexus][diag] cancelSyncFlow: tab query failed', e && e.message);
    }
    api.runtime.sendMessage({ type: 'mytube-abort-discovery' }).catch(() => {});
  }
}

async function recordSyncTime() {
  try {
    await updateSettings({ lastSynced: Date.now() });
  } catch (e) {
    // best-effort
  }
}

/* ------------------------------------------------------------ backup & data center */

async function renderBackupOverview() {
  if (!state.data) return;
  const groups = state.data.groups;
  const channels = state.data.channels;
  const tags = state.data.tags;
  const watched = state.data.settings && state.data.settings.watchedVideoCount || 0;

  els.statGroups.textContent = Object.keys(groups).length;
  els.statChannels.textContent = Object.keys(channels).length;
  els.statTags.textContent = Object.keys(tags).length;

  if (els.backupGroups) els.backupGroups.textContent = Object.keys(groups).length;
  if (els.backupChannels) els.backupChannels.textContent = Object.keys(channels).length;
  if (els.backupTags) els.backupTags.textContent = Object.keys(tags).length;
}

async function refreshBackupStats() {
  try {
    const raw = await getAllStorage();
    const preview = Backup.importPreview(JSON.stringify(Backup.assembleBackup(raw)));
    els.backupGroups.textContent = preview.counts.groups;
    els.backupChannels.textContent = preview.counts.channels;
    els.backupTags.textContent = preview.counts.tags;
    els.backupWatched.textContent = preview.counts.watched;
    els.backupDeckColumns.textContent = preview.counts.deckColumns;
    els.backupQueue.textContent = preview.counts.queue;
    els.backupCommunity.textContent = preview.counts.community;
    els.backupAlerts.textContent = preview.counts.alerts;
  } catch (err) {
    toast('Backup stats failed: ' + err.message, 'error');
  }
}

async function createBackupFlow() {
  try {
    const raw = await getAllStorage();
    const json = Backup.exportJson(raw);
    const name = 'tubenexus-ai-' + new Date().toISOString().slice(0, 10) + '.json';
    downloadText(json, name);
    toast('Backup downloaded');
  } catch (err) {
    toast(err.message || 'Backup failed', 'error');
  }
}

async function applyAllImportFlow() {
  if (!state.pendingImport) return;
  const modeInput = document.querySelector('input[name="importMode"]:checked');
  const mode = modeInput ? modeInput.value : 'merge';
  if (mode === 'replace') {
    const ok = await confirmDialog(
      'Replace all local data?',
      'Your current groups, channels, watched history, deck layouts, alerts, and snapshots will be discarded and replaced with the file contents. This cannot be undone.',
      'Replace everything'
    );
    if (!ok) return;
  }
  try {
    await importAllData(state.pendingImport.json, mode);
    resetImportPanel();
    state.selection.clear();
    state.selectedGroupId = null;
    state.filterGroup = '';
    state.filterTag = '';
    await reload();
    toast(mode === 'replace' ? 'All data replaced' : 'All data merged');
  } catch (err) {
    els.importError.hidden = false;
    els.importError.textContent = err.message || 'Import failed';
  }
}

async function createSnapshotFlow() {
  try {
    const raw = await getAllStorage();
    const snap = Snapshot.createSnapshot(raw, Backup, { name: 'manual', auto: false });
    state.snapshotStore.add(snap);
    renderSnapshots();
    toast('Snapshot created');
  } catch (err) {
    toast(err.message || 'Snapshot failed', 'error');
  }
}

async function renderSnapshots() {
  if (!els.snapshotBody) return;
  const store = state.snapshotStore || Snapshot.emptyStore();
  const snaps = store.list ? store.list() : [];
  els.snapshotBody.textContent = '';
  els.snapshotEmpty.hidden = snaps.length > 0;
  for (const s of snaps) {
    const tr = document.createElement('tr');
    const when = new Date(s.createdAt).toLocaleString();
    tr.innerHTML =
      '<td>' + esc(s.name) + '</td>' +
      '<td>' + esc(when) + '</td>' +
      '<td>' + ((s.sizeBytes / 1024).toFixed(1)) + ' KB</td>' +
      '<td>' + s.keyCount + '</td>' +
      '<td>' + (s.auto ? 'Auto' : 'Manual') + '</td>' +
      '<td>' +
        '<button type="button" class="icon-btn subtle" data-act="snapshot-restore" data-id="' + esc(s.id) + '" title="Restore">Restore</button>' +
        '<button type="button" class="icon-btn subtle" data-act="snapshot-delete" data-id="' + esc(s.id) + '" title="Delete">Delete</button>' +
      '</td>';
    els.snapshotBody.appendChild(tr);
  }
}

async function storageUsageFlow() {
  try {
    const raw = await getAllStorage();
    const rows = [];
    let total = 0;
    for (const key of ALL_STORAGE_KEYS) {
      const v = raw[key];
      if (v === undefined) continue;
      const size = new TextEncoder().encode(JSON.stringify(v)).length;
      total += size;
      const itemCount = typeof v === 'object' && v !== null ? Object.keys(v).length : 1;
      rows.push({ key, size, itemCount });
    }
    if (els.storageBody) {
      els.storageBody.textContent = '';
      for (const r of rows) {
        const tr = document.createElement('tr');
        tr.innerHTML = '<td>' + esc(r.key) + '</td><td>' + (r.size / 1024).toFixed(1) + ' KB</td><td>' + r.itemCount + '</td>';
        els.storageBody.appendChild(tr);
      }
    }
    return total;
  } catch (err) {
    toast('Storage usage failed: ' + err.message, 'error');
  }
}

async function clearStorageFlow() {
  const ok = await confirmDialog(
    'Clear all local data?',
    'This deletes every group, channel, tag, watched video, deck layout, alert, snapshot, and setting stored locally by TubeNexus AI. This cannot be undone.',
    'Clear everything'
  );
  if (!ok) return;
  try {
    await localSetAll({});
    await initStorage();
    state.data = await loadData();
    state.snapshotStore = Snapshot.emptyStore();
    renderAll();
    renderSnapshots();
    toast('All local data cleared');
  } catch (err) {
    toast(err.message || 'Clear failed', 'error');
  }
}
async function manageChannelFlow(channelId) {
  const channel = state.data.channels[channelId];
  if (!channel) return;

  const rows = Core.flattenTree(Core.buildGroupTree(state.data.groups));
  const picked = new Set(channel.groups || []);

  const result = await openDialog({
    title: 'Groups for ' + channel.title,
    description: rows.length ? 'Tick every group this channel belongs to.' : 'Create a group first.',
    wide: true,
    confirmLabel: 'Save',
    renderBody(body) {
      body.appendChild(buildPickList(rows, picked));
    }
  });
  if (!result) return;

  try {
    await setChannelGroups(channelId, [...picked]);
    await reload();
    toast('Groups updated');
  } catch (err) {
    toast(err.message || 'Could not update groups', 'error');
  }
}

// Shared indented checkbox list used by every multi-select dialogs.
function buildPickList(rows, picked, onToggle) {
  const wrap = document.createElement('div');
  wrap.className = 'pick-list';

  for (const row of rows) {
    const label = document.createElement('label');
    label.className = 'pick-row';
    label.style.paddingLeft = (6 + row.depth * 16) + 'px';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = row.id;
    cb.checked = picked.has(row.id);
    cb.addEventListener('change', () => {
      if (cb.checked) picked.add(row.id); else picked.delete(row.id);
      if (onToggle) onToggle(row.id, cb.checked);
    });

    const span = document.createElement('span');
    span.textContent = row.label || row.name;

    label.appendChild(cb);
    label.appendChild(span);
    wrap.appendChild(label);
  }

  return wrap;
}

async function addChannelsToGroupFlow() {
  const groupId = state.selectedGroupId;
  const group = groupId ? state.data.groups[groupId] : null;
  if (!group) return;

  const channels = Object.values(state.data.channels).sort(sortByName);
  const already = new Set(group.channels || []);
  const picked = new Set();

  const result = await openDialog({
    title: 'Add channels to "' + group.name + '"',
    description: channels.length
      ? 'Tick the channels to place in this group. Channels already in the group are locked.'
      : 'No channels are stored yet. Add one from the Channels tab first.',
    wide: true,
    confirmLabel: 'Add',
    renderBody(body) {
      const wrap = document.createElement('div');
      wrap.className = 'pick-list';

      for (const channel of channels) {
        const label = document.createElement('label');
        label.className = 'pick-row';

        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.value = channel.id;
        cb.checked = already.has(channel.id);
        cb.disabled = already.has(channel.id);
        cb.addEventListener('change', () => {
          if (cb.checked) picked.add(channel.id); else picked.delete(channel.id);
        });

        const span = document.createElement('span');
        span.textContent = channel.title + (already.has(channel.id) ? ' (already in group)' : '');

        label.appendChild(cb);
        label.appendChild(span);
        wrap.appendChild(label);
      }

      body.appendChild(wrap);
    }
  });
  if (!result) return;

  try {
    await bulkAddToGroup([...picked], groupId);
    await reload();
    toast(picked.size ? 'Channels added to group' : 'No new channels selected');
  } catch (err) {
    toast(err.message || 'Could not add channels', 'error');
  }
}

/* ---------------------------------------------------------------- tags */

async function createTagFlow() {
  const result = await openDialog({
    title: 'New tag',
    fields: [
      { name: 'name', label: 'Tag name', required: true },
      { name: 'color', label: 'Colour', type: 'color', value: '#845EC2' }
    ],
    confirmLabel: 'Create'
  });
  if (!result) return;

  try {
    await createTag(result.name.trim(), result.color);
    await reload();
    toast('Tag created');
  } catch (err) {
    toast(err.message || 'Could not create tag', 'error');
  }
}

async function editTagFlow(tagId) {
  const tag = state.data.tags[tagId];
  if (!tag) return;

  const result = await openDialog({
    title: 'Edit tag',
    fields: [
      { name: 'name', label: 'Tag name', value: tag.name, required: true },
      { name: 'color', label: 'Colour', type: 'color', value: safeColor(tag.color) }
    ],
    confirmLabel: 'Save'
  });
  if (!result) return;

  try {
    await renameTag(tagId, result.name.trim());
    await mutate((data) => {
      if (data.tags[tagId]) data.tags[tagId].color = safeColor(result.color);
      return true;
    });
    await reload();
    toast('Tag updated');
  } catch (err) {
    toast(err.message || 'Could not update tag', 'error');
  }
}

async function deleteTagFlow(tagId) {
  const tag = state.data.tags[tagId];
  if (!tag) return;

  const ok = await confirmDialog(
    'Delete "' + tag.name + '"?',
    'The tag is removed from every channel. Channels themselves are kept.',
    'Delete tag'
  );
  if (!ok) return;

  try {
    await deleteTag(tagId);
    if (state.filterTag === tagId) state.filterTag = '';
    await reload();
    toast('Tag deleted');
  } catch (err) {
    toast(err.message || 'Could not delete tag', 'error');
  }
}

async function assignTagFlow(tagId) {
  const tag = state.data.tags[tagId];
  if (!tag) return;

  const channels = Object.values(state.data.channels).sort(sortByName);
  const picked = new Set((tag.channelIds || []).filter((id) => state.data.channels[id]));

  const result = await openDialog({
    title: 'Channels for "' + tag.name + '"',
    description: channels.length ? 'Tick the channels that should carry this tag.' : 'No channels are stored yet.',
    wide: true,
    confirmLabel: 'Save',
    renderBody(body) {
      const wrap = document.createElement('div');
      wrap.className = 'pick-list';

      for (const channel of channels) {
        const label = document.createElement('label');
        label.className = 'pick-row';

        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.value = channel.id;
        cb.checked = picked.has(channel.id);
        cb.addEventListener('change', () => {
          if (cb.checked) picked.add(channel.id); else picked.delete(channel.id);
        });

        const span = document.createElement('span');
        span.textContent = channel.title;

        label.appendChild(cb);
        label.appendChild(span);
        wrap.appendChild(label);
      }

      body.appendChild(wrap);
    }
  });
  if (!result) return;

  try {
    await mutate((data) => {
      const target = data.tags[tagId];
      if (!target) return false;
      const ids = [...picked];
      target.channelIds = ids;
      for (const channel of Object.values(data.channels)) {
        const should = ids.includes(channel.id);
        const has = channel.tags.includes(tagId);
        if (should && !has) channel.tags.push(tagId);
        if (!should && has) channel.tags = channel.tags.filter((id) => id !== tagId);
      }
      return true;
    });
    await reload();
    toast('Tag updated');
  } catch (err) {
    toast(err.message || 'Could not update tag', 'error');
  }
}

/* -------------------------------------------------------------- backup */

function downloadText(text, filename) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportFlow() {
  try {
    const json = await exportData();
    downloadText(json, 'tubenexus-ai-' + new Date().toISOString().slice(0, 10) + '.json');
    toast('Backup downloaded');
  } catch (err) {
    toast(err.message || 'Export failed', 'error');
  }
}

function resetImportPanel() {
  state.pendingImport = null;
  els.importPanel.hidden = true;
  els.importError.hidden = true;
  els.importError.textContent = '';
  els.importFile.value = '';
  els.importCounts.textContent = '';
  els.importFileName.textContent = '';
}

function readImportFile(file) {
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    const text = String(reader.result || '');
    try {
      const preview = Core.importPreview(text);
      state.pendingImport = { json: text, name: file.name };
      els.importPanel.hidden = false;
      els.importError.hidden = true;

      els.importFileName.textContent = file.name +
        ' (' + Math.max(1, Math.round(file.size / 1024)) + ' KB)';

      els.importCounts.innerHTML =
        '<li><strong>' + preview.counts.groups + '</strong> groups</li>' +
        '<li><strong>' + preview.counts.channels + '</strong> channels</li>' +
        '<li><strong>' + preview.counts.tags + '</strong> tags</li>' +
        '<li><strong>' + preview.counts.playlists + '</strong> playlists</li>';
    } catch (err) {
      state.pendingImport = null;
      els.importPanel.hidden = true;
      els.importError.hidden = false;
      els.importError.textContent = err.message || 'That file could not be read';
    }
  };
  reader.onerror = () => {
    els.importError.hidden = false;
    els.importError.textContent = 'Could not read the selected file';
  };
  reader.readAsText(file);
}

async function applyImportFlow() {
  if (!state.pendingImport) return;

  const modeInput = document.querySelector('input[name="importMode"]:checked');
  const mode = modeInput ? modeInput.value : 'merge';

  if (mode === 'replace') {
    const ok = await confirmDialog(
      'Replace all local data?',
      'Your current groups, channels and tags are discarded and replaced with the file contents. This cannot be undone.',
      'Replace everything'
    );
    if (!ok) return;
  }

  try {
    await importData(state.pendingImport.json, mode);
    resetImportPanel();
    state.selection.clear();
    state.selectedGroupId = null;
    state.filterGroup = '';
    state.filterTag = '';
    await reload();
    toast(mode === 'replace' ? 'Data replaced' : 'Backup merged');
  } catch (err) {
    els.importError.hidden = false;
    els.importError.textContent = err.message || 'Import failed';
  }
}

/* ---------------------------------------------------------------- bulk */

async function bulkGroupFlow(add) {
  const groupId = els.bulkGroupSelect.value;
  if (!groupId) { toast('Choose a group first', 'error'); return; }

  const ids = [...state.selection];
  if (!ids.length) return;

  try {
    const count = add ? await bulkAddToGroup(ids, groupId) : await bulkRemoveFromGroup(ids, groupId);
    await reload();
    toast((add ? 'Added ' : 'Removed ') + count + (count === 1 ? ' channel' : ' channels'));
  } catch (err) {
    toast(err.message || 'Bulk update failed', 'error');
  }
}

async function bulkTagFlow() {
  const tagId = els.bulkTagSelect.value;
  if (!tagId) { toast('Choose a tag first', 'error'); return; }

  const ids = [...state.selection];
  if (!ids.length) return;

  try {
    const count = await bulkAddTag(ids, tagId);
    await reload();
    toast('Tagged ' + count + (count === 1 ? ' channel' : ' channels'));
  } catch (err) {
    toast(err.message || 'Bulk tagging failed', 'error');
  }
}

/* ------------------------------------------------------------ ai intelligence center */

function loadAISettings() {
  const raw = state.data.settings.ai || {};
  state.aiSettings = Object.assign({ provider: 'gemini', model: '', apiKey: '', lang: 'en', batchSize: 25, instructions: '' }, raw);
  state.aiConsentGiven = Boolean(state.data.settings.aiConsent);
  if (els.aiApiKey) els.aiApiKey.value = state.aiSettings.apiKey || '';
  if (els.aiModel) els.aiModel.value = state.aiSettings.model || '';
  if (els.aiLang) els.aiLang.value = state.aiSettings.lang || 'en';
  if (els.aiBatchSize) els.aiBatchSize.value = String(state.aiSettings.batchSize || 25);
  if (els.aiInstructions) els.aiInstructions.value = state.aiSettings.instructions || '';
  if (els.aiConsent) els.aiConsent.checked = state.aiConsentGiven;
  updateAIControls();
}

async function saveAISettings() {
  const patch = { ai: state.aiSettings, aiConsent: state.aiConsentGiven };
  await updateSettings(patch);
}

function updateAIControls() {
  const hasKey = Boolean(state.aiSettings.apiKey && state.aiSettings.apiKey.trim());
  const consent = state.aiConsentGiven;
  if (els.btnAutoCategorize) els.btnAutoCategorize.disabled = !(hasKey && consent);
  if (els.btnTestConnection) els.btnTestConnection.disabled = !hasKey;
  if (els.aiHint) {
    els.aiHint.hidden = !(hasKey || state.aiSettings.apiKey);
    if (els.aiStatusText) els.aiStatusText.textContent = hasKey ? 'Key configured locally' : 'No API key configured';
  }
}

async function renderAI() {
  const container = els.aiPreviewList;
  if (!container) return;
  container.textContent = '';
  if (els.aiPendingCount) {
    const uncatCount = state.data ? Object.values(state.data.channels).filter((c) => !c.aiCategorized && !(c.tags || []).length).length : 0;
    els.aiPendingCount.textContent = String(state.aiSuggestions.length || uncatCount);
  }
  if (els.aiApproveActions) els.aiApproveActions.hidden = state.aiSuggestions.length === 0;

  for (const s of state.aiSuggestions) {
    const card = document.createElement('div');
    card.className = 'ai-card';
    const categories = (s.categories || []).map((c) => '<span class="chip ai-chip">' + esc(c) + '</span>').join(' ');
    const tags = (s.tags || []).map((t) => '<span class="chip ai-chip" style="background:' + esc(t.color || '#845EC2') + '22;color:' + esc(t.color || '#845EC2') + '">' + esc(t.name) + '</span>').join(' ');
    const groups = (s.groups || []).map((g) => '<span class="chip ai-chip">' + esc(g) + '</span>').join(' ');
    card.innerHTML =
      '<div class="ai-card-head">' +
        '<input type="checkbox" data-ai-id="' + esc(s.channelId) + '" checked>' +
        '<div class="ai-card-info"><strong>' + esc(s.title) + '</strong><span class="ai-sub">' + esc(s.handle || s.id) + '</span></div>' +
      '</div>' +
      '<div class="ai-card-meta">' +
        '<div><span class="ai-label">Categories</span><div class="ai-chips">' + categories + '</div></div>' +
        '<div><span class="ai-label">Smart tags</span><div class="ai-chips">' + tags + '</div></div>' +
        '<div><span class="ai-label">Suggested groups</span><div class="ai-chips">' + groups + '</div></div>' +
      '</div>';
    container.appendChild(card);
  }

  if (els.aiCacheCount) els.aiCacheCount.textContent = String(state.aiUsage.cached);
  if (els.aiCategorizedCount) els.aiCategorizedCount.textContent = String(state.aiUsage.categorized);
  if (els.aiFallbackCount) els.aiFallbackCount.textContent = String(state.aiUsage.fallback);
}

async function runAICategorization() {
  if (!state.aiSettings.apiKey || !state.aiConsentGiven) return;
  if (!state.data || !state.data.channels) return;

  const channels = Object.values(state.data.channels);
  const batchSize = Math.max(1, Number(state.aiSettings.batchSize || 25));
  const lang = state.aiSettings.lang || 'en';
  const instructions = state.aiSettings.instructions || '';
  const abort = new AbortController();
  state.aiAbort = abort;

  if (els.aiProgress) els.aiProgress.hidden = false;
  if (els.aiProgressText) els.aiProgressText.textContent = 'Loading models…';
  if (els.btnCancelAI) els.btnCancelAI.hidden = false;

  try {
    const models = await fetchGeminiModels(state.aiSettings.apiKey, { signal: abort.signal });
    if (!state.aiSettings.model || !models.some((m) => m.id === state.aiSettings.model)) {
      state.aiSettings.model = models[0].id;
      await saveAISettings();
    }
    if (els.aiModel) {
      els.aiModel.textContent = '';
      for (const m of models) {
        const o = document.createElement('option');
        o.value = m.id;
        o.textContent = m.name;
        els.aiModel.appendChild(o);
      }
      els.aiModel.value = state.aiSettings.model;
    }

    const res = await categorizeChannelsBatch({
      channels,
      apiKey: state.aiSettings.apiKey,
      model: state.aiSettings.model,
      lang,
      instructions,
      batchSize,
      signal: abort.signal,
      fallbackOnError: true,
      onProgress(processed) {
        if (els.aiProgressText) {
          els.aiProgressText.textContent = 'Categorized ' + processed + ' channel' + (processed !== 1 ? 's' : '');
        }
      }
    });

    state.aiUsage.cached += res.usage.cached;
    state.aiUsage.categorized += res.usage.categorized;
    state.aiUsage.fallback += res.usage.fallback;
    state.aiSuggestions = res.suggestions;
    renderAI();
    toast(res.aborted ? 'Categorization cancelled' : 'Categorization complete — review and approve suggestions');
  } catch (err) {
    toast(err.message || 'Categorization failed', 'error');
  } finally {
    state.aiAbort = null;
    if (els.aiProgress) els.aiProgress.hidden = true;
    if (els.btnCancelAI) els.btnCancelAI.hidden = true;
  }
}

async function applyAIApprovals() {
  const checkboxes = els.aiPreviewList.querySelectorAll('input[type="checkbox"]:checked');
  if (!checkboxes.length) return;
  const ids = Array.from(checkboxes).map((cb) => cb.dataset.aiId);
  const suggestions = state.aiSuggestions;
  const applied = await mutate((d) => applyApprovedSuggestions(d, suggestions, ids, {
    lang: state.aiSettings.lang,
    instructions: state.aiSettings.instructions,
    applyGroups: Boolean(els.aiApplyGroups && els.aiApplyGroups.checked)
  }));
  state.aiSuggestions = state.aiSuggestions.filter((s) => !ids.includes(s.channelId));
  await reload();
  renderAI();
  toast('Applied ' + applied + ' classification' + (applied !== 1 ? 's' : ''));
}

/* ------------------------------------------------------------ deep link */

function applyHashTarget() {

/* ------------------------------------------------------------ deep link */

function applyHashTarget() {
  const target = Core.parseHashTarget(location.hash);
  if (!target.groupId || !state.data.groups[target.groupId]) return;

  state.selectedGroupId = target.groupId;
  state.expanded.add(target.groupId);

  let parent = state.data.groups[target.groupId].parentId;
  while (parent && state.data.groups[parent]) {
    state.expanded.add(parent);
    parent = state.data.groups[parent].parentId;
  }

  setView('groups');
  renderTree();
  renderPane();
}

/* --------------------------------------------------------------- theme */

function applyTheme(dark) {
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  els.themeLabel.textContent = dark ? 'Light theme' : 'Dark theme';
}

/* -------------------------------------------------------------- wiring */

function wireEvents() {
  // Capture nav items now that DOM is ready (module top-level capture runs before body parses).
  els.navItems = [].slice.call(document.querySelectorAll('.nav-item[data-view]'));
  for (const item of els.navItems) {
    item.addEventListener('click', () => setView(item.dataset.view));
  }

  els.btnCollapse.addEventListener('click', () => {
    els.app.classList.add('collapsed');
    els.btnExpand.focus();
  });
  els.btnExpand.addEventListener('click', () => {
    els.app.classList.remove('collapsed');
  });

  els.btnTheme.addEventListener('click', () => {
    const dark = document.documentElement.getAttribute('data-theme') !== 'dark';
    applyTheme(dark);
    updateSettings({ darkMode: dark }).catch(() => {});
  });

  // Global search
  let searchTimer = null;
  els.search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.query = els.search.value.trim().toLowerCase();
      renderTree();
      renderChannels();
    }, 120);
  });

  // Groups
  els.btnNewGroup.addEventListener('click', () => createGroupFlow(null));

  els.tree.addEventListener('click', async (event) => {
    const toggle = event.target.closest('[data-toggle]');
    if (toggle) {
      const id = toggle.dataset.toggle;
      if (state.expanded.has(id)) state.expanded.delete(id); else state.expanded.add(id);
      renderTree();
      return;
    }

    const action = event.target.closest('[data-act]');
    if (action) {
      event.stopPropagation();
      const id = action.dataset.id;
      if (action.dataset.act === 'icon') await openIconStudioFlow(id);
      else if (action.dataset.act === 'rename') await renameGroupFlow(id);
      else if (action.dataset.act === 'delete') await deleteGroupFlow(id);
      else if (action.dataset.act === 'add-sub') await createGroupFlow(id);
      return;
    }

    const row = event.target.closest('.tree-row');
    if (row) {
      state.selectedGroupId = row.dataset.groupId;
      renderTree();
      renderPane();
    }
  });

  // Tree drag and drop
  els.tree.addEventListener('dragstart', (event) => {
    const row = event.target.closest('.tree-row');
    if (!row) return;
    event.dataTransfer.setData('text/plain', row.dataset.groupId);
    event.dataTransfer.effectAllowed = 'move';
    row.classList.add('dragging');
  });

  els.tree.addEventListener('dragend', () => {
    for (const el of els.tree.querySelectorAll('.dragging, .drop-into, .active')) {
      el.classList.remove('dragging', 'drop-into', 'active');
    }
  });

  els.tree.addEventListener('dragover', (event) => {
    const row = event.target.closest('.tree-row');
    const root = event.target.closest('.root-drop');
    if (!row && !root) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (row) row.classList.add('drop-into');
    if (root) root.classList.add('active');
  });

  els.tree.addEventListener('dragleave', (event) => {
    const row = event.target.closest('.tree-row');
    const root = event.target.closest('.root-drop');
    if (row) row.classList.remove('drop-into');
    if (root) root.classList.remove('active');
  });

  els.tree.addEventListener('drop', async (event) => {
    const row = event.target.closest('.tree-row');
    const root = event.target.closest('.root-drop');
    if (!row && !root) return;
    event.preventDefault();

    const draggedId = event.dataTransfer.getData('text/plain');
    for (const el of els.tree.querySelectorAll('.drop-into, .active')) {
      el.classList.remove('drop-into', 'active');
    }
    if (draggedId) await moveGroupFlow(draggedId, row ? row.dataset.groupId : null);
  });

  // Group pane
  if (els.btnGroupIcon) {
    els.btnGroupIcon.addEventListener('click', () => {
      if (state.selectedGroupId) openIconStudioFlow(state.selectedGroupId);
    });
  }
  els.btnGroupRename.addEventListener('click', () => {
    if (state.selectedGroupId) renameGroupFlow(state.selectedGroupId);
  });
  els.btnGroupSub.addEventListener('click', () => {
    if (state.selectedGroupId) createGroupFlow(state.selectedGroupId);
  });
  els.btnGroupDelete.addEventListener('click', () => {
    if (state.selectedGroupId) deleteGroupFlow(state.selectedGroupId);
  });
  els.btnGroupAddChannels.addEventListener('click', addChannelsToGroupFlow);

  els.paneChannels.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-act="remove-from-group"]');
    if (!button || !state.selectedGroupId) return;
    try {
      await bulkRemoveFromGroup([button.dataset.id], state.selectedGroupId);
      await reload();
      toast('Removed from group');
    } catch (err) {
      toast(err.message || 'Could not remove channel', 'error');
    }
  });

  // Channel filters
  els.filterGroup.addEventListener('change', () => {
    state.filterGroup = els.filterGroup.value;
    renderChannels();
  });
  els.filterTag.addEventListener('change', () => {
    state.filterTag = els.filterTag.value;
    renderChannels();
  });
  els.sortChannels.addEventListener('change', () => {
    state.sort = els.sortChannels.value;
    renderChannels();
  });
  els.btnClearFilters.addEventListener('click', () => {
    state.filterGroup = '';
    state.filterTag = '';
    state.filterGroups.clear();
    state.excludeGroups.clear();
    state.filterTags.clear();
    state.excludeTags.clear();
    state.filterStatuses.clear();
    state.groupMode = 'any';
    state.tagMode = 'any';
    state.unassignedOnly = false;
    state.uncategorizedOnly = false;
    state.chipQuery = '';
    state.sort = 'name';
    state.query = '';
    els.search.value = '';
    els.filterGroup.value = '';
    els.filterTag.value = '';
    els.sortChannels.value = 'name';
    if (els.smartChipSearch) els.smartChipSearch.value = '';
    if (els.savedFiltersSelect) els.savedFiltersSelect.value = '';
    if (els.btnDeleteSavedFilter) els.btnDeleteSavedFilter.hidden = true;
    renderTree();
    renderSmartFilters();
    renderChannels();
  });

  if (els.btnToggleUnassigned) {
    els.btnToggleUnassigned.addEventListener('click', () => {
      state.unassignedOnly = !state.unassignedOnly;
      renderSmartFilters();
      renderChannels();
    });
  }
  if (els.btnToggleUncategorized) {
    els.btnToggleUncategorized.addEventListener('click', () => {
      state.uncategorizedOnly = !state.uncategorizedOnly;
      renderSmartFilters();
      renderChannels();
    });
  }
  if (els.filterGroupMode) {
    els.filterGroupMode.addEventListener('change', () => {
      state.groupMode = els.filterGroupMode.value === 'all' ? 'all' : 'any';
      renderChannels();
    });
  }
  if (els.filterTagMode) {
    els.filterTagMode.addEventListener('change', () => {
      state.tagMode = els.filterTagMode.value === 'all' ? 'all' : 'any';
      renderChannels();
    });
  }
  if (els.smartChipSearch) {
    els.smartChipSearch.addEventListener('input', () => {
      state.chipQuery = els.smartChipSearch.value;
      renderSmartFilters();
    });
  }
  if (els.radarStatusChips) {
    els.radarStatusChips.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-radar-status]');
      if (!btn) return;
      const id = btn.dataset.radarStatus;
      if (state.filterStatuses.has(id)) state.filterStatuses.delete(id);
      else state.filterStatuses.add(id);
      renderSmartFilters();
      renderChannels();
    });
  }
  if (els.smartChipPicker) {
    els.smartChipPicker.addEventListener('click', (event) => {
      const notBtn = event.target.closest('[data-chip-not]');
      if (notBtn) {
        event.stopPropagation();
        const [kind, id] = notBtn.dataset.chipNot.split(':');
        const incSet = kind === 'group' ? state.filterGroups : state.filterTags;
        const excSet = kind === 'group' ? state.excludeGroups : state.excludeTags;
        incSet.delete(id);
        if (excSet.has(id)) excSet.delete(id); else excSet.add(id);
        renderSmartFilters();
        renderChannels();
        return;
      }
      const chip = event.target.closest('[data-chip-id]');
      if (!chip) return;
      const kind = chip.dataset.chipKind;
      const id = chip.dataset.chipId;
      const incSet = kind === 'group' ? state.filterGroups : state.filterTags;
      const excSet = kind === 'group' ? state.excludeGroups : state.excludeTags;
      if (event.shiftKey) {
        incSet.delete(id);
        if (excSet.has(id)) excSet.delete(id); else excSet.add(id);
      } else {
        excSet.delete(id);
        if (incSet.has(id)) incSet.delete(id); else incSet.add(id);
      }
      renderSmartFilters();
      renderChannels();
    });
  }
  if (els.activeFilterChips) {
    els.activeFilterChips.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-remove-active]');
      if (!btn) return;
      const [kind, mode, id] = btn.dataset.removeActive.split(':');
      if (kind === 'group') (mode === 'not' ? state.excludeGroups : state.filterGroups).delete(id);
      else if (kind === 'tag') (mode === 'not' ? state.excludeTags : state.filterTags).delete(id);
      else if (kind === 'status') state.filterStatuses.delete(id);
      else if (kind === 'flag' && id === 'unassigned') state.unassignedOnly = false;
      else if (kind === 'flag' && id === 'uncategorized') state.uncategorizedOnly = false;
      renderSmartFilters();
      renderChannels();
    });
  }
  if (els.btnSaveFilter) {
    els.btnSaveFilter.addEventListener('click', async () => {
      const res = await openDialog({
        title: 'Save smart filter',
        fields: [{ name: 'name', label: 'Filter name', required: true, placeholder: 'e.g. Active AI Channels' }],
        confirmLabel: 'Save'
      });
      if (!res) return;
      const entry = {
        id: Core.uid('sf'),
        name: res.name.trim(),
        filter: {
          groupIds: [...state.filterGroups],
          excludeGroupIds: [...state.excludeGroups],
          tagIds: [...state.filterTags],
          excludeTagIds: [...state.excludeTags],
          groupMode: state.groupMode,
          tagMode: state.tagMode,
          unassignedOnly: state.unassignedOnly,
          uncategorizedOnly: state.uncategorizedOnly,
          statusIds: [...state.filterStatuses],
          sort: state.sort
        }
      };
      const existing = Array.isArray(state.data.settings && state.data.settings.savedFilters) ? state.data.settings.savedFilters : [];
      await updateSettings({ savedFilters: [...existing, entry] });
      await reload();
      if (els.savedFiltersSelect) els.savedFiltersSelect.value = entry.id;
      if (els.btnDeleteSavedFilter) els.btnDeleteSavedFilter.hidden = false;
      toast('Smart filter saved');
    });
  }
  if (els.savedFiltersSelect) {
    els.savedFiltersSelect.addEventListener('change', () => {
      const id = els.savedFiltersSelect.value;
      if (els.btnDeleteSavedFilter) els.btnDeleteSavedFilter.hidden = !id;
      const saved = Array.isArray(state.data.settings && state.data.settings.savedFilters) ? state.data.settings.savedFilters : [];
      const found = saved.find((s) => s.id === id);
      if (!found || !found.filter) return;
      const f = found.filter;
      state.filterGroups = new Set(f.groupIds || []);
      state.excludeGroups = new Set(f.excludeGroupIds || []);
      state.filterTags = new Set(f.tagIds || []);
      state.excludeTags = new Set(f.excludeTagIds || []);
      state.groupMode = f.groupMode === 'all' ? 'all' : 'any';
      state.tagMode = f.tagMode === 'all' ? 'all' : 'any';
      state.unassignedOnly = Boolean(f.unassignedOnly);
      state.uncategorizedOnly = Boolean(f.uncategorizedOnly);
      state.filterStatuses = new Set(f.statusIds || []);
      state.sort = f.sort || 'name';
      els.sortChannels.value = state.sort;
      renderSmartFilters();
      renderChannels();
    });
  }
  if (els.btnDeleteSavedFilter) {
    els.btnDeleteSavedFilter.addEventListener('click', async () => {
      const id = els.savedFiltersSelect && els.savedFiltersSelect.value;
      if (!id) return;
      const existing = Array.isArray(state.data.settings && state.data.settings.savedFilters) ? state.data.settings.savedFilters : [];
      await updateSettings({ savedFilters: existing.filter((s) => s.id !== id) });
      if (els.savedFiltersSelect) els.savedFiltersSelect.value = '';
      els.btnDeleteSavedFilter.hidden = true;
      await reload();
      toast('Saved filter deleted');
    });
  }
  if (els.btnConfigureRadar) {
    els.btnConfigureRadar.addEventListener('click', async () => {
      const cfg = Core.normalizeRadarConfig(state.data.settings && state.data.settings.radar);
      const res = await openDialog({
        title: 'Configure Channel Radar',
        description: 'Customize activity thresholds (days since last upload) and status labels/colors. Channels without verified activity remain Unknown.',
        wide: true,
        fields: [
          { name: 'activeDays', label: 'Active threshold (days)', value: String(cfg.activeDays), required: true },
          { name: 'quietDays', label: 'Quiet threshold (days)', value: String(cfg.quietDays), required: true },
          { name: 'activeLabel', label: 'Active label', value: cfg.statuses.active.label, required: true },
          { name: 'activeColor', label: 'Active color', type: 'color', value: cfg.statuses.active.color },
          { name: 'quietLabel', label: 'Quiet label', value: cfg.statuses.quiet.label, required: true },
          { name: 'quietColor', label: 'Quiet color', type: 'color', value: cfg.statuses.quiet.color },
          { name: 'inactiveLabel', label: 'Inactive label', value: cfg.statuses.inactive.label, required: true },
          { name: 'inactiveColor', label: 'Inactive color', type: 'color', value: cfg.statuses.inactive.color },
          { name: 'unknownLabel', label: 'Unknown label', value: cfg.statuses.unknown.label, required: true },
          { name: 'unknownColor', label: 'Unknown color', type: 'color', value: cfg.statuses.unknown.color }
        ],
        confirmLabel: 'Save',
        collect(values) {
          const a = Number(values.activeDays);
          const q = Number(values.quietDays);
          if (!Number.isFinite(a) || a < 1) return 'Active threshold must be >= 1 day';
          if (!Number.isFinite(q) || q <= a) return 'Quiet threshold must be greater than Active threshold';
          return null;
        }
      });
      if (!res) return;
      const next = Core.normalizeRadarConfig({
        activeDays: Number(res.activeDays),
        quietDays: Number(res.quietDays),
        statuses: {
          active: { label: res.activeLabel.trim(), color: res.activeColor },
          quiet: { label: res.quietLabel.trim(), color: res.quietColor },
          inactive: { label: res.inactiveLabel.trim(), color: res.inactiveColor },
          unknown: { label: res.unknownLabel.trim(), color: res.unknownColor }
        }
      });
      await updateSettings({ radar: next });
      await reload();
      toast('Channel Radar updated');
    });
  }
  if (els.btnRefreshRadar) {
    els.btnRefreshRadar.addEventListener('click', async () => {
      const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
      const now = Date.now();
      const candidates = Object.values(state.data.channels).filter((c) =>
        /^UC[\w-]+$/.test(c.id) && (!c.lastFetched || (now - c.lastFetched) > CACHE_TTL_MS || !c.lastPublishedAt)
      );
      if (!candidates.length) {
        toast('Channel Radar cache is up to date');
        return;
      }
      els.btnRefreshRadar.disabled = true;
      let updated = 0;
      for (const ch of candidates.slice(0, 50)) {
        try {
          const res = await fetch('https://www.youtube.com/feeds/videos.xml?channel_id=' + encodeURIComponent(ch.id));
          if (!res.ok) continue;
          const xml = await res.text();
          const m = xml.match(/<entry>[\s\S]*?<(?:published|updated)>([^<]+)<\/(?:published|updated)>/i);
          const ts = m ? Date.parse(m[1]) : NaN;
          if (Number.isFinite(ts)) {
            await mutate((d) => {
              if (d.channels[ch.id]) {
                d.channels[ch.id].lastPublishedAt = ts;
                d.channels[ch.id].lastFetched = Date.now();
              }
              return true;
            });
            updated++;
          }
        } catch (e) {
          // Leave Unknown if unavailable; never fabricate activity data.
        }
      }
      els.btnRefreshRadar.disabled = false;
      await reload();
      toast('Channel Radar refreshed (' + updated + ' updated)');
    });
  }
  if (els.btnFilterUncategorized) {
    els.btnFilterUncategorized.addEventListener('click', () => {
      state.uncategorizedOnly = true;
      setView('channels');
      renderSmartFilters();
      renderChannels();
    });
  }

  els.btnAddChannel.addEventListener('click', addChannelFlow);
  els.btnSyncSubscriptions.addEventListener('click', syncSubscriptionsFlow);
  if (els.btnCancelSync) els.btnCancelSync.addEventListener('click', cancelSyncFlow);

  if (els.btnOpenSubscriptions) {
    els.btnOpenSubscriptions.addEventListener('click', async () => {
      const api = globalThis.browser || globalThis.chrome;
      if (!api || !api.tabs) {
        toast('Browser tabs API unavailable', 'error');
        return;
      }
      try {
        await api.tabs.create({ url: 'https://www.youtube.com/feed/channels', active: true });
      } catch (err) {
        toast('Could not open subscriptions page: ' + (err && err.message ? err.message : String(err)), 'error');
      }
    });
  }

  // Table selection and row actions
  els.channelsBody.addEventListener('change', (event) => {
    const cb = event.target.closest('[data-check]');
    if (!cb) return;
    if (cb.checked) state.selection.add(cb.dataset.check);
    else state.selection.delete(cb.dataset.check);
    renderChannels();
  });

  els.channelsBody.addEventListener('click', async (event) => {
    const radarBtn = event.target.closest('[data-act="set-radar"]');
    if (radarBtn) {
      const ch = state.data.channels[radarBtn.dataset.id];
      if (!ch) return;
      const cfg = Core.normalizeRadarConfig(state.data.settings && state.data.settings.radar);
      const res = await openDialog({
        title: 'Channel Radar override for ' + ch.title,
        fields: [{
          name: 'statusOverride',
          label: 'Status',
          type: 'select',
          value: ch.statusOverride || '',
          options: [
            { value: '', label: 'Auto (from verified activity)' },
            { value: 'active', label: cfg.statuses.active.icon + ' ' + cfg.statuses.active.label },
            { value: 'quiet', label: cfg.statuses.quiet.icon + ' ' + cfg.statuses.quiet.label },
            { value: 'inactive', label: cfg.statuses.inactive.icon + ' ' + cfg.statuses.inactive.label },
            { value: 'unknown', label: cfg.statuses.unknown.icon + ' ' + cfg.statuses.unknown.label }
          ]
        }],
        confirmLabel: 'Save'
      });
      if (!res) return;
      await mutate((d) => {
        if (d.channels[ch.id]) d.channels[ch.id].statusOverride = res.statusOverride || '';
        return true;
      });
      await reload();
      toast('Channel status updated');
      return;
    }
    const action = event.target.closest('[data-act="edit-channel"]');
    if (action) manageChannelFlow(action.dataset.id);
  });

  els.chkAll.addEventListener('change', () => {
    const list = currentList();
    if (els.chkAll.checked) for (const channel of list) state.selection.add(channel.id);
    else state.selection.clear();
    renderChannels();
  });

  // Bulk bar
  els.btnBulkAddGroup.addEventListener('click', () => bulkGroupFlow(true));
  els.btnBulkRemoveGroup.addEventListener('click', () => bulkGroupFlow(false));
  els.btnBulkAddTag.addEventListener('click', bulkTagFlow);
  els.btnBulkClear.addEventListener('click', () => {
    state.selection.clear();
    renderChannels();
  });

  // Tags
  els.btnNewTag.addEventListener('click', createTagFlow);

  els.tagList.addEventListener('click', async (event) => {
    const action = event.target.closest('[data-act]');
    if (!action) return;

    const tagId = action.dataset.tag;
    if (action.dataset.act === 'edit' || action.dataset.act === 'rename-tag') await editTagFlow(tagId);
    else if (action.dataset.act === 'delete-tag') await deleteTagFlow(tagId);
    else if (action.dataset.act === 'assign-tag') await assignTagFlow(tagId);
    else if (action.dataset.act === 'untag') {
      const channelId = action.dataset.id;
      try {
        await mutate((data) => {
          const tag = data.tags[tagId];
          const channel = data.channels[channelId];
          if (tag) tag.channelIds = tag.channelIds.filter((id) => id !== channelId);
          if (channel) channel.tags = channel.tags.filter((id) => id !== tagId);
          return true;
        });
        await reload();
        toast('Tag removed');
      } catch (err) {
        toast(err.message || 'Could not remove tag', 'error');
      }
    }
  });

  // Backup
  els.btnExport.addEventListener('click', exportFlow);
  els.btnCreateBackup.addEventListener('click', createBackupFlow);
  els.btnRefreshBackupStats.addEventListener('click', refreshBackupStats);
  els.importFile.addEventListener('change', () => {
    readImportFile(els.importFile.files && els.importFile.files[0]);
  });
  els.btnApplyImport.addEventListener('click', applyAllImportFlow);
  els.btnCancelImport.addEventListener('click', resetImportPanel);
  els.btnCreateSnapshot.addEventListener('click', createSnapshotFlow);
  els.snapshotBody.addEventListener('click', async (event) => {
    const action = event.target.closest('[data-act="snapshot-restore"],[data-act="snapshot-delete"]');
    if (!action) return;
    const id = action.dataset.id;
    const store = state.snapshotStore || Snapshot.emptyStore();
    const snap = store.get(id);
    if (!snap) return;
    if (action.dataset.act === 'snapshot-delete') {
      const ok = await confirmDialog('Delete snapshot "' + snap.name + '"?', 'This cannot be undone.', 'Delete');
      if (!ok) return;
      store.remove(id);
      renderSnapshots();
      toast('Snapshot deleted');
      return;
    }
    const modeInput = document.querySelector('input[name="importMode"]:checked');
    const mode = modeInput ? modeInput.value : 'replace';
    const currentRaw = await getAllStorage();
    try {
      const next = Snapshot.applySnapshot(snap, mode, currentRaw, Backup);
      await setAllStorage(next);
      state.data = await loadData();
      await reload();
      renderSnapshots();
      toast('Snapshot restored (' + mode + ')');
    } catch (err) {
      toast(err.message || 'Restore failed', 'error');
    }
  });
  if (els.chkAutoSnapshot) {
    els.chkAutoSnapshot.addEventListener('change', () => {
      const s = state.snapshotStore || Snapshot.emptyStore();
      s.updateSettings({ autoSnapshots: els.chkAutoSnapshot.checked });
    });
  }
  if (els.autoFrequency) {
    els.autoFrequency.addEventListener('change', () => {
      const mins = Number(els.autoFrequency.value || 60);
      if (els.autoFreqDisplay) els.autoFreqDisplay.textContent = String(mins);
      const s = state.snapshotStore || Snapshot.emptyStore();
      s.updateSettings({ frequencyMinutes: mins });
    });
  }
  if (els.retentionCount) {
    els.retentionCount.addEventListener('change', () => {
      const n = Number(els.retentionCount.value || 10);
      if (els.retentionDisplay) els.retentionDisplay.textContent = String(n);
      const s = state.snapshotStore || Snapshot.emptyStore();
      s.updateSettings({ retentionCount: n });
      s.applyRetention();
      renderSnapshots();
    });
  }
  els.btnClearStorage.addEventListener('click', clearStorageFlow);

  els.fileDrop.addEventListener('dragover', (event) => {
    event.preventDefault();
    els.fileDrop.classList.add('dragover');
  });
  els.fileDrop.addEventListener('dragleave', () => els.fileDrop.classList.remove('dragover'));
  els.fileDrop.addEventListener('drop', (event) => {
    event.preventDefault();
    els.fileDrop.classList.remove('dragover');
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    if (file) readImportFile(file);
  });

  // AI Intelligence Center wiring
  if (els.btnToggleMask) {
    els.btnToggleMask.addEventListener('click', () => {
      const input = els.aiApiKey;
      if (input.type === 'password') { input.type = 'text'; els.btnToggleMask.textContent = '🙈'; }
      else { input.type = 'password'; els.btnToggleMask.textContent = '👁'; }
    });
  }
  if (els.aiApiKey) {
    els.aiApiKey.addEventListener('input', () => {
      state.aiSettings.apiKey = els.aiApiKey.value;
      updateAIControls();
    });
  }
  if (els.btnTestConnection) {
    els.btnTestConnection.addEventListener('click', async () => {
      if (!state.aiSettings.apiKey) { toast('Enter an API key first', 'error'); return; }
      try {
        const reply = await testGeminiConnection(state.aiSettings.apiKey, state.aiSettings.model || 'gemini-1.5-flash');
        toast('Connection OK: ' + reply.slice(0, 60));
        if (els.aiHint) { els.aiHint.hidden = false; els.aiStatusText.textContent = 'Connection verified'; }
      } catch (err) {
        toast('Connection failed: ' + (err.message || String(err)), 'error');
      }
    });
  }
  if (els.btnClearKey) {
    els.btnClearKey.addEventListener('click', () => {
      state.aiSettings.apiKey = '';
      if (els.aiApiKey) els.aiApiKey.value = '';
      updateAIControls();
      toast('API key cleared');
    });
  }
  if (els.aiConsent) {
    els.aiConsent.addEventListener('change', () => {
      state.aiConsentGiven = els.aiConsent.checked;
      updateAIControls();
    });
  }
  if (els.aiLang) {
    els.aiLang.addEventListener('change', () => { state.aiSettings.lang = els.aiLang.value; });
  }
  if (els.aiBatchSize) {
    els.aiBatchSize.addEventListener('change', () => { state.aiSettings.batchSize = Number(els.aiBatchSize.value || 25); });
  }
  if (els.aiInstructions) {
    els.aiInstructions.addEventListener('input', () => { state.aiSettings.instructions = els.aiInstructions.value; });
  }
  if (els.aiModel) {
    els.aiModel.addEventListener('change', () => { state.aiSettings.model = els.aiModel.value; });
  }
  if (els.btnAutoCategorize) {
    els.btnAutoCategorize.addEventListener('click', () => {
      saveAISettings().then(runAICategorization).catch((err) => toast(err.message || 'Categorization failed', 'error'));
    });
  }
  if (els.btnCancelAI) {
    els.btnCancelAI.addEventListener('click', () => {
      if (state.aiAbort) state.aiAbort.abort();
      toast('Cancellation requested');
    });
  }
  if (els.btnApproveSelected) {
    els.btnApproveSelected.addEventListener('click', () => {
      saveAISettings().then(applyAIApprovals).catch((err) => toast(err.message || 'Apply failed', 'error'));
    });
  }
  if (els.btnDismissAll) {
    els.btnDismissAll.addEventListener('click', () => {
      state.aiSuggestions = [];
      renderAI();
      toast('Dismissed');
    });
  }

  window.addEventListener('hashchange', applyHashTarget);

  // Cross-context sync: changes made on a YouTube tab are reflected here.
  const api = globalThis.browser || globalThis.chrome;
  if (api && api.storage && api.storage.onChanged) {
    api.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[Core.STORAGE_KEY]) return;
      reload();
    });
  }
}

/* ----------------------------------------------------------------- boot */

async function boot() {
  await initStorage();
  state.data = await loadData();

  state.snapshotStore = new Snapshot.SnapshotStore();
  state.snapshotStore.setSave((payload) => localSetAll(payload));

  const rawSnap = await getAllStorage();
  state.snapshotStore.load(rawSnap);

  applyTheme(state.data.settings.darkMode !== false);

  // Popup mode: when opened as a browser action popup, the viewport is small.
  // Collapse to single-column layout and constrain height.
  if (window.outerWidth < 700 || window.outerHeight < 700) {
    document.body.classList.add('popup-mode');
  }

  wireEvents();
  renderAll();
  loadAISettings();
  await renderSyncStatus();

  if (Core.parseHashTarget(location.hash).groupId) {
    applyHashTarget();
  } else {
    // Select the first root group so the pane is informative rather than empty.
    const roots = Core.buildGroupTree(state.data.groups);
    if (roots.length) {
      state.selectedGroupId = roots[0].id;
      state.expanded.add(roots[0].id);
      renderTree();
      renderPane();
    }
  }

  setView(state.view);
}

boot().catch((err) => {
  toast(err.message || 'Dashboard failed to start', 'error');
});
