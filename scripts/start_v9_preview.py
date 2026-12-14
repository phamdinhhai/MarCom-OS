#!/usr/bin/env python3
"""Lightweight no-Docker launcher for MarCom OS V9.0 Gate B Interactive Design Preview.

Starts ONLY the Next.js Cloud UI bound strictly to loopback (127.0.0.1:3115) with
MARCOM_V9_PREVIEW_STANDALONE=1 so the Owner can review /v9-preview without starting
Docker Desktop, Supabase, PostgreSQL, or MarCom Data Engine (zero drive C: impact).
"""
from __future__ import annotations

import argparse
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CLOUD_DIR = ROOT / "apps" / "adport" / "apps" / "cloud"


def wait_ready(url: str, timeout: int = 30) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(0.5)
    return False


def main() -> int:
    parser = argparse.ArgumentParser(description="Start lightweight V9.0 design preview without Docker.")
    parser.add_argument("--port", type=int, default=3115, help="Loopback port (default: 3115)")
    args = parser.parse_args()

    next_dir = CLOUD_DIR / ".next"
    if not next_dir.exists():
        print("[v9-preview] Missing .next build. Run 'npm.cmd run build' inside apps/adport/apps/cloud first.", file=sys.stderr)
        return 1

    env = os.environ.copy()
    env["MARCOM_V9_PREVIEW_STANDALONE"] = "1"
    env["PORT"] = str(args.port)
    env["HOSTNAME"] = "127.0.0.1"

    url = f"http://127.0.0.1:{args.port}/v9-preview"
    print(f"[v9-preview] Starting lightweight V9.0 preview (no Docker) at {url} ...")
    cmd = ["npx.cmd" if os.name == "nt" else "npx", "next", "start", "-H", "127.0.0.1", "-p", str(args.port)]
    proc = subprocess.Popen(cmd, cwd=str(CLOUD_DIR), env=env)

    try:
        if wait_ready(url):
            print(f"[v9-preview] READY -> Open in browser: {url}")
            print("[v9-preview] Press Ctrl+C to stop.")
        else:
            print(f"[v9-preview] Server did not respond HTTP 200 at {url} within 30s.", file=sys.stderr)
        return proc.wait()
    except KeyboardInterrupt:
        print("\n[v9-preview] Stopping preview server...")
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
