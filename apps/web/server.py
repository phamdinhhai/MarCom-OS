"""Loopback, tenant-scoped dashboard and CSV import UI."""

import argparse
import base64
import csv
import json
import os
import re
import secrets
import sys
import subprocess
import time
from datetime import date, datetime, timedelta, timezone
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
from provider_fixtures import DAY, FIXTURES, run_fixture
from provider_operations import LABELS, available, run as run_provider_operation, timestamp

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


def connections(token, scope, **filters):
    return query(token, "platform_connections", "id,provider,status,scopes,csv_is_fixture,expires_at,revoked_at",
                 tenant_id=scope, order="provider,id", limit=100, **filters)


def provider_state(token, scope):
    origins = query(token, "v_provider_connection_origins",
                    "connection_id,provider,source_type,verified_at", tenant_id=scope, limit=100)
    syncs = query(token, "v_provider_sync",
                  "connection_id,resource,status,error_category,last_success_at",
                  tenant_id=scope, limit=100)
    return origins, syncs


def integration_assets(token, scope, **filters):
    return query(token, "v_integration_assets",
                 "connection_id,provider,asset_id,currency,source_timezone,source_type,live_read_verified_at",
                 tenant_id=scope, order="provider,asset_id", limit=200, **filters)


def fixture_sync_available(org_id, connection, role):
    expiry = timestamp(connection["expires_at"])
    return (role in ("operator", "admin") and org_id == os.environ.get("MARCOM_PROVIDER_FIXTURE_TENANT")
            and connection["id"] in FIXTURES and connection["status"] == "active"
            and (not expiry or expiry > datetime.now(timezone.utc))
            and not connection["revoked_at"])


def provider_table(rows, columns):
    display = [{**row, "source_type": SOURCE_LABELS[row["source_type"]],
                "provider": PROVIDER_NAMES.get(row["provider"], row["provider"])} for row in rows]
    return table(display, columns)


def integration_panel(token, tenant, scope, cfg, role):
    origins, syncs = provider_state(token, scope)
    assets = integration_assets(token, scope)
    rows, actions, options = [], [], []
    now = datetime.now(timezone.utc)
    for connection in cfg:
        current = [item for item in origins if item["connection_id"] == connection["id"]]
        history = [item for item in syncs if item["connection_id"] == connection["id"]]
        provider = connection["provider"]
        if provider == "csv":
            source = "Synthetic CSV fixture" if connection["csv_is_fixture"] else "Imported CSV"
            authorization = connection["status"]
            capability = "CSV import"
        else:
            verified = any(item["source_type"] == "live" and item["verified_at"]
                           and timestamp(item["verified_at"]) <= now for item in current)
            source = ", ".join("Live verification pending" if item["source_type"] == "live" and not verified
                               else SOURCE_LABELS[item["source_type"]] for item in current) or "—"
            authorization = ("Verified read" if verified else "Provider approval pending") if connection["status"] == "active" else connection["status"]
            if connection["expires_at"] and timestamp(connection["expires_at"]) <= now and connection["status"] != "revoked":
                authorization = "Expired"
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
        for asset in [item for item in assets if item["connection_id"] == connection["id"]]:
            operations = available(tenant, role, connection, asset | {"tenant_id": tenant})
            if operations:
                origin = "Provider fixture" if asset["source_type"] == "provider_fixture" else "Provisioned live asset"
                label = f'{PROVIDER_NAMES[provider]} · {asset["asset_id"]} · {origin}'
                options.append(f'<option data-connection="{connection["id"]}" data-asset="{escape(asset["asset_id"])}"'
                               f' data-operations="{",".join(operations)}" data-source="{asset["source_type"]}">{escape(label)}</option>')
    configured = {connection["provider"] for connection in cfg}
    rows.extend(dict(provider=name, state="Read adapter", status="Not connected", revoke="—")
                for provider, name in PROVIDER_NAMES.items() if provider not in configured and provider != "csv")
    body = table(rows, [("provider", "Provider"), ("state", "Implementation"), ("status", "Authorization"),
                        ("source", "Data origin"), ("scopes", "Granted scopes"), ("last_success", "Last successful sync"),
                        ("error", "Sync error"), ("revoke", "Disconnect / revoke")])
    if options:
        yesterday = (now.date() - timedelta(days=1)).isoformat()
        operation_options = "".join(f'<option value="{key}">{label}</option>' for key, label in LABELS.items())
        body += ('<h2 class="section-heading">Connection actions</h2>'
                 f'<form id="integration-form" class="panel" data-tenant="{tenant}" data-fixture-day="{DAY}" data-live-day="{yesterday}">'
                 '<label class="form-label" for="integration-asset">Account or shop</label>'
                 f'<select class="form-select mb-3" id="integration-asset">{"".join(options)}</select>'
                 '<label class="form-label" for="integration-operation">Action</label>'
                 f'<select class="form-select mb-3" id="integration-operation">{operation_options}</select>'
                 '<label class="form-label" for="integration-day">Reporting date</label>'
                 f'<input class="form-control mb-3" id="integration-day" type="date" value="{yesterday}" max="{yesterday}">'
                 '<div id="integration-record-field" hidden><label class="form-label" for="integration-record">Campaign or order ID</label>'
                 '<input class="form-control mb-3" id="integration-record" maxlength="64"></div>'
                 '<button class="btn btn-sm btn-success" type="submit">Run action</button></form>'
                 '<section id="integration-result" class="mt-3" role="status" aria-live="polite"></section>')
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


def period_filter(field_name, since, through):
    return {field_name: "eq." + through} if since == through else {"and": f"({field_name}.gte.{since},{field_name}.lte.{through})"}


def period_totals(rows, days):
    if days == 1:
        return rows[0] if rows else {}
    totals = {}
    for key in ("spend", "gross_sales", "net_revenue", "contribution_profit", "paid_orders", "orders_with_known_refunds",
                "orders_with_known_costs", "ads_rows_unaligned"):
        if len(rows) == days and all(row[key] is not None for row in rows):
            totals[key] = sum(row[key] for row in rows)
    if len(rows) == days and all(row["ads_rows_unaligned"] is None for row in rows) and totals.get("spend") and "net_revenue" in totals:
        totals["mer"] = Decimal(totals["net_revenue"]) / totals["spend"]
    for key in ("oldest_ads_ingested_at", "oldest_sales_ingested_at"):
        if len(rows) == days and all(row[key] for row in rows):
            totals[key] = min(row[key] for row in rows)
    return totals


def dashboard_page(token, tenant, view, selected_date, from_date=None, compare=False):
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
    start = from_date or day
    period_end = date.fromisoformat(day)
    days = (period_end - date.fromisoformat(start)).days + 1
    if not 1 <= days <= 31:
        raise ValueError("Choose a reporting range of up to 31 days")
    day_filter = dict(tenant_id=scope, currency="eq." + currency, **period_filter("report_date", start, day))
    if view in {"overview", "profitability"}:
        columns = ("spend,gross_sales,net_revenue,mer,contribution_profit,paid_orders,orders_with_known_refunds,"
                   "orders_with_known_costs,ads_rows_unaligned,oldest_ads_ingested_at,oldest_sales_ingested_at")
        row = period_totals(query(token, "v_marketing_overview", columns, **day_filter), days)
        metrics = [("spend", "Ad spend"), ("net_revenue", "Net revenue"), ("mer", "MER"), ("contribution_profit", "Contribution profit")]
        if view == "profitability":
            metrics = [("gross_sales", "Gross sales"), ("net_revenue", "Net revenue"), ("spend", "Ad spend"),
                       ("contribution_profit", "Contribution profit")]
        body = kpis(row, metrics)
        if compare:
            prior_start = (period_end - timedelta(days=2 * days - 1)).isoformat()
            prior_end = (period_end - timedelta(days=days)).isoformat()
            prior = period_totals(query(token, "v_marketing_overview", columns, tenant_id=scope,
                                 currency="eq." + currency, **period_filter("report_date", prior_start, prior_end)), days)
            body += f'<h2 class="section-heading">Previous period · {prior_start} to {prior_end}</h2>' + kpis(prior, metrics)
        if days > 1:
            body += '<p class="hint">Period totals require data for each selected day. Missing coverage is shown as unknown.</p>'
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
                "provider,source_type,report_date,currency,source_timezone,spend,accounts,accounts_with_spend",
                tenant_id=scope, order="report_date,provider,source_type,currency,source_timezone", limit=100,
                **period_filter("report_date", start, day))
            body += '<h2 class="section-heading">Provider advertising</h2>' + provider_table(provider_rows, [
                ("provider", "Provider"), ("source_type", "Provenance"), ("report_date", "Date"), ("currency", "Currency"),
                ("source_timezone", "Source timezone"), ("spend", "Spend"),
                ("accounts", "Accounts"), ("accounts_with_spend", "With spend")])
    elif view == "advertising":
        metrics = [("spend", "Spend"), ("impressions", "Impressions"), ("clicks", "Clicks"),
                   ("platform_conversions", "Platform conversions"), ("platform_value", "Platform value")]
        fields = [("source_date", "Date"), ("source_name", "Source"), ("account_id", "Account"), ("source_timezone", "Source timezone"),
                  *metrics]
        rows = query(token, "ad_performance_daily", ",".join(key for key, _ in fields), tenant_id=scope,
                     currency="eq." + currency, source_type="eq.csv",
                     order="source_date,source_name,account_id", limit=100, **period_filter("source_date", start, day))
        body = '<p class="hint">Platform-attributed conversion value stays separate from first-party revenue.</p>' + table(rows, fields)
        native_fields = [("report_date", "Date"), ("provider", "Provider"), ("source_type", "Provenance"),
                         ("account_id", "Account"), ("currency", "Currency"), ("source_timezone", "Source timezone"), *metrics]
        native_rows = query(token, "v_provider_ads_daily", ",".join(key for key, _ in native_fields),
                            tenant_id=scope, order="report_date,provider,account_id", limit=100,
                            **period_filter("report_date", start, day))
        body += '<h2 class="section-heading">Provider daily metrics</h2>' + provider_table(native_rows, native_fields)
        campaign_fields = [("provider", "Provider"), ("source_type", "Provenance"), ("asset_id", "Account"),
                           ("external_id", "Campaign ID"), ("source_label", "Campaign"), ("source_status", "Status")]
        campaigns = query(token, "provider_evidence", ",".join(key for key, _ in campaign_fields),
                          tenant_id=scope, kind="eq.campaign", order="provider,external_id", limit=100)
        body += '<h2 class="section-heading">Provider campaigns</h2>' + provider_table(campaigns, campaign_fields)
    elif view == "commerce":
        fields = [("report_date", "Date"), ("external_order_id", "Order"), ("source_name", "Source"), ("store_id", "Store"),
                  ("status", "Status"), ("gross", "Reported order value"), ("refund_amount", "Refund"), ("net_revenue", "Net sales")]
        rows = query(token, "v_dashboard_orders", ",".join(key for key, _ in fields),
                     **day_filter, order="external_order_id", limit=100)
        body = table(rows, fields)
        evidence_fields = [("report_date", "Date"), ("provider", "Provider"), ("source_type", "Provenance"), ("kind", "Record"),
                           ("external_id", "ID"), ("external_order_id", "Linked order"), ("source_status", "Status"),
                           ("currency", "Currency"), ("source_total", "Reported amount"), ("paid_at", "Payment recorded"),
                           ("settled_total", "Settled amount"), ("item_rows", "Item rows")]
        evidence = query(token, "v_provider_commerce_detail", ",".join(key for key, _ in evidence_fields),
                         tenant_id=scope, order="report_date,provider,kind,external_id", limit=100,
                         **period_filter("report_date", start, day))
        body += ('<h2 class="section-heading">Provider order and return evidence</h2>'
                 '<p class="hint">Reported amounts are order totals or requested refunds. Paid revenue, net sales and settlements require additional evidence.</p>'
                 + provider_table(evidence, evidence_fields))
        product_fields = [("report_date", "Date"), ("provider", "Provider"), ("asset_id", "Shop or branch"),
                          ("source_type", "Provenance"), ("item_id", "Item"), ("model_id", "Model"),
                          ("order_rows", "Orders with item"), ("reported_units", "Reported units"),
                          ("rows_with_quantity", "Rows with quantity"), ("item_rows", "Item rows")]
        products = query(token, "v_provider_product_activity", ",".join(key for key, _ in product_fields),
                         tenant_id=scope, order="report_date,provider,asset_id,item_id,model_id", limit=100,
                         **period_filter("report_date", start, day))
        body += ('<h2 class="section-heading">Product activity by source</h2>'
                 '<p class="hint">Order evidence can include unpaid and cancelled orders.</p>'
                 + provider_table(products, product_fields))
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

    nav_params = dict(tenant=tenant, day=day)
    if from_date:
        nav_params["from"] = from_date
    if compare:
        nav_params["compare"] = "1"
    links = "".join(
        '<a class="' + ("nav-current" if view == key else "") + '" href="/?' +
        escape(urlencode(dict(view=key, **nav_params))) + '">' + escape(name) + "</a>" for key, name in PAGES.items())
    compare_control = ('<label class="form-check-label"><input class="form-check-input" name="compare" value="1" type="checkbox"'
                       + (" checked" if compare else "") + '> Previous period</label>') if view in ("overview", "profitability") else ""
    date_form = (f'<form class="date-filter" method="get"><input type="hidden" name="view" value="{view}">'
                 f'<input type="hidden" name="tenant" value="{tenant}"><label for="from">From</label>'
                 f'<input class="form-control form-control-sm" id="from" type="date" name="from" value="{from_date or ""}">'
                 '<label for="day">Reporting date</label>'
                 f'<input class="form-control form-control-sm" id="day" type="date" name="day" value="{day}" required>'
                 f'{compare_control}'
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
            from_date = params.get("from", [None])[0]
            compare = params.get("compare", [""])[0] == "1"
            return self.send(200, dashboard_page(token, str(UUID(tenant)) if tenant else None, view,
                                                 date.fromisoformat(day).isoformat() if day else None,
                                                 date.fromisoformat(from_date).isoformat() if from_date else None,
                                                 compare))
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
        if path.path == "/provider-direct-read":
            try:
                token = self.token()
                form = parse_qs(self.read_body(4096).decode())
                tenant = str(UUID(form["tenant"][0]))
                connection_id = str(UUID(form["connection"][0]))
                asset_id = form["asset"][0]
                operation = form["operation"][0]
                day = form.get("day", [DAY])[0]
                record_id = form.get("record", [""])[0]
                if operation not in LABELS or len(asset_id) > 128:
                    raise ValueError("Invalid direct operation")
                org, role = context(token, tenant)
                if role not in ("admin", "operator"):
                    raise AccessDenied()
                cfg = connections(token, "eq." + org["id"], id="eq." + connection_id)
                connection = next((row for row in cfg if row["id"] == connection_id), None)
                asset = next((row for row in integration_assets(token, "eq." + org["id"], connection_id="eq." + connection_id)
                              if row["asset_id"] == asset_id), None)
                if connection is None or asset is None:
                    raise AccessDenied()
                asset["tenant_id"] = org["id"]
                allowed = available(tenant, role, connection, asset)
                if operation not in allowed:
                    raise AccessDenied()
                if operation in ("connect", "disconnect"):
                    supabase_request("rpc/set_integration_connection", token, dict(
                        p_tenant_id=tenant, p_connection_id=connection_id, p_asset_id=asset_id,
                        p_connect=operation == "connect"))
                    return self.json(200, {"reload": True})
                if asset["source_type"] == "provider_fixture":
                    day = DAY
                elif (not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day)
                      or not date(2000, 1, 1) <= date.fromisoformat(day) < datetime.now(timezone.utc).date()):
                    raise ValueError("Choose a completed reporting date")
                if operation == "campaign" and not re.fullmatch(r"[0-9]{1,32}", record_id):
                    raise ValueError("Invalid campaign ID")
                if operation == "order" and not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", record_id):
                    raise ValueError("Invalid order ID")
                result = run_provider_operation(asset, operation, day, record_id,
                                                "manual:" + secrets.token_hex(12))
                if asset["source_type"] == "live" and not operation.startswith("sync_"):
                    _, current_role = context(self.token(), tenant)
                    updated = connections(token, "eq." + tenant, id="eq." + connection_id)
                    if not updated or operation not in available(tenant, current_role, updated[0], asset):
                        raise AccessDenied()
                return self.json(200, result)
            except AccessDenied:
                return self.json(403, {"error": "Direct provider read unavailable"})
            except (KeyError, ValueError):
                return self.json(400, {"error": "Invalid direct read request"})
            except subprocess.TimeoutExpired:
                return self.json(504, {"error": "Provider direct read timed out"})
            except HTTPError as exc:
                status = 403 if exc.code in (401, 403) else 502
                exc.close()
                return self.json(status, {"error": "Provider operation unavailable"})
            except (OSError, RuntimeError):
                return self.json(502, {"error": "Provider read or sync failed"})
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
