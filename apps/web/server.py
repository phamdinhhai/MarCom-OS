"""Loopback, tenant-scoped dashboard and CSV import UI."""

import argparse
import base64
import csv
import gzip
import hashlib
import hmac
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
from io import StringIO
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from csv_import import MAX_BYTES, parse_csv, supabase_request
from provider_fixtures import DAY, FIXTURES, run_fixture
from provider_operations import LABELS, available, profile_diagnostic, profile_for, run as run_provider_operation, timestamp
sys.path.insert(0, str(HERE))
from v5_reporting import (
    coverage_v5_report,
    delete_saved_report,
    export_v5_csv,
    export_v5_xlsx,
    fetch_paginated,
    ingest_v5_ads_payload,
    list_saved_reports,
    purge_v5_connection_ads,
    query_v5_ads,
    save_report_config,
)
from v6_sheets_connector import DEFAULT_LOCAL_WORKBOOKS, sync_v6_business_source
from v8_1_ad_classification import classify_ad_hierarchy, classify_ad_name
from v6_bi_engine import (
    backtest_v6_rule,
    enrich_ads_with_business_metrics,
    evaluate_v6_alerts_and_rules,
    invalidate_v6_cache,
    query_v6_bi,
    query_v6_overview,
    run_v6_ai_agent_query,
)
from v6_advanced import (
    evaluate_scheduled_v6_rules,
    export_v6_bi_report,
    preview_v6_ad_action,
    query_v6_mapping_coverage,
)
from v7_workspace_engine import (
    build_v7_budget_scenarios,
    build_v7_optimization_diagnosis,
    evaluate_post_action_outcomes,
    generate_v7_proactive_briefing,
)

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
    "/chart.umd.js": (ROOT / "node_modules/chart.js/dist/chart.umd.js", "text/javascript"),
}
SOURCE_LABELS = {"provider_fixture": "Provider fixture", "live": "Verified live"}
PROVIDER_NAMES = {
    "meta": "Meta Ads", "google": "Google Ads", "tiktok": "TikTok Ads",
    "shopee": "Shopee", "tiktok_shop": "TikTok Shop", "kiotviet": "KiotViet", "csv": "CSV",
}


class AccessDenied(Exception):
    pass


SHOPEE_WEBHOOK_MAX_BYTES = 262_144
SHOPEE_WEBHOOK_REPLAY_WINDOW_SECONDS = 300
SHOPEE_ORDER_STATUS_CODE = 3

ZALO_OA_WEBHOOK_MAX_BYTES = 262_144
ZALO_OA_WEBHOOK_REPLAY_WINDOW_SECONDS = 300
ZALO_OA_CONVERSATION_EVENTS = frozenset({
    "user_send_text",
    "user_send_image",
    "user_send_link",
    "user_send_audio",
    "user_send_video",
    "user_send_sticker",
    "user_send_location",
    "user_send_business_card",
    "user_send_file",
})
ZALO_OA_LEAD_EVENTS = frozenset({"follow", "unfollow"})
ZALO_OA_SUPPORTED_EVENTS = ZALO_OA_CONVERSATION_EVENTS | ZALO_OA_LEAD_EVENTS
ZALO_OA_ID_PATTERN = re.compile(r"^[0-9A-Za-z_-]{1,64}$")
ZALO_OA_TIMESTAMP_PATTERN = re.compile(r"^[1-9][0-9]{9,15}$")
ZALO_OA_SIGNATURE_PATTERN = re.compile(r"^mac=([0-9a-fA-F]{64})$")


def shopee_webhook_routes():
    raw = os.environ.get("MARCOM_SHOPEE_WEBHOOK_ROUTES")
    if not raw:
        return {}
    try:
        entries = json.loads(raw)
    except json.JSONDecodeError:
        return {}
    if not isinstance(entries, list):
        return {}
    routes = {}
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        try:
            shop_id = entry["shop_id"]
            if type(shop_id) is not int or shop_id < 1:
                continue
            tenant = str(UUID(entry["tenant_id"]))
            connection = str(UUID(entry["connection_id"]))
            partner_key = entry["partner_key"]
            callback_url = entry["callback_url"]
            ingest_token = entry.get("ingest_token") or os.environ.get("MARCOM_SHOPEE_WEBHOOK_INGEST_TOKEN") or ""
            if (not isinstance(partner_key, str) or not partner_key.strip()
                    or not isinstance(callback_url, str) or not callback_url.strip()
                    or not isinstance(ingest_token, str) or not ingest_token.strip()):
                continue
            parsed = urlsplit(callback_url)
            if parsed.scheme not in ("http", "https") or not parsed.netloc:
                continue
            if shop_id in routes:
                routes[shop_id] = None
                continue
            routes[shop_id] = {
                "shop_id": shop_id,
                "tenant_id": tenant,
                "connection_id": connection,
                "partner_key": partner_key,
                "callback_url": callback_url,
                "ingest_token": ingest_token,
            }
        except (KeyError, TypeError, ValueError):
            continue
    return {shop_id: route for shop_id, route in routes.items() if route is not None}


def verify_shopee_webhook_signature(callback_url, raw_body, partner_key, supplied_signature):
    if not isinstance(supplied_signature, str) or not re.fullmatch(r"[0-9a-fA-F]{64}", supplied_signature.strip()):
        return False
    base = callback_url.encode("utf-8") + b"|" + raw_body
    expected = hmac.new(partner_key.encode("utf-8"), base, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, supplied_signature.strip().lower())


def parse_shopee_webhook_event(raw_body, supplied_signature, routes=None, now=None):
    active_routes = shopee_webhook_routes() if routes is None else routes
    if not active_routes:
        raise AccessDenied()
    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise ValueError("Invalid Shopee webhook payload") from None
    if not isinstance(payload, dict):
        raise ValueError("Invalid Shopee webhook payload")
    shop_id = payload.get("shop_id")
    if type(shop_id) is not int or shop_id < 1:
        raise ValueError("Invalid Shopee shop_id")
    route = active_routes.get(shop_id)
    if route is None:
        raise AccessDenied()
    if not verify_shopee_webhook_signature(route["callback_url"], raw_body, route["partner_key"], supplied_signature):
        raise AccessDenied()
    code = payload.get("code")
    if type(code) is not int or code != SHOPEE_ORDER_STATUS_CODE:
        raise ValueError("Unsupported Shopee webhook event code")
    event_ts = payload.get("timestamp")
    if type(event_ts) is not int or event_ts < 1:
        raise ValueError("Invalid Shopee webhook timestamp")
    current_ts = int(time.time()) if now is None else int(now)
    if abs(current_ts - event_ts) > SHOPEE_WEBHOOK_REPLAY_WINDOW_SECONDS:
        raise ValueError("Shopee webhook timestamp outside replay window")
    data = payload.get("data")
    if not isinstance(data, dict):
        raise ValueError("Missing Shopee webhook data")
    ordersn = data.get("ordersn")
    status = data.get("status")
    update_time = data.get("update_time")
    if (not isinstance(ordersn, str) or not ordersn.strip() or len(ordersn.strip()) > 128
            or any(ord(ch) < 32 for ch in ordersn)
            or not isinstance(status, str) or not status.strip() or len(status.strip()) > 64
            or any(ord(ch) < 32 for ch in status)):
        raise ValueError("Invalid Shopee order webhook fields")
    if update_time is not None and (type(update_time) is not int or update_time < 1):
        raise ValueError("Invalid Shopee order update_time")
    order_ref = ordersn.strip()
    order_status = status.strip()
    effective_ts = update_time if update_time is not None else event_ts
    try:
        occurred_at = datetime.fromtimestamp(effective_ts, tz=timezone.utc).isoformat().replace("+00:00", "Z")
    except (OverflowError, OSError, ValueError):
        raise ValueError("Invalid Shopee order timestamp") from None
    msg_id = payload.get("msg_id")
    if msg_id is not None:
        if not isinstance(msg_id, str) or not msg_id.strip() or len(msg_id.strip()) > 96:
            raise ValueError("Invalid Shopee msg_id")
        if any(ord(ch) < 32 for ch in msg_id):
            raise ValueError("Invalid Shopee msg_id")
        event_id = "shopee:" + msg_id.strip()
    else:
        event_id = f"shopee:{shop_id}:order_status:{order_ref}:{order_status}:{effective_ts}"
        if len(event_id) > 128:
            digest = hashlib.sha256(event_id.encode("utf-8")).hexdigest()[:40]
            event_id = f"shopee:{shop_id}:order_status:{digest}"
    event = {
        "schemaVersion": "1.0.0",
        "eventId": event_id,
        "eventType": "order",
        "occurredAt": occurred_at,
        "referenceId": order_ref,
        "source": "shopee_webhook",
        "orderReference": order_ref,
        "payload": {
            "provider": "shopee",
            "shop_id": shop_id,
            "code": code,
            "ordersn": order_ref,
            "status": order_status,
            "update_time": effective_ts,
        },
    }
    return route, event


def ingest_shopee_webhook(raw_body, supplied_signature, routes=None, now=None, requester=None):
    route, event = parse_shopee_webhook_event(raw_body, supplied_signature, routes=routes, now=now)
    call_rpc = supabase_request if requester is None else requester
    changed = call_rpc(
        "rpc/ingest_attribution_events",
        route["ingest_token"],
        {"p_connection_id": route["connection_id"], "p_events": [event]},
    )
    return {
        "provider": "shopee",
        "tenant": route["tenant_id"],
        "connection": route["connection_id"],
        "event_id": event["eventId"],
        "changed": changed,
        "deduplicated": changed == 0,
    }


def _zalo_oa_id(value):
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    if cleaned != value or not ZALO_OA_ID_PATTERN.fullmatch(cleaned):
        return None
    return cleaned


def zalo_oa_webhook_routes():
    raw = os.environ.get("MARCOM_ZALO_OA_WEBHOOK_ROUTES")
    if not raw:
        return {}
    try:
        entries = json.loads(raw)
    except json.JSONDecodeError:
        return {}
    if not isinstance(entries, list):
        return {}
    routes = {}
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        try:
            oa_id = _zalo_oa_id(entry["oa_id"])
            app_id = _zalo_oa_id(entry["app_id"])
            if oa_id is None or app_id is None:
                continue
            tenant = str(UUID(entry["tenant_id"]))
            connection = str(UUID(entry["connection_id"]))
            oa_secret_key = entry["oa_secret_key"]
            ingest_token = entry.get("ingest_token") or os.environ.get("MARCOM_ZALO_OA_WEBHOOK_INGEST_TOKEN") or ""
            if (not isinstance(oa_secret_key, str) or not oa_secret_key.strip()
                    or not isinstance(ingest_token, str) or not ingest_token.strip()):
                continue
            route_key = (app_id, oa_id)
            if route_key in routes:
                routes[route_key] = None
                continue
            routes[route_key] = {
                "app_id": app_id,
                "oa_id": oa_id,
                "tenant_id": tenant,
                "connection_id": connection,
                "oa_secret_key": oa_secret_key,
                "ingest_token": ingest_token,
            }
        except (KeyError, TypeError, ValueError):
            continue
    return {key: route for key, route in routes.items() if route is not None}


def verify_zalo_oa_webhook_signature(app_id, raw_body, timestamp_raw, oa_secret_key, supplied_signature):
    if not isinstance(supplied_signature, str):
        return False
    match = ZALO_OA_SIGNATURE_PATTERN.fullmatch(supplied_signature.strip())
    if not match:
        return False
    if not isinstance(app_id, str) or not isinstance(timestamp_raw, str) or not isinstance(oa_secret_key, str):
        return False
    # Official Zalo OA webhook signature: X-ZEvent-Signature = "mac=" + sha256(appId + rawBody + timeStamp + OAsecretKey).
    digest = hashlib.sha256(
        app_id.encode("utf-8") + raw_body + timestamp_raw.encode("utf-8") + oa_secret_key.encode("utf-8")
    ).hexdigest()
    return hmac.compare_digest(digest, match.group(1).lower())


def _zalo_oa_extract_oa_id(payload, event_name):
    if event_name in ZALO_OA_CONVERSATION_EVENTS:
        recipient = payload.get("recipient")
        if not isinstance(recipient, dict):
            return None
        return _zalo_oa_id(recipient.get("id"))
    if event_name in ZALO_OA_LEAD_EVENTS:
        return _zalo_oa_id(payload.get("oa_id"))
    return None


def parse_zalo_oa_webhook_event(raw_body, supplied_signature, routes=None, now=None):
    active_routes = zalo_oa_webhook_routes() if routes is None else routes
    if not active_routes:
        raise AccessDenied()
    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise ValueError("Invalid Zalo OA webhook payload") from None
    if not isinstance(payload, dict):
        raise ValueError("Invalid Zalo OA webhook payload")
    app_id = _zalo_oa_id(payload.get("app_id"))
    if app_id is None:
        raise ValueError("Invalid Zalo OA app_id")
    event_name = payload.get("event_name")
    if not isinstance(event_name, str) or event_name not in ZALO_OA_SUPPORTED_EVENTS:
        raise ValueError("Unsupported Zalo OA webhook event_name")
    oa_id = _zalo_oa_extract_oa_id(payload, event_name)
    if oa_id is None:
        raise ValueError("Invalid Zalo OA oa_id")
    route = active_routes.get((app_id, oa_id))
    if route is None:
        raise AccessDenied()
    timestamp_raw = payload.get("timestamp")
    if not isinstance(timestamp_raw, str) or not ZALO_OA_TIMESTAMP_PATTERN.fullmatch(timestamp_raw):
        raise ValueError("Invalid Zalo OA webhook timestamp")
    if not verify_zalo_oa_webhook_signature(route["app_id"], raw_body, timestamp_raw, route["oa_secret_key"], supplied_signature):
        raise AccessDenied()
    ts_value = int(timestamp_raw)
    event_ts_seconds = ts_value / 1000.0 if len(timestamp_raw) >= 13 else float(ts_value)
    current_ts = time.time() if now is None else float(now)
    if abs(current_ts - event_ts_seconds) > ZALO_OA_WEBHOOK_REPLAY_WINDOW_SECONDS:
        raise ValueError("Zalo OA webhook timestamp outside replay window")
    try:
        occurred_at = datetime.fromtimestamp(event_ts_seconds, tz=timezone.utc).isoformat().replace("+00:00", "Z")
    except (OverflowError, OSError, ValueError):
        raise ValueError("Invalid Zalo OA webhook timestamp") from None

    user_id_by_app = payload.get("user_id_by_app")
    if user_id_by_app is not None and _zalo_oa_id(user_id_by_app) is None:
        raise ValueError("Invalid Zalo OA user_id_by_app")

    if event_name in ZALO_OA_CONVERSATION_EVENTS:
        sender = payload.get("sender")
        message = payload.get("message")
        if not isinstance(sender, dict) or not isinstance(message, dict):
            raise ValueError("Missing Zalo OA message fields")
        sender_id = _zalo_oa_id(sender.get("id"))
        msg_id = message.get("msg_id")
        if (sender_id is None or not isinstance(msg_id, str) or not msg_id.strip()
                or len(msg_id.strip()) > 96 or any(ord(ch) < 32 for ch in msg_id)):
            raise ValueError("Invalid Zalo OA message fields")
        msg_ref = msg_id.strip()
        event_id = f"zalo_oa:{oa_id}:{msg_ref}"
        if len(event_id) > 128:
            digest = hashlib.sha256(event_id.encode("utf-8")).hexdigest()[:40]
            event_id = f"zalo_oa:{oa_id}:{digest}"
        attachments = message.get("attachments")
        if attachments is not None and not isinstance(attachments, list):
            raise ValueError("Invalid Zalo OA message attachments")
        quote_msg_id = message.get("quote_msg_id")
        if quote_msg_id is not None and (not isinstance(quote_msg_id, str) or not quote_msg_id.strip()
                                         or len(quote_msg_id.strip()) > 96 or any(ord(ch) < 32 for ch in quote_msg_id)):
            raise ValueError("Invalid Zalo OA quote_msg_id")
        # Metadata-only normalization: do not store free-form message text or attachment URLs (PII minimization).
        normalized_payload = {
            "provider": "zalo_oa",
            "app_id": app_id,
            "oa_id": oa_id,
            "event_name": event_name,
            "sender_id": sender_id,
            "msg_id": msg_ref,
            "has_text": isinstance(message.get("text"), str) and bool(message["text"]),
            "attachment_count": len(attachments) if isinstance(attachments, list) else 0,
            "timestamp": timestamp_raw,
        }
        if user_id_by_app is not None:
            normalized_payload["user_id_by_app"] = user_id_by_app
        if quote_msg_id is not None:
            normalized_payload["quote_msg_id"] = quote_msg_id.strip()
        event = {
            "schemaVersion": "1.0.0",
            "eventId": event_id,
            "eventType": "conversation",
            "occurredAt": occurred_at,
            "referenceId": f"zalo_oa:{oa_id}:user:{sender_id}",
            "source": "zalo_oa_webhook",
            "payload": normalized_payload,
        }
        return route, event

    follower = payload.get("follower")
    if not isinstance(follower, dict):
        raise ValueError("Missing Zalo OA follower")
    follower_id = _zalo_oa_id(follower.get("id"))
    if follower_id is None:
        raise ValueError("Invalid Zalo OA follower id")
    follow_source = payload.get("source")
    if follow_source is not None and (not isinstance(follow_source, str) or not follow_source.strip()
                                      or len(follow_source.strip()) > 64 or any(ord(ch) < 32 for ch in follow_source)):
        raise ValueError("Invalid Zalo OA follow source")
    event_id = f"zalo_oa:{oa_id}:{event_name}:{follower_id}:{timestamp_raw}"
    if len(event_id) > 128:
        digest = hashlib.sha256(event_id.encode("utf-8")).hexdigest()[:40]
        event_id = f"zalo_oa:{oa_id}:{event_name}:{digest}"
    normalized_payload = {
        "provider": "zalo_oa",
        "app_id": app_id,
        "oa_id": oa_id,
        "event_name": event_name,
        "follower_id": follower_id,
        "timestamp": timestamp_raw,
    }
    if follow_source is not None:
        normalized_payload["source"] = follow_source.strip()
    if user_id_by_app is not None:
        normalized_payload["user_id_by_app"] = user_id_by_app
    event = {
        "schemaVersion": "1.0.0",
        "eventId": event_id,
        "eventType": "lead",
        "occurredAt": occurred_at,
        "referenceId": f"zalo_oa:{oa_id}:user:{follower_id}",
        "source": "zalo_oa_webhook",
        "payload": normalized_payload,
    }
    return route, event


def ingest_zalo_oa_webhook(raw_body, supplied_signature, routes=None, now=None, requester=None):
    route, event = parse_zalo_oa_webhook_event(raw_body, supplied_signature, routes=routes, now=now)
    call_rpc = supabase_request if requester is None else requester
    changed = call_rpc(
        "rpc/ingest_attribution_events",
        route["ingest_token"],
        {"p_connection_id": route["connection_id"], "p_events": [event]},
    )
    return {
        "provider": "zalo_oa",
        "tenant": route["tenant_id"],
        "connection": route["connection_id"],
        "event_id": event["eventId"],
        "event_type": event["eventType"],
        "changed": changed,
        "deduplicated": changed == 0,
    }


def field(row, key):
    value = row.get(key)
    if value is None:
        return "—"
    if isinstance(value, (dict, list)):
        return json.dumps(value, ensure_ascii=True, separators=(",", ":"))
    return str(value)


def query(token, table, columns, **filters):
    return supabase_request(table + "?" + urlencode(dict(select=columns, **filters)), token)


def local_time(value, reporting_zone):
    if not value:
        return None
    try:
        return timestamp(value).astimezone(ZoneInfo(reporting_zone)).strftime("%d/%m/%Y %H:%M")
    except (ValueError, ZoneInfoNotFoundError):
        return value


def query_batch(token, relation, columns, order, **filters):
    # The PostgREST row limit also applies to broad reporting periods.
    batches = []
    for offset in range(0, 5000, 500):
        rows = query(token, relation, columns, order=order, limit=500, offset=offset, **filters)
        batches.extend(rows)
        if len(rows) < 500:
            return batches
    return None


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


def integration_assets(token, scope, **filters):
    return query(token, "v_integration_assets",
                 "connection_id,provider,asset_id,currency,source_timezone,source_type,live_read_verified_at",
                 tenant_id=scope, order="provider,asset_id", limit=200, **filters)


def reporting_scope(headers, params):
    expected_token = os.environ.get("MARCOM_REPORTING_TOKEN")
    read_token = os.environ.get("MARCOM_REPORTING_READ_TOKEN") or expected_token
    expected_tenant = os.environ.get("MARCOM_REPORTING_TENANT")
    supplied = headers.get("Authorization", "")
    tenant = params.get("tenant", [""])[0]
    if not expected_token or not expected_tenant or not tenant or not hmac.compare_digest(supplied, "Bearer " + expected_token) or tenant != expected_tenant:
        raise AccessDenied()
    return read_token, expected_tenant


def connection_health_report(token, tenant):
    org, role = context(token, tenant)
    if role not in ("operator", "admin"):
        raise AccessDenied()
    scope = "eq." + org["id"]
    rows = connections(token, scope)
    assets = integration_assets(token, scope)
    syncs = query_batch(token, "v_provider_sync", "connection_id,partition_key,resource,status,error_category,last_success_at",
                        "connection_id,resource,partition_key", tenant_id=scope) or []
    now = datetime.now(timezone.utc)
    result = []
    for row in rows:
        expiry = timestamp(row["expires_at"])
        linked = [asset for asset in assets if asset["connection_id"] == row["id"]]
        sanitized_assets = []
        for asset in linked:
            asset_syncs = [item for item in syncs if item["connection_id"] == row["id"] and item["partition_key"] == asset["asset_id"]]
            sanitized_assets.append({
                "asset_id": asset["asset_id"], "source_type": asset["source_type"],
                "currency": asset["currency"], "source_timezone": asset["source_timezone"],
                "live_read_verified_at": asset["live_read_verified_at"], "sync": asset_syncs,
            })
        result.append({
            "id": row["id"], "provider": row["provider"], "status": row["status"],
            "expired": bool(expiry and expiry <= now), "revoked": bool(row["revoked_at"]),
            "expires_at": row["expires_at"], "scopes": row.get("scopes") or [],
            "assets": sanitized_assets,
        })
    return {"tenant": org["id"], "role": role, "connections": result}


def fixture_sync_available(org_id, connection, role):
    expiry = timestamp(connection["expires_at"])
    return (role in ("operator", "admin") and org_id == os.environ.get("MARCOM_PROVIDER_FIXTURE_TENANT")
            and connection["id"] in FIXTURES and connection["status"] == "active"
            and (not expiry or expiry > datetime.now(timezone.utc))
            and not connection["revoked_at"])


def provider_table(rows, columns, **options):
    display = [{**row, "source_type": SOURCE_LABELS[row["source_type"]],
                "provider": PROVIDER_NAMES.get(row["provider"], row["provider"])} for row in rows]
    return table(display, columns, **options)


def json_script(value):
    return json.dumps(value, ensure_ascii=True, separators=(",", ":")).replace("</", "<\\/")


def json_safe(value):
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, dict):
        return {key: json_safe(item) for key, item in value.items()}
    if isinstance(value, list):
        return [json_safe(item) for item in value]
    return value


def chart_rows(token, scope, currency, start, end):
    rows = query(token, "v_marketing_overview",
                 "report_date,spend,net_revenue,source_type", tenant_id=scope,
                 currency="eq." + currency, order="report_date", limit=31,
                 **period_filter("report_date", start, end))
    by_day = {row["report_date"]: row for row in rows}
    first, last = date.fromisoformat(start), date.fromisoformat(end)
    points = []
    for offset in range((last - first).days + 1):
        day = (first + timedelta(days=offset)).isoformat()
        row = by_day.get(day, {})
        points.append({"date": day, **{key: float(row[column]) if row.get(column) is not None else None
                                      for key, column in (("spend", "spend"), ("revenue", "net_revenue"))}})
    return points


def breakdown_rows(token, scope, currency, start, end):
    orders = query_batch(token, "v_dashboard_orders", "source_name,net_revenue",
                         "source_name,store_id,external_order_id", tenant_id=scope, currency="eq." + currency,
                         status="in.(paid,fulfilled,partially_refunded,refunded)",
                         **period_filter("report_date", start, end))
    if orders is None:
        return []
    revenue = {}
    for row in orders:
        key = row.get("source_name") or "Unknown source"
        item = revenue.setdefault(key, {"channel": key, "net": Decimal("0"), "known": True})
        if row.get("net_revenue") is None:
            item["known"] = False
        else:
            item["net"] += Decimal(row["net_revenue"])
    return [{"channel": row["channel"], "value": float(row["net"]) if row["known"] else None} for row in revenue.values()]


def parse_date_param(params, key, default=None):
    if key not in params:
        if default is None:
            raise ValueError(f"Missing {key} date")
        return date.fromisoformat(default).isoformat()
    values = params[key]
    raw = values[0] if values else ""
    if not raw:
        raise ValueError(f"Empty {key} date")
    return date.fromisoformat(raw).isoformat()


def reporting_summary(token, tenant, start, end, compare):
    org, _ = context(token, tenant)
    currency = org["base_currency"]
    period_end = date.fromisoformat(end)
    days = (period_end - date.fromisoformat(start)).days + 1
    if not 1 <= days <= 31:
        raise ValueError("Invalid reporting range")
    scope = "eq." + org["id"]
    columns = ("spend,gross_sales,net_revenue,mer,contribution_profit,paid_orders,orders_with_known_refunds,"
               "orders_with_known_costs,ads_rows_unaligned,oldest_ads_ingested_at,oldest_sales_ingested_at")
    rows = query(token, "v_marketing_overview", columns, tenant_id=scope, currency="eq." + currency,
                 **period_filter("report_date", start, end))
    current = period_totals(rows, days)
    previous = None
    previous_start = previous_end = None
    if compare:
        previous_start = (period_end - timedelta(days=2 * days - 1)).isoformat()
        previous_end = (period_end - timedelta(days=days)).isoformat()
        previous_rows = query(token, "v_marketing_overview", columns, tenant_id=scope, currency="eq." + currency,
                              **period_filter("report_date", previous_start, previous_end))
        previous = period_totals(previous_rows, days)
    ads = query(token, "v_provider_ads_summary", "provider,source_type,spend", tenant_id=scope,
                currency="eq." + currency, source_timezone="eq." + org["reporting_timezone"],
                **period_filter("report_date", start, end)) or []
    spend = {}
    for row in ads:
        key = (PROVIDER_NAMES.get(row["provider"], row["provider"]), SOURCE_LABELS.get(row["source_type"], row["source_type"]))
        if row["spend"] is None or (key in spend and spend[key] is None):
            spend[key] = None
        else:
            spend[key] = spend.get(key, Decimal("0")) + Decimal(str(row["spend"]))
    spend_breakdown = [{"channel": f"{key[0]} · {key[1]}", "value": float(value) if value is not None else None}
                       for key, value in spend.items()]
    connection_rows = connections(token, scope)
    csv_connections = [row for row in connection_rows if row["provider"] == "csv"]
    provenance = ("CSV fixture" if any(row["csv_is_fixture"] for row in csv_connections)
                  else "Imported CSV" if csv_connections else "Provider evidence")
    return {
        "currency": currency, "timezone": org["reporting_timezone"],
        "period": {"from": start, "to": end, "current": current,
                    "previous": previous, "previous_from": previous_start, "previous_to": previous_end},
        "trends": chart_rows(token, scope, currency, start, end),
        "spend_breakdown": spend_breakdown,
        "revenue_breakdown": breakdown_rows(token, scope, currency, start, end),
        "provenance": provenance,
        "completeness": {"ads_rows": len(ads), "report_days": len(rows), "expected_days": days,
                          "complete": len(rows) == days and all(row.get("net_revenue") is not None for row in rows)},
    }


def commerce_report(token, tenant, start, end):
    org, _ = context(token, tenant)
    days = (date.fromisoformat(end) - date.fromisoformat(start)).days + 1
    if not 1 <= days <= 31:
        raise ValueError("Invalid reporting range")
    scope = "eq." + org["id"]
    order_columns = ("report_date,provider,asset_id,source_type,external_id,external_order_id,source_status,"
                     "currency,source_total,paid_at,settled_total,item_rows,items")
    orders = query(token, "v_provider_commerce_detail", order_columns, tenant_id=scope, kind="eq.order",
                   order="report_date.desc,provider,asset_id,external_id,connection_id", limit=500,
                   **period_filter("report_date", start, end)) or []
    returns = query(token, "v_provider_commerce_detail", order_columns, tenant_id=scope, kind="eq.refund",
                    order="report_date.desc,provider,asset_id,external_id,connection_id", limit=500,
                    **period_filter("report_date", start, end)) or []
    products = query(token, "v_provider_product_activity",
                     "report_date,provider,asset_id,source_type,item_id,model_id,order_rows,reported_units,item_rows",
                     tenant_id=scope, order="report_date.desc,provider,asset_id,item_id,model_id", limit=500,
                     **period_filter("report_date", start, end)) or []
    csv_orders = query_batch(token, "v_dashboard_orders", "report_date,external_order_id,source_name,store_id,status,gross,refund_amount,net_revenue",
                            "report_date,source_name,store_id,external_order_id", tenant_id=scope,
                            currency="eq." + org["base_currency"], status="in.(paid,fulfilled,partially_refunded,refunded)",
                            **period_filter("report_date", start, end)) or []
    totals = {"reported_order_value": None, "paid_revenue": None, "net_sales": None, "settled_revenue": None}
    if csv_orders and all(row.get("gross") is not None for row in csv_orders):
        totals["reported_order_value"] = sum(Decimal(str(row["gross"])) for row in csv_orders)
    if csv_orders and all(row.get("gross") is not None and row.get("refund_amount") is not None for row in csv_orders):
        totals["paid_revenue"] = sum(Decimal(str(row["gross"])) for row in csv_orders)
        totals["net_sales"] = sum(Decimal(str(row["net_revenue"])) for row in csv_orders) if all(row.get("net_revenue") is not None for row in csv_orders) else None
    return {"currency": org["base_currency"], "timezone": org["reporting_timezone"],
            "period": {"from": start, "to": end}, "totals": totals,
            "orders": orders, "returns": returns, "products": products,
            "provenance": "Provider evidence and canonical CSV" if orders else "Canonical CSV" if csv_orders else "No commerce data",
            "completeness": {"provider_orders": len(orders), "provider_returns": len(returns),
                             "products": len(products), "canonical_orders": len(csv_orders)}}


def attribution_report(token, tenant):
    org, _ = context(token, tenant)
    rows = query(token, "v_attribution_summary",
                 "model_version,run_id,currency,allocated_revenue,unattributed_revenue,order_rows,last_run_at",
                 tenant_id="eq." + org["id"], order="last_run_at.desc", limit=100) or []
    return {"currency": org["base_currency"], "timezone": org["reporting_timezone"], "rows": rows,
            "provenance": "First-party exact-reference attribution" if rows else "No attribution runs"}


def _sum_known_metric(rows, key):
    if not rows:
        return None
    if any(row.get(key) is None for row in rows):
        return None
    return float(sum(Decimal(str(row[key])) for row in rows))


def _ratio_value(numerator, denominator, scale=1):
    if numerator is None or denominator is None:
        return None
    denom = Decimal(str(denominator))
    if denom <= 0:
        return None
    return float((Decimal(str(numerator)) * Decimal(str(scale))) / denom)


def _rollup_ad_rows(rows):
    spend = _sum_known_metric(rows, "spend")
    impressions = _sum_known_metric(rows, "impressions")
    clicks = _sum_known_metric(rows, "clicks")
    platform_conversions = _sum_known_metric(rows, "platform_conversions")
    platform_value = _sum_known_metric(rows, "platform_value")
    return {
        "spend": spend,
        "impressions": impressions,
        "clicks": clicks,
        "platform_conversions": platform_conversions,
        "platform_value": platform_value,
        "ctr": _ratio_value(clicks, impressions, 100),
        "cpc": _ratio_value(spend, clicks, 1),
        "cpm": _ratio_value(spend, impressions, 1000),
        "cpa": _ratio_value(spend, platform_conversions, 1),
        "roas": _ratio_value(platform_value, spend, 1),
    }


def _aggregate_campaign_daily(rows, account_names):
    grouped = {}
    for row in rows:
        key = (row["provider"], row["account_id"], row["campaign_id"], row["source_type"])
        bucket = grouped.setdefault(key, {
            "provider": row["provider"],
            "account_id": row["account_id"],
            "account_name": account_names.get((row["provider"], row["account_id"]), row["account_id"]),
            "campaign_id": row["campaign_id"],
            "campaign_name": row.get("campaign_name") or row["campaign_id"],
            "source_type": row["source_type"],
            "currency": row.get("currency") or "VND",
            "source_timezone": row.get("source_timezone") or "Asia/Ho_Chi_Minh",
            "rows": [],
        })
        if row.get("campaign_name"):
            bucket["campaign_name"] = row["campaign_name"]
        bucket["rows"].append(row)
    result = []
    for bucket in grouped.values():
        rolled = _rollup_ad_rows(bucket["rows"])
        result.append({
            "provider": bucket["provider"],
            "account_id": bucket["account_id"],
            "account_name": bucket["account_name"],
            "campaign_id": bucket["campaign_id"],
            "campaign_name": bucket["campaign_name"],
            "source_type": bucket["source_type"],
            "currency": bucket["currency"],
            "source_timezone": bucket["source_timezone"],
            "days": len(bucket["rows"]),
            **rolled,
        })
    result.sort(key=lambda item: (item["spend"] if item["spend"] is not None else -1.0), reverse=True)
    return result


def advertising_report(token, tenant, start, end, platform="", account="", search="", source_type="", compare=False):
    org, _ = context(token, tenant)
    days = (date.fromisoformat(end) - date.fromisoformat(start)).days + 1
    if not 1 <= days <= 365:
        raise ValueError("Invalid reporting range")
    scope = "eq." + org["id"]
    platform = (platform or "").strip()[:64]
    account = (account or "").strip()[:128]
    source_type = (source_type or "").strip()[:32]
    if source_type not in ("", "live", "provider_fixture"):
        raise ValueError("Invalid source_type filter")
    cleaned_search = clean_search(search)

    native_columns = (
        "report_date,provider,source_type,account_id,currency,source_timezone,"
        "spend,impressions,clicks,platform_conversions,platform_value"
    )
    native_scope = {}
    if platform:
        native_scope["provider"] = "eq." + platform
    if account:
        native_scope["account_id"] = "eq." + account
    if source_type:
        native_scope["source_type"] = "eq." + source_type
    daily_raw = query(
        token, "v_provider_ads_daily", native_columns,
        tenant_id=scope, order="report_date.desc,provider,account_id,source_type",
        limit=2000, **native_scope, **period_filter("report_date", start, end),
    ) or []
    daily_rows = [ad_metrics(row) for row in daily_raw]

    account_evidence = query(
        token, "provider_evidence",
        "provider,asset_id,source_label,source_status,currency,source_timezone,source_type",
        tenant_id=scope, kind="eq.account", limit=200,
    ) or []
    account_names = {
        (row["provider"], row["asset_id"]): (row.get("source_label") or row["asset_id"])
        for row in account_evidence
    }

    campaign_scope = {}
    if platform:
        campaign_scope["provider"] = "eq." + platform
    if account:
        campaign_scope["asset_id"] = "eq." + account
    if source_type:
        campaign_scope["source_type"] = "eq." + source_type
    if cleaned_search:
        campaign_scope["or"] = f'(source_label.ilike."*{cleaned_search}*",external_id.ilike."*{cleaned_search}*")'
    campaigns = query(
        token, "provider_evidence",
        "provider,source_type,asset_id,external_id,source_label,source_status,source_total,source_updated_at,ingested_at",
        tenant_id=scope, kind="eq.campaign",
        order="source_total.desc.nullslast,provider,asset_id,external_id",
        limit=200, **campaign_scope,
    ) or []

    # Real campaign/day rows from durable ad_campaign_daily view
    camp_daily_scope = {}
    if platform:
        camp_daily_scope["provider"] = "eq." + platform
    if account:
        camp_daily_scope["account_id"] = "eq." + account
    if source_type:
        camp_daily_scope["source_type"] = "eq." + source_type
    if cleaned_search:
        camp_daily_scope["or"] = f'(campaign_name.ilike."*{cleaned_search}*",campaign_id.ilike."*{cleaned_search}*")'
    try:
        camp_daily_raw = query(
            token, "v_provider_campaign_daily",
            "report_date,provider,source_type,account_id,campaign_id,campaign_name,currency,source_timezone,"
            "spend,impressions,clicks,platform_conversions,platform_value",
            tenant_id=scope, order="report_date.desc,spend.desc.nullslast",
            limit=5000, **camp_daily_scope, **period_filter("report_date", start, end),
        ) or []
    except HTTPError:
        camp_daily_raw = []
    campaign_metrics = _aggregate_campaign_daily(camp_daily_raw, account_names)

    # Real adgroup & ad entity snapshots
    entity_scope = {}
    if platform:
        entity_scope["provider"] = "eq." + platform
    if account:
        entity_scope["account_id"] = "eq." + account
    if source_type:
        entity_scope["source_type"] = "eq." + source_type
    if cleaned_search:
        entity_scope["or"] = f'(entity_name.ilike."*{cleaned_search}*",parent_campaign_name.ilike."*{cleaned_search}*")'
    try:
        entity_raw = query(
            token, "v_provider_entity_performance",
            "provider,source_type,account_id,entity_level,entity_id,entity_name,parent_campaign_id,"
            "parent_campaign_name,parent_adgroup_name,window_start,window_end,currency,source_timezone,"
            "spend,impressions,clicks,platform_conversions,platform_value,ingested_at",
            tenant_id=scope, order="window_end.desc,spend.desc.nullslast",
            limit=120, **entity_scope,
        ) or []
    except HTTPError:
        entity_raw = []

    adgroups = []
    ads = []
    for ent in entity_raw:
        item = {
            **ent,
            "account_name": account_names.get((ent["provider"], ent["account_id"]), ent["account_id"]),
            **_rollup_ad_rows([ent]),
        }
        if ent.get("entity_level") == "adgroup" and len(adgroups) < 50:
            adgroups.append(item)
        elif ent.get("entity_level") == "ad" and len(ads) < 50:
            ads.append(item)

    # Daily trend series from real advertiser/day rows (never fabricated!)
    trend_buckets = {}
    for row in daily_raw:
        day_key = row["report_date"]
        trend_buckets.setdefault(day_key, []).append(row)
    daily_trend = []
    for day_key in sorted(trend_buckets.keys()):
        rolled = _rollup_ad_rows(trend_buckets[day_key])
        daily_trend.append({"date": day_key, **rolled})

    # Per-account breakdown
    acct_buckets = {}
    for row in daily_raw:
        akey = (row["provider"], row["account_id"], row["source_type"])
        bucket = acct_buckets.setdefault(akey, {
            "provider": row["provider"],
            "account_id": row["account_id"],
            "account_name": account_names.get((row["provider"], row["account_id"]), row["account_id"]),
            "source_type": row["source_type"],
            "currency": row.get("currency") or org["base_currency"],
            "source_timezone": row.get("source_timezone") or org["reporting_timezone"],
            "rows": [],
        })
        bucket["rows"].append(row)
    account_breakdown = sorted(
        [
            {
                "provider": b["provider"],
                "account_id": b["account_id"],
                "account_name": b["account_name"],
                "source_type": b["source_type"],
                "currency": b["currency"],
                "source_timezone": b["source_timezone"],
                "days": len(b["rows"]),
                **_rollup_ad_rows(b["rows"]),
            }
            for b in acct_buckets.values()
        ],
        key=lambda x: (x["spend"] if x["spend"] is not None else -1.0),
        reverse=True,
    )

    # Previous period comparison when requested
    previous = None
    previous_from = previous_to = None
    if compare:
        end_dt = date.fromisoformat(end)
        previous_from = (end_dt - timedelta(days=2 * days - 1)).isoformat()
        previous_to = (end_dt - timedelta(days=days)).isoformat()
        prev_raw = query(
            token, "v_provider_ads_daily", native_columns,
            tenant_id=scope, order="report_date.desc", limit=2000,
            **native_scope, **period_filter("report_date", previous_from, previous_to),
        ) or []
        previous = _rollup_ad_rows(prev_raw)

    by_provider = {}
    for row in daily_raw:
        prov = row["provider"]
        bucket = by_provider.setdefault(prov, {"rows": [], "accounts": set(), "source_types": set()})
        bucket["rows"].append(row)
        if row.get("account_id"):
            bucket["accounts"].add(row["account_id"])
        if row.get("source_type"):
            bucket["source_types"].add(row["source_type"])
    campaign_counts = {}
    for camp in campaigns:
        prov = camp["provider"]
        campaign_counts[prov] = campaign_counts.get(prov, 0) + 1
        bucket = by_provider.setdefault(prov, {"rows": [], "accounts": set(), "source_types": set()})
        if camp.get("asset_id"):
            bucket["accounts"].add(camp["asset_id"])
        if camp.get("source_type"):
            bucket["source_types"].add(camp["source_type"])

    priority_order = {"meta": 0, "tiktok": 1, "google": 2}
    platform_comparison = []
    for prov in sorted(by_provider.keys(), key=lambda p: (priority_order.get(p, 99), p)):
        bucket = by_provider[prov]
        platform_comparison.append({
            "provider": prov,
            "label": PROVIDER_NAMES.get(prov, prov),
            "source_types": sorted(bucket["source_types"]),
            "accounts": len(bucket["accounts"]),
            "campaigns": campaign_counts.get(prov, 0),
            **_rollup_ad_rows(bucket["rows"]),
        })

    try:
        sync_ledger = query(
            token, "v_live_sync_ledger",
            "id,connection_id,provider,resource,window_start,window_end,status,attempt,metrics,updated_at,watermark",
            tenant_id=scope, resource="eq.provider.ads", order="updated_at.desc", limit=15,
        ) or []
    except HTTPError:
        sync_ledger = []

    source_types = {row.get("source_type") for row in daily_raw if row.get("source_type")} | {
        camp.get("source_type") for camp in campaigns if camp.get("source_type")
    }
    if not source_types:
        provenance = "No advertising data"
    elif source_types == {"provider_fixture"}:
        provenance = "Provider fixture"
    elif "live" in source_types and "provider_fixture" in source_types:
        provenance = "Mixed live and fixture evidence"
    elif "live" in source_types:
        provenance = "Verified live (PostgreSQL)"
    else:
        provenance = ", ".join(SOURCE_LABELS.get(st, st) for st in sorted(source_types))

    return {
        "currency": org["base_currency"],
        "timezone": org["reporting_timezone"],
        "period": {
            "from": start, "to": end,
            "previous_from": previous_from, "previous_to": previous_to,
        },
        "provenance": provenance,
        "totals": _rollup_ad_rows(daily_raw),
        "previous_totals": previous,
        "daily_trend": daily_trend,
        "account_breakdown": account_breakdown,
        "platform_comparison": platform_comparison,
        "campaign_metrics": campaign_metrics,
        "adgroups": adgroups,
        "ads": ads,
        "campaigns": campaigns,
        "daily_rows": daily_rows,
        "sync_ledger": sync_ledger,
    }


def social_report(token, tenant, platform="", start="", end=""):
    org, _ = context(token, tenant)
    scope = "eq." + org["id"]
    prof_scope = {}
    post_scope = {}
    if platform:
        prof_scope["platform"] = "eq." + platform.strip()[:64]
        post_scope["platform"] = "eq." + platform.strip()[:64]
    if start and end:
        post_scope["published_at"] = [f"gte.{start}T00:00:00Z", f"lte.{end}T23:59:59Z"]
    try:
        profiles = query(
            token, "v_social_profiles",
            "connection_id,platform,account_id,display_name,username,followers_count,following_count,total_likes,videos_count,source_type,synced_at",
            tenant_id=scope, order="synced_at.desc", limit=50, **prof_scope,
        ) or []
        posts = query(
            token, "v_social_posts",
            "connection_id,platform,account_id,post_id,caption,published_at,video_views,reach,likes,comments,shares,favorites,average_time_watched,full_video_watched_rate,source_type,synced_at",
            tenant_id=scope, order="published_at.desc.nullslast,synced_at.desc", limit=200, **post_scope,
        ) or []
    except HTTPError:
        profiles, posts = [], []
    try:
        sync_ledger = query(
            token, "v_live_sync_ledger",
            "id,connection_id,provider,resource,window_start,window_end,status,attempt,metrics,updated_at,watermark",
            tenant_id=scope, resource="eq.provider.social", order="updated_at.desc", limit=15,
        ) or []
    except HTTPError:
        sync_ledger = []
    return {
        "timezone": org["reporting_timezone"],
        "profiles": profiles,
        "posts": posts,
        "sync_ledger": sync_ledger,
        "provenance": "Verified live (PostgreSQL)" if profiles or posts else "No live social data",
    }


def sync_status_report(token, tenant):
    org, _ = context(token, tenant)
    scope = "eq." + org["id"]
    try:
        ledger = query(
            token, "v_live_sync_ledger",
            "id,connection_id,provider,resource,partition_key,window_start,window_end,status,attempt,error_category,metrics,idempotency_key,created_at,updated_at,watermark",
            tenant_id=scope, order="updated_at.desc", limit=50,
        ) or []
    except HTTPError:
        ledger = []
    return {"tenant": org["id"], "jobs": ledger}


def ingest_live_mcp_payload(token, tenant, payload):
    if not isinstance(payload, dict):
        raise ValueError("Invalid live ingest payload")
    connection_id = str(UUID(str(payload["connection_id"])))
    provider = str(payload["provider"]).strip()
    resource = str(payload["resource"]).strip()
    window_start = date.fromisoformat(str(payload["window_start"])).isoformat()
    window_end = date.fromisoformat(str(payload["window_end"])).isoformat()
    idempotency_key = str(payload["idempotency_key"]).strip()[:200]
    if not idempotency_key:
        raise ValueError("Missing idempotency_key")
    auth_ref = str(payload.get("auth_ref") or f"vault:mcp:{connection_id}")[:256]
    return supabase_request("rpc/ingest_live_mcp_sync", token, {
        "p_tenant_id": tenant,
        "p_connection_id": connection_id,
        "p_provider": provider,
        "p_auth_ref": auth_ref,
        "p_resource": resource,
        "p_window_start": window_start,
        "p_window_end": window_end,
        "p_idempotency_key": idempotency_key,
        "p_accounts": payload.get("accounts") or [],
        "p_daily": payload.get("daily") or [],
        "p_campaigns": payload.get("campaigns") or [],
        "p_campaign_daily": payload.get("campaign_daily") or [],
        "p_entities": payload.get("entities") or [],
        "p_social_profiles": payload.get("social_profiles") or [],
        "p_social_posts": payload.get("social_posts") or [],
        "p_metrics": payload.get("metrics") or {},
    })


def advertising_report_csv(report):
    buf = StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "record_type", "date_or_period", "platform", "account_id", "account_name",
        "campaign_id", "campaign_name", "provenance", "currency", "timezone",
        "spend", "impressions", "clicks", "ctr_pct", "cpc", "cpm", "platform_conversions", "cpa",
    ])
    for row in report.get("daily_rows", []):
        writer.writerow([
            "advertiser_daily", row.get("report_date"), row.get("provider"), row.get("account_id"), "",
            "", "", row.get("source_type"), row.get("currency"), row.get("source_timezone"),
            row.get("spend"), row.get("impressions"), row.get("clicks"),
            row.get("ctr"), row.get("cpc"), row.get("cpm"), row.get("platform_conversions"), row.get("cpa"),
        ])
    period_label = f'{report["period"]["from"]}..{report["period"]["to"]}'
    for row in report.get("campaign_metrics", []):
        writer.writerow([
            "campaign_summary", period_label, row.get("provider"), row.get("account_id"), row.get("account_name"),
            row.get("campaign_id"), row.get("campaign_name"), row.get("source_type"), row.get("currency"), row.get("source_timezone"),
            row.get("spend"), row.get("impressions"), row.get("clicks"),
            row.get("ctr"), row.get("cpc"), row.get("cpm"), row.get("platform_conversions"), row.get("cpa"),
        ])
    return buf.getvalue()


def execute_reporting_provider_action(token, tenant, payload):
    if not isinstance(payload, dict):
        raise ValueError("Invalid provider action payload")
    connection_id = str(UUID(str(payload["connection"])))
    asset_id = str(payload["asset"]).strip()
    operation = str(payload["operation"]).strip()
    day = str(payload.get("day") or "").strip()
    record_id = str(payload.get("record") or "").strip()
    if not asset_id or len(asset_id) > 128:
        raise ValueError("Invalid asset ID")
    if operation != "fixture_sync" and operation not in LABELS:
        raise ValueError("Invalid provider operation")
    org, role = context(token, tenant)
    if role not in ("admin", "operator"):
        raise AccessDenied()
    cfg = connections(token, "eq." + org["id"], id="eq." + connection_id)
    connection = next((row for row in cfg if row["id"] == connection_id), None)
    asset = next(
        (row for row in integration_assets(token, "eq." + org["id"], connection_id="eq." + connection_id)
         if row["asset_id"] == asset_id),
        None,
    )
    if connection is None or asset is None:
        raise AccessDenied()
    if operation == "fixture_sync":
        if not fixture_sync_available(tenant, connection, role):
            raise AccessDenied()
        run_fixture(os.environ, tenant, connection_id, "manual:" + secrets.token_hex(12))
        return {
            "ok": True,
            "operation": "fixture_sync",
            "provider": connection["provider"],
            "connection_id": connection_id,
            "asset_id": asset_id,
            "provenance": "Provider fixture",
            "synced": True,
            "reload": True,
        }
    asset["tenant_id"] = org["id"]
    allowed = available(tenant, role, connection, asset)
    if operation not in allowed:
        raise AccessDenied()
    if operation in ("connect", "disconnect"):
        supabase_request(
            "rpc/set_integration_connection",
            token,
            dict(
                p_tenant_id=tenant,
                p_connection_id=connection_id,
                p_asset_id=asset_id,
                p_connect=operation == "connect",
            ),
        )
        return {"reload": True, "operation": operation, "provider": connection["provider"], "asset_id": asset_id}
    if asset["source_type"] == "provider_fixture":
        day = DAY
    elif (not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day)
          or not date(2000, 1, 1) <= date.fromisoformat(day) < datetime.now(timezone.utc).date()):
        raise ValueError("Choose a completed reporting date")
    if operation == "campaign" and not re.fullmatch(r"[0-9]{1,32}", record_id):
        raise ValueError("Invalid campaign ID")
    if operation == "order" and not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", record_id):
        raise ValueError("Invalid order ID")
    result = run_provider_operation(asset, operation, day, record_id, "manual:" + secrets.token_hex(12))
    if operation in ("performance", "campaign_performance"):
        result["rows"] = [
            ad_metrics(row | {"platform_conversions": row["platformConversions"], "platform_value": row["platformValue"]})
            for row in result["rows"]
        ]
        for row in result["rows"]:
            del row["platform_conversions"], row["platform_value"]
    return result


def audit_result(token, tenant, connection_id, account, day):
    snapshot = audit_snapshot(token, "eq." + tenant, connection_id, account, day, day)
    runner_root = os.environ.get("MARCOM_CLAUDE_ADS_ROOT")
    runner = os.environ.get("MARCOM_CLAUDE_ADS_PYTHON") if runner_root else None
    child_env = {key: value for key, value in os.environ.items()
                 if key.upper() in ("SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR")}
    if runner:
        child_env["MARCOM_CLAUDE_ADS_ROOT"] = runner_root
    result = subprocess.run([runner or sys.executable, "-I", "-B", str(ROOT / "scripts" / "marketing_audit.py")],
                            input=json.dumps(snapshot), text=True, encoding="utf-8", env=child_env,
                            capture_output=True, timeout=20)
    if result.returncode:
        raise RuntimeError("Marketing audit failed")
    return json.loads(result.stdout)


def overview_charts(token, scope, currency, start, end, reporting_zone):
    rows = query_batch(token, "v_provider_ads_summary", "provider,source_type,source_timezone,spend",
                       "report_date,provider,source_type,source_timezone", tenant_id=scope,
                       currency="eq." + currency, source_timezone="eq." + reporting_zone,
                       **period_filter("report_date", start, end))
    groups = {}
    for item in rows or []:
        key = item["provider"], item["source_type"]
        groups.setdefault(key, []).append(item["spend"])
    spend = [{"label": PROVIDER_NAMES[provider] + " · " + SOURCE_LABELS[origin],
              "value": float(sum(values)) if all(value is not None for value in values) else None}
             for (provider, origin), values in groups.items()]
    panels = (("trend", "Revenue and spend trend", "Canonical CSV report by day"),
              ("spend", "Spend by platform", "Provider account reports in the reporting currency and timezone"),
              ("revenue", "Revenue by sales channel", "Net sales from the canonical order source"))
    body = '<div class="dashboard-grid">' + "".join(
        f'<section class="panel chart-panel"><h2>{heading}</h2><p class="hint">{hint}</p>'
        f'<div class="chart-frame"><canvas id="overview-{key}" role="img" aria-label="{heading}"></canvas></div></section>'
        for key, heading, hint in panels) + '</div>'
    data = {"currency": currency, "trends": chart_rows(token, scope, currency, start, end), "spend": spend,
            "revenue": breakdown_rows(token, scope, currency, start, end)}
    return body + '<script id="overview-data" type="application/json">' + json_script(data) + '</script>'


def pnl_rows(token, scope, currency, start, end, reporting_zone, aggregate):
    try:
        zone = ZoneInfo(reporting_zone)
    except ZoneInfoNotFoundError:
        return []
    lower = datetime.combine(date.fromisoformat(start), datetime.min.time(), zone).isoformat()
    upper = datetime.combine(date.fromisoformat(end) + timedelta(days=1), datetime.min.time(), zone).isoformat()
    costs = (("gross", "Paid revenue (before refunds)"), ("refund_amount", "Refunds"),
             ("net_cogs", "Net COGS"), ("fees", "Fees"), ("other_variable_cost", "Other variable costs"))
    rows = query_batch(token, "orders", ",".join(key for key, _ in costs), "connection_id,external_order_id",
                       tenant_id=scope, currency="eq." + currency,
                       status="in.(paid,fulfilled,partially_refunded,refunded)",
                       **{"and": f"(paid_at.gte.{lower},paid_at.lt.{upper})"})
    complete_days = rows is not None and len(rows) == aggregate.get("paid_orders")
    lines = []
    for key, label in costs:
        values = [row[key] for row in rows] if rows is not None else []
        total = sum(values) if complete_days and values and all(value is not None for value in values) else None
        lines.append({"line": label, "value": amount(total), "coverage": f"{sum(value is not None for value in values)}/{len(values)}" if values else "—"})
    lines += [{"line": label, "value": amount(aggregate.get(key))}
              for key, label in (("net_revenue", "Net sales"), ("spend", "Advertising spend"),
                                 ("contribution_profit", "Contribution profit"))]
    return lines


def audit_snapshot(token, scope, connection_id, account, start, end):
    assets = integration_assets(token, scope, connection_id="eq." + connection_id)
    asset = next((row for row in assets if row["asset_id"] == account and row["provider"] in ("meta", "google", "tiktok")), None)
    if asset is None:
        raise AccessDenied()
    columns = ("spend", "impressions", "clicks", "platform_value")
    rows = query(token, "v_provider_ads_daily", ",".join(columns), tenant_id=scope,
                 connection_id="eq." + connection_id, account_id="eq." + account, currency="eq." + asset["currency"],
                 source_timezone="eq." + asset["source_timezone"], source_type="eq." + asset["source_type"],
                 order="report_date", limit=31, **period_filter("report_date", start, end))
    days = (date.fromisoformat(end) - date.fromisoformat(start)).days + 1
    coverage = sum(row[key] is not None for row in rows for key in columns) / (days * len(columns))
    snapshot = None
    if rows:
        totals = {key: float(sum(row[key] for row in rows))
                  if len(rows) == days and all(row[key] is not None for row in rows) else None for key in columns}
        totals["conversion_value"] = totals.pop("platform_value")
        snapshot = dict(schema_version="1.0.0", account=dict(platform=asset["provider"], account_id=account),
                        currency=asset["currency"], window=dict(start=start, end=end), campaigns=[], creatives=[],
                        conversions=[], budgets=[], **totals)
    return {"coverage": coverage, "provenance": SOURCE_LABELS[asset["source_type"]], "snapshot": snapshot}


def integration_panel(token, tenant, scope, cfg, role, reporting_zone):
    syncs = query_batch(token, "v_provider_sync", "connection_id,partition_key,resource,status,error_category,last_success_at",
                        "connection_id,resource,partition_key", tenant_id=scope) or []
    assets = integration_assets(token, scope)
    cards = []
    now = datetime.now(timezone.utc)
    last_day = (now.date() - timedelta(days=1)).isoformat()
    for provider, name in PROVIDER_NAMES.items():
        linked = {item["id"]: item for item in cfg if item["provider"] == provider}
        if provider == "csv":
            connection = next(iter(linked.values()), None)
            if connection:
                label = "CSV fixture" if connection["csv_is_fixture"] else "Imported CSV"
                cards.append(f'<article class="panel integration-card"><h2>CSV data import</h2><p>{label} · '
                             f'{escape(connection["status"])}</p><a class="btn btn-outline-success btn-sm" '
                             f'href="/?view=import&amp;tenant={tenant}">Open CSV data import</a></article>')
            continue
        details = []
        for asset in [item for item in assets if item["connection_id"] in linked]:
            connection = linked[asset["connection_id"]]
            operations = available(tenant, role, connection, asset | {"tenant_id": tenant})
            fixture = asset["source_type"] == "provider_fixture"
            verified_at = timestamp(asset["live_read_verified_at"])
            verified = not fixture and verified_at and verified_at <= now
            expiry = timestamp(connection["expires_at"])
            status = ("Revoked" if connection["revoked_at"] else "Expired" if expiry and expiry <= now else connection["status"].title())
            origin = "Provider fixture" if fixture else "Verified live" if verified else "Live verification pending"
            profile_status = None if fixture else profile_diagnostic(asset | {"tenant_id": tenant})
            auth = ("Fixture access only · Provider approval pending" if fixture
                    else status + " · " + profile_status["summary"])
            history = [item for item in syncs if item["connection_id"] == connection["id"] and item["partition_key"] == asset["asset_id"]]
            success = max((item["last_success_at"] for item in history if item["last_success_at"]), default=None)
            when = local_time(success, reporting_zone) or "—"
            errors = ", ".join(row["error_category"] for row in history if row["error_category"]) or "—"
            info = (("Authorization", auth), ("Granted scopes", ", ".join(connection["scopes"]) or "—"),
                    ("Granted capabilities", ", ".join(LABELS[op] for op in operations if op not in ("connect", "disconnect")) or "—"),
                    ("Fixture verification", "Fixture tested" if fixture else "—"), ("Live verification", "—" if fixture else origin),
                    ("Last fixture sync", when if fixture else "—"), ("Last live sync", "—" if fixture else when), ("Sync error", errors))
            if profile_status and profile_status["status"] == "invalid":
                info = info + (("Profile validation", profile_status["summary"]),)
            body = '<dl class="connection-facts">' + "".join(
                f'<dt>{escape(label)}</dt><dd>{escape(value)}</dd>' for label, value in info) + '</dl>'
            if operations:
                buttons = {
                    op:
                    f'<button class="btn btn-sm btn-outline-success" type="button" data-integration-action="{op}"'
                    f' data-tenant="{tenant}" data-connection="{connection["id"]}" data-asset="{escape(asset["asset_id"])}">'
                    f'{escape("Disconnect locally" if op == "disconnect" else LABELS[op])}</button>'
                    for op in operations}
                steps = (("Authorize", ("connect",)), ("Discover asset", ("discover",)), ("Test access", ("test",)),
                         ("Initial sync", ("sync_ads", "sync_orders", "sync_refunds")),
                         ("Read data", ("campaigns", "campaign", "performance", "campaign_performance", "orders", "order", "products")),
                         ("Connection management", ("disconnect",)))
                body += '<div class="integration-inputs">'
                if not fixture:
                    body += f'<label>Completed day<input class="form-control form-control-sm" type="date" data-operation-day value="{last_day}" max="{last_day}"></label>'
                if "campaign" in operations or "order" in operations:
                    body += '<label>Campaign or order ID<input class="form-control form-control-sm" data-operation-record maxlength="64"></label>'
                body += '</div>'
                for label, ops in steps:
                    actions = "".join(buttons[op] for op in ops if op in buttons)
                    if actions:
                        body += f'<div class="connection-step"><strong>{label}</strong><div class="integration-actions">{actions}</div></div>'
                if "disconnect" in operations:
                    body += '<p class="hint">Disconnect locally to stop MarCom OS access. Revoke OAuth access at the provider.</p>'
            if fixture and fixture_sync_available(tenant, connection, role):
                body += (f'<form class="mt-2" action="/provider-fixture/sync" method="post">'
                         f'<input type="hidden" name="tenant" value="{tenant}"><input type="hidden" name="connection" value="{connection["id"]}">'
                         f'<button class="btn btn-sm btn-success">Sync {escape(name)} fixture</button></form>')
            if not fixture and not any(op.startswith("sync_") for op in operations):
                body += '<p class="hint">Initial sync requires an approved live verification and worker grant.</p>'
            details.append(f'<details class="connection-detail" data-provider-card open><summary>{escape(asset["asset_id"])} '
                           f'· {escape(origin)}</summary>{body}<div data-operation-result role="status" aria-live="polite"></div></details>')
        status_body = "".join(details) or '<p class="hint">Ask the workspace owner to authorize and provision an account or shop.</p>'
        cards.append(f'<article id="provider-{provider}" class="panel integration-card"><h2>{escape(name)}</h2><p class="hint">Read adapter ready</p>{status_body}</article>')
    return ('<p class="hint">Authorize with the workspace owner, discover the approved account or shop, test access and run the initial sync.</p>'
            '<h2 class="section-heading">Last successful sync by connection</h2>'
            '<div class="integration-card-grid">' + "".join(cards) + '</div>')


def amount(value):
    if value is None:
        return "—"
    formatted = f"{Decimal(value):,.6f}"
    return formatted.rstrip("0").rstrip(".") if "." in formatted else formatted


def table(rows, fields, empty_message="No records for this selection.", detail_columns=()):
    if not rows:
        return '<div class="empty panel">' + escape(empty_message) + '</div>'
    head = "".join('<th scope="col">' + escape(label) + "</th>" for _, label in fields)
    if detail_columns:
        head += '<th scope="col">Details</th>'
    rows_html = []
    for row in rows:
        cells = "".join("<td>" + escape(field(row, key)) + "</td>" for key, _ in fields)
        if detail_columns:
            info = "".join(f'<dt>{escape(label)}</dt><dd>{escape(field(row, key))}</dd>' for key, label in detail_columns)
            cells += '<td><details><summary>View details</summary><dl class="mt-2 mb-0">' + info + '</dl></details></td>'
        rows_html.append("<tr>" + cells + "</tr>")
    return '<div class="panel table-responsive"><table class="table align-middle mb-0"><thead><tr>' + head + "</tr></thead><tbody>" + "".join(rows_html) + "</tbody></table></div>"


def kpis(row, metrics, previous=None):
    cards = []
    for key, label in metrics:
        value = row.get(key)
        formatted = f"{value:.2f}×" if key == "mer" and value is not None else amount(value)
        comparison = ""
        if previous is not None and value is not None and previous.get(key) is not None:
            prior_value = Decimal(str(previous[key]))
            current_value = Decimal(str(value))
            if prior_value != 0:
                delta = (current_value - prior_value) / abs(prior_value) * 100
                comparison = f'<small class="metric-comparison">{delta:+.1f}% vs previous</small>'
            else:
                comparison = '<small class="metric-comparison">New in period</small>'
        cards.append(f'<section class="panel metric"><h2>{escape(label)}</h2><strong>{formatted}</strong>{comparison}</section>')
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


def clean_search(value):
    return re.sub(r"[^\w ._-]", "", (value or "").strip())[:80]


def page_index(filters):
    value = filters.get("page", "")
    return max(1, int(value)) if re.fullmatch(r"[0-9]{1,4}", value) else 1


def filter_form(params, fields, sort_options=()):
    hidden = "".join(f'<input type="hidden" name="{key}" value="{escape(value)}">' for key, value in params.items())
    controls = "".join(f'<label>{label}<input class="form-control form-control-sm" name="{key}" maxlength="128" value="{escape(value)}"></label>'
                       for key, label, value in fields)
    if sort_options:
        options = "".join(f'<option value="{key}"{(" selected" if selected else "")}>{label}</option>'
                          for key, label, selected in sort_options)
        controls += '<label>Sort by<select class="form-select form-select-sm" name="sort">' + options + '</select></label>'
    return '<form class="filter-bar panel" method="get">' + hidden + controls + '<button class="btn btn-sm btn-success">Filter</button></form>'


def pager(params, page, more):
    if page == 1 and not more:
        return ""
    links = []
    for visible, name, number in ((page > 1, "Previous", page - 1), (more, "Next", page + 1)):
        if visible:
            links.append(f'<a class="btn btn-sm btn-outline-success" href="/?{escape(urlencode(params | {"page": number}))}">{name}</a>')
    return f'<div class="d-flex align-items-center gap-3 my-3"><span>Page {page}</span>{"".join(links)}</div>'


def ad_metrics(row):
    def ratio(numerator, denominator, scale=1, suffix=""):
        a, b = row.get(numerator), row.get(denominator)
        return f"{Decimal(a) * scale / Decimal(b):,.2f}{suffix}" if a is not None and b is not None and Decimal(b) > 0 else None
    return row | {"ctr": ratio("clicks", "impressions", 100, "%"), "cpc": ratio("spend", "clicks"),
                  "cpm": ratio("spend", "impressions", 1000), "cpa": ratio("spend", "platform_conversions"),
                  "roas": ratio("platform_value", "spend", 1, "×")}


def dashboard_page(token, tenant, view, selected_date, from_date=None, compare=False, filters=None, download=False):
    org, role = context(token, tenant)
    tenant = org["id"]
    scope = "eq." + tenant
    filters = filters or {}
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
        prior = None
        body = ""
        if compare:
            prior_start = (period_end - timedelta(days=2 * days - 1)).isoformat()
            prior_end = (period_end - timedelta(days=days)).isoformat()
            prior = period_totals(query(token, "v_marketing_overview", columns, tenant_id=scope,
                                 currency="eq." + currency, **period_filter("report_date", prior_start, prior_end)), days)
        if download:
            fields = ("spend", "gross_sales", "net_revenue", "mer", "contribution_profit",
                      "paid_orders", "orders_with_known_refunds", "orders_with_known_costs")
            output = StringIO(newline="")
            writer = csv.writer(output)
            writer.writerow(("period", "from", "through", "currency", "provenance", *fields))
            writer.writerow(("selected", start, day, currency, provenance, *(row.get(key) for key in fields)))
            if prior is not None:
                writer.writerow(("previous", prior_start, prior_end, currency, provenance, *(prior.get(key) for key in fields)))
            return output.getvalue()
        if prior is not None:
            body += f'<h2 class="section-heading">Previous period · {prior_start} to {prior_end}</h2>' + kpis(prior, metrics)
        body = kpis(row, metrics, prior) + body
        if days > 1:
            body += '<p class="hint">Period totals require data for each selected day. Missing coverage is shown as unknown.</p>'
        if view == "overview":
            body += overview_charts(token, scope, currency, start, day, org["reporting_timezone"])
        body += ('<h2 class="section-heading">Reporting coverage</h2>' + table(
             [{"label": label, "value": local_time(row.get(key), org["reporting_timezone"]) if key.endswith("_at") else field(row, key)} for key, label in (
                ("paid_orders", "Eligible orders"), ("orders_with_known_refunds", "Orders with known refunds"),
                ("orders_with_known_costs", "Orders with complete costs"), ("ads_rows_unaligned", "Ads rows in another timezone"),
                ("oldest_ads_ingested_at", "Oldest Ads import"), ("oldest_sales_ingested_at", "Oldest Sales import"))],
            [("label", "Measure"), ("value", "Value")]))
        if view == "profitability":
            body += '<p class="hint">Contribution profit subtracts ad spend and known variable costs from net revenue. Net accounting profit is outside this report.</p>'
            p_and_l = pnl_rows(token, scope, currency, start, day, org["reporting_timezone"], row)
            body += '<h2 class="section-heading">P&amp;L breakdown</h2>' + table(p_and_l, [("line", "Line item"), ("value", "Amount"), ("coverage", "Orders with data")], empty_message="No P&L evidence for this period.")
            margin = None if row.get("contribution_profit") is None or row.get("net_revenue") in (None, 0) else Decimal(row["contribution_profit"]) / Decimal(row["net_revenue"]) * 100
            body += '<div class="panel metric-inline"><strong>Contribution margin</strong><span>' + (f'{margin:.1f}%' if margin is not None else 'Unknown') + '</span></div>'
        if view == "overview":
            provider_rows = query(token, "v_provider_ads_summary",
                "provider,source_type,report_date,currency,source_timezone,spend,accounts,accounts_with_spend",
                tenant_id=scope, order="report_date,provider,source_type,currency,source_timezone", limit=100,
                **period_filter("report_date", start, day))
            body += '<details class="section-heading"><summary>Provider advertising evidence</summary>' + provider_table(provider_rows, [
                ("provider", "Provider"), ("source_type", "Provenance"), ("report_date", "Date"), ("currency", "Currency"),
                ("source_timezone", "Source timezone"), ("spend", "Spend"),
                ("accounts", "Accounts"), ("accounts_with_spend", "With spend")]) + '</details>'
    elif view == "advertising":
        platform, account = (filters.get(key, "")[:128] for key in ("platform", "account"))
        search = clean_search(filters.get("search"))
        sort_options = {"name": ("Campaign name", "source_label.asc.nullslast"), "id": ("Campaign ID", "external_id"),
                        "status": ("Status", "source_status.asc.nullslast")}
        sort = filters.get("sort") if filters.get("sort") in sort_options else "name"
        page_number = page_index(filters)
        shared = {"view": view, "tenant": tenant, "day": day, "from": start, "compare": "1" if compare else ""}
        filter_fields = [("platform", "Platform or source", platform), ("account", "Account ID", account),
                         ("search", "Search campaigns", search)]
        body = filter_form(shared, filter_fields, [(key, value[0], key == sort) for key, value in sort_options.items()])
        metrics = [("spend", "Spend"), ("impressions", "Impressions"), ("clicks", "Clicks"),
                   ("platform_conversions", "Platform conversions"), ("platform_value", "Platform value")]
        ratios = [("ctr", "CTR"), ("cpc", "CPC"), ("cpm", "CPM"), ("cpa", "Platform CPA"), ("roas", "Platform ROAS")]
        native_fields = [("report_date", "Date"), ("provider", "Platform"), ("source_type", "Provenance"),
                         ("account_id", "Account"), ("currency", "Currency"), ("source_timezone", "Source timezone"), *metrics]
        scope_filter = {"account_id": "eq." + account} if account else {}
        native_scope = scope_filter | ({"provider": "eq." + platform} if platform else {})
        native_rows = query(token, "v_provider_ads_daily", ",".join(key for key, _ in native_fields), tenant_id=scope,
                            order="report_date.desc,provider,account_id,source_type", limit=100, **native_scope,
                            **period_filter("report_date", start, day))
        campaign_fields = [("provider", "Platform"), ("source_type", "Provenance"), ("asset_id", "Account"),
                           ("external_id", "Campaign ID"), ("source_label", "Campaign"), ("source_status", "Status")]
        campaign_scope = {"provider": "eq." + platform} if platform else {}
        if account:
            campaign_scope["asset_id"] = "eq." + account
        if search:
            campaign_scope["or"] = f'(source_label.ilike."*{search}*",external_id.ilike."*{search}*")'
        campaigns = query(token, "provider_evidence", ",".join(key for key, _ in campaign_fields) + ",source_updated_at,ingested_at",
                          tenant_id=scope, kind="eq.campaign", order=sort_options[sort][1] + ",provider,asset_id,connection_id,external_id",
                          limit=26, offset=(page_number - 1) * 25, **campaign_scope)
        for campaign in campaigns:
            campaign["synced"] = local_time(campaign["ingested_at"], org["reporting_timezone"])
        meta_link = escape(urlencode(shared | {"view": "integrations"}))
        body += ('<h2 class="section-heading">Campaign explorer</h2><p class="hint">Synced campaign records. '
                 f'<a href="/?{meta_link}#provider-meta">Read Meta campaign performance</a></p>')
        body += provider_table(campaigns[:25], campaign_fields, detail_columns=(("synced", "Last imported"),))
        body += pager(shared | {key: value for key, _, value in filter_fields} | {"sort": sort}, page_number, len(campaigns) > 25)
        body += '<h2 class="section-heading">Provider daily metrics</h2><p class="hint">Up to 100 account/day rows. Platform conversions and ROAS use provider attribution.</p>'
        body += provider_table([ad_metrics(row) for row in native_rows], native_fields + ratios)
        fields = [("source_date", "Date"), ("source_name", "Source"), ("account_id", "Account"), ("source_timezone", "Source timezone"), *metrics]
        csv_scope = scope_filter | ({"source_name": "eq." + platform} if platform else {})
        rows = query(token, "ad_performance_daily", ",".join(key for key, _ in fields), tenant_id=scope,
                     currency="eq." + currency, source_type="eq.csv", order="source_date.desc,source_name,account_id",
                     limit=100, **csv_scope, **period_filter("source_date", start, day))
        body += '<h2 class="section-heading">CSV advertising</h2>' + table([ad_metrics(row) for row in rows], fields + ratios)
    elif view == "commerce":
        provider, store = (filters.get(key, "")[:128] for key in ("provider", "store"))
        search = clean_search(filters.get("search"))
        page_number = page_index(filters)
        shared = {"view": view, "tenant": tenant, "day": day, "from": start, "compare": "1" if compare else ""}
        filter_fields = [("provider", "Sales channel", provider), ("store", "Store or branch ID", store),
                         ("search", "Search orders", search)]
        body = filter_form(shared, filter_fields)
        revenue = query_batch(token, "v_dashboard_orders", "status,gross,net_revenue", "source_name,store_id,external_order_id",
                              **day_filter, **({"source_name": "eq." + provider} if provider else {}),
                              **({"store_id": "eq." + store} if store else {}),
                              status="in.(paid,fulfilled,partially_refunded,refunded)")
        revenue = revenue or []
        totals = {key: sum(row[col] for row in revenue) if revenue and all(row[col] is not None for row in revenue) else None
                  for key, col in (("paid", "gross"), ("net", "net_revenue"))}
        body += kpis(totals, [("paid", "CSV paid revenue"), ("net", "CSV net sales"), ("settled", "Settled revenue")])
        fields = [("report_date", "Date"), ("external_order_id", "Order"), ("source_name", "Source"), ("store_id", "Store"),
                  ("status", "Status"), ("gross", "Reported order value"), ("refund_amount", "Refund"), ("net_revenue", "Net sales")]
        csv_scope = ({"source_name": "eq." + provider} if provider else {}) | ({"store_id": "eq." + store} if store else {})
        if search:
            csv_scope["external_order_id"] = f"ilike.*{search}*"
        rows = query(token, "v_dashboard_orders", ",".join(key for key, _ in fields), **day_filter,
                     order="report_date.desc,source_name,store_id,external_order_id", limit=26,
                     offset=(page_number - 1) * 25, **csv_scope)
        body += '<h2 class="section-heading">CSV orders</h2>' + table(rows[:25], fields)
        evidence_fields = [("report_date", "Date"), ("provider", "Provider"), ("source_type", "Provenance"),
                           ("asset_id", "Store"), ("external_id", "Order"), ("source_status", "Status"),
                           ("currency", "Currency"), ("source_total", "Reported order value"),
                           ("paid_at", "Payment recorded"), ("paid_revenue", "Paid revenue"),
                           ("net_sales", "Net sales"), ("settled_total", "Settled amount")]
        native_scope = ({"provider": "eq." + provider} if provider else {}) | ({"asset_id": "eq." + store} if store else {})
        evidence_scope = native_scope | {"or": f'(external_id.ilike."*{search}*",external_order_id.ilike."*{search}*")'} if search else native_scope
        columns = ("report_date,provider,asset_id,source_type,external_id,external_order_id,source_status,currency,"
                   "source_total,paid_at,settled_total,item_rows,items")
        orders = query(token, "v_provider_commerce_detail", columns, tenant_id=scope, kind="eq.order",
                       order="report_date.desc,provider,asset_id,external_id,connection_id", limit=26,
                       offset=(page_number - 1) * 25, **evidence_scope, **period_filter("report_date", start, day))
        for order in orders:
            order["paid_at"] = local_time(order["paid_at"], org["reporting_timezone"])
        body += '<h2 class="section-heading">Provider orders</h2>' + provider_table(
            orders[:25], evidence_fields, detail_columns=(("item_rows", "Line items"), ("items", "Line item evidence"),
                                                          ("external_id", "Source order reference")))
        body += pager(shared | {key: value for key, _, value in filter_fields}, page_number, len(rows) > 25 or len(orders) > 25)
        returns = query(token, "v_provider_commerce_detail", columns, tenant_id=scope, kind="eq.refund",
                        order="report_date.desc,provider,asset_id,external_id,connection_id", limit=100, **evidence_scope,
                        **period_filter("report_date", start, day))
        body += '<h2 class="section-heading">Provider returns</h2><p class="hint">Up to 100 return records.</p>' + provider_table(returns, evidence_fields[:4] + [
            ("external_id", "Return"), ("external_order_id", "Linked order"), ("source_status", "Status"),
            ("currency", "Currency"), ("source_total", "Requested refund"), ("settled_total", "Settled amount")])
        product_fields = [("report_date", "Date"), ("provider", "Provider"), ("asset_id", "Shop or branch"),
                          ("source_type", "Provenance"), ("item_id", "Item"), ("model_id", "Model"),
                          ("order_rows", "Orders with item"), ("reported_units", "Reported units"),
                          ("rows_with_quantity", "Rows with quantity"), ("item_rows", "Item rows")]
        products = query(token, "v_provider_product_activity", ",".join(key for key, _ in product_fields),
                         tenant_id=scope, order="report_date,provider,asset_id,item_id,model_id", limit=100,
                         **native_scope, **period_filter("report_date", start, day))
        body += ('<h2 class="section-heading">Product activity by source</h2>'
                 '<p class="hint">Quantity evidence can include unpaid and cancelled orders.</p>'
                 + provider_table(products, product_fields))
    if view == "overview":
        body += '<section class="panel audit-panel"><h2>Marketing audit</h2>'
        assets = [asset for asset in integration_assets(token, scope) if asset["provider"] in ("meta", "google", "tiktok")]
        if role in ("operator", "admin") and assets:
            options = "".join(f'<option value="{asset["connection_id"]}" data-account="{escape(asset["asset_id"])}">'
                              f'{escape(PROVIDER_NAMES[asset["provider"]])} · {escape(asset["asset_id"])} · '
                              f'{escape("Provider fixture" if asset["source_type"] == "provider_fixture" else "Live asset")}</option>'
                              for asset in assets)
            body += ('<div class="filter-bar"><div><label class="form-label" for="audit-account">Ad account</label>'
                     f'<select class="form-select" id="audit-account">{options}</select></div>'
                     f'<button class="btn btn-sm btn-outline-success align-self-end" id="run-audit" data-tenant="{tenant}"'
                     f' data-from="{start}" data-day="{day}">Run audit</button></div>'
                     '<div id="audit-result" role="status" aria-live="polite"></div>')
        else:
            body += '<p class="hint">An operator or admin needs an advertising account with reporting data.</p>'
        body += '</section>'
    elif view == "integrations":
        body = integration_panel(token, tenant, scope, cfg, role, org["reporting_timezone"])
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
        for row in rows:
            for key in ("lease_until", "updated_at"):
                row[key] = local_time(row[key], org["reporting_timezone"])
        body = table(rows, fields)
    elif view == "settings":
        body = table([org | {"role": role, "writeback": "Disabled", "policy": "Provisional"}],
                     [("name", "Organization"), ("base_currency", "Currency"), ("reporting_timezone", "Timezone"),
                      ("role", "Membership"), ("writeback", "Provider write-back"), ("policy", "Pilot rules")])

    nav_params = dict(tenant=tenant, day=day)
    if from_date:
        nav_params["from"] = from_date
    if compare:
        nav_params["compare"] = "1"
    export_link = ""
    if view in ("overview", "profitability"):
        export_query = escape(urlencode(dict(view=view, download="csv", **nav_params)))
        export_link = f'<a class="btn btn-sm btn-outline-success" href="/?{export_query}">Download summary CSV</a>'
    links = "".join(
        '<a class="' + ("nav-current" if view == key else "") + '" href="/?' +
        escape(urlencode(dict(view=key, **nav_params))) + '">' + escape(name) + "</a>" for key, name in PAGES.items())
    compare_control = ('<label class="form-check-label"><input class="form-check-input" name="compare" value="1" type="checkbox"'
                       + (" checked" if compare else "") + '> Previous period</label>') if view in ("overview", "profitability") else ""
    retained_filters = "".join(f'<input type="hidden" name="{key}" value="{escape(value)}">'
                               for key, value in filters.items() if value and key != "page")
    date_form = (f'<form class="date-filter" method="get"><input type="hidden" name="view" value="{view}">{retained_filters}'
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
                  f'<div>{date_form}{export_link}<form action="/logout" method="post"><button class="btn btn-sm btn-link">Sign out</button></form></div>'
                  f'</header>{body}</main></div>', charts=view == "overview")


def layout(title, body, charts=False):
    chart = '<script defer src="/chart.umd.js"></script>' if charts else ""
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>{escape(title)} · MarCom OS</title>
<link rel="stylesheet" href="/bootstrap.css"><link rel="stylesheet" href="/styles.css">
{chart}<script defer src="/app.js"></script></head><body>{body}</body></html>'''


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


def query_ads_workspace(token, tenant, payload):
    """Resolve business membership inside the authenticated reporting scope."""
    scope = payload.get("reportScope")
    level = str(payload.get("entityLevel") or "campaign").lower()
    grouping = payload.get("groupBy") or "entity"
    supported_level = level in ("account", "campaign", "adset", "ad")
    business_enrichment = payload.get("includeBusinessMetrics", True)
    performance = None
    membership = None
    detail_rows = {}
    if scope is not None or (supported_level and grouping == "entity" and business_enrichment):
        if scope is not None and (not isinstance(scope, dict) or grouping not in ("entity", "date")):
            raise ValueError("Chi tiết quảng cáo hỗ trợ kết quả theo cấp quảng cáo hoặc theo ngày.")
        dimensions = scope if scope is not None else {"filters": {
            "platform": [p for p in (payload.get("platforms") or []) if p in ("meta", "tiktok")],
        }}
        request = {
            "view": "performance",
            **{key: dimensions[key] for key in ("scope", "groupBy", "filters", "conditions", "metricConditions") if key in dimensions},
            "dateRange": payload.get("dateRange"),
            "detailSelection": dimensions.get("selection"),
            "detailLevel": level if grouping == "entity" and supported_level else None,
            "includeFilterOptions": bool(payload.get("includeFilterOptions", False)),
            "pagination": {"page": 1, "pageSize": 1},
        }
        performance = query_v6_bi(token, tenant, request)
        detail_rows = performance.get("detailRows") or {}
        if scope is not None:
            membership = set(performance["detailScope"]["adKeys"])
            # Scope comparisons require separately reconciled historical memberships.
            payload = {**payload, "compareRange": None}

    delivery_costs = ("spend", "cpc", "cpm", "cpa", "cpl", "cost_per_lpv", "cost_per_message", "roas")
    hide_costs = bool(performance and not performance.get("spendBasis"))

    def prepare_rows(response):
        rows = response["rows"]
        if performance is None and business_enrichment:
            enrich_ads_with_business_metrics(token, tenant, response)
        for row in rows:
            provider, account, identity = (row.get(key) for key in ("provider", "account_id", "entity_id"))
            if level == "ad" and response["groupBy"] == "entity":
                parsed = classify_ad_hierarchy(
                    row.get("name"),
                    adset_name=row.get("parent_adset_name"),
                    campaign_name=row.get("parent_campaign_name"),
                    provider=provider,
                )
                for field in ("page_code", "marketer_code", "classification_status"):
                    row[field] = parsed[field]
            if performance is not None and grouping == "entity":
                key = f"{provider}|{account}" if level == "account" else f"{provider}|{account}|{identity}"
                values = detail_rows.get(key) or {}
                if level == "ad" and values:
                    for field in ("page_code", "marketer_code", "classification_status"):
                        if field in values:
                            row[field] = values[field]
                for field in ("c2b", "c3", "l1", "l2", "l3", "l4", "l5", "l6", "l7", "l8", "paid_any",
                              "cost_per_c2b", "cost_per_c3", "cost_per_l4", "cost_per_l8",
                              "l2_per_c3", "l4_per_c3", "l5_per_l4", "l8_per_c3", "l8_per_l4",
                              "collected_revenue", "attributed_revenue", "arpu_paid", "business_roas", "pl_pct", "kpi"):
                    row[field] = values.get(field)
            if hide_costs:
                row.update(dict.fromkeys(delivery_costs))

    report = query_v5_ads(token, tenant, payload, ad_membership=membership, prepare_rows=prepare_rows)
    if performance is not None and grouping == "entity":
        report["reportFilterOptions"] = performance.get("filterOptions")
    if performance is not None and scope is not None:
        report["reportDetail"] = {"unlinked": performance["detailScope"]["unlinked"],
                                  "snapshot": performance["snapshot"], "allocatedCost": not hide_costs}
    if hide_costs:
        for row in [report["totals"], *report["timeSeries"], *report["currencyBreakdown"].values()]:
            row.update(dict.fromkeys(delivery_costs))
    return report


class Dashboard(BaseHTTPRequestHandler):
    sessions = {}

    def log_message(self, *_args):
        pass

    def send(self, status, payload=b"", content_type="text/html; charset=utf-8", **headers):
        if isinstance(payload, str):
            payload = payload.encode()
        use_gzip = (
            len(payload) >= 2048
            and "gzip" in (self.headers.get("Accept-Encoding") or "").lower()
            and "Content_Encoding" not in headers
        )
        if use_gzip:
            payload = gzip.compress(payload, compresslevel=5)
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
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
        if path.path == "/healthz":
            return self.json(200, {"service": "marcom-analytics", "status": "ok", "contract": "reporting-v1"})
        if path.path == "/provider-connection-health":
            try:
                token = self.token()
                params = parse_qs(path.query)
                tenant = str(UUID(params["tenant"][0]))
                connection_id = str(UUID(params["connection"][0])) if params.get("connection") else None
                org, role = context(token, tenant)
                if role not in ("operator", "admin"):
                    raise AccessDenied()
                rows = [row for row in connections(token, "eq." + org["id"])
                        if connection_id is None or row["id"] == connection_id]
                assets = integration_assets(token, "eq." + org["id"])
                syncs = query_batch(token, "v_provider_sync", "connection_id,partition_key,resource,status,error_category,last_success_at",
                                    "connection_id,resource,partition_key", tenant_id="eq." + org["id"]) or []
                now = datetime.now(timezone.utc)
                result = []
                for row in rows:
                    expiry = timestamp(row["expires_at"])
                    linked = [asset for asset in assets if asset["connection_id"] == row["id"]]
                    result.append({
                        "connection": {"id": row["id"], "provider": row["provider"], "status": row["status"],
                                        "revoked": bool(row["revoked_at"]), "expired": bool(expiry and expiry <= now),
                                        "expires_at": row["expires_at"]},
                        "assets": [{"asset_id": asset["asset_id"], "source_type": asset["source_type"],
                                    "live_read_verified_at": asset["live_read_verified_at"],
                                    "sync": [item for item in syncs if item["connection_id"] == row["id"] and item["partition_key"] == asset["asset_id"]]}
                                   for asset in linked],
                    })
                return self.json(200, {"tenant": org["id"], "role": role, "connections": result})
            except (AccessDenied, KeyError, ValueError):
                return self.json(403, {"error": "Connection health unavailable"})
            except (HTTPError, URLError):
                return self.json(502, {"error": "Connection health backend unavailable"})
        if path.path == "/reporting/connections":
            try:
                reporting_token, tenant = reporting_scope(self.headers, parse_qs(path.query))
                return self.json(200, json_safe(connection_health_report(reporting_token, tenant)))
            except AccessDenied:
                return self.json(403, {"error": "Reporting scope unavailable"})
            except (HTTPError, URLError):
                return self.json(502, {"error": "Connection health backend unavailable"})
        if path.path == "/reporting/summary":
            expected_token = os.environ.get("MARCOM_REPORTING_TOKEN")
            read_token = os.environ.get("MARCOM_REPORTING_READ_TOKEN") or expected_token
            expected_tenant = os.environ.get("MARCOM_REPORTING_TENANT")
            supplied = self.headers.get("Authorization", "")
            params = parse_qs(path.query, keep_blank_values=True)
            if not expected_token or supplied != "Bearer " + expected_token or params.get("tenant", [""])[0] != expected_tenant:
                return self.json(403, {"error": "Reporting scope unavailable"})
            try:
                start = parse_date_param(params, "from", default=DAY)
                end = parse_date_param(params, "to", default=start)
                result = reporting_summary(read_token, expected_tenant, start, end, params.get("compare", [""])[0] == "1")
                return self.json(200, json_safe(result))
            except (ValueError, AccessDenied, HTTPError):
                return self.json(400, {"error": "Invalid reporting request"})
        if path.path == "/reporting/commerce":
            expected_token = os.environ.get("MARCOM_REPORTING_TOKEN")
            read_token = os.environ.get("MARCOM_REPORTING_READ_TOKEN") or expected_token
            expected_tenant = os.environ.get("MARCOM_REPORTING_TENANT")
            supplied = self.headers.get("Authorization", "")
            params = parse_qs(path.query, keep_blank_values=True)
            if not expected_token or supplied != "Bearer " + expected_token or params.get("tenant", [""])[0] != expected_tenant:
                return self.json(403, {"error": "Reporting scope unavailable"})
            try:
                start = parse_date_param(params, "from", default=DAY)
                end = parse_date_param(params, "to", default=start)
                return self.json(200, json_safe(commerce_report(read_token, expected_tenant, start, end)))
            except (ValueError, AccessDenied, HTTPError):
                return self.json(400, {"error": "Invalid commerce request"})
        if path.path == "/reporting/attribution":
            expected_token = os.environ.get("MARCOM_REPORTING_TOKEN")
            read_token = os.environ.get("MARCOM_REPORTING_READ_TOKEN") or expected_token
            expected_tenant = os.environ.get("MARCOM_REPORTING_TENANT")
            supplied = self.headers.get("Authorization", "")
            params = parse_qs(path.query)
            if not expected_token or supplied != "Bearer " + expected_token or params.get("tenant", [""])[0] != expected_tenant:
                return self.json(403, {"error": "Reporting scope unavailable"})
            try:
                return self.json(200, json_safe(attribution_report(read_token, expected_tenant)))
            except (AccessDenied, HTTPError):
                return self.json(400, {"error": "Invalid attribution request"})
        if path.path == "/reporting/advertising":
            params = parse_qs(path.query, keep_blank_values=True)
            try:
                read_token, expected_tenant = reporting_scope(self.headers, params)
            except AccessDenied:
                return self.json(403, {"error": "Reporting scope unavailable"})
            try:
                start = parse_date_param(params, "from", default=DAY)
                end = parse_date_param(params, "to", default=start)
                platform = params.get("platform", [""])[0]
                account = params.get("account", [""])[0]
                search = params.get("search", [""])[0]
                source_type = params.get("source_type", [""])[0]
                compare = params.get("compare", [""])[0] == "1"
                report = advertising_report(read_token, expected_tenant, start, end, platform, account, search, source_type, compare)
                if params.get("download", [""])[0] == "csv":
                    return self.send(
                        200,
                        advertising_report_csv(report),
                        "text/csv; charset=utf-8",
                        Content_Disposition=f'attachment; filename="marcom-advertising-{start}-to-{end}.csv"',
                    )
                return self.json(200, json_safe(report))
            except (ValueError, AccessDenied, HTTPError):
                return self.json(400, {"error": "Invalid advertising request"})
        if path.path == "/reporting/social":
            params = parse_qs(path.query, keep_blank_values=True)
            try:
                read_token, expected_tenant = reporting_scope(self.headers, params)
            except AccessDenied:
                return self.json(403, {"error": "Reporting scope unavailable"})
            try:
                platform = params.get("platform", [""])[0]
                start = parse_date_param(params, "from") if params.get("from", [""])[0] else ""
                end = parse_date_param(params, "to") if params.get("to", [""])[0] else ""
                return self.json(200, json_safe(social_report(read_token, expected_tenant, platform, start, end)))
            except (ValueError, AccessDenied, HTTPError):
                return self.json(400, {"error": "Invalid social request"})
        if path.path == "/reporting/sync-status":
            params = parse_qs(path.query, keep_blank_values=True)
            try:
                read_token, expected_tenant = reporting_scope(self.headers, params)
            except AccessDenied:
                return self.json(403, {"error": "Reporting scope unavailable"})
            try:
                return self.json(200, json_safe(sync_status_report(read_token, expected_tenant)))
            except (ValueError, AccessDenied, HTTPError):
                return self.json(400, {"error": "Invalid sync-status request"})
        if path.path == "/reporting/v5/coverage":
            params = parse_qs(path.query, keep_blank_values=True)
            try:
                read_token, expected_tenant = reporting_scope(self.headers, params)
            except AccessDenied:
                return self.json(403, {"error": "Reporting scope unavailable"})
            try:
                return self.json(200, json_safe(coverage_v5_report(read_token, expected_tenant)))
            except (ValueError, AccessDenied, HTTPError):
                return self.json(400, {"error": "Invalid V5 coverage request"})
        if path.path == "/reporting/v5/saved-reports":
            params = parse_qs(path.query, keep_blank_values=True)
            try:
                read_token, expected_tenant = reporting_scope(self.headers, params)
            except AccessDenied:
                return self.json(403, {"error": "Reporting scope unavailable"})
            try:
                kind = params.get("kind", [""])[0] or None
                return self.json(200, json_safe({"items": list_saved_reports(read_token, expected_tenant, kind)}))
            except (ValueError, AccessDenied, HTTPError):
                return self.json(400, {"error": "Invalid saved-reports request"})
        if path.path == "/reporting/v6/sources":
            params = parse_qs(path.query, keep_blank_values=True)
            try:
                read_token, expected_tenant = reporting_scope(self.headers, params)
            except AccessDenied:
                return self.json(403, {"error": "Reporting scope unavailable"})
            try:
                sources = fetch_paginated(
                    read_token, "v_business_data_sources",
                    "id,source_kind,template_code,name,spreadsheet_url,spreadsheet_id,auth_mode,sync_interval_minutes,status,last_synced_at,source_max_date,last_error,row_counts,metadata",
                    "template_code.asc", tenant_id=f"eq.{expected_tenant}",
                )
                checks = fetch_paginated(
                    read_token, "v_data_quality_checks",
                    "check_key,source_code,category,severity,title,detail,affected_count,status,detected_at",
                    "detected_at.desc", tenant_id=f"eq.{expected_tenant}",
                )
                tracking = fetch_paginated(
                    read_token, "v_ad_tracking_map",
                    "tracking_key,provider,account_id,campaign_id,adset_id,ad_id,ad_name,match_tier,confidence,status,product_code,market_code,marketer_code,creative_concept,campaign_purpose,updated_at",
                    "confidence.desc,updated_at.desc", tenant_id=f"eq.{expected_tenant}",
                )
                kpis = fetch_paginated(
                    read_token, "v_kpi_targets",
                    "*",
                    "updated_at.desc", tenant_id=f"eq.{expected_tenant}",
                )
                local_available = {k: (ROOT / v).is_file() for k, v in DEFAULT_LOCAL_WORKBOOKS.items()}
                mapping_cov = query_v6_mapping_coverage(read_token, expected_tenant)
                return self.json(200, json_safe({
                    "sources": sources,
                    "qualityChecks": checks[:40],
                    "trackingMap": tracking[:200],
                    "kpiTargets": kpis[:100],
                    "localWorkbooksAvailable": local_available,
                    "mappingCoverage": mapping_cov,
                }))
            except (ValueError, AccessDenied, HTTPError):
                return self.json(400, {"error": "Invalid V6 sources request"})
        if path.path == "/reporting/audit":
            expected_token = os.environ.get("MARCOM_REPORTING_TOKEN")
            read_token = os.environ.get("MARCOM_REPORTING_READ_TOKEN") or expected_token
            expected_tenant = os.environ.get("MARCOM_REPORTING_TENANT")
            supplied = self.headers.get("Authorization", "")
            params = parse_qs(path.query, keep_blank_values=True)
            if not expected_token or supplied != "Bearer " + expected_token or params.get("tenant", [""])[0] != expected_tenant:
                return self.json(403, {"error": "Reporting scope unavailable"})
            try:
                connection_id = str(UUID(params["connection"][0]))
                account = params["account"][0]
                day = parse_date_param(params, "day", default=DAY)
                return self.json(200, json_safe(audit_result(read_token, expected_tenant, connection_id, account, day)))
            except (KeyError, ValueError, AccessDenied, HTTPError):
                return self.json(400, {"error": "Invalid audit request"})
            except (OSError, RuntimeError, subprocess.TimeoutExpired):
                return self.json(502, {"error": "Marketing audit unavailable"})
        if path.path in ASSETS:
            file, mime = ASSETS[path.path]
            return self.send(200, file.read_bytes(), mime) if file.is_file() else self.send(404, "Asset unavailable")
        if path.path != "/":
            return self.send(404, "Page unavailable")
        params = parse_qs(path.query)
        download = params.get("download", [""])[0] == "csv"
        try:
            token = self.token()
            view = params.get("view", ["overview"])[0]
            if view not in PAGES or (download and view not in ("overview", "profitability")):
                return self.send(404, "Page unavailable")
            tenant = params.get("tenant", [None])[0]
            day = params.get("day", [None])[0]
            from_date = params.get("from", [None])[0]
            compare = params.get("compare", [""])[0] == "1"
            filters = {key: params.get(key, [""])[0] for key in ("platform", "account", "search", "sort", "page", "provider", "store")}
            result = dashboard_page(token, str(UUID(tenant)) if tenant else None, view,
                                    date.fromisoformat(day).isoformat() if day else None,
                                    date.fromisoformat(from_date).isoformat() if from_date else None,
                                    compare, filters, download=download)
            if download:
                return self.send(200, result, "text/csv; charset=utf-8",
                                 Content_Disposition='attachment; filename="marcom-report-summary.csv"')
            return self.send(200, result)
        except AccessDenied:
            if download or (self.session_id() in self.sessions and path.query):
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
        if not self.valid_host():
            return self.json(403, {"error": "Invalid origin"})
        path = urlsplit(self.path)
        if path.path == "/webhooks/shopee":
            try:
                raw_body = self.read_body(SHOPEE_WEBHOOK_MAX_BYTES)
                result = ingest_shopee_webhook(raw_body, self.headers.get("Authorization", ""))
                return self.json(200, result)
            except AccessDenied:
                return self.json(403, {"error": "Shopee webhook unauthorized"})
            except ValueError:
                return self.json(400, {"error": "Invalid Shopee webhook payload"})
            except HTTPError as exc:
                status = 409 if exc.code == 400 else 403 if exc.code in (401, 403) else 502
                exc.close()
                return self.json(status, {"error": "Shopee webhook persistence unavailable"})
            except (URLError, TimeoutError):
                return self.json(502, {"error": "Shopee webhook persistence unavailable"})
        if path.path == "/webhooks/zalo-oa":
            try:
                raw_body = self.read_body(ZALO_OA_WEBHOOK_MAX_BYTES)
                result = ingest_zalo_oa_webhook(raw_body, self.headers.get("X-ZEvent-Signature", ""))
                return self.json(200, result)
            except AccessDenied:
                return self.json(403, {"error": "Zalo OA webhook unauthorized"})
            except ValueError:
                return self.json(400, {"error": "Invalid Zalo OA webhook payload"})
            except HTTPError as exc:
                status = 409 if exc.code == 400 else 403 if exc.code in (401, 403) else 502
                exc.close()
                return self.json(status, {"error": "Zalo OA webhook persistence unavailable"})
            except (URLError, TimeoutError):
                return self.json(502, {"error": "Zalo OA webhook persistence unavailable"})
        if path.path == "/reporting/v5/ingest":
            origin = self.headers.get("Origin")
            if origin is not None and origin != "http://" + self.headers["Host"]:
                return self.json(403, {"error": "Invalid origin"})
            try:
                raw_body = self.read_body(16 * 1024 * 1024)
                payload = json.loads(raw_body.decode("utf-8"))
                if not isinstance(payload, dict):
                    raise ValueError("Invalid V5 ingest payload")
                tenant_value = str(UUID(str(payload.get("tenant", ""))))
                read_token, expected_tenant = reporting_scope(self.headers, {"tenant": [tenant_value]})
            except AccessDenied:
                return self.json(403, {"error": "Reporting scope unavailable"})
            except (ValueError, json.JSONDecodeError, UnicodeDecodeError):
                return self.json(400, {"error": "Invalid V5 ingest payload"})
            try:
                return self.json(200, json_safe(ingest_v5_ads_payload(read_token, expected_tenant, payload)))
            except (KeyError, ValueError) as exc:
                return self.json(400, {"error": f"Invalid V5 ingest parameters: {exc}"})
            except HTTPError as exc:
                err_body = exc.read().decode("utf-8", errors="replace")[:200]
                status = 403 if exc.code in (401, 403) else 400 if exc.code == 400 else 502
                exc.close()
                return self.json(status, {"error": f"V5 ingest database rejected request: {err_body}"})
            except (URLError, TimeoutError):
                return self.json(502, {"error": "V5 ingest database unavailable"})
        if path.path == "/reporting/v5/purge-connection":
            origin = self.headers.get("Origin")
            if origin is not None and origin != "http://" + self.headers["Host"]:
                return self.json(403, {"error": "Invalid origin"})
            try:
                raw_body = self.read_body(256 * 1024)
                payload = json.loads(raw_body.decode("utf-8"))
                if not isinstance(payload, dict):
                    raise ValueError("Invalid purge payload")
                tenant_value = str(UUID(str(payload.get("tenant", ""))))
                read_token, expected_tenant = reporting_scope(self.headers, {"tenant": [tenant_value]})
            except AccessDenied:
                return self.json(403, {"error": "Reporting scope unavailable"})
            except (ValueError, json.JSONDecodeError, UnicodeDecodeError):
                return self.json(400, {"error": "Invalid purge payload"})
            try:
                res_purge = purge_v5_connection_ads(read_token, expected_tenant, payload)
                invalidate_v6_cache()
                return self.json(200, json_safe(res_purge))
            except (KeyError, ValueError) as exc:
                return self.json(400, {"error": f"Invalid purge parameters: {exc}"})
            except HTTPError as exc:
                err_body = exc.read().decode("utf-8", errors="replace")[:200]
                status = 403 if exc.code in (401, 403) else 400 if exc.code == 400 else 502
                exc.close()
                return self.json(status, {"error": f"V5 purge database rejected request: {err_body}"})
            except (URLError, TimeoutError):
                return self.json(502, {"error": "V5 purge database unavailable"})
        if path.path == "/reporting/v5/query":
            origin = self.headers.get("Origin")
            if origin is not None and origin != "http://" + self.headers["Host"]:
                return self.json(403, {"error": "Invalid origin"})
            try:
                raw_body = self.read_body(1024 * 1024)
                payload = json.loads(raw_body.decode("utf-8"))
                if not isinstance(payload, dict):
                    raise ValueError("Invalid V5 query payload")
                tenant_value = str(UUID(str(payload.get("tenant", ""))))
                read_token, expected_tenant = reporting_scope(self.headers, {"tenant": [tenant_value]})
            except AccessDenied:
                return self.json(403, {"error": "Reporting scope unavailable"})
            except (ValueError, json.JSONDecodeError, UnicodeDecodeError):
                return self.json(400, {"error": "Invalid V5 query payload"})
            try:
                res_v5 = query_ads_workspace(read_token, expected_tenant, payload)
                return self.json(200, json_safe(res_v5))
            except (KeyError, ValueError) as exc:
                return self.json(400, {"error": f"Invalid V5 query parameters: {exc}"})
            except HTTPError as exc:
                err_body = exc.read().decode("utf-8", errors="replace")[:200]
                status = 403 if exc.code in (401, 403) else 400 if exc.code == 400 else 502
                exc.close()
                return self.json(status, {"error": f"V5 query database error: {err_body}"})
            except (URLError, TimeoutError):
                return self.json(502, {"error": "V5 query database unavailable"})
        if path.path == "/reporting/v5/export":
            origin = self.headers.get("Origin")
            if origin is not None and origin != "http://" + self.headers["Host"]:
                return self.json(403, {"error": "Invalid origin"})
            try:
                raw_body = self.read_body(1024 * 1024)
                payload = json.loads(raw_body.decode("utf-8"))
                if not isinstance(payload, dict):
                    raise ValueError("Invalid V5 export payload")
                tenant_value = str(UUID(str(payload.get("tenant", ""))))
                read_token, expected_tenant = reporting_scope(self.headers, {"tenant": [tenant_value]})
            except AccessDenied:
                return self.json(403, {"error": "Reporting scope unavailable"})
            except (ValueError, json.JSONDecodeError, UnicodeDecodeError):
                return self.json(400, {"error": "Invalid V5 export payload"})
            try:
                export_format = str(payload.get("format") or "csv").lower()
                columns = payload.get("columns") if isinstance(payload.get("columns"), list) else None
                title = str(payload.get("title") or "MarCom OS Ads Report")[:120]
                query_payload = dict(payload)
                query_payload["exportAll"] = payload.get("exportAll") is not False
                report = query_ads_workspace(read_token, expected_tenant, query_payload)
                dr = report.get("dateRange") or {}
                slug = f"marcom-ads-{report.get('entityLevel', 'report')}-{dr.get('from', 'start')}-to-{dr.get('to', 'end')}"
                if export_format == "xlsx":
                    data = export_v5_xlsx(report, columns=columns, report_title=title)
                    return self.send(
                        200,
                        data,
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        Content_Disposition=f'attachment; filename="{slug}.xlsx"',
                    )
                data = export_v5_csv(report, columns=columns)
                return self.send(
                    200,
                    data,
                    "text/csv; charset=utf-8",
                    Content_Disposition=f'attachment; filename="{slug}.csv"',
                )
            except (KeyError, ValueError) as exc:
                return self.json(400, {"error": f"Invalid V5 export parameters: {exc}"})
            except (HTTPError, URLError, TimeoutError):
                return self.json(502, {"error": "V5 export backend unavailable"})
        if path.path == "/reporting/v5/saved-reports":
            origin = self.headers.get("Origin")
            if origin is not None and origin != "http://" + self.headers["Host"]:
                return self.json(403, {"error": "Invalid origin"})
            try:
                raw_body = self.read_body(256 * 1024)
                payload = json.loads(raw_body.decode("utf-8"))
                if not isinstance(payload, dict):
                    raise ValueError("Invalid saved report payload")
                tenant_value = str(UUID(str(payload.get("tenant", ""))))
                read_token, expected_tenant = reporting_scope(self.headers, {"tenant": [tenant_value]})
            except AccessDenied:
                return self.json(403, {"error": "Reporting scope unavailable"})
            except (ValueError, json.JSONDecodeError, UnicodeDecodeError):
                return self.json(400, {"error": "Invalid saved report payload"})
            try:
                if payload.get("action") == "delete":
                    return self.json(200, json_safe(delete_saved_report(read_token, expected_tenant, str(payload.get("id", "")))))
                return self.json(200, json_safe(save_report_config(read_token, expected_tenant, payload)))
            except (KeyError, ValueError) as exc:
                return self.json(400, {"error": f"Invalid saved report request: {exc}"})
            except HTTPError as exc:
                status = 403 if exc.code in (401, 403) else 400 if exc.code == 400 else 502
                exc.close()
                return self.json(status, {"error": "Saved report database rejected request"})
            except (URLError, TimeoutError):
                return self.json(502, {"error": "Saved report database unavailable"})
        if path.path == "/reporting/v6/sync-sheets":
            origin = self.headers.get("Origin")
            if origin is not None and origin != "http://" + self.headers["Host"]:
                return self.json(403, {"error": "Invalid origin"})
            try:
                raw_body = self.read_body(32 * 1024 * 1024)
                payload = json.loads(raw_body.decode("utf-8"))
                if not isinstance(payload, dict):
                    raise ValueError("Invalid V6 sync payload")
                tenant_value = str(UUID(str(payload.get("tenant", ""))))
                read_token, expected_tenant = reporting_scope(self.headers, {"tenant": [tenant_value]})
            except AccessDenied:
                return self.json(403, {"error": "Reporting scope unavailable"})
            except (ValueError, json.JSONDecodeError, UnicodeDecodeError):
                return self.json(400, {"error": "Invalid V6 sync payload"})
            try:
                template_code = str(payload.get("templateCode") or "")
                mode = str(payload.get("mode") or "local_xlsx")
                local_path = (ROOT / DEFAULT_LOCAL_WORKBOOKS[template_code]) if (mode == "local_xlsx" and template_code in DEFAULT_LOCAL_WORKBOOKS) else None
                res = sync_v6_business_source(
                    read_token,
                    expected_tenant,
                    template_code=template_code,
                    source_kind="xlsx_local" if mode == "local_xlsx" else "google_sheets",
                    name=str(payload.get("name") or template_code),
                    sheets_data=payload.get("sheetsData") if mode == "google_sheets" else None,
                    local_xlsx_path=local_path,
                    spreadsheet_url=payload.get("spreadsheetUrl"),
                    spreadsheet_id=payload.get("spreadsheetId"),
                    auth_mode="local_file" if mode == "local_xlsx" else str(payload.get("authMode") or "service_account"),
                    sync_interval_minutes=int(payload.get("syncIntervalMinutes") or 5),
                    min_date_cutoff=payload.get("minDateCutoff") if "minDateCutoff" in payload else "2026-09-01",
                )
                invalidate_v6_cache(expected_tenant, soft=True)
                return self.json(200, json_safe(res))
            except (KeyError, ValueError) as exc:
                return self.json(400, {"error": f"Invalid V6 sync parameters: {exc}"})
            except HTTPError as exc:
                err_body = exc.read().decode("utf-8", errors="replace")[:200]
                status = 403 if exc.code in (401, 403) else 400 if exc.code == 400 else 502
                exc.close()
                return self.json(status, {"error": f"V6 sync database error: {err_body}"})
            except (URLError, TimeoutError):
                return self.json(502, {"error": "V6 sync database unavailable"})
        if path.path in (
            "/reporting/v6/overview", "/reporting/v6/bi", "/reporting/v6/bi-export",
            "/reporting/v6/mapping-coverage", "/reporting/v6/optimization", "/reporting/v6/rules-evaluate",
            "/reporting/v6/action-preview", "/reporting/v6/backtest", "/reporting/v6/agent", "/reporting/v6/manage",
            "/reporting/v7/diagnosis", "/reporting/v7/budget-plan", "/reporting/v7/briefing", "/reporting/v7/evaluate-actions",
        ):
            origin = self.headers.get("Origin")
            if origin is not None and origin != "http://" + self.headers["Host"]:
                return self.json(403, {"error": "Invalid origin"})
            try:
                raw_body = self.read_body(1024 * 1024)
                payload = json.loads(raw_body.decode("utf-8"))
                if not isinstance(payload, dict):
                    raise ValueError("Invalid V6 payload")
                tenant_value = str(UUID(str(payload.get("tenant", ""))))
                read_token, expected_tenant = reporting_scope(self.headers, {"tenant": [tenant_value]})
            except AccessDenied:
                return self.json(403, {"error": "Reporting scope unavailable"})
            except (ValueError, json.JSONDecodeError, UnicodeDecodeError):
                return self.json(400, {"error": "Invalid V6 payload"})
            try:
                if path.path == "/reporting/v6/overview":
                    return self.json(200, json_safe(query_v6_overview(read_token, expected_tenant, payload)))
                if path.path == "/reporting/v6/bi":
                    return self.json(200, json_safe(query_v6_bi(read_token, expected_tenant, payload)))
                if path.path == "/reporting/v6/bi-export":
                    rep = query_v6_bi(read_token, expected_tenant, payload)
                    fmt = "xlsx" if str(payload.get("format") or "csv").lower() == "xlsx" else "csv"
                    blob, ctype, fname = export_v6_bi_report(rep, fmt)
                    return self.send(200, blob, ctype, Content_Disposition=f'attachment; filename="{fname}"')
                if path.path == "/reporting/v6/mapping-coverage":
                    return self.json(200, json_safe(query_v6_mapping_coverage(read_token, expected_tenant, payload)))
                if path.path == "/reporting/v6/optimization":
                    return self.json(200, json_safe(evaluate_v6_alerts_and_rules(read_token, expected_tenant, payload)))
                if path.path == "/reporting/v6/rules-evaluate":
                    return self.json(200, json_safe(evaluate_scheduled_v6_rules(read_token, expected_tenant)))
                if path.path == "/reporting/v6/action-preview":
                    return self.json(200, json_safe(preview_v6_ad_action(read_token, expected_tenant, payload)))
                if path.path == "/reporting/v6/backtest":
                    return self.json(200, json_safe(backtest_v6_rule(read_token, expected_tenant, payload)))
                if path.path == "/reporting/v6/agent":
                    return self.json(200, json_safe(run_v6_ai_agent_query(read_token, expected_tenant, payload)))
                if path.path == "/reporting/v7/diagnosis":
                    return self.json(200, json_safe(build_v7_optimization_diagnosis(read_token, expected_tenant, payload)))
                if path.path == "/reporting/v7/budget-plan":
                    if payload.get("action") == "save":
                        saved = supabase_request("rpc/upsert_v7_budget_plan", read_token, {"p_tenant_id": expected_tenant, "p_item": payload.get("item") or {}})
                        return self.json(200, json_safe(saved))
                    return self.json(200, json_safe(build_v7_budget_scenarios(read_token, expected_tenant, payload)))
                if path.path == "/reporting/v7/briefing":
                    if payload.get("action") == "list":
                        briefs = fetch_paginated(
                            read_token, "v_ai_briefings",
                            "id,briefing_date,briefing_kind,llm_mode,model,title,summary_md,highlights,data_readiness,created_at",
                            "briefing_date.desc", tenant_id=f"eq.{expected_tenant}",
                        )
                        return self.json(200, json_safe({"briefings": briefs[:14]}))
                    return self.json(200, json_safe(generate_v7_proactive_briefing(read_token, expected_tenant, kind=str(payload.get("kind") or "daily"))))
                if path.path == "/reporting/v7/evaluate-actions":
                    return self.json(200, json_safe(evaluate_post_action_outcomes(read_token, expected_tenant)))
                # /reporting/v6/manage -> Tracking Map, KPI Targets, Rules, Recommendations, Actions
                kind = str(payload.get("kind") or "")
                action = str(payload.get("action") or "upsert")
                item = payload.get("item") or {}
                if kind == "tracking_map":
                    out = supabase_request("rpc/upsert_v6_tracking_map", read_token, {"p_tenant_id": expected_tenant, "p_item": item})
                    invalidate_v6_cache(expected_tenant)
                    return self.json(200, json_safe(out))
                if kind == "kpi":
                    if "warning_max" in item and action != "delete":
                        try:
                            fetch_paginated(read_token, "v_kpi_targets", "warning_max", tenant_id=f"eq.{expected_tenant}")
                        except HTTPError as error:
                            if error.code == 400:
                                error.close()
                                return self.json(503, {"error": "Kho dữ liệu chưa hỗ trợ lưu dải ngưỡng KPI."})
                            raise
                    out = supabase_request("rpc/manage_v6_kpi_target", read_token, {"p_tenant_id": expected_tenant, "p_action": action, "p_item": item})
                    invalidate_v6_cache(expected_tenant)
                    return self.json(200, json_safe(out))
                if kind in ("rule", "recommendation", "action"):
                    out = supabase_request("rpc/manage_v6_optimization", read_token, {"p_tenant_id": expected_tenant, "p_kind": kind, "p_action": action, "p_item": item})
                    invalidate_v6_cache(expected_tenant)
                    return self.json(200, json_safe(out))
                raise ValueError(f"Unsupported V6 manage kind: {kind}")
            except (KeyError, ValueError) as exc:
                return self.json(400, {"error": f"Invalid V6 request: {exc}"})
            except HTTPError as exc:
                err_body = exc.read().decode("utf-8", errors="replace")[:200]
                status = 403 if exc.code in (401, 403) else 400 if exc.code == 400 else 502
                exc.close()
                return self.json(status, {"error": f"V6 database error: {err_body}"})
            except (URLError, TimeoutError):
                return self.json(502, {"error": "V6 database unavailable"})
        if path.path == "/reporting/live-ingest":
            origin = self.headers.get("Origin")
            if origin is not None and origin != "http://" + self.headers["Host"]:
                return self.json(403, {"error": "Invalid origin"})
            try:
                raw_body = self.read_body(8 * 1024 * 1024)
                payload = json.loads(raw_body.decode("utf-8"))
                if not isinstance(payload, dict):
                    raise ValueError("Invalid live ingest payload")
                tenant_value = str(UUID(str(payload.get("tenant", ""))))
                read_token, expected_tenant = reporting_scope(self.headers, {"tenant": [tenant_value]})
            except AccessDenied:
                return self.json(403, {"error": "Reporting scope unavailable"})
            except (ValueError, json.JSONDecodeError, UnicodeDecodeError):
                return self.json(400, {"error": "Invalid live ingest payload"})
            try:
                result = ingest_live_mcp_payload(read_token, expected_tenant, payload)
                return self.json(200, json_safe(result))
            except (KeyError, ValueError):
                return self.json(400, {"error": "Invalid live ingest parameters"})
            except HTTPError as exc:
                err_body = exc.read().decode("utf-8", errors="replace")[:200]
                status = 403 if exc.code in (401, 403) else 400 if exc.code == 400 else 502
                exc.close()
                return self.json(status, {"error": f"Live ingest database rejected request: {err_body}"})
            except (URLError, TimeoutError):
                return self.json(502, {"error": "Live ingest database unavailable"})
        if path.path == "/reporting/provider-action":
            origin = self.headers.get("Origin")
            if origin is not None and origin != "http://" + self.headers["Host"]:
                return self.json(403, {"error": "Invalid origin"})
            try:
                raw_body = self.read_body(8192)
                payload = json.loads(raw_body.decode("utf-8"))
                if not isinstance(payload, dict):
                    raise ValueError("Invalid provider action payload")
                tenant_value = str(UUID(str(payload.get("tenant", ""))))
                read_token, expected_tenant = reporting_scope(self.headers, {"tenant": [tenant_value]})
            except AccessDenied:
                return self.json(403, {"error": "Reporting scope unavailable"})
            except (ValueError, json.JSONDecodeError, UnicodeDecodeError):
                return self.json(400, {"error": "Invalid provider action payload"})
            try:
                result = execute_reporting_provider_action(read_token, expected_tenant, payload)
                return self.json(200, json_safe(result))
            except AccessDenied:
                return self.json(403, {"error": "Provider operation unavailable"})
            except (KeyError, ValueError):
                return self.json(400, {"error": "Invalid provider action request"})
            except subprocess.TimeoutExpired:
                return self.json(504, {"error": "Provider operation timed out"})
            except HTTPError as exc:
                status = 403 if exc.code in (401, 403) else 502
                exc.close()
                return self.json(status, {"error": "Provider operation unavailable"})
            except RuntimeError as exc:
                detail = str(exc)
                allowed_errors = {
                    "Provider operation unavailable",
                    "Provider operation failed",
                    "Provider operation failed (auth)",
                    "Provider operation failed (rate_limit)",
                    "Provider operation failed (schema)",
                    "Provider operation failed (transient)",
                    "Provider operation failed (validation)",
                    "Provider operation failed (provider)",
                }
                return self.json(502, {"error": detail if detail in allowed_errors else "Provider operation failed"})
            except (URLError, OSError):
                return self.json(502, {"error": "Provider operation failed"})
        if path.path == "/attribution/events":
            origin = self.headers.get("Origin")
            if origin is not None and origin != "http://" + self.headers["Host"]:
                return self.json(403, {"error": "Invalid origin"})
            expected_token = os.environ.get("MARCOM_ATTRIBUTION_TOKEN")
            read_token = os.environ.get("MARCOM_ATTRIBUTION_READ_TOKEN") or expected_token
            expected_tenant = os.environ.get("MARCOM_ATTRIBUTION_TENANT")
            supplied = self.headers.get("Authorization", "")
            if not expected_token or not hmac.compare_digest(supplied, "Bearer " + expected_token):
                return self.json(403, {"error": "Attribution ingestion unavailable"})
            try:
                payload = json.loads(self.read_body(2 * 1024 * 1024).decode("utf-8"))
                tenant = str(UUID(payload["tenant"]))
                connection = str(UUID(payload["connection"]))
                if tenant != expected_tenant or not isinstance(payload["events"], list):
                    raise ValueError("Invalid attribution scope")
                changed = supabase_request("rpc/ingest_attribution_events", read_token,
                                           {"p_connection_id": connection, "p_events": payload["events"]})
                return self.json(200, {"changed": changed, "tenant": tenant, "connection": connection})
            except (KeyError, TypeError, ValueError, json.JSONDecodeError):
                return self.json(400, {"error": "Invalid attribution event batch"})
            except HTTPError as exc:
                status = 403 if exc.code in (401, 403) else 502
                exc.close()
                return self.json(status, {"error": "Attribution event persistence unavailable"})
        if self.headers.get("Origin") != "http://" + self.headers["Host"]:
            return self.json(403, {"error": "Invalid origin"})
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
                form = parse_qs(self.read_body(4096).decode(), keep_blank_values=True)
                tenant = str(UUID(form["tenant"][0]))
                connection_id = str(UUID(form["connection"][0]))
                asset_id = form["asset"][0]
                operation = form["operation"][0]
                day = form.get("day", [""])[0]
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
                if operation in ("performance", "campaign_performance"):
                    result["rows"] = [ad_metrics(row | {"platform_conversions": row["platformConversions"],
                                                        "platform_value": row["platformValue"]})
                                      for row in result["rows"]]
                    for row in result["rows"]:
                        del row["platform_conversions"], row["platform_value"]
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
            except RuntimeError as exc:
                detail = str(exc)
                allowed_errors = {
                    "Provider operation unavailable",
                    "Provider operation failed",
                    "Provider operation failed (auth)",
                    "Provider operation failed (permission)",
                    "Provider operation failed (rate_limit)",
                    "Provider operation failed (schema)",
                    "Provider operation failed (transient)",
                    "Provider operation failed (validation)",
                }
                return self.json(502, {"error": detail if detail in allowed_errors else "Provider read or sync failed"})
            except OSError:
                return self.json(502, {"error": "Provider read or sync failed"})
        if path.path == "/marketing-audit":
            try:
                token = self.token()
                form = parse_qs(self.read_body(4096).decode(), keep_blank_values=True)
                tenant = str(UUID(form["tenant"][0]))
                end = parse_date_param(form, "day", default=DAY)
                start = parse_date_param(form, "from", default=end)
                org, role = context(token, tenant)
                if role not in ("operator", "admin"):
                    raise AccessDenied()
                if not 0 <= (date.fromisoformat(end) - date.fromisoformat(start)).days < 31:
                    raise ValueError("Invalid audit range")
                connection_id = str(UUID(form["connection"][0]))
                snapshot = audit_snapshot(token, "eq." + org["id"], connection_id, form["account"][0], start, end)
                runner_root = os.environ.get("MARCOM_CLAUDE_ADS_ROOT")
                runner = os.environ.get("MARCOM_CLAUDE_ADS_PYTHON") if runner_root else None
                if runner and not Path(runner).is_absolute():
                    raise RuntimeError("Audit runner is not configured")
                child_env = {key: value for key, value in os.environ.items()
                             if key.upper() in ("SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR")}
                if runner:
                    child_env["MARCOM_CLAUDE_ADS_ROOT"] = runner_root
                result = subprocess.run([runner or sys.executable, "-I", "-B", str(ROOT / "scripts" / "marketing_audit.py")],
                                        input=json.dumps(snapshot), text=True, encoding="utf-8", env=child_env,
                                        capture_output=True, timeout=20)
                if result.returncode:
                    return self.json(502, {"error": "Marketing audit failed"})
                return self.json(200, json.loads(result.stdout))
            except AccessDenied:
                return self.json(403, {"error": "Marketing audit requires an authorized operator or admin"})
            except (KeyError, ValueError):
                return self.json(400, {"error": "Invalid audit range"})
            except subprocess.TimeoutExpired:
                return self.json(504, {"error": "Marketing audit timed out"})
            except HTTPError as exc:
                status = 403 if exc.code in (401, 403) else 502
                exc.close()
                return self.json(status, {"error": "Audit data unavailable"})
            except (OSError, RuntimeError):
                return self.json(502, {"error": "Marketing audit unavailable"})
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
