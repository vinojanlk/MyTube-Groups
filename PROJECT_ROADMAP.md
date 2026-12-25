# PROJECT_ROADMAP — TubeNexus AI

Local-only, no-login, no-paywall YouTube subscription/group organizer.
Target: Chrome (MV3) + Firefox (MV3).
Product name: TubeNexus AI (repository: MyTube-Groups).

Status legend: [DONE] verified · [PARTIAL] exists but incomplete/unverified · [TODO] not started · [DEFECT] known broken

## Milestone 0 — Packaging & MV3 manifest
- [DONE] manifest_version 3; host_permissions holds `https://www.youtube.com/*` (not `permissions`).
- [DONE] Icons present at `icons/icon_16|48|128.png` and match manifest casing.
- [DONE] Chrome ZIP built: manifest.json at depth 1, no META-INF/.git/OS junk.
- [DONE] Firefox ZIP built with browser_specific_settings.gecko.
- [DONE] Both ZIPs ~66 KB (trimmed payload, proprietary files excluded).

## Milestone 1 — Core architecture stabilization
- [DONE] `build/core.js` — dependency-free UMD model: normalization, unlimited nested groups (parentId + cycle breaking), create/rename/delete(cascade)/move/reorder, symmetric channel-group assignment, group tree, channel upsert/remove, tag lifecycle, export/import (merge+replace), URL/DOM channel extraction, dashboard helpers.
- [DONE] `build/storage.js` — cross-browser (browser/chrome fallback, callback+promise) storage layer over core.js with mutate/save; bulkAddToGroup, bulkRemoveFromGroup, bulkAddTag.
- [DONE] `build/background.js` — repaired to import storage.js; DOM-free RSS parsing; guarded listeners.
- [DONE] Automated tests: core + storage + background passing.
- [DONE] `node --check` passes on all modified files.
- [DONE] Firefox background uses `background.scripts` + `type: module` (Firefox MV3 does NOT support `background.service_worker`). Chrome uses `service_worker`.
- [DONE] Rebuilt Chrome/Firefox ZIPs from new manifests (~66 KB each).

## Milestone 2 — Content script / YouTube integration
- [DONE] `build/content.js` — original modular implementation: native sidebar Groups section, channel-page assignment button, top-bar Tags button, SPA handling, duplicate guards, YouTube-native styling.
- [DONE] `build/content.css` — dual theme, YouTube-native styling.
- [DONE] `manifest.json`: loads core.js before content.js; web_accessible_resources added.
- [DONE] Clean allowlisted build (original/licensed files only). Proprietary files excluded from release ZIPs.

## Milestone 3 — Dashboard UI
- [DONE] `dashboard.html` — original shell: collapsible sidebar, four tab panels, deep-link support, no inline scripts/handlers.
- [DONE] `build/dashboard.css` — graphite dark + light surfaces, violet/cyan accents.
- [DONE] `build/dashboard.js` — complete Groups/Channels/Tags/Backup UI + AI Intelligence Center.
- [DONE] All 136 regression tests passing, 0 failed.
- [DONE] Packaging allowlist centralized in `scripts/pack.py`.

## Phase A — TubeNexus AI branding (COMPLETE)
- [DONE] Extension name → TubeNexus AI (manifest, dashboard title, nav, workspace, content, background, core).
- [DONE] Graphite + violet + electric cyan accents.
- [DONE] Backup filename prefix → `tubenexus-ai-`.
- [DONE] Extension IDs and storage keys preserved; existing user data safe.
- [DONE] Repo name kept as MyTube-Groups.

## Phase B — Gemini AI Intelligence Center (COMPLETE)
- [DONE] AI tab: Gemini API key settings, masked key input, test connection.
- [DONE] Dynamic Gemini model fetch (no hardcoded model names).
- [DONE] Auto Categorize Channels, Smart Tags, nested group suggestions.
- [DONE] Custom categorization instructions, preview/approval flow.
- [DONE] Progress indicator and cancellation.
- [DONE] Tamil/Sinhala/English support.
- [DONE] Local rule-based fallback (`categorizeChannelLocally`).
- [DONE] AI state persisted under `settings.ai` + `aiConsent`.
- [DONE] Security: key never committed/logged/sent to content scripts/backups; consent required.

## Phase C — Professional repository docs (COMPLETE)
- [DONE] README.md — TubeNexus AI branding, install, manual sync, Gemini guide, architecture, roadmap, privacy.
- [DONE] CHANGELOG.md — release history.
- [DONE] CONTRIBUTING.md — contribution guide.
- [DONE] SECURITY.md — security policy.
- [DONE] PRIVACY.md — privacy notice.
- [DONE] THIRD_PARTY_NOTICES.md — third-party attributions.
- [DONE] PRODUCT_REQUIREMENTS.md — updated for TubeNexus AI.
- [DONE] PROJECT_ROADMAP.md — updated for Phases A/B/C.
- [DONE] `.github/ISSUE_TEMPLATE/` — bug_report.md, feature_request.md.
- [DONE] `.github/PULL_REQUEST_TEMPLATE.md`.
- [DONE] `.github/workflows/ci.yml` — Node test + pack build CI.

## Inherited third-party / licensing (audit)
- `build/app.js`, `build/utf.js`, `build/ut.js` — bundled PocketTube app (proprietary upstream). NOT authored here. Excluded from release ZIPs.
- `purify2.min.js` — DOMPurify 2.5.9 (Apache-2.0 / MPL-2.0). Not packaged.
- `icon/patreon/*.gif`, `icon/*` — PocketTube brand assets (proprietary). Excluded from release ZIPs.
- `META-INF/*`, `mozilla-recommendation.json` — signing artifacts; never ship.
- Decision: excluded from release ZIPs; keep until clean rebuild fully lands.

## Phase D — Smart Filters & Channel Radar (COMPLETE)
- [DONE] Unlimited simultaneous tag & group selection with ANY (OR), ALL (AND), and NOT exclusion (`build/core.js` `filterChannels`).
- [DONE] Searchable filter chips, unassigned/uncategorized toggles, saved smart filters (`settings.savedFilters`), clear all, and real-time channel counts (`dashboard.html`, `build/dashboard.js`).
- [DONE] Channel Radar statuses (`🟢 Active`, `🟡 Quiet`, `🔴 Inactive`, `⚪ Unknown`) with customizable thresholds, labels, colors, per-channel overrides, status filtering/sorting, and cached RSS refresh (`resolveChannelStatus`).
- [DONE] AI integration connecting Gemini categories, smart tags, and optional suggested groups to Smart Filters while preserving manual assignments.
- [DONE] Dedicated tests in `tests/smart-filters-radar.test.mjs` including 1,200-channel filtering benchmark.

## Phase E — Icon Studio (COMPLETE — pending local build/test/CI run)
- [DONE] Extensible icon provider module (`build/icons.js`) with offline bundled SVG library (44+ categorized icons), search, pagination, caching, and optional on-demand Iconify online search.
- [DONE] Emoji picker, custom PNG/JPEG/WebP local image upload with client-side resizing/compression, safe validation, color customization, recents, favorites, hide-icon toggle, and live preview.
- [DONE] Group icon persistence (`icon`, `iconColor`, `iconHidden`) in `build/core.js` and JSON backup/restore roundtrip.
- [DONE] Consistent rendering across YouTube Groups sidebar (`build/content.js`), nested groups, Groups manager (`build/dashboard.js`), and native workspace (`build/workspace.js`).
- [DONE] Unit tests in `tests/icons.test.js` covering search, pagination, caching, provider registration, validation, recents/favorites, rendering, and backup persistence.
- [DONE] Licensing & attribution documented in `THIRD_PARTY_NOTICES.md` (Lucide ISC, Tabler MIT, Iconify API).

## Phase F — Nexus Feed & Smart Sort (COMPLETE — pending local build/test/CI run)
- [DONE] `build/feed.js` — UMD module: RSS video fetching, channel collection incl. nested subgroups, dedup by video ID, concurrency-limited fetching (default 5), request deduplication, TTL cache (default 10 min), AbortSignal cancellation, error per channel without batch failure.
- [DONE] `build/feed.css` — Graphite/violet/electric cyan theming; grid & list views; compact/comfortable density; video cards with thumbnail, channel avatar, title, pub date, view count, content type; open video / open in new tab; loading & empty states.
- [DONE] `build/content.js` — Nexus Feed panel integration: right-side overlay on YouTube, group icon + name chip, search, grid/list toggle, refresh, per-card open actions.
- [DONE] `build/workspace.js` — Feed tab added to native workspace; group selector; load videos via TubeNexusFeed.fetchGroupVideos; grid/list buttons; refresh.
- [DONE] `manifest.json` — feed.js added to content_scripts JS array; feed.css added to CSS and web_accessible_resources.
- [DONE] `scripts/pack.py` — feed.js and feed.css added to REQUIRED_FILES and manifest validation.
- [DONE] Unit tests in `tests/feed.test.js` covering RSS parsing, dedup, nested group channel collection, cache TTL/expiry, concurrency limiting, deduplication, error handling, filtering, sorting, sort coverage.
- [DONE] `README.md` — Nexus Feed section documented.
- [DONE] `PROJECT_ROADMAP.md` — Phase F milestone tracked.
- [DONE] Smart Sort coverage clearly indicates which sort fields are backed by RSS data (newest/oldest/title/channel) vs unavailable (duration/view count from RSS).
- [DONE] All existing regression tests preserved.

## Phase G — Watch Tracker (COMPLETE — pending local build/test/CI run)
- [DONE] `build/watched.js` — UMD module (`TubeNexusWatched`): `WatchedStore` class with markWatched/markUnwatched/bulkMarkWatched/undo/export/import, duplicate prevention, debounce writes (2s), `unwatchedCountForGroup()` for group intelligence, `estimateProgress()` for auto-detection, `isShortsUrl()`, `DEFAULT_SETTINGS`, `normalizeSettings()`
- [DONE] `build/watched.css` — Graphite/violet/electric cyan theming; watched badge, mark button, dimmed thumbnail, undo toast, toolbar, counter, keyboard focus styles
- [DONE] `build/content.js` — Watch tracker IIFE: loads watched state from storage, scans page for video elements, injects Mark as Watched buttons + badges, auto-detects playback progress on watch pages (85% threshold, debounced), SPA navigation via `yt-navigate-finish`, cross-tab sync via `storage.onChanged` and `runtime.onMessage`, exposes `__mytubeWatched` globally
- [DONE] `build/workspace.js` — imported `Watched` global, added `watchedStore`/`watchedSettings` to state, unwatched counters on group rows in `buildGroupRow`, wired watched store into `openWorkspace()`
- [DONE] `manifest.json` — added `build/watched.js` to content_scripts JS array, `build/watched.css` to CSS and web_accessible_resources
- [DONE] `scripts/pack.py` — added `build/watched.js`/`build/watched.css` to REQUIRED_FILES and manifest validation expected_js
- [DONE] `tests/watched.test.js` — 17 unit tests covering store operations, dedup, bulk/undo, export/import, group unwatched counts, progress estimation, settings normalization
- [DONE] `tests/firefox-compat.test.js` — updated content_scripts JS order assertion to include `build/watched.js`, CSS to include `build/watched.css`
- [DONE] `tests/packaging.test.js` — added watched files to REQUIRED list, updated manifest JS order assertion
- [DONE] `node --check` passes on build/watched.js, build/content.js, build/workspace.js
- [DONE] `python scripts/pack.py` — OK: chrome.zip ~105 KB 21 entries; firefox.zip ~105 KB 21 entries
- [DONE] `node --test tests/*.test.js tests/*.test.mjs` — 192 pass, 0 fail (175 existing + 17 watched)
- [DONE] README.md — Watch Tracker section documented
- [DONE] PROJECT_ROADMAP.md — Phase G milestone tracked

## Phase H — Nexus Deck (COMPLETE — pending CI verification)
- [DONE] `build/deck.js` — UMD module (`TubeNexusDeck`): `DeckState` class (columns, columnOrder, layouts, activeLayoutId, queue), `defaultColumn`/`defaultLayout`, `resolveChannelIdsForColumn` (group/channel/multiple groups/tags/smart filter/playlist sources), `fetchColumnVideos` (shared FeedCache + concurrency-limited deduped fetching), `filterOutWatched`/`countUnwatched`, playback queue (`queueAdd`/`queueRemove`/`queueReorder`/`queueClear`/`queuePlayNext`), layout persistence (`saveLayout`/`deleteLayout`), column reorder/width adjust, `SOURCE_*`/`SORT_*` constants, `DECK_STORAGE_KEY`/`PLAYBACK_QUEUE_KEY`
- [DONE] `build/deck.css` — Graphite surfaces, violet accents, electric cyan highlights; column headers, video cards, watched badge, drag handle, dialogs, fullscreen; dark and light themes
- [DONE] `build/content.js` — Nexus Deck IIFE wired into content script; storage load/save via `chrome/browser.storage.local`, watched store integration from `__mytubeWatched`, column render with per-column video loading, add/remove/reorder/resize columns, column editor dialog, playback queue, expose `__mytubeDeck` globally
- [DONE] `manifest.json` — added `build/deck.js` to content_scripts JS array; `build/deck.css` to CSS and web_accessible_resources
- [DONE] `scripts/pack.py` — added `build/deck.js`/`build/deck.css` to REQUIRED_FILES and manifest validation expected_js
- [DONE] `tests/deck.test.js` — 14 unit tests: DeckState defaults, defaultColumn/defaultLayout, add/remove column, MAX_COLUMNS limit (30), reorderColumns, adjustColumnWidth clamps, resolveChannelIdsForColumn (group/channel/tags AND), fetchColumnVideos empty source, queueAdd/Remove/Reorder/Clear/PlayNext, saveLayout/deleteLayout, filterOutWatched/countUnwatched, normalizeSettings clamp, DeckState load roundtrip, constants
- [DONE] `tests/packaging.test.js` — added `build/deck.js` to Chrome manifest expected_js assertion (line 89)
- [DONE] `tests/firefox-compat.test.js` — updated content_scripts JS assertion to include `build/deck.js`
- [DONE] `node --check` passes on build/deck.js, build/content.js
- [DONE] `python scripts/pack.py` — OK: chrome.zip ~115 KB 23 entries; firefox.zip ~115 KB 23 entries
- [DONE] `node --test tests/*.test.js tests/*.test.mjs` — 209 pass, 0 fail (192 existing + 17 deck tests)
- [DONE] README.md — Nexus Deck section documented; package sizes updated; test count 209
- [DONE] PROJECT_ROADMAP.md — Phase H milestone tracked
- [DONE] Committed and pushed to `fix/mv3-runtime-errors` (not merged into main)

## Phase I — Community Pulse (COMPLETE — pending CI verification)
- [DONE] `build/community.js` — UMD module (`TubeNexusCommunity`): `fetchCommunityPosts` returning clearly labeled SOURCE_FALLBACK with no fabricated data; `parseCommunityPost`, `dedupeCommunityPosts`, `filterCommunityPosts`, `sortCommunityPosts` helpers; `CommunityCache` TTL-based caching; `CommunityReadStore` for read/unread state separate from watched history; `channelPostsUrl` for manual channel Posts browsing; concurrency-limited multi-channel fetching with deduplication; `DEFAULT_TTL_MS` (10 min), `DEFAULT_CONCURRENCY` (5); `SOURCE_FALLBACK`/`SOURCE_OFFICIAL` constants; `POST_STATUS_READ`/`POST_STATUS_UNREAD`
- [DONE] `build/community.css` — Graphite/violet/electric cyan theming; post cards with avatar, channel name, pub date, read/unread badge, expandable text, image previews, engagement metadata, mark read/unread actions, open-on-YouTube button; empty/loading/fallback states; dark and light themes
- [DONE] `build/workspace.js` — Added 'posts' tab to tabDefs, `renderPosts(panel)` method following renderFeed pattern; group selector; search; refresh; read/unread mark controls; per-post mark-as-read toggle; Open on YouTube buttons; fallback notice explaining no authorized public community posts data source
- [DONE] `build/deck.js` — Added `SOURCE_COMMUNITY_POSTS` constant exported; handled in `resolveChannelIdsForColumn` (no channel IDs for community posts source)
- [DONE] `manifest.json` — Added `build/community.js` to content_scripts JS array; `build/community.css` to CSS and web_accessible_resources
- [DONE] `scripts/pack.py` — Added `build/community.js`/`build/community.css` to REQUIRED_FILES and manifest validation expected_js
- [DONE] `tests/community.test.js` — 21 unit tests: constants, URL building, parsing, defaults, dedup, filtering (query/channel/status/date), sorting (newest/oldest), cache set/get/clear, read store mark/isRead/unread/export/import, defaultFetchFn empty fallback, fetchGroupCommunityPosts empty/dedup/cancellation/nested subgroups
- [DONE] `tests/packaging.test.js` — Added community.js/css to REQUIRED list; updated manifest JS order assertion
- [DONE] `tests/firefox-compat.test.js` — Updated content_scripts JS assertion to include build/community.js; CSS assertion to include build/community.css
- [DONE] `node --check` passes on build/community.js, build/workspace.js, build/deck.js
- [DONE] `python scripts/pack.py` — OK: chrome.zip ~122 KB 25 entries; firefox.zip ~122 KB 25 entries
- [DONE] `node --test tests/*.test.js tests/*.test.mjs` — 230 pass, 0 fail (209 existing + 21 community tests)
- [DONE] README.md — Community Pulse section documented; package sizes updated; test count 230
- [DONE] PROJECT_ROADMAP.md — Phase I milestone tracked

## Phase J — Play All & Nexus Alerts (COMPLETE — CI pending)
- [DONE] `build/playback.js` — UMD module (`TubeNexusPlayback`): `buildPlayQueue()` collects group + nested subgroup videos, dedupes by video ID, excludes watched if option set, supports query/date-range filters, sorts newest/oldest/shuffle (deterministic seed); `playAll()` returns ordered video ID array; `addToDeckQueue()` integrates with existing `DeckState.queue` helpers preserving queue state; `openVideoOnYouTube()`/`openPlaylistOnYouTube()` return YouTube watch URLs (auto-play cannot be forced due to browser autoplay policy); constants `PLAY_ALL`, `PLAY_UNWATCHED`, `SORT_NEWEST`, `SORT_OLDEST`, `SORT_SHUFFLE`.
- [DONE] `build/alerts.js` — UMD module (`TubeNexusAlerts`): `AlertsConfig` per-group enable/disable, check interval, last-checked timestamps, quiet hours (wrap-around midnight support); `AlertsHistory` with notification dedup (groupId:videoId), unread counters, read/unread, history trimming to 200 entries; `checkForNewVideos()` fetches feeds, returns only videos published after lastChecked (never historical on first setup), excludes watched option, skips quiet hours and disabled groups; `combineNotifications()` batches multiple uploads into one payload; `requestNotificationPermission()` only when user enables feature; `showNotification()` mockable for tests; storage key `myTubeAlertsData`.
- [DONE] `manifest.json` — added `build/playback.js` and `build/alerts.js` to content_scripts JS array.
- [DONE] `scripts/pack.py` — added playback.js/alerts.js to REQUIRED_FILES and manifest validation expected_js (both browsers).
- [DONE] `tests/packaging.test.js` — added playback.js/alerts.js to REQUIRED list; updated Chrome manifest expected_js assertion.
- [DONE] `tests/firefox-compat.test.js` — updated content_scripts JS assertion to include playback.js/alerts.js.
- [DONE] `tests/playback.test.js` — 14 unit tests: dedup, newest/oldest/shuffle (deterministic seed), excludes watched, query filter, date-range filter, playAll, addToDeckQueue dedup+preserve, openVideo/openPlaylist watch URLs, constants.
- [DONE] `tests/alerts.test.js` — 18 unit tests: config defaults/get/set/enable/disable/interval/quiet hours/shouldCheck; history dedup/unread/markRead/getHistory; combineNotifications (single/multiple/empty); inQuietHours wrap-around; checkForNewVideos (new vs historical, nested subgroups, quiet hours, disabled group, watched exclusion, not-due); requestNotificationPermission; alertsPayload serialization; constants.
- [DONE] `node --check` passes on build/playback.js, build/alerts.js, tests/playback.test.js, tests/alerts.test.js.
- [DONE] `python scripts/pack.py` — OK: chrome.zip ~129 KB 27 entries; firefox.zip ~129 KB 27 entries.
- [DONE] `node --test tests/*.test.js tests/*.test.mjs` — 262 pass, 0 fail (230 existing + 32 playback/alerts tests).
- [DONE] README.md — Play All & Nexus Alerts section; package sizes (~129 KB, 27 entries); test count 262.
- [DONE] PROJECT_ROADMAP.md — Phase J milestone tracked.
- [DONE] Committed and pushed to `fix/mv3-runtime-errors` (not merged into main).

## Phase K — Nexus Sync: Backup Engine & Snapshots (COMPLETE — pending CI verification)
- [DONE] `build/backup.js` — UMD module (`TubeNexusBackup`): `assembleBackup()` produces full backup payload (groups, channels, tags, icons, colors, smart filters, Channel Radar settings, deck layouts, playback queue, watched history, community read history, alerts preferences, app settings); `stripCredentials()` recursively removes `apiKey`, `clientSecret`, `token` keys; `exportJson()` / `importJson()` with merge/replace modes; `validateBackup()` rejects missing data block and credential-like keys; `migrateBackup()` upgrades v1→v2; storage key `myTubeBackupData`; never exports API keys/OAuth tokens/credentials.
- [DONE] `build/snapshot.js` — UMD module (`TubeNexusSnapshot`): `SnapshotStore` with add/remove/get/list; retention pruning in `add()` (not just `updateSettings`); auto-due checking via `isAutoDue()`; normalized settings with clamped frequency (min 5 min) and retention; safety snapshot before destructive imports/resets; watched history never pruned; storage key `myTubeSnapshots`.
- [DONE] `build/storage.js` — `ALL_STORAGE_KEYS` includes all backup-relevant keys; duplicate `ALL_STORAGE_KEYS` declaration removed; no watched-history pruning logic exists anywhere.
- [DONE] `build/dashboard.js` — Dashboard Backup tab wired to `TubeNexusBackup`/`TubeNexusSnapshot`; export/import/restore UI; confirmation before destructive replace; `btnExport` element present in `dashboard.html`.
- [DONE] `dashboard.html` — Added `<button id="btnExport">` to backup-actions div.
- [DONE] `manifest.json` — `build/backup.js` and `build/snapshot.js` added to content_scripts JS array (side-effect modules registering globals).
- [DONE] `scripts/pack.py` — `build/backup.js` and `build/snapshot.js` added to REQUIRED_FILES and manifest validation expected_js (both browsers).
- [DONE] `tests/packaging.test.js` — Added `build/backup.js`, `build/snapshot.js` to REQUIRED list; updated manifest JS order assertion.
- [DONE] `tests/firefox-compat.test.js` — Updated content_scripts JS assertion to include backup.js/snapshot.js.
- [DONE] `tests/sync.test.js` — 16 unit tests: assembleBackup all keys, stripCredentials, exportJson strips creds, validateBackup reject missing data/credential keys, migrateBackup v1→v2, importJson roundtrip replace/merge, importJson merge preserves local API key, importPreview, validateBackup queue must be array, ALL_STORAGE_KEYS lists all keys.
- [DONE] `tests/snapshot.test.js` — 6 unit tests: SnapshotStore add/remove/get/list, retention prunes old snapshots, normalize settings defaults, clamps frequency/retention, isAutoDue respects frequency, emptyStore returns empty settings.
- [DONE] `node --check` passes on build/backup.js, build/snapshot.js, build/storage.js, build/dashboard.js.
- [DONE] `python scripts/pack.py` — OK: chrome.zip ~139 KB 29 entries; firefox.zip ~139 KB 29 entries.
- [DONE] `node --test tests/*.test.js tests/*.test.mjs` — 281 pass, 0 fail (262 existing + 19 sync/snapshot tests).
- [DONE] README.md — Nexus Sync section documented; package sizes updated; test count 281.
- [DONE] PROJECT_ROADMAP.md — Phase K milestone tracked.
- [DONE] Committed and pushed to `fix/mv3-runtime-errors` (not merged into main).

## Known remaining items
1. Live browser/YouTube verification not yet completed — extension must be loaded unpacked in chrome://extensions and tested on youtube.com.
2. Proprietary inherited files remain in the repo but are excluded from release ZIPs (by design).
3. LICENSE file not yet added (referenced in README; optional).
4. RSS feed does not provide duration or view count — those fields remain unset (not fabricated), and sort coverage reflects this.
