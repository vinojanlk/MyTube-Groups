# MyTube-Groups (PocketTube Subscription Manager)

A Manifest V3 Chrome / Firefox extension for managing YouTube subscriptions and groups.

## Loading Unpacked Extension in Chrome

1. Open Google Chrome and navigate to `chrome://extensions/`.
2. Enable **Developer mode** in the top right corner.
3. Click **Load unpacked** in the top left.
4. Select this project root directory (`youtube_subscription_groups-18.12.27`).

## Building & Packaging Clean ZIP

To create a clean release ZIP suitable for web store submissions (with `manifest.json` at depth 1 and without hidden OS files or `.git` directories):

Run the provided PowerShell script:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/pack-zip.ps1
```

The script will generate a release ZIP in the `release/` directory.
