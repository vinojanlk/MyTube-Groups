"""pack.py - Cross-platform packaging engine for MyTube Groups.

Single source of truth for what ships inside the Chrome and Firefox release
packages. Python standard library only (zipfile, json, pathlib).

Usage:
    python scripts/pack.py              # build both browsers + validate
    python scripts/pack.py chrome       # build Chrome only
    python scripts/pack.py firefox      # build Firefox only

Produces:
    dist/chrome/            exploded unpacked Chrome build
    dist/firefox/           exploded unpacked Firefox build
    release/tubenexus-ai-chrome.zip
    release/tubenexus-ai-firefox.zip

Each ZIP contains manifest.json at depth 1 plus only allowlisted runtime files.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
RELEASE = ROOT / "release"

# Central allowlist: files that may ship in the release packages.
# Everything not listed here (proprietary bundles, patreon GIFs, META-INF,
# scratch backups, git metadata) is intentionally excluded.
REQUIRED_FILES = [
    "manifest.json",
    "dashboard.html",
    "build/core.js",
    "build/icons.js",
    "build/ai.js",
    "build/discovery.js",
    "build/storage.js",
    "build/sync.js",
    "build/dashboard.js",
    "build/dashboard.css",
    "build/content.js",
    "build/content.css",
    "build/workspace.js",
    "build/feed.js",
    "build/feed.css",
    "build/watched.js",
    "build/watched.css",
    "build/deck.js",
    "build/deck.css",
    "build/community.js",
    "build/community.css",
    "build/background.js",
    "build/backup.js",
    "build/snapshot.js",
    "build/playback.js",
    "build/alerts.js",
    "icons/icon_16.png",
    "icons/icon_32.png",
    "icons/icon_48.png",
    "icons/icon_128.png",
    "icons/icon_256.png",
    "popup/popup.html",
    "popup/popup.css",
    "popup/popup.js",
]

FIREFOX_BACKGROUND = {
    # Firefox MV3 uses non-persistent background pages (event pages) via
    # `scripts`, NOT `service_worker`. Firefox does not support background
    # service workers (tracked upstream in Firefox Bug 1573659).
    # `type: "module"` is supported alongside `scripts` for native ES modules.
    "background": {"scripts": ["build/background.js"], "type": "module"},
    "browser_specific_settings": {
        "gecko": {"id": "mytubegroups@vinojanlk.github.io", "strict_min_version": "109.0"}
    },
}

CHROME_BACKGROUND = {
    "background": {"service_worker": "build/background.js", "type": "module"}
}

FORBIDDEN_SUBSTRINGS = ("META-INF", ".zip", ".git", "app.js", "utf.js", "ut.js", "patreon")

# Files that are loaded as ES modules (type="module") in the browser.
# dashboard.js is loaded via <script type="module"> in dashboard.html.
# background.js has "type": "module" in the manifest background block.
ES_MODULE_JS_FILES = {"build/dashboard.js", "build/background.js"}

def _node_check(js_text: str) -> tuple[bool, str]:
    """Run node --check on JS source (all packaged files are ES modules).

    Returns (ok, error_message).
    """
    try:
        result = subprocess.run(
            ["node", "--input-type=module", "--check"],
            input=js_text,
            capture_output=True,
            text=True,
            timeout=10,
        )
        return result.returncode == 0, result.stderr.strip()
    except subprocess.TimeoutExpired:
        return False, "node --check timed out"


def _clean_dir(path: Path) -> None:
    if path.exists():
        shutil.rmtree(path)
    path.mkdir(parents=True, exist_ok=True)


def _manifest_for_browser(base: dict, browser: str) -> dict:
    manifest = dict(base)
    if browser == "firefox":
        manifest.update(FIREFOX_BACKGROUND)
        manifest.pop("browser_specific_settings", None) if False else None
        manifest["browser_specific_settings"] = FIREFOX_BACKGROUND["browser_specific_settings"]
        # Firefox does not support version_name; remove it if present.
        manifest.pop("version_name", None)
    else:
        manifest.update(CHROME_BACKGROUND)
        manifest.pop("browser_specific_settings", None)
    return manifest


def _copy_into_dist(staging: Path) -> None:
    for rel in REQUIRED_FILES:
        src = ROOT / rel
        if not src.exists():
            raise FileNotFoundError(f"Required package item is missing: {rel}")
        dst = staging / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)


def _validate_manifest(manifest: dict) -> list[str]:
    errors: list[str] = []
    if manifest.get("manifest_version") != 3:
        errors.append("manifest_version is not 3")
    if "permissions" in manifest:
        for urlish in manifest["permissions"]:
            if isinstance(urlish, str) and ("://" in urlish or urlish.startswith("*")):
                errors.append(f"host URL in permissions: {urlish}")
    if not isinstance(manifest.get("permissions"), list):
        errors.append("permissions must be an array")
    content = manifest.get("content_scripts")
    expected_js = ["build/core.js", "build/icons.js", "build/discovery.js", "build/content.js", "build/workspace.js", "build/feed.js", "build/watched.js", "build/deck.js", "build/community.js", "build/playback.js", "build/alerts.js"]
    if not content or content[0].get("js") != expected_js:
        errors.append("content_scripts.js must be [build/core.js, build/icons.js, build/discovery.js, build/content.js, build/workspace.js]")
    if manifest.get("icons", {}).count if False else manifest.get("icons", {}).get("16") != "icons/icon_16.png":
        errors.append("icons key missing or wrong")
    background = manifest.get("background")
    if not background:
        errors.append("missing background block")
    return errors


def _build_browser(browser: str, staging: Path) -> Path:
    _clean_dir(staging)
    _copy_into_dist(staging)

    manifest_path = staging / "manifest.json"
    base = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest = _manifest_for_browser(base, browser)
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    errors = _validate_manifest(manifest)
    if errors:
        raise ValueError(f"manifest validation failed for {browser}: {errors}")
    return staging


def _zip_dir(staging: Path, zip_path: Path) -> None:
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    if zip_path.exists():
        try:
            zip_path.unlink()
        except PermissionError:
            # File locked by another process (e.g. open in an archive viewer).
            # Proceed to overwrite in place.
            pass
    entries: list[str] = []
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as archive:
        for file in sorted(staging.rglob("*")):
            if not file.is_file():
                continue
            rel = file.relative_to(staging).as_posix()
            entries.append(rel)
            for token in FORBIDDEN_SUBSTRINGS:
                if token in rel:
                    raise ValueError(f"forbidden token {token!r} in package entry: {rel}")
            archive.write(file, rel)
    if "manifest.json" not in entries:
        raise ValueError("manifest.json missing at ZIP root")
    return entries


def _validate_zip(zip_path: Path, browser: str) -> dict:
    """Validate the finished ZIP. Returns a report dict."""
    report = {
        "zip": zip_path,
        "bytes": zip_path.stat().st_size,
        "entries": 0,
        "errors": [],
        "manifest": None,
    }

    missing: list[str] = []
    forbidden: list[str] = []
    required_for_dashboard = set()
    dashboard_present: set[str] = set()

    with zipfile.ZipFile(zip_path, "r") as archive:
        names = archive.namelist()
        report["entries"] = len(names)
        if "manifest.json" not in names:
            report["errors"].append("manifest.json missing at ZIP root")
            return report
        manifest_text = archive.read("manifest.json").decode("utf-8")
        manifest = json.loads(manifest_text)
        report["manifest"] = manifest

        missing = [rel for rel in REQUIRED_FILES if rel not in names]

        for name in names:
            for token in FORBIDDEN_SUBSTRINGS:
                if token in name:
                    forbidden.append(name)

        # nested ZIPs / META-INF / git metadata
        for name in names:
            if name.endswith(".zip") or name.startswith(".git/") or name.startswith("META-INF/"):
                forbidden.append(name)

        if not required_for_dashboard.issubset(dashboard_present):
            missing.extend(sorted(required_for_dashboard - dashboard_present))

        # Regression check: parse every packaged JavaScript file using its correct
        # module type so a syntax error never ships in a release package.
        for name in names:
            if not name.endswith(".js"):
                continue
            js_text = archive.read(name).decode("utf-8")
            ok, err = _node_check(js_text)
            if not ok:
                report["errors"].append(f"syntax error in {name}: {err}")

    if missing:
        report["errors"].append("missing required files: " + ", ".join(missing))
    if forbidden:
        report["errors"].append("forbidden entries: " + ", ".join(forbidden))
    return report


def build(browser: str | None = None) -> list[dict]:
    browsers = ["chrome", "firefox"] if browser is None else [browser]
    RELEASE.mkdir(parents=True, exist_ok=True)
    reports: list[dict] = []

    for name in browsers:
        staging = DIST / name
        _build_browser(name, staging)
        zip_path = RELEASE / f"mytube-groups-{name}.zip"
        _zip_dir(staging, zip_path)
        reports.append(_validate_zip(zip_path, name))

    return reports


def main(argv: list[str]) -> int:
    browser = argv[1] if len(argv) > 1 else None
    if browser and browser not in ("chrome", "firefox"):
        print("usage: python scripts/pack.py [chrome|firefox]", file=sys.stderr)
        return 2
    reports = build(browser)
    for report in reports:
        status = "OK" if not report["errors"] else "FAIL"
        print(f"{status}: {report['zip'].name}  {report['bytes']} bytes  {report['entries']} entries")
        for err in report["errors"]:
            print(f"  ! {err}")
    return 1 if any(r["errors"] for r in reports) else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
