# PRODUCT_REQUIREMENTS.md — TubeNexus AI

**Project:** TubeNexus AI (repository: MyTube-Groups)  
**Owner:** Vinojan  
**Status:** Draft — requirements classified by verification level  
**Foundation:** Existing tested application (build/core.js, build/storage.js, build/content.js, build/background.js, build/dashboard.js, build/sync.js, build/workspace.js, build/discovery.js)  
**Constraint:** Independent implementation and licensed assets only — no proprietary code or protected assets copied.

## Status Legend

| Status | Meaning |
|--------|---------|
| **Implemented** | Code exists in the committed source tree |
| **Automated tests passed** | Covered by `node --test tests/*.test.js tests/*.test.mjs` |
| **Manually verified** | Confirmed by live browser testing |
| **Defective** | Known live-browser defect confirmed by user |
| **Pending** | Not yet implemented |

---

## 1. Native YouTube Sidebar

**Description:** A Groups section integrated into YouTube's native guide sidebar, showing the user's channel groups as an expandable tree next to YouTube's own subscriptions.

- **Status:** Implemented (build/content.js `renderGuide`), Automated tests passed (tests/content-dup.test.js, tests/content.test.js)
- **Manually verified:** Single Groups sidebar container in Firefox and Chrome after repeated mounting (per user manual testing).
- **Notes:** Mounted via `findGuideMount()` targeting YouTube's guide renderer. Single-instance mounting preserved with `mountingGuide` mutex + `MountRegistry` + DOM dedup of `#mytube-groups-guide`.

---

## 2. Nested Groups

**Description:** Groups can be nested to unlimited depth (parentId chain with cycle breaking). Each group shows its channel count and can be expanded/collapsed with persisted state.

- **Status:** Implemented (build/core.js `buildGroupTree`, `createGroup`, `deleteGroup`, `moveGroup`), Automated tests passed (tests/core.test.js)
- **Manually verified:** Group tree rendering, rename, delete, drag-and-drop move

---

## 3. Manual Subscription Synchronization

**Description:** One-click sync requires the user to be on YouTube's subscriptions page (`youtube.com/feed/channels`). The extension discovers subscribed channels directly from the loaded page. No automatic navigation or temporary-tab orchestration.

- **Status:** Implemented (build/dashboard.js `syncSubscriptionsFlow` → active-tab `mytube-discover-subscriptions` → content script `handleDiscoverSubscriptions`; build/workspace.js `doSync` → same active-tab pattern), Automated tests passed (tests/integration.test.mjs, tests/sync.test.mjs)
- **Notes:** Manual sync is FINAL — no automatic discovery. `doSync` displays cached channels immediately, then requests discovery from the active tab only if the user is on YouTube's subscriptions page. Clear error message instructs the user to open the subscriptions page first. An "Open Subscriptions Page" shortcut button is provided. Typed error classification guides the user. Cancellation via AbortSignal stops discovery mid-process.

---

## 4. Full-Width In-YouTube Manager

**Description:** A full-width manager UI rendered within YouTube pages for managing groups, channels, and tags without leaving YouTube.

- **Status:** Implemented (build/workspace.js `MyTubeWorkspace` Shadow DOM shell: Groups/Channels/Tags/Backup/Settings tabs, full-width table, grouped chips, status column, bulk toolbar). Opened from the Tags button on any YouTube page.
- **Automated tests passed:** tests/workspace.test.js (classifyError, addToNewGroup, removeFromAllGroups, setChannelGroups exact replace).
- **Notes:** Shadow DOM (`mode: 'closed'`) injected into YouTube's main content area. No duplicate containers. Closing restores the underlying YouTube page.

---

## 5. Add Group

**Description:** Create a new group (top-level or subgroup) with a name.

- **Status:** Implemented (build/core.js `createGroup`, build/dashboard.js `createGroupFlow`, build/content.js quick-create input), Automated tests passed (tests/core.test.js)
- **Manually verified:** Group creation via dashboard and sidebar

---

## 6. Add to New Group

**Description:** Assign a channel to a newly created group inline from the channel page or manager.

- **Status:** Implemented (build/content.js `openAssignMenu` inline create-and-add; build/workspace.js `addToNewGroup` — creates group + assigns channel from the channel row).
- **Automated tests passed:** tests/workspace.test.js (`addToNewGroup` creates group and assigns channel).

---

## 7. Remove from All Groups

**Description:** Remove a channel from every group it belongs to (unassign from all groups) without deleting the channel record.

- **Status:** Implemented (build/core.js `setChannelGroups(data, channelId, [])`, build/workspace.js `removeFromAllGroups` — channel-row action clears all group assignments while keeping the channel record).
- **Automated tests passed:** tests/workspace.test.js (`removeFromAllGroups` clears all group assignments).

---

## 8. Unsubscribe with Confirmation

**Description:** Unsubscribe from a YouTube channel with a confirmation dialog.

- **Status:** Pending (not implemented — no YouTube unsubscribe API integration; local records only in workspace).
- **Notes:** Would require YouTube API or DOM interaction with the subscribe button. Not in current scope.

---

## 9. Set Groups

**Description:** Set the exact groups a channel belongs to (replaces all existing group assignments for that channel).

- **Status:** Implemented (build/core.js `setChannelGroups`, build/dashboard.js `manageChannelFlow`), Automated tests passed (tests/dashboard.test.js `setChannelGroups replaces membership exactly`)

---

## 10. Automatic AI Tags

**Description:** Automatically tag channels using optional AI (Gemini) with local rule-based fallback.

- **Status:** Partially implemented (build/dashboard.js AI Intelligence Center: `runAICategorization`, `categorizeChannelLocally`, `buildAIPrompt`, `callGeminiGenerate`, `parseAIOutput`, `applyAIApprovals`). Auto-tag rules UI not implemented; AI tagging is optional per project constraints.
- **Notes:** AI tagging optional. Requires user-provided Gemini API key + consent. Local fallback works without any key.

---

## 11. Unlimited Multi-Tag Filtering

**Description:** Filter channels by multiple tags simultaneously, with no limit on tag count.

- **Status:** Implemented for single-tag filtering (build/core.js `filterChannels` with `tagId`), Automated tests passed (tests/dashboard.test.js `filterChannels filters by tag`)
- **Pending:** Multi-tag (multiple tags at once) filtering not implemented in UI

---

## 12. Searchable Million-Icon Target

**Description:** A searchable collection of up to one million channel icons/avatars, subject to verified licensing and provider availability.

- **Status:** Pending (target retained per project constraints; subject to licensing verification)
- **Notes:** Currently stores channel icons as URLs from YouTube. No million-icon collection or licensing verified.

---

## 13. Flexible Channel Statuses

**Description:** Channels can have flexible statuses (e.g., Active, Watched, custom).

- **Status:** Partially implemented — `watched` array per channel, status dot in dashboard table (build/core.js `updateChannelWatched`, build/dashboard.js renderChannels)
- **Status:** Partial — only "watched/active" binary status, no flexible/custom statuses

---

## 14. Group-Specific Video Feeds

**Description:** View a video feed for a specific group (videos from channels in that group).

- **Status:** Pending (not implemented)

---

## 15. Advanced Video Sorting

**Description:** Sort videos by multiple criteria (date, title, channel, etc.).

- **Status:** Partially implemented — channel list sorting by name/recency (build/core.js `filterChannels`). Video-level sorting not implemented.

---

## 16. Full VideoDeck

**Description:** A VideoDeck-style multi-column video browsing interface.

- **Status:** Pending (not implemented)

---

## 17. Latest Community Posts

**Description:** Show latest community posts from subscribed channels.

- **Status:** Pending (not implemented)

---

## 18. Unlimited Watched History

**Description:** Unlimited watched-video history per channel, stored locally.

- **Status:** Implemented (build/core.js `watched` array per channel, `updateChannelWatched`), Automated tests passed (tests/core.test.js)
- **Constraint:** Preserved per project override — unlimited watched-history requirement must be maintained

---

## 19. Play All Videos

**Description:** Play all videos in a group or channel.

- **Status:** Pending (not implemented — would require YouTube integration)

---

## 20. Group Notifications

**Description:** Notify the user of new videos in a group.

- **Status:** Partially implemented — `build/background.js` has `fetchAllFeeds` / `fetchChannelFeed` RSS polling with alarms. No group-level notification UI.
- **Status:** Partial — background feed fetching exists, notifications not wired to groups

---

## 21. Optional Cross-Device Synchronization

**Description:** Optional sync of groups/channels/tags across devices (cloud backup/restore).

- **Status:** Partially implemented — export/import JSON backup (build/core.js `exportJson`/`importJson`, build/dashboard.js `exportFlow`/`importFlow`). No cloud sync.
- **Status:** Optional per project constraint — AI tagging and cloud sync optional

---

## 22. Privacy and Minimal Permissions

**Description:** Local-only storage, no mandatory account, no credential extraction, minimal permissions, zero analytics telemetry by default.

- **Status:** Implemented — storage is local-only (`chrome.storage.local`), permissions limited to `storage`, `alarms`, `tabs`, host permission `https://www.youtube.com/*`, no analytics
- **Automated tests passed:** tests/packaging.test.js (host URLs out of permissions)

---

## Defects Confirmed by Live Browser Testing

### Defect 1 — Duplicate Groups Sidebar (Firefox)
**Status:** FIXED.  
**Fix:** DOM-centric dedup in `renderGuide` / `mountAll` — always `querySelectorAll` for existing `#mytube-groups-guide` before creating, remove all but first, refresh the survivor. Verified by manual live-browser testing in Firefox and Chrome.

### Defect 2 — Auto-Subscription Discovery Requires Manual Navigation
**Status:** FIXED (by design).  
**Fix:** Manual subscription synchronization restored as the final sync path. `doSync` / `syncSubscriptionsFlow` sends `mytube-discover-subscriptions` directly to the active YouTube tab's content script. Requires user on YouTube's subscriptions page (`youtube.com/feed/channels`). Temp-tab orchestration removed. No automatic discovery.

---

## Implementation Constraints (Overrides)

1. Preserve existing working functionality and user data (Chrome currently works — do not regress)
2. Preserve unlimited watched-history requirement
3. Retain million-icon searchable collection target, subject to verified licensing and provider availability
4. Do not introduce unnecessary frameworks
5. Prefer supported APIs and authorized page interactions
6. Do not copy proprietary code or protected assets
7. Keep AI tagging and cloud synchronization optional
8. Keep Chrome service workers and Firefox event pages
9. Treat research performance numbers as targets, not verified implementation results
10. Maintain minimal permissions and zero analytics telemetry by default

---

## AI Intelligence Center (Phase B) — Optional

**Description:** Optional bring-your-own-Gemini-API-key categorization interface.

- **Status:** Implemented (build/dashboard.js AI Intelligence Center tab).
- **Features:** Gemini API key settings, masked key input, test connection, dynamic model fetch (no hardcoded names), Auto Categorize Channels, Smart Tags, nested group suggestions, custom categorization instructions, classification preview/approval, progress + cancellation, usage stats, Tamil/Sinhala/English support, local rule-based fallback.
- **Security:** User-provided key stored locally only; never committed, logged, or sent to content scripts/backups. Consent required before sending metadata.
