"""Synthetic provider connections for the disposable dashboard only."""

import json
import os
import secrets
import subprocess
from pathlib import Path
from uuid import UUID

ROOT = Path(__file__).resolve().parents[1]
DAY = "2026-12-01"
FIXTURES = {
    str(UUID(int=0x1001)): ("meta", "123", ("provider.ads",)),
    str(UUID(int=0x1002)): ("google", "1234567890", ("provider.ads",)),
    str(UUID(int=0x1003)): ("tiktok", "1001", ("provider.ads",)),
    str(UUID(int=0x1004)): ("shopee", "10", ("provider.orders", "provider.refunds")),
    str(UUID(int=0x1005)): ("tiktok_shop", "fixture-shop", ("provider.orders", "provider.refunds")),
    str(UUID(int=0x1006)): ("kiotviet", "77", ("provider.orders", "provider.refunds")),
}


def provision(tenant, password):
    sql = [f"create role marcom_fixture_worker login in role marcom_job_worker password '{password}';"]
    sql.append(f"insert into marcom_private.worker_scopes (database_login, tenant_id, connection_id, resource, partition_key) values ('marcom_fixture_worker', '{tenant}', 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', 'attribution', 'fixture');")
    for connection, (provider, asset, resources) in FIXTURES.items():
        sql.append(f"""
insert into public.platform_connections (id, tenant_id, provider, status)
 values ('{connection}', '{tenant}', '{provider}', 'active');
insert into marcom_private.provider_assets
 (tenant_id, connection_id, provider, asset_id, currency, source_timezone, source_type)
 values ('{tenant}', '{connection}', '{provider}', '{asset}', 'VND', 'Asia/Ho_Chi_Minh', 'provider_fixture');""")
        sql.extend(f"""
insert into marcom_private.worker_scopes (database_login, tenant_id, connection_id, resource, partition_key)
 values ('marcom_fixture_worker', '{tenant}', '{connection}', '{resource}', '{asset}');"""
                   for resource in resources)
    return "\n".join(sql)


def run_fixture(env, tenant, connection, key):
    if env.get("MARCOM_PROVIDER_FIXTURE_TENANT") != tenant or connection not in FIXTURES:
        raise ValueError("Fixture connection unavailable")
    provider, asset, resources = FIXTURES[connection]
    outcomes = []
    for resource in resources:
        result = subprocess.run(
            ["node", str(ROOT / "scripts/provider_fixture_job.js"), tenant, connection,
             resource, asset, key + ":" + resource], env=env, text=True, capture_output=True, timeout=20,
        )
        if result.returncode:
            raise RuntimeError(f"{provider} fixture {resource} failed. See Sync history.")
        outcomes.append(json.loads(result.stdout))
    return outcomes


def fixture_environment(tenant, port, password):
    return dict(os.environ, MARCOM_PROVIDER_FIXTURE_TENANT=tenant,
                MARCOM_FIXTURE_WORKER_DB=f"postgresql://marcom_fixture_worker:{password}@127.0.0.1:{port}/postgres")


def seed(env, tenant, test):
    expected = [3, 4, 4, 4, 2, 2]
    for connection, count in zip(FIXTURES, expected):
        first = run_fixture(env, tenant, connection, "fixture-initial")
        if sum(outcome["changed"] for outcome in first) != count:
            raise RuntimeError("Unexpected provider fixture write counts")
        if test:
            same_job = run_fixture(env, tenant, connection, "fixture-initial")
            new_job = run_fixture(env, tenant, connection, "fixture-replay")
            if not all(outcome["status"] == "no_claim" and outcome["changed"] == 0 for outcome in same_job):
                raise RuntimeError("Provider job idempotency failed")
            if not all(outcome["status"] == "succeeded" and outcome["changed"] == 0 for outcome in new_job):
                raise RuntimeError("Provider fixture rows changed on replay")
    print("PASS: provider fixture jobs, scoped persistence and report inputs", flush=True)
