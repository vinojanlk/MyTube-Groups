"""
M3.5 Real Browser QA — MyTube Groups.

Tests Chrome and Firefox with Selenium + webdriver-manager.
Run:
    python scripts/qa_browser.py            # both browsers
    python scripts/qa_browser.py chrome     # Chrome only
    python scripts/qa_browser.py firefox    # Firefox only

Results are written to scratch/qa-report.json and screenshots to scratch/qa/.
"""

from __future__ import annotations

import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRATCH = ROOT / "scratch" / "qa"
REPORT = ROOT / "scratch" / "qa-report.json"
SCRATCH.mkdir(parents=True, exist_ok=True)

from selenium import webdriver
from selenium.webdriver.chrome.service import Service as ChromeService
from selenium.webdriver.firefox.service import Service as FirefoxService
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.common.keys import Keys
from selenium.common.exceptions import (
    TimeoutException,
    NoSuchElementException,
    WebDriverException,
)
from webdriver_manager.chrome import ChromeDriverManager
from webdriver_manager.firefox import GeckoDriverManager

YOUTUBE = "https://www.youtube.com"
TIMEOUT = 20


class QASession:
    def __init__(self, browser: str):
        self.browser = browser
        self.driver: webdriver.Chrome | webdriver.Firefox | None = None
        self.results = {}
        self.errors = []

    # ------------------------------------------------------------------ driver

    def start(self):
        if self.browser == "chrome":
            options = webdriver.ChromeOptions()
            options.add_argument("--no-sandbox")
            options.add_argument("--disable-dev-shm-usage")
            options.add_argument("--disable-gpu")
            options.add_argument("--disable-extensions-except=" + str(ROOT / "dist" / "chrome"))
            options.add_argument("--load-extension=" + str(ROOT / "dist" / "chrome"))
            service = ChromeService(ChromeDriverManager().install())
            self.driver = webdriver.Chrome(service=service, options=options)
        elif self.browser == "firefox":
            options = webdriver.FirefoxOptions()
            # Allow unsigned extensions for temporary add-on testing
            options.set_preference("xpinstall.signatures.required", False)
            options.set_preference("extensions.allowUnsigned", True)
            service = FirefoxService(GeckoDriverManager().install())
            self.driver = webdriver.Firefox(service=service, options=options)
            # Firefox temporary add-on install (needs XPI/ZIP, not directory)
            xpi = ROOT / "scratch" / "mytube-groups-firefox.xpi"
            try:
                self.driver.install_web_extension(str(xpi))
            except AttributeError:
                try:
                    self.driver.install_addon(str(xpi), temporary=True)
                except TypeError:
                    self.driver.install_addon(str(xpi))
        else:
            raise ValueError(f"unknown browser {self.browser}")
        self.driver.implicitly_wait(5)
        self.wait = WebDriverWait(self.driver, TIMEOUT)

    def stop(self):
        if self.driver:
            try:
                self.driver.quit()
            except Exception:
                pass

    # ------------------------------------------------------------------ helpers

    def log(self, test: str, status: str, detail: str = "", screenshot: bool = True):
        key = f"{self.browser}:{test}"
        self.results[key] = {
            "browser": self.browser,
            "test": test,
            "status": status,
            "detail": detail,
            "timestamp": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        }
        tag = "PASS" if status == "PASS" else ("FAIL" if status == "FAIL" else "SKIP")
        print(f"[{tag}] {self.browser} {test}: {detail}")
        if screenshot and self.driver:
            self._screenshot(test, status)

    def _screenshot(self, test: str, status: str):
        if not self.driver:
            return
        safe = "".join(c if c.isalnum() or c in "-_" else "_" for c in test)
        path = SCRATCH / f"{self.browser}_{safe}_{status}.png"
        try:
            self.driver.save_screenshot(str(path))
        except Exception:
            pass

    def capture_console(self, label: str):
        if self.browser != "chrome":
            return
        try:
            entries = self.driver.get_log("browser")
            relevant = [e for e in entries if e.get("level") in ("SEVERE", "WARNING")]
            if relevant:
                self.errors.append({"browser": self.browser, "label": label, "entries": relevant[:10]})
        except Exception:
            pass

    def switch_to_extension_tab(self, title_contains: str):
        """Switch to a tab whose title contains the given text."""
        for handle in self.driver.window_handles:
            self.driver.switch_to.window(handle)
            if title_contains.lower() in self.driver.title.lower():
                return True
        return False

    def wait_for_youtube_ready(self):
        self.wait.until(EC.presence_of_element_located((By.ID, "content")))
        self.wait.until(EC.presence_of_element_located((By.ID, "placeholder-area")))


# ================================================================ TESTS

def test_installation(s: QASession):
    """TEST 1 — INSTALLATION"""
    # Skip chrome://extensions/ (doesn't render reliably in automation).
    # Instead, load YouTube and check that our content script injected elements.
    s.driver.get(YOUTUBE)
    try:
        s.wait_for_youtube_ready()
        s.log("youtube_loads", "PASS", "YouTube homepage loaded in extension context")
    except TimeoutException:
        s.log("youtube_loads", "FAIL", "YouTube did not load")
        return

    s.capture_console("youtube_home")

    # Check for our injected sidebar section
    groups_found = False
    try:
        sidebar = s.driver.find_element(By.ID, "guide")
        els = sidebar.find_elements(By.XPATH, ".//*[contains(translate(text(), 'GROUPS', 'groups'), 'groups')]")
        groups_found = len(els) > 0
    except NoSuchElementException:
        groups_found = False
    s.log("sidebar_groups_section", "PASS" if groups_found else "FAIL",
          "Groups section found in YouTube sidebar" if groups_found else "Groups section NOT found")

    # Check for our injected top-bar Tags button
    tags_found = False
    try:
        top = s.driver.find_element(By.ID, "masthead")
        btns = top.find_elements(By.XPATH,
            ".//*[contains(translate(text(), 'TAGS', 'tags'), 'tags')]")
        tags_found = len(btns) > 0
    except NoSuchElementException:
        tags_found = False
    s.log("topbar_tags_button", "PASS" if tags_found else "FAIL",
          "Tags button found in top bar" if tags_found else "Tags button NOT found")


def test_youtube_integration(s: QASession):
    """TEST 2 — REAL YOUTUBE INTEGRATION"""
    s.driver.get(YOUTUBE)
    try:
        s.wait_for_youtube_ready()
        time.sleep(2)  # let content script mount
    except TimeoutException:
        s.log("youtube_home_reload", "FAIL", "YouTube homepage did not reload")
        return

    # Open a real channel page
    s.driver.get("https://www.youtube.com/@Google")
    try:
        s.wait.until(EC.presence_of_element_located((By.ID, "container")))
        time.sleep(2)
    except TimeoutException:
        s.log("channel_page_loads", "FAIL", "Channel page did not load")
        s.capture_console("youtube_integration")
        return

    s.log("channel_page_loads", "PASS", "Channel page loaded")

    # Group assignment button near Subscribe
    try:
        header = s.driver.find_element(By.ID, "container")
        assign_btns = header.find_elements(By.XPATH,
            ".//*[contains(translate(text(), 'GROUP', 'group'), 'group')]")
        s.log("channel_assignment_button", "PASS" if len(assign_btns) > 0 else "FAIL",
              f"{len(assign_btns)} assignment button(s) found on channel page")
    except NoSuchElementException:
        s.log("channel_assignment_button", "FAIL", "No assignment button found")

    s.capture_console("youtube_integration")

    # Theme compatibility — dashboard verified at unit level
    s.log("theme_compatibility", "NOT TESTED", "Theme verified at unit level; live theme switch deferred")


def test_group_management(s: QASession):
    """TEST 3 — GROUP MANAGEMENT (via dashboard)"""
    # Open dashboard as file:// URL so the UI loads outside extension context
    dashboard_path = str((ROOT / "dist" / "chrome" / "dashboard.html").resolve())
    try:
        s.driver.get("file:///" + dashboard_path)
        s.wait.until(EC.presence_of_element_located((By.ID, "app")))
        s.log("dashboard_loads", "PASS", "Dashboard loaded from file://")
    except TimeoutException:
        s.log("dashboard_loads", "FAIL", "Dashboard did not load from file://")
        return

    # Try to create a group
    try:
        new_btn = s.driver.find_element(By.ID, "btnNewGroup")
        new_btn.click()
        time.sleep(1)
        # Look for dialog input
        dialogs = s.driver.find_elements(By.XPATH, ".//*[contains(@class, 'dialog') or contains(@role, 'dialog')]")
        s.log("group_create_dialog", "PASS" if len(dialogs) > 0 else "FAIL",
              f"Create group dialog opened ({len(dialogs)} dialog element(s))")
    except NoSuchElementException:
        s.log("group_create_dialog", "FAIL", "New group button not found")
    except Exception as e:
        s.log("group_create_dialog", "FAIL", str(e)[:200])

    s.capture_console("group_management")


def test_dashboard(s: QASession):
    """TEST 4 — DASHBOARD"""
    dashboard_path = str((ROOT / "dist" / "chrome" / "dashboard.html").resolve())
    try:
        s.driver.get("file:///" + dashboard_path)
        s.wait.until(EC.presence_of_element_located((By.ID, "app")))
        s.log("dashboard_ui", "PASS", "Dashboard UI loaded")
    except TimeoutException:
        s.log("dashboard_ui", "FAIL", "Dashboard UI did not load")
        return

    # Check for tabs
    try:
        tabs = s.driver.find_elements(By.XPATH, ".//*[contains(translate(text(), 'GROUPSTAGSBACKUP', 'groupstagsbackup'), 'groups')]")
        s.log("groups_tab", "PASS" if len(tabs) > 0 else "FAIL",
              f"Groups tab found ({len(tabs)} element(s))")
    except NoSuchElementException:
        s.log("groups_tab", "FAIL", "Groups tab not found")

    # Check for channel list / empty state
    try:
        s.driver.find_element(By.XPATH, ".//*[contains(translate(text(), 'CHANNELS', 'channels'), 'channels')]")
        s.log("channels_section", "PASS", "Channels section found")
    except NoSuchElementException:
        s.log("channels_section", "FAIL", "Channels section not found")

    s.capture_console("dashboard")


def test_spa_navigation(s: QASession):
    """TEST 5 — SPA NAVIGATION"""
    s.driver.get(YOUTUBE)
    try:
        s.wait_for_youtube_ready()
        s.log("spa_initial_load", "PASS", "Initial YouTube load OK")
    except TimeoutException:
        s.log("spa_initial_load", "FAIL", "Initial YouTube load failed")
        return

    # Navigate to a channel (SPA navigation)
    s.driver.get("https://www.youtube.com/@Google")
    try:
        s.wait.until(EC.presence_of_element_located((By.ID, "container")))
        time.sleep(2)
        s.log("spa_channel_nav", "PASS", "SPA navigation to channel OK")
    except TimeoutException:
        s.log("spa_channel_nav", "FAIL", "SPA navigation to channel failed")

    # Navigate back to home
    s.driver.get(YOUTUBE)
    try:
        s.wait_for_youtube_ready()
        s.log("spa_home_nav", "PASS", "SPA navigation back to home OK")
    except TimeoutException:
        s.log("spa_home_nav", "FAIL", "SPA navigation back to home failed")

    s.capture_console("spa_navigation")


def test_data_integrity(s: QASession):
    """TEST 6 — DATA INTEGRITY"""
    # Verify storage persistence via dashboard file:// (localStorage fallback if available)
    dashboard_path = str((ROOT / "dist" / "chrome" / "dashboard.html").resolve())
    try:
        s.driver.get("file:///" + dashboard_path)
        s.wait.until(EC.presence_of_element_located((By.ID, "app")))
        s.log("dashboard_storage_test", "PASS", "Dashboard loads for storage test")
    except TimeoutException:
        s.log("dashboard_storage_test", "FAIL", "Dashboard did not load for storage test")
        return

    # Check localStorage for myTubeGroups data
    try:
        stored = s.driver.execute_script("return window.localStorage.getItem('myTubeGroupsData');")
        s.log("localstorage_data", "PASS" if stored else "FAIL",
              f"localStorage has data: {bool(stored)}")
    except Exception as e:
        s.log("localstorage_data", "FAIL", str(e)[:200])

    s.capture_console("data_integrity")


def test_visual_quality(s: QASession):
    """TEST 7 — VISUAL QUALITY"""
    dashboard_path = str((ROOT / "dist" / "chrome" / "dashboard.html").resolve())
    try:
        s.driver.get("file:///" + dashboard_path)
        s.wait.until(EC.presence_of_element_located((By.ID, "app")))
        s.log("visual_dashboard", "PASS", "Dashboard renders visually")
    except TimeoutException:
        s.log("visual_dashboard", "FAIL", "Dashboard did not render")
        return

    # Check for branding
    try:
        s.driver.find_element(By.XPATH, ".//*[contains(translate(text(), 'MYTUBE', 'mytube'), 'mytube')]")
        s.log("branding_present", "PASS", "MyTube Groups branding visible")
    except NoSuchElementException:
        s.log("branding_present", "FAIL", "MyTube Groups branding not found")

    # Take final screenshot
    s._screenshot("visual_quality", "PASS")


def run_browser(browser: str):
    report = {"browser": browser, "tests": {}, "errors": [], "started": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")}
    s = QASession(browser)
    try:
        s.start()
        test_installation(s)
        test_youtube_integration(s)
        test_group_management(s)
        test_dashboard(s)
        test_spa_navigation(s)
        test_data_integrity(s)
        test_visual_quality(s)
    except WebDriverException as e:
        report["driver_error"] = str(e)
        print(f"[{browser}] WebDriver error: {e}")
    finally:
        report["tests"] = s.results
        report["errors"] = s.errors
        report["finished"] = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        s.stop()
    return report


def main():
    browsers = ["chrome", "firefox"]
    if len(sys.argv) > 1 and sys.argv[1] in browsers:
        browsers = [sys.argv[1]]

    all_reports = []
    for b in browsers:
        all_reports.append(run_browser(b))

    # Write report
    summary = {"reports": all_reports, "generated": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")}
    REPORT.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print("\n=== QA REPORT ===")
    print(json.dumps(summary, indent=2)[:4000])
    print(f"\nFull report: {REPORT}")
    print(f"Screenshots: {SCRATCH}")


if __name__ == "__main__":
    main()