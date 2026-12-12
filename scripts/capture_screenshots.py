import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = PROJECT_ROOT / "assets"
ASSETS_DIR.mkdir(parents=True, exist_ok=True)
PORT = int(os.environ.get("DASHBOARD_PORT", "4173"))
BASE_URL = f"http://127.0.0.1:{PORT}"


def wait_for_health(timeout_sec: float = 20.0) -> None:
    deadline = time.time() + timeout_sec
    last_err = None
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"{BASE_URL}/api/health", timeout=2) as resp:
                if resp.status == 200:
                    return
        except Exception as exc:
            last_err = exc
        time.sleep(0.4)
    raise RuntimeError(f"Dashboard server failed to start on {BASE_URL}: {last_err}")


def main() -> None:
    server_cmd = ["npm.cmd", "run", "dashboard"] if os.name == "nt" else ["npm", "run", "dashboard"]
    env = os.environ.copy()
    env["DASHBOARD_PORT"] = str(PORT)

    proc = subprocess.Popen(
        server_cmd,
        cwd=str(PROJECT_ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )

    try:
        wait_for_health()
        with sync_playwright() as p:
            browser = None
            for launch_kwargs in (
                {"headless": True, "channel": "chrome"},
                {"headless": True, "channel": "msedge"},
                {"headless": True},
            ):
                try:
                    browser = p.chromium.launch(**launch_kwargs)
                    break
                except Exception:
                    continue
            if browser is None:
                raise RuntimeError("No Chromium/Chrome/Edge browser executable available for Playwright")

            context = browser.new_context(
                viewport={"width": 1280, "height": 720},
                device_scale_factor=2,
            )
            page = context.new_page()
            page.goto(BASE_URL, wait_until="networkidle")
            page.wait_for_timeout(700)

            # Screenshot 1: Executive Overview (crisp 1280x720)
            shot1 = ASSETS_DIR / "01_dashboard_overview.png"
            page.screenshot(path=str(shot1), full_page=True)
            print(f"[OK] Saved {shot1}")

            # Screenshot 2: Mandate Guardrails, Adversarial Stress Tests & SHA-256 Audit Trail
            page.click('button[data-tab="guardrails"]')
            page.wait_for_timeout(350)
            shot2 = ASSETS_DIR / "02_guardrails_stress_audit.png"
            page.screenshot(path=str(shot2), full_page=True)
            print(f"[OK] Saved {shot2}")

            # Screenshot 3: OOBE SAP v2 PDAs, 453-Tool Live SAP MCP, MultiHopper TRM Route & Ace Brief
            page.click('button[data-tab="integrations"]')
            page.wait_for_timeout(350)
            shot3 = ASSETS_DIR / "03_oobe_sap_multihopper.png"
            page.screenshot(path=str(shot3), full_page=True)
            print(f"[OK] Saved {shot3}")

            browser.close()
    finally:
        if os.name == "nt":
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        else:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()


if __name__ == "__main__":
    main()
