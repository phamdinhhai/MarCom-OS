"""MarCom OS V6.0 Business Intelligence, Funnel, Cohort, 3-View Revenue, Rule Engine & AI Agent."""

from __future__ import annotations

import math
import threading
from concurrent.futures import ThreadPoolExecutor
import time
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Any

from csv_import import supabase_request
from v5_reporting import fetch_paginated, query_v5_ads
from v6_sheets_connector import _normalize_marketer, _normalize_sale
from v81_kpi import KPI_BANDS, attach_kpis, load_kpi_policies


def _sanitize_filter_options(raw_opts: dict | None) -> dict[str, list[str]]:
    raw_opts = raw_opts or {}
    clean_mkts = sorted({m for x in (raw_opts.get("marketers") or []) if (m := _normalize_marketer(x))})
    clean_sales = sorted({s for x in (raw_opts.get("sales") or []) if (s := _normalize_sale(x))})
    return {"marketers": clean_mkts, "sales": clean_sales}

LEVEL_RANK = {"L1": 1, "L2": 2, "L3": 3, "L4": 4, "L5": 5, "L6": 6, "L7": 7, "L8": 8}

_V6_CACHE_LOCK = threading.Lock()
_V6_LOAD_LOCK = threading.Lock()
_V6_DATASET_CACHE: dict[str, tuple[float, dict[str, list[dict]]]] = {}
_V6_CACHE_TTL_SEC = 900.0


def invalidate_v6_cache(tenant: str | None = None, *, soft: bool = False) -> None:
    with _V6_CACHE_LOCK:
        if tenant:
            _V6_DATASET_CACHE.pop(tenant, None)
        else:
            _V6_DATASET_CACHE.clear()
    try:
        from v81_performance import invalidate_v81_cache
        invalidate_v81_cache(tenant, soft=soft)
    except Exception:
        pass


def _safe_div(num: float | None, den: float | None, scale: float = 1.0) -> float | None:
    if num is None or den is None or den <= 0:
        return None
    return (num / den) * scale


def _to_float(val: Any) -> float | None:
    if val is None or val == "" or isinstance(val, bool):
        return None
    try:
        n = float(val)
        return n if math.isfinite(n) else None
    except (ValueError, TypeError):
        return None


def _in_range(d: str | None, start: str, end: str) -> bool:
    return bool(d and start <= d <= end)


def _load_v6_datasets(token: str, tenant: str, fetcher=None) -> dict[str, list[dict]]:
    use_cache = fetcher is None or fetcher is fetch_paginated
    if use_cache:
        with _V6_CACHE_LOCK:
            cached = _V6_DATASET_CACHE.get(tenant)
            if cached and (time.monotonic() - cached[0]) < _V6_CACHE_TTL_SEC:
                return cached[1]
        # Single-flight: coalesce concurrent cold loads so 5 requests don't each scan 38k rows
        with _V6_LOAD_LOCK:
            with _V6_CACHE_LOCK:
                cached = _V6_DATASET_CACHE.get(tenant)
                if cached and (time.monotonic() - cached[0]) < _V6_CACHE_TTL_SEC:
                    return cached[1]
            return _fetch_v6_datasets_uncached(token, tenant, fetch_paginated, store_cache=True)
    return _fetch_v6_datasets_uncached(token, tenant, fetcher, store_cache=False)


def _fetch_v6_datasets_uncached(token: str, tenant: str, fetch, store_cache: bool) -> dict[str, list[dict]]:
    specs = [
        ("sources", "v_business_data_sources",
         "id,source_kind,template_code,name,spreadsheet_url,spreadsheet_id,auth_mode,sync_interval_minutes,status,last_synced_at,source_max_date,last_error,row_counts,metadata",
         "template_code.asc", {"tenant_id": f"eq.{tenant}"}),
        ("contacts", "v_business_contacts",
         "contact_key,source_id,source_group,mkt_created_at,sale_intake_at,marketer_code,current_sale_code,"
         "product_code,market_code,channel,tracking_raw,matched_provider,matched_ad_id,matched_campaign_id,match_tier,"
         "current_level,current_level_raw,l4_verified,l4_date,l5_verified,l5_date,test_status_raw,"
         "time_in_japan_group,time_in_japan_raw,occupation,reject_reason,has_mkt_source,has_sale_source,provisional_flags",
         "contact_key.asc", {"tenant_id": f"eq.{tenant}"}),
        ("payments", "v_business_payments",
         "tx_key,contact_key,product_code,paid_at,amount,tuition_due,currency,payment_status,payment_status_raw,"
         "marketer_code,sale_code,market_code,channel,tracking_raw,source_sheet,is_authoritative",
         "tx_key.asc", {"tenant_id": f"eq.{tenant}", "is_authoritative": "eq.true"}),
        ("messages", "v_message_events",
         "event_date,marketer_code,channel,tracking_key,market_code,message_count",
         "event_date.desc", {"tenant_id": f"eq.{tenant}"}),
        ("tracking_map", "v_ad_tracking_map",
         "tracking_key,provider,account_id,campaign_id,adset_id,ad_id,ad_name,match_tier,confidence,status,product_code,market_code,marketer_code",
         "tracking_key.asc", {"tenant_id": f"eq.{tenant}"}),
        ("quality_checks", "v_data_quality_checks",
         "check_key,source_code,category,severity,title,detail,affected_count,sample_keys,status,detected_at",
         "detected_at.desc", {"tenant_id": f"eq.{tenant}"}),
    ]

    def run_spec(spec):
        name, view, cols, order, flt = spec
        return name, fetch(token, view, cols, order, **flt)

    if fetch is fetch_paginated:
        with ThreadPoolExecutor(max_workers=6) as executor:
            bundle = dict(executor.map(run_spec, specs))
    else:
        bundle = dict(map(run_spec, specs))
    if store_cache:
        with _V6_CACHE_LOCK:
            _V6_DATASET_CACHE[tenant] = (time.monotonic(), bundle)
    return bundle


def _multi_vals(req: dict, scalar_key: str, filter_key: str | None = None, *, upper: bool = False) -> set[str]:
    """Extracts canonical multi-value filter sets from req['filters'][filter_key] or legacy scalar req[scalar_key]."""
    fk = filter_key or scalar_key
    raw_filters = req.get("filters")
    if isinstance(raw_filters, dict) and fk in raw_filters:
        raw = raw_filters.get(fk)
        vals = raw if isinstance(raw, list) else ([raw] if isinstance(raw, str) else [])
        norm = {str(v).strip().upper() if upper else str(v).strip().lower() for v in vals if str(v).strip() and str(v).strip().lower() != "all"}
        if norm:
            return norm
    scalar = str(req.get(scalar_key) or "all").strip()
    if scalar and scalar.lower() != "all":
        return {scalar.upper() if upper else scalar.lower()}
    return set()


def _extract_contact_page(c: dict) -> str:
    """Extracts canonical page code (e.g. P130) from contact fields or tracking_raw."""
    direct = c.get("page_code")
    if isinstance(direct, str) and direct.strip():
        return direct.strip().upper()
    tracking = str(c.get("tracking_raw") or "")
    if tracking:
        from v8_1_ad_classification import classify_ad_name
        parsed = classify_ad_name(tracking)
        if parsed.get("page_code"):
            return str(parsed["page_code"]).upper()
    return "UNKNOWN"


def _unsupported_v6_filters(req: dict) -> list[dict[str, str]]:
    """Explicitly reports filters that Cohort/Revenue cannot evaluate instead of silently widening."""
    unsupported = []
    raw_filters = req.get("filters") if isinstance(req.get("filters"), dict) else {}
    labels = {"account": "Tài khoản", "adset": "Nhóm quảng cáo"}
    for key, label in labels.items():
        vals = raw_filters.get(key)
        if isinstance(vals, list) and len(vals) > 0:
            unsupported.append({"field": key, "label": label, "reason": "Báo cáo này chưa hỗ trợ lọc trực tiếp theo cấp " + label})
    if isinstance(req.get("conditions"), dict) and req["conditions"].get("conditions"):
        unsupported.append({"field": "conditions", "label": "Điều kiện nâng cao (thuộc tính)", "reason": "Báo cáo Cohort/Doanh thu áp dụng bộ lọc chiều chính; điều kiện AST phức hợp áp dụng trên Báo cáo Hiệu suất."})
    if isinstance(req.get("metricConditions"), dict) and req["metricConditions"].get("conditions"):
        unsupported.append({"field": "metricConditions", "label": "Điều kiện chỉ số sau tổng hợp", "reason": "Điều kiện chỉ số sau tổng hợp áp dụng trên bảng Báo cáo Hiệu suất."})
    return unsupported


def _filter_contacts(contacts: list[dict], req: dict, payments_by_contact: dict[str, list[dict]] | None = None) -> list[dict]:
    """Filters normalized contacts by multi-value or scalar dimensions without silent widening."""
    products = _multi_vals(req, "product")
    markets = _multi_vals(req, "market")
    platforms = _multi_vals(req, "platform")
    marketers = _multi_vals(req, "marketer")
    sales = _multi_vals(req, "sale")
    sources = _multi_vals(req, "sourceGroup", "source")
    pages = _multi_vals(req, "page", "page", upper=True)
    campaigns = _multi_vals(req, "campaign")
    ads = _multi_vals(req, "ad")
    level_filter = str(req.get("level") or "all").upper()
    test_status = str(req.get("testStatus") or "all").lower()
    time_in_japan = str(req.get("timeInJapan") or "all").lower()
    payment_status = str(req.get("paymentStatus") or "all").lower()
    search = str(req.get("search") or "").strip().lower()

    out = []
    for c in contacts:
        if products and (c.get("product_code") or "unknown").lower() not in products:
            continue
        if markets and (c.get("market_code") or "unknown").lower() not in markets:
            continue
        if platforms:
            ch = (c.get("matched_provider") or c.get("channel") or "unknown").lower()
            if ch not in platforms:
                continue
        if marketers and (c.get("marketer_code") or "unknown").lower() not in marketers:
            continue
        if sales and (c.get("current_sale_code") or "unknown").lower() not in sales:
            continue
        if sources and (c.get("source_group") or "unknown").lower() not in sources:
            continue
        if pages and _extract_contact_page(c) not in pages:
            continue
        if campaigns:
            cid = str(c.get("matched_campaign_id") or "").lower()
            prov = str(c.get("matched_provider") or c.get("channel") or "").lower()
            if not cid or (cid not in campaigns and f"{prov}|{cid}" not in campaigns):
                continue
        if ads:
            aid = str(c.get("matched_ad_id") or "").lower()
            prov = str(c.get("matched_provider") or c.get("channel") or "").lower()
            if not aid or (aid not in ads and f"{prov}|{aid}" not in ads):
                continue
        if level_filter != "ALL" and (c.get("current_level") or "UNKNOWN").upper() != level_filter:
            continue
        if test_status == "scheduled" and not c.get("l4_verified"):
            continue
        if test_status == "completed" and not c.get("l5_verified"):
            continue
        if test_status == "none" and (c.get("l4_verified") or c.get("l5_verified")):
            continue
        if time_in_japan != "all" and (c.get("time_in_japan_group") or "unknown").lower() != time_in_japan:
            continue
        if payment_status != "all" and payments_by_contact is not None:
            txs = payments_by_contact.get(c["contact_key"]) or []
            tx_sum = sum(_to_float(t.get("amount")) or 0.0 for t in txs)
            is_full = c.get("current_level") == "L8" or any(t.get("payment_status") == "full" for t in txs)
            is_partial = (tx_sum > 0 and not is_full) or c.get("current_level") == "L7"
            if payment_status == "paid_any" and tx_sum <= 0:
                continue
            if payment_status == "full" and not is_full:
                continue
            if payment_status == "partial" and not is_partial:
                continue
            if payment_status == "unpaid" and tx_sum > 0:
                continue
        if search:
            hay = " ".join(str(c.get(k) or "") for k in ("contact_key", "tracking_raw", "marketer_code", "current_sale_code", "product_code", "market_code")).lower()
            if search not in hay:
                continue
        out.append(c)
    return out


def _filter_payments(payments: list[dict], req: dict, contact_by_key: dict[str, dict]) -> list[dict]:
    """Filters authoritative payments by multi-value or scalar dimensions (falling back to joined contact)."""
    products = _multi_vals(req, "product")
    markets = _multi_vals(req, "market")
    platforms = _multi_vals(req, "platform")
    marketers = _multi_vals(req, "marketer")
    sales = _multi_vals(req, "sale")
    sources = _multi_vals(req, "sourceGroup", "source")
    pages = _multi_vals(req, "page", "page", upper=True)
    campaigns = _multi_vals(req, "campaign")
    ads = _multi_vals(req, "ad")
    out = []
    for p in payments:
        c = contact_by_key.get(p.get("contact_key") or "") or {}
        if products and (p.get("product_code") or c.get("product_code") or "unknown").lower() not in products:
            continue
        if markets and (p.get("market_code") or c.get("market_code") or "unknown").lower() not in markets:
            continue
        if platforms:
            ch = (c.get("matched_provider") or p.get("channel") or c.get("channel") or "unknown").lower()
            if ch not in platforms:
                continue
        if marketers and (p.get("marketer_code") or c.get("marketer_code") or "unknown").lower() not in marketers:
            continue
        if sales and (p.get("sale_code") or c.get("current_sale_code") or "unknown").lower() not in sales:
            continue
        if sources and (c.get("source_group") or "unknown").lower() not in sources:
            continue
        if pages and _extract_contact_page(c) not in pages:
            continue
        if campaigns:
            cid = str(c.get("matched_campaign_id") or "").lower()
            prov = str(c.get("matched_provider") or c.get("channel") or "").lower()
            if not cid or (cid not in campaigns and f"{prov}|{cid}" not in campaigns):
                continue
        if ads:
            aid = str(c.get("matched_ad_id") or "").lower()
            prov = str(c.get("matched_provider") or c.get("channel") or "").lower()
            if not aid or (aid not in ads and f"{prov}|{aid}" not in ads):
                continue
        out.append(p)
    return out


def _contact_reached_level(c: dict, target_level: str) -> bool:
    """Evaluates level attainment truthfully: L4/L5 use verified test flags; snapshot levels tracked explicitly."""
    if target_level == "L4":
        return bool(c.get("l4_verified"))
    if target_level == "L5":
        return bool(c.get("l5_verified"))
    lvl = c.get("current_level")
    if not lvl or lvl not in LEVEL_RANK:
        return False
    return LEVEL_RANK[lvl] >= LEVEL_RANK[target_level]


def _summarize_contact_funnel(
    contacts: list[dict],
    payments_by_contact: dict[str, list[dict]],
    date_from: str,
    date_to: str,
    spend: float | None = None,
    c2b: int | None = None,
    period_revenue: float | None = None,
) -> dict[str, Any]:
    """Computes deduplicated C3, L1–L8, paid_any, cohort revenue, cost-per-stage, Business ROAS & PL."""
    c3_contacts = [c for c in contacts if c.get("has_mkt_source") and _in_range(c.get("mkt_created_at"), date_from, date_to)]
    l1_contacts = [c for c in contacts if c.get("has_sale_source") and _in_range(c.get("sale_intake_at") or c.get("mkt_created_at"), date_from, date_to)]

    c3_count = len(c3_contacts)
    l1_count = len(l1_contacts)

    # Cohort metrics evaluated strictly on the C3 Marketing cohort (numerator subset of denominator!)
    l2_cohort = sum(1 for c in c3_contacts if _contact_reached_level(c, "L2"))
    l3_cohort = sum(1 for c in c3_contacts if _contact_reached_level(c, "L3"))
    l4_verified_cohort = sum(1 for c in c3_contacts if c.get("l4_verified"))
    l4_snapshot_cohort = sum(1 for c in c3_contacts if _contact_reached_level(c, "L4") or (c.get("current_level") in ("L4", "L5", "L6", "L7", "L8")))
    l5_verified_cohort = sum(1 for c in c3_contacts if c.get("l5_verified"))
    l6_cohort = sum(1 for c in c3_contacts if _contact_reached_level(c, "L6"))

    paid_any_keys = set()
    l7_partial_keys = set()
    l8_full_keys = set()
    cohort_rev = 0.0
    for c in c3_contacts:
        ck = c["contact_key"]
        txs = payments_by_contact.get(ck) or []
        tx_sum = sum(_to_float(t.get("amount")) or 0.0 for t in txs)
        if tx_sum > 0:
            paid_any_keys.add(ck)
            cohort_rev += tx_sum
        lvl = c.get("current_level")
        has_full_tx = any(t.get("payment_status") == "full" for t in txs)
        if lvl == "L8" or has_full_tx:
            l8_full_keys.add(ck)
        elif lvl == "L7" or tx_sum > 0:
            l7_partial_keys.add(ck)

    paid_any = len(paid_any_keys)
    l7_count = len(l7_partial_keys)
    l8_count = len(l8_full_keys)

    effective_rev = period_revenue if period_revenue is not None else cohort_rev
    return {
        "spend": spend,
        "c2b": c2b,
        "c3": c3_count,
        "l1": l1_count,
        "l2": l2_cohort,
        "l3": l3_cohort,
        "l4": l4_verified_cohort,
        "l4_snapshot": l4_snapshot_cohort,
        "l5": l5_verified_cohort,
        "l6": l6_cohort,
        "l7": l7_count,
        "l8": l8_count,
        "paid_any": paid_any,
        "cohort_revenue": cohort_rev,
        "collected_revenue": effective_rev,
        "cost_per_c2b": _safe_div(spend, float(c2b) if c2b else None),
        "cost_per_c3": _safe_div(spend, float(c3_count) if c3_count else None),
        "cost_per_l2": _safe_div(spend, float(l2_cohort) if l2_cohort else None),
        "cost_per_l4": _safe_div(spend, float(l4_verified_cohort) if l4_verified_cohort else None),
        "cost_per_l8": _safe_div(spend, float(l8_count) if l8_count else None),
        "l2_per_c3": _safe_div(float(l2_cohort), float(c3_count) if c3_count else None),
        "l4_per_c3": _safe_div(float(l4_verified_cohort), float(c3_count) if c3_count else None),
        "l5_per_l4": _safe_div(float(l5_verified_cohort), float(l4_verified_cohort) if l4_verified_cohort else None),
        "l8_per_c3": _safe_div(float(l8_count), float(c3_count) if c3_count else None),
        "l8_per_l4": _safe_div(float(l8_count), float(l4_verified_cohort) if l4_verified_cohort else None),
        "business_roas": _safe_div(effective_rev, spend),
        "pl_pct": _safe_div(spend, effective_rev if effective_rev > 0 else None),
        "arpu_paid": _safe_div(cohort_rev, float(paid_any) if paid_any else None),
    }


def query_v6_overview(token: str, tenant: str, req: dict, fetcher=None) -> dict[str, Any]:
    """Executive Marketing & Sale Overview combining live Meta/TikTok Ads + Google Sheets Business Data."""
    today_iso = datetime.now(timezone.utc).date().isoformat()
    dr = req.get("dateRange") or {}
    date_from = str(dr.get("from") or (datetime.now(timezone.utc).date() - timedelta(days=29)).isoformat())
    date_to = str(dr.get("to") or today_iso)
    platform = str(req.get("platform") or "all").lower()
    platforms = [platform] if platform in ("meta", "tiktok") else ["meta", "tiktok"]

    ads_res = query_v5_ads(
        token,
        tenant,
        {
            "entityLevel": "account",
            "platforms": platforms,
            "dateRange": {"from": date_from, "to": date_to},
            "groupBy": "platform",
            "pagination": {"page": 1, "pageSize": 20},
        },
        fetcher=fetcher,
    )
    # V7 Fast Path: server-side PostgreSQL aggregation RPC (<150ms cold vs 13s full-table scan!)
    if fetcher is None and str(req.get("level") or "all").lower() == "all" and str(req.get("paymentStatus") or "all").lower() == "all" and str(req.get("timeInJapan") or "all").lower() == "all":
        try:
            sql_bi = supabase_request(
                "rpc/v7_query_bi_summary",
                token,
                {
                    "p_tenant_id": tenant,
                    "p_from": date_from,
                    "p_to": date_to,
                    "p_product": str(req.get("product") or "all"),
                    "p_market": str(req.get("market") or "all"),
                    "p_platform": platform,
                    "p_marketer": str(req.get("marketer") or "all"),
                    "p_sale": str(req.get("sale") or "all"),
                },
            )
            if isinstance(sql_bi, dict) and "funnel" in sql_bi:
                fn = sql_bi["funnel"] or {}
                ads_totals = ads_res.get("totals") or {}
                total_spend = _to_float(ads_totals.get("spend"))
                c3_n = int(fn.get("c3") or 0)
                l2_n = int(fn.get("l2") or 0)
                l4_n = int(fn.get("l4") or 0)
                l5_n = int(fn.get("l5") or 0)
                l8_n = int(fn.get("l8") or 0)
                paid_any_n = int(fn.get("paid_any") or 0)
                c2b_n = int(sql_bi.get("c2b") or 0)
                period_rev = _to_float(sql_bi.get("periodRevenue")) or 0.0
                cohort_rev = _to_float(fn.get("cohort_revenue")) or 0.0
                summary = {
                    "spend": total_spend,
                    "c2b": c2b_n if c2b_n > 0 else None,
                    "c3": c3_n,
                    "l1": int(fn.get("l1") or 0),
                    "l2": l2_n,
                    "l3": int(fn.get("l3") or 0),
                    "l4": l4_n,
                    "l5": l5_n,
                    "l6": int(fn.get("l6") or 0),
                    "l7": int(fn.get("l7") or 0),
                    "l8": l8_n,
                    "paid_any": paid_any_n,
                    "cohort_revenue": cohort_rev,
                    "collected_revenue": period_rev,
                    "cost_per_c2b": _safe_div(total_spend, float(c2b_n) if c2b_n else None),
                    "cost_per_c3": _safe_div(total_spend, float(c3_n) if c3_n else None),
                    "cost_per_l2": _safe_div(total_spend, float(l2_n) if l2_n else None),
                    "cost_per_l4": _safe_div(total_spend, float(l4_n) if l4_n else None),
                    "cost_per_l8": _safe_div(total_spend, float(l8_n) if l8_n else None),
                    "l2_per_c3": _safe_div(float(l2_n), float(c3_n) if c3_n else None),
                    "l4_per_c3": _safe_div(float(l4_n), float(c3_n) if c3_n else None),
                    "l5_per_l4": _safe_div(float(l5_n), float(l4_n) if l4_n else None),
                    "l8_per_c3": _safe_div(float(l8_n), float(c3_n) if c3_n else None),
                    "l8_per_l4": _safe_div(float(l8_n), float(l4_n) if l4_n else None),
                    "business_roas": _safe_div(period_rev, total_spend),
                    "pl_pct": _safe_div(total_spend, period_rev if period_rev > 0 else None),
                    "arpu_paid": _safe_div(cohort_rev, float(paid_any_n) if paid_any_n else None),
                    "reach": _to_float(ads_totals.get("reach")),
                    "impressions": _to_float(ads_totals.get("impressions")),
                    "clicks": _to_float(ads_totals.get("clicks")),
                    "platform_conversions": _to_float(ads_totals.get("conversions")),
                    "platform_roas": _to_float(ads_totals.get("roas")),
                    "currency": ads_totals.get("currency") or "VND",
                }
                sources = fetch_paginated(
                    token, "v_business_data_sources",
                    "id,source_kind,template_code,name,status,last_synced_at,source_max_date,row_counts",
                    "template_code.asc", tenant_id=f"eq.{tenant}",
                )
                qchecks = fetch_paginated(
                    token, "v_data_quality_checks",
                    "check_key,source_code,category,severity,title,detail,affected_count,status,detected_at",
                    "detected_at.desc", tenant_id=f"eq.{tenant}",
                )
                return {
                    "dateRange": {"from": date_from, "to": date_to},
                    "queryEngine": "postgres_rpc_v7",
                    "summary": summary,
                    "dailySeries": sql_bi.get("dailySeries") or [],
                    "byProduct": sql_bi.get("byProduct") or [],
                    "byMarketer": sql_bi.get("byMarketer") or [],
                    "sources": sources,
                    "qualityChecks": qchecks[:15],
                    "filterOptions": _sanitize_filter_options(sql_bi.get("filterOptions")),
                    "provisionalNotice": "Quy tắc L4/L5 (T2.1–T3), dedup C3 và phân biệt L7/L8 đang ở trạng thái tạm thời (Provisional) chờ Chủ sở hữu xác nhận.",
                }
        except Exception:
            pass

    ds = _load_v6_datasets(token, tenant, fetcher=fetcher)
    all_contacts_by_key = {c["contact_key"]: c for c in ds["contacts"]}
    contacts = _filter_contacts(ds["contacts"], req)
    payments = ds["payments"]
    messages = ds["messages"]

    payments_by_contact: dict[str, list[dict]] = defaultdict(list)
    for p in payments:
        payments_by_contact[p["contact_key"]].append(p)

    product_filter = str(req.get("product") or "all").lower()
    market_filter = str(req.get("market") or "all").lower()
    marketer_filter = str(req.get("marketer") or "all").lower()

    payments_in_period = [
        p for p in _filter_payments(payments, req, all_contacts_by_key)
        if _in_range(p.get("paid_at"), date_from, date_to)
    ]
    rev_by_day: dict[str, float] = defaultdict(float)
    for p in payments_in_period:
        rev_by_day[p["paid_at"]] += _to_float(p.get("amount")) or 0.0

    period_revenue = sum(_to_float(p.get("amount")) or 0.0 for p in payments_in_period)

    c2b_total = 0
    for m in messages:
        if not _in_range(m.get("event_date"), date_from, date_to):
            continue
        if platform != "all" and (m.get("channel") or "").lower() != platform:
            continue
        if market_filter != "all" and (m.get("market_code") or "unknown").lower() != market_filter:
            continue
        if marketer_filter != "all" and (m.get("marketer_code") or "").lower() != marketer_filter:
            continue
        c2b_total += int(m.get("message_count") or 0)

    ads_totals = ads_res.get("totals") or {}
    total_spend = _to_float(ads_totals.get("spend"))
    summary = _summarize_contact_funnel(
        contacts,
        payments_by_contact,
        date_from,
        date_to,
        spend=total_spend,
        c2b=c2b_total if messages else None,
        period_revenue=period_revenue,
    )
    summary["reach"] = _to_float(ads_totals.get("reach"))
    summary["impressions"] = _to_float(ads_totals.get("impressions"))
    summary["clicks"] = _to_float(ads_totals.get("clicks"))
    summary["platform_conversions"] = _to_float(ads_totals.get("conversions"))
    summary["platform_roas"] = _to_float(ads_totals.get("roas"))
    summary["currency"] = ads_totals.get("currency") or "VND"

    # Daily Spend vs Collected Revenue chart series
    spend_by_day = {pt["date"]: (_to_float(pt.get("spend")) or 0.0) for pt in (ads_res.get("timeSeries") or [])}
    c3_by_day: dict[str, int] = defaultdict(int)
    for c in contacts:
        d = c.get("mkt_created_at")
        if c.get("has_mkt_source") and _in_range(d, date_from, date_to):
            c3_by_day[d] += 1
    all_days = sorted(set(spend_by_day.keys()) | set(rev_by_day.keys()) | set(c3_by_day.keys()))
    daily_series = [
        {
            "date": d,
            "spend": spend_by_day.get(d, 0.0),
            "collected_revenue": rev_by_day.get(d, 0.0),
            "c3": c3_by_day.get(d, 0),
        }
        for d in all_days
    ]

    # Breakdowns by Product & Marketer
    by_product = []
    for prod in ("kaiwa", "jlpt", "unknown"):
        p_contacts = [c for c in contacts if (c.get("product_code") or "unknown").lower() == prod]
        p_rev = sum(_to_float(p.get("amount")) or 0.0 for p in payments_in_period if (p.get("product_code") or "unknown").lower() == prod)
        if not p_contacts and p_rev == 0:
            continue
        f = _summarize_contact_funnel(p_contacts, payments_by_contact, date_from, date_to, period_revenue=p_rev)
        by_product.append({"product": prod.upper(), **f})

    marketer_names = sorted({c["marketer_code"] for c in contacts if c.get("marketer_code") and _in_range(c.get("mkt_created_at"), date_from, date_to)})
    by_marketer = []
    for mkt in marketer_names[:20]:
        m_contacts = [c for c in contacts if c.get("marketer_code") == mkt]
        m_rev = sum(_to_float(p.get("amount")) or 0.0 for p in payments_in_period if p.get("marketer_code") == mkt)
        f = _summarize_contact_funnel(m_contacts, payments_by_contact, date_from, date_to, period_revenue=m_rev)
        by_marketer.append({"marketer": mkt, **f})
    by_marketer.sort(key=lambda x: x["c3"], reverse=True)

    # Available filter options
    all_marketers = sorted({c["marketer_code"] for c in ds["contacts"] if c.get("marketer_code")})
    all_sales = sorted({c["current_sale_code"] for c in ds["contacts"] if c.get("current_sale_code")})

    return {
        "dateRange": {"from": date_from, "to": date_to},
        "summary": summary,
        "dailySeries": daily_series,
        "platformRows": ads_res.get("rows") or [],
        "byProduct": by_product,
        "byMarketer": by_marketer,
        "sources": ds["sources"],
        "qualityChecks": ds["quality_checks"][:15],
        "filterOptions": _sanitize_filter_options({"marketers": all_marketers, "sales": all_sales}),
        "provisionalNotice": "Quy tắc L4/L5 (T2.1–T3), dedup C3 và phân biệt L7/L8 đang ở trạng thái tạm thời (Provisional) chờ Chủ sở hữu xác nhận.",
    }


def query_v6_bi(token: str, tenant: str, req: dict, fetcher=None) -> dict[str, Any]:
    """Unified V6 Marketing & Sale BI query (marketing, sale, quality, cohort, revenue)."""
    view = str(req.get("view") or "marketing").lower()
    if view == "performance":
        from v81_performance import query_v81_performance
        return query_v81_performance(token, tenant, req, fetcher=fetcher)
    if view == "facets":
        from v81_performance import query_v81_facets
        return query_v81_facets(token, tenant, req, fetcher=fetcher)
    today = datetime.now(timezone.utc).date()
    dr = req.get("dateRange") or {}
    date_from = str(dr.get("from") or (today - timedelta(days=29)).isoformat())
    date_to = str(dr.get("to") or today.isoformat())
    as_of_date = date.fromisoformat(str(req.get("asOfDate") or today.isoformat()))

    ds = _load_v6_datasets(token, tenant, fetcher=fetcher)
    payments = ds["payments"]
    payments_by_contact: dict[str, list[dict]] = defaultdict(list)
    for p in payments:
        payments_by_contact[p["contact_key"]].append(p)
    all_contacts_by_key = {c["contact_key"]: c for c in ds["contacts"]}
    contacts = _filter_contacts(ds["contacts"], req, payments_by_contact=payments_by_contact)
    time_perspective = str(req.get("timePerspective") or "marketing_cohort").lower()

    # Filter payments by Payment Date in range + all active BI filters (product/market/platform/marketer/sale)
    payments_in_period = [
        p for p in _filter_payments(payments, req, all_contacts_by_key)
        if _in_range(p.get("paid_at"), date_from, date_to)
    ]

    if view == "sale":
        # Group strictly by Sale (ALL sales dynamically — fixes thompt/B:H bug & NEVER duplicates Ad Spend!)
        sale_buckets: dict[str, list[dict]] = defaultdict(list)
        for c in contacts:
            if not c.get("has_sale_source"):
                continue
            ref_d = c.get("sale_intake_at") or c.get("mkt_created_at")
            if not _in_range(ref_d, date_from, date_to):
                continue
            sc = c.get("current_sale_code") or "unassigned"
            sale_buckets[sc].append(c)

        sale_rows = []
        for sale_code, s_contacts in sale_buckets.items():
            l1 = len(s_contacts)
            mkt_c3 = sum(1 for c in s_contacts if c.get("source_group") == "mkt")
            other_src = l1 - mkt_c3
            l2 = sum(1 for c in s_contacts if _contact_reached_level(c, "L2"))
            l3 = sum(1 for c in s_contacts if _contact_reached_level(c, "L3"))
            l4 = sum(1 for c in s_contacts if c.get("l4_verified"))
            l5 = sum(1 for c in s_contacts if c.get("l5_verified"))
            l6 = sum(1 for c in s_contacts if _contact_reached_level(c, "L6"))
            l7 = 0
            l8 = 0
            paid_any = 0
            cohort_rev = 0.0
            for c in s_contacts:
                txs = payments_by_contact.get(c["contact_key"]) or []
                amt = sum(_to_float(t.get("amount")) or 0.0 for t in txs)
                if amt > 0:
                    paid_any += 1
                    cohort_rev += amt
                if c.get("current_level") == "L8" or any(t.get("payment_status") == "full" for t in txs):
                    l8 += 1
                elif c.get("current_level") == "L7" or amt > 0:
                    l7 += 1

            period_rev = sum(_to_float(p.get("amount")) or 0.0 for p in payments_in_period if (p.get("sale_code") or "unassigned") == sale_code)
            sale_rows.append({
                "sale": sale_code,
                "l1": l1,
                "mkt_c3": mkt_c3,
                "non_mkt": other_src,
                "l2": l2,
                "l2_per_l1": _safe_div(float(l2), float(l1)),
                "l3": l3,
                "l4": l4,
                "l4_per_l3": _safe_div(float(l4), float(l3)),
                "l5": l5,
                "l5_per_l4": _safe_div(float(l5), float(l4)),
                "l6": l6,
                "l7": l7,
                "l8": l8,
                "l8_per_l4": _safe_div(float(l8), float(l4)),
                "l8_per_l1": _safe_div(float(l8), float(l1)),
                "paid_any": paid_any,
                "cohort_revenue": cohort_rev,
                "period_revenue": period_rev,
            })
        sale_rows.sort(key=lambda r: r["l1"], reverse=True)
        return {
            "view": "sale",
            "dateRange": {"from": date_from, "to": date_to},
            "spendNote": "Ad Spend is intentionally excluded at Sale grain to prevent multiplying spend across Sales.",
            "rows": sale_rows,
        }

    if view == "quality":
        scoped = [c for c in contacts if _in_range(c.get("mkt_created_at") or c.get("sale_intake_at"), date_from, date_to)]
        def group_quality(field: str):
            buckets: dict[str, list[dict]] = defaultdict(list)
            for c in scoped:
                buckets[str(c.get(field) or "unknown")].append(c)
            rows = []
            for label, grp in buckets.items():
                n = len(grp)
                l2 = sum(1 for c in grp if _contact_reached_level(c, "L2"))
                l4 = sum(1 for c in grp if c.get("l4_verified"))
                l8 = sum(1 for c in grp if c.get("current_level") == "L8")
                rows.append({
                    "group": label,
                    "contacts": n,
                    "share": _safe_div(float(n), float(len(scoped)) if scoped else None),
                    "l2": l2,
                    "l2_rate": _safe_div(float(l2), float(n)),
                    "l4": l4,
                    "l4_rate": _safe_div(float(l4), float(n)),
                    "l8": l8,
                    "l8_rate": _safe_div(float(l8), float(n)),
                })
            rows.sort(key=lambda x: x["contacts"], reverse=True)
            return rows

        return {
            "view": "quality",
            "dateRange": {"from": date_from, "to": date_to},
            "totalContacts": len(scoped),
            "byTimeInJapan": group_quality("time_in_japan_group"),
            "byMarket": group_quality("market_code"),
            "bySourceGroup": group_quality("source_group"),
            "byOccupation": group_quality("occupation")[:15],
            "byRejectReason": group_quality("reject_reason")[:15],
        }

    if view == "cohort":
        # Weekly C3 (or Sale L1) Cohort Conversion Matrix (D1 / D3 / D7 / D14 / D30) — unmatured cells MUST be None, NEVER 0%!
        cohort_scope = str(req.get("cohortScope") or req.get("scope") or "marketing").lower()
        metric_mode = str(req.get("metricMode") or "paid_any").lower()
        if metric_mode not in ("paid_any", "l8"):
            metric_mode = "paid_any"
        req_start = date.fromisoformat(date_from)
        req_end = date.fromisoformat(date_to)
        weekly: dict[str, list[dict]] = defaultdict(list)
        for c in contacts:
            if cohort_scope in ("sale_all", "sale_marketing"):
                if not c.get("has_sale_source"):
                    continue
                if cohort_scope == "sale_marketing" and c.get("source_group") != "mkt":
                    continue
                d_str = c.get("sale_intake_at") or c.get("mkt_created_at")
            else:
                if not c.get("has_mkt_source"):
                    continue
                d_str = c.get("mkt_created_at")
            if not _in_range(d_str, date_from, date_to):
                continue
            dt = date.fromisoformat(d_str)
            week_start = dt - timedelta(days=dt.weekday())
            weekly[week_start.isoformat()].append({**c, "_cohort_date": d_str})

        matrix = []
        for ws_iso in sorted(weekly.keys()):
            ws = date.fromisoformat(ws_iso)
            we = ws + timedelta(days=6)
            clamped_start = max(ws, req_start)
            clamped_end = min(we, req_end)
            cohort_list = weekly[ws_iso]
            n = len(cohort_list)
            row: dict[str, Any] = {
                "cohort": f"{clamped_start.isoformat()} .. {clamped_end.isoformat()}",
                "weekStart": ws_iso,
                "clampedStart": clamped_start.isoformat(),
                "clampedEnd": clamped_end.isoformat(),
                "c3": n,
                "cohortSize": n,
            }
            for horizon in (1, 3, 7, 14, 30):
                # Strict maturity rule: every contact in the clamped cohort bucket must have at least `horizon` elapsed days
                if (as_of_date - clamped_end).days < horizon:
                    row[f"d{horizon}_paid_rate"] = None
                    row[f"d{horizon}_l8_rate"] = None
                    row[f"d{horizon}_paid_count"] = None
                    row[f"d{horizon}_l8_count"] = None
                    row[f"d{horizon}_revenue"] = None
                    row[f"d{horizon}_mature"] = False
                    continue
                paid_cnt = 0
                l8_cnt = 0
                rev_sum = 0.0
                for c in cohort_list:
                    c_dt = date.fromisoformat(c["_cohort_date"])
                    cutoff = (c_dt + timedelta(days=horizon)).isoformat()
                    txs = [t for t in (payments_by_contact.get(c["contact_key"]) or []) if t.get("paid_at") and t["paid_at"] <= cutoff]
                    amt = sum(_to_float(t.get("amount")) or 0.0 for t in txs)
                    if amt > 0:
                        paid_cnt += 1
                        rev_sum += amt
                    if any(t.get("payment_status") == "full" for t in txs):
                        l8_cnt += 1
                row[f"d{horizon}_paid_rate"] = _safe_div(float(paid_cnt), float(n))
                row[f"d{horizon}_l8_rate"] = _safe_div(float(l8_cnt), float(n))
                row[f"d{horizon}_paid_count"] = paid_cnt
                row[f"d{horizon}_l8_count"] = l8_cnt
                row[f"d{horizon}_revenue"] = rev_sum
                row[f"d{horizon}_mature"] = True
            matrix.append(row)

        return {
            "view": "cohort",
            "cohortScope": cohort_scope,
            "metricMode": metric_mode,
            "maturityRule": "strict_all_members_eligible",
            "dateRange": {"from": date_from, "to": date_to},
            "asOfDate": as_of_date.isoformat(),
            "unsupportedFilters": _unsupported_v6_filters(req),
            "rows": matrix,
        }

    if view == "revenue":
        # Three strictly separated Revenue Views: Payment Date vs Contact Cohort vs Mapped Ads
        by_pay_date_prod: dict[str, dict] = defaultdict(lambda: {"transactions": 0, "unique_payers": set(), "amount": 0.0})
        by_pay_marketer: dict[str, dict] = defaultdict(lambda: {"transactions": 0, "unique_payers": set(), "amount": 0.0})
        by_pay_sale: dict[str, dict] = defaultdict(lambda: {"transactions": 0, "unique_payers": set(), "amount": 0.0})
        for p in payments_in_period:
            c_ref = all_contacts_by_key.get(p.get("contact_key") or "") or {}
            pr = (p.get("product_code") or c_ref.get("product_code") or "unknown").upper()
            amt = _to_float(p.get("amount")) or 0.0
            by_pay_date_prod[pr]["transactions"] += 1
            by_pay_date_prod[pr]["unique_payers"].add(p["contact_key"])
            by_pay_date_prod[pr]["amount"] += amt
            mk = (p.get("marketer_code") or c_ref.get("marketer_code") or "unknown")
            by_pay_marketer[mk]["transactions"] += 1
            by_pay_marketer[mk]["unique_payers"].add(p["contact_key"])
            by_pay_marketer[mk]["amount"] += amt
            sl = (p.get("sale_code") or c_ref.get("current_sale_code") or "unknown")
            by_pay_sale[sl]["transactions"] += 1
            by_pay_sale[sl]["unique_payers"].add(p["contact_key"])
            by_pay_sale[sl]["amount"] += amt
        payment_date_rows = [
            {"product": k, "transactions": v["transactions"], "uniquePayers": len(v["unique_payers"]), "amount": v["amount"]}
            for k, v in sorted(by_pay_date_prod.items())
        ]
        by_marketer_rows = sorted(
            [{"marketer": k, "transactions": v["transactions"], "uniquePayers": len(v["unique_payers"]), "amount": v["amount"]} for k, v in by_pay_marketer.items()],
            key=lambda x: x["amount"],
            reverse=True,
        )[:30]
        by_sale_rows = sorted(
            [{"sale": k, "transactions": v["transactions"], "uniquePayers": len(v["unique_payers"]), "amount": v["amount"]} for k, v in by_pay_sale.items()],
            key=lambda x: x["amount"],
            reverse=True,
        )[:30]

        cohort_by_prod: dict[str, dict] = defaultdict(lambda: {"c3": 0, "paid_any": 0, "l8": 0, "amount": 0.0})
        for c in contacts:
            if not c.get("has_mkt_source") or not _in_range(c.get("mkt_created_at"), date_from, date_to):
                continue
            pr = (c.get("product_code") or "unknown").upper()
            cohort_by_prod[pr]["c3"] += 1
            txs = [t for t in (payments_by_contact.get(c["contact_key"]) or []) if t.get("paid_at") and t["paid_at"] <= as_of_date.isoformat()]
            amt = sum(_to_float(t.get("amount")) or 0.0 for t in txs)
            if amt > 0:
                cohort_by_prod[pr]["paid_any"] += 1
                cohort_by_prod[pr]["amount"] += amt
            if c.get("current_level") == "L8" or any(t.get("payment_status") == "full" for t in txs):
                cohort_by_prod[pr]["l8"] += 1
        cohort_rows = [{"product": k, **v} for k, v in sorted(cohort_by_prod.items())]

        contact_map = {c["contact_key"]: c for c in contacts}
        by_ad: dict[str, dict] = defaultdict(lambda: {"provider": None, "tracking": "", "transactions": 0, "amount": 0.0, "payers": set()})
        unmapped_rev = 0.0
        for p in payments_in_period:
            c = contact_map.get(p["contact_key"])
            amt = _to_float(p.get("amount")) or 0.0
            is_verified_link = bool(c and (c.get("matched_ad_id") or c.get("matched_campaign_id")) and c.get("match_tier") in (1, 2, 3, 7))
            if is_verified_link:
                key = c.get("matched_ad_id") or c.get("matched_campaign_id")
                by_ad[key]["provider"] = c.get("matched_provider")
                by_ad[key]["tracking"] = c.get("tracking_raw") or key
                by_ad[key]["transactions"] += 1
                by_ad[key]["amount"] += amt
                by_ad[key]["payers"].add(p["contact_key"])
            else:
                unmapped_rev += amt
        all_mapped_total = sum(v["amount"] for v in by_ad.values())
        mapped_ad_rows = sorted(
            [
                {"entityId": k, "provider": v["provider"], "tracking": v["tracking"], "transactions": v["transactions"], "uniquePayers": len(v["payers"]), "amount": v["amount"]}
                for k, v in by_ad.items()
            ],
            key=lambda x: x["amount"],
            reverse=True,
        )[:40]

        payment_date_total = sum(r["amount"] for r in payment_date_rows)
        reconciliation_delta = round(payment_date_total - (all_mapped_total + unmapped_rev), 2)
        return {
            "view": "revenue",
            "dateRange": {"from": date_from, "to": date_to},
            "asOfDate": as_of_date.isoformat(),
            "paymentDateTotal": payment_date_total,
            "paymentTransactions": len(payments_in_period),
            "uniquePayers": len({p["contact_key"] for p in payments_in_period}),
            "cohortTotal": sum(r["amount"] for r in cohort_rows),
            "mappedAdsTotal": all_mapped_total,
            "unmappedPaymentTotal": unmapped_rev,
            "reconciliation": {
                "paymentDateTotal": payment_date_total,
                "linkedTotal": all_mapped_total,
                "unlinkedTotal": unmapped_rev,
                "delta": reconciliation_delta,
                "balanced": abs(reconciliation_delta) < 0.01,
            },
            "byPaymentDate": payment_date_rows,
            "byContactCohort": cohort_rows,
            "byMappedAds": mapped_ad_rows,
            "byMarketer": by_marketer_rows,
            "bySale": by_sale_rows,
            "unsupportedFilters": _unsupported_v6_filters(req),
        }

    # Default view == "marketing": breakdown by marketer, channel, market, product
    group_dim = str(req.get("groupDim") or "marketer_code")
    if group_dim not in ("marketer_code", "channel", "market_code", "product_code", "tracking_raw"):
        group_dim = "marketer_code"

    grouped: dict[str, list[dict]] = defaultdict(list)
    for c in contacts:
        if c.get("has_mkt_source") and _in_range(c.get("mkt_created_at"), date_from, date_to):
            grouped[str(c.get(group_dim) or "unknown")].append(c)

    rows = []
    for dim_val, g_contacts in grouped.items():
        rev = sum(
            _to_float(p.get("amount")) or 0.0
            for p in payments_in_period
            if str(p.get(group_dim if group_dim != "tracking_raw" else "tracking_raw") or "unknown") == dim_val
        )
        f = _summarize_contact_funnel(g_contacts, payments_by_contact, date_from, date_to, period_revenue=rev)
        rows.append({"dimension": dim_val, **f})
    rows.sort(key=lambda x: x["c3"], reverse=True)

    return {
        "view": "marketing",
        "groupDim": group_dim,
        "dateRange": {"from": date_from, "to": date_to},
        "rows": rows[:150],
    }


def enrich_ads_with_business_metrics(
    token: str,
    tenant: str,
    ads_response: dict[str, Any],
    fetcher=None,
) -> dict[str, Any]:
    """Attaches full mapped Business Funnel metrics (C2B, C3, L1-L8, Paid-Any, Costs, Rates, Revenue, ROAS, PL, ARPU, KPI) onto V5 Ads rows."""
    fetch = fetcher or fetch_paginated
    dr = ads_response.get("dateRange") or {}
    date_from = str(dr.get("from") or "")
    date_to = str(dr.get("to") or "")
    entity_level = ads_response.get("entityLevel") or "campaign"

    # Fast indexed date-window fetch when cache is cold (avoids pulling all 38k historical rows!)
    cached_ds = None
    if fetcher is None:
        with _V6_CACHE_LOCK:
            hit = _V6_DATASET_CACHE.get(tenant)
            if hit and (time.monotonic() - hit[0]) < _V6_CACHE_TTL_SEC:
                cached_ds = hit[1]

    if cached_ds is not None:
        contacts = [c for c in cached_ds["contacts"] if c.get("has_mkt_source") and _in_range(c.get("mkt_created_at"), date_from, date_to)]
        payments_list = cached_ds["payments"]
        messages_list = [m for m in cached_ds["messages"] if _in_range(m.get("event_date"), date_from, date_to)]
    elif fetcher is None and date_from and date_to:
        contacts = fetch(
            token,
            "v_business_contacts",
            "contact_key,mkt_created_at,marketer_code,product_code,market_code,channel,tracking_raw,"
            "matched_provider,matched_ad_id,matched_campaign_id,match_tier,current_level,"
            "l4_verified,l5_verified,has_mkt_source,has_sale_source",
            "mkt_created_at.desc",
            tenant_id=f"eq.{tenant}",
            has_mkt_source="eq.true",
            mkt_created_at=[f"gte.{date_from}", f"lte.{date_to}"],
        )
        messages_list = fetch(
            token,
            "v_message_events",
            "event_date,channel,tracking_key,message_count",
            "event_date.desc",
            tenant_id=f"eq.{tenant}",
            event_date=[f"gte.{date_from}", f"lte.{date_to}"],
        )
        # Only load payments for contacts in this window (or paid_at in window) — tiny & index-backed!
        payments_list = fetch(
            token,
            "v_business_payments",
            "contact_key,paid_at,amount,payment_status",
            "paid_at.desc",
            tenant_id=f"eq.{tenant}",
            is_authoritative="eq.true",
            paid_at=f"gte.{date_from}",
        )
    else:
        ds = _load_v6_datasets(token, tenant, fetcher=fetch)
        contacts = [c for c in ds["contacts"] if c.get("has_mkt_source") and _in_range(c.get("mkt_created_at"), date_from, date_to)]
        payments_list = ds["payments"]
        messages_list = [m for m in ds["messages"] if _in_range(m.get("event_date"), date_from, date_to)]

    policies = load_kpi_policies(fetch, token, tenant)

    payments_by_contact: dict[str, list[dict]] = defaultdict(list)
    for p in payments_list:
        payments_by_contact[p["contact_key"]].append(p)

    # Index C2B messages by tracking_key (lowercase) and channel
    c2b_by_tracking: dict[str, int] = defaultdict(int)
    c2b_by_channel: dict[str, int] = defaultdict(int)
    for m in messages_list:
        cnt = int(m.get("message_count") or 0)
        tk = str(m.get("tracking_key") or "").strip().lower()
        ch = str(m.get("channel") or "").strip().lower()
        if tk and tk != "unknown":
            c2b_by_tracking[tk] += cnt
        if ch in ("meta", "tiktok"):
            c2b_by_channel[ch] += cnt

    # Index contacts strictly by verified links or exact tracking name
    by_campaign: dict[str, list[dict]] = defaultdict(list)
    by_ad: dict[str, list[dict]] = defaultdict(list)
    by_name: dict[str, list[dict]] = defaultdict(list)
    by_provider: dict[str, list[dict]] = defaultdict(list)

    for c in contacts:
        tier = c.get("match_tier")
        verified = tier in (1, 2, 3, 7)
        if verified and c.get("matched_campaign_id"):
            by_campaign[c["matched_campaign_id"]].append(c)
        if verified and c.get("matched_ad_id"):
            by_ad[c["matched_ad_id"]].append(c)
        if c.get("tracking_raw"):
            by_name[c["tracking_raw"].strip().lower()].append(c)
        prov = c.get("matched_provider") or c.get("channel")
        if prov in ("meta", "tiktok"):
            by_provider[prov].append(c)

    ALL_BIZ_KEYS = (
        "c2b", "c3", "l1", "l2", "l3", "l4", "l5", "l6", "l7", "l8", "paid_any",
        "cost_per_c2b", "cost_per_c3", "cost_per_l2", "cost_per_l4", "cost_per_l8",
        "l2_per_c3", "l4_per_c3", "l5_per_l4", "l8_per_c3", "l8_per_l4",
        "collected_revenue", "business_roas", "pl_pct", "arpu_paid",
        "kpi_target_c3", "kpi_achievement_c3",
    )

    for row in ads_response.get("rows") or []:
        eid = str(row.get("entity_id") or "")
        ename_low = str(row.get("name") or "").strip().lower()
        prov = str(row.get("provider") or "")
        matched_list: list[dict] = []
        row_c2b: int | None = None
        if entity_level == "campaign":
            matched_list = by_campaign.get(eid) or by_name.get(ename_low) or []
            row_c2b = c2b_by_tracking.get(ename_low) or None
        elif entity_level in ("ad", "creative"):
            matched_list = by_ad.get(eid) or by_name.get(ename_low) or []
            row_c2b = c2b_by_tracking.get(ename_low) or None
        elif entity_level == "account" and ads_response.get("groupBy") == "platform":
            matched_list = by_provider.get(prov) or []
            row_c2b = c2b_by_channel.get(prov) or None

        spend = _to_float(row.get("spend"))
        if matched_list or row_c2b:
            f = _summarize_contact_funnel(matched_list, payments_by_contact, date_from, date_to, spend=spend, c2b=row_c2b)
            for mk in ALL_BIZ_KEYS:
                if mk == "collected_revenue":
                    row[mk] = f["cohort_revenue"] if f["paid_any"] > 0 else None
                elif mk not in ("kpi_target_c3", "kpi_achievement_c3"):
                    row[mk] = f.get(mk)
        else:
            for mk in ALL_BIZ_KEYS:
                row.setdefault(mk, None)
        # Matched records alone do not attest coverage across the complete provider window.
        attach_kpis(row, date_range=dr, policies=policies)
        c3_kpi = row["kpi"]["cost_per_c3"]
        row["kpi_target_c3"] = c3_kpi["lower"]
        row["kpi_achievement_c3"] = _safe_div(c3_kpi["lower"], row.get("cost_per_c3")) if c3_kpi["status"] in ("GOOD", "WARNING", "BAD") else None

    return ads_response


def evaluate_v6_alerts_and_rules(token: str, tenant: str, req: dict, fetcher=None) -> dict[str, Any]:
    """Deterministic Monitoring & Rule Evaluation Engine across 6 alert categories + freshness guards."""
    fetch = fetcher or fetch_paginated
    today = datetime.now(timezone.utc).date()
    dr = req.get("dateRange") or {}
    date_from = str(dr.get("from") or (today - timedelta(days=6)).isoformat())
    date_to = str(dr.get("to") or today.isoformat())

    ds = _load_v6_datasets(token, tenant, fetcher=fetcher)
    rules = fetch(
        token,
        "v_optimization_rules",
        "id,name,rule_type,scope,entity_level,conditions,observation_days,min_evidence,action_type,execution_mode,cooldown_minutes,limits,enabled,last_evaluated_at",
        "created_at.desc",
        tenant_id=f"eq.{tenant}",
    )
    recs = fetch(
        token,
        "v_optimization_recommendations",
        "id,source,category,severity,rule_id,entity_ref,title,summary,evidence,proposed_action,preconditions,status,created_at",
        "created_at.desc",
        tenant_id=f"eq.{tenant}",
    )
    actions = fetch(
        token,
        "v_optimization_actions",
        "id,recommendation_id,rule_id,provider,entity_id,action_type,idempotency_key,status,before_state,after_state,note,created_at",
        "created_at.desc",
        tenant_id=f"eq.{tenant}",
    )

    ads_camp = query_v5_ads(
        token,
        tenant,
        {
            "entityLevel": "campaign",
            "platforms": ["meta", "tiktok"],
            "dateRange": {"from": date_from, "to": date_to},
            "pagination": {"page": 1, "pageSize": 100},
        },
        fetcher=fetcher,
    )
    enrich_ads_with_business_metrics(token, tenant, ads_camp, fetcher=fetcher)

    live_alerts: list[dict[str, Any]] = []

    # 1. Data Quality & Freshness Alerts (hard safety precondition!)
    stale_sources = False
    now_utc = datetime.now(timezone.utc)
    for src in ds["sources"]:
        last_sync = src.get("last_synced_at")
        if not last_sync:
            stale_sources = True
            live_alerts.append({
                "id": f"stale:{src['template_code']}",
                "category": "data_quality",
                "severity": "critical",
                "title": f"{src['name']} has never synced",
                "summary": "Business optimization rules depending on Sheets data are paused until fresh sync completes.",
                "deepLink": "/dashboard/marcom/sources",
                "evidence": {"template": src["template_code"]},
            })
        else:
            try:
                ts = datetime.fromisoformat(str(last_sync).replace("Z", "+00:00"))
                age_min = int((now_utc - ts).total_seconds() / 60)
                max_age = max(60, int(src.get("sync_interval_minutes") or 5) * 12)
                if age_min > max_age:
                    stale_sources = True
                    live_alerts.append({
                        "id": f"stale:{src['template_code']}",
                        "category": "data_quality",
                        "severity": "warning",
                        "title": f"{src['name']} data is {age_min} min old",
                        "summary": "Auto-optimization rules depending on Sheets are paused until next sync.",
                        "deepLink": "/dashboard/marcom/sources",
                        "evidence": {"age_minutes": age_min, "source_max_date": src.get("source_max_date")},
                    })
            except ValueError:
                pass

    for dq in ds["quality_checks"][:6]:
        if dq.get("affected_count", 0) > 0:
            live_alerts.append({
                "id": f"dq:{dq['check_key']}",
                "category": "data_quality",
                "severity": dq.get("severity") or "warning",
                "title": dq["title"],
                "summary": dq["detail"],
                "deepLink": "/dashboard/marcom/sources",
                "evidence": {"affected_count": dq["affected_count"]},
            })

    # 2. Ads Performance & Business Efficiency Alerts (Spend without conversions / High Cost C3 / Strong Scale Candidate)
    for row in ads_camp.get("rows") or []:
        row_cov = row.get("coverage") if isinstance(row.get("coverage"), dict) else {}
        if row_cov.get("optimizationEligible") is False or row_cov.get("populationCompatible") is False:
            continue
        spend = _to_float(row.get("spend")) or 0.0
        conv = _to_float(row.get("conversions"))
        c3 = _to_float(row.get("c3"))
        cost_c3 = _to_float(row.get("cost_per_c3"))
        kpi = row.get("kpi") or {}
        c3_kpi = kpi.get("cost_per_c3") or {}
        pl_kpi = kpi.get("pl_pct") or {}
        if c3_kpi.get("status") in ("INSUFFICIENT_DATA", "UNAVAILABLE") and pl_kpi.get("status") in ("INSUFFICIENT_DATA", "UNAVAILABLE"):
            continue
        l2_rate = _to_float(row.get("l2_per_c3"))
        b_roas = _to_float(row.get("business_roas"))
        eid = row.get("entity_id")
        prov = row.get("provider")
        deep = f"/dashboard/marcom/explorer?level=campaign&platform={prov}&campaignId={eid}&from={date_from}&to={date_to}"

        if spend >= 1_000_000 and conv == 0 and c3_kpi.get("warning") == "NO_CONTACTS":
            live_alerts.append({
                "id": f"nospendconv:{prov}:{eid}",
                "category": "budget_monitoring",
                "severity": "critical",
                "title": f"Chi tiêu cao nhưng chưa ghi nhận chuyển đổi: {row['name'][:60]}",
                "summary": f"Spent {spend:,.0f} VND in {date_from}..{date_to} with 0 platform conversions and 0 mapped C3. Kiểm tra mã theo dõi trước khi cân nhắc tạm dừng.",
                "deepLink": deep,
                "evidence": {"spend": spend, "conversions": conv, "c3": c3, "provider": prov},
            })
        elif cost_c3 is not None and c3_kpi.get("status") == "BAD" and (c3 or 0) >= 5:
            live_alerts.append({
                "id": f"highc3:{prov}:{eid}",
                "category": "ads_performance",
                "severity": "warning",
                "title": f"Giá C3 vượt ngưỡng ({cost_c3:,.0f} VND) · {row['name'][:55]}",
                "summary": f"Giá C3 vượt ngưỡng áp dụng trong kỳ, dựa trên {int(c3 or 0)} contact đã đối soát.",
                "deepLink": deep,
                "evidence": {"spend": spend, "c3": c3, "cost_per_c3": cost_c3, "kpi": c3_kpi},
            })
        if l2_rate is not None and (c3 or 0) >= 8 and l2_rate < 0.45:
            live_alerts.append({
                "id": f"lowqual:{prov}:{eid}",
                "category": "contact_quality",
                "severity": "warning",
                "title": f"Low Contact Quality (L2/C3 {l2_rate*100:.1f}%): {row['name'][:50]}",
                "summary": "High proportion of unqualified contacts; review ad creative hook and targeting.",
                "deepLink": deep,
                "evidence": {"c3": c3, "l2_per_c3": l2_rate},
            })
        if b_roas is not None and b_roas >= 3.0 and spend >= 1_000_000 and pl_kpi.get("status") == "GOOD":
            live_alerts.append({
                "id": f"scale:{prov}:{eid}",
                "category": "revenue",
                "severity": "opportunity",
                "title": f"Scale Candidate (Business ROAS {b_roas:.2f}x): {row['name'][:50]}",
                "summary": f"ROAS thực thu cao với {spend:,.0f} đ chi tiêu. Kiểm tra nhóm khách đã đủ thời gian theo dõi trước khi cân nhắc tăng ngân sách.",
                "deepLink": deep,
                "evidence": {"spend": spend, "business_roas": b_roas, "collected_revenue": row.get("collected_revenue")},
            })

    return {
        "dateRange": {"from": date_from, "to": date_to},
        "staleSources": stale_sources,
        "automationWriteStatus": {
            "meta_mcp_write": "DISABLED_UNVERIFIED_SCOPE",
            "tiktok_mcp_write": "DISABLED_READ_ONLY_MCP",
            "policy": "Read-only by default. Level 3/4 mutations require explicit provider write-scope audit and Owner confirmation.",
        },
        "alerts": live_alerts[:30],
        "rules": rules,
        "recommendations": recs[:30],
        "actions": actions[:30],
    }


def backtest_v6_rule(token: str, tenant: str, req: dict, fetcher=None) -> dict[str, Any]:
    """Point-in-time Rule Backtesting over historical days with ZERO future leakage."""
    metric = str(req.get("metric") or "cpa")
    if metric in KPI_BANDS:
        return {"status": "insufficient_data", "triggers": [], "triggeredCount": None,
                "disclaimer": "Chưa đủ dữ liệu lịch sử theo thời điểm để kiểm thử quy tắc KPI kinh doanh."}
    operator = str(req.get("operator") or "gt")
    threshold = float(req.get("threshold") or 150000)
    min_spend = float(req.get("minSpend") or 300000)
    obs_days = max(1, min(30, int(req.get("observationDays") or 3)))
    lookback = max(7, min(60, int(req.get("lookbackDays") or 21)))
    today = datetime.now(timezone.utc).date()
    start_iso = (today - timedelta(days=lookback + obs_days)).isoformat()
    end_iso = today.isoformat()

    fetch = fetcher or fetch_paginated
    facts = fetch(
        token,
        "v_ad_fact_daily",
        "provider,account_id,entity_id,report_date,spend,impressions,clicks,conversions",
        "report_date.asc",
        tenant_id=f"eq.{tenant}",
        source_type="eq.live",
        entity_level="eq.campaign",
        report_date=[f"gte.{start_iso}", f"lte.{end_iso}"],
    )
    entities = fetch(
        token,
        "v_ad_entities",
        "provider,entity_id,name",
        "entity_id.asc",
        tenant_id=f"eq.{tenant}",
        source_type="eq.live",
        entity_level="eq.campaign",
    )
    name_map = {(e["provider"], e["entity_id"]): e.get("name") or e["entity_id"] for e in entities}

    by_entity: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for f in facts:
        by_entity[(f["provider"], f["entity_id"])].append(f)

    triggers: list[dict] = []
    later_converted_count = 0

    for (prov, eid), rows in by_entity.items():
        def _rdate(row: dict) -> str:
            return str(row.get("source_date") or row.get("report_date") or "")

        rows.sort(key=_rdate)
        # Step through historical evaluation dates (point-in-time: ONLY rows <= eval_day!)
        eval_days = sorted({_rdate(r) for r in rows if _rdate(r)})
        already_triggered = False
        for ev_day_str in eval_days:
            if already_triggered:
                break
            ev_dt = date.fromisoformat(ev_day_str)
            win_start = (ev_dt - timedelta(days=obs_days - 1)).isoformat()
            # Strictly point-in-time window [win_start, ev_day_str]
            win_rows = [r for r in rows if win_start <= _rdate(r) <= ev_day_str]
            spend = sum(_to_float(r.get("spend")) or 0.0 for r in win_rows)
            if spend < min_spend:
                continue
            impr = sum(_to_float(r.get("impressions")) or 0.0 for r in win_rows)
            clicks = sum(_to_float(r.get("clicks")) or 0.0 for r in win_rows)
            conv = sum(_to_float(r.get("conversions")) or 0.0 for r in win_rows)

            if metric == "cpa":
                val = _safe_div(spend, conv) if conv > 0 else spend  # 0 conv with high spend treated as exceeding CPA cap
            elif metric == "cpc":
                val = _safe_div(spend, clicks)
            elif metric == "ctr":
                val = (_safe_div(clicks, impr) or 0.0) * 100.0
            else:
                val = spend

            if val is None:
                continue
            fired = (val > threshold) if operator == "gt" else (val < threshold)
            if fired:
                already_triggered = True
                # Check subsequent performance AFTER ev_day_str (diagnostic ONLY — never used to trigger!)
                later_rows = [r for r in rows if _rdate(r) > ev_day_str]
                later_conv = sum(_to_float(r.get("conversions")) or 0.0 for r in later_rows)
                if later_conv > 0:
                    later_converted_count += 1
                triggers.append({
                    "provider": prov,
                    "entityId": eid,
                    "name": name_map.get((prov, eid), eid),
                    "evalDate": ev_day_str,
                    "windowSpend": spend,
                    "windowConversions": conv,
                    "metricValue": val,
                    "laterConversions": later_conv,
                })

    return {
        "rulePreview": {"metric": metric, "operator": operator, "threshold": threshold, "minSpend": min_spend, "observationDays": obs_days, "lookbackDays": lookback},
        "entitiesEvaluated": len(by_entity),
        "triggeredCount": len(triggers),
        "laterConvertedCount": later_converted_count,
        "potentialFalsePositiveRate": _safe_div(float(later_converted_count), float(len(triggers)) if triggers else None),
        "triggers": sorted(triggers, key=lambda x: x["windowSpend"], reverse=True)[:25],
        "disclaimer": "Point-in-time diagnostic backtest (zero future leakage). Measures rule sensitivity, not counterfactual revenue impact.",
    }


def run_v6_ai_agent_query(token: str, tenant: str, req: dict, fetcher=None) -> dict[str, Any]:
    """Deterministic Read-Only Marketing Intelligence Agent executing typed PostgreSQL BI tools (zero PII, prompt-injection safe)."""
    question = str(req.get("question") or "").strip()[:500]
    today = datetime.now(timezone.utc).date()
    dr = req.get("dateRange") or {}
    date_from = str(dr.get("from") or (today - timedelta(days=29)).isoformat())
    date_to = str(dr.get("to") or today.isoformat())

    q_low = question.lower()
    tools_used: list[str] = []
    findings: list[dict[str, Any]] = []

    # Query the same aggregate context as the business workspace before composing findings.
    context = {key: req[key] for key in ("scope", "filters", "conditions", "metricConditions", "groupBy") if key in req}
    overview = query_v6_bi(token, tenant, {
        **context, "view": "performance", "dateRange": {"from": date_from, "to": date_to},
        "sections": [{"key": "marketers", "scope": "marketing", "groupBy": ["marketer"]}],
        "pagination": {"page": 1, "pageSize": 10},
    }, fetcher=fetcher)
    tools_used.append("query_marketing_funnel")
    summary = overview["summary"]

    answer_lines: list[str] = []
    answer_lines.append(
        f"Phân tích dữ liệu thực tế từ PostgreSQL kỳ **{date_from} → {date_to}** "
        f"(Meta + TikTok Ads kết hợp Google Sheets MKT/SALE):"
    )
    spend_v = summary.get("spend")
    c3_v = summary.get("c3")
    rev_v = summary.get("collected_revenue")
    cost_c3 = summary.get("cost_per_c3")
    pl = summary.get("pl_pct")
    kpi = summary["kpi"]

    def shown(value, fmt, suffix=""):
        return f"{value:{fmt}}{suffix}" if value is not None else "—"

    answer_lines.append(
        f"- **Tổng quan:** Chi phí Ads `{shown(spend_v, ',.0f', ' VND')}`, C3 đã lọc trùng `{shown(c3_v, ',')}`, "
        f"Giá C3 `{shown(cost_c3, ',.0f', ' VND')}` ({kpi['cost_per_c3']['label']}), "
        f"L4 (lịch test) `{shown(summary.get('l4'), ',')}`, L8 (đóng đủ) `{shown(summary.get('l8'), ',')}`, "
        f"Học phí thực thu `{shown(rev_v, ',.0f', ' VND')}`, PL `{shown(pl, '.1%')}` ({kpi['pl_pct']['label']})."
    )

    if any(k in q_low for k in ("sale", "nhân sự", "chăm sóc", "l4", "l8", "thompt", "duyen", "trang")):
        sale_bi = query_v6_bi(token, tenant, {"view": "sale", "dateRange": {"from": date_from, "to": date_to}}, fetcher=fetcher)
        tools_used.append("query_sale_funnel")
        top_sales = sale_bi.get("rows") or []
        if top_sales:
            top3 = ", ".join(f"{r['sale']} ({r['l1']} L1, {r['l4']} L4, {r['period_revenue']:,.0f} đ)" for r in top_sales[:5])
            answer_lines.append(f"- **Top Sale trong kỳ (không cộng thiếu cột):** {top3}.")
            findings.append({"title": "Sale Performance Snapshot", "rows": top_sales[:8]})

    if any(k in q_low for k in ("chất lượng", "quality", "nhật", "dưới 3 tháng", "l2", "từ chối")):
        qual_bi = query_v6_bi(token, tenant, {"view": "quality", "dateRange": {"from": date_from, "to": date_to}}, fetcher=fetcher)
        tools_used.append("check_contact_quality")
        tij = qual_bi.get("byTimeInJapan") or []
        tij_txt = ", ".join(f"{r['group']}: {r['contacts']}" for r in tij[:4])
        answer_lines.append(f"- **Chất lượng theo thời gian qua Nhật:** {tij_txt or 'Chưa có dữ liệu'}.")
        findings.append({"title": "Contact Quality Breakdown", "rows": tij})

    if any(k in q_low for k in ("cohort", "d7", "d14", "d30", "trưởng thành", "chu kỳ")):
        coh = query_v6_bi(token, tenant, {"view": "cohort", "dateRange": {"from": date_from, "to": date_to}}, fetcher=fetcher)
        tools_used.append("query_cohort_performance")
        findings.append({"title": "Weekly Cohort Matrix (D1/D7/D14/D30)", "rows": coh.get("rows") or []})
        answer_lines.append(f"- **Phân tích Cohort:** Đã tính {len(coh.get('rows') or [])} tuần cohort (các ô chưa đủ tuổi giữ nguyên `—`, không làm tròn về `0%`).")

    # Always check Ads anomalies & recommendations
    alerts_res = evaluate_v6_alerts_and_rules(token, tenant, {"dateRange": {"from": date_from, "to": date_to}}, fetcher=fetcher)
    tools_used.extend(["query_ads_performance", "evaluate_rule"])
    alerts = alerts_res.get("alerts") or []
    crit = [a for a in alerts if a["severity"] == "critical"]
    opp = [a for a in alerts if a["severity"] == "opportunity"]
    if crit:
        answer_lines.append(f"- **Cảnh báo cần kiểm tra ngay ({len(crit)}):** " + "; ".join(a["title"] for a in crit[:3]))
    if opp:
        answer_lines.append(f"- **Cơ hội tăng ngân sách ({len(opp)}):** " + "; ".join(a["title"] for a in opp[:3]))
    marketers = (overview.get("sections") or {}).get("marketers", {}).get("rows") or []
    if marketers:
        mk_txt = ", ".join(f"{m['marketer']} ({shown(m.get('c3'), ',', ' C3')}, {shown(m.get('collected_revenue'), ',.0f', ' đ')})" for m in marketers[:5])
        answer_lines.append(f"- **Theo Marketer:** {mk_txt}.")

    return {
        "question": question,
        "dateRange": {"from": date_from, "to": date_to},
        "toolsUsed": tools_used,
        "kpi": kpi,
        "answerMarkdown": "\n".join(answer_lines),
        "alertsPreview": alerts[:6],
        "findings": findings,
        "safetyNote": "Read-only analytical response strictly grounded in PostgreSQL data. Zero customer PII passed; no live ad mutations executed.",
    }
