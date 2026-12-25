# TubeNexus AI — Release Notes v0.9.0 Beta

**Version:** 0.9.0  
**Version name:** 0.9.0 Beta  
**Manifest:** 3  
**Browsers:** Chrome, Firefox  
**Status:** Pre-release beta — not a production release  
**Branch:** `fix/mv3-runtime-errors`

---

## About this release

TubeNexus AI v0.9.0 Beta is a feature-complete local YouTube subscription organization extension. All planned features are implemented; this beta focuses on stabilization, brand consistency, packaging correctness, and acceptance-testing readiness ahead of a production release.

> **Note:** This is a beta release. Do not use for critical production workflows without testing. Your data is stored locally only and is fully backed up/restored via the built-in Backup & Data Center.

---

## What's new

### Brand & presentation (v0.9.0)
- Consistent **TubeNexus AI** branding across all user-facing interfaces
- Graphite, violet, and electric cyan visual identity (color palette, typography)
- Professional original application icon assets at 16×16, 48×48, and 128×128
- Removed outdated visible MyTube-Groups branding (internal storage keys/message IDs preserved for backward compatibility)
- Numeric manifest `version` format compliant with Chrome MV3 and Firefox MV3
- `version_name` field set to `0.9.0 Beta` for display
- Versioned release filenames: `tubenexus-ai-chrome.zip`, `tubenexus-ai-firefox.zip`
- Packaging test validating numeric version format in both generated manifests

### Milestones delivered
- **Groups & Channels** — nested groups, manual subscription synchronization, channel management
- **Smart Tags & Filters** — unlimited smart filters with ANY/ALL/NOT logic, saved filters, real-time counts
- **Icon Studio** — custom group icons with bundled SVG library, emoji picker, image upload, colors
- **Channel Radar** — activity statuses with per-channel overrides and cached RSS refresh
- **AI Intelligence Center** — optional bring-your-own Gemini API key categorization (local fallback)
- **Nexus Feed** — group video feeds with smart sort, search, refresh, progressive loading
- **Watch Tracker** — unlimited local watched-video management, 85% auto-detection default, Mark as Watched controls
- **Nexus Deck** — multi-column video management workspace with playback queue and fullscreen mode
- **Community Pulse** — community posts interface (fallback mode: channel Posts page links)
- **Play All & Nexus Alerts** — group playback management and group-specific notifications
- **Nexus Sync** — full backup/restore, local snapshots, schema migration, credentials excluded

---

## Feature status honesty

| Feature | Status | Notes |
|---|---|---|
| Community Pulse | Fallback only | No authorized public data source for YouTube community posts; shown via labeled channel Posts page links |
| Smart Sort | Limited metadata | Sorting coverage indicated for metadata unavailable from RSS (duration, view count) |
| Google Drive sync | Deferred | Local backup/snapshot only; cloud sync requires external OAuth, intentionally not bundled |
| Automatic subscription discovery | Not included | Manual sync only (preserves user consent and control) |

---

## Installation

### Chrome
1. Download `tubenexus-ai-chrome.zip` from the Releases page.
2. Go to `chrome://extensions`, enable **Developer mode**.
3. Click **Load unpacked** and select the extracted `chrome` folder, or drag the ZIP onto the Extensions page.

### Firefox
1. Download `tubenexus-ai-firefox.zip` from the Releases page.
2. Go to `about:addons`, click the gear icon → **Debug Add-ons** → **Load Temporary Add-on**.
3. Choose the `manifest.json` from the extracted `firefox` folder.

### From source
```bash
git clone https://github.com/vinojanlk/MyTube-Groups.git
cd MyTube-Groups
git checkout fix/mv3-runtime-errors
python scripts/pack.py
```

---

## Manual synchronization (final)

TubeNexus AI uses manual subscription synchronization — no automatic discovery. Sync from YouTube's Subscriptions management page; groups, tags, and channel assignments are preserved.

---

## Testing

Run the full regression suite:

```bash
node --test tests/*.test.js tests/*.test.mjs
```

Baseline: **282 tests, 0 failures.**

No Selenium is used. Tests run in Node directly.

---

## License & notices

See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

TubeNexus AI is not affiliated with or endorsed by YouTube, Google, or Mozilla.
