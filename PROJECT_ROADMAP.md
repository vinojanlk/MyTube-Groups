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

## Milestone 2 — Content script / YouTube integration (NEXT)
- [DEFECT] `build/content.js` is currently broken: `location.pathname.startsWatch()` is not a real method; invalid selector; `/* */` comments typed as `/• */` (syntax error). No sidebar, quick-create, Tags button, channel-header assignment, or SPA re-mount.
- [TODO] Below-video/guide "Groups" expandable section, quick group create.
- [TODO] Top-bar "Tags" manager button.
- [TODO] Channel-page "+ / group menu" assignment.
- [TODO] `yt-navigate-finish` + guarded MutationObserver re-mount (no duplicates).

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
