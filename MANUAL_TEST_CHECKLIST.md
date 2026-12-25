# TubeNexus AI — Manual Test Checklist

**Version:** 0.9.0 Beta  
**Branch:** `fix/mv3-runtime-errors`  
**Purpose:** Manual acceptance testing before beta release.  
**Instructions:** Test each item on a clean profile or with existing data as noted. Mark ☐ pass / ☒ fail / ☐ N/A. Do not fabricate results.

---

## 0. Prerequisites

- ☐ Chrome and/or Firefox installed
- ☐ Extension built via `python scripts/pack.py`
- ☐ Loaded unpacked (Chrome) or temporary add-on (Firefox)
- ☐ TubeNexus AI icon pinned to toolbar
- ☐ `manifest.json` version is `0.9.0`, `version_name` is `0.9.0 Beta`

---

## 1. Branding & presentation

- ☐ All visible user-facing text reads "TubeNexus AI" (no visible "MyTube Groups")
- ☐ Application icon shows graphite/violet/electric cyan identity
- ☐ Consistent typography and color palette across dashboard, sidebar, workspace
- ☐ Internal IDs/storage keys preserved: `myTubeGroupsData`, `myTubeWatchedData`, `MyTubeCore`, etc.
- ☐ Extension ID preserved: `mytubegroups@vinojanlk.github.io` (Firefox)
- ☐ Chrome/Firefox packages both build with 29 entries each

---

## 2. Groups & Channels (native YouTube sidebar)

- ☐ Groups container appears between *You* and *Subscriptions*
- ☐ Expand/collapse group works
- ☐ Create group inline
- ☐ Create nested group (group inside group)
- ☐ Drag to reorder groups and subgroups
- ☐ Add channel to group
- ☐ Add channel to new group
- ☐ Remove channel from all groups
- ☐ Unsubscribe with confirmation
- ☐ Set groups for a channel
- ☐ Sidebar counters update immediately

---

## 3. Manual subscription synchronization

- ☐ Open YouTube Subscriptions management page
- ☐ Open dashboard → Sync
- ☐ 1,000-channel discovery engine completes
- ☐ Groups, tags, and channel assignments preserved after sync
- ☐ Progress and cancellation functional
- ☐ "Open Subscriptions Page" shortcut jumps to YouTube subscriptions page

---

## 4. Smart tags & Smart Filters

- ☐ Unlimited simultaneous tag + group selection
- ☐ ANY (OR), ALL (AND), NOT exclusion logic
- ☐ Searchable filter chips
- ☐ Unassigned / uncategorized toggles
- ☐ Save smart filter
- ☐ Real-time channel counts update
- ☐ Smart sort: newest / oldest / title / channel

---

## 5. Icon Studio

- ☐ Open Icon Studio from dashboard
- ☐ Searchable offline bundled SVG library (categories, pagination, caching)
- ☐ Emoji picker
- ☐ Optional on-demand Iconify online search
- ☐ Local PNG/JPEG/WebP image upload with client-side resize/compression
- ☐ Custom colors
- ☐ Favorites and recents
- ☐ Hide-icon toggle
- ☐ Live preview
- ☐ Icons render consistently across sidebar, nested groups, Groups manager, native workspace
- ☐ Icons persist in JSON backups

---

## 6. Channel Radar

- ☐ Activity statuses: Active / Quiet / Inactive / Unknown
- ☐ Customizable thresholds, labels, colors
- ☐ Per-channel overrides
- ☐ Status filtering and sorting
- ☐ Cached RSS refresh (never fabricates activity)
- ☐ Unverified channels remain Unknown

---

## 7. AI Intelligence Center (optional)

- ☐ Tab is entirely optional; no AI runs unless configured
- ☐ Enter Gemini API key (stored locally only)
- ☐ Show/hide key mask toggle
- ☐ Test connection
- ☐ Select model (fetched dynamically, no hardcoded names)
- ☐ Choose language (English, Tamil, Sinhala) and batch size
- ☐ Add custom categorization instructions
- ☐ Grant consent before sending channel metadata
- ☐ Auto Categorize Channels (1–3 categories from fixed list)
- ☐ Generates smart tags with names and hex colors
- ☐ Suggests nested group names
- ☐ Batch processing for 1,000+ channels
- ☐ Caches previous classifications; only uncategorized/changed reprocessed
- ☐ Local rule-based fallback when API unavailable
- ☐ API key never committed, logged, sent to content scripts, or in backups

---

## 8. Nexus Feed

- ☐ Group-specific video feed inside YouTube
- ☐ Click sidebar group opens dedicated feed
- ☐ Latest videos from member channels including nested subgroups
- ☐ Deduplicated
- ☐ Grid/list views, adjustable density
- ☐ Smart sorting (newest/oldest/title/channel)
- ☐ Search, refresh, cached progressive loading
- ☐ Sorting coverage clearly indicated for metadata not available from RSS

---

## 9. Watch Tracker

- ☐ Mark individual video watched/unwatched
- ☐ Bulk mark as watched with undo (toast)
- ☐ Watched timestamps stored (`watchedAt`)
- ☐ Duplicate prevention (no-op on already-watched)
- ☐ No artificial history limits; no automatic deletion
- ☐ Automatic playback-progress detection (optional, 85% default threshold)
- ☐ Writes debounced (2s) to prevent repeated storage writes
- ☐ Works across YouTube SPA navigation
- ☐ Automatic tracking can be disabled in settings
- ☐ Mark as Watched controls on YouTube Home, Subscriptions feed, Channel pages, Nexus Feed cards
- ☐ Watched badge displayed
- ☐ Optional dimmed thumbnail
- ☐ Hide Watched toggle
- ☐ Mark as Unwatched action
- ☐ Unwatched counters per group including nested subgroups (deduplicated)
- ☐ Local-only storage; cross-tab sync via `storage.onChanged`
- ☐ Watched history preserved in backup/restore

---

## 10. Nexus Deck

- ☐ Deck navigation entry inside YouTube
- ☐ Full-width workspace
- ☐ Horizontal multi-column layout
- ☐ Vertical grid layout
- ☐ Add and remove columns
- ☐ Drag-and-drop column reordering
- ☐ Adjustable column widths
- ☐ Independently scrollable columns
- ☐ Saved layouts
- ☐ Fullscreen mode
- ☐ Column shows: subscription group, nested group, individual channel, multiple groups, selected tags, saved smart filter, playlist (where supported)
- ☐ Independent column configuration (title, icon, width)
- ☐ Custom column title
- ☐ Group icon
- ☐ Refresh, Settings
- ☐ Video count
- ☐ Cached unwatched count
- ☐ Width adjustment
- ☐ Playback queue (add/remove/reorder/clear/play-next)
- ☐ Integration with existing Nexus Deck queue

---

## 11. Community Pulse

- ☐ Posts tab added to group feed and native workspace
- ☐ Group-specific posts
- ☐ Nested subgroup inclusion
- ☐ Channel filtering
- ☐ Search
- ☐ Publication-date sorting where supported
- ☐ Cached content
- ☐ Refresh and cancellation
- ☐ Open original post on YouTube
- ☐ **Fallback mode:** posts shown via clearly labeled channel Posts page links (no fabricated data)
- ☐ Read/unread tracking

---

## 12. Play All & Nexus Alerts

- ☐ Play all available videos from a group
- ☐ Play all unwatched videos
- ☐ Play newest first / oldest first / shuffle
- ☐ Include nested subgroup videos
- ☐ Respect active feed filters
- ☐ Deduplicate video IDs
- ☐ Integration with Nexus Deck playback queue
- ☐ Preserve queue state
- ☐ Open playback using supported YouTube mechanisms (watch URLs)
- ☐ Optional notifications per group (enable/disable)
- ☐ Custom checking intervals
- ☐ Quiet hours
- ☐ New video upload notifications
- ☐ Notification history
- ☐ Unread video counters
- ☐ Click notification to open video
- ☐ Combined notifications for multiple new uploads
- ☐ Duplicate notification prevention
- ☐ Notification permission requested only when enabled
- ☐ No historical notifications on first setup

---

## 13. Nexus Sync (backup & restore)

- ☐ Create backup snapshot
- ☐ Automatic local snapshots when enabled
- ☐ Configurable backup frequency
- ☐ Configurable snapshot retention
- ☐ Restore preview
- ☐ Merge or replace
- ☐ Confirmation before destructive replacement
- ☐ Export snapshots as JSON
- ☐ Backup validation and schema migration
- ☐ Safety snapshot before destructive imports or resets
- ☐ Preserves: groups/nested groups, channel assignments, manual & AI tags, custom icons/colors, saved smart filters, Channel Radar settings, Deck layouts, playback queue, unlimited watched history, community read history, notification preferences, app settings
- ☐ **Never** exports API keys, OAuth tokens, or credentials
- ☐ Watched history never automatically pruned

---

## 14. Packaging

- ☐ `tubenexus-ai-chrome.zip` built with manifest.json at depth 1
- ☐ `tubenexus-ai-firefox.zip` built with manifest.json at depth 1
- ☐ No forbidden entries (META-INF, .git, app.js, utf.js, ut.js, patreon, nested zips)
- ☐ Numeric version format validated in both manifests
- ☐ Firefox `browser_specific_settings` gecko ID present

---

## 15. Regression suite

- ☐ `node --test tests/*.test.js tests/*.test.mjs`
- ☐ **282 tests, 0 failures**
- ☐ No previously existing tests removed
- ☐ Both `.js` and `.mjs` test files included

---

## Partial / deferred features (documented, not bugs)

- **Community Pulse:** fallback mode only — channel Posts page links, no fabricated data
- **Smart Sort:** limited metadata coverage (duration, view count unavailable from RSS)
- **Google Drive synchronization:** deferred — local backup/snapshot only
- **Automatic subscription discovery:** not included — manual sync only

---

## Sign-off

Tester: ____________________  Date: ____________  Result: ☐ Pass ☐ Fail  
Notes: ________________________________________________________
