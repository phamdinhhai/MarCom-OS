"""Loopback, tenant-scoped dashboard and CSV import UI."""

import argparse
import base64
import csv
import json
import os
import secrets
import sys
import subprocess
import time
from datetime import date
from decimal import Decimal
from html import escape
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from uuid import UUID

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from csv_import import MAX_BYTES, parse_csv, supabase_request
from provider_fixtures import FIXTURES, run_fixture

PAGES = {
    "overview": "Overview", "advertising": "Advertising performance",
    "commerce": "Commerce & revenue", "profitability": "Profitability",
    "integrations": "Integration center", "import": "CSV data import",
    "sync": "Sync history", "settings": "Organization settings",
}
ASSETS = {
    "/styles.css": (HERE / "styles.css", "text/css"),
    "/app.js": (HERE / "app.js", "text/javascript"),
    "/bootstrap.css": (ROOT / "node_modules/bootstrap/dist/css/bootstrap.min.css", "text/css"),
}
SOURCE_LABELS = {"provider_fixture": "Provider fixture", "live": "Verified live"}
PROVIDER_NAMES = {
    "meta": "Meta Ads", "google": "Google Ads", "tiktok": "TikTok Ads",
    "shopee": "Shopee", "tiktok_shop": "TikTok Shop", "kiotviet": "KiotViet", "csv": "CSV",
}


class AccessDenied(Exception):
    pass


def field(row, key):
    value = row.get(key)
    return "—" if value is None else str(value)


def query(token, table, columns, **filters):
    return supabase_request(table + "?" + urlencode(dict(select=columns, **filters)), token)


def context(token, tenant=None):
    # Only 1 authorized organization is selected at a time. RLS validates the signed subject.
    match = dict(id="eq." + tenant) if tenant else {}
    orgs = query(token, "organizations", "id,name,base_currency,reporting_timezone", order="name,id", limit=100, **match)
    if not orgs:
        raise AccessDenied()
    org = orgs[0]
    scope = "eq." + org["id"]
    members = query(token, "memberships", "role", tenant_id=scope, limit=1)
    if not members:
        raise AccessDenied()
    return org, members[0]["role"]


def connections(token, scope):
    return query(token, "platform_connections", "id,provider,status,scopes,csv_is_fixture,expires_at,revoked_at",
                 tenant_id=scope, order="provider,id", limit=100)


def provider_state(token, scope):
    origins = query(token, "v_provider_connection_origins",
                    "connection_id,provider,source_type,verified_at", tenant_id=scope, limit=100)
    syncs = query(token, "v_provider_sync",
                  "connection_id,resource,status,error_category,last_success_at",
                  tenant_id=scope, limit=100)
    return origins, syncs


def fixture_sync_available(org_id, connection, role):
    return (role in ("operator", "admin") and org_id == os.environ.get("MARCOM_PROVIDER_FIXTURE_TENANT")
            and connection["id"] in FIXTURES and connection["status"] == "active"
            and not connection["revoked_at"])


def provider_table(rows, columns):
    display = [{**row, "source_type": SOURCE_LABELS[row["source_type"]],
                "provider": PROVIDER_NAMES.get(row["provider"], row["provider"])} for row in rows]
    return table(display, columns)


def integration_panel(token, tenant, scope, cfg, role):
    origins, syncs = provider_state(token, scope)
    rows, actions = [], []
    for connection in cfg:
        current = [item for item in origins if item["connection_id"] == connection["id"]]
        history = [item for item in syncs if item["connection_id"] == connection["id"]]
        provider = connection["provider"]
        if provider == "csv":
            source = "Synthetic CSV fixture" if connection["csv_is_fixture"] else "Imported CSV"
            authorization = connection["status"]
            capability = "CSV import"
        else:
            source = ", ".join(dict.fromkeys(SOURCE_LABELS[item["source_type"]] for item in current)) or "—"
            verified = any(item["source_type"] == "live" and item["verified_at"] for item in current)
            authorization = ("Verified read" if verified else "Provider approval pending") if connection["status"] == "active" else connection["status"]
            capability = "Read adapter"
        rows.append(dict(
            provider=PROVIDER_NAMES.get(provider, provider), state=capability, status=authorization,
            source=source, scopes=", ".join(connection["scopes"]) or "—",
            last_success=max((item["last_success_at"] for item in history if item["last_success_at"]), default=None),
            error=", ".join(item["resource"] + ": " + item["error_category"] for item in history if item["error_category"]) or "—",
            revoke="Revoked" if connection["revoked_at"] or connection["status"] == "revoked" else
                   ("Owner-managed" if provider != "csv" else "Local import"),
        ))
        if fixture_sync_available(tenant, connection, role):
            actions.append(f'<form action="/provider-fixture/sync" method="post">'
                           f'<input type="hidden" name="tenant" value="{tenant}">'
                           f'<input type="hidden" name="connection" value="{escape(connection["id"])}">'
                           f'<button class="btn btn-sm btn-outline-success">Sync {escape(PROVIDER_NAMES[provider])} fixture</button></form>')
    configured = {connection["provider"] for connection in cfg}
    rows.extend(dict(provider=name, state="Read adapter", status="Not connected", revoke="—")
                for provider, name in PROVIDER_NAMES.items() if provider not in configured and provider != "csv")
    body = table(rows, [("provider", "Provider"), ("state", "Implementation"), ("status", "Authorization"),
                        ("source", "Data origin"), ("scopes", "Granted scopes"), ("last_success", "Last successful sync"),
                        ("error", "Sync error"), ("revoke", "Disconnect / revoke")])
    if actions:
        body += '<h2 class="section-heading">Manual fixture sync</h2><div class="d-flex flex-wrap gap-2">' + "".join(actions) + "</div>"
    return body


def amount(value):
    if value is None:
        return "—"
    formatted = f"{Decimal(value):,.6f}"
    return formatted.rstrip("0").rstrip(".") if "." in formatted else formatted


def table(rows, fields):
    if not rows:
        return '<div class="empty panel">No records for this selection.</div>'
    head = "".join("<th>" + escape(label) + "</th>" for _, label in fields)
    body = "".join("<tr>" + "".join("<td>" + escape(field(row, key)) + "</td>" for key, _ in fields) + "</tr>" for row in rows)
    return '<div class="panel table-responsive"><table class="table align-middle mb-0"><thead><tr>' + head + "</tr></thead><tbody>" + body + "</tbody></table></div>"


def kpis(row, metrics):
    cards = []
    for key, label in metrics:
        value = row.get(key)
        formatted = f"{value:.2f}×" if key == "mer" and value is not None else amount(value)
        cards.append(f'<section class="panel metric"><h2>{escape(label)}</h2><strong>{formatted}</strong></section>')
    return '<div class="metrics">' + "".join(cards) + "</div>"


def dashboard_page(token, tenant, view, selected_date):
    org, role = context(token, tenant)
    tenant = org["id"]
    scope = "eq." + tenant
    cfg = connections(token, scope)
    csv_connection = next((row for row in cfg if row["provider"] == "csv"), None)
    provenance = ("CSV fixture" if csv_connection["csv_is_fixture"] else "Imported CSV") if csv_connection else "No CSV connection"
    currency = org["base_currency"]
    if selected_date is None:
        comparable = {"spend": "gt.0", "net_revenue": "not.is.null"} if csv_connection and csv_connection["csv_is_fixture"] else {}
        dates = query(token, "v_marketing_overview", "report_date", tenant_id=scope, currency="eq." + currency,
                      order="report_date.desc", limit=1, **comparable)
        selected_date = dates[0]["report_date"] if dates else date.today().isoformat()
    day = selected_date
    day_filter = dict(tenant_id=scope, report_date="eq." + day, currency="eq." + currency)
    if view in {"overview", "profitability"}:
        rows = query(token, "v_marketing_overview",
                     "spend,gross_sales,net_revenue,mer,contribution_profit,paid_orders,orders_with_known_refunds,"
                     "orders_with_known_costs,ads_rows_unaligned,oldest_ads_ingested_at,oldest_sales_ingested_at",
                     **day_filter)
        row = rows[0] if rows else {}
        metrics = [("spend", "Ad spend"), ("net_revenue", "Net revenue"), ("mer", "MER"), ("contribution_profit", "Contribution profit")]
        if view == "profitability":
            metrics = [("gross_sales", "Gross sales"), ("net_revenue", "Net revenue"), ("spend", "Ad spend"),
                       ("contribution_profit", "Contribution profit")]
        body = kpis(row, metrics)
        body += ('<h2 class="section-heading">Reporting coverage</h2>' + table(
            [{"label": label, "value": field(row, key)} for key, label in (
                ("paid_orders", "Eligible orders"), ("orders_with_known_refunds", "Orders with known refunds"),
                ("orders_with_known_costs", "Orders with complete costs"), ("ads_rows_unaligned", "Ads rows in another timezone"),
                ("oldest_ads_ingested_at", "Oldest Ads import"), ("oldest_sales_ingested_at", "Oldest Sales import"))],
            [("label", "Measure"), ("value", "Value")]))
        if view == "profitability":
            body += '<p class="hint">Contribution profit subtracts ad spend and known variable costs from net revenue. Net accounting profit is outside this report.</p>'
        if view == "overview":
            provider_rows = query(token, "v_provider_ads_summary",
                "provider,source_type,currency,source_timezone,spend,accounts,accounts_with_spend",
                tenant_id=scope, report_date="eq." + day, order="provider,source_type,currency,source_timezone", limit=100)
            body += '<h2 class="section-heading">Provider advertising</h2>' + provider_table(provider_rows, [
                ("provider", "Provider"), ("source_type", "Provenance"), ("currency", "Currency"),
                ("source_timezone", "Source timezone"), ("spend", "Spend"),
                ("accounts", "Accounts"), ("accounts_with_spend", "With spend")])
    elif view == "advertising":
        fields = [("source_name", "Source"), ("account_id", "Account"), ("source_timezone", "Source timezone"),
                  ("spend", "Spend"), ("impressions", "Impressions"), ("clicks", "Clicks"),
                  ("platform_conversions", "Platform conversions"), ("platform_value", "Platform value")]
        rows = query(token, "ad_performance_daily", ",".join(key for key, _ in fields), tenant_id=scope,
                     source_date="eq." + day, currency="eq." + currency, source_type="eq.csv",
                     order="source_name,account_id", limit=100)
        body = '<p class="hint">Platform-attributed conversion value stays separate from first-party revenue.</p>' + table(rows, fields)
        native_fields = [("provider", "Provider"), ("source_type", "Provenance"), ("account_id", "Account"),
                         ("currency", "Currency"), ("source_timezone", "Source timezone"), *fields[3:]]
        native_rows = query(token, "v_provider_ads_daily", ",".join(key for key, _ in native_fields),
                            tenant_id=scope, report_date="eq." + day, order="provider,account_id", limit=100)
        body += '<h2 class="section-heading">Provider daily metrics</h2>' + provider_table(native_rows, native_fields)
        campaign_fields = [("provider", "Provider"), ("source_type", "Provenance"), ("asset_id", "Account"),
                           ("external_id", "Campaign ID"), ("source_label", "Campaign"), ("source_status", "Status")]
        campaigns = query(token, "provider_evidence", ",".join(key for key, _ in campaign_fields),
                          tenant_id=scope, kind="eq.campaign", order="provider,external_id", limit=100)
        body += '<h2 class="section-heading">Provider campaigns</h2>' + provider_table(campaigns, campaign_fields)
    elif view == "commerce":
        fields = [("external_order_id", "Order"), ("source_name", "Source"), ("store_id", "Store"),
                  ("status", "Status"), ("gross", "Gross"), ("refund_amount", "Refund"), ("net_revenue", "Net revenue")]
        rows = query(token, "v_dashboard_orders", ",".join(key for key, _ in fields),
                     **day_filter, order="external_order_id", limit=100)
        body = table(rows, fields)
        evidence_fields = [("provider", "Provider"), ("source_type", "Provenance"), ("kind", "Record"),
                           ("external_id", "ID"), ("external_order_id", "Linked order"), ("source_status", "Status"),
                           ("currency", "Currency"), ("source_total", "Reported amount"), ("settled_total", "Settled amount"),
                           ("item_rows", "Item rows")]
        evidence = query(token, "v_provider_commerce", ",".join(key for key, _ in evidence_fields),
                         tenant_id=scope, report_date="eq." + day, order="provider,kind,external_id", limit=100)
        body += ('<h2 class="section-heading">Provider order and return evidence</h2>'
                 '<p class="hint">Reported amounts await settlement reconciliation.</p>'
                 + provider_table(evidence, evidence_fields))
    elif view == "integrations":
        body = integration_panel(token, tenant, scope, cfg, role)
    elif view == "import":
        can_import = role in ("operator", "admin") and csv_connection and csv_connection["status"] == "active"
        if can_import:
            body = ('<section class="panel import-card"><h2>Validate an export</h2>'
                '<p>Select Ads or Sales and choose a UTF-8 CSV. Review rejected lines before committing valid rows.</p>'
                f'<form id="csv-form" data-tenant="{tenant}">'
                '<label class="form-label" for="csv-kind">Dataset</label>'
                '<select class="form-select mb-3" id="csv-kind"><option value="ads">Advertising</option><option value="sales">Sales</option></select>'
                '<label class="form-label" for="csv-file">CSV file</label><input class="form-control mb-3" id="csv-file" type="file" accept=".csv,text/csv" required>'
                '<button class="btn btn-outline-success" type="submit">Preview CSV</button>'
                ' <button class="btn btn-success" id="commit" type="button" disabled>Commit valid rows</button>'
                '</form><pre id="import-result" role="status" aria-live="polite"></pre></section>')
        else:
            body = '<p class="panel">CSV import requires an active CSV connection and an operator or admin membership.</p>'
    elif view == "sync":
        fields = [("resource", "Resource"), ("status", "Status"), ("attempt", "Attempt"),
                  ("lease_until", "Lease until"), ("error_category", "Error"), ("updated_at", "Updated")]
        rows = query(token, "sync_jobs", ",".join(key for key, _ in fields), tenant_id=scope,
                     order="updated_at.desc,id", limit=100)
        body = table(rows, fields)
    else:
        body = table([org | {"role": role, "writeback": "Disabled", "policy": "Provisional"}],
                     [("name", "Organization"), ("base_currency", "Currency"), ("reporting_timezone", "Timezone"),
                      ("role", "Membership"), ("writeback", "Provider write-back"), ("policy", "Pilot rules")])

    links = "".join(
        '<a class="' + ("nav-current" if view == key else "") + '" href="/?' +
        escape(urlencode(dict(view=key, tenant=tenant, day=day))) + '">' + escape(name) + "</a>" for key, name in PAGES.items())
    date_form = (f'<form class="date-filter" method="get"><input type="hidden" name="view" value="{view}">'
                 f'<input type="hidden" name="tenant" value="{tenant}"><label for="day">Reporting date</label>'
                 f'<input class="form-control form-control-sm" id="day" type="date" name="day" value="{day}" required>'
                 '<button class="btn btn-sm btn-outline-success">Apply</button></form>') if view in (
                     "overview", "profitability", "commerce", "advertising") else ""
    return layout(PAGES[view], f'<div class="shell"><aside><a class="brand" href="/">MarCom <b>OS</b></a>'
                  f'<div class="workspace">{escape(org["name"])}</div><nav aria-label="Workspace">{links}</nav></aside>'
                  f'<main><header><div><span class="badge text-bg-success">{escape(provenance)}</span>'
                  f'<h1>{escape(PAGES[view])}</h1><p>{escape(currency)} · {escape(org["reporting_timezone"])}</p></div>'
                  f'<div>{date_form}<form action="/logout" method="post"><button class="btn btn-sm btn-link">Sign out</button></form></div>'
                  f'</header>{body}</main></div>')


def layout(title, body):
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>{escape(title)} · MarCom OS</title>
<link rel="stylesheet" href="/bootstrap.css"><link rel="stylesheet" href="/styles.css">
<script defer src="/app.js"></script></head><body>{body}</body></html>'''


def login_page(message=""):
    fixture = '<button class="btn btn-outline-success mt-2" name="fixture" value="yes">Open fixture workspace</button>' if os.environ.get("MARCOM_FIXTURE_SESSION") else ""
    return layout("Sign in", f'''<main class="login"><section class="panel"><p class="workspace">MarCom OS</p>
<h1>Sign in</h1><p>Use an authorized Supabase user session for this workspace.</p>
<p role="status">{escape(message)}</p><form method="post" action="/login">
<label class="form-label" for="token">Short-lived user access token</label>
<input class="form-control mb-3" id="token" name="token" type="password" autocomplete="off">
<button class="btn btn-success">Sign in</button>{fixture}</form></section></main>''')


def user_expiry(token):
    if len(token) > 8192:
        raise AccessDenied()
    try:
        _, claims, _ = token.split(".")
        data = json.loads(base64.urlsafe_b64decode(claims + "=" * (-len(claims) % 4)))
        expiry = int(data["exp"])
        if data["role"] != "authenticated" or expiry <= time.time():
            raise ValueError()
        UUID(data["sub"])
        return expiry
    except (ValueError, TypeError, KeyError):
        raise AccessDenied() from None


class Dashboard(BaseHTTPRequestHandler):
    sessions = {}

    def log_message(self, *_args):
        pass

    def send(self, status, payload=b"", content_type="text/html; charset=utf-8", **headers):
        if isinstance(payload, str):
            payload = payload.encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
        self.send_header("X-Content-Type-Options", "nosniff")
        for key, value in headers.items():
            self.send_header(key.replace("_", "-"), value)
        self.end_headers()
        self.wfile.write(payload)

    def json(self, status, result):
        self.send(status, json.dumps(result), "application/json")

    def valid_host(self):
        port = self.server.server_address[1]
        return self.headers.get("Host") in (f"127.0.0.1:{port}", f"localhost:{port}")

    def session_id(self):
        try:
            cookie = SimpleCookie(self.headers.get("Cookie", ""))
            return cookie["marcom_session"].value if "marcom_session" in cookie else ""
        except CookieError:
            return ""

    def token(self):
        session = self.sessions.get(self.session_id())
        if not session or session[0] <= time.time():
            raise AccessDenied()
        return session[1]

    def read_body(self, maximum):
        length = int(self.headers.get("Content-Length") or 0)
        if not 0 < length <= maximum:
            raise ValueError("Invalid request size")
        return self.rfile.read(length)

    def do_GET(self):
        if not self.valid_host():
            return self.send(403, "Invalid host")
        path = urlsplit(self.path)
        if path.path in ASSETS:
            file, mime = ASSETS[path.path]
            return self.send(200, file.read_bytes(), mime) if file.is_file() else self.send(404, "Asset unavailable")
        if path.path != "/":
            return self.send(404, "Page unavailable")
        try:
            token = self.token()
            params = parse_qs(path.query)
            view = params.get("view", ["overview"])[0]
            if view not in PAGES:
                return self.send(404, "Page unavailable")
            tenant = params.get("tenant", [None])[0]
            day = params.get("day", [None])[0]
            return self.send(200, dashboard_page(token, str(UUID(tenant)) if tenant else None, view,
                                                 date.fromisoformat(day).isoformat() if day else None))
        except AccessDenied:
            if self.session_id() in self.sessions and urlsplit(self.path).query:
                return self.send(403, "Workspace unavailable")
            return self.send(200, login_page())
        except HTTPError as exc:
            status = exc.code
            exc.close()
            if status in (401, 403):
                self.sessions.pop(self.session_id(), None)
                return self.send(401, login_page("Session expired or unavailable."))
            return self.send(502, "Data service unavailable")
        except (URLError, TimeoutError):
            return self.send(502, "Data service unavailable")
        except ValueError:
            return self.send(400, "Invalid workspace filter")

    def do_POST(self):
        if not self.valid_host() or self.headers.get("Origin") != "http://" + self.headers["Host"]:
            return self.json(403, {"error": "Invalid origin"})
        path = urlsplit(self.path)
        if path.path == "/logout":
            self.sessions.pop(self.session_id(), None)
            return self.send(303, Location="/", Set_Cookie="marcom_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0")
        if path.path == "/login":
            try:
                form = parse_qs(self.read_body(16_384).decode())
                token = (os.environ.get("MARCOM_FIXTURE_SESSION") if form.get("fixture") == ["yes"] else form.get("token", [""])[0])
                expiry = user_expiry(token or "")
                context(token)
                session = secrets.token_urlsafe(32)
                self.sessions.pop(self.session_id(), None)
                for key, value in list(self.sessions.items()):
                    if value[0] <= time.time():
                        self.sessions.pop(key, None)
                self.sessions[session] = (min(expiry, time.time() + 3600), token)
                return self.send(303, Location="/", Set_Cookie=f"marcom_session={session}; Path=/; HttpOnly; SameSite=Strict")
            except (AccessDenied, ValueError, URLError, TimeoutError):
                return self.send(401, login_page("Session unavailable."))
        if path.path == "/provider-fixture/sync":
            try:
                token = self.token()
                form = parse_qs(self.read_body(2048).decode())
                tenant = str(UUID(form["tenant"][0]))
                connection_id = str(UUID(form["connection"][0]))
                org, role = context(token, tenant)
                connection = next((row for row in connections(token, "eq." + org["id"])
                                   if row["id"] == connection_id), None)
                if connection is None or not fixture_sync_available(tenant, connection, role):
                    raise AccessDenied()
                run_fixture(os.environ, tenant, connection_id, "manual:" + secrets.token_hex(12))
                return self.send(303, Location="/?" + urlencode(dict(view="integrations", tenant=tenant)))
            except (AccessDenied, KeyError, ValueError):
                return self.send(403, "Provider fixture sync unavailable")
            except (HTTPError, URLError, OSError, RuntimeError, subprocess.TimeoutExpired):
                return self.send(502, "Provider fixture sync failed. See Sync history.")
        if path.path not in ("/csv/preview", "/csv/commit"):
            return self.json(404, {"error": "Page unavailable"})
        try:
            token = self.token()
            params = parse_qs(path.query)
            tenant = str(UUID(params["tenant"][0]))
            org, role = context(token, tenant)
            if role not in ("admin", "operator"):
                raise AccessDenied()
            kind = params["kind"][0]
            records, rejected = parse_csv(kind, self.read_body(MAX_BYTES))
            changed = 0
            if path.path == "/csv/commit" and records:
                match = [row for row in connections(token, "eq." + org["id"]) if row["provider"] == "csv" and row["status"] == "active"]
                if len(match) != 1:
                    raise AccessDenied()
                changed = supabase_request("rpc/import_csv_rows", token, dict(
                    p_connection_id=match[0]["id"], p_kind=kind, p_rows=records))
            return self.json(200, dict(valid_count=len(records), rejected=rejected, changed_rows=changed))
        except AccessDenied:
            return self.json(403, {"error": "CSV import requires an authorized operator or admin"})
        except HTTPError as exc:
            status = exc.code if exc.code in (400, 401, 403, 409) else 502
            exc.close()
            return self.json(status, {"error": "Database rejected the request"})
        except (KeyError, ValueError, csv.Error):
            return self.json(400, {"error": "CSV or request format is invalid"})
        except (URLError, TimeoutError):
            return self.json(502, {"error": "Data service unavailable"})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4173)
    options = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", options.port), Dashboard) as server:
        print(f"MarCom OS http://127.0.0.1:{server.server_port}", flush=True)
        server.serve_forever()
