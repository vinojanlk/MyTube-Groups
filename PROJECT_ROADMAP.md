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

## Milestone 1 — Core architecture stabilization (THIS session)
- [DONE] `build/core.js` — dependency-free UMD model: normalization, unlimited nested groups (parentId + cycle breaking), create/rename/delete(cascade)/move/reorder, symmetric channel-group assignment, group tree, channel upsert/remove, tag lifecycle, export/import (merge+replace), URL/DOM channel extraction.
- [DONE] `build/storage.js` — cross-browser (browser/chrome fallback, callback+promise) storage layer over core.js with mutate/save.
- [DONE] `build/background.js` — repaired to import storage.js (no undefined `storage` refs); DOM-free RSS parsing; guarded listeners.
- [DONE] Automated tests: 22 passing (`node --test`), covering groups, nesting, cycle prevention, move, channel assignment, tags, import/export, mocked-storage persistence, RSS parse.
- [DONE] `node --check` passes on all modified files.
- [DEFECT/FIXED-IN-SOURCE] Firefox MV3 needs `background.scripts` + `type: module`; Chrome needs `background.service_worker`. Per-browser manifests required (build script updated).
- [TODO] Rebuild verified Chrome/Firefox ZIPs from the new manifests + trimmed payload.

## Milestone 2 — Content script / YouTube integration (THIS session)
- [DONE] `build/content.js` fully replaced with an original modular implementation (no PocketTube code):
  - Native sidebar "Groups" section: expandable tree, quick-create input, nested subgroups, expand/collapse (persisted `collapsed` state), group selection, rename + delete.
  - Channel-page "Groups" assignment button beside Subscribe: multi-select, inline create-and-add, reliable identity via `core.extractChannelInfoFromMeta` (canonical/meta/og), persisted through storage adapter.
  - Top-bar Tags button opens the manager dashboard (via background `mytube-open-manager`).
  - SPA handling: `yt-navigate-finish`, `yt-page-data-updated`, `popstate`, debounced MutationObserver; per-node id duplicate guards + `MountRegistry`; cleanup of channel controls on non-channel pages.
  - YouTube-native styling, light+dark tokens, responsive, keyboard-focusable controls.
- [DONE] `build/content.css` rewritten cleanly (old `/•` syntax errors removed), dual theme.
- [DONE] `manifest.json`: loads `build/core.js` before `content.js`; added `web_accessible_resources`; removed duplicate `icons` key.
- [DONE] `background.js`: adds guarded `mytube-open-manager` message handler.
- [DONE] Tests: 28 passing (22 preserved + 6 new: flattenTree, channel detection, page-key, MountRegistry duplicate prevention, stale-cleanup decision).
- [DONE] Clean allowlisted build (original/licensed files only): `release/mytube-groups-chrome.zip` ~24,079 B, `release/mytube-groups-firefox.zip` ~24,143 B. Proprietary `build/app.js`/`utf.js`/`ut.js`, `icon/patreon/*`, `META-INF/*`, `mozilla-recommendation.json`, `_locales`, `popup` excluded.
- [NOT VERIFIED LIVE] No live browser/YouTube run performed this session (no browser automation executed). Persistence/SPA behavior verified only at unit/logic level.

## Milestone 2b — Firefox background + package note
- [DONE] Per-browser manifests generated at build: Chrome `service_worker`+`type:module`; Firefox `scripts`+`type:module` (per current Mozilla docs).
- [NOTE] Source `manifest.json` remains Chrome-shaped (service_worker) for the default dev install; Firefox ZIP carries the corrected block.

## Milestone 3 — Dashboard UI (LATER / remaining)
- [PARTIAL] `dashboard.html` + `build/dashboard.js` exist; import/export + settings wiring incomplete; popup/login.html branding still says "PocketTube" (excluded from release now).
- [TODO] Full Groups tree + Channels table (checkboxes, avatars, filter, bulk actions) + local Backup tab; wire manager to open at `#group=` deep link.

## Milestone 4 — Cross-browser QA (remaining)
- [TODO] Load unpacked in chrome://extensions (zero errors).
- [TODO] Load in about:debugging (Firefox).
- [TODO] Verify persistence after reload and SPA navigation in a real browser.

## Milestone 3 — Dashboard UI (LATER)
- [PARTIAL] `dashboard.html` + `build/dashboard.js` exist; layout scaffolding only.
- [DEFECT] dashboard import/export buttons not wired; references helpers not exported; settings toggles may not match DOM; popup/login.html title still says "PocketTube".
- [TODO] Groups tree UI (add/rename/delete/nest), Channels table (checkboxes, avatars, filter, bulk actions), local Backup/Import/Export tab.

## Milestone 4 — Cross-browser QA
- [TODO] Load unpacked in chrome://extensions (zero errors).
- [TODO] Load in about:debugging (Firefox).
- [TODO] Verify persistence after reload and SPA navigation (no duplicate/removed controls).

## Inherited third-party / licensing (audit)
- `build/app.js`, `build/utf.js`, `build/ut.js` — bundled PocketTube app (proprietary upstream; contains MIT-licensed libs: numeral.js, regenerator-runtime; XML libs). These are NOT authored here.
- `purify2.min.js` — DOMPurify 2.5.9 (Apache-2.0 / MPL-2.0). License text present.
- `icon/patreon/*.gif`, `icon/*` — PocketTube brand/marketing assets (proprietary). Not for redistribution under our name.
- `META-INF/*`, `mozilla-recommendation.json` — signing artifacts from a Mozilla-signed XPI; must NOT ship in a freshly built extension.
- Decision: do NOT delete blindly. Replace progressively with original code/assets; exclude proprietary payload from release ZIPs; keep until clean rebuild lands.

## Known remaining defects
1. content.js syntax/runtime errors (Milestone 2).
2. dashboard buttons/API wiring (Milestone 3).
3. Release payload still bundles proprietary app.js/utf.js and large Patreon GIFs (Milestone 1 packaging follow-up).
4. Popup/login branding leftover.
