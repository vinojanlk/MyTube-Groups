// content.js - Native YouTube integration for MyTube Groups (original implementation)
// Uses globalThis.MyTubeCore (loaded just before this script) for all data logic.
// Classic content script (no ES import) so it runs under MV3 + Firefox.
// DIAG logging records initialization milestones (no credentials or private data).

(function () {
  'use strict';
  // Use globalThis (not window) so Core is visible in Firefox's isolated
  // content-script scope where `window` and `globalThis` can diverge.
  const Core = globalThis.MyTubeCore;
  const DIAG = true; // development diagnostics; no credentials or private data
  function diag(...args) { if (DIAG) console.log('[MyTube][diag]', ...args); }
  if (!Core) { console.warn('[MyTube] core not loaded'); return; }

  diag('content script initialized', {
    browser: ext().name || 'unknown',
    href: location.href,
    coreLoaded: true,
    discoveryLoaded: !!globalThis.MyTubeDiscovery
  });

  const IDS = {
    guide: 'mytube-groups-guide',
    tagsBtn: 'mytube-groups-tags-btn',
    assignWrap: 'mytube-groups-assign',
    assignMenu: 'mytube-groups-assign-menu',
    style: 'mytube-groups-style'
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
    let t = document.getElementById('mytube-groups-toast');
    if (!t) { t = h('div', { id: 'mytube-groups-toast', class: 'mtg-toast' }); document.body.appendChild(t); }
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
      // --- Duplicate prevention (Defect 1): always dedup FIRST, before any mount.
      // Firefox runs isolated content-script instances; each instance has its own
      // registry/mutex, so cross-instance duplication is only prevented by
      // removing extra DOM containers here, at the start of every render.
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
      if (!registry.claim('guide', section)) { /* keep DOM node anyway */ }
      diag('renderGuide: sidebar mounted', { mountSelector: mount.tagName + '#' + (mount.id||'') });
    } finally {
      mountingGuide = false;
    }
  }

  function buildGuideSection(data) {
    const roots = Core.buildGroupTree(data.groups);
    const rows = Core.flattenTree(roots);

    const section = h('div', { id: IDS.guide, class: 'mtg-guide', role: 'navigation', 'aria-label': 'MyTube Groups' });
    const header = h('div', { class: 'mtg-guide-header' }, [
      h('span', { class: 'mtg-guide-title', html: ICON.folder + '<span>Groups</span>' }),
      h('button', { class: 'mtg-icon-btn', 'aria-label': 'Create group', title: 'Create group', html: ICON.plus })
    ]);
    section.appendChild(header);

    // quick-create input (hidden until clicked)
    const createRow = h('div', { class: 'mtg-create-row mtg-hidden' });
    const input = h('input', { class: 'mtg-input', type: 'text', placeholder: 'Group name' });
    const ok = h('button', { class: 'mtg-btn-primary', text: 'Create' });
    const cancel = h('button', { class: 'mtg-btn-ghost', text: 'Cancel' });
    createRow.appendChild(input); createRow.appendChild(ok); createRow.appendChild(cancel);
    section.appendChild(createRow);
    header.querySelector('button').addEventListener('click', () => {
      createRow.classList.toggle('mtg-hidden');
      if (!createRow.classList.contains('mtg-hidden')) input.focus();
    });
    cancel.addEventListener('click', () => { createRow.classList.add('mtg-hidden'); input.value = ''; });
    const doCreate = async () => {
      const name = input.value.trim();
      if (!name) return;
      await store.mutate((d) => Core.createGroup(d, name));
      input.value = ''; createRow.classList.add('mtg-hidden');
      await refreshGuide(); toast('Group created');
    };
    ok.addEventListener('click', doCreate);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); doCreate(); }
      else if (e.key === 'Escape') { createRow.classList.add('mtg-hidden'); }
    });

    const tree = h('div', { class: 'mtg-tree', role: 'tree' });
    if (!rows.length) {
      tree.appendChild(h('div', { class: 'mtg-empty', text: 'No groups yet. Use + to create one.' }));
    } else {
      rows.forEach((r) => tree.appendChild(buildGroupRow(r, data)));
    }
    section.appendChild(tree);
    return section;
  }

  function buildGroupRow(row, data) {
    const g = data.groups[row.id];
    const hasChildren = Object.values(data.groups).some((x) => x.parentId === row.id);
    const rowEl = h('div', { class: 'mtg-row', role: 'treeitem', 'data-group-id': row.id, 'aria-level': String(row.depth + 1) });
    rowEl.style.paddingLeft = (8 + row.depth * 14) + 'px';

    const caret = h('button', { class: 'mtg-caret', 'aria-label': 'Toggle subgroup' });
    if (hasChildren) {
      caret.innerHTML = ICON.caret;
      caret.classList.toggle('collapsed', !!g.collapsed);
      caret.addEventListener('click', async (e) => {
        e.stopPropagation();
        await store.mutate((d) => { if (d.groups[row.id]) d.groups[row.id].collapsed = !d.groups[row.id].collapsed; });
        await refreshGuide();
      });
    } else { caret.classList.add('mtg-caret-empty'); }

    const name = h('span', { class: 'mtg-name', text: row.name });
    const count = h('span', { class: 'mtg-count', text: String(row.channelCount) });
    const actions = h('span', { class: 'mtg-actions' });
    const renameBtn = h('button', { class: 'mtg-icon-btn', 'aria-label': 'Rename group', title: 'Rename', html: ICON.pencil });
    const delBtn = h('button', { class: 'mtg-icon-btn', 'aria-label': 'Delete group', title: 'Delete', html: ICON.trash });
    actions.appendChild(renameBtn); actions.appendChild(delBtn);

    rowEl.appendChild(caret); rowEl.appendChild(name); rowEl.appendChild(count); rowEl.appendChild(actions);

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
    const data = await store.load();
    const fresh = buildGuideSection(data);
    if (old && old.parentNode) old.parentNode.replaceChild(fresh, old);
    else { const m = findGuideMount(); if (m) m.insertBefore(fresh, m.firstChild); }
    // Keep the registry claim consistent with the live DOM node.
    if (!registry.claim('guide', fresh)) { /* node already claimed, fine */ }
    diag('renderGuide: sidebar refreshed', { guide: !!document.getElementById(IDS.guide) });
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

    const wrap = h('div', { id: IDS.assignWrap, class: 'mtg-assign' });
    const btn = h('button', { class: 'mtg-btn-assign', 'aria-haspopup': 'true', 'aria-expanded': 'false' },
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

    const menu = h('div', { id: IDS.assignMenu, class: 'mtg-menu', role: 'menu' });
    menu.appendChild(h('div', { class: 'mtg-menu-title', text: 'Assign to groups' }));
    if (!rows.length) menu.appendChild(h('div', { class: 'mtg-empty', text: 'No groups yet. Create one below.' }));
    rows.forEach((r) => {
      const item = h('label', { class: 'mtg-menu-item' });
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
    const createRow = h('div', { class: 'mtg-menu-create' });
    const input = h('input', { class: 'mtg-input', type: 'text', placeholder: 'New group name' });
    const addBtn = h('button', { class: 'mtg-btn-primary', text: 'Create & add' });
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
    const btn = h('button', { id: IDS.tagsBtn, class: 'mtg-tags-btn', 'aria-label': 'Open MyTube Groups manager', title: 'MyTube Groups' },
      [h('span', { html: ICON.tags })]);
    btn.addEventListener('click', () => {
      try { ext().runtime.sendMessage({ type: 'mytube-open-manager' }); }
      catch (e) { window.open(ext().runtime.getURL('dashboard.html'), '_blank'); }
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

    // Otherwise, auto-locate the subscription source by delegating to the background
    // script. Content scripts cannot use chrome.tabs API, so temp-tab creation and
    // polling must run in the background context which has full tabs API access.
    const api = ext();
    if (!api || !api.runtime) {
      return { error: 'Browser runtime API unavailable.' };
    }

    try {
      const result = await withTimeout(api.runtime.sendMessage({ type: 'mytube-auto-discover' }), 8000, 'auto-discover background');
      diag('handleDiscoverSubscriptions: auto-discover result', { channelCount: result && result.channels ? result.channels.length : 0, error: result && result.error });
      return result;
    } catch (e) {
      diag('handleDiscoverSubscriptions: auto-discover failed', { message: e && e.message });
      return { error: 'Auto discovery failed: ' + (e && e.message ? e.message : String(e)) };
    }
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
