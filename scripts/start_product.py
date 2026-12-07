"""Unified local launcher for MarCom-OS (sole authoritative workspace).

Starts:
  1. MarCom Analytics & Data Engine (disposable fixture Supabase Postgres/PostgREST
     + Python API/reporting server at http://127.0.0.1:<engine-port>)
  2. Adport Cloud Main Portal (Next.js production/dev server from apps/adport/apps/cloud
     at http://localhost:<portal-port>) wired server-side to the Data Engine via
     MARCOM_ANALYTICS_ORIGIN, MARCOM_REPORTING_TOKEN, and MARCOM_REPORTING_TENANT_MAP.

No ForkLab path is used. Keep secrets out of Git, stdout, and logs.
"""
from __future__ import annotations

import argparse
import json
import os
import secrets
import shutil
import subprocess
import sys
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
ADPORT_DIR = ROOT / "apps" / "adport"
CLOUD_DIR = ADPORT_DIR / "apps" / "cloud"
CLOUD_ENV_FILE = CLOUD_DIR / ".env.local"
DEFAULT_FIXTURE_TENANT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"


def parse_env_file(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.exists():
        return values
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
            val = val[1:-1]
        if key:
            values[key] = val
    return values


def wait_http(url: str, timeout: float = 90.0) -> int:
    deadline = time.time() + timeout
    last_err: Exception | None = None
    while time.time() < deadline:
        try:
            with urlopen(url, timeout=3) as resp:
                return resp.status
        except HTTPError as exc:
            return exc.code
        except (URLError, ConnectionError, OSError, TimeoutError) as exc:
            last_err = exc
            time.sleep(1.0)
    raise RuntimeError(f"Service did not become ready at {url}: {last_err}")


def resolve_pnpm_cmd() -> list[str]:
    for candidate in ("pnpm.cmd", "pnpm"):
        found = shutil.which(candidate)
        if found:
            return [found]
    for candidate in ("corepack.cmd", "corepack"):
        found = shutil.which(candidate)
        if found:
            return [found, "pnpm"]
    raise RuntimeError("pnpm/corepack not found on PATH.")


def merge_tenant_map(existing_raw: str | None, org_ids: list[str], tenant_id: str) -> str:
    mapping: dict[str, str] = {}
    if existing_raw:
        try:
            parsed = json.loads(existing_raw)
            if isinstance(parsed, dict):
                mapping.update({str(k): str(v) for k, v in parsed.items()})
        except json.JSONDecodeError:
            pass
    for org_id in org_ids:
        if org_id and org_id not in mapping:
            mapping[org_id] = tenant_id
    return json.dumps(mapping)


def query_local_adport_org_ids() -> list[str]:
    try:
        out = subprocess.run(
            [
                "docker", "exec", "supabase_db_adport",
                "psql", "-U", "postgres", "-d", "postgres", "-At",
                "-c", "select id from public.organizations order by created_at asc limit 20;",
            ],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if out.returncode == 0:
            return [line.strip() for line in out.stdout.splitlines() if line.strip()]
    except OSError:
        pass
    return []


def main() -> int:
    parser = argparse.ArgumentParser(description="Start unified MarCom-OS (Adport Portal + MarCom Data Engine).")
    parser.add_argument("--portal-port", type=int, default=3110)
    parser.add_argument("--engine-port", type=int, default=4173)
    parser.add_argument("--dev", action="store_true", help="Run Next.js dev server instead of built production server.")
    parser.add_argument("--skip-engine", action="store_true", help="Reuse an already running MarCom Data Engine.")
    args = parser.parse_args()

    if not CLOUD_ENV_FILE.exists():
        print(
            f"Missing {CLOUD_ENV_FILE}. Copy apps/adport/apps/cloud/.env.example to .env.local "
            "and populate your local Supabase/Adport keys first.",
            file=sys.stderr,
        )
        return 1

    cloud_env_from_file = parse_env_file(CLOUD_ENV_FILE)
    reporting_token = (
        os.environ.get("MARCOM_REPORTING_TOKEN")
        or cloud_env_from_file.get("MARCOM_REPORTING_TOKEN")
        or secrets.token_urlsafe(24)
    )
    engine_origin = f"http://127.0.0.1:{args.engine_port}"
    portal_origin = f"http://localhost:{args.portal_port}"

    org_ids = query_local_adport_org_ids()
    tenant_map = merge_tenant_map(
        os.environ.get("MARCOM_REPORTING_TENANT_MAP") or cloud_env_from_file.get("MARCOM_REPORTING_TENANT_MAP"),
        org_ids,
        DEFAULT_FIXTURE_TENANT,
    )

    engine_proc: subprocess.Popen[str] | None = None
    portal_proc: subprocess.Popen[str] | None = None

    try:
        if not args.skip_engine:
            engine_env = os.environ.copy()
            engine_env["MARCOM_REPORTING_TOKEN"] = reporting_token
            engine_env["MARCOM_REPORTING_TENANT"] = DEFAULT_FIXTURE_TENANT
            print(f"[MarCom-OS] Starting MarCom Data Engine on {engine_origin} ...", flush=True)
            engine_proc = subprocess.Popen(
                [sys.executable, "-B", str(ROOT / "scripts" / "local_dashboard.py"), "--port", str(args.engine_port)],
                cwd=str(ROOT),
                env=engine_env,
            )
            wait_http(f"{engine_origin}/healthz", timeout=120.0)
            print(f"[MarCom-OS] Data Engine ready at {engine_origin}/healthz", flush=True)
        else:
            wait_http(f"{engine_origin}/healthz", timeout=15.0)
            print(f"[MarCom-OS] Reusing running Data Engine at {engine_origin}", flush=True)

        portal_env = os.environ.copy()
        portal_env.update(cloud_env_from_file)
        portal_env["ADPORT_CLOUD_BASE_URL"] = portal_origin
        portal_env["MARCOM_ANALYTICS_ORIGIN"] = engine_origin
        portal_env["MARCOM_REPORTING_TOKEN"] = reporting_token
        portal_env["MARCOM_REPORTING_TENANT_MAP"] = tenant_map
        portal_env.setdefault("MARCOM_INTERNAL_SINGLE_USER", "1")
        if not args.skip_engine:
            portal_env.setdefault("MARCOM_AUDIT_CONNECTION_ID", "00000000-0000-0000-0000-000000001001")
            portal_env.setdefault("MARCOM_AUDIT_ACCOUNT_ID", "123")
        portal_env["PORT"] = str(args.portal_port)

        pnpm_cmd = resolve_pnpm_cmd()
        next_subcmd = "dev" if args.dev else "start"
        if not args.dev and not (CLOUD_DIR / ".next" / "BUILD_ID").exists():
            print("[MarCom-OS] No .next build found; building @adport/cloud ...", flush=True)
            subprocess.run(
                pnpm_cmd + ["--dir", str(ADPORT_DIR), "--filter", "@adport/cloud", "build"],
                cwd=str(ROOT),
                env=portal_env,
                check=True,
            )

        print(f"[MarCom-OS] Starting Adport Cloud Portal on {portal_origin} ...", flush=True)
        portal_proc = subprocess.Popen(
            pnpm_cmd
            + ["--dir", str(ADPORT_DIR), "--filter", "@adport/cloud", next_subcmd, "--hostname", "127.0.0.1", "--port", str(args.portal_port)],
            cwd=str(ROOT),
            env=portal_env,
        )
        wait_http(f"{portal_origin}/login", timeout=90.0)
        print(f"[MarCom-OS] Unified product ready:", flush=True)
        print(f"  - Main Portal (Adport Cloud): {portal_origin}/login", flush=True)
        print(f"  - Connection Center:          {portal_origin}/dashboard/connections", flush=True)
        print(f"  - MarCom Analytics:           {portal_origin}/dashboard/marcom", flush=True)
        print(f"  - MarCom Data Engine (API):   {engine_origin}/healthz", flush=True)

        while True:
            if portal_proc.poll() is not None:
                return portal_proc.returncode or 0
            if engine_proc and engine_proc.poll() is not None:
                return engine_proc.returncode or 1
            time.sleep(1.0)
    except KeyboardInterrupt:
        return 0
    finally:
        for proc in (portal_proc, engine_proc):
            if proc and proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    proc.kill()


if __name__ == "__main__":
    raise SystemExit(main())
