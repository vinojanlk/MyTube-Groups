// content.js - Native YouTube integration for TubeNexus AI (original implementation)
// Uses globalThis.MyTubeCore (loaded just before this script) for all data logic.
// Classic content script (no ES import) so it runs under MV3 + Firefox.
// DIAG logging records initialization milestones (no credentials or private data).

(function () {
  'use strict';
  // Use globalThis (not window) so Core is visible in Firefox's isolated
  // content-script scope where `window` and `globalThis` can diverge.
  const Core = globalThis.MyTubeCore;
  const DIAG = true; // development diagnostics; no credentials or private data
  function diag(...args) { if (DIAG) console.log('[TubeNexus][diag]', ...args); }
  if (!Core) { console.warn('[TubeNexus] core not loaded'); return; }

  diag('content script initialized', {
    browser: ext().name || 'unknown',
    href: location.href,
    coreLoaded: true,
    discoveryLoaded: !!globalThis.MyTubeDiscovery
  });

  const IDS = {
    guide: 'tubenexus-ai-guide',
    tagsBtn: 'tubenexus-ai-tags-btn',
    assignWrap: 'tubenexus-ai-assign',
    assignMenu: 'tubenexus-ai-assign-menu',
    style: 'tubenexus-ai-style'
  };
  const registry = Core.MountRegistry();
  let observer = null;
  let observerTimer = null;
  let lastPageKey = null;
  let lastHref = location.href;
  let mountingGuide = false; // prevents concurrent renderGuide() executions
  let discoveryAbortController = null; // aborts in-progress discovery (scrollAndDiscover)

// Timeout helper for cross-context messaging (prevents silent hangs).
function withTimeout(promise, ms, what) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(what + ' timed out after ' + ms + 'ms')), ms);
  });
  return Promise.race([promise, timeout]).then((v) => { clearTimeout(timer); return v; });
}

// ---------- local storage adapter (chrome/browser, callback+promise) ----------
  function ext() { return globalThis.browser || globalThis.chrome; }
  function get(key) {
    return new Promise((resolve, reject) => {
      try {
        const a = ext(); if (!a || !a.storage) return resolve({});
        const p = a.storage.local.get(key, (res) => {
          const e = a.runtime && a.runtime.lastError;
          if (e) reject(new Error(e.message)); else resolve(res || {});
        });
        if (p && typeof p.then === 'function') p.then(resolve, reject);
      } catch (e) { reject(e); }
    });
  }
  function set(obj) {
    return new Promise((resolve, reject) => {
      try {
        const a = ext(); if (!a || !a.storage) return resolve();
        const p = a.storage.local.set(obj, () => {
          const e = a.runtime && a.runtime.lastError;
          if (e) reject(new Error(e.message)); else resolve();
        });
        if (p && typeof p.then === 'function') p.then(resolve, reject);
      } catch (e) { reject(e); }
    });
  }
  const store = {
    async load() { const r = await get(Core.STORAGE_KEY); return Core.normalizeData(r[Core.STORAGE_KEY]); },
    async save(data) { await set({ [Core.STORAGE_KEY]: Core.normalizeData(data) }); return data; },
    async mutate(fn) { const d = await this.load(); const r = await fn(d); await this.save(d); return r; }
  };

  // ---------- tiny DOM helpers ----------
  function h(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'html') node.innerHTML = v; // only trusted static svg strings below
      else if (k.startsWith('data-')) node.setAttribute(k, v);
      else if (k === 'title') node.title = v;
      else node.setAttribute(k, v);
    }
    if (children) for (const c of [].concat(children)) if (c) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    return node;
  }
  const ICON = {
    caret: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M9 6l6 6-6 6z"/></svg>',
    plus: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" fill="none"/></svg>',
    pencil: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M3 17.25V21h3.75L17.8 9.94l-3.75-3.75L3 17.25zM20.7 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>',
    trash: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>',
    folder: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>',
    tags: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M21.41 11.58l-9-9A2 2 0 0 0 11 2H4a2 2 0 0 0-2 2v7a2 2 0 0 0 .59 1.42l9 9A2 2 0 0 0 13 22a2 2 0 0 0 1.41-.59l7-7A2 2 0 0 0 21.41 11.58zM5.5 7A1.5 1.5 0 1 1 7 5.5 1.5 1.5 0 0 1 5.5 7z"/></svg>'
  };
  function toast(msg) {
    let t = document.getElementById('tubenexus-ai-toast');
    if (!t) { t = h('div', { id: 'tubenexus-ai-toast', class: 'tn-toast' }); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 1800);
  }

  // ---------- styles (injected once) ----------
  function ensureStyle() {
    if (document.getElementById(IDS.style)) return;
    const link = h('link', { id: IDS.style, rel: 'stylesheet' });
    try { link.href = (ext().runtime && ext().runtime.getURL) ? ext().runtime.getURL('build/content.css') : ''; } catch (e) {}
    document.documentElement.appendChild(link);
  }

  // ================= SIDEBAR GROUPS =================
  function findGuideMount() {
    const sels = [
      'ytd-guide-renderer #items',
      'ytd-guide-section-renderer #items',
      '#guide-content #guide-inner-content #sections',
      'tp-yt-app-drawer#guide #guide-content',
      '#guide-inner-content'
    ];
    for (const s of sels) { const el = document.querySelector(s); if (el) return el; }
    return null;
  }

  async function renderGuide() {
    if (mountingGuide) return; // prevent concurrent executions
    mountingGuide = true;
    try {
      // Duplicate prevention: dedup first, before any mount.
      const dupes = document.querySelectorAll('#' + IDS.guide);
      for (let i = 1; i < dupes.length; i++) {
        dupes[i].remove();
        diag('renderGuide: removed duplicate guide container');
      }

      const existing = document.getElementById(IDS.guide);
      if (existing) {
        // Reuse the single surviving container; refresh contents from storage.
        await refreshGuide();
        mountingGuide = false;
        return;
      }

      // If registry already claims the guide mount, another instance owns it — just refresh.
      if (registry.has('guide')) {
        await refreshGuide();
        mountingGuide = false;
        return;
      }

      const mount = findGuideMount();
      if (!mount) {
        diag('renderGuide: no guide mount found', { href: location.href });
        mountingGuide = false;
        return;
      }
      const data = await store.load();
      const section = buildGuideSection(data);
      // Insert at top of the guide content to feel native but non-destructive
      mount.insertBefore(section, mount.firstChild);
      registry.claim('guide', section);
      diag('renderGuide: sidebar mounted', { mountSelector: mount.tagName + '#' + (mount.id||'') });
    } finally {
      mountingGuide = false;
    }
  }

  function buildGuideSection(data) {
    const roots = Core.buildGroupTree(data.groups);
    const rows = Core.flattenTree(roots);

    const section = h('div', { id: IDS.guide, class: 'tn-guide', role: 'navigation', 'aria-label': 'TubeNexus AI' });
    const header = h('div', { class: 'tn-guide-header' }, [
      h('span', { class: 'tn-guide-title', html: ICON.folder + '<span>Groups</span>' }),
      h('button', { class: 'tn-icon-btn', 'aria-label': 'Create group', title: 'Create group', html: ICON.plus })
    ]);
    section.appendChild(header);

    // quick-create input (hidden until clicked)
    const createRow = h('div', { class: 'tn-create-row tn-hidden' });
    const input = h('input', { class: 'tn-input', type: 'text', placeholder: 'Group name' });
    const ok = h('button', { class: 'tn-btn-primary', text: 'Create' });
    const cancel = h('button', { class: 'tn-btn-ghost', text: 'Cancel' });
    createRow.appendChild(input); createRow.appendChild(ok); createRow.appendChild(cancel);
    section.appendChild(createRow);
    header.querySelector('button').addEventListener('click', () => {
      createRow.classList.toggle('tn-hidden');
      if (!createRow.classList.contains('tn-hidden')) input.focus();
    });
    cancel.addEventListener('click', () => { createRow.classList.add('tn-hidden'); input.value = ''; });
    const doCreate = async () => {
      const name = input.value.trim();
      if (!name) return;
      await store.mutate((d) => Core.createGroup(d, name));
      input.value = ''; createRow.classList.add('tn-hidden');
      await refreshGuide(); toast('Group created');
    };
    ok.addEventListener('click', doCreate);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); doCreate(); }
      else if (e.key === 'Escape') { createRow.classList.add('tn-hidden'); }
    });

    const tree = h('div', { class: 'tn-tree', role: 'tree' });
    if (!rows.length) {
      tree.appendChild(h('div', { class: 'tn-empty', text: 'No groups yet. Use + to create one.' }));
    } else {
      rows.forEach((r) => tree.appendChild(buildGroupRow(r, data)));
    }
    section.appendChild(tree);
    return section;
  }

  function buildGroupRow(row, data) {
    const g = data.groups[row.id];
    const hasChildren = Object.values(data.groups).some((x) => x.parentId === row.id);
    const rowEl = h('div', { class: 'tn-row', role: 'treeitem', 'data-group-id': row.id, 'aria-level': String(row.depth + 1) });
    rowEl.style.paddingLeft = (8 + row.depth * 14) + 'px';

    const caret = h('button', { class: 'tn-caret', 'aria-label': 'Toggle subgroup' });
    if (hasChildren) {
      caret.innerHTML = ICON.caret;
      caret.classList.toggle('collapsed', !!g.collapsed);
      caret.addEventListener('click', async (e) => {
        e.stopPropagation();
        await store.mutate((d) => { if (d.groups[row.id]) d.groups[row.id].collapsed = !d.groups[row.id].collapsed; });
        await refreshGuide();
      });
    } else { caret.classList.add('tn-caret-empty'); }

    const Icons = globalThis.TubeNexusIcons;
    const iconEl = (Icons && !g.iconHidden && g.icon)
      ? h('span', { class: 'tn-group-icon', html: Icons.renderIconMarkup(g.icon, { size: 15, color: g.iconColor, hidden: g.iconHidden, className: 'tn-group-icon' }) })
      : null;

    const name = h('span', { class: 'tn-name', text: row.name });
    const count = h('span', { class: 'tn-count', text: String(row.channelCount) });
    const actions = h('span', { class: 'tn-actions' });
    const renameBtn = h('button', { class: 'tn-icon-btn', 'aria-label': 'Rename group', title: 'Rename', html: ICON.pencil });
    const delBtn = h('button', { class: 'tn-icon-btn', 'aria-label': 'Delete group', title: 'Delete', html: ICON.trash });
    actions.appendChild(renameBtn); actions.appendChild(delBtn);

    rowEl.appendChild(caret); if (iconEl) rowEl.appendChild(iconEl); rowEl.appendChild(name); rowEl.appendChild(count); rowEl.appendChild(actions);

    rowEl.addEventListener('click', async () => {
      // group selection: open manager filtered to this group via message
      try { ext().runtime.sendMessage({ type: 'mytube-open-manager', groupId: row.id }); } catch (e) {}
      toast('Selected group: ' + row.name);
    });
    renameBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const val = window.prompt('Rename group:', row.name);
      if (val && val.trim()) { await store.mutate((d) => Core.renameGroup(d, row.id, val.trim())); await refreshGuide(); toast('Renamed'); }
    });
    delBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (window.confirm('Delete group "' + row.name + '" and its subgroups? Channels are not deleted.')) {
        await store.mutate((d) => Core.deleteGroup(d, row.id)); await refreshGuide(); toast('Deleted');
      }
    });
    return rowEl;
  }

  async function refreshGuide() {
    const old = document.getElementById(IDS.guide);
    if (!old) {
      // Nothing to refresh; mount a fresh guide if a mount exists.
      const m = findGuideMount();
      if (m) await renderGuide();
      return;
    }
    const data = await store.load();
    const fresh = buildGuideSection(data);
    // Update only the tree contents in place; do not replace the section node.
    // Replacing the node triggers MutationObserver → remount → duplicate sidebar.
    const oldTree = old.querySelector('.tn-tree');
    const newTree = fresh.querySelector('.tn-tree');
    if (oldTree && newTree && oldTree.parentNode) {
      oldTree.parentNode.replaceChild(newTree, oldTree);
    }
    diag('renderGuide: sidebar refreshed in place', { guide: !!document.getElementById(IDS.guide) });
  }

  // ================= CHANNEL PAGE ASSIGNMENT =================
  function collectChannelSignals() {
    const doc = document;
    const canonical = doc.querySelector('link[rel="canonical"]');
    const metaId = doc.querySelector('meta[itemprop="channelId"], meta[property="yt:channelId"]');
    const ogTitle = doc.querySelector('meta[property="og:title"]');
    const avatar = doc.querySelector('ytd-channel-header #avatar img, #avatar img, yt-img-shadow#avatar img');
    const ogImg = doc.querySelector('meta[property="og:image"]');
    let nameEl = doc.querySelector('ytd-channel-name #text, #channel-name #text');
    return Core.extractChannelInfoFromMeta({
      url: location.href,
      canonical: canonical ? canonical.href : '',
      channelId: metaId ? metaId.content : '',
      title: ogTitle ? ogTitle.content : (nameEl ? nameEl.textContent.trim() : ''),
      icon: avatar ? (avatar.src || avatar.getAttribute('src')) : (ogImg ? ogImg.content : '')
    });
  }

  function findSubscribeArea() {
    const sels = [
      '#owner #subscribe-button',
      'ytd-video-owner-renderer #subscribe-button',
      '#channel-header #buttons',
      'yt-subscribe-button-view-model',
      '#subscribe-button'
    ];
    for (const s of sels) { const el = document.querySelector(s); if (el) return el; }
    return null;
  }

  async function renderChannelAssign() {
    if (document.getElementById(IDS.assignWrap)) return; // duplicate guard
    if (!Core.isChannelPageUrl(location.href)) return;
    const anchor = findSubscribeArea();
    if (!anchor) {
      diag('renderChannelAssign: no subscribe area found', { href: location.href });
      return;
    }
    const info = collectChannelSignals();
    if (!info || !info.id) return;

    const wrap = h('div', { id: IDS.assignWrap, class: 'tn-assign' });
    const btn = h('button', { class: 'tn-btn-assign', 'aria-haspopup': 'true', 'aria-expanded': 'false' },
      [h('span', { html: ICON.folder }), h('span', { text: ' Groups' })]);
    wrap.appendChild(btn);

    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const existing = document.getElementById(IDS.assignMenu);
      if (existing) { existing.remove(); btn.setAttribute('aria-expanded', 'false'); return; }
      await openAssignMenu(info, btn);
    });

    // Place next to subscribe control without clipping
    anchor.insertAdjacentElement('afterend', wrap);
    diag('renderChannelAssign: group assignment button mounted', { channelId: info.id });
  }

  async function openAssignMenu(info, btn) {
    const data = await store.load();
    // ensure channel exists in our store
    await store.mutate((d) => Core.upsertChannel(d, info));
    const fresh = await store.load();
    const rows = Core.flattenTree(Core.buildGroupTree(fresh.groups));
    const assigned = new Set((fresh.channels[info.id] && fresh.channels[info.id].groups) || []);

    const menu = h('div', { id: IDS.assignMenu, class: 'tn-menu', role: 'menu' });
    menu.appendChild(h('div', { class: 'tn-menu-title', text: 'Assign to groups' }));
    if (!rows.length) menu.appendChild(h('div', { class: 'tn-empty', text: 'No groups yet. Create one below.' }));
    rows.forEach((r) => {
      const item = h('label', { class: 'tn-menu-item' });
      item.style.paddingLeft = (10 + r.depth * 14) + 'px';
      const cb = h('input', { type: 'checkbox' });
      cb.checked = assigned.has(r.id);
      cb.addEventListener('change', async () => {
        await store.mutate((d) => {
          if (cb.checked) Core.addChannelToGroup(d, info.id, r.id);
          else Core.removeChannelFromGroup(d, info.id, r.id);
        });
        toast(cb.checked ? 'Added to ' + r.name : 'Removed from ' + r.name);
      });
      item.appendChild(cb);
      item.appendChild(h('span', { text: ' ' + r.name }));
      menu.appendChild(item);
    });

    // create new group inline
    const createRow = h('div', { class: 'tn-menu-create' });
    const input = h('input', { class: 'tn-input', type: 'text', placeholder: 'New group name' });
    const addBtn = h('button', { class: 'tn-btn-primary', text: 'Create & add' });
    createRow.appendChild(input); createRow.appendChild(addBtn);
    menu.appendChild(createRow);
    const doCreate = async () => {
      const name = input.value.trim(); if (!name) return;
      await store.mutate((d) => { const gid = Core.createGroup(d, name); Core.addChannelToGroup(d, info.id, gid); });
      input.value = '';
      menu.remove(); await openAssignMenu(info, btn); toast('Group created & assigned');
    };
    addBtn.addEventListener('click', doCreate);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doCreate(); } });

    btn.parentNode.appendChild(menu);
    btn.setAttribute('aria-expanded', 'true');
    // close on outside click / Escape
    const close = (ev) => {
      if (ev.type === 'keydown' && ev.key !== 'Escape') return;
      if (ev.type === 'click' && menu.contains(ev.target)) return;
      menu.remove(); btn.setAttribute('aria-expanded', 'false');
      document.removeEventListener('click', close, true);
      document.removeEventListener('keydown', close, true);
    };
    setTimeout(() => { document.addEventListener('click', close, true); document.addEventListener('keydown', close, true); }, 0);
  }

  // ================= TOP-BAR TAGS BUTTON =================
  function findTopBarRight() {
    const sels = ['#end #buttons', 'ytd-masthead #end #buttons', '#masthead-end #buttons', 'ytd-masthead #end'];
    for (const s of sels) { const el = document.querySelector(s); if (el) return el; }
    return null;
  }

  function renderTagsButton() {
    if (document.getElementById(IDS.tagsBtn)) return; // duplicate guard
    const mount = findTopBarRight();
    if (!mount) {
      diag('renderTagsButton: no top bar mount found', { href: location.href });
      return;
    }
    const btn = h('button', { id: IDS.tagsBtn, class: 'tn-tags-btn', 'aria-label': 'Open TubeNexus AI manager', title: 'TubeNexus AI' },
      [h('span', { html: ICON.tags })]);
    btn.addEventListener('click', () => {
      openMyTubeWorkspace?.();
    });
    mount.insertBefore(btn, mount.firstChild);
    diag('renderTagsButton: tags button mounted');
  }

  // ================= MOUNT / SPA =================
  async function mountAll() {
    ensureStyle();
    await renderGuide();
    renderTagsButton();
    await renderChannelAssign();
    cleanupStale();
    diag('mountAll complete', { guide: !!document.getElementById(IDS.guide),
      tagsBtn: !!document.getElementById(IDS.tagsBtn),
      assignWrap: !!document.getElementById(IDS.assignWrap) });
  }

  // Remove any duplicate injected containers beyond the first one.
  function cleanupDuplicates() {
    const forEachDup = (id) => {
      const nodes = document.querySelectorAll('#' + id);
      for (let i = 1; i < nodes.length; i++) nodes[i].remove();
    };
    forEachDup(IDS.guide);
    forEachDup(IDS.tagsBtn);
    forEachDup(IDS.assignWrap);
    forEachDup(IDS.assignMenu);
  }

  function cleanupStale() {
    // Remove our nodes if the page no longer supports them
    if (!Core.isChannelPageUrl(location.href)) {
      const w = document.getElementById(IDS.assignWrap); if (w) w.remove();
      const m = document.getElementById(IDS.assignMenu); if (m) m.remove();
    }
    cleanupDuplicates();
  }

  let lastMountKey = null;
  function debouncedRemount() {
    clearTimeout(observerTimer);
    observerTimer = setTimeout(() => {
      const key = Core.pageKeyFromUrl(location.href);
      if (key === lastMountKey) return; // same page, no remount needed
      lastMountKey = key;
      mountAll().catch((e) => console.warn('[MyTube] remount', e));
    }, 250);
  }

  function startObserver() {
    if (observer) return;
    observer = new MutationObserver(() => { debouncedRemount(); });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  function onNavigate() {
    const key = Core.pageKeyFromUrl(location.href);
    cleanupStale();
    lastPageKey = key; lastHref = location.href;
    debouncedRemount();
  }

  function boot() {
    diag('boot: starting content script', { readyState: document.readyState, href: location.href });
    mountAll().catch((e) => console.warn('[MyTube] mount', e));
    startObserver();
    try { const a = ext(); if (a.storage && a.storage.onChanged) {
      a.storage.onChanged.addListener((chg, area) => {
        if (area === 'local' && chg[Core.STORAGE_KEY]) refreshGuide().catch(() => {});
      });
    } } catch (e) {}
    window.addEventListener('yt-navigate-finish', onNavigate, true);
    window.addEventListener('yt-page-data-updated', onNavigate, true);
    window.addEventListener('popstate', onNavigate, true);
  }

  // Expose for tests/debugging (non-invasive)
  try {
    window.__mytube = { boot, mountAll, refreshGuide, collectChannelSignals, registry,
      getState: () => ({ lastPageKey, href: location.href, mounted: registry.keys() }) };
  } catch (e) {}

  // --- Subscription discovery: responds to dashboard requests (page context) ---
  async function handleDiscoverSubscriptions() {
    const Discovery = globalThis.MyTubeDiscovery;
    diag('handleDiscoverSubscriptions called', { discoveryLoaded: !!Discovery, url: location.href });
    if (!Discovery || !Discovery.isSubscriptionsPageUrl || !Discovery.scrollAndDiscover) {
      return { error: 'Discovery engine not loaded.' };
    }

    // If already on the subscriptions page, discover directly (valid in content script context).
    if (Discovery.isSubscriptionsPageUrl(location.href)) {
      discoveryAbortController = new AbortController();
      try {
        const entries = await Discovery.scrollAndDiscover(document, {
          maxScrolls: 5,
          scrollDelay: 400,
          signal: discoveryAbortController.signal
        });
        const channels = entries.map((e) => ({
          id: e.id,
          title: e.title,
          url: e.url,
          handle: e.handle || '',
          icon: e.icon || ''
        }));
        return { channels };
      } finally {
        discoveryAbortController = null;
      }
    }

    // Not on the subscriptions page — tell the user to open it manually.
    return { error: "Not on YouTube's subscriptions page. Open https://www.youtube.com/feed/channels and click Sync again." };
  }

  // Listen for sync requests from the dashboard via runtime messaging.
  try {
    const api = ext();
    if (api && api.runtime && api.runtime.onMessage) {
      api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
        if (msg && msg.type === 'mytube-discover-subscriptions') {
          diag('runtime.onMessage: mytube-discover-subscriptions received', { url: location.href });
          handleDiscoverSubscriptions().then((result) => {
            diag('runtime.onMessage: discovery complete', { channelCount: result.channels ? result.channels.length : 0, error: result.error });
            sendResponse(result);
          }, (err) => {
            diag('runtime.onMessage: discovery rejected', { message: err && err.message });
            sendResponse({ error: err && err.message ? err.message : String(err) });
          });
          return true; // keep channel open for async response
        }
        if (msg && msg.type === 'mytube-set-auto-discovery-consent') {
          // Consent is acknowledged but not gated: clicking Sync is user consent.
          diag('runtime.onMessage: auto discovery consent set', { consent: !!msg.consent });
          sendResponse({ ok: true });
          return true;
        }
        if (msg && msg.type === 'mytube-abort-discovery') {
          if (discoveryAbortController) {
            discoveryAbortController.abort();
            diag('runtime.onMessage: discovery aborted');
          }
          sendResponse({ ok: true });
          return true;
        }
        return false;
      });
      diag('runtime.onMessage listener registered');
    }
  } catch (e) { diag('runtime.onMessage registration failed', { message: e && e.message }); }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();

// ================= NEXUS FEED PANEL =================
// Lightweight video feed overlay opened when clicking a group in the sidebar.
// Runs in the content script context on youtube.com.
(function () {
  'use strict';
  const Core = globalThis.MyTubeCore;
  if (!Core) return;

  function ext() { return globalThis.browser || globalThis.chrome; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  const ICON = {
    close: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    sync: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 3v21"/><path d="M12 21a9 9 0 0 0 9-9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M21 21v-5h-5"/></svg>',
    play: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>',
    search: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="M21 21l-6-6"/></svg>'
  };

  function h(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'html') node.innerHTML = v;
      else if (k.startsWith('data-')) node.setAttribute(k, v);
      else if (k === 'style') node.setAttribute('style', v);
      else node.setAttribute(k, v);
    }
    if (children) for (const c of [].concat(children)) if (c != null) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    return node;
  }

  const FEED_IDS = {
    panel: 'mytube-feed-panel',
    close: 'mytube-feed-close',
    body: 'mytube-feed-body',
    style: 'mytube-feed-style'
  };

  let feedPanel = null;
  let feedAbortController = null;
  let currentFeedGroupId = null;
  let currentView = 'grid'; // 'grid' | 'list'
  let currentDensity = 'comfortable'; // 'compact' | 'comfortable'

  function ensureFeedStyle() {
    if (document.getElementById(FEED_IDS.style)) return;
    const link = h('link', { id: FEED_IDS.style, rel: 'stylesheet' });
    try { link.href = (ext().runtime && ext().runtime.getURL) ? ext().runtime.getURL('build/feed.css') : ''; } catch (e) {}
    document.documentElement.appendChild(link);
  }

  function closeFeedPanel() {
    if (feedPanel) { feedPanel.remove(); feedPanel = null; }
    currentFeedGroupId = null;
    if (feedAbortController) { feedAbortController.abort(); feedAbortController = null; }
  }

  function renderFeedCard(video, channelInfo) {
    const durationText = video.durationMs ? (Math.floor(video.durationMs / 60) + ':' + String(Math.floor(video.durationMs % 60)).padStart(2, '0')) : '';
    const pubText = video.pubMs ? new Date(video.pubMs).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '';
    const viewsText = video.viewCount !== undefined ? video.viewCount + ' views' : '';
    const contentType = video.link && video.link.includes('/shorts/') ? 'Shorts' : 'Video';
    const typeColor = video.link && video.link.includes('/shorts/') ? '#7c4dff' : '#065fd4';

    const card = h('div', { class: 'tn-feed-card' });
    const thumbWrap = h('div', { class: 'tn-feed-thumb-wrap' });
    const thumb = h('img', { class: 'tn-feed-thumb', src: video.thumbnail || '', alt: '', loading: 'lazy' });
    thumb.onerror = function () { this.style.display = 'none'; };
    const typeBadge = h('span', { class: 'tn-feed-type-badge', text: contentType, style: 'background:' + typeColor + ';' });
    const durationEl = durationText ? h('span', { class: 'tn-feed-duration', text: durationText }) : null;
    thumbWrap.appendChild(thumb); if (typeBadge) thumbWrap.appendChild(typeBadge); if (durationEl) thumbWrap.appendChild(durationEl);

    const body = h('div', { class: 'tn-feed-card-body' });
    const channelRow = h('div', { class: 'tn-feed-channel-row' });
    const avatar = h('img', { class: 'tn-feed-avatar', src: channelInfo.icon || '', alt: '' });
    avatar.onerror = function () { this.style.display = 'none'; };
    const channelInfoDiv = h('div', { class: 'tn-feed-channel-info' });
    const channelName = h('span', { class: 'tn-feed-channel-name', text: channelInfo.title || channelInfo.id });
    const pubDate = h('span', { class: 'tn-feed-pub-date', text: pubText });
    channelInfoDiv.appendChild(channelName); channelInfoDiv.appendChild(pubDate);
    channelRow.appendChild(avatar); channelRow.appendChild(channelInfoDiv);

    const title = h('h2', { class: 'tn-feed-title', text: video.title || 'Unknown' });
    const meta = h('div', { class: 'tn-feed-meta' });
    const viewsSpan = viewsText ? h('span', { text: viewsSpan }) : null;
    if (viewsText) meta.appendChild(h('span', { text: viewsText }));

    const actions = h('div', { class: 'tn-feed-actions' });
    const openBtn = h('button', { class: 'tn-feed-action-btn', 'aria-label': 'Open video', title: 'Open video', html: ICON.play });
    const newTabBtn = h('button', { class: 'tn-feed-action-btn', 'aria-label': 'Open in new tab', title: 'Open in new tab', html: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>' });

    openBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (video.link) window.location.href = video.link;
    });
    newTabBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (video.link) window.open(video.link, '_blank');
    });

    actions.appendChild(openBtn); actions.appendChild(newTabBtn);

    body.appendChild(channelRow); body.appendChild(title); body.appendChild(meta); body.appendChild(actions);
    card.appendChild(thumbWrap); card.appendChild(body);

    card.addEventListener('click', () => {
      if (video.link) window.location.href = video.link;
    });

    return card;
  }

  function renderFeedListCard(video, channelInfo) {
    const pubText = video.pubMs ? new Date(video.pubMs).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '';
    const viewsText = video.viewCount !== undefined ? video.viewCount + ' views' : '';
    const contentType = video.link && video.link.includes('/shorts/') ? 'Shorts' : 'Video';
    const typeColor = video.link && video.link.includes('/shorts/') ? '#7c4dff' : '#065fd4';

    const card = h('div', { class: 'tn-feed-list-card' });
    const thumbWrap = h('div', { class: 'tn-feed-list-thumb-wrap' });
    const thumb = h('img', { class: 'tn-feed-list-thumb', src: video.thumbnail || '', alt: '', loading: 'lazy' });
    thumb.onerror = function () { this.style.display = 'none'; };
    const typeBadge = h('span', { class: 'tn-feed-type-badge', text: contentType, style: 'background:' + typeColor + ';' });
    thumbWrap.appendChild(thumb); thumbWrap.appendChild(typeBadge);

    const body = h('div', { class: 'tn-feed-list-body' });
    const title = h('h2', { class: 'tn-feed-list-title', text: video.title || 'Unknown' });
    const meta = h('div', { class: 'tn-feed-list-meta' });
    meta.appendChild(h('span', { text: channelInfo.title || channelInfo.id }));
    if (pubText) meta.appendChild(h('span', { text: pubText }));
    if (viewsText) meta.appendChild(h('span', { text: viewsText }));

    const actions = h('div', { style: 'margin-left:auto; display:flex; gap:6px;' });
    const openBtn = h('button', { class: 'tn-feed-action-btn', 'aria-label': 'Open video', title: 'Open video', html: ICON.play });
    const newTabBtn = h('button', { class: 'tn-feed-action-btn', 'aria-label': 'Open in new tab', title: 'Open in new tab', html: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>' });
    openBtn.addEventListener('click', (e) => { e.stopPropagation(); if (video.link) window.location.href = video.link; });
    newTabBtn.addEventListener('click', (e) => { e.stopPropagation(); if (video.link) window.open(video.link, '_blank'); });
    actions.appendChild(openBtn); actions.appendChild(newTabBtn);

    body.appendChild(title); body.appendChild(meta);
    card.appendChild(thumbWrap); card.appendChild(body); card.appendChild(actions);

    card.addEventListener('click', () => { if (video.link) window.location.href = video.link; });
    return card;
  }

  function renderFeedVideos(container, data, groupId, query, videos) {
    container.textContent = '';
    container.className = 'tn-feed-body density-' + currentDensity;

    const group = data.groups[groupId];
    const groupName = group ? group.name : 'Group';
    const channelIds = new Set();
    for (const cid of (group && group.channels ? group.channels : [])) channelIds.add(cid);
    // Include nested subgroup channels
    const descIds = Core.getDescendantIds ? Core.getDescendantIds(data.groups, groupId) : [];
    for (const did of descIds) {
      const dg = data.groups[did];
      if (dg) for (const cid of dg.channels) channelIds.add(cid);
    }

    let list = videos || [];
    if (query) {
      const q = query.toLowerCase();
      list = list.filter((v) => String(v.title || '').toLowerCase().includes(q) || String(v.channelTitle || '').toLowerCase().includes(q));
    }

    if (!list.length) {
      container.appendChild(h('div', { class: 'tn-feed-empty' }, [
        h('div', { class: 'tn-feed-empty-title', text: 'No videos found' }),
        h('div', { class: 'tn-feed-empty-body', text: 'Try adjusting your search or refresh the feed.' })
      ]));
      return;
    }

    if (currentView === 'grid') {
      const grid = h('div', { class: 'tn-feed-grid' });
      for (const v of list) {
        const chId = v.channelId || '';
        const ch = data.channels[chId] || { id: chId, title: v.channelTitle || 'Unknown Channel', icon: '' };
        grid.appendChild(renderFeedCard(v, ch));
      }
      container.appendChild(grid);
    } else {
      const listEl = h('div', { class: 'tn-feed-list' });
      for (const v of list) {
        const chId = v.channelId || '';
        const ch = data.channels[chId] || { id: chId, title: v.channelTitle || 'Unknown Channel', icon: '' };
        listEl.appendChild(renderFeedListCard(v, ch));
      }
      container.appendChild(listEl);
    }
  }

  function loadFeedVideos(container, data, groupId, signal) {
    container.textContent = '';
    const loading = h('div', { class: 'tn-feed-loading' }, [
      h('div', { class: 'tn-feed-spinner' }),
      h('p', { text: 'Loading videos…' })
    ]);
    container.appendChild(loading);

    const Feed = globalThis.TubeNexusFeed;
    if (!Feed) {
      container.textContent = '';
      container.appendChild(h('div', { class: 'tn-feed-empty' }, [
        h('div', { class: 'tn-feed-empty-title', text: 'Feed module not loaded' }),
        h('div', { class: 'tn-feed-empty-body', text: 'Please reload the extension.' })
      ]));
      return;
    }

    const fetchFn = async (channelId) => {
      try {
        const res = await fetch(Feed.RSS_BASE + channelId, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const text = await res.text();
        return Feed.parseRSSFeed(text);
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        return [];
      }
    };

    Feed.fetchGroupVideos(data.groups, groupId, fetchFn, { signal, concurrency: Feed.DEFAULT_CONCURRENCY })
      .then((result) => {
        if (signal && signal.aborted) return;
        container.textContent = '';
        // Attach channelId to each video for lookup
        const videosWithCh = result.videos.map((v) => {
          // Try to infer channel from link or keep as-is
          return v;
        });
        renderFeedVideos(container, data, groupId, '', videosWithCh);
      })
      .catch((e) => {
        if (signal && signal.aborted) return;
        container.textContent = '';
        container.appendChild(h('div', { class: 'tn-feed-empty' }, [
          h('div', { class: 'tn-feed-empty-title', text: 'Failed to load videos' }),
          h('div', { class: 'tn-feed-empty-body', text: e.message || String(e) })
        ]));
      });
  }

  function openFeedPanel(groupId, data) {
    closeFeedPanel();
    ensureFeedStyle();

    const panel = h('div', { id: FEED_IDS.panel, class: 'tn-feed' });
    const group = data.groups[groupId];
    const groupName = group ? group.name : 'Group';
    const iconHtml = (globalThis.TubeNexusIcons && group && !group.iconHidden && group.icon)
      ? globalThis.TubeNexusIcons.renderIconMarkup(group.icon, { size: 16, color: group.iconColor, hidden: group.iconHidden, className: 'tn-group-icon' })
      : '';

    const header = h('div', { class: 'tn-feed-header' });
    const closeBtn = h('button', { id: FEED_IDS.close, class: 'tn-icon-btn', 'aria-label': 'Close feed', title: 'Close feed', html: ICON.close });
    const chip = h('span', { class: 'tn-feed-group-chip', html: iconHtml + '<span>' + esc(groupName) + '</span>' });
    const title = h('h2', { text: groupName });
    header.appendChild(closeBtn); header.appendChild(chip); header.appendChild(title);
    header.appendChild(h('div', { class: 'tn-spacer' }));

    const toolbar = h('div', { class: 'tn-feed-toolbar' });
    const searchWrap = h('div', { class: 'tn-feed-search', html: ICON.search + '<input class="tn-feed-search-input" type="search" placeholder="Search videos">' });
    const searchInput = searchWrap.querySelector('input');
    toolbar.appendChild(searchWrap);

    const gridBtn = h('button', { class: 'tn-feed-btn', text: 'Grid', type: 'button' });
    const listBtn = h('button', { class: 'tn-feed-btn', text: 'List', type: 'button' });
    const refreshBtn = h('button', { class: 'tn-feed-btn primary', html: ICON.sync + '<span>Refresh</span>', type: 'button' });
    toolbar.appendChild(gridBtn); toolbar.appendChild(listBtn); toolbar.appendChild(refreshBtn);

    const body = h('div', { id: FEED_IDS.body, class: 'tn-feed-body' });

    panel.appendChild(header); panel.appendChild(toolbar); panel.appendChild(body);

    // Position panel on right side overlaying YouTube content
    Object.assign(panel.style, {
      position: 'fixed', top: '0', right: '0',
      width: 'min(720px, 92vw)', height: '100vh',
      zIndex: '2147483647', display: 'flex', flexDirection: 'column'
    });

    document.documentElement.appendChild(panel);
    feedPanel = panel;
    currentFeedGroupId = groupId;

    closeBtn.addEventListener('click', closeFeedPanel);

    gridBtn.addEventListener('click', () => {
      currentView = 'grid';
      renderFeedVideos(body, data, groupId, searchInput.value.trim());
    });
    listBtn.addEventListener('click', () => {
      currentView = 'list';
      renderFeedVideos(body, data, groupId, searchInput.value.trim());
    });
    refreshBtn.addEventListener('click', () => {
      if (feedAbortController) feedAbortController.abort();
      feedAbortController = new AbortController();
      loadFeedVideos(body, data, groupId, feedAbortController.signal);
    });
    searchInput.addEventListener('input', () => {
      renderFeedVideos(body, data, groupId, searchInput.value.trim());
    });

    loadFeedVideos(body, data, groupId, null);
  }

  // Expose for integration from sidebar group clicks
  globalThis.__mytubeFeed = { openFeedPanel, closeFeedPanel };
})();

// ================= WATCH TRACKER =================
// Local watched-video management integrated into YouTube UI.
// Self-contained IIFE; reads watched state from local storage via Chrome/Firefox API.
(function () {
  'use strict';
  const Watched = globalThis.TubeNexusWatched;
  if (!Watched) return;

  function ext() { return globalThis.browser || globalThis.chrome; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  const ICON = {
    check: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    undo: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v5h5"/><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M12 3v21"/></svg>',
  };

  const STORAGE_KEY = Watched.STORAGE_KEY;
  let store = null;
  let settings = Watched.DEFAULT_SETTINGS;
  let loaded = false;
  let lastVideoId = null;
  let progressTimer = null;
  let lastMarkedTime = 0;

  const VID_SEL = [
    'ytd-video-renderer',           // home / subscriptions / search
    'ytd-grid-video-renderer',      // grid on channel pages / feed
    'ytd-compact-video-renderer',   // compact lists
    'ytd-playlist-video-renderer',  // playlists
    'ytd-reel-shelf-renderer',      // shorts shelf
  ].join(',');

  function getVideoIdFromElement(el) {
    if (!el) return null;
    const a = el.querySelector('a[href*="/watch?v="], a[href*="/shorts/"]');
    if (!a) return null;
    const m = a.getAttribute('href').match(/[?&]v=([\w-]{11})|shorts\/([\w-]{11})/);
    if (!m) return null;
    return m[1] || m[2];
  }

  function getChannelIdFromElement(el) {
    if (!el) return null;
    const a = el.querySelector('a[href*="/channel/"], a[href*="/@"]');
    if (!a) return null;
    const m = a.getAttribute('href').match(/\/channel\/([\w-]+)|@([\w-]+)/);
    return m ? (m[1] || '@' + m[2]) : null;
  }

  async function loadWatched() {
    if (loaded) return;
    loaded = true;
    store = new Watched.WatchedStore();
    try {
      const api = ext();
      if (api && api.storage && api.storage.local) {
        const res = await new Promise((resolve, reject) => {
          api.storage.local.get(STORAGE_KEY, (r) => {
            const e = api.runtime && api.runtime.lastError;
            if (e) reject(new Error(e.message)); else resolve(r || {});
          });
        });
        store.load(res);
      }
      const sRes = await new Promise((resolve, reject) => {
        api.storage.local.get('mytubeWatchedSettings', (r) => {
          const e = api.runtime && api.runtime.lastError;
          if (e) reject(new Error(e.message)); else resolve(r || {});
        });
      });
      settings = Watched.normalizeSettings(sRes['mytubeWatchedSettings']);
    } catch (e) {
      // storage unavailable; operate in-memory only
    }
    store.setSave(async (payload) => {
      try {
        const api = ext();
        if (api && api.storage && api.storage.local) {
          await new Promise((resolve, reject) => {
            api.storage.local.set(payload, () => {
              const e = api.runtime && api.runtime.lastError;
              if (e) reject(new Error(e.message)); else resolve();
            });
          });
        }
      } catch (e) {}
    });
    // Sync settings across tabs
    try {
      const api = ext();
      if (api && api.runtime && api.runtime.onMessage) {
        api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
          if (msg && msg.type === 'mytube-watched-get-state') {
            sendResponse({ watched: store ? store.export() : {}, settings, size: store ? store.size() : 0 });
            return true;
          }
          if (msg && msg.type === 'mytube-watched-mark') {
            handleMark(msg.videoId, msg.channelId, msg.watched).then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
            return true;
          }
          if (msg && msg.type === 'mytube-watched-settings') {
            settings = Watched.normalizeSettings(msg.settings || {});
            store.scheduleSave();
            sendResponse({ ok: true });
            return true;
          }
          return false;
        });
      }
      // Broadcast state changes to other tabs
      const api2 = ext();
      if (api2 && api2.storage && api2.storage.onChanged) {
        api2.storage.onChanged.addListener((changes, area) => {
          if (area === 'local' && changes[STORAGE_KEY]) {
            try { store.load(changes[STORAGE_KEY].newValue || {}); } catch (e) {}
          }
          if (area === 'local' && changes['mytubeWatchedSettings']) {
            settings = Watched.normalizeSettings(changes['mytubeWatchedSettings'].newValue || Watched.DEFAULT_SETTINGS);
          }
        });
      }
    } catch (e) {}
  }

  async function handleMark(videoId, channelId, watched, watchedAt) {
    await loadWatched();
    if (!store) return;
    if (watched) store.markWatched(videoId, channelId, watchedAt);
    else store.markUnwatched(videoId);
    refreshWatchedUI();
  }

  function isWatched(videoId) { return store ? store.isWatched(videoId) : false; }

  function createWatchedBadge() {
    const span = h('span', { class: 'tn-watched-badge watched', 'aria-label': 'Watched', title: 'Watched', text: 'Watched' });
    return span;
  }

  function createMarkBtn(videoId, channelId, watched) {
    const btn = h('button', {
      class: 'tn-watched-btn' + (watched ? ' watched' : ''),
      'aria-label': watched ? 'Mark as unwatched' : 'Mark as watched',
      title: watched ? 'Mark as unwatched' : 'Mark as watched',
      type: 'button',
    }, [
      h('span', { html: watched ? ICON.undo : ICON.check, class: 'ico' }),
      h('span', { text: watched ? 'Unwatch' : 'Watched' }),
    ]);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      handleMark(videoId, channelId, !watched);
    });
    return btn;
  }

  function injectWatchedControls(el, videoId, channelId) {
    if (!videoId) return;
    const watched = isWatched(videoId);
    const existing = el.querySelector('.tn-watched-badge, .tn-watched-btn');
    if (existing) existing.remove();

    const watchedAt = store ? (store.get(videoId) || {}).watchedAt : null;

    // Add badge if watched
    if (watched) {
      const badge = createWatchedBadge();
      el.appendChild(badge);
      if (settings.dimWatched) el.classList.add('tn-watched-thumb-dim');
    }

    // Add mark button (compact, positioned)
    const btn = createMarkBtn(videoId, channelId, watched);
    el.appendChild(btn);
  }

  function scanPageForVideos() {
    document.querySelectorAll(VID_SEL).forEach((el) => {
      const vid = getVideoIdFromElement(el);
      const ch = getChannelIdFromElement(el);
      if (vid) injectWatchedControls(el, vid, ch);
    });
  }

  function refreshWatchedUI() {
    scanPageForVideos();
  }

  function h(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'html') node.innerHTML = v;
      else if (k.startsWith('data-')) node.setAttribute(k, v);
      else if (k === 'title') node.title = v;
      else node.setAttribute(k, v);
    }
    if (children) for (const c of [].concat(children)) if (c) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    return node;
  }

  // Auto-detect playback progress on watch pages
  function setupAutoTracking() {
    if (!settings.autoTrackingEnabled) return;
    const videoEl = document.querySelector('video.html5-main-video');
    if (!videoEl) return;

    const now = Date.now();
    if (lastVideoId === getCurrentWatchVideoId() && progressTimer) return;

    lastVideoId = getCurrentWatchVideoId();
    if (!lastVideoId) return;

    progressTimer = setInterval(() => {
      if (!settings.autoTrackingEnabled) return;
      const pct = Watched.estimateProgress(videoEl);
      if (pct === null) return;
      if (pct >= settings.completionThreshold && now - lastMarkedTime > 5000) {
        const ch = getChannelIdFromPage();
        lastMarkedTime = now;
        handleMark(lastVideoId, ch, true, Date.now());
      }
    }, 3000);
  }

  function getCurrentWatchVideoId() {
    const m = location.href.match(/[?&]v=([\w-]{11})|shorts\/([\w-]{11})/);
    return m ? (m[1] || m[2]) : null;
  }
  function getChannelIdFromPage() {
    const el = document.querySelector('ytd-video-owner-renderer a[href*="/channel/"], ytd-video-owner-renderer a[href*="/@"]');
    if (!el) return null;
    const m = el.getAttribute('href').match(/\/channel\/([\w-]+)|@([\w-]+)/);
    return m ? (m[1] || '@' + m[2]) : null;
  }

  // Initialize on load and SPA navigation
  function initWatchTracker() {
    loadWatched().then(() => {
      scanPageForVideos();
      setupAutoTracking();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initWatchTracker, { once: true });
  else initWatchTracker();

  window.addEventListener('yt-navigate-finish', () => {
    lastVideoId = null;
    if (progressTimer) { clearInterval(progressTimer); progressTimer = null; }
    setTimeout(initWatchTracker, 500);
  }, true);

  // Expose store + settings globally for workspace integration
  Object.defineProperty(globalThis, '__mytubeWatched', {
    get() { return { store, settings, loadWatched, isWatched, handleMark }; },
    enumerable: true,
  });
})();

// ================= NEXUS DECK =================
// Multi-column video management workspace. Self-contained IIFE.
// Reuses TubeNexusFeed, TubeNexusWatched, MyTubeCore, TubeNexusIcons globals.
(function () {
  'use strict';
  const Deck = globalThis.TubeNexusDeck;
  const Core = globalThis.MyTubeCore;
  const Feed = globalThis.TubeNexusFeed;
  const Watched = globalThis.TubeNexusWatched;
  const Icons = globalThis.TubeNexusIcons;
  if (!Deck || !Core || !Feed) return;

  function ext() { return globalThis.browser || globalThis.chrome; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function h(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'html') node.innerHTML = v;
      else if (k.startsWith('data-')) node.setAttribute(k, v);
      else if (k === 'title') node.title = v;
      else node.setAttribute(k, v);
    }
    if (children) for (const c of [].concat(children)) if (c) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    return node;
  }

  const DECK_ID = 'mytube-deck';
  const DECK_SHOW_BTN = 'mytube-deck-show-btn';
  let deckEl = null;
  let state = new Deck.DeckState();
  let feedCache = new Feed.FeedCache();
  let watchedStore = null;
  let watchedSettings = null;
  let mounted = false;

  // ---- storage wiring ----
  async function loadDeckState() {
    try {
      const api = ext();
      if (api && api.storage && api.storage.local) {
        const res = await new Promise((resolve, reject) => {
          api.storage.local.get([Deck.DECK_STORAGE_KEY, Deck.PLAYBACK_QUEUE_KEY], (r) => {
            const e = api.runtime && api.runtime.lastError;
            if (e) reject(new Error(e.message)); else resolve(r || {});
          });
        });
        state.load(res);
      }
    } catch (e) {}
  }
  async function saveDeckState() {
    try {
      const api = ext();
      if (api && api.storage && api.storage.local) {
        const payload = state.export();
        await new Promise((resolve, reject) => {
          api.storage.local.set(payload, () => {
            const e = api.runtime && api.runtime.lastError;
            if (e) reject(new Error(e.message)); else resolve();
          });
        });
      }
    } catch (e) {}
  }

  // ---- load data + watched store ----
  async function init() {
    await loadDeckState();
    // wire watched store if available
    const mw = globalThis.__mytubeWatched;
    if (mw && mw.store) { watchedStore = mw.store; watchedSettings = mw.settings; }
    renderDeck();
    mounted = true;
  }

  // ---- column config helpers ----
  function columnVideoEntry(column, video) {
    return {
      videoId: video.id,
      title: video.title,
      channelTitle: video.channelTitle || '',
      thumbnail: video.thumbnail || '',
      pubMs: video.pubMs,
      source: column.source,
      sourceId: column.sourceId,
    };
  }

  // ---- render ----
  function renderDeck() {
    if (deckEl) deckEl.remove();
    deckEl = h('div', { id: DECK_ID, class: 'tn-deck' });
    const header = h('div', { class: 'tn-deck-header' });
    const titleWrap = h('div', { class: 'tn-deck-title violet', text: 'Nexus Deck' });
    const addColBtn = h('button', { class: 'tn-deck-btn primary', type: 'button', text: '+ Column' });
    const closeBtn = h('button', { class: 'tn-deck-btn', type: 'button', html: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>', 'aria-label': 'Close deck' });
    header.appendChild(titleWrap); header.appendChild(addColBtn); header.appendChild(closeBtn);

    const columnsWrap = h('div', { class: 'tn-deck-columns' });

    const orderedIds = state.columnOrder.filter((id) => state.columns.has(id));
    if (orderedIds.length === 0) {
      const empty = h('div', { class: 'tn-deck-empty' });
      empty.appendChild(h('div', { class: 'tn-deck-empty-title', text: 'Nexus Deck' }));
      empty.appendChild(h('div', { class: 'tn-deck-empty-body', text: 'Add columns to build your video workspace. Each column shows a group, channel, tag, smart filter, or playlist.' }));
      columnsWrap.appendChild(empty);
    } else {
      for (const id of orderedIds) {
        columnsWrap.appendChild(renderColumn(id));
      }
    }

    deckEl.appendChild(header); deckEl.appendChild(columnsWrap);
    document.documentElement.appendChild(deckEl);

    addColBtn.addEventListener('click', () => openColumnEditor());
    closeBtn.addEventListener('click', () => { deckEl.remove(); deckEl = null; });
  }

  function renderColumn(columnId) {
    const col = state.columns.get(columnId);
    if (!col) return h('div');
    const wrapper = h('div', { class: 'tn-column', style: 'width:' + col.width + 'px' });
    const header = h('div', { class: 'tn-column-header' });
    const drag = h('div', { class: 'tn-drag-handle', title: 'Drag to reorder', 'aria-label': 'Drag column', html: '<svg viewBox="0 0 24 24" width="10" height="10" stroke="currentColor" stroke-width="2"><circle cx="12" cy="9" r="1"></circle><circle cx="12" cy="15" r="1"></circle><circle cx="18" cy="9" r="1"></circle><circle cx="18" cy="15" r="1"></circle></svg>' });
    const iconSpan = h('span', { class: 'tn-column-icon' });
    if (col.icon) iconSpan.innerHTML = Icons ? Icons.renderIconMarkup(col.icon, { size: 16, color: col.iconColor, hidden: col.iconHidden }) : '';
    const title = h('div', { class: 'tn-column-title', text: col.title });
    const meta = h('div', { class: 'tn-column-meta', text: '0 videos' });
    const actions = h('div', { class: 'tn-column-actions' });
    const refreshBtn = h('button', { class: 'tn-column-action', title: 'Refresh', html: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M23 4v3a10 10 0 0 1-3.36 7.32l-2.36 1.78M4 20v-3a10 10 0 0 1 3.36-7.32l2.36-1.78"></path></svg>' });
    const settingsBtn = h('button', { class: 'tn-column-action', title: 'Settings', html: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82-.33l-.06-.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1h-3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 7 4.6a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33h3a1.65 1.65 0 0 0 1.51-1V2a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V19a1.65 1.65 0 0 0 1.51 1h3a1.65 1.65 0 0 0 1-1.51 1.65 1.65 0 0 0-.33-1.15z"></path></svg>' });
    const removeBtn = h('button', { class: 'tn-column-action danger', title: 'Remove column', html: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>' });
    header.appendChild(drag); header.appendChild(iconSpan); header.appendChild(title); header.appendChild(meta); header.appendChild(actions);
    actions.appendChild(refreshBtn); actions.appendChild(settingsBtn); actions.appendChild(removeBtn);

    const body = h('div', { class: 'tn-column-body' });
    const footer = h('div', { class: 'tn-column-footer', text: 'Loading…' });

    wrapper.appendChild(header); wrapper.appendChild(body); wrapper.appendChild(footer);

    // Load videos
    loadColumnVideos(col, body, meta, footer);

    refreshBtn.addEventListener('click', () => loadColumnVideos(col, body, meta, footer, true));
    settingsBtn.addEventListener('click', () => openColumnEditor(col));
    removeBtn.addEventListener('click', () => removeColumn(columnId));
    title.addEventListener('dblclick', () => openColumnEditor(col));

    return wrapper;
  }

  async function loadColumnVideos(column, body, meta, footer, forceRefresh) {
    body.innerHTML = '';
    footer.textContent = 'Loading…';
    try {
      // Build data snapshot from Core
      const data = globalThis.MyTubeCore ? normalizeDataFromCore() : { groups: {}, channels: {} };
      const result = await Deck.fetchColumnVideos(column, data, feedCache, fetchChannelFeed, { concurrency: 5 });
      let videos = result.videos;
      const unwatched = Deck.countUnwatched(videos, watchedStore);
      meta.textContent = videos.length + ' videos · ' + unwatched + ' unwatched';

      // Apply hide-watched
      if (column.hideWatched && watchedStore) {
        videos = videos.filter((v) => !watchedStore.isWatched(v.id));
      }

      // Render cards
      if (videos.length === 0) {
        body.appendChild(h('div', { class: 'tn-deck-empty', text: 'No videos' }));
        footer.textContent = 'Empty';
        return;
      }
      for (const v of videos) {
        body.appendChild(renderVideoCard(column, v));
      }
      footer.textContent = videos.length + ' videos · ' + unwatched + ' unwatched';
    } catch (e) {
      body.innerHTML = '';
      body.appendChild(h('div', { class: 'tn-deck-empty-title', text: 'Error', style: 'color:#ef4444' }));
      body.appendChild(h('div', { class: 'tn-deck-empty-body', text: e.message || String(e) }));
      footer.textContent = 'Error';
    }
  }

  function fetchChannelFeed(channelId) {
    const url = Feed.RSS_BASE + encodeURIComponent(channelId);
    return fetch(url).then((r) => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    }).then((xml) => Feed.parseRSSFeed(xml).map((v) => Object.assign({}, v, { channelId })));
  }

  function normalizeDataFromCore() {
    const g = Core ? Core.normalizeData({}) : { groups: {}, channels: {} };
    // best effort: try to read existing groups from state? We only have empty here.
    return g;
  }

  function renderVideoCard(column, video) {
    const card = h('div', { class: 'tn-video-card' });
    const thumb = h('div', { class: 'tn-video-thumb' });
    if (video.thumbnail) thumb.innerHTML = '<img src="' + esc(video.thumbnail) + '" alt="">';
    const dur = video.duration ? ('<div class="tn-video-duration">' + video.duration + '</div>') : '';
    const watched = watchedStore && watchedStore.isWatched(video.videoId);
    const watchedHtml = watched ? '<div class="tn-video-watched">Watched</div>' : '';
    thumb.innerHTML += dur + watchedHtml;

    const info = h('div', { class: 'tn-video-info' });
    info.appendChild(h('div', { class: 'tn-video-title', text: video.title }));
    info.appendChild(h('div', { class: 'tn-video-channel', text: video.channelTitle || 'Unknown channel' }));
    info.appendChild(h('div', { class: 'tn-video-meta', text: video.pubMs ? new Date(video.pubMs).toLocaleDateString() : '' }));

    const actions = h('div', { style: 'position:absolute; top:6px; right:6px; display:flex; gap:4px; opacity:0;' });
    card.addEventListener('mouseenter', () => { actions.style.opacity = '1'; });
    card.addEventListener('mouseleave', () => { actions.style.opacity = '0'; });

    const openBtn = h('button', { class: 'tn-column-action', title: 'Open in YouTube', html: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>' });
    const newTabBtn = h('button', { class: 'tn-column-action', title: 'Open in new tab', html: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"></path><polyline points="14 3 19 8 14 13"></polyline><path d="M18 13v6a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-6"></path></svg>' });
    const watchBtn = h('button', { class: 'tn-column-action' + (watched ? ' watched' : ''), title: watched ? 'Mark as unwatched' : 'Mark as watched', html: watched ? '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>' : '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>' });
    const queueBtn = h('button', { class: 'tn-column-action', title: 'Add to queue', html: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>' });

    actions.appendChild(openBtn); actions.appendChild(newTabBtn); actions.appendChild(watchBtn); actions.appendChild(queueBtn);
    card.appendChild(thumb); card.appendChild(info); card.appendChild(actions);

    openBtn.addEventListener('click', (e) => { e.stopPropagation(); const url = 'https://www.youtube.com/watch?v=' + video.videoId; window.open(url, '_blank'); });
    newTabBtn.addEventListener('click', (e) => { e.stopPropagation(); const url = 'https://www.youtube.com/watch?v=' + video.videoId; window.open(url, '_blank'); });
    watchBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!watchedStore) return;
      const next = !watched;
      await Watched.handleMark ? Watched.handleMark(video.videoId, null, next) : null;
      if (watchedStore.markWatched && next) watchedStore.markWatched(video.videoId, null, Date.now());
      else if (watchedStore.markUnwatched && !next) watchedStore.markUnwatched(video.videoId);
      loadColumnVideos(column, bodyOf(card), metaOf(card), footerOf(card));
    });
    queueBtn.addEventListener('click', (e) => { e.stopPropagation(); addToQueue(columnVideoEntry(column, video)); });

    card.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      const url = 'https://www.youtube.com/watch?v=' + video.videoId;
      window.open(url, '_blank');
    });

    return card;
  }

  function bodyOf(el) { return el.closest('.tn-column').querySelector('.tn-column-body'); }
  function metaOf(el) { return el.closest('.tn-column').querySelector('.tn-column-meta'); }
  function footerOf(el) { return el.closest('.tn-column').querySelector('.tn-column-footer'); }

  // ---- column mutations ----
  function addColumn(config) {
    if (state.columns.size >= Deck.MAX_COLUMNS) return false;
    const c = Deck.defaultColumn(config);
    c.order = state.columns.size;
    state.columns.set(c.id, c);
    state.columnOrder.push(c.id);
    state.scheduleSave();
    renderDeck();
    return c.id;
  }
  function removeColumn(columnId) {
    state.columns.delete(columnId);
    state.columnOrder = state.columnOrder.filter((id) => id !== columnId);
    state.scheduleSave();
    renderDeck();
  }
  function reorderColumn(fromIndex, toIndex) {
    state.columnOrder = Deck.reorderColumns(state.columnOrder, fromIndex, toIndex);
    state.scheduleSave();
    renderDeck();
  }
  function adjustWidth(columnId, width) {
    const cols = Deck.adjustColumnWidth(state.columns, columnId, width);
    state.columns = cols;
    state.scheduleSave();
    renderDeck();
  }

  // ---- playback queue ----
  function addToQueue(entry) {
    state.queue = Deck.queueAdd(state.queue, entry);
    state.scheduleSave();
  }

  // ---- column editor (dialog) ----
  function openColumnEditor(existingCol) {
    const col = existingCol || null;
    const dlg = h('div', { class: 'tn-deck-dialog' });
    const overlay = h('div', { class: 'tn-deck-overlay' });
    dlg.appendChild(h('h2', { text: col ? 'Edit Column' : 'Add Column' }));

    const titleIn = h('input', { type: 'text', value: col ? col.title : '', placeholder: 'Column title' });
    dlg.appendChild(h('label', { text: 'Title' })); dlg.appendChild(titleIn);

    const sourceSel = h('select');
    const sources = [
      [Deck.SOURCE_GROUP, 'Single Group'],
      [Deck.SOURCE_CHANNEL, 'Single Channel'],
      [Deck.SOURCE_GROUPS, 'Multiple Groups'],
      [Deck.SOURCE_TAGS, 'Selected Tags'],
      [Deck.SOURCE_SMART_FILTER, 'Saved Smart Filter'],
      [Deck.SOURCE_PLAYLIST, 'Playlist'],
    ];
    for (const [val, label] of sources) sourceSel.appendChild(h('option', { value: val, text: label }));
    if (col) sourceSel.value = col.source;
    dlg.appendChild(h('label', { text: 'Source' })); dlg.appendChild(sourceSel);

    const foot = h('div', { class: 'tn-deck-dialog-foot' });
    const cancel = h('button', { class: 'tn-deck-btn', type: 'button', text: 'Cancel' });
    const save = h('button', { class: 'tn-deck-btn primary', type: 'button', text: col ? 'Save' : 'Add' });
    foot.appendChild(cancel); foot.appendChild(save);
    dlg.appendChild(foot);
    overlay.appendChild(dlg);
    document.documentElement.appendChild(overlay);

    cancel.addEventListener('click', () => { overlay.remove(); });
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    save.addEventListener('click', () => {
      const cfg = { title: titleIn.value.trim() || 'Column', source: sourceSel.value };
      if (col) cfg.id = col.id; cfg.order = col.order; cfg.width = col.width;
      addColumn(cfg);
      overlay.remove();
    });
  }

  // Init on load / SPA
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
  window.addEventListener('yt-navigate-finish', () => { if (deckEl) { deckEl.remove(); deckEl = null; } init(); }, true);

  // Expose for integration
  globalThis.__mytubeDeck = {
    state, addColumn, removeColumn, reorderColumn, adjustWidth, openColumnEditor,
    renderDeck, loadColumnVideos, Deck,
  };
})();
