# Changelog

All notable changes to TubeNexus AI (formerly MyTube-Groups) are documented in this file.

## [0.9.0-beta] — Release Preparation: UI & Brand Polish (fix/mv3-runtime-errors)

### Added
- TubeNexus AI branding (graphite, violet, electric cyan) across extension name, dashboard, native workspace, popup, icons, and documentation.
- Consistent `tn-` CSS class namespace and `--tn-*` design tokens across all stylesheets.
- Consistent typography (Inter/system-ui fallback) and color palette across all user-facing interfaces.
- Graphite surfaces, violet accents, electric cyan highlights as the visual identity.

### Changed
- Extension version: `1.0.0` → `0.9.0-beta`.
- Extension name: MyTube-Groups → TubeNexus AI (extension name, short name, manifest).
- Internal UI labels: MyTube Groups → TubeNexus AI.
- Console diagnostic tags: `[MyTube][diag]` → `[TubeNexus][diag]`.
- Error messages: "Not a MyTube Groups backup" → "Not a TubeNexus AI backup".
- Manual subscription synchronization restored as the final sync path (no automatic discovery).

### Fixed
- Removed outdated visible MyTube-Groups branding from all user-facing interfaces.
- Firefox duplicate Groups sidebar (single-instance mounting preserved).
- Sync failure when the standalone dashboard is the active tab.

## [Unreleased] — TubeNexus AI (fix/mv3-runtime-errors)

### Added
- TubeNexus AI branding (graphite, violet, electric cyan) across extension name, dashboard, native workspace, popup, icons, and documentation.
- AI Intelligence Center tab: Gemini API key settings, masked key input, test connection, model selector, auto categorize, smart tags, nested group suggestions, custom instructions, preview/approval, progress + cancellation.
- Dynamic Gemini model fetching (no hardcoded model names).
- Local rule-based categorization fallback.
- Tamil, Sinhala, and English language support for AI categorization.
- Backup filename prefix changed to `tubenexus-ai-`.

### Changed
- Extension name: MyTube-Groups → TubeNexus AI.
- Internal UI labels: MyTube Groups → TubeNexus AI.
- Manual subscription synchronization restored as the final sync path (no automatic discovery).

### Fixed
- Firefox duplicate Groups sidebar (single-instance mounting preserved).
- Sync failure when the standalone dashboard is the active tab.

## [1.0.0] — 2026-12-24 (MyTube-Groups)

### Added
- Native YouTube sidebar with single Groups container between You and Subscriptions.
- Nested groups with expand/collapse and drag-to-reorder.
- Full-width native management workspace inside YouTube.
- Manual subscription synchronization with fast 1,000-channel discovery.
- Channel management: add group, add to new group, remove from all groups, unsubscribe with confirmation, set groups.
- Smart tags with unlimited multi-tag filtering.
- Backup/export and import (merge/replace).
- Firefox support (event pages, Gecko extension ID).

### Fixed
- Duplicate Groups container after repeated mounting.
- Firefox manifest compatibility (event pages instead of service workers).

## [0.1.0] — 2026-12-23

### Added
- Initial MyTube-Groups extension.
- Basic group and channel management.
- Dashboard UI.

---

*Earlier versions were released under the MyTube-Groups name. Extension IDs and storage keys are preserved across renames to protect existing user data.*