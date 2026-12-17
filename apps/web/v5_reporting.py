"""Unified V5.0 Meta & TikTok Ads Intelligence query, aggregation, coverage, and export engine."""

from __future__ import annotations

import csv
import io
import json
import math
import zipfile
from collections import defaultdict
from datetime import date, datetime, timezone
from decimal import Decimal
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from uuid import UUID
from xml.sax.saxutils import escape as xml_escape

from csv_import import supabase_request
from v81_kpi import KPI_BANDS, KPI_COLORS, KPI_STATUS_LABELS

VALID_PLATFORMS = ("meta", "tiktok")
VALID_ENTITY_LEVELS = ("account", "campaign", "adset", "ad", "creative")
VALID_GROUP_BY = (
    "entity",
    "date",
    "week",
    "month",
    "platform",
    "account",
    "placement",
    "age",
    "gender",
    "country",
    "device",
)
PROVIDER_BREAKDOWNS = ("placement", "age", "gender", "country", "device")

CORE_ADDITIVE_FIELDS = (
    "spend",
    "impressions",
    "clicks",
    "link_clicks",
    "outbound_clicks",
    "landing_page_views",
    "conversions",
    "conversion_value",
    "leads",
    "purchases",
    "video_views",
    "thruplay",
    "engagements",
    "messages_started",
)

EXTRA_ADDITIVE_FIELDS = (
    "video_views_2s",
    "video_views_3s",
    "video_views_6s",
    "video_p25",
    "video_p50",
    "video_p75",
    "video_p100",
    "likes",
    "comments",
    "shares",
    "saves",
    "follows",
    "profile_visits",
    "add_to_cart",
    "initiate_checkout",
)

ALL_ADDITIVE_FIELDS = CORE_ADDITIVE_FIELDS + EXTRA_ADDITIVE_FIELDS

RATIO_FIELDS = (
    "cpm",
    "ctr",
    "link_ctr",
    "cpc",
    "cost_per_lpv",
    "cpa",
    "cvr",
    "roas",
    "aov",
    "cpl",
    "cost_per_message",
    "hook_rate",
    "hold_rate",
    "video_completion_rate",
)

DELIVERY_FIELDS = ("reach", "reach_daily_sum", "frequency", "avg_watch_time")

COLUMN_LABELS = {
    "provider": "Platform",
    "account_id": "Account ID",
    "account_name": "Account",
    "entity_id": "Entity ID",
    "name": "Name",
    "status": "Status",
    "effective_status": "Effective Status",
    "parent_campaign_name": "Campaign",
    "parent_adset_name": "Ad Set / Ad Group",
    "objective": "Objective",
    "ad_format": "Format",
    "creative_title": "Creative Title",
    "creative_cta": "CTA",
    "currency": "Currency",
    "report_date": "Date",
    "breakdown_value": "Breakdown",
    "spend": "Chi tiêu",
    "impressions": "Impressions",
    "reach": "C1 (Reach)",
    "frequency": "Frequency",
    "cpm": "CPM",
    "clicks": "C2 (Click)",
    "link_clicks": "Link Clicks",
    "outbound_clicks": "Outbound Clicks",
    "landing_page_views": "Landing Page Views",
    "ctr": "CTR",
    "link_ctr": "Link CTR",
    "cpc": "CPC",
    "cost_per_lpv": "Cost / LPV",
    "conversions": "Conversions",
    "purchases": "Purchases",
    "cpa": "CPA",
    "cvr": "CVR",
    "conversion_value": "Platform Conv. Value",
    "roas": "Platform ROAS",
    "aov": "Platform AOV",
    "video_views": "Video Views",
    "video_views_2s": "2s Video Views",
    "video_views_3s": "3s Video Views",
    "video_views_6s": "6s Video Views",
    "thruplay": "ThruPlay",
    "video_p25": "Video 25%",
    "video_p50": "Video 50%",
    "video_p75": "Video 75%",
    "video_p100": "Video 100%",
    "hook_rate": "Hook Rate",
    "hold_rate": "Hold Rate",
    "video_completion_rate": "Completion Rate",
    "avg_watch_time": "Avg Watch Time (s)",
    "engagements": "Engagements",
    "likes": "Likes / Reactions",
    "comments": "Comments",
    "shares": "Shares",
    "saves": "Saves",
    "follows": "Follows",
    "profile_visits": "Profile Visits",
    "leads": "Leads",
    "cpl": "CPL",
    "messages_started": "Messages Started",
    "cost_per_message": "Cost / Message",
    "add_to_cart": "Add to Cart",
    "initiate_checkout": "Initiate Checkout",
    "associated_ads_count": "Ads Using Creative",
    "pl_pct": "PL (%)",
    "cost_per_c2b": "Giá C2B (VND)",
    "cost_per_c3": "Giá C3 (VND)",
}


def _to_float(val):
    if val is None or val == "":
        return None
    if isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return float(val) if math.isfinite(val) else None
    if isinstance(val, Decimal):
        return float(val)
    try:
        num = float(str(val).strip())
        return num if math.isfinite(num) else None
    except (ValueError, TypeError):
        return None


def _safe_div(num, den, scale=1.0):
    if num is None or den is None or den <= 0:
        return None
    return (num / den) * scale


def _parse_iso_date(raw: str | None, fallback: str | None = None) -> str:
    candidate = (raw or "").strip() or (fallback or "")
    if not candidate:
        raise ValueError("Missing ISO date")
    return date.fromisoformat(candidate).isoformat()


def fetch_paginated(token: str, view: str, select: str, order: str | None = None, **filters) -> list[dict]:
    """Fetches all rows from a PostgREST view using keyset pagination when possible, falling back to offset."""
    rows: list[dict] = []
    page_size = 25000
    offset = 0
    max_pages = 200  # supports up to 200,000 rows even when PostgREST db-max-rows=1000

    # Keyset pagination avoids O(N^2) OFFSET scans and PostgreSQL statement_timeout (57014) on 70k+ row tables
    keyset_col: str | None = None
    if order and "," not in order:
        parts = order.strip().split(".")
        col = parts[0].strip()
        direction = parts[1].strip().lower() if len(parts) > 1 else "asc"
        selected_cols = {c.strip() for c in select.split(",")}
        if direction == "asc" and col in ("contact_key", "tx_key", "tracking_key") and col in selected_cols and col not in filters:
            keyset_col = col

    last_cursor: str | None = None
    effective_page_size = 5000 if keyset_col else page_size
    for _ in range(max_pages):
        query_items = [("select", select)]
        if order:
            query_items.append(("order", order))
        for k, v in filters.items():
            if v is None:
                continue
            if isinstance(v, (list, tuple)):
                for item in v:
                    query_items.append((k, item))
            else:
                query_items.append((k, v))
        if keyset_col and last_cursor is not None:
            query_items.append((keyset_col, f"gt.{last_cursor}"))
            query_items.append(("limit", str(effective_page_size)))
        else:
            query_items.append(("limit", str(effective_page_size)))
            query_items.append(("offset", str(offset)))
        chunk = supabase_request(view + "?" + urlencode(query_items), token)
        if not isinstance(chunk, list) or not chunk:
            break
        rows.extend(chunk)
        # If server returned fewer than effective_page_size AND not an exact 1000-row PostgREST cap, we reached the end
        if len(chunk) < effective_page_size and len(chunk) != 1000:
            break
        if keyset_col:
            next_cursor = chunk[-1].get(keyset_col)
            if next_cursor is None or str(next_cursor) == last_cursor:
                break
            last_cursor = str(next_cursor)
        else:
            offset += len(chunk)
    return rows


def _new_bucket() -> dict:
    return {
        "row_count": 0,
        "dates": set(),
        "currencies": set(),
        "sums": {k: None for k in ALL_ADDITIVE_FIELDS},
        "reach_sum": None,
        "reach_incomplete": False,
        "single_frequency": None,
        "single_avg_watch_time": None,
    }


def _accumulate(bucket: dict, row: dict, *, rolled_up: bool = False):
    bucket["row_count"] += 1
    d = row.get("report_date") or row.get("source_date")
    if d:
        bucket["dates"].add(str(d))
    curr = row.get("currency")
    if curr:
        bucket["currencies"].add(str(curr).upper())

    extra = row.get("extra_metrics") or {}
    if not isinstance(extra, dict):
        extra = {}

    for field in CORE_ADDITIVE_FIELDS:
        val = _to_float(row.get(field))
        if val is not None:
            bucket["sums"][field] = (bucket["sums"][field] or 0.0) + val

    for field in EXTRA_ADDITIVE_FIELDS:
        val = _to_float(extra.get(field))
        if val is not None:
            bucket["sums"][field] = (bucket["sums"][field] or 0.0) + val

    reach = _to_float(row.get("reach"))
    impressions = _to_float(row.get("impressions"))
    if reach is not None:
        bucket["reach_sum"] = (bucket["reach_sum"] or 0.0) + reach
    elif rolled_up:
        bucket["reach_incomplete"] |= bool(row.get("_reach_incomplete"))
    elif impressions is None or impressions > 0:
        bucket["reach_incomplete"] = True

    if bucket["row_count"] == 1:
        frequency = _to_float(row.get("frequency"))
        if frequency is None and not rolled_up:
            frequency = _safe_div(impressions, reach)
        bucket["single_frequency"] = frequency
        bucket["single_avg_watch_time"] = _to_float(extra.get("avg_watch_time"))
    else:
        bucket["single_frequency"] = None
        bucket["single_avg_watch_time"] = None


def finalize_metrics(bucket: dict) -> dict:
    """Computes final metrics dict from an accumulator bucket with exact ratio recomputation."""
    s = bucket["sums"]
    out: dict[str, float | int | str | None] = {}
    for field in ALL_ADDITIVE_FIELDS:
        out[field] = s[field]

    out["reach"] = None if bucket["reach_incomplete"] else bucket["reach_sum"]
    # Compatibility for callers and reports saved before the column was unified.
    out["reach_daily_sum"] = out["reach"]
    out["frequency"] = bucket["single_frequency"]
    out["avg_watch_time"] = bucket["single_avg_watch_time"]

    # Ratios recomputed strictly from summed numerators / denominators
    spend = out["spend"]
    impr = out["impressions"]
    clicks = out["clicks"]
    link_clicks = out["link_clicks"]
    lpv = out["landing_page_views"]
    conv = out["conversions"]
    purchases = out["purchases"]
    conv_val = out["conversion_value"]
    leads = out["leads"]
    messages = out["messages_started"]
    v2s = out["video_views_2s"]
    v3s = out["video_views_3s"]
    v6s = out["video_views_6s"]
    thruplay = out["thruplay"]
    vviews = out["video_views"]
    vp100 = out["video_p100"]

    out["cpm"] = _safe_div(spend, impr, 1000.0)
    out["ctr"] = _safe_div(clicks, impr, 1.0)
    out["link_ctr"] = _safe_div(link_clicks, impr, 1.0)
    out["cpc"] = _safe_div(spend, clicks, 1.0)
    out["cost_per_lpv"] = _safe_div(spend, lpv, 1.0)
    out["cpa"] = _safe_div(spend, conv, 1.0)
    out["cvr"] = _safe_div(conv, clicks, 1.0)
    out["roas"] = _safe_div(conv_val, spend, 1.0)
    aov_den = purchases if (purchases is not None and purchases > 0) else conv
    out["aov"] = _safe_div(conv_val, aov_den, 1.0)
    out["cpl"] = _safe_div(spend, leads, 1.0)
    out["cost_per_message"] = _safe_div(spend, messages, 1.0)

    hook_num = v3s if v3s is not None else v2s
    out["hook_rate"] = _safe_div(hook_num, impr, 1.0)
    hold_num = thruplay if thruplay is not None else v6s
    hold_den = hook_num if (hook_num is not None and hook_num > 0) else vviews
    out["hold_rate"] = _safe_div(hold_num, hold_den, 1.0)
    out["video_completion_rate"] = _safe_div(vp100, impr, 1.0)

    currencies = sorted(bucket["currencies"])
    out["currency"] = currencies[0] if len(currencies) == 1 else ("MIXED" if len(currencies) > 1 else "VND")
    out["currencies"] = currencies
    if len(currencies) > 1 or "MIXED" in currencies:
        for key in ("spend", "conversion_value", "cpm", "cpc", "cost_per_lpv", "cpa", "roas", "aov", "cpl", "cost_per_message"):
            out[key] = None
    return out


def compute_deltas(current: dict, previous: dict | None) -> dict:
    if not previous:
        return {}
    deltas = {}
    for k in ALL_ADDITIVE_FIELDS + RATIO_FIELDS + DELIVERY_FIELDS:
        c = _to_float(current.get(k))
        p = _to_float(previous.get(k))
        if c is None or p is None:
            deltas[k] = {"current": c, "previous": p, "delta": None, "deltaPct": None}
        else:
            diff = c - p
            pct = (diff / p) if p != 0 else None
            deltas[k] = {"current": c, "previous": p, "delta": diff, "deltaPct": pct}
    return deltas


def _week_bucket(iso_day: str) -> str:
    dt = date.fromisoformat(iso_day)
    iso_year, iso_week, _ = dt.isocalendar()
    return f"{iso_year}-W{iso_week:02d}"


def _month_bucket(iso_day: str) -> str:
    return iso_day[:7]


def _matches_condition(row: dict, cond: dict) -> bool:
    field = str(cond.get("field") or "").strip()
    op = str(cond.get("operator") or "eq").strip().lower()
    target = cond.get("value")
    val = row.get(field)

    if op == "is_null":
        return val is None
    if op == "is_empty":
        return val is None or str(val).strip() == ""
    if op == "is_not_empty":
        return val is not None and str(val).strip() != ""

    # Percentage display normalization: if user filters ctr > 2 (meaning 2%), handle fractional vs % cleanly only if field is numeric
    num_val = _to_float(val)
    if op in ("gt", "gte", "lt", "lte", "between"):
        if num_val is None:
            return False
        if field in ("ctr", "link_ctr", "cvr", "hook_rate", "hold_rate", "video_completion_rate"):
            num_val = num_val * 100.0
        if op == "between":
            if not isinstance(target, (list, tuple)) or len(target) != 2:
                return True
            lo = _to_float(target[0])
            hi = _to_float(target[1])
            if lo is None or hi is None:
                return True
            return lo <= num_val <= hi
        t_num = _to_float(target)
        if t_num is None:
            return True
        if op == "gt":
            return num_val > t_num
        if op == "gte":
            return num_val >= t_num
        if op == "lt":
            return num_val < t_num
        if op == "lte":
            return num_val <= t_num

    if op in ("in", "not_in"):
        if isinstance(target, str):
            items = [x.strip().lower() for x in target.split(",") if x.strip()]
        elif isinstance(target, list):
            items = [str(x).strip().lower() for x in target if str(x).strip()]
        else:
            items = []
        s_val = "" if val is None else str(val).strip().lower()
        found = s_val in items
        return found if op == "in" else not found

    s_val = "" if val is None else str(val).lower()
    s_target = "" if target is None else str(target).strip().lower()

    if op == "contains":
        return s_target in s_val
    if op == "not_contains":
        return s_target not in s_val
    if op == "starts_with":
        return s_val.startswith(s_target)
    if op == "eq":
        if num_val is not None and _to_float(target) is not None:
            cmp_val = num_val * 100.0 if field in ("ctr", "link_ctr", "cvr", "hook_rate", "hold_rate", "video_completion_rate") else num_val
            return abs(cmp_val - float(_to_float(target))) < 1e-9
        return s_val == s_target
    if op == "neq":
        if num_val is not None and _to_float(target) is not None:
            cmp_val = num_val * 100.0 if field in ("ctr", "link_ctr", "cvr", "hook_rate", "hold_rate", "video_completion_rate") else num_val
            return abs(cmp_val - float(_to_float(target))) >= 1e-9
        return s_val != s_target
    return True


def apply_filters(rows: list[dict], filters: dict | None, search: str = "") -> list[dict]:
    out = rows
    needle = (search or "").strip().lower()
    if needle:
        out = [
            r for r in out
            if any(
                needle in str(r.get(k) or "").lower()
                for k in (
                    "name",
                    "entity_id",
                    "account_id",
                    "account_name",
                    "parent_campaign_name",
                    "parent_adset_name",
                    "creative_title",
                    "creative_body",
                    "status",
                    "objective",
                    "breakdown_value",
                )
            )
        ]

    if not filters or not isinstance(filters, dict):
        return out
    conditions = filters.get("conditions") or []
    if not conditions:
        return out
    logic = str(filters.get("logic") or "AND").upper()

    filtered = []
    for row in out:
        results = [_matches_condition(row, c) for c in conditions if isinstance(c, dict)]
        if not results:
            filtered.append(row)
        elif logic == "OR":
            if any(results):
                filtered.append(row)
        else:
            if all(results):
                filtered.append(row)
    return filtered


def _sort_rows(rows: list[dict], sort_field: str, direction: str) -> list[dict]:
    reverse = direction.lower() != "asc"

    def key_fn(row: dict):
        val = row.get(sort_field)
        if val is None or val == "":
            # Nulls always sort last regardless of direction
            return (1, 0.0, "")
        num = _to_float(val)
        if num is not None:
            return (0, -num if reverse else num, "")
        s = str(val).lower()
        return (0, 0.0, s)

    if sort_field in ALL_ADDITIVE_FIELDS + RATIO_FIELDS + DELIVERY_FIELDS or sort_field in ("associated_ads_count", "daily_budget", "lifetime_budget", "video_duration_sec", "business_roas"):
        return sorted(rows, key=key_fn)

    non_null = [r for r in rows if r.get(sort_field) not in (None, "")]
    nulls = [r for r in rows if r.get(sort_field) in (None, "")]
    non_null.sort(key=lambda r: str(r.get(sort_field) or "").lower(), reverse=reverse)
    return non_null + nulls


def query_v5_ads(token: str, tenant: str, req: dict, fetcher=None, *, ad_membership=None, prepare_rows=None) -> dict:
    """Unified V5 reporting query engine for all dashboards, explorer tabs, reports, creatives, and exports."""
    fetch = fetcher or fetch_paginated

    entity_level = str(req.get("entityLevel") or "campaign").lower()
    if entity_level not in VALID_ENTITY_LEVELS:
        raise ValueError(f"Unsupported entityLevel: {entity_level}")

    group_by = str(req.get("groupBy") or "entity").lower()
    if group_by not in VALID_GROUP_BY:
        raise ValueError(f"Unsupported groupBy: {group_by}")

    raw_platforms = req.get("platforms")
    if isinstance(raw_platforms, list) and raw_platforms:
        platforms = [str(p).lower() for p in raw_platforms if str(p).lower() in VALID_PLATFORMS]
        if not platforms:
            raise ValueError("No valid V5 platforms selected (meta, tiktok)")
    else:
        platforms = list(VALID_PLATFORMS)

    account_ids = [str(a).strip() for a in (req.get("accountIds") or []) if str(a).strip()]
    parent_filter = req.get("parentFilter") if isinstance(req.get("parentFilter"), dict) else {}
    date_range = req.get("dateRange") if isinstance(req.get("dateRange"), dict) else {}
    today_iso = datetime.now(timezone.utc).date().isoformat()
    date_from = _parse_iso_date(date_range.get("from"), fallback=today_iso)
    date_to = _parse_iso_date(date_range.get("to"), fallback=today_iso)
    if date_from > date_to:
        raise ValueError("dateRange.from must be <= dateRange.to")

    compare_range = req.get("compareRange") if isinstance(req.get("compareRange"), dict) else None
    cmp_from = cmp_to = None
    if compare_range and compare_range.get("from") and compare_range.get("to"):
        cmp_from = _parse_iso_date(compare_range.get("from"))
        cmp_to = _parse_iso_date(compare_range.get("to"))
        if cmp_from > cmp_to:
            raise ValueError("compareRange.from must be <= compareRange.to")

    search = str(req.get("search") or "")
    filters = req.get("filters") if isinstance(req.get("filters"), dict) else None
    sort_cfg = req.get("sort") if isinstance(req.get("sort"), dict) else {}
    sort_field = str(sort_cfg.get("field") or "spend")
    sort_dir = str(sort_cfg.get("direction") or "desc")

    pag = req.get("pagination") if isinstance(req.get("pagination"), dict) else {}
    export_all = bool(req.get("exportAll"))
    page = max(1, int(pag.get("page") or 1))
    page_size = min(500, max(1, int(pag.get("pageSize") or 50)))

    # Strict live-only by default (never silently mix provider_fixture rows into live views)
    source_type = "live"

    provider_in = f"in.({','.join(platforms)})"
    base_filters: dict = {
        "tenant_id": f"eq.{tenant}",
        "source_type": f"eq.{source_type}",
        "provider": provider_in,
    }
    if account_ids:
        base_filters["account_id"] = f"in.({','.join(account_ids)})"

    # Include child ads for hierarchy rollups and creative assets when requested.
    entity_levels_needed = {"account", entity_level}
    include_creative_details = entity_level == "ad" and req.get("includeCreativeDetails") is True
    if include_creative_details:
        entity_levels_needed.add("creative")
    if entity_level != "account" or ad_membership is not None:
        entity_levels_needed.add("ad")
    ent_filters = dict(base_filters)
    ent_filters["entity_level"] = f"in.({','.join(sorted(entity_levels_needed))})"

    entity_rows = fetch(
        token,
        "v_ad_entities",
        "provider,account_id,entity_level,entity_id,name,status,effective_status,"
        "parent_campaign_id,parent_campaign_name,parent_adset_id,parent_adset_name,"
        "creative_id,objective,buying_type,budget_type,daily_budget,lifetime_budget,"
        "optimization_goal,bid_strategy,ad_format,creative_title,creative_body,"
        "creative_cta,thumbnail_url,landing_page_url,video_duration_sec,currency,source_timezone,metadata,synced_at",
        "provider,account_id,entity_id",
        **ent_filters,
    )

    account_names: dict[tuple[str, str], dict] = {}
    entities_by_key: dict[tuple[str, str, str], dict] = {}
    creatives_by_key: dict[tuple[str, str, str], dict] = {}
    ads_by_key: dict[tuple[str, str, str], dict] = {}
    creative_to_ads: dict[tuple[str, str, str], list[dict]] = defaultdict(list)

    for er in entity_rows:
        lvl = er.get("entity_level")
        prov = er.get("provider")
        acc = er.get("account_id")
        eid = er.get("entity_id")
        if lvl == "account":
            account_names[(prov, acc)] = er
        if lvl == entity_level:
            entities_by_key[(prov, acc, eid)] = er
        if lvl == "creative":
            creatives_by_key[(prov, acc, eid)] = er
        if lvl == "ad":
            ads_by_key[(prov, acc, eid)] = er
            cid = er.get("creative_id") or eid
            creative_to_ads[(prov, acc, cid)].append(er)

    # Filter entities by parentFilter (hierarchical drill-down)
    def entity_matches_parent(er: dict) -> bool:
        if parent_filter.get("adId") and er.get("entity_id") != str(parent_filter["adId"]):
            return False
        if parent_filter.get("accountId") and er.get("account_id") != str(parent_filter["accountId"]):
            return False
        if parent_filter.get("provider") and er.get("provider") != str(parent_filter["provider"]):
            return False
        if parent_filter.get("campaignId") and er.get("parent_campaign_id") != str(parent_filter["campaignId"]) and er.get("entity_id") != str(parent_filter["campaignId"]):
            return False
        if parent_filter.get("adsetId") and er.get("parent_adset_id") != str(parent_filter["adsetId"]) and er.get("entity_id") != str(parent_filter["adsetId"]):
            return False
        if parent_filter.get("creativeId") and er.get("creative_id") != str(parent_filter["creativeId"]) and er.get("entity_id") != str(parent_filter["creativeId"]):
            return False
        return True

    fact_level = "ad" if entity_level == "creative" or ad_membership is not None else entity_level

    def load_facts(d_from: str, d_to: str, *, reach_only=False) -> list[dict]:
        if ad_membership is not None and not ad_membership:
            return []
        if group_by in PROVIDER_BREAKDOWNS:
            b_filters = dict(base_filters)
            b_filters["breakdown_type"] = f"eq.{group_by}"
            b_filters["entity_level"] = "eq.ad" if reach_only else f"eq.{fact_level}"
            b_filters["report_date"] = [f"gte.{d_from}", f"lte.{d_to}"]
            return fetch(
                token,
                "v_ad_breakdown_daily",
                "provider,account_id,entity_level,entity_id,report_date,breakdown_type,breakdown_value,"
                "source_timezone,currency,spend,impressions,reach,clicks,conversions,conversion_value,extra_metrics",
                "report_date.asc",
                **b_filters,
            )
        f_filters = dict(base_filters)
        f_filters["entity_level"] = "eq.ad" if reach_only else f"eq.{fact_level}"
        f_filters["report_date"] = [f"gte.{d_from}", f"lte.{d_to}"]
        fields = "provider,account_id,entity_level,entity_id,report_date,source_timezone,currency,"
        fields += "impressions,reach" if reach_only else (
            "attribution_window,spend,impressions,reach,frequency,clicks,link_clicks,outbound_clicks,"
            "landing_page_views,conversions,conversion_value,leads,purchases,video_views,thruplay,"
            "engagements,messages_started,extra_metrics"
        )
        return fetch(
            token,
            "v_ad_fact_daily",
            fields,
            "report_date.asc",
            **f_filters,
        )

    current_facts = load_facts(date_from, date_to)
    compare_facts = load_facts(cmp_from, cmp_to) if (cmp_from and cmp_to) else []

    def build_rows_and_series(fact_rows: list[dict], include_zero_entities: bool, *, roll_up_ads=False):
        buckets: dict[tuple, dict] = {}
        meta_by_bucket: dict[tuple, dict] = {}
        daily_buckets: dict[str, dict] = {}
        currency_buckets: dict[str, dict] = {}

        def resolve_meta(prov: str, acc: str, eid: str) -> dict:
            acc_meta = account_names.get((prov, acc), {})
            if entity_level == "creative":
                ad_meta = ads_by_key.get((prov, acc, eid), {})
                cid = ad_meta.get("creative_id") or eid
                cr_meta = creatives_by_key.get((prov, acc, cid), {})
                linked_ads = creative_to_ads.get((prov, acc, cid), [])
                return {
                    "provider": prov,
                    "account_id": acc,
                    "account_name": acc_meta.get("name") or f"Account {acc}",
                    "entity_level": "creative",
                    "entity_id": cid,
                    "name": cr_meta.get("name") or cr_meta.get("creative_title") or ad_meta.get("creative_title") or ad_meta.get("name") or f"Creative {cid}",
                    "status": cr_meta.get("status") or ad_meta.get("status"),
                    "effective_status": cr_meta.get("effective_status") or ad_meta.get("effective_status"),
                    "parent_campaign_id": ad_meta.get("parent_campaign_id"),
                    "parent_campaign_name": ad_meta.get("parent_campaign_name"),
                    "parent_adset_id": ad_meta.get("parent_adset_id"),
                    "parent_adset_name": ad_meta.get("parent_adset_name"),
                    "creative_id": cid,
                    "ad_format": cr_meta.get("ad_format") or ad_meta.get("ad_format"),
                    "creative_title": cr_meta.get("creative_title") or ad_meta.get("creative_title"),
                    "creative_body": cr_meta.get("creative_body") or ad_meta.get("creative_body"),
                    "creative_cta": cr_meta.get("creative_cta") or ad_meta.get("creative_cta"),
                    "thumbnail_url": cr_meta.get("thumbnail_url") or ad_meta.get("thumbnail_url"),
                    "landing_page_url": cr_meta.get("landing_page_url") or ad_meta.get("landing_page_url"),
                    "video_duration_sec": cr_meta.get("video_duration_sec") or ad_meta.get("video_duration_sec"),
                    "currency": cr_meta.get("currency") or ad_meta.get("currency") or acc_meta.get("currency") or "VND",
                    "source_timezone": cr_meta.get("source_timezone") or acc_meta.get("source_timezone") or "Asia/Ho_Chi_Minh",
                    "associated_ads_count": max(1, len(linked_ads)),
                    "associated_ad_ids": [a.get("entity_id") for a in linked_ads[:20]],
                }
            er = entities_by_key.get((prov, acc, eid), {})
            creative = creatives_by_key.get((prov, acc, er.get("creative_id")), {}) if include_creative_details else {}
            return {
                "provider": prov,
                "account_id": acc,
                "account_name": acc_meta.get("name") or f"Account {acc}",
                "entity_level": entity_level,
                "entity_id": eid,
                "name": er.get("name") or (acc_meta.get("name") if entity_level == "account" else None) or f"{entity_level.title()} {eid}",
                "status": er.get("status"),
                "effective_status": er.get("effective_status"),
                "parent_campaign_id": er.get("parent_campaign_id"),
                "parent_campaign_name": er.get("parent_campaign_name"),
                "parent_adset_id": er.get("parent_adset_id"),
                "parent_adset_name": er.get("parent_adset_name"),
                "creative_id": er.get("creative_id"),
                "objective": er.get("objective"),
                "buying_type": er.get("buying_type"),
                "budget_type": er.get("budget_type"),
                "daily_budget": _to_float(er.get("daily_budget")),
                "lifetime_budget": _to_float(er.get("lifetime_budget")),
                "optimization_goal": er.get("optimization_goal"),
                "bid_strategy": er.get("bid_strategy"),
                "ad_format": er.get("ad_format") or creative.get("ad_format"),
                "creative_title": er.get("creative_title") or creative.get("creative_title"),
                "creative_body": er.get("creative_body") or creative.get("creative_body"),
                "creative_cta": er.get("creative_cta") or creative.get("creative_cta"),
                "thumbnail_url": er.get("thumbnail_url") or creative.get("thumbnail_url"),
                "landing_page_url": er.get("landing_page_url") or creative.get("landing_page_url"),
                "video_duration_sec": _to_float(er.get("video_duration_sec") or creative.get("video_duration_sec")),
                "currency": er.get("currency") or acc_meta.get("currency") or "VND",
                "source_timezone": er.get("source_timezone") or acc_meta.get("source_timezone") or "Asia/Ho_Chi_Minh",
                "metadata": er.get("metadata") or {},
            }

        for fr in fact_rows:
            prov = fr["provider"]
            acc = fr["account_id"]
            eid = fr["entity_id"]
            if ad_membership is not None or roll_up_ads:
                if ad_membership is not None and f"{prov}|{acc}|{eid}" not in ad_membership:
                    continue
                ad_meta = ads_by_key.get((prov, acc, eid), {})
                if not entity_matches_parent(ad_meta or {"provider": prov, "account_id": acc, "entity_id": eid}):
                    continue
                eid = {
                    "account": acc,
                    "campaign": ad_meta.get("parent_campaign_id"),
                    "adset": ad_meta.get("parent_adset_id"),
                    "ad": eid,
                    "creative": eid,
                }[entity_level]
                if not eid:
                    continue
            meta = resolve_meta(prov, acc, eid)
            if ad_membership is None and not entity_matches_parent(meta):
                continue

            rdate = str(fr.get("report_date") or "")
            if group_by == "entity":
                bkey = (prov, acc, meta["entity_id"])
            elif group_by == "date":
                bkey = (rdate,)
                meta = {"report_date": rdate, "name": rdate, "entity_id": rdate, "currency": fr.get("currency") or "VND"}
            elif group_by == "week":
                wk = _week_bucket(rdate)
                bkey = (wk,)
                meta = {"report_date": wk, "name": wk, "entity_id": wk, "currency": fr.get("currency") or "VND"}
            elif group_by == "month":
                mo = _month_bucket(rdate)
                bkey = (mo,)
                meta = {"report_date": mo, "name": mo, "entity_id": mo, "currency": fr.get("currency") or "VND"}
            elif group_by == "platform":
                bkey = (prov,)
                meta = {"provider": prov, "entity_id": prov, "name": "Meta Ads" if prov == "meta" else "TikTok Ads", "currency": fr.get("currency") or "VND"}
            elif group_by == "account":
                bkey = (prov, acc)
                acc_meta = account_names.get((prov, acc), {})
                meta = {
                    "provider": prov,
                    "account_id": acc,
                    "entity_id": acc,
                    "name": acc_meta.get("name") or f"Account {acc}",
                    "status": acc_meta.get("status"),
                    "currency": acc_meta.get("currency") or fr.get("currency") or "VND",
                    "source_timezone": acc_meta.get("source_timezone") or fr.get("source_timezone") or "Asia/Ho_Chi_Minh",
                }
            else:
                bval = str(fr.get("breakdown_value") or "Unknown")
                bkey = (prov, bval)
                meta = {
                    "provider": prov,
                    "entity_id": f"{prov}:{bval}",
                    "name": bval,
                    "breakdown_type": group_by,
                    "breakdown_value": bval,
                    "currency": fr.get("currency") or "VND",
                }

            if bkey not in buckets:
                buckets[bkey] = _new_bucket()
                meta_by_bucket[bkey] = meta
            _accumulate(buckets[bkey], fr)

            if rdate:
                if rdate not in daily_buckets:
                    daily_buckets[rdate] = _new_bucket()
                _accumulate(daily_buckets[rdate], fr)

            curr_key = str(fr.get("currency") or meta.get("currency") or "VND").upper()
            if curr_key not in currency_buckets:
                currency_buckets[curr_key] = _new_bucket()
            _accumulate(currency_buckets[curr_key], fr)

        # Include entities that exist in ad_entities even if they had 0 spend rows in the selected range
        if include_zero_entities and group_by == "entity" and ad_membership is None:
            entity_source = creatives_by_key if entity_level == "creative" else entities_by_key
            for (prov, acc, eid), er in entity_source.items():
                meta = resolve_meta(prov, acc, eid)
                if not entity_matches_parent(meta):
                    continue
                bkey = (prov, acc, meta["entity_id"])
                if bkey not in buckets:
                    b = _new_bucket()
                    b["currencies"].add(str(meta.get("currency") or "VND").upper())
                    buckets[bkey] = b
                    meta_by_bucket[bkey] = meta

        out_rows = []
        for bkey, b in buckets.items():
            row_data = dict(meta_by_bucket[bkey])
            metrics = finalize_metrics(b)
            row_data.update(metrics)
            row_data["_reach_incomplete"] = b["reach_incomplete"]
            row_data["_bucket_key"] = "|".join(str(x) for x in bkey)
            out_rows.append(row_data)

        series = []
        for d_key in sorted(daily_buckets.keys()):
            pt = {"date": d_key}
            pt.update(finalize_metrics(daily_buckets[d_key]))
            series.append(pt)

        return out_rows, series, currency_buckets

    def build_period(facts, start, end, include_zero_entities):
        rows, series, _ = build_rows_and_series(facts, include_zero_entities)
        if fact_level == "ad":
            return rows, series
        ad_facts = [fact for fact in load_facts(start, end, reach_only=True) if fact.get("entity_level") == "ad"]
        ad_rows, ad_series, _ = build_rows_and_series(ad_facts, False, roll_up_ads=True)
        ad_by_key = {row["_bucket_key"]: row for row in ad_rows}
        ad_by_date = {row["date"]: row for row in ad_series}
        for row in rows:
            ad_row = ad_by_key.get(row["_bucket_key"], {})
            row.update(reach=ad_row.get("reach"), reach_daily_sum=ad_row.get("reach_daily_sum"),
                       _reach_incomplete=ad_row.get("_reach_incomplete", False)
                       or (not ad_row and (row.get("impressions") or 0) > 0))
        for row in series:
            ad_row = ad_by_date.get(row["date"], {})
            row.update(reach=ad_row.get("reach"), reach_daily_sum=ad_row.get("reach_daily_sum"))
        return rows, series

    rows, time_series = build_period(current_facts, date_from, date_to, True)
    cmp_rows, cmp_series = build_period(compare_facts, cmp_from, cmp_to, False) if cmp_from and cmp_to else ([], [])
    cmp_by_key = {r["_bucket_key"]: r for r in cmp_rows}

    # Apply search & multi-condition filters
    if prepare_rows:
        prepare_rows({"entityLevel": entity_level, "groupBy": group_by,
                      "dateRange": {"from": date_from, "to": date_to}, "rows": rows})
    filtered_rows = apply_filters(rows, filters, search)

    # Compute accurate summary totals strictly across the filtered rows!
    total_bucket = _new_bucket()
    currency_totals_buckets: dict[str, dict] = {}
    for r in filtered_rows:
        b_synth = {
            "currency": r.get("currency"),
            "extra_metrics": {k: r.get(k) for k in EXTRA_ADDITIVE_FIELDS},
        }
        for k in CORE_ADDITIVE_FIELDS:
            b_synth[k] = r.get(k)
        b_synth["reach"] = r.get("reach")
        b_synth["_reach_incomplete"] = r["_reach_incomplete"]
        b_synth["frequency"] = r.get("frequency")
        _accumulate(total_bucket, b_synth, rolled_up=True)
        ck = str(r.get("currency") or "VND").upper()
        if ck != "MIXED":
            if ck not in currency_totals_buckets:
                currency_totals_buckets[ck] = _new_bucket()
            _accumulate(currency_totals_buckets[ck], b_synth, rolled_up=True)

    totals = finalize_metrics(total_bucket)

    # Compute comparison totals across matching keys (or all cmp_rows when grouped by time)
    cmp_totals = None
    if cmp_from and cmp_to:
        cmp_total_bucket = _new_bucket()
        matched_cmp = (
            [cmp_by_key[r["_bucket_key"]] for r in filtered_rows if r["_bucket_key"] in cmp_by_key]
            if group_by not in ("date", "week", "month")
            else cmp_rows
        )
        for cr in matched_cmp:
            c_synth = {
                "currency": cr.get("currency"),
                "extra_metrics": {k: cr.get(k) for k in EXTRA_ADDITIVE_FIELDS},
            }
            for k in CORE_ADDITIVE_FIELDS:
                c_synth[k] = cr.get(k)
            c_synth["reach"] = cr.get("reach")
            c_synth["_reach_incomplete"] = cr["_reach_incomplete"]
            c_synth["frequency"] = cr.get("frequency")
            _accumulate(cmp_total_bucket, c_synth, rolled_up=True)
        cmp_totals = finalize_metrics(cmp_total_bucket)

    # Attach per-row comparison deltas
    for r in filtered_rows:
        if cmp_from and cmp_to and r["_bucket_key"] in cmp_by_key:
            r["comparison"] = compute_deltas(r, cmp_by_key[r["_bucket_key"]])
        r.pop("_bucket_key", None)
        r.pop("_reach_incomplete", None)

    sorted_rows = _sort_rows(filtered_rows, sort_field, sort_dir)
    total_count = len(sorted_rows)
    if export_all:
        paged_rows = sorted_rows
    else:
        start_idx = (page - 1) * page_size
        paged_rows = sorted_rows[start_idx : start_idx + page_size]

    # Available accounts metadata for dropdown filters
    available_accounts = [
        {
            "provider": er["provider"],
            "account_id": er["account_id"],
            "name": er.get("name") or f"Account {er['account_id']}",
            "business_name": (er.get("metadata") or {}).get("business_name") if isinstance(er.get("metadata"), dict) else None,
            "status": er.get("status"),
            "currency": er.get("currency") or "VND",
            "source_timezone": er.get("source_timezone") or "Asia/Ho_Chi_Minh",
        }
        for er in sorted(account_names.values(), key=lambda x: (x["provider"], x.get("name") or x["account_id"]))
    ]

    # Validate prior-period day coverage before reporting percentage deltas (prevents misleading +3977% on partial history)
    curr_days = len(time_series)
    prior_days = len(cmp_series)
    comparison_coverage = None
    safe_deltas = {}
    if cmp_from and cmp_to:
        min_required_prior = max(2, int(curr_days * 0.5)) if curr_days >= 3 else 1
        complete_cmp = prior_days >= min_required_prior and prior_days > 0
        comparison_coverage = {
            "currentDays": curr_days,
            "priorDays": prior_days,
            "complete": complete_cmp,
            "note": None if complete_cmp else f"Kỳ trước mới có {prior_days}/{curr_days} ngày dữ liệu — ẩn % tăng trưởng để tránh sai lệch.",
        }
        safe_deltas = compute_deltas(totals, cmp_totals) if complete_cmp else {}
        if not complete_cmp:
            for r in filtered_rows:
                r.pop("comparison", None)

    include_time_series = req.get("includeTimeSeries", True) is not False

    return {
        "entityLevel": entity_level,
        "groupBy": group_by,
        "platforms": platforms,
        "dateRange": {"from": date_from, "to": date_to},
        "compareRange": {"from": cmp_from, "to": cmp_to} if (cmp_from and cmp_to) else None,
        "comparisonCoverage": comparison_coverage,
        "sourceType": source_type,
        "totals": totals,
        "comparisonTotals": cmp_totals,
        "deltas": safe_deltas,
        "currencyBreakdown": {k: finalize_metrics(v) for k, v in currency_totals_buckets.items()},
        "timeSeries": time_series if include_time_series else [],
        "comparisonTimeSeries": cmp_series if include_time_series else [],
        "rows": paged_rows,
        "pagination": {
            "page": page,
            "pageSize": page_size,
            "totalRows": total_count,
            "totalPages": max(1, math.ceil(total_count / page_size)) if not export_all else 1,
        },
        "availableAccounts": available_accounts,
    }


def export_v5_csv(report: dict, columns: list[str] | None = None) -> bytes:
    """Generates a UTF-8 BOM CSV file across all rows returned by query_v5_ads(exportAll=True)."""
    rows = report.get("rows") or []
    cols = _export_columns(report, columns)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(_export_labels(report, cols))
    for row in rows:
        writer.writerow([_csv_cell(row.get(c)) for c in cols])
    # Append totals row
    totals = report.get("totals") or {}
    if rows:
        total_row = []
        for idx, c in enumerate(cols):
            if idx == 0:
                total_row.append(_export_total_label(report, len(rows)))
            elif c in totals and c not in ("provider", "account_id", "entity_id", "name", "status"):
                total_row.append(_csv_cell(totals.get(c)))
            else:
                total_row.append("")
        writer.writerow(total_row)
    return ("\ufeff" + buf.getvalue()).encode("utf-8")


def _export_columns(report: dict, columns: list[str] | None) -> list[str]:
    requested = columns or _default_export_columns(report.get("entityLevel", "campaign"), report.get("groupBy", "entity"))
    return list(dict.fromkeys("reach" if column == "reach_daily_sum" else column for column in requested))


def _export_labels(report, columns):
    labels = report.get("columnLabels") or {}
    return [labels.get(column) or COLUMN_LABELS.get(column, column) for column in columns]


def _export_total_label(report, row_count):
    return report.get("totalLabel") or f"TOTAL ({row_count} rows)"


def _default_export_columns(entity_level: str, group_by: str) -> list[str]:
    if group_by in ("date", "week", "month"):
        base = ["report_date"]
    elif group_by == "platform":
        base = ["provider"]
    elif group_by in PROVIDER_BREAKDOWNS:
        base = ["provider", "breakdown_value"]
    elif entity_level == "account":
        base = ["provider", "account_id", "name", "status", "currency"]
    elif entity_level == "campaign":
        base = ["provider", "account_name", "entity_id", "name", "status", "objective", "currency"]
    elif entity_level == "adset":
        base = ["provider", "account_name", "parent_campaign_name", "entity_id", "name", "status", "currency"]
    elif entity_level == "ad":
        base = ["provider", "account_name", "parent_campaign_name", "parent_adset_name", "entity_id", "name", "status", "currency"]
    else:
        base = ["provider", "account_name", "entity_id", "name", "ad_format", "associated_ads_count", "currency"]
    return base + ["spend", "reach", "clicks", "impressions", "frequency", "cpm", "ctr", "cpc", "conversions", "cpa", "conversion_value", "roas"]


def _csv_cell(val) -> str:
    if val is None:
        return ""
    if isinstance(val, str) and val.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + val
    return str(val)


def _excel_col_letter(idx: int) -> str:
    res = ""
    n = idx + 1
    while n > 0:
        n, rem = divmod(n - 1, 26)
        res = chr(65 + rem) + res
    return res


# Styles 0 and 1 are the default and the header. Each palette pair then gets two
# styles, one percent and one VND, so the cell stays numeric in the workbook.
_XLSX_KPI_PALETTES = list(dict.fromkeys(KPI_COLORS.values()))
_XLSX_DATE_STYLE = 2 + 2 * len(_XLSX_KPI_PALETTES)


def _xlsx_kpi_style(metric, evaluation):
    palette = KPI_COLORS.get((evaluation or {}).get("status"))
    if palette is None or metric not in KPI_BANDS:
        return 0
    return 2 + 2 * _XLSX_KPI_PALETTES.index(palette) + (metric != "pl_pct")


def _build_sheet_xml(headers: list[str], data_rows: list[list], cell_styles=None) -> str:
    lines = [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
        "<sheetData>",
    ]
    # Header row (style s="1" bold)
    lines.append('<row r="1">')
    for ci, h in enumerate(headers):
        ref = f"{_excel_col_letter(ci)}1"
        lines.append(f'<c r="{ref}" t="inlineStr" s="1"><is><t>{xml_escape(str(h))}</t></is></c>')
    lines.append("</row>")

    for ri, row in enumerate(data_rows, start=2):
        lines.append(f'<row r="{ri}">')
        for ci, val in enumerate(row):
            style = (cell_styles or {}).get((ri - 2, ci), 0)
            if type(val) is date:
                style = _XLSX_DATE_STYLE
                val = (val - date(1899, 12, 30)).days
            attrs = f' s="{style}"' if style else ""
            ref = f"{_excel_col_letter(ci)}{ri}"
            if val is None or val == "":
                if style:
                    lines.append(f'<c r="{ref}"{attrs}/>')
                continue
            if isinstance(val, (int, float, Decimal)) and not isinstance(val, bool) and math.isfinite(val):
                lines.append(f'<c r="{ref}"{attrs}><v>{val}</v></c>')
            else:
                lines.append(f'<c r="{ref}" t="inlineStr"{attrs}><is><t>{xml_escape(str(val))}</t></is></c>')
        lines.append("</row>")

    lines.append("</sheetData></worksheet>")
    return "".join(lines)


def export_v5_xlsx(report: dict, columns: list[str] | None = None, report_title: str = "MarCom OS Ads Report") -> bytes:
    """Pure-stdlib OOXML .xlsx generator (zero external dependencies) with Report Data + Metadata sheets."""
    rows = report.get("rows") or []
    cols = _export_columns(report, columns)
    headers = _export_labels(report, cols)
    id_fields = {column for column in cols if column == "id" or column.endswith("_id")}

    def export_value(field, value):
        if value is None:
            return None
        if field in id_fields:
            return str(value)
        if field in ("date", "report_date") and isinstance(value, str):
            try:
                return date.fromisoformat(value)
            except ValueError:
                return value
        return value

    data_rows = [[export_value(c, row.get(c)) for c in cols] for row in rows]

    totals = report.get("totals") or {}
    if rows:
        total_row = []
        for idx, c in enumerate(cols):
            if idx == 0:
                total_row.append(_export_total_label(report, len(rows)))
            elif c in totals and c not in ("provider", "account_id", "entity_id", "name", "status"):
                total_row.append(totals.get(c))
            else:
                total_row.append("")
        data_rows.append(total_row)

    meta_headers = ["Thuộc tính", "Giá trị"]
    dr = report.get("dateRange") or {}
    meta_rows = [
        ["Báo cáo", report_title],
        ["Thời điểm xuất (UTC)", datetime.now(timezone.utc).isoformat()],
        ["Cấp báo cáo", report.get("entityLevel", "")],
        ["Nhóm", report.get("groupBy", "")],
        ["Nền tảng", ", ".join(report.get("platforms") or [])],
        ["Khoảng ngày", f"{dr.get('from', '')} – {dr.get('to', '')}"],
        ["Số dòng xuất", len(rows)],
        ["Số dòng phù hợp", (report.get("pagination") or {}).get("totalRows", len(rows))],
        ["Tiền tệ", totals.get("currency")],
        ["Nguồn", report.get("sourceType")],
        ["Phiên dữ liệu", report.get("snapshot")],
        ["Góc nhìn thời gian", report.get("timePerspective")],
        ["Doanh thu", "Học phí thực thu và giá trị chuyển đổi nền tảng được báo cáo riêng."],
    ]
    styles = {}
    status_rows = []
    status_cols = [c for c in cols if c in KPI_BANDS]
    for ri, row in enumerate([*rows, totals] if rows else rows):
        evaluations = row.get("kpi") or {}
        status_row = [ri + 2]
        for ci, metric in enumerate(cols):
            evaluation = evaluations.get(metric)
            if metric in KPI_BANDS:
                status_row.append((evaluation or {}).get("label") or KPI_STATUS_LABELS.get((evaluation or {}).get("status")))
            style = _xlsx_kpi_style(metric, evaluation)
            if style and (ri < len(rows) or ci > 0):
                styles[(ri, ci)] = style
        if evaluations:
            status_rows.append(status_row)

    if status_rows:
        meta_rows += [["Màu KPI", "Xanh: Đạt · Vàng: Theo dõi · Đỏ: Vượt ngưỡng · Xám: Chưa đánh giá"],
                      [], ["Dòng dữ liệu", *_export_labels(report, status_cols)], *status_rows]

    sheet1_xml = _build_sheet_xml(headers, data_rows, styles)
    sheet2_xml = _build_sheet_xml(meta_headers, meta_rows)

    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        "</Types>"
    )
    root_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        "</Relationships>"
    )
    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        "<sheets>"
        '<sheet name="Report Data" sheetId="1" r:id="rId1"/>'
        '<sheet name="Report Metadata" sheetId="2" r:id="rId2"/>'
        "</sheets></workbook>"
    )
    wb_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>'
        '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        "</Relationships>"
    )
    palette_fonts = "".join(f'<font><sz val="11"/><color rgb="FF{fg}"/><name val="Calibri"/></font>'
                            for _, fg in _XLSX_KPI_PALETTES)
    palette_fills = "".join(f'<fill><patternFill patternType="solid"><fgColor rgb="FF{bg}"/><bgColor indexed="64"/></patternFill></fill>'
                            for bg, _ in _XLSX_KPI_PALETTES)
    palette_styles = "".join(
        f'<xf numFmtId="{num_fmt}" fontId="{idx}" fillId="{idx}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1"/>'
        for idx, _ in enumerate(_XLSX_KPI_PALETTES, start=2) for num_fmt in (164, 165)
    )
    styles_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<numFmts count="3"><numFmt numFmtId="164" formatCode="0.00%"/><numFmt numFmtId="165" formatCode="#,##0.## &quot;₫&quot;"/><numFmt numFmtId="166" formatCode="dd/mm/yyyy"/></numFmts>'
        f'<fonts count="{2 + len(_XLSX_KPI_PALETTES)}">'
        '<font><sz val="11"/><name val="Calibri"/></font>'
        '<font><b/><sz val="11"/><name val="Calibri"/></font>'
        f'{palette_fonts}</fonts>'
        f'<fills count="{2 + len(_XLSX_KPI_PALETTES)}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>{palette_fills}</fills>'
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        f'<cellXfs count="{_XLSX_DATE_STYLE + 1}">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
        '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
        f'{palette_styles}'
        '<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
        '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
    )

    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels)
        zf.writestr("xl/workbook.xml", workbook_xml)
        zf.writestr("xl/_rels/workbook.xml.rels", wb_rels)
        zf.writestr("xl/styles.xml", styles_xml)
        zf.writestr("xl/worksheets/sheet1.xml", sheet1_xml)
        zf.writestr("xl/worksheets/sheet2.xml", sheet2_xml)
    return out.getvalue()


def _dedupe_entities(items: list) -> list[dict]:
    merged: dict[tuple, dict] = {}
    for raw in items or []:
        if not isinstance(raw, dict):
            continue
        acc = str(raw.get("account_id") or "").strip()
        lvl = str(raw.get("entity_level") or "").strip()
        eid = str(raw.get("entity_id") or "").strip()
        if not acc or not lvl or not eid:
            continue
        key = (acc, lvl, eid)
        if key not in merged:
            merged[key] = dict(raw)
        else:
            for k, v in raw.items():
                if v is not None and v != "":
                    merged[key][k] = v
    return list(merged.values())


_NON_NEG_FACT_COLS = (
    "spend", "impressions", "reach", "frequency", "clicks", "link_clicks",
    "outbound_clicks", "landing_page_views", "conversions", "conversion_value",
    "leads", "purchases", "video_views", "thruplay", "engagements", "messages_started",
)


def _dedupe_facts(items: list) -> list[dict]:
    merged: dict[tuple, dict] = {}
    for raw in items or []:
        if not isinstance(raw, dict):
            continue
        acc = str(raw.get("account_id") or "").strip()
        lvl = str(raw.get("entity_level") or "").strip()
        eid = str(raw.get("entity_id") or "").strip()
        dt = str(raw.get("source_date") or "").strip()
        if not acc or not lvl or not eid or not dt:
            continue
        cleaned = dict(raw)
        for col in _NON_NEG_FACT_COLS:
            val = cleaned.get(col)
            if isinstance(val, (int, float)) and val < 0:
                cleaned[col] = 0
        merged[(acc, lvl, eid, dt)] = cleaned
    return list(merged.values())


def _dedupe_breakdowns(items: list) -> list[dict]:
    merged: dict[tuple, dict] = {}
    for raw in items or []:
        if not isinstance(raw, dict):
            continue
        acc = str(raw.get("account_id") or "").strip()
        lvl = str(raw.get("entity_level") or "").strip()
        eid = str(raw.get("entity_id") or "").strip()
        dt = str(raw.get("source_date") or "").strip()
        bt = str(raw.get("breakdown_type") or "").strip()
        bv = str(raw.get("breakdown_value") or "").strip()
        if not acc or not lvl or not eid or not dt or not bt or not bv:
            continue
        merged[(acc, lvl, eid, dt, bt, bv)] = raw
    return list(merged.values())


def ingest_v5_ads_payload(token: str, tenant: str, payload: dict) -> dict:
    """Validates, deduplicates, and dispatches V5 full-hierarchy payload to public.ingest_v5_ads_sync RPC."""
    provider = str(payload.get("provider") or "").lower()
    if provider not in VALID_PLATFORMS:
        raise ValueError(f"Unsupported V5 provider: {provider}")
    connection_id = str(UUID(str(payload["connectionId"])))
    window_start = _parse_iso_date(payload.get("windowStart"))
    window_end = _parse_iso_date(payload.get("windowEnd"))
    idempotency_key = str(payload.get("idempotencyKey") or f"v5:{provider}:{window_start}:{window_end}")[:200]
    auth_ref = str(payload.get("authRef") or f"vault:mcp:{connection_id}")[:256]

    rpc_payload = {
        "p_tenant_id": tenant,
        "p_connection_id": connection_id,
        "p_provider": provider,
        "p_auth_ref": auth_ref,
        "p_window_start": window_start,
        "p_window_end": window_end,
        "p_idempotency_key": idempotency_key,
        "p_entities": _dedupe_entities(payload.get("entities") or []),
        "p_fact_daily": _dedupe_facts(payload.get("factDaily") or []),
        "p_breakdown_daily": _dedupe_breakdowns(payload.get("breakdownDaily") or []),
        "p_metrics": payload.get("metrics") or {},
    }
    return supabase_request("rpc/ingest_v5_ads_sync", token, rpc_payload)


def purge_v5_connection_ads(token: str, tenant: str, payload: dict) -> dict:
    """Purges stale/disconnected Ads rows for a connection_id or deselected account_ids via RPC."""
    raw_conn = payload.get("connectionId")
    connection_id = str(UUID(str(raw_conn))) if raw_conn else None
    raw_prov = payload.get("provider")
    provider = str(raw_prov).lower() if raw_prov else None
    if provider is not None and provider not in VALID_PLATFORMS:
        raise ValueError(f"Unsupported V5 provider: {provider}")
    keep_raw = payload.get("keepAccountIds")
    keep_account_ids = (
        [str(x).strip() for x in keep_raw if str(x).strip()]
        if isinstance(keep_raw, list)
        else None
    )
    purge_others = bool(payload.get("purgeOtherConnections", False))
    rpc_payload = {
        "p_tenant_id": tenant,
        "p_connection_id": connection_id,
        "p_provider": provider,
        "p_keep_account_ids": keep_account_ids,
        "p_purge_other_connections": purge_others,
    }
    return supabase_request("rpc/purge_v5_connection_ads", token, rpc_payload)


def list_saved_reports(token: str, tenant: str, report_kind: str | None = None, fetcher=None) -> list[dict]:
    fetch = fetcher or fetch_paginated
    filters = {"tenant_id": f"eq.{tenant}"}
    if report_kind in ("report", "column_preset"):
        filters["report_kind"] = f"eq.{report_kind}"
    return fetch(
        token,
        "v_saved_reports",
        "id,report_kind,name,description,config,created_at,updated_at",
        "updated_at.desc",
        **filters,
    )


def save_report_config(token: str, tenant: str, payload: dict) -> dict:
    report_id = str(UUID(str(payload["id"]))) if payload.get("id") else None
    report_kind = str(payload.get("reportKind") or "report")
    if report_kind not in ("report", "column_preset"):
        raise ValueError("Invalid reportKind")
    name = str(payload.get("name") or "").strip()
    if not name:
        raise ValueError("Report name is required")
    return supabase_request(
        "rpc/upsert_saved_report",
        token,
        {
            "p_tenant_id": tenant,
            "p_id": report_id,
            "p_report_kind": report_kind,
            "p_name": name[:200],
            "p_description": str(payload.get("description") or "")[:1000] or None,
            "p_config": payload.get("config") or {},
        },
    )


def delete_saved_report(token: str, tenant: str, report_id: str) -> dict:
    uid = str(UUID(report_id))
    deleted = supabase_request(
        "rpc/delete_saved_report",
        token,
        {"p_tenant_id": tenant, "p_id": uid},
    )
    return {"deleted": bool(deleted), "id": uid}


def coverage_v5_report(token: str, tenant: str, fetcher=None) -> dict:
    """Computes real persisted coverage per platform, account, entity level, date range, and sync ledger."""
    fetch = fetcher or fetch_paginated
    entities = fetch(
        token,
        "v_ad_entities",
        "provider,account_id,entity_level,entity_id,name,status,currency,source_timezone,synced_at",
        "provider,account_id,entity_level",
        tenant_id=f"eq.{tenant}",
        source_type="eq.live",
        provider="in.(meta,tiktok)",
    )
    facts = fetch(
        token,
        "v_ad_fact_daily",
        "provider,account_id,entity_level,report_date,ingested_at",
        "report_date.asc",
        tenant_id=f"eq.{tenant}",
        source_type="eq.live",
        provider="in.(meta,tiktok)",
    )
    breakdowns = fetch(
        token,
        "v_ad_breakdown_daily",
        "provider,account_id,breakdown_type,report_date",
        "report_date.asc",
        tenant_id=f"eq.{tenant}",
        source_type="eq.live",
        provider="in.(meta,tiktok)",
    )
    ledger = fetch(
        token,
        "v_live_sync_ledger",
        "id,connection_id,provider,resource,partition_key,window_start,window_end,status,attempt,error_category,metrics,created_at,updated_at,cursor,watermark",
        "updated_at.desc",
        tenant_id=f"eq.{tenant}",
        provider="in.(meta,tiktok)",
    )

    by_account: dict[tuple[str, str], dict] = {}
    platform_summary: dict[str, dict] = {
        p: {
            "provider": p,
            "accounts": 0,
            "campaigns": 0,
            "adsets": 0,
            "ads": 0,
            "creatives": 0,
            "factRows": {"account": 0, "campaign": 0, "adset": 0, "ad": 0},
            "breakdownRows": 0,
            "minDate": None,
            "maxDate": None,
            "lastSyncedAt": None,
        }
        for p in VALID_PLATFORMS
    }

    def ensure_acc(prov: str, acc_id: str) -> dict:
        key = (prov, acc_id)
        if key not in by_account:
            by_account[key] = {
                "provider": prov,
                "account_id": acc_id,
                "account_name": f"Account {acc_id}",
                "status": "ACTIVE",
                "currency": "VND",
                "source_timezone": "Asia/Ho_Chi_Minh",
                "entityCounts": {"account": 0, "campaign": 0, "adset": 0, "ad": 0, "creative": 0},
                "factCounts": {"account": 0, "campaign": 0, "adset": 0, "ad": 0},
                "breakdownTypes": set(),
                "minDate": None,
                "maxDate": None,
                "lastSyncedAt": None,
            }
        return by_account[key]

    level_to_plural = {
        "account": "accounts",
        "campaign": "campaigns",
        "adset": "adsets",
        "ad": "ads",
        "creative": "creatives",
    }

    for er in entities:
        prov = er["provider"]
        acc_id = er["account_id"]
        lvl = er["entity_level"]
        entry = ensure_acc(prov, acc_id)
        entry["entityCounts"][lvl] = entry["entityCounts"].get(lvl, 0) + 1
        platform_summary[prov][level_to_plural[lvl]] += 1
        if lvl == "account":
            entry["account_name"] = er.get("name") or entry["account_name"]
            entry["status"] = er.get("status") or entry["status"]
            entry["currency"] = er.get("currency") or entry["currency"]
            entry["source_timezone"] = er.get("source_timezone") or entry["source_timezone"]
            meta = er.get("metadata") if isinstance(er.get("metadata"), dict) else {}
            if meta.get("business_name"):
                entry["business_name"] = meta["business_name"]
        ts = er.get("synced_at")
        if ts and (entry["lastSyncedAt"] is None or ts > entry["lastSyncedAt"]):
            entry["lastSyncedAt"] = ts
        if ts and (platform_summary[prov]["lastSyncedAt"] is None or ts > platform_summary[prov]["lastSyncedAt"]):
            platform_summary[prov]["lastSyncedAt"] = ts

    for fr in facts:
        prov = fr["provider"]
        acc_id = fr["account_id"]
        lvl = fr["entity_level"]
        d = fr.get("report_date")
        entry = ensure_acc(prov, acc_id)
        entry["factCounts"][lvl] = entry["factCounts"].get(lvl, 0) + 1
        platform_summary[prov]["factRows"][lvl] = platform_summary[prov]["factRows"].get(lvl, 0) + 1
        if d:
            if entry["minDate"] is None or d < entry["minDate"]:
                entry["minDate"] = d
            if entry["maxDate"] is None or d > entry["maxDate"]:
                entry["maxDate"] = d
            if platform_summary[prov]["minDate"] is None or d < platform_summary[prov]["minDate"]:
                platform_summary[prov]["minDate"] = d
            if platform_summary[prov]["maxDate"] is None or d > platform_summary[prov]["maxDate"]:
                platform_summary[prov]["maxDate"] = d

    for br in breakdowns:
        prov = br["provider"]
        acc_id = br["account_id"]
        entry = ensure_acc(prov, acc_id)
        entry["breakdownTypes"].add(br.get("breakdown_type"))
        platform_summary[prov]["breakdownRows"] += 1

    account_rows = []
    for entry in sorted(by_account.values(), key=lambda x: (x["provider"], x["account_name"])):
        entry["breakdownTypes"] = sorted(x for x in entry["breakdownTypes"] if x)
        account_rows.append(entry)

    return {
        "platforms": list(platform_summary.values()),
        "accounts": account_rows,
        "ledger": ledger[:40],
        "generatedAt": datetime.now(timezone.utc).isoformat(),
    }
