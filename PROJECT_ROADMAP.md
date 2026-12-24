# PROJECT_ROADMAP — MyTube Groups

Local-only, no-login, no-paywall YouTube subscription/group organizer.
Target: Chrome (MV3) + Firefox (MV3).

Status legend: [DONE] verified · [PARTIAL] exists but incomplete/unverified · [TODO] not started · [DEFECT] known broken

## Milestone 0 — Packaging & MV3 manifest (prior session)
- [DONE] manifest_version 3; host_permissions holds `https://www.youtube.com/*` (not `permissions`).
- [DONE] Icons present at `icons/icon_16|48|128.png` and match manifest casing.
- [DONE] Chrome ZIP built: manifest.json at depth 1, no META-INF/.git/OS junk.
- [DONE] Firefox ZIP built with browser_specific_settings.gecko.
- [DEFECT] ZIPs are ~7.99 MB because they bundle the inherited PocketTube build (`build/app.js` 1.9 MB, `build/utf.js` 1.5 MB) and `icon/patreon/*.gif` (~6 MB of GIFs). Not our code.

## Milestone 1 — Core architecture stabilization
- [DONE] `build/core.js` — dependency-free UMD model: normalization, unlimited nested groups (parentId + cycle breaking), create/rename/delete(cascade)/move/reorder, symmetric channel-group assignment, group tree, channel upsert/remove, tag lifecycle, export/import (merge+replace), URL/DOM channel extraction, dashboard helpers (filterChannels, importPreview, autoTagMatch, parseHashTarget).
- [DONE] `build/storage.js` — cross-browser (browser/chrome fallback, callback+promise) storage layer over core.js with mutate/save; bulkAddToGroup, bulkRemoveFromGroup, bulkAddTag.
- [DONE] `build/background.js` — repaired to import storage.js (no undefined `storage` refs); DOM-free RSS parsing; guarded listeners; `mytube-open-manager` handler.
- [DONE] Automated tests: core + storage + background passing.
- [DONE] `node --check` passes on all modified files.
- [DONE] Firefox background block now uses `background.scripts` + `type: module` per Mozilla docs (Firefox MV3 does NOT support `background.service_worker` — tracked upstream in Firefox Bug 1573659). `scripts/pack.py` generates correct per-browser manifests: Chrome = `service_worker` only; Firefox = `scripts` + `type: module` + `browser_specific_settings.gecko`.
- [DONE] Rebuilt Chrome/Firefox ZIPs from the new manifests + trimmed payload (~38 KB each).

## Milestone 2 — Content script / YouTube integration
- [DONE] `build/content.js` fully replaced with an original modular implementation (no PocketTube code):
  - Native sidebar "Groups" section: expandable tree, quick-create input, nested subgroups, expand/collapse (persisted `collapsed` state), group selection, rename + delete.
  - Channel-page "Groups" assignment button beside Subscribe: multi-select, inline create-and-add, reliable identity via `core.extractChannelInfoFromMeta` (canonical/meta/og), persisted through storage adapter.
  - Top-bar Tags button opens the manager dashboard (via background `mytube-open-manager`).
  - SPA handling: `yt-navigate-finish`, `yt-page-data-updated`, `popstate`, debounced MutationObserver; per-node id duplicate guards + `MountRegistry`; cleanup of channel controls on non-channel pages.
  - YouTube-native styling, light+dark tokens, responsive, keyboard-focusable controls.
- [DONE] `build/content.css` rewritten cleanly (old `/•` syntax errors removed), dual theme.
- [DONE] `manifest.json`: loads `build/core.js` before `content.js`; added `web_accessible_resources`; removed duplicate `icons` key.
- [DONE] `background.js`: adds guarded `mytube-open-manager` message handler.
- [DONE] Clean allowlisted build (original/licensed files only). Proprietary `build/app.js`/`utf.js`/`ut.js`, `icon/patreon/*`, `META-INF/*`, `mozilla-recommendation.json`, `_locales`, `popup` excluded.
- [LIVE UNVERIFIED] YouTube integration not yet tested in a real browser session. Content script injection, sidebar Groups section, channel-page assignment button, top-bar Tags button, and SPA navigation all await manual live verification.

## Milestone 3 — Dashboard UI
- [DONE] `dashboard.html` — original application shell: collapsible sidebar (brand + Groups/Channels/Tags/Backup nav + theme toggle), topbar (global search, local-only meta), four tab panels, deep-link support, no inline `<script>` blocks, no inline `on*=` handlers, external `build/dashboard.css`.
- [DONE] `build/dashboard.css` — graphite dark + light surfaces, violet/cyan accents, tree/chips/table styles, dialogs/toasts, motion prefers-reduced-motion.
- [DONE] `build/dashboard.js` — complete rewrite on verified core/storage APIs:
  - Groups: create/rename/delete (styled dialogs), nested tree, move via drag-and-drop with cycle guard, subgroup add, channel list per group, remove channel from group.
  - Channels: table with avatars, groups/tags chips, status, search/sort/group/tag filters, select-all, bulk add-to-group / remove-from-group / add-tag, clear selection.
  - Tags: create/rename/delete, custom colour, assign channels via checklist, remove tag from channel.
  - Backup: export JSON download, import with preview counts + merge/replace mode + explicit replace confirmation, invalid-file error handling.
  - Theme toggle persisted via settings; cross-context `storage.onChanged` sync; `#group=` deep link + hashchange.
- [DONE] `tests/dashboard.test.js` — markup hygiene (no inline scripts/handlers, core.js loads first), filterChannels, importPreview, parseHashTarget, autoTagMatch, bulk ops + storage integrity, setChannelGroups exact replace, nested-group delete preserves channels.
- [DONE] `tests/packaging.test.js` — pack.py/PowerShell delegation, allowlist entries for both ZIPs, per-browser manifest background blocks, host URLs out of permissions.
- [DONE] All 132 tests passing (M0–M3 + Phase 1 + Problem 1–3 fixes + regression-defects), 0 failed.
  - Problem 1: Duplicate Groups Sidebar — fixed in `build/content.js` (`mountingGuide` mutex, `cleanupDuplicates()`, `lastMountKey` page-key guard).
  - Problem 2: Manual Subscription Synchronization — one-click sync requires user to be on YouTube's subscriptions page (`youtube.com/feed/channels`). Sync sends `mytube-discover-subscriptions` directly to the active tab's content script. Temp-tab orchestration and `mytube-auto-discover` removed. An "Open Subscriptions Page" button helps users navigate to the right page.
  - Problem 3: Slow Synchronization — Quick Sync / Full Sync, batched writes (batch 50, delay 100ms), `syncedCache`, progress reporting, Cancel (AbortSignal). Abort signal now wired from `cancelSyncFlow()` → `mytube-abort-discovery` message → `discoveryAbortController` in `content.js`, stopping `scrollAndDiscover` mid-scroll.
  - [FIXED] Defect 1 (audit Point 4): Removed `chrome.tabs.create/get/sendMessage/remove` from `content.js` `handleDiscoverSubscriptions()`. Temp-tab creation moved to `build/background.js` where `chrome.tabs` API is valid.
  - [FIXED] Defect 2 (audit Point 5): Abort signal from `cancelSyncFlow()` now propagates to discovery phase via `mytube-abort-discovery` runtime message → `discoveryAbortController.abort()` in `content.js`, stopping `scrollAndDiscover` mid-scroll. Automatic discovery abandoned; manual sync (active-tab `mytube-discover-subscriptions`) is the chosen final design.
- [DONE] Packaging allowlist centralized in `scripts/pack.py`; `pack-zip.ps1` delegates to it; `build/dashboard.css` included.
- [DONE] `dist/chrome/`, `dist/firefox/`, `release/mytube-groups-chrome.zip` (48,476 B), `release/mytube-groups-firefox.zip` (48,538 B) built and validated via `scripts/pack.py`.
- [DONE] README.md and PROJECT_ROADMAP.md updated.
- [LIVE UNVERIFIED] YouTube integration not yet tested in a real browser session. Content script injection, sidebar Groups section, channel-page assignment button, top-bar Tags button, and SPA navigation all await manual live verification.


## Phase 1 — Subscription Discovery & Synchronization
- [DONE] `build/discovery.js` — UMD subscription discovery engine: `extractChannelIdFromUrl` (channel/@/c/user forms), `extractChannelFromElement`, `discoverSubscriptions` (deduplicated by stable channel identity), `isSubscriptionsPageUrl`, `scrollAndDiscover` for lazy-loaded lists.
- [DONE] `build/sync.js` — Synchronization engine: `syncChannels` (throttled batched upserts, metadata diff, never deletes user groups/tags/settings), `discoverAndSync` (discovery + dedupe + sync), `getLastSyncInfo`, `recordSyncTime`.
- [DONE] Dashboard UI: "Sync YouTube Subscriptions" button in Channels header, sync status line ("Last synced ..."), imports `syncChannels`, `discoverAndSync`, `getLastSyncInfo` from `sync.js`. Wired to `btnSyncSubscriptions` click handler; calls `tabs.sendMessage` to the active YouTube tab → content script `mytube-discover-subscriptions` handler → `syncChannels` upsert → `renderSyncStatus`.
- [DONE] `manifest.json`: `tabs` permission added; loads `build/discovery.js` after `core.js` and before `content.js`.
- [DONE] `build/content.js`: new `handleDiscoverSubscriptions()` + `runtime.onMessage` listener for `mytube-discover-subscriptions`; discovery runs in the YouTube page context via `MyTubeDiscovery.scrollAndDiscover(document)`.
- [DONE] `scripts/pack.py` REQUIRED_FILES includes `build/discovery.js` and `build/sync.js`; both ZIPs rebuilt (~43 KB each).
- [DONE] `tests/discovery.test.js` — URL extraction, element extraction, dedup, subscription-page detection, scroll termination.
- [DONE] `tests/sync.test.mjs` — upsert new channels, update metadata, skip identical, dedupe, empty array, last sync info, error propagation, groups/tags preserved.
- [DONE] `tests/integration.test.mjs` — complete sync flow (discover → dedupe → upsert → preserve groups/tags/settings), discovery URL forms, element dedup.
- [DONE] 88 tests passing (68 original + 20 Phase 1/integration), 0 failed.
- [DONE] 12 new Firefox compatibility tests (`tests/firefox-compat.test.js`) — service_worker background, globalThis Core lookup, browser||chrome fallback, async onMessage (return true), storage adapter promise+callback, pack.py allowlist includes dashboard.css/discovery.js/sync.js/dashboard.js.
- [LIVE UNVERIFIED] Manual sync requires real YouTube subscriptions page access — not yet verified in a live browser session (per user request, no Selenium retries).

## Milestone 4 — Native YouTube Workspace (workspace.js)

- [DONE] `build/workspace.js` — Shadow DOM `MyTubeWorkspace` shell (`mode: 'closed'`) injected into YouTube's main content area. Tabs: Groups/Channels/Tags/Backup/Settings. Groups panel: tree with indent + caret + count + inline create. Channels panel: search bar, Sync button, syncbar, table (checkbox, avatar+name+handle, groups chips, status, actions with set-groups/add-to-new-group/remove-from-all/unsubscribe), select-all. Tags panel: cards with color swatch + name + channel count. Backup panel: stats + Download JSON button. Settings panel: dark/light theme toggle.
- [DONE] `doSync` uses direct active-tab manual discovery (`mytube-discover-subscriptions` sent to active YouTube tab's content script). Requires user to be on YouTube's subscriptions page (`youtube.com/feed/channels`). Cached channels displayed immediately. Typed error classification (permission/messaging/page-readiness/timeout/discovery). Cancellation via AbortSignal.
- [DONE] Five channel actions complete: Add group (inline create in Groups panel), Add to new group (create+assign from channel row), Remove from all groups (channel-row action clears assignments, keeps record), Unsubscribe with confirmation (local records only), Set groups (indented checkbox tree dialog).
- [DONE] `build/content.js` `renderTagsButton()` click handler calls `openMyTubeWorkspace?.()` — opens full-width in-YouTube manager, not the narrow popup. Duplicate guard preserved.
- [DONE] Closing workspace removes host from DOM and clears `globalThis.__mytubeWorkspace` — restores YouTube.
- [DONE] `manifest.json` content_scripts `js`: adds `build/workspace.js` as 4th entry (load order: core.js, discovery.js, content.js, workspace.js).
- [DONE] `scripts/pack.py` REQUIRED_FILES includes `build/workspace.js`; validator expects 4 content_scripts.js entries.
- [DONE] `tests/firefox-compat.test.js` content_scripts.js expectation includes workspace.js.
- [DONE] `tests/packaging.test.js` REQUIRED array includes `build/workspace.js`; Chrome manifest content_scripts assertion includes workspace.js.
- [DONE] New `tests/workspace.test.js` — classifyError, addToNewGroup, removeFromAllGroups, setChannelGroups exact replace.
- [DONE] Rebuilt packages via `scripts/pack.py` → RC 0; Chrome 59,304 B / Firefox 59,368 B, 15 entries each.
- [DONE] `node --test tests/*.test.js tests/*.test.mjs` → 136 pass, 0 fail (132 existing + 4 new workspace tests).
- [LIVE UNVERIFIED] YouTube workspace integration not yet confirmed in a real browser session (per user request, no Selenium retries).

## Milestone 5 — Cross-browser QA
- [AUTOMATED TESTS PASSED] 123/123 tests pass (core, storage, background, content, dashboard, packaging, integration, Problem 1–3 fixes). Zero failures.
- [DONE] 12 new Firefox compatibility tests (`tests/firefox-compat.test.js`) — scripts+type:module background (event pages), globalThis Core lookup, browser||chrome fallback, async onMessage (return true), storage adapter promise+callback, pack.py allowlist.
- [DONE] Firefox manifest fixed: `background.scripts` + `type: module` + `browser_specific_settings.gecko` (Firefox MV3 does NOT support `background.service_worker`). Chrome uses `background.service_worker`.
- [DONE] `build/content.js`: `globalThis.MyTubeCore` lookup instead of `window.MyTubeCore` (Firefox isolated content-script scope); `diag()` development logging added.
- [DONE] `build/discovery.js` sets `globalThis.MyTubeDiscovery` (consistent with content.js `globalThis.MyTubeDiscovery` lookup).
- [DONE] YouTube host permission `https://www.youtube.com/*` granted via `host_permissions` for both browsers.
- [DONE] Both ZIPs rebuilt via `scripts/pack.py`: Chrome 48,476 B / Firefox 48,538 B (14 entries each, validated).
- [VISUAL RENDERING VERIFIED] Chrome dashboard UI loads and renders via file:// — groups tab, channels section, branding all visible.
- [LIVE FUNCTIONALITY UNVERIFIED] YouTube integration not yet confirmed in a real browser. Content script injection, sidebar Groups section, channel-page assignment button, top-bar Tags button, and SPA navigation all await manual verification via unpacked extension load in chrome://extensions (Chrome) and about:debugging (Firefox).
- [TODO] Load unpacked in chrome://extensions (zero errors).
- [TODO] Load in about:debugging (Firefox).
- [TODO] Verify persistence after reload and SPA navigation in a real browser (no duplicate/removed controls).

## Inherited third-party / licensing (audit)
- `build/app.js`, `build/utf.js`, `build/ut.js` — bundled PocketTube app (proprietary upstream; contains MIT-licensed libs: numeral.js, regenerator-runtime; XML libs). NOT authored here. Excluded from release ZIPs.
- `purify2.min.js` — DOMPurify 2.5.9 (Apache-2.0 / MPL-2.0). License text present. Not packaged.
- `icon/patreon/*.gif`, `icon/*` — PocketTube brand/marketing assets (proprietary). Not for redistribution under our name. Excluded from release ZIPs.
- `META-INF/*`, `mozilla-recommendation.json` — signing artifacts from a Mozilla-signed XPI; never ship.
- Decision: do NOT delete blindly. Excluded from release ZIPs; keep until clean rebuild fully lands.

## Known remaining defects
1. Live browser/YouTube verification not yet completed — extension must be loaded unpacked in chrome://extensions and tested on youtube.com.
2. Proprietary inherited files remain in the repo but are excluded from release ZIPs (by design).
3. [DEFECT — live-browser confirmed] Duplicate Groups sidebar in Firefox — `renderGuide` now dedups `#mytube-groups-guide` containers BEFORE mounting; needs live Firefox verification.
4. [FIXED — code side] Manual subscription sync restored: `doSync` → active-tab `mytube-discover-subscriptions` direct to content script. Requires user on YouTube's subscriptions page. Temp-tab orchestration removed.
