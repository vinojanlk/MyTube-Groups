// build/workspace.js - Native YouTube management workspace (Shadow DOM).
// Opens an isolated, full-width interface inside YouTube's main content area.
// Reuses existing storage.js / core.js / sync.js logic. Does not open the popup.

(function () {
  'use strict';

  const Core = globalThis.MyTubeCore;
  if (!Core) { console.warn('[MyTube][workspace] core not loaded'); return; }

  const Watched = globalThis.TubeNexusWatched;

  const ext = () => globalThis.browser || globalThis.chrome;

  // --- small DOM helpers ---
  const h = (tag, attrs, children) => {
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
  };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const ICON = {
    close: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    groups: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/></svg>',
    channels: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8a4 4 0 0 0-4 4v4a4 4 0 0 0 4 4 4 4 0 0 0 4-4v-4a4 4 0 0 0-4-4"/><path d="M12 8V4"/><path d="M12 16V12"/></svg>',
    tags: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.41 11.58l-9-9A2 2 0 0 0 11 2H4a2 2 0 0 0-2 2v7a2 2 0 0 0 .59 1.42l9 9A2 2 0 0 0 13 22a2 2 0 0 0 1.41-.59l7-7A2 2 0 0 0 21.41 11.58z"/><path d="M5.5 7A1.5 1.5 0 1 1 7 5.5 1.5 1.5 0 0 1 5.5 7z"/></svg>',
    backup: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v10m0 0 4-4m-4 4-4-4"/><path d="M5 16v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/></svg>',
    settings: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1h-2a2 2 0 0 1-2-2 2 2 0 0 1 2-2h2a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82 1.65 1.65 0 0 0 1.51 1h2a2 2 0 0 1 2 2 2 2 0 0 1-2 2z"/></svg>',
    search: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="M21 21l-6-6"/></svg>',
    plus: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
    folder: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>',
    chevronDown: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    trash: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 4v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v4"/></svg>',
    warning: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 29v-2a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
    sync: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 3v21"/><path d="M12 21a9 9 0 0 0 9-9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M21 21v-5h-5"/></svg>',
    cancel: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="17.07" y2="17.07"/></svg>',
    play: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>'
  };

  // --- stylesheet injected once ---
  let styleInjected = false;
  function ensureStyle() {
    if (styleInjected) return;
    styleInjected = true;
    const css = `
      .mtg-workspace { position: fixed; inset: 0; z-index: 2147483647; display: flex; flex-direction: column; font-family: Roboto, Arial, sans-serif; }
      .mtg-workspace .mtg-backdrop { position: absolute; inset: 0; background: rgba(0,0,0,0.35); backdrop-filter: blur(2px); }
      .mtg-workspace .mtg-shell { position: relative; z-index: 1; display: flex; flex-direction: column; height: 100%; background: #f9f9f9; color: #222; }
      html[dark] .mtg-workspace .mtg-shell, body[dark] .mtg-workspace .mtg-shell { background: #212121; color: #f1f1f1; }
      .mtg-workspace .mtg-bar { height: 56px; display: flex; align-items: center; gap: 10px; padding: 0 16px; border-bottom: 1px solid #ddd; background: #f1f1f1; z-index: 2; }
      html[dark] .mtg-workspace .mtg-bar, body[dark] .mtg-workspace .mtg-bar { background: #2a2a2a; border-color: #3f3f3f; }
      .mtg-workspace .mtg-brand { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 15px; letter-spacing: 0.2px; }
      .mtg-workspace .mtg-brand .ico { width: 20px; height: 20px; }
      .mtg-workspace .mtg-title { flex: 1; font-size: 16px; font-weight: 500; }
      .mtg-workspace .mtg-spacer { flex: 1; }
      .mtg-workspace .mtg-btn-close { width: 32px; height: 32px; border: none; border-radius: 50%; background: #e0e0e0; color: #222; cursor: pointer; display: grid; place-items: center; }
      html[dark] .mtg-workspace .mtg-btn-close, body[dark] .mtg-workspace .mtg-btn-close { background: #3a3a3a; color: #f1f1f1; }
      .mtg-workspace .mtg-btn-close:hover { background: #d0d0d0; }
      html[dark] .mtg-workspace .mtg-btn-close:hover { background: #4a4a4a; }
      .mtg-workspace .mtg-tabs { display: flex; border-bottom: 1px solid #e0e0e0; background: #f9f9f9; z-index: 1; }
      html[dark] .mtg-workspace .mtg-tabs { background: #212121; border-color: #3f3f3f; }
      .mtg-workspace .mtg-tab { display: flex; align-items: center; gap: 6px; padding: 10px 16px; border: none; background: none; color: #606060; cursor: pointer; font-size: 13px; font-weight: 500; border-bottom: 2px solid transparent; white-space: nowrap; }
      html[dark] .mtg-workspace .mtg-tab { color: #aaaaaa; }
      .mtg-workspace .mtg-tab:hover { background: #f2f2f2; color: #222; }
      html[dark] .mtg-workspace .mtg-tab:hover { background: #2a2a2a; color: #f1f1f1; }
      .mtg-workspace .mtg-tab.active { color: #065fd4; border-bottom-color: #065fd4; }
      html[dark] .mtg-workspace .mtg-tab.active { color: #3ea6ff; }
      .mtg-workspace .mtg-tab .ico { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; }
      .mtg-workspace .mtg-body { flex: 1; overflow: auto; padding: 16px; display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 16px; min-width: 0; }
      .mtg-workspace .mtg-tabpanel { display: none; min-width: 0; }
      .mtg-workspace .mtg-tabpanel.active { display: contents; }
      .mtg-workspace .mtg-panel { background: #fff; border: 1px solid #ddd; border-radius: 8px; padding: 16px; height: fit-content; }
      html[dark] .mtg-workspace .mtg-panel { background: #212121; border-color: #3f3f3f; color: #f1f1f1; }
      .mtg-workspace .mtg-panel h2 { font-size: 14px; margin: 0 0 12px; color: #222; border-bottom: 1px solid #e0e0e0; padding-bottom: 8px; }
      html[dark] .mtg-workspace .mtg-panel h2 { color: #f1f1f1; border-color: #3f3f3f; }
      .mtg-workspace .mtg-section-title { font-size: 13px; font-weight: 600; color: #606060; margin: 16px 0 8px; }
      html[dark] .mtg-workspace .mtg-section-title { color: #aaaaaa; }

      /* table */
      .mtg-workspace .mtg-table { width: 100%; border-collapse: collapse; }
      .mtg-workspace .mtg-table th { text-align: left; font-size: 11px; text-transform: uppercase; color: #606060; padding: 8px 10px; border-bottom: 1px solid #e0e0e0; white-space: nowrap; }
      html[dark] .mtg-workspace .mtg-table th { color: #aaaaaa; border-color: #3f3f3f; }
      .mtg-workspace .mtg-table td { padding: 10px; border-bottom: 1px solid #e5e5e5; vertical-align: middle; font-size: 13px; }
      html[dark] .mtg-workspace .mtg-table td { border-color: #3f3f3f; }
      .mtg-workspace .mtg-table tr:hover { background: #f2f2f2; }
      html[dark] .mtg-workspace .mtg-table tr:hover { background: #2a2a2a; }
      .mtg-workspace .mtg-cell-avatar { width: 32px; height: 32px; border-radius: 50%; object-fit: cover; background: #e5e5e5; flex: 0 0 auto; }
      html[dark] .mtg-workspace .mtg-cell-avatar { background: #3f3f3f; }
      .mtg-workspace .mtg-cell-name { font-weight: 500; color: #222; }
      html[dark] .mtg-workspace .mtg-cell-name { color: #f1f1f1; }
      .mtg-workspace .mtg-cell-sub { font-size: 11px; color: #606060; }
      html[dark] .mtg-workspace .mtg-cell-sub { color: #aaaaaa; }

      .mtg-workspace .mtg-chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 10px; font-size: 11px; font-weight: 500; background: #f2f2f2; color: #222; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 150px; }
      html[dark] .mtg-workspace .mtg-chip { background: #2b2b2b; color: #f1f1f1; }
      .mtg-workspace .mtg-chip-group { background: #e8f0fe; color: #1a73e8; }
      html[dark] .mtg-workspace .mtg-chip-group { background: #1a3a5c; color: #9bb8f4; }

      .mtg-workspace .mtg-cell-actions { width: 110px; }
      .mtg-workspace .mtg-icon-btn { width: 28px; height: 28px; border: none; border-radius: 6px; background: #f2f2f2; color: #555; cursor: pointer; display: grid; place-items: center; }
      html[dark] .mtg-workspace .mtg-icon-btn { background: #303030; color: #aaa; }
      .mtg-workspace .mtg-icon-btn:hover { background: #e0e0e0; color: #222; }
      html[dark] .mtg-workspace .mtg-icon-btn:hover { background: #404040; color: #fff; }

      .mtg-workspace .mtg-cell-status { font-size: 12px; color: #606060; }
      html[dark] .mtg-workspace .mtg-cell-status { color: #aaa; }

      /* toolbar */
      .mtg-workspace .mtg-toolbar { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
      .mtg-workspace .mtg-search-wrap { position: relative; flex: 1; min-width: 200px; }
      .mtg-workspace .mtg-search { width: 100%; padding: 7px 10px 7px 32px; border: 1px solid #ccc; border-radius: 20px; font-size: 13px; background: #fff; }
      html[dark] .mtg-workspace .mtg-search { background: #212121; border-color: #3f3f3f; color: #f1f1f1; }
      .mtg-workspace .mtg-search-ico { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: #999; width: 16px; height: 16px; pointer-events: none; }
      .mtg-workspace .mtg-btn { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border: 1px solid #ccc; border-radius: 6px; background: #fff; color: #222; font-size: 13px; font-weight: 500; cursor: pointer; white-space: nowrap; }
      html[dark] .mtg-workspace .mtg-btn { background: #212121; border-color: #3f3f3f; color: #f1f1f1; }
      .mtg-workspace .mtg-btn:hover { background: #f2f2f2; }
      html[dark] .mtg-workspace .mtg-btn:hover { background: #2a2a2a; }
      .mtg-workspace .mtg-btn.primary { background: #065fd4; color: #fff; border-color: #065fd4; }
      .mtg-workspace .mtg-btn.primary:hover { background: #0550b5; }
      .mtg-workspace .mtg-btn.small { padding: 5px 10px; font-size: 12px; }
      .mtg-workspace .mtg-btn.danger { color: #d93025; border-color: #d93025; }
      .mtg-workspace .mtg-btn.danger:hover { background: #fdecec; }
      html[dark] .mtg-workspace .mtg-btn.danger:hover { background: #3a1a1a; }
      .mtg-workspace .mtg-btn[disabled] { opacity: 0.5; cursor: not-allowed; }

      .mtg-workspace .mtg-bulkbar { display: flex; align-items: center; gap: 10px; padding: 8px 12px; background: #e8f0fe; border: 1px solid #bbdefb; border-radius: 6px; margin-bottom: 12px; font-size: 13px; display: none; }
      html[dark] .mtg-workspace .mtg-bulkbar { background: #1a3a5c; border-color: #3d5afe; color: #e3f2fd; }

      .mtg-workspace .mtg-empty { padding: 40px 20px; text-align: center; color: #606060; }
      html[dark] .mtg-workspace .mtg-empty { color: #aaaaaa; }
      .mtg-workspace .mtg-empty-title { font-weight: 600; margin-bottom: 4px; }
      .mtg-workspace .mtg-empty-body { font-size: 13px; }

      .mtg-workspace .mtg-syncbar { display: flex; align-items: center; gap: 10px; padding: 8px 12px; border: 1px solid #e0e0e0; border-radius: 6px; background: #f9f9f9; margin-bottom: 12px; font-size: 13px; }
      html[dark] .mtg-workspace .mtg-syncbar { background: #212121; border-color: #3f3f3f; color: #f1f1f1; }
      .mtg-workspace .mtg-syncbar.syncing .mtg-dot { animation: spin 1s linear infinite; }
      @keyframes spin { to { transform: rotate(360deg); } }
      .mtg-workspace .mtg-dot { width: 8px; height: 8px; border-radius: 50%; background: #065fd4; display: inline-block; }
      html[dark] .mtg-workspace .mtg-dot { background: #3ea6ff; }

      /* dialog */
      .mtg-workspace .mtg-dialog { position: fixed; inset: 0; z-index: 2147483648; display: flex; align-items: center; justify-content: center; padding: 24px; }
      .mtg-workspace .mtg-dialog-backdrop { position: absolute; inset: 0; background: rgba(0,0,0,0.5); }
      .mtg-workspace .mtg-dialog-panel { position: relative; z-index: 1; background: #fff; border: 1px solid #ccc; border-radius: 8px; width: min(520px, 92vw); max-height: 85vh; overflow: auto; padding: 20px; box-shadow: 0 8px 24px rgba(0,0,0,0.2); }
      html[dark] .mtg-workspace .mtg-dialog-panel { background: #212121; border-color: #3f3f3f; color: #f1f1f1; }
      .mtg-workspace .mtg-dialog-head { margin-bottom: 12px; }
      .mtg-workspace .mtg-dialog-title { font-size: 16px; font-weight: 600; margin: 0 0 4px; }
      .mtg-workspace .mtg-dialog-desc { font-size: 13px; color: #606060; margin: 0; }
      html[dark] .mtg-workspace .mtg-dialog-desc { color: #aaa; }
      .mtg-workspace .mtg-dialog-field { margin-bottom: 12px; }
      .mtg-workspace .mtg-dialog-field label { display: block; font-size: 12px; color: #606060; margin-bottom: 4px; font-weight: 500; }
      html[dark] .mtg-workspace .mtg-dialog-field label { color: #aaa; }
      .mtg-workspace .mtg-dialog-input { width: 100%; padding: 7px 10px; border: 1px solid #ccc; border-radius: 6px; font-size: 13px; background: #fff; }
      html[dark] .mtg-workspace .mtg-dialog-input { background: #212121; border-color: #3f3f3f; color: #f1f1f1; }
      .mtg-workspace .mtg-dialog-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; padding-top: 12px; border-top: 1px solid #e0e0e0; }
      html[dark] .mtg-workspace .mtg-dialog-foot { border-color: #3f3f3f; }
      .mtg-workspace .mtg-dialog-error { color: #d93025; font-size: 12px; margin-top: 8px; display: none; }

      .mtg-workspace .mtg-select-row { display: flex; align-items: center; gap: 8px; padding: 6px 4px; border-radius: 4px; cursor: pointer; }
      .mtg-workspace .mtg-select-row:hover { background: #f2f2f2; }
      html[dark] .mtg-workspace .mtg-select-row:hover { background: #2a2a2a; }
      .mtg-workspace .mtg-select-indent { display: inline-block; }

      .mtg-workspace .mtg-toast { position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%); background: #323232; color: #fff; padding: 10px 16px; border-radius: 6px; font-size: 13px; z-index: 2147483649; pointer-events: none; opacity: 0; transition: opacity .2s; }
      .mtg-workspace .mtg-toast.show { opacity: 1; }
    `;
    const s = document.createElement('style');
    s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
  }

  function toast(workspace, msg, kind) {
    let t = workspace.shadowRoot.querySelector('.mtg-toast');
    if (!t) {
      t = h('div', { class: 'mtg-toast' });
      workspace.shadowRoot.appendChild(t);
    }
    t.textContent = msg;
    t.className = 'mtg-toast' + (kind === 'error' ? ' mtg-error' : '') + ' show';
    clearTimeout(t._t);
    t._t = setTimeout(() => { t.classList.remove('show'); }, 2200);
  }

  // --- Workspace class ---
  class MyTubeWorkspace {
    constructor() {
      this.host = document.createElement('div');
      this.host.id = 'mytube-groups-workspace';
      this.host.className = 'mtg-workspace';
      this.attachShadow();
      this.state = {
        view: 'groups',
        data: null,
        query: '',
        filterGroup: '',
        filterTag: '',
        selection: new Set(),
        syncAbort: null,
        darkMode: false,
        watchedStore: null,
        watchedSettings: Watched ? Watched.DEFAULT_SETTINGS : {},
      };
      this.bind();
    }

    attachShadow() {
      if (this.host.attachShadow) {
        this.shadow = this.host.attachShadow({ mode: 'closed', delegatesFocus: false });
      } else {
        this.shadow = this.host;
      }
      ensureStyle();
      this.shadow.appendChild(this.buildShell());
    }

    buildShell() {
      const shell = h('div', { class: 'mtg-shell' });
      const bar = h('div', { class: 'mtg-bar' });
      const brand = h('div', { class: 'mtg-brand', html: ICON.folder + '<span>TubeNexus AI</span>' });
      const title = h('span', { class: 'mtg-title', text: 'Subscription Manager' });
      const close = h('button', { class: 'mtg-btn-close', 'aria-label': 'Close manager', title: 'Close', html: ICON.close });
      bar.appendChild(brand);
      bar.appendChild(title);
      bar.appendChild(h('div', { class: 'mtg-spacer' }));
      bar.appendChild(close);
      shell.appendChild(bar);

      const tabs = h('div', { class: 'mtg-tabs' });
      const tabDefs = [
        { id: 'groups', label: 'Groups', icon: ICON.groups },
        { id: 'channels', label: 'Channels', icon: ICON.channels },
        { id: 'tags', label: 'Tags', icon: ICON.tags },
        { id: 'posts', label: 'Posts', icon: ICON.play },
        { id: 'backup', label: 'Backup', icon: ICON.backup },
        { id: 'settings', label: 'Settings', icon: ICON.settings },
        { id: 'feed', label: 'Feed', icon: ICON.play }
      ];
      for (const def of tabDefs) {
        const btn = h('button', { class: 'mtg-tab' + (def.id === this.state.view ? ' active' : ''), 'data-tab': def.id, type: 'button', 'aria-label': def.label }, [
          h('span', { html: def.icon, class: 'ico' }),
          h('span', { text: def.label })
        ]);
        tabs.appendChild(btn);
      }
      shell.appendChild(tabs);

      const body = h('div', { class: 'mtg-body' });
      shell.appendChild(body);

      close.addEventListener('click', () => this.close());
      for (const btn of tabs.querySelectorAll('.mtg-tab')) {
        btn.addEventListener('click', () => this.switchView(btn.dataset.tab));
      }

      this.panelsContainer = body;
      this.renderPanels();
      return shell;
    }

    renderPanels() {
      if (!this.panelsContainer) return;
      this.panelsContainer.textContent = '';
      const panel = h('div', { class: 'mtg-panel' + (this.state.view === this.state.view ? ' active' : '') });
      this.panelsContainer.appendChild(panel);
      this.renderPanelContent(panel);
    }

    renderPanelContent(panel) {
      const v = this.state.view;
      if (v === 'groups') this.renderGroups(panel);
      else if (v === 'channels') this.renderChannels(panel);
      else if (v === 'tags') this.renderTags(panel);
      else if (v === 'backup') this.renderBackup(panel);
      else if (v === 'settings') this.renderSettings(panel);
      else if (v === 'feed') this.renderFeed(panel);
      else if (v === 'posts') this.renderPosts(panel);
    }

    switchView(id) {
      this.state.view = id;
      // update tab active states
      const tabs = this.host.shadowRoot ? this.host.shadowRoot.querySelectorAll('.mtg-tab') : this.host.querySelectorAll('.mtg-tab');
      for (const t of tabs) {
        if (t.dataset.tab === id) t.classList.add('active'); else t.classList.remove('active');
      }
      this.renderPanels();
    }

    close() {
      if (this.host.parentNode) this.host.parentNode.removeChild(this.host);
      globalThis.__mytubeWorkspace = null;
    }

    // ---- data ----
    async loadData() {
      try {
        const api = ext();
        if (!api || !api.storage) return null;
        const raw = await new Promise((resolve, reject) => {
          api.storage.local.get(Core.STORAGE_KEY, (res) => {
            const e = api.runtime && api.runtime.lastError;
            if (e) reject(new Error(e.message)); else resolve(res || {});
          });
        });
        this.state.data = Core.normalizeData(raw[Core.STORAGE_KEY]);
      } catch (e) {
        console.error('[MyTube][workspace] loadData', e);
        this.state.data = null;
      }
    }

    async mutate(fn) {
      const api = ext();
      const raw = await new Promise((resolve, reject) => {
        api.storage.local.get(Core.STORAGE_KEY, (res) => {
          const e = api.runtime && api.runtime.lastError;
          if (e) reject(new Error(e.message)); else resolve(res || {});
        });
      });
      const data = Core.normalizeData(raw[Core.STORAGE_KEY]);
      const result = fn(data);
      await new Promise((resolve, reject) => {
        api.storage.local.set({ [Core.STORAGE_KEY]: Core.normalizeData(data) }, () => {
          const e = api.runtime && api.runtime.lastError;
          if (e) reject(new Error(e.message)); else resolve();
        });
      });
      this.state.data = data;
      return result;
    }

    // ---- render groups ----
    renderGroups(panel) {
      panel.textContent = '';
      const data = this.state.data || { groups: {}, channels: {}, tags: {} };
      const roots = Core.buildGroupTree(data.groups);
      const rows = Core.flattenTree(roots);

      panel.appendChild(h('h2', { text: 'Groups' }));
      panel.appendChild(h('p', { class: 'mtg-section-title', text: 'Nested groups. Drag to reorder.' }));

      const createRow = h('div', { style: 'display:flex;gap:6px;margin-bottom:14px;' });
      const input = h('input', { class: 'mtg-dialog-input', type: 'text', placeholder: 'New group name' });
      const btn = h('button', { class: 'mtg-btn primary', text: 'Create' });
      createRow.appendChild(input);
      createRow.appendChild(btn);
      panel.appendChild(createRow);

      const tree = h('ul', { class: 'mtg-tree', style: 'list-style:none;margin:0;padding:0;' });
      if (!rows.length) {
        tree.appendChild(h('div', { class: 'mtg-empty', text: 'No groups yet. Create one above.' }));
      } else {
        for (const row of rows) {
          tree.appendChild(this.buildGroupRow(row, data));
        }
      }
      panel.appendChild(tree);

      btn.addEventListener('click', async () => {
        const name = input.value.trim();
        if (!name) return;
        try {
          await this.mutate((d) => Core.createGroup(d, name));
          input.value = '';
          this.renderGroups(panel);
          toast(this.shadow, 'Group created');
        } catch (e) { toast(this.shadow, e.message || 'Create failed', 'error'); }
      });
    }

    buildGroupRow(row, data) {
      const li = h('li', { style: 'display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:6px;' });
      li.style.paddingLeft = (8 + row.depth * 14) + 'px';
      const caret = h('button', { class: 'mtg-icon-btn', html: ICON.chevronDown, style: 'width:22px;height:22px;font-size:12px;' });
      const Icons = globalThis.TubeNexusIcons;
      const g = data && data.groups ? data.groups[row.id] : null;
      const iconHtml = (Icons && g && !g.iconHidden && g.icon)
        ? Icons.renderIconMarkup(g.icon, { size: 15, color: g.iconColor, hidden: g.iconHidden, className: 'tn-group-icon' })
        : '';
      const iconSpan = iconHtml ? h('span', { html: iconHtml, style: 'display:inline-flex;align-items:center;flex:0 0 auto;' }) : null;
      const name = h('span', { class: 'mtg-cell-name', text: row.name, style: 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;' });
      const count = h('span', { text: String(row.channelCount), style: 'font-size:11px;color:#606060;background:#f2f2f2;padding:1px 6px;border-radius:10px;' });
      const uwCount = h('span', { text: '—', style: 'font-size:11px;color:#9aa0a6;background:#f2f2f2;padding:1px 6px;border-radius:10px;margin-left:4px;' });
      li.appendChild(caret); if (iconSpan) li.appendChild(iconSpan); li.appendChild(name); li.appendChild(count); li.appendChild(uwCount);

      // Unwatched counter (cached vs complete)
      const WatchedStore = this.state.watchedStore;
      const Feed = globalThis.TubeNexusFeed;
      if (WatchedStore && Feed) {
        const chIds = [];
        const g = data.groups[row.id];
        if (g && g.channels) chIds.push(...g.channels);
        // include descendant group channels
        const seen = new Set([row.id]);
        const stack = [row.id];
        while (stack.length) {
          const cur = stack.pop();
          for (const [id, gg] of Object.entries(data.groups || {})) {
            if (gg.parentId === cur && !seen.has(id)) { seen.add(id); stack.push(id); if (gg.channels) chIds.push(...gg.channels); }
          }
        }
        const feedVideoIdsByChannel = {};
        for (const cid of chIds) {
          const ch = data.channels[cid];
          if (ch && ch.lastPublishedAt !== null) {
            // use cached videos if available
            feedVideoIdsByChannel[cid] = ch._feedVideos || [];
          }
        }
        const unwatched = Watched.unwatchedCountForGroup(row.id, data.groups, data.channels, WatchedStore, feedVideoIdsByChannel);
        uwCount.textContent = unwatched + ' unwatched';
        const _isDark = document.documentElement.hasAttribute('dark') || document.body.hasAttribute('dark');
        uwCount.style.color = _isDark ? '#aaa' : '#606060';
        uwCount.style.background = _isDark ? '#3f3f3f' : '#f2f2f2';
        uwCount.style.fontSize = '11px';
        uwCount.style.padding = '1px 6px';
        uwCount.style.borderRadius = '10px';
        uwCount.style.marginLeft = '4px';
      }

      li.addEventListener('click', () => {
        this.state.selection.clear();
        this.switchView('channels');
      });
      return li;
    }

    // ---- render channels ----
    async renderChannels(panel) {
      panel.textContent = '';
      const data = this.state.data || { groups: {}, channels: {}, tags: {} };
      const list = Core.filterChannels(data.channels, { query: this.state.query, sort: 'name' });

      panel.appendChild(h('h2', { text: 'Channels' }));

      const toolbar = h('div', { class: 'mtg-toolbar' });
      const searchWrap = h('div', { class: 'mtg-search-wrap', html: ICON.search + '<input class="mtg-search" type="search" placeholder="Search channels">' });
      const searchIco = searchWrap.firstElementChild;
      const searchInput = searchWrap.querySelector('input');
      searchWrap.insertBefore(h('span', { html: ICON.search, class: 'mtg-search-ico' }), searchInput);
      searchIco.remove();
      toolbar.appendChild(searchWrap);
      const btnSync = h('button', { class: 'mtg-btn primary', html: ICON.sync + '<span>Sync</span>', type: 'button' });
      toolbar.appendChild(btnSync);
      panel.appendChild(toolbar);

      const syncBar = h('div', { class: 'mtg-syncbar', hidden: true });
      syncBar.innerHTML = '<span class="mtg-dot"></span><span id="mtg-sync-text">Syncing…</span>';
      panel.appendChild(syncBar);

      const tableWrap = h('div', { style: 'overflow:auto;' });
      const table = h('table', { class: 'mtg-table' });
      table.innerHTML = `
        <thead>
          <tr>
            <th style="width:36px;"><input type="checkbox" id="mtg-chk-all"></th>
            <th>Channel</th>
            <th style="width:180px;">Groups</th>
            <th style="width:120px;">Status</th>
            <th style="width:140px;">Actions</th>
          </tr>
        </thead>
        <tbody id="mtg-channels-body"></tbody>
      `;
      tableWrap.appendChild(table);
      panel.appendChild(tableWrap);

      const body = table.querySelector('#mtg-channels-body');
      const chkAll = table.querySelector('#mtg-chk-all');

      const renderRows = () => {
        body.textContent = '';
        const frag = document.createDocumentFragment();
        for (const ch of list) {
          const tr = h('tr');
          const groupIds = ch.groups || [];
          const Icons = globalThis.TubeNexusIcons;
          const groupChips = groupIds.map((gid) => data.groups[gid]).filter(Boolean).slice(0, 2).map((g) => {
            const ic = (Icons && !g.iconHidden && g.icon)
              ? Icons.renderIconMarkup(g.icon, { size: 12, color: g.iconColor, hidden: g.iconHidden, className: 'tn-group-icon' })
              : '';
            return '<span class="mtg-chip mtg-chip-group">' + ic + esc(g.name) + '</span>';
          }).join('');
          const watched = (ch.watched || []).length;
          const statusHtml = '<span class="mtg-cell-status">' + (watched ? watched + ' watched' : 'Active') + '</span>';
          const actionHtml =
            '<button class="mtg-icon-btn" data-act="groups" data-id="' + esc(ch.id) + '" title="Set groups" aria-label="Set groups">' + ICON.folder + '</button>' +
            '<button class="mtg-icon-btn" data-act="add-new-group" data-id="' + esc(ch.id) + '" title="Add to new group" aria-label="Add to new group">' + ICON.plus + '</button>' +
            '<button class="mtg-icon-btn" data-act="remove-all" data-id="' + esc(ch.id) + '" title="Remove from all groups" aria-label="Remove from all groups">' + ICON.warning + '</button>' +
            '<button class="mtg-icon-btn" data-act="unsub" data-id="' + esc(ch.id) + '" title="Unsubscribe" aria-label="Unsubscribe">' + ICON.trash + '</button>';
          tr.innerHTML =
            '<td><input type="checkbox" data-check="' + esc(ch.id) + '"></td>' +
            '<td><div style="display:flex;align-items:center;gap:10px;min-width:0;"><img class="mtg-cell-avatar" src="' + esc(ch.icon || '') + '" onerror="this.style.display=\'none\'" alt=""><div class="mtg-cell-name" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;">' + esc(ch.title) + '</div><div class="mtg-cell-sub">' + esc(ch.handle || ch.id) + '</div></div></td>' +
            '<td><div class="chips" style="display:flex;flex-wrap:wrap;gap:4px;">' + (groupChips || '<span style="font-size:11px;color:#999;">None</span>') + '</div></td>' +
            '<td class="mtg-cell-status">' + statusHtml + '</td>' +
            '<td class="mtg-cell-actions">' + actionHtml + '</td>';
          frag.appendChild(tr);
        }
        body.appendChild(frag);
        chkAll.checked = list.length > 0 && list.every((c) => this.state.selection.has(c.id));
      };
      renderRows();

      searchInput.addEventListener('input', () => {
        this.state.query = searchInput.value.trim().toLowerCase();
        renderRows();
      });

      btnSync.addEventListener('click', () => this.doSync(syncBar));

      table.addEventListener('change', (ev) => {
        const cb = ev.target.closest('[data-check]');
        if (!cb) return;
        if (cb.checked) this.state.selection.add(cb.dataset.check); else this.state.selection.delete(cb.dataset.check);
        chkAll.checked = list.length > 0 && list.every((c) => this.state.selection.has(c.id));
      });
      chkAll.addEventListener('change', () => {
        if (chkAll.checked) for (const c of list) this.state.selection.add(c.id);
        else this.state.selection.clear();
        renderRows();
      });

      table.addEventListener('click', async (ev) => {
        const act = ev.target.closest('[data-act]');
        if (!act) return;
        if (act.dataset.act === 'groups') await this.openSetGroups(act.dataset.id, panel);
        else if (act.dataset.act === 'add-new-group') await this.addToNewGroup(act.dataset.id, panel);
        else if (act.dataset.act === 'remove-all') await this.removeFromAllGroups(act.dataset.id, panel);
        else if (act.dataset.act === 'unsub') await this.doUnsubscribe(act.dataset.id);
      });
    }

    // ---- render tags ----
    renderTags(panel) {
      panel.textContent = '';
      const data = this.state.data || { groups: {}, channels: {}, tags: {} };
      const tags = Object.values(data.tags || {}).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      panel.appendChild(h('h2', { text: 'Tags' }));
      if (!tags.length) { panel.appendChild(h('div', { class: 'mtg-empty', text: 'No tags yet.' })); return; }
      const grid = h('div', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;' });
      for (const tag of tags) {
        const card = h('div', { class: 'mtg-panel', style: 'padding:12px;' });
        card.innerHTML =
          '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;"><span style="width:10px;height:10px;border-radius:4px;display:inline-block;background:' + esc(tag.color) + '"></span><strong>' + esc(tag.name) + '</strong><span style="margin-left:auto;font-size:11px;color:#606060;">' + (tag.channelIds || []).length + ' channel' + ((tag.channelIds || []).length === 1 ? '' : 's') + '</span></div>' +
          '<div style="font-size:12px;color:#606060;">No channels tagged yet.</div>';
        grid.appendChild(card);
      }
      panel.appendChild(grid);
    }

    // ---- render backup ----
    renderBackup(panel) {
      panel.textContent = '';
      const data = this.state.data || { groups: {}, channels: {}, tags: {} };
      panel.appendChild(h('h2', { text: 'Backup' }));
      const row = h('div', { style: 'display:flex;gap:16px;flex-wrap:wrap;' });
      const stat = (label, value) => h('div', { style: 'flex:1;min-width:120px;background:#f2f2f2;padding:12px;border-radius:6px;' }, [
        h('div', { style: 'font-size:11px;color:#606060;text-transform:uppercase;letter-spacing:.06em;' }, label),
        h('div', { style: 'font-size:18px;font-weight:600;color:#222;' }, value)
      ]);
      row.appendChild(stat('Groups', Object.keys(data.groups || {}).length));
      row.appendChild(stat('Channels', Object.keys(data.channels || {}).length));
      row.appendChild(stat('Tags', Object.keys(data.tags || {}).length));
      panel.appendChild(row);
      const btns = h('div', { style: 'margin-top:14px;display:flex;gap:8px;' });
      const exp = h('button', { class: 'mtg-btn primary', text: 'Download JSON', type: 'button' });
      exp.addEventListener('click', async () => {
        try {
          const api = ext();
          const raw = await new Promise((resolve, reject) => {
            api.storage.local.get(Core.STORAGE_KEY, (res) => {
              const e = api.runtime && api.runtime.lastError;
              if (e) reject(new Error(e.message)); else resolve(res || {});
            });
          });
          const json = JSON.stringify(Core.normalizeData(raw[Core.STORAGE_KEY]), null, 2);
          const blob = new Blob([json], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url; a.download = 'mytube-groups-backup.json'; document.body.appendChild(a); a.click(); a.remove();
          URL.revokeObjectURL(url);
          toast(this.shadow, 'Backup downloaded');
        } catch (e) { toast(this.shadow, e.message || 'Export failed', 'error'); }
      });
      btns.appendChild(exp);
      panel.appendChild(btns);
    }

    // ---- render settings ----
    renderSettings(panel) {
      panel.textContent = '';
      panel.appendChild(h('h2', { text: 'Settings' }));
      panel.appendChild(h('p', { class: 'mtg-section-title', text: 'Appearance' }));
      const row = h('div', { style: 'display:flex;align-items:center;gap:10px;margin-bottom:16px;' });
      const btn = h('button', { class: 'mtg-btn', text: this.state.darkMode ? 'Light theme' : 'Dark theme', type: 'button' });
      btn.addEventListener('click', () => {
        this.state.darkMode = !this.state.darkMode;
        const html = document.documentElement;
        if (this.state.darkMode) html.setAttribute('dark', 'true'); else html.removeAttribute('dark');
        btn.textContent = this.state.darkMode ? 'Light theme' : 'Dark theme';
      });
      row.appendChild(btn);
      panel.appendChild(row);
    }

    // ---- render feed ----
    async renderFeed(panel) {
      panel.textContent = '';
      const data = this.state.data || { groups: {}, channels: {}, tags: {} };

      const Feed = globalThis.TubeNexusFeed;
      if (!Feed) {
        panel.appendChild(h('h2', { text: 'Nexus Feed' }));
        panel.appendChild(h('div', { class: 'mtg-empty', text: 'Feed module not loaded. Please reload the extension.' }));
        return;
      }

      panel.appendChild(h('h2', { text: 'Nexus Feed' }));

      // Group selector
      const groups = Object.values(data.groups || {}).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      const selWrap = h('div', { style: 'display:flex;align-items:center;gap:10px;margin-bottom:14px;' });
      const label = h('span', { text: 'Group:', style: 'font-size:12px;color:#606060;white-space:nowrap;' });
      html[dark] && label;
      const select = h('select', { class: 'mtg-dialog-input', style: 'width:220px;' });
      const defaultOpt = h('option', { value: '', text: 'Select a group…' });
      select.appendChild(defaultOpt);
      for (const g of groups) {
        select.appendChild(h('option', { value: g.id, text: g.name }));
      }
      selWrap.appendChild(label); selWrap.appendChild(select);
      panel.appendChild(selWrap);

      const feedBody = h('div', { id: 'mtg-workspace-feed-body', style: 'width:100%;min-height:400px;' });
      panel.appendChild(feedBody);

      const toolbar = h('div', { class: 'mtg-toolbar', style: 'margin-top:14px;flex-wrap:wrap;' });
      const gridBtn = h('button', { class: 'mtg-btn primary', text: 'Grid View', type: 'button' });
      const listBtn = h('button', { class: 'mtg-btn', text: 'List View', type: 'button' });
      const refreshBtn = h('button', { class: 'mtg-btn', html: ICON.sync + '<span>Refresh</span>', type: 'button' });
      toolbar.appendChild(gridBtn); toolbar.appendChild(listBtn); toolbar.appendChild(refreshBtn);
      panel.appendChild(toolbar);

      let abortCtrl = null;
      let currentVideos = [];

      const render = (groupId, query) => {
        feedBody.textContent = '';
        let list = currentVideos;
        if (query) {
          const q = query.toLowerCase();
          list = list.filter((v) => String(v.title || '').toLowerCase().includes(q) || String(v.channelTitle || '').toLowerCase().includes(q));
        }
        if (!list.length) {
          feedBody.appendChild(h('div', { class: 'mtg-empty', text: 'No videos found. Select a group and click Refresh.' }));
          return;
        }
        const grid = h('div', { class: 'mtg-feed-grid', style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:16px;' });
        for (const v of list) {
          const chId = v.channelId || '';
          const ch = data.channels[chId] || { id: chId, title: v.channelTitle || 'Unknown Channel', icon: '' };
          grid.appendChild(renderWorkspaceFeedCard(v, ch));
        }
        feedBody.appendChild(grid);
      };

      const load = async (groupId) => {
        abortCtrl?.abort();
        abortCtrl = new AbortController();
        feedBody.textContent = '';
        feedBody.appendChild(h('div', { class: 'mtg-empty', text: 'Loading videos…' }));

        const fetchFn = async (channelId) => {
          try {
            const res = await fetch(Feed.RSS_BASE + channelId, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: abortCtrl.signal });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const text = await res.text();
            return Feed.parseRSSFeed(text);
          } catch (e) {
            if (e.name === 'AbortError') throw e;
            return [];
          }
        };

        try {
          const result = await Feed.fetchGroupVideos(data.groups, groupId, fetchFn, { signal: abortCtrl.signal, concurrency: Feed.DEFAULT_CONCURRENCY });
          currentVideos = result.videos;
          render(groupId, '');
        } catch (e) {
          if (e.name === 'AbortError') return;
          feedBody.textContent = '';
          feedBody.appendChild(h('div', { class: 'mtg-empty', text: 'Failed to load: ' + esc(e.message || String(e)) }));
        }
      };

      select.addEventListener('change', () => {
        const gid = select.value;
        if (!gid) { currentVideos = []; feedBody.textContent = ''; return; }
        load(gid);
      });

      gridBtn.addEventListener('click', () => { render(select.value, ''); });
      listBtn.addEventListener('click', () => { render(select.value, ''); });
      refreshBtn.addEventListener('click', () => {
        const gid = select.value;
        if (gid) load(gid);
      });
    }

    renderWorkspaceFeedCard(video, channelInfo) {
      const pubText = video.pubMs ? new Date(video.pubMs).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '';
      const viewsText = video.viewCount !== undefined ? video.viewCount + ' views' : '';
      const contentType = video.link && video.link.includes('/shorts/') ? 'Shorts' : 'Video';
      const typeColor = video.link && video.link.includes('/shorts/') ? '#7c4dff' : '#065fd4';

      const card = h('div', { class: 'mtg-feed-card', style: 'height:260px;' });
      const thumbWrap = h('div', { class: 'mtg-feed-thumb-wrap' });
      const thumb = h('img', { class: 'mtg-feed-thumb', src: video.thumbnail || '', alt: '', loading: 'lazy' });
      thumb.onerror = function () { this.style.display = 'none'; };
      const typeBadge = h('span', { class: 'mtg-feed-type-badge', text: contentType, style: 'background:' + typeColor + ';' });
      thumbWrap.appendChild(thumb); thumbWrap.appendChild(typeBadge);

      const body = h('div', { class: 'mtg-feed-card-body', style: 'padding:8px;' });
      const channelRow = h('div', { class: 'mtg-feed-channel-row', style: 'margin-bottom:6px;' });
      const avatar = h('img', { class: 'mtg-feed-avatar', src: channelInfo.icon || '', alt: '' });
      avatar.onerror = function () { this.style.display = 'none'; };
      const channelInfoDiv = h('div', { class: 'mtg-feed-channel-info' });
      const channelName = h('span', { class: 'mtg-feed-channel-name', text: channelInfo.title || channelInfo.id });
      const pubDate = h('span', { class: 'mtg-feed-pub-date', text: pubText });
      channelInfoDiv.appendChild(channelName); channelInfoDiv.appendChild(pubDate);
      channelRow.appendChild(avatar); channelRow.appendChild(channelInfoDiv);

      const title = h('h2', { class: 'mtg-feed-title', text: video.title || 'Unknown' });
      const meta = h('div', { class: 'mtg-feed-meta' });
      if (viewsText) meta.appendChild(h('span', { text: viewsText }));

      const actions = h('div', { class: 'mtg-feed-actions' });
      const openBtn = h('button', { class: 'mtg-feed-action-btn', 'aria-label': 'Open video', title: 'Open video', html: ICON.play });
      const newTabBtn = h('button', { class: 'mtg-feed-action-btn', 'aria-label': 'Open in new tab', title: 'Open in new tab', html: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>' });
      openBtn.addEventListener('click', (e) => { e.stopPropagation(); if (video.link) window.location.href = video.link; });
      newTabBtn.addEventListener('click', (e) => { e.stopPropagation(); if (video.link) window.open(video.link, '_blank'); });
      actions.appendChild(openBtn); actions.appendChild(newTabBtn);

      body.appendChild(channelRow); body.appendChild(title); body.appendChild(meta); body.appendChild(actions);
      card.appendChild(thumbWrap); card.appendChild(body);

      card.addEventListener('click', () => { if (video.link) window.location.href = video.link; });
      return card;
    }

    // ---- sync ----
    // Classify runtime errors into guided user-facing categories.
    classifyError(e) {
      const m = (e && e.message) ? String(e.message) : String(e);
      const lower = m.toLowerCase();
      if (lower.includes('permission') || lower.includes('not authorized') || lower.includes('host permission')) return 'permission';
      if (lower.includes('tabs') || lower.includes('tab')) return 'messaging';
      if (lower.includes('timed out')) return 'timeout';
      if (lower.includes('discovery')) return 'discovery';
      if (lower.includes('page') || lower.includes('youtube')) return 'page-readiness';
      return 'unknown';
    }

    async doSync(syncBar) {
      const api = ext();
      if (!api || !api.runtime) { toast(this.shadow, 'Extension API unavailable', 'error'); return; }

      syncBar.hidden = false;
      syncBar.classList.add('syncing');
      const syncText = syncBar.querySelector('#mtg-sync-text');
      syncText.textContent = 'Loading cached channels…';

      // 1. Display cached channels immediately from local storage.
      let cachedChannels = [];
      try {
        const raw = await new Promise((resolve, reject) => {
          api.storage.local.get(Core.STORAGE_KEY, (res) => {
            const err = api.runtime && api.runtime.lastError;
            if (err) reject(new Error(err.message)); else resolve(res || {});
          });
        });
        const data = Core.normalizeData(raw[Core.STORAGE_KEY]);
        cachedChannels = Object.values(data.channels || {});
      } catch (e) {
        cachedChannels = [];
      }
      if (cachedChannels.length) {
        syncText.textContent = cachedChannels.length + ' cached channels ready.';
        toast(this.shadow, cachedChannels.length + ' cached channels loaded');
      }

      // 2. Request direct manual discovery from the active YouTube tab.
      syncText.textContent = 'Opening YouTube subscriptions page…';
      const abort = new AbortController();
      this.state.syncAbort = abort;

      if (!api || !api.tabs || !api.runtime) {
        throw new Error('Browser tabs API unavailable');
      }

      const [tab] = await api.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.url) {
        throw new Error('No active tab found.');
      }

      if (!/^https:\/\/(www\.)?youtube\.com\/feed\/channels/i.test(tab.url)) {
        throw new Error("Open YouTube's subscriptions page first (https://www.youtube.com/feed/channels), then click Sync.");
      }

      syncText.textContent = 'Discovering subscriptions…';
      console.log('[MyTube][workspace] doSync: sending mytube-discover-subscriptions to active tab ' + tab.id);

      try {
        const response = await this.withTimeout(
          new Promise((resolve, reject) => {
            api.tabs.sendMessage(tab.id, { type: 'mytube-discover-subscriptions' }, (result) => {
              const err = api.runtime && api.runtime.lastError;
              if (err) reject(new Error(err.message));
              else resolve(result);
            });
          }),
          30000,
          'active-tab discovery'
        );

        if (abort.signal.aborted) {
          syncText.textContent = 'Sync cancelled.';
          toast(this.shadow, 'Sync cancelled');
          return;
        }

        if (!response) throw new Error('No response from background discovery controller.');
        if (response.error) throw new Error(response.error);

        const channels = response.channels || [];
        syncText.textContent = 'Discovered ' + channels.length + ' channels. Syncing…';

        const summary = await this.mutate((data) => {
          const Core2 = globalThis.MyTubeCore;
          let upserted = 0, updated = 0;
          for (const ch of channels) {
            const prev = data.channels[ch.id];
            Core2.upsertChannel(data, ch);
            if (!prev) upserted++; else updated++;
          }
          return { upserted, updated, total: channels.length };
        });

        if (abort.signal.aborted) {
          syncText.textContent = 'Sync cancelled.';
          toast(this.shadow, 'Sync cancelled');
          return;
        }

        syncText.textContent = 'Synced ' + summary.upserted + ' new · ' + summary.updated + ' updated';
        toast(this.shadow, 'Sync complete');
      } catch (e) {
        if (abort.signal.aborted) {
          syncText.textContent = 'Sync cancelled.';
          toast(this.shadow, 'Sync cancelled');
          return;
        }
        const kind = this.classifyError(e);
        let userMsg = e.message || String(e);
        if (kind === 'permission') userMsg = 'Host permission missing for youtube.com. Check extension permissions.';
        else if (kind === 'timeout') userMsg = 'Discovery timed out. Try again from a YouTube page.';
        else if (kind === 'discovery') userMsg = 'Discovery failed: ' + userMsg;
        else if (kind === 'page-readiness') userMsg = 'YouTube page not ready. Open youtube.com and try again.';
        else if (kind === 'messaging') userMsg = 'Background controller unavailable. Reload the extension.';
        syncText.textContent = 'Sync failed: ' + userMsg;
        syncBar.classList.remove('syncing');
        toast(this.shadow, userMsg, 'error');
      } finally {
        this.state.syncAbort = null;
        syncBar.classList.remove('syncing');
        setTimeout(() => { syncBar.hidden = true; }, 2500);
      }
    }

    withTimeout(promise, ms, what) {
      let timer;
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(what + ' timed out after ' + ms + 'ms')), ms);
      });
      return Promise.race([promise, timeout]).then((v) => { clearTimeout(timer); return v; });
    }

    // ---- set groups dialog ----
    async openSetGroups(channelId, panel) {
      const data = this.state.data;
      if (!data) return;
      const channel = data.channels[channelId];
      if (!channel) return;
      const rows = Core.flattenTree(Core.buildGroupTree(data.groups));
      const picked = new Set(channel.groups || []);

      const dlg = h('div', { class: 'mtg-dialog' });
      const backdrop = h('div', { class: 'mtg-dialog-backdrop' });
      const panelDlg = h('div', { class: 'mtg-dialog-panel' });
      panelDlg.innerHTML =
        '<div class="mtg-dialog-head"><h2 class="mtg-dialog-title">Groups for ' + esc(channel.title) + '</h2><p class="mtg-dialog-desc">Tick every group this channel belongs to.</p></div>' +
        '<div class="mtg-dialog-field"><div id="mtg-pick-list"></div></div>' +
        '<p class="mtg-dialog-error" id="mtg-dialog-error"></p>' +
        '<div class="mtg-dialog-foot"><button class="mtg-btn" type="button">Cancel</button><button class="mtg-btn primary" type="button">Save</button></div>';
      dlg.appendChild(backdrop);
      dlg.appendChild(panelDlg);
      this.shadow.appendChild(dlg);

      const pickList = panelDlg.querySelector('#mtg-pick-list');
      for (const row of rows) {
        const label = h('label', { class: 'mtg-select-row', style: 'paddingLeft:' + (20 + row.depth * 16) + 'px' });
        const cb = h('input', { type: 'checkbox', value: row.id });
        cb.checked = picked.has(row.id);
        cb.addEventListener('change', () => { if (cb.checked) picked.add(row.id); else picked.delete(row.id); });
        const span = h('span', { text: row.name });
        label.appendChild(cb); label.appendChild(span); pickList.appendChild(label);
      }

      const cancel = panelDlg.querySelector('.mtg-btn:not(.primary)');
      const save = panelDlg.querySelector('.mtg-btn.primary');
      const closeDlg = () => { dlg.remove(); };
      cancel.addEventListener('click', closeDlg);
      backdrop.addEventListener('click', closeDlg);
      save.addEventListener('click', async () => {
        try {
          await this.mutate((d) => Core.setChannelGroups(d, channelId, [...picked]));
          closeDlg();
          this.renderChannels(panel);
          toast(this.shadow, 'Groups updated');
        } catch (e) { panelDlg.querySelector('#mtg-dialog-error').textContent = e.message || 'Save failed'; panelDlg.querySelector('#mtg-dialog-error').style.display = 'block'; }
      });
    }

    // ---- unsubscribe ----
    async doUnsubscribe(channelId) {
      const data = this.state.data;
      if (!data) return;
      const ch = data.channels[channelId];
      if (!ch) return;
      const ok = confirm('Unsubscribe from "' + ch.title + '"? This only removes the channel from your local TubeNexus AI records (it does not unsubscribe on YouTube).');
      if (!ok) return;
      try {
        await this.mutate((d) => Core.removeChannel(d, channelId));
        this.renderChannels(this.panelsContainer.querySelector('.mtg-panel'));
        toast(this.shadow, 'Removed from local records');
      } catch (e) { toast(this.shadow, e.message || 'Remove failed', 'error'); }
    }

    // ---- add to new group ----
    async addToNewGroup(channelId, panel) {
      const data = this.state.data;
      if (!data || !data.channels[channelId]) return;
      const ch = data.channels[channelId];
      const name = prompt('New group name for "' + ch.title + '":');
      if (!name || !name.trim()) return;
      try {
        await this.mutate((d) => {
          const gid = Core.createGroup(d, name.trim());
          Core.addChannelToGroup(d, channelId, gid);
          return gid;
        });
        this.renderChannels(panel);
        toast(this.shadow, 'Added to new group');
      } catch (e) { toast(this.shadow, e.message || 'Create failed', 'error'); }
    }

    // ---- remove from all groups ----
    async removeFromAllGroups(channelId, panel) {
      const data = this.state.data;
      if (!data || !data.channels[channelId]) return;
      const ch = data.channels[channelId];
      const ok = confirm('Remove "' + ch.title + '" from all groups? The channel record is kept.');
      if (!ok) return;
      try {
        await this.mutate((d) => Core.setChannelGroups(d, channelId, []));
        this.renderChannels(panel);
        toast(this.shadow, 'Removed from all groups');
      } catch (e) { toast(this.shadow, e.message || 'Remove failed', 'error'); }
    }

    // ---- render posts (Community Pulse fallback) ----
    async renderPosts(panel) {
      panel.textContent = '';
      const Community = globalThis.TubeNexusCommunity;
      if (!Community) {
        panel.appendChild(h('h2', { text: 'Community Posts' }));
        panel.appendChild(h('div', { class: 'mtg-empty', text: 'Community module not loaded. Please reload the extension.' }));
        return;
      }

      panel.appendChild(h('h2', { text: 'Community Posts' }));

      const notice = h('div', { class: 'mtg-fallback-notice' }, [
        h('span', { text: 'No authorized public feed for YouTube community posts.' }),
        h('span', { text: 'Links open each channel’s Posts page on YouTube.' })
      ]);
      panel.appendChild(notice);

      const toolbar = h('div', { class: 'mtg-toolbar' });
      const searchWrap = h('div', { class: 'mtg-search-wrap', html: '<span class="mtg-search-ico">' + ICON.search + '</span><input class="mtg-search" type="search" placeholder="Search posts">' });
      toolbar.appendChild(searchWrap);
      const refreshBtn = h('button', { class: 'mtg-btn secondary', html: ICON.sync + '<span>Refresh</span>', type: 'button' });
      toolbar.appendChild(refreshBtn);
      panel.appendChild(toolbar);

      const readControls = h('div', { class: 'mtg-read-controls' });
      const markAllBtn = h('button', { class: 'mtg-btn small', text: 'Mark all read', type: 'button' });
      const unreadOnlyBtn = h('button', { class: 'mtg-btn small', text: 'Unread only', type: 'button' });
      const countBadge = h('span', { class: 'mtg-count-badge', text: '0 posts' });
      readControls.appendChild(countBadge); readControls.appendChild(markAllBtn); readControls.appendChild(unreadOnlyBtn);
      panel.appendChild(readControls);

      const postsBody = h('div', { id: 'mtg-workspace-posts-body', style: 'min-height:400px;' });
      panel.appendChild(postsBody);

      const data = this.state.data || { groups: {}, channels: {}, tags: {} };
      const groups = Object.values(data.groups || {}).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      const selWrap = h('div', { style: 'display:flex;align-items:center;gap:10px;margin-bottom:14px;' });
      const label = h('span', { text: 'Group:', style: 'font-size:12px;color:#606060;white-space:nowrap;' });
      const select = h('select', { class: 'mtg-dialog-input', style: 'width:220px;' });
      const defaultOpt = h('option', { value: '', text: 'Select a group…' });
      select.appendChild(defaultOpt);
      for (const g of groups) {
        select.appendChild(h('option', { value: g.id, text: g.name }));
      }
      selWrap.appendChild(label); selWrap.appendChild(select);
      panel.appendChild(selWrap);

      let abortCtrl = null;
      let currentPosts = [];
      let unreadOnly = false;
      let readStore = null;

      // Wire up read store if available
      const CommunityReadStore = Community.CommunityReadStore;
      if (CommunityReadStore) {
        readStore = new CommunityReadStore();
        // Load existing read state from storage
        const api = ext();
        if (api && api.storage) {
          api.storage.local.get(Community.STORAGE_KEY, (res) => {
            const e = api.runtime && api.runtime.lastError;
            if (!e && res && res[Community.STORAGE_KEY]) {
              readStore.load(res);
              refreshCount();
            }
          });
        }
      }

      function refreshCount() {
        let total = currentPosts.length;
        if (unreadOnly) total = currentPosts.filter((p) => !(readStore && readStore.isRead(p.id))).length;
        countBadge.textContent = total + ' post' + (total === 1 ? '' : 's');
      }

      const render = () => {
        postsBody.textContent = '';
        let list = currentPosts;
        if (unreadOnly && readStore) {
          list = list.filter((p) => !readStore.isRead(p.id));
        }
        if (!list.length) {
          postsBody.appendChild(h('div', { class: 'mtg-empty', text: 'No community posts found.' }));
          return;
        }
        const grid = h('div', { class: 'mtg-posts-grid' });
        for (const p of list) {
          grid.appendChild(renderPostCard(p, data));
        }
        postsBody.appendChild(grid);
        refreshCount();
      };

      const renderPostCard = (p, data) => {
        const card = h('div', { class: 'mtg-post-card' });
        const header = h('div', { class: 'mtg-post-header' });
        const avatar = h('img', { class: 'mtg-post-avatar', src: p.channelAvatar || '', alt: '' });
        avatar.onerror = function () { this.style.display = 'none'; };
        const info = h('div', { class: 'mtg-post-info' });
        const channelRow = h('div', { style: 'display:flex;align-items:center;gap:6px;' });
        const channelName = h('span', { class: 'mtg-post-channel', text: p.channelName || p.channelId });
        const date = h('span', { class: 'mtg-post-date', text: p.pubMs ? new Date(p.pubMs).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '' });
        channelRow.appendChild(channelName); channelRow.appendChild(date);
        info.appendChild(channelRow);

        const readBadge = h('span', { class: 'mtg-read-badge ' + (readStore && readStore.isRead(p.id) ? 'read' : 'unread'), text: (readStore && readStore.isRead(p.id) ? 'Read' : 'Unread') });
        header.appendChild(avatar); header.appendChild(info); header.appendChild(readBadge);

        const text = h('div', { class: 'mtg-post-text', text: p.text || '(no text)' });

        const imagesWrap = h('div', { class: 'mtg-post-images' });
        for (const img of p.images || []) {
          imagesWrap.appendChild(h('img', { class: 'mtg-post-image', src: img, alt: '' }));
        }

        const engagement = h('div', { class: 'mtg-post-engagement' });
        engagement.appendChild(h('span', { text: p.engagement && p.engagement.likes ? '\uD83D\uDC4D ' + p.engagement.likes : '' }));
        engagement.appendChild(h('span', { text: p.engagement && p.engagement.comments ? '\uD83D\uDCC8 ' + p.engagement.comments : '' }));

        const actions = h('div', { class: 'mtg-post-actions' });
        const markBtn = h('button', { class: 'mtg-post-action-btn', 'aria-label': readStore && readStore.isRead(p.id) ? 'Mark unread' : 'Mark read', title: readStore && readStore.isRead(p.id) ? 'Mark unread' : 'Mark read', html: (readStore && readStore.isRead(p.id) ? ICON.check : ICON.cancel) });
        markBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (readStore) {
            if (readStore.isRead(p.id)) readStore.markUnread(p.id); else readStore.markRead(p.id);
            readBadge.textContent = readStore.isRead(p.id) ? 'Read' : 'Unread';
            readBadge.className = 'mtg-read-badge ' + (readStore.isRead(p.id) ? 'read' : 'unread');
            refreshCount();
          }
        });
        const openBtn = h('button', { class: 'mtg-btn-open mtg-btn', text: 'Open on YouTube', type: 'button' });
        openBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (p.postUrl) window.open(p.postUrl, '_blank');
        });
        actions.appendChild(markBtn); actions.appendChild(openBtn);

        card.appendChild(header); card.appendChild(text); if (p.images && p.images.length) card.appendChild(imagesWrap); card.appendChild(engagement); card.appendChild(actions);

        card.addEventListener('click', () => {
          if (p.postUrl) window.open(p.postUrl, '_blank');
        });

        return card;
      };

      const load = async (groupId) => {
        abortCtrl?.abort();
        abortCtrl = new AbortController();
        postsBody.textContent = '';
        postsBody.appendChild(h('div', { class: 'mtg-loading' }, [
          h('div', { class: 'mtg-spinner' }),
          h('p', { text: 'Loading community posts…' })
        ]));

        const fetchFn = async (channelId) => {
          // Community posts: no authorized public data source. Return clearly labeled fallback.
          return Community.defaultFetchFn(channelId);
        };

        try {
          const result = await Community.fetchGroupCommunityPosts(data.groups, groupId, fetchFn, { signal: abortCtrl.signal, concurrency: Community.DEFAULT_CONCURRENCY });
          currentPosts = result.posts;
          render();
        } catch (e) {
          if (e.name === 'AbortError') return;
          postsBody.textContent = '';
          postsBody.appendChild(h('div', { class: 'mtg-empty', text: 'Failed to load: ' + esc(e.message || String(e)) }));
        }
      };

      select.addEventListener('change', () => {
        const gid = select.value;
        if (!gid) { currentPosts = []; postsBody.textContent = ''; refreshCount(); return; }
        load(gid);
      });

      refreshBtn.addEventListener('click', () => {
        const gid = select.value;
        if (gid) load(gid);
      });

      const searchInput = searchWrap.querySelector('input');
      searchInput.addEventListener('input', () => {
        const q = searchInput.value.trim().toLowerCase();
        const filtered = Community.filterCommunityPosts(currentPosts, { query: q });
        currentPosts = filtered;
        render();
      });

      markAllBtn.addEventListener('click', async () => {
        if (!readStore) return;
        for (const p of currentPosts) readStore.markRead(p.id);
        readStore.flush();
        render();
        toast(this.shadow, 'Marked all as read');
      });

      unreadOnlyBtn.addEventListener('click', () => {
        unreadOnly = !unreadOnly;
        unreadOnlyBtn.textContent = unreadOnly ? 'All posts' : 'Unread only';
        render();
      });
    }

    bind() {
      // no-op
    }
  }

  // Expose
  globalThis.MyTubeWorkspace = MyTubeWorkspace;

  // Open function
  async function openWorkspace() {
    if (globalThis.__mytubeWorkspace && globalThis.__mytubeWorkspace.host.parentNode) {
      globalThis.__mytubeWorkspace.switchView(globalThis.__mytubeWorkspace.state.view);
      return;
    }
    const ws = new MyTubeWorkspace();
    await ws.loadData();
    // Wire watched store for group intelligence counters
    const mw = globalThis.__mytubeWatched;
    if (mw && mw.store) {
      ws.state.watchedStore = mw.store;
      ws.state.watchedSettings = mw.settings;
    } else if (Watched) {
      ws.state.watchedStore = new Watched.WatchedStore();
      ws.state.watchedSettings = Watched.DEFAULT_SETTINGS;
    }
    document.documentElement.appendChild(ws.host);
    globalThis.__mytubeWorkspace = ws;
    return ws;
  }

  globalThis.openMyTubeWorkspace = openWorkspace;

  // Listen for open-manager from background
  try {
    const api = ext();
    if (api && api.runtime && api.runtime.onMessage) {
      api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
        if (msg && msg.type === 'mytube-open-manager') {
          openWorkspace().catch((e) => console.error('[MyTube][workspace] open failed', e));
          sendResponse({ ok: true });
          return true;
        }
        return false;
      });
    }
  } catch (e) { console.warn('[MyTube][workspace] onMessage registration failed', e); }

})();
