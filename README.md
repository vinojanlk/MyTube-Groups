# MyTube-Groups

A Manifest V3 Chrome / Firefox extension for managing YouTube subscriptions and groups. Local-only: no login, no server, no paywall.

## What it does

- **Native YouTube sidebar Groups section** — expandable tree, unlimited nesting, quick-create input, expand/collapse persisted across reloads.
- **Channel-page assignment** — assign channels to groups directly beside the Subscribe button, with multi-select and inline create-and-add.
- **Tags button** — opens the full-page management dashboard from YouTube's top bar.
- **Management dashboard** — Groups tree, Channels table (avatars, groups/tags chips, bulk select/actions), Tags CRUD with colours, and Backup/Import/Export.
- **Cross-browser** — Chrome MV3 (`service_worker`) and Firefox MV3 (`scripts`) packaged separately.
- **Persistent local storage** — everything stays in `chrome.storage.local`; nothing is uploaded.

## Loading unpacked

### Chrome
1. Open `chrome://extensions/`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select `dist/chrome/` (built output) — or the repo root during development.

### Firefox
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `dist/firefox/manifest.json`.

## Building & packaging

The single packaging engine is `scripts/pack.py` (Python standard library only).

```powershell
# Build both Chrome and Firefox packages
python scripts/pack.py

# Or one browser
python scripts/pack.py chrome
python scripts/pack.py firefox
```

PowerShell remains supported via `scripts/pack-zip.ps1`, which delegates to `pack.py`:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/pack-zip.ps1 -Browser chrome
```

Outputs go to `dist/<browser>/` (unpacked) and `release/mytube-groups-<browser>.zip`.

## Tests

```powershell
node --test tests/core.test.js tests/storage.test.mjs tests/background.test.mjs tests/content.test.js tests/dashboard.test.js tests/packaging.test.js
```

Syntax check:
```powershell
node --check build/core.js build/storage.js build/dashboard.js build/content.js build/background.js
```

## Branching

All feature work lands on `fix/mv3-runtime-errors`. Never merge into `main`.
