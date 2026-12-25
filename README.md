# 🌌 TubeNexus AI

![TubeNexus AI Hero Banner](assets/branding/github-hero.png)

<div align="center">

[![Chrome Web Store](https://img.shields.io/badge/Chrome-Extension-4285F4?style=for-the-badge&logo=google-chrome&logoColor=white)](https://chrome.google.com/webstore)
[![Firefox Add-ons](https://img.shields.io/badge/Firefox-Add--on-FF7100?style=for-the-badge&logo=firefox-browser&logoColor=white)](https://addons.mozilla.org)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-333333?style=for-the-badge&logo=google-chrome&logoColor=white)](https://developer.chrome.com/docs/extensions/mv3/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](LICENSE)

</div>

> **Organize smarter. Discover deeper. Watch better.**

**TubeNexus AI** is a browser extension that organizes your YouTube subscriptions into nested groups with smart tags and optional AI-powered categorization. Manage your channels directly inside YouTube with a native sidebar and full-width management workspace.

**Author:** VINOJAN  
**Repository:** MyTube-Groups (`fix/mv3-runtime-errors` branch)  
**Manifest Version:** 3  
**Supported browsers:** Chrome, Firefox  
**Current version:** 0.9.0 Beta

---

## 🎯 What it does

- **Native YouTube sidebar** — A single Groups container positioned between *You* and *Subscriptions*, with expand/collapse, nested groups, and inline group creation.
- **Full-width management workspace** — Opened from the Tags button beside YouTube's Create button; closing it restores YouTube.
- **Nested groups** — Organize groups inside groups, as deep as you like. Drag to reorder.
- **Manual subscription synchronization** — Sync from YouTube's subscriptions page; fast 1,000-channel discovery engine. Groups, tags, and channel assignments are preserved.
- **Channel management** — Add group, add to new group, remove from all groups, unsubscribe with confirmation, set groups.
- **Smart tags & Unlimited Smart Filters** — Unlimited simultaneous tag & group selection with ANY (OR), ALL (AND), and NOT exclusion, searchable filter chips, unassigned/uncategorized toggles, saved smart filters, and real-time channel counts.
- **Icon Studio** — Customize group icons with a searchable offline bundled SVG library (categories, pagination, caching), emoji picker, optional on-demand Iconify online search, local PNG/JPEG/WebP image upload with client-side resizing/compression, custom colors, favorites, recents, hide-icon toggle, and live preview. Icons render consistently across the YouTube sidebar, nested groups, Groups manager, and native workspace, and persist in JSON backups.
- **Channel Radar** — Configurable activity statuses (`🟢 Active`, `🟡 Quiet`, `🔴 Inactive`, `⚪ Unknown`) with customizable thresholds, labels, colors, per-channel overrides, status filtering/sorting, and cached RSS refresh (never fabricates activity; unverified channels remain Unknown).
- **AI Intelligence Center (optional)** — Bring-your-own Gemini API key for AI-powered channel categorization, smart tags, and nested group suggestions. Local rule-based fallback included. Your key never leaves your browser.
- **Nexus Feed & Smart Sort** — Group-specific video feeds inside YouTube: click a sidebar group to open its dedicated feed showing latest videos from member channels (including nested subgroups), deduplicated, with grid/list views, adjustable density, smart sorting (newest/oldest/title/channel), search, refresh, and cached progressive loading. Sorting coverage is clearly indicated for metadata not available from RSS (duration, view count).
- **Watch Tracker** — Unlimited local watched-video management: mark videos watched/unwatched, bulk mark with undo, timestamps, duplicate prevention, automatic playback-progress detection (85% default threshold), Mark as Watched controls on YouTube Home/Subscriptions/Channel/Nexus Feed cards, unwatched counters per group including nested subgroups, local-only storage with backup/restore, cross-tab sync, no data sent to Gemini.
- **Nexus Deck** — Professional multi-column video management workspace opened from YouTube. Each column shows a subscription group, nested group, channel, selected tags, saved smart filter, or playlist with independent configuration (title, icon, width, sorting, filtering, watched-state hide). Columns are independently scrollable, draggable/reorderable, resizable, and persist their layouts. Includes a playback queue (add/remove/reorder/clear/play-next), cached unwatched counts, and fullscreen mode. Built on Nexus Feed, Watch Tracker, Smart Filters, and Icon Studio — no duplicated functionality.
- **Community Pulse** — Dedicated community posts interface integrated with Nexus Groups, Nexus Feed and Nexus Deck. Each group shows community posts from member channels with read/unread tracking, refresh, search, and channel Posts page links. No authorized public data source exists for YouTube community posts, so posts are shown via clearly labeled channel Posts page links (no fabricated data).
- **Play All & Nexus Alerts** — Group-based playback management (play all / unwatched only, newest/oldest/shuffle ordering, nested subgroups, deduped video IDs, integration with the Nexus Deck playback queue, YouTube watch URLs) plus optional group-specific notifications (enable/disable per group, custom checking intervals, quiet hours, new upload detection, notification dedup + history, click-to-open video, permission requested only when enabled, no historical notifications on first setup).

---

## 🤖 AI Intelligence Center (optional)

![AI Intelligence Center](assets/branding/ai-intelligence.png)

The AI tab is entirely optional. No AI features run unless you configure them.

### Setup

1. Open the dashboard → **AI Intelligence** tab.
2. Enter your **Gemini API key** (you control it; it is stored locally only).
3. Toggle the mask to show/hide the key.
4. Click **Test connection** to verify.
5. Select a model (fetched dynamically from the Gemini API — no hardcoded names).
6. Choose language (English, Tamil, Sinhala) and batch size.
7. Optionally add custom categorization instructions.
8. Grant consent, then click **Auto Categorize Channels**.

### What AI does

- Categorizes channels into 1–3 categories from a fixed list.
- Generates smart tags with names and hex colors.
- Suggests nested group names.
- Supports batch processing for 1,000+ channels.
- Caches previous classifications; only uncategorized/changed channels are reprocessed.
- Falls back to local rule-based categorization if the API is unavailable.
- Respects API rate limits; includes retry/error handling.

### Security

- Your API key is **never committed, never logged, never sent to content scripts or backups**.
- Consent is required before any channel metadata is sent to Gemini.
- Local rule-based fallback works without any API key.

---

## 📦 Installation

### From release packages

1. Download the latest Chrome or Firefox ZIP from the [Releases](https://github.com/vinojanlk/MyTube-Groups/releases) page.
2. **Chrome:** Go to `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the extracted `chrome` folder. Or drag the `.zip` onto the Extensions page.
3. **Firefox:** Go to `about:addons`, click the gear icon, select **Debug Add-ons**, then **Load Temporary Add-on** and choose the `manifest.json` from the extracted `firefox` folder.
4. Pin the extension to your toolbar for quick access.

### From source

```bash
git clone https://github.com/vinojanlk/MyTube-Groups.git
cd MyTube-Groups
git checkout fix/mv3-runtime-errors
```

Build both packages:

```bash
python scripts/pack.py
```

This produces `tubenexus-ai-chrome.zip` (~139 KB, 29 entries) and `tubenexus-ai-firefox.zip` (~139 KB, 29 entries).

### Version

Current version: **0.9.0 Beta** (pre-release). Not a production release.

---

## 🔄 Synchronization (manual — final)

TubeNexus AI uses **manual subscription synchronization**. Automatic page discovery is not used.

1. Open YouTube's **Subscriptions management page** (`https://www.youtube.com/feed/channels`).
2. Open the TubeNexus AI dashboard (extension icon → Open dashboard, or the Tags button in YouTube).
3. Click **Sync**.
4. Channels are discovered and imported directly from the loaded page, then saved to local storage.
5. Existing group assignments, tags, and channel data are preserved.

Use the **"Open Subscriptions Page"** shortcut to jump straight to YouTube's subscriptions page.

Progress and cancellation are fully functional.

---

## 👁️ Watch Tracker

TubeNexus AI tracks watched video state locally only — no data leaves your browser, nothing is sent to Gemini, and YouTube's account-wide watch history is never modified.

### What it does

- **Mark watched / unwatched** — Click the Mark as Watched button on video cards (YouTube Home, Subscriptions feed, Channel pages, Nexus Feed cards). Toggle back to unwatched anytime.
- **Bulk mark with undo** — Mark multiple videos watched in one operation; undo the entire bulk operation from the toast.
- **Timestamps** — Every watched record stores a `watchedAt` timestamp.
- **Duplicate prevention** — Marking an already-watched video is a no-op; no duplicate history records.
- **Automatic watch detection** (optional) — Detects actual playback progress on watch pages. Default completion threshold: 85%. Writes are debounced (2s) to prevent repeated storage writes. Works across YouTube SPA navigation. Can be disabled in settings.
- **Mark as Watched controls** — Compact buttons/badges on video cards with a watched badge, optional dimmed thumbnail, Hide Watched toggle, and Mark as Unwatched action. All native YouTube controls are preserved.
- **Group intelligence** — Unwatched video counts per group, including nested subgroup channels, deduplicated. Sidebar counters update immediately. Cached counts are clearly distinguished from complete channel history.
- **Local & private** — Watched history is stored under `myTubeWatchedData` in local storage only. Preserved during JSON backup and restore. Synchronized across open browser tabs via `storage.onChanged`.

---

## 📸 Screenshots

Real product screenshots are organized in [`docs/screenshots/`](docs/screenshots/).

<details>
<summary>View screenshots directory contents</summary>

```
docs/screenshots/
├── dashboard-dark.png
├── dashboard-light.png
├── sidebar-groups.png
├── workspace-feed.png
├── deck-layout.png
├── icon-studio.png
├── backup-center.png
├── ai-intelligence-center.png
└── alerts-notifications.png
</details>
</details>

*Note: Screenshot assets are added as they become available. Placeholders will be replaced with real captures during the beta presentation phase.*

---

## 🗂️ Project structure

```
MyTube-Groups/
├── build/                 # Compiled extension source
│   ├── core.js            # Shared core logic (MyTubeCore)
│   ├── dashboard.js       # Dashboard + AI Intelligence Center
│   ├── workspace.js       # Native YouTube workspace
│   ├── content.js         # Content script (YouTube page injection)
│   ├── background.js      # Service worker / event page
│   ├── deck.js            # Multi-column workspace (Nexus Deck)
│   ├── deck.css           # Deck theming
│   ├── playback.js        # Play All engine + Deck queue integration
│   ├── alerts.js          # Nexus Alerts notification engine
│   ├── dashboard.css      # Dashboard styles
│   └── content.css        # Content styles
├── dashboard.html         # Dashboard HTML
├── manifest.json          # Extension manifest (MV3)
├── tests/                 # Regression test suite (includes playback.test.js, alerts.test.js)
├── scripts/               # Build/pack scripts
│   └── pack.py            # Builds Chrome + Firefox ZIPs
├── README.md              # This file
├── CHANGELOG.md           # Release history
├── CONTRIBUTING.md        # Contribution guide
├── SECURITY.md            # Security policy
├── PRIVACY.md             # Privacy notice
├── THIRD_PARTY_NOTICES.md # Third-party attributions
├── PRODUCT_REQUIREMENTS.md# Product requirements
├── PROJECT_ROADMAP.md     # Roadmap
└── .github/               # CI, issue/PR templates
```

---

## 🧪 Testing

Run the full regression suite:

```bash
node --test tests/*.test.js tests/*.test.mjs
```

Baseline: **282 tests, 0 failures.** (includes all prior phases plus Nexus Sync backup/snapshot tests)

No Selenium is used. Tests run in Node directly.

---

## ⚠️ Feature status honesty

- **Community Pulse:** Fallback mode only. No authorized public data source exists for YouTube community posts, so posts are shown via clearly labeled channel Posts page links. No fabricated data.
- **Smart Sort:** Limited metadata coverage. Sorting coverage is clearly indicated for metadata not available from RSS (duration, view count).
- **Google Drive synchronization:** Deferred. Local backup/snapshot only; optional cloud sync requires external OAuth setup and is intentionally not bundled.

---

## 🚧 Known limitations

- No automatic subscription discovery (manual sync only).
- No production release yet — current version is 0.9.0 Beta.
- Extension IDs and storage keys (`myTubeGroupsData`, `myTubeWatchedData`, etc.) are preserved across renames to protect existing user data.
- API keys, OAuth tokens, and credentials are stripped from every backup and snapshot.

---

## 🗺️ Roadmap

See [PROJECT_ROADMAP.md](PROJECT_ROADMAP.md).

---

## 📄 License & notices

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [LICENSE](LICENSE).

---

## 🤝 Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

---

## 🔒 Security

See [SECURITY.md](SECURITY.md). Never commit API keys.

---

## 🔐 Privacy

See [PRIVACY.md](PRIVACY.md).

---

<div align="center">
  <p><strong>TubeNexus AI</strong> — Your Content. Your Intelligence. Your Universe.</p>
  <p>Developed by <strong>VINOJAN</strong> · An independent project not affiliated with YouTube or Google.</p>
</div>
