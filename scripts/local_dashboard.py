"""Start, seed and verify a disposable Supabase Postgres/PostgREST workspace."""

import argparse
import base64
import hashlib
import hmac
import json
import os
import secrets
import subprocess
import sys
import time
from pathlib import Path
from uuid import UUID
from urllib.error import HTTPError, URLError
from urllib.request import urlopen
from provider_fixtures import fixture_environment, provision, seed
from csv_import import supabase_request

ROOT = Path(__file__).resolve().parents[1]
DB_IMAGE = "public.ecr.aws/supabase/postgres@sha256:8630950b489ecc70563300180287a98c192a4a48f5ae00b4febdaeea1abe85de"
REST_IMAGE = "public.ecr.aws/supabase/postgrest@sha256:bea1c76a856fa39d1e542d25911cf95d02fe2bf971992d033044ff209f1504b8"
TENANT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
OTHER_TENANT = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
CONNECTION = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa"
OTHER_CONNECTION = "bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb"
OPERATOR = "22222222-2222-4222-8222-222222222222"
VIEWER = "33333333-3333-4333-8333-333333333333"
OTHER_OPERATOR = "44444444-4444-4444-8444-444444444444"
ADMIN = "55555555-5555-4555-8555-555555555555"
PENDING_META = "bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb"


def docker(*args, script=None, check=True):
    result = subprocess.run(["docker", *args], input=script, text=True, encoding="utf-8", capture_output=True)
    if check and result.returncode:
        # Environment arguments and database credentials must not appear in diagnostics.
        raise RuntimeError("Docker " + args[0] + " failed")
    return result


def psql(container, sql):
    result = docker("exec", "-i", "-u", "postgres", container, "psql", "-Xq", "-v", "ON_ERROR_STOP=1",
                    "-U", "postgres", "-d", "postgres", script=sql, check=False)
    if result.returncode:
        raise RuntimeError("Local database setup failed: " + result.stderr.splitlines()[0])


def jwt(secret, subject):
    def encode(value):
        return base64.urlsafe_b64encode(value).rstrip(b"=")
    header = encode(b'{"alg":"HS256","typ":"JWT"}')
    claims = encode(json.dumps(dict(sub=subject, role="authenticated", exp=int(time.time()) + 3600)).encode())
    payload = header + b"." + claims
    return (payload + b"." + encode(hmac.digest(secret.encode(), payload, hashlib.sha256))).decode()


def wait_http(url):
    for _ in range(60):
        try:
            with urlopen(url, timeout=1):
                return
        except HTTPError as exc:
            if exc.code < 500:
                return
        except (URLError, TimeoutError, ConnectionError, OSError):
            pass
        time.sleep(0.5)
    raise RuntimeError("Local HTTP service did not become ready")


def seed_workspace(db, test):
    psql(db, f"""
insert into auth.users(id) values ('{OPERATOR}'), ('{VIEWER}'), ('{OTHER_OPERATOR}');
insert into public.organizations (id,name) values
 ('{TENANT}','Fixture workspace'), ('{OTHER_TENANT}','Second workspace');
insert into public.memberships (tenant_id,user_id,role) values
 ('{TENANT}','{OPERATOR}','operator'), ('{TENANT}','{VIEWER}','viewer'),
 ('{OTHER_TENANT}','{OTHER_OPERATOR}','operator');
insert into public.platform_connections(id,tenant_id,provider,status,csv_is_fixture) values
 ('{CONNECTION}','{TENANT}','csv','active',true),
 ('{OTHER_CONNECTION}','{OTHER_TENANT}','csv','active',false);
insert into marcom_private.csv_sales_sources values
 ('{TENANT}','{CONNECTION}','synthetic-pos','store-1'),
 ('{OTHER_TENANT}','{OTHER_CONNECTION}','synthetic-pos','store-1');
insert into public.sync_jobs(tenant_id,connection_id,resource,status,idempotency_key)
 values ('{TENANT}','{CONNECTION}','fixture.ads','succeeded','fixture-dashboard'),
 ('{OTHER_TENANT}','{OTHER_CONNECTION}','private.fixture','queued','other-fixture');
""")
    if test:
        psql(db, f"""
insert into auth.users(id) values ('{ADMIN}');
insert into public.memberships (tenant_id,user_id,role) values
 ('{TENANT}','{ADMIN}','admin'), ('{OTHER_TENANT}','{ADMIN}','admin');
insert into public.platform_connections(id,tenant_id,provider,status,auth_ref)
 values ('{PENDING_META}','{OTHER_TENANT}','meta','pending','vault:synthetic-contract-only');
insert into marcom_private.provider_assets
 (tenant_id,connection_id,provider,asset_id,currency,source_timezone,source_type)
 values ('{OTHER_TENANT}','{PENDING_META}','meta','999','VND','Asia/Ho_Chi_Minh','live');
""")


def cli_import(env, kind):
    file = ROOT / "tests" / "fixtures" / "csv" / (kind + ".csv")
    run = subprocess.run([sys.executable, "-B", str(ROOT / "scripts" / "csv_import.py"), kind,
                          str(file), "--commit", CONNECTION], env=env, capture_output=True, text=True)
    if run.returncode != 2:
        raise RuntimeError("CSV CLI fixture HTTP import failed: " + run.stderr.strip())
    return json.loads(run.stdout)


def attribution_fixture(env, tenant):
    events = [dict(schemaVersion="1.0.0", eventId="fixture-touch-order-001", eventType="touchpoint",
                   occurredAt="2026-12-01T08:00:00+07:00", referenceId="fixture-utm-001",
                   source="fixture-crm", orderReference="order-001", currency="VND",
                   payload=dict(channel="paid_social"))]
    previous = {key: os.environ.get(key) for key in ("MARCOM_LOCAL_REST_URL", "MARCOM_ACCESS_TOKEN")}
    os.environ.update(MARCOM_LOCAL_REST_URL=env["MARCOM_LOCAL_REST_URL"], MARCOM_ACCESS_TOKEN=env["MARCOM_ACCESS_TOKEN"])
    try:
        supabase_request("rpc/ingest_attribution_events", env["MARCOM_ACCESS_TOKEN"],
                         dict(p_connection_id=CONNECTION, p_events=events))
    finally:
        for key, value in previous.items():
            if value is None: os.environ.pop(key, None)
            else: os.environ[key] = value
    worker = env["MARCOM_FIXTURE_WORKER_DB"]
    run = subprocess.run(["node", str(ROOT / "scripts" / "attribution_fixture_job.js"), tenant, CONNECTION,
                          "fixture-attribution-run"], env=dict(env, MARCOM_ATTRIBUTION_WORKER_DB=worker),
                         capture_output=True, text=True, timeout=20)
    if run.returncode:
        raise RuntimeError("Attribution fixture job failed: " + run.stderr.strip())
    result = json.loads(run.stdout)
    if result["allocatedRevenue"] != 470000000 or result["unattributedRevenue"] != 2000000:
        raise RuntimeError("Unexpected attribution fixture reconciliation: " + json.dumps(result))
    print("PASS: attribution fixture execution and balanced result persistence", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--test", action="store_true", help="run HTTP and dashboard assertions then remove the stack")
    parser.add_argument("--browser", action="store_true", help="also run Playwright Chromium in test mode")
    parser.add_argument("--keep", action="store_true", help="keep disposable dashboard and database after verification")
    parser.add_argument("--port", type=int, default=4173)
    args = parser.parse_args()
    if args.browser and not args.test:
        parser.error("--browser requires --test")
    suffix = secrets.token_hex(6)
    db, rest, network = (f"marcom-{resource}-{suffix}" for resource in ("db", "rest", "net"))
    password, db_password = (secrets.token_hex(24) for _ in range(2))
    signing = os.environ.get("MARCOM_FIXTURE_JWT_SECRET") or secrets.token_hex(24)
    web = None
    try:
        docker("network", "create", network)
        docker("run", "--detach", "--rm", "--name", db, "--network", network, "-p", "127.0.0.1::5432",
               "-e", "POSTGRES_PASSWORD=" + db_password, DB_IMAGE)
        for _ in range(60):
            if docker("exec", db, "pg_isready", "-q", "-h", "127.0.0.1", "-U", "postgres",
                      "-d", "postgres", check=False).returncode == 0:
                break
            time.sleep(1)
        else:
            raise RuntimeError("Local database did not become ready")
        for migration in sorted((ROOT / "supabase" / "migrations").glob("*.sql")):
            psql(db, migration.read_text(encoding="utf-8"))
        seed_workspace(db, args.test)
        worker_password = secrets.token_hex(24)
        psql(db, provision(TENANT, worker_password))
        worker_port = docker("port", db, "5432/tcp").stdout.strip().rsplit(":", 1)[-1]
        psql(db, f"create role marcom_local_api login noinherit password '{password}'; grant anon, authenticated to marcom_local_api;")
        docker("run", "--detach", "--rm", "--name", rest, "--network", network, "-p", "127.0.0.1::3000",
               "-e", f"PGRST_DB_URI=postgresql://marcom_local_api:{password}@{db}:5432/postgres",
               "-e", "PGRST_DB_SCHEMAS=public", "-e", "PGRST_DB_ANON_ROLE=anon",
               "-e", "PGRST_JWT_SECRET=" + signing, REST_IMAGE)
        rest_url = "http://" + docker("port", rest, "3000/tcp").stdout.strip()
        wait_http(rest_url + "/")
        env = fixture_environment(TENANT, worker_port, worker_password)
        env.update(MARCOM_LOCAL_REST_URL=rest_url, MARCOM_ACCESS_TOKEN=jwt(signing, OPERATOR))
        env.update(MARCOM_REPORTING_TOKEN=os.environ.get("MARCOM_REPORTING_TOKEN", env["MARCOM_ACCESS_TOKEN"]),
                   MARCOM_REPORTING_READ_TOKEN=os.environ.get("MARCOM_REPORTING_READ_TOKEN", env["MARCOM_ACCESS_TOKEN"]),
                   MARCOM_REPORTING_TENANT=os.environ.get("MARCOM_REPORTING_TENANT", TENANT),
                   MARCOM_AUDIT_CONNECTION_ID=os.environ.get("MARCOM_AUDIT_CONNECTION_ID", str(UUID(int=0x1001))),
                   MARCOM_AUDIT_ACCOUNT_ID=os.environ.get("MARCOM_AUDIT_ACCOUNT_ID", "123"))
        env.pop("MARCOM_PILOT_WORKER_DB", None)
        env["MARCOM_PILOT_PROFILES"] = json.dumps([dict(
            tenant_id=OTHER_TENANT, connection_id=PENDING_META, asset_id="999", provider="meta",
            currency="VND", source_timezone="Asia/Ho_Chi_Minh",
            credentials=dict(accessToken="synthetic-contract-only"), operations=[],
        )]) if args.test else "[]"
        env["MARCOM_FIXTURE_SESSION"] = env["MARCOM_ACCESS_TOKEN"]
        for kind, initial in (("ads", 3), ("sales", 5)):
            assert cli_import(env, kind)["changed_rows"] == initial
            assert cli_import(env, kind)["changed_rows"] == 0
        print("PASS: CSV CLI HTTP commit on disposable Supabase Postgres/PostgREST and zero-change replay", flush=True)
        seed(env, TENANT, args.test)
        attribution_fixture(env, TENANT)
        web_port = 0 if args.test else args.port
        web = subprocess.Popen([sys.executable, "-B", str(ROOT / "apps" / "web" / "server.py"), "--port", str(web_port)],
                               env=env, stdout=subprocess.PIPE, text=True)
        url = web.stdout.readline().strip().removeprefix("MarCom OS ")
        if not url:
            raise RuntimeError("Dashboard could not start")
        print("Dashboard " + url, flush=True)
        if args.test:
            sys.path.insert(0, str(ROOT / "tests"))
            if args.browser:
                from browser_vertical import verify as verify_browser
                verify_browser(url, env["MARCOM_ACCESS_TOKEN"])
            from http_vertical import verify
            verify(url, rest_url, env["MARCOM_ACCESS_TOKEN"], jwt(signing, VIEWER),
                   jwt(signing, OTHER_OPERATOR), TENANT, OTHER_TENANT, OTHER_CONNECTION,
                   jwt(signing, ADMIN), PENDING_META)
            if args.keep:
                print("Keeping fixture dashboard and disposable database", flush=True)
                return web.wait()
        else:
            return web.wait()
    except KeyboardInterrupt:
        return 0
    finally:
        if web and web.poll() is None:
            web.terminate()
            web.wait()
        if not args.keep:
            docker("rm", "-f", rest, check=False)
            docker("rm", "-f", db, check=False)
            docker("network", "rm", network, check=False)


if __name__ == "__main__":
    raise SystemExit(main())
