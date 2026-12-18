"""Validated business performance view of the existing V6 reporting engine."""

from __future__ import annotations

from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
import json
import math
import re
import threading
import time

from v5_reporting import _accumulate, _new_bucket, finalize_metrics, fetch_paginated
from v8_1_ad_classification import MARKETER_CODES, PAGE_CODES, SALE_CODES, classify_ad_hierarchy, classify_ad_name
from v81_kpi import attach_kpis, load_kpi_policies
from v6_sheets_connector import _normalize_marketer, _normalize_sale


DIMENSIONS = {
    "platform": "Kênh", "marketer": "Nhân sự Marketing", "sale": "Nhân sự Sale",
    "page": "Page", "product": "Sản phẩm", "market": "Thị trường", "source": "Nguồn contact",
    "account": "Tài khoản", "campaign": "Chiến dịch", "adset": "Nhóm quảng cáo", "ad": "Quảng cáo",
    "tracking": "Mã quảng cáo",
}
DIMENSION_VALUES = {
    "platform": {"meta": "Meta Ads", "tiktok": "TikTok Ads", "ga_legacy": "Google Ads (lịch sử)", "hotline": "Hotline", "referral": "Giới thiệu", "unknown": "Khác"},
    "product": {"kaiwa": "Kaiwa", "jlpt": "JLPT", "unknown": "Khác"},
    "market": {"jp": "Nhật Bản", "vn": "Việt Nam", "unknown": "Khác"},
    "source": {"mkt": "Marketing", "hotline": "Hotline", "network": "Network", "referral": "Giới thiệu", "other": "Nguồn khác", "unknown": "Khác"},
}
AD_DIMENSIONS = {"platform", "marketer", "page", "product", "account", "campaign", "adset", "ad", "tracking"}
AD_HIERARCHY = {"account", "campaign", "adset", "ad"}
PROVIDER_HIERARCHY = ("platform", "account", "campaign", "adset", "ad")
BUSINESS_FACETS = ("product", "market", "source", "marketer", "sale", "page")
KPI_METRIC_KEYS = ("pl_pct", "cost_per_c2b", "cost_per_c3")
LEVELS = tuple(f"l{i}" for i in range(1, 9))
RATIOS = {
    "l8_per_c3": ("l8", "c3"), "l8_per_l6": ("l8", "l6"), "l6_per_l4": ("l6", "l4"),
    "l4_per_c3": ("l4", "c3"), "l2_per_c3": ("l2", "c3"), "l2_per_l1": ("l2", "l1"),
    "l4_per_l1": ("l4", "l1"), "l5_per_l4": ("l5", "l4"), "l8_per_l1": ("l8", "l1"),
    "l8_per_l4": ("l8", "l4"),
}
ADS_METRICS = frozenset(finalize_metrics(_new_bucket())) - {"currencies", "currency"}
METRICS = ADS_METRICS | {
    "c1", "c2", "c2b", "c3", "c3_per_day", *LEVELS, *RATIOS, "c3_per_c2b", "c3_per_c2", "c2_per_c1",
    "paid_any", "cohort_revenue", "cohort_pl_pct", "collected_revenue", "attributed_revenue", "unattributed_revenue", "pl_pct", "business_roas",
    "l4_event", "l6_event", "l8_event", "paid_any_event", "l4_event_per_c3", "l8_event_per_c3", "l8_event_per_l4_event",
    "arpu_paid", "arpu_full", "arpu_c3", "arpu_event",
    "cost_per_c1_cpm", "cost_per_c2", "cost_per_c2b", "cost_per_c3",
    *(f"cost_per_{key}" for key in LEVELS),
}
DEFAULT_COLUMNS = (
    "collected_revenue", "spend", "pl_pct", "arpu_paid", "l8", "l6", "l4", "c3", "c2b", "c2", "c1",
    "l8_per_c3", "l8_per_l6", "l6_per_l4", "l4_per_c3", "c3_per_c2b", "c2_per_c1", "cost_per_c2b", "cost_per_c3",
)
EXPORT_COLUMN_LABELS = {
    **DIMENSIONS,
    "c1": "C1 · Reach", "c2": "C2 (Click)", "c2b": "C2B (Tin nhắn)", "c3": "C3 (Contact Marketing)",
    "c3_per_day": "C3/ngày",
    **{key: key.upper() for key in LEVELS},
    "paid_any": "Khách đã thanh toán", "collected_revenue": "DT lũy kế (theo ngày thanh toán)",
    "attributed_revenue": "Doanh thu gán kênh Marketing Ads",
    "unattributed_revenue": "Doanh thu khác",
    "cohort_revenue": "DT theo cts (ngày tạo C3)", "cohort_pl_pct": "PL (theo ngày tạo C3)",
    "l4_event": "L4 (ngày lên level)", "l6_event": "L6 (ngày lên level)", "l8_event": "L8 (ngày lên level)",
    "paid_any_event": "Khách đóng tiền (theo ngày thanh toán)",
    "l4_event_per_c3": "L4/C3 (ngày lên level)", "l8_event_per_c3": "L8/C3 (ngày lên level)",
    "l8_event_per_l4_event": "L8/L4 (ngày lên level)",
    "spend": "Chi phí quảng cáo", "business_roas": "ROAS kinh doanh",
    "pl_pct": "PL", "arpu_paid": "ARPU trên khách đã thanh toán",
    "arpu_full": "ARPU theo cts (khách đóng đủ)", "arpu_c3": "Doanh thu cohort trên C3",
    "arpu_event": "ARPU lũy kế (theo ngày lên level)",
    "cost_per_c1_cpm": "Giá C1 (CPM)", "cost_per_c2": "Giá C2",
    "cost_per_c2b": "Giá C2B", "cost_per_c3": "Giá C3", **{f"cost_per_{key}": f"Giá {key.upper()}" for key in LEVELS},
    **{key: f"{parts[0].upper()}/{parts[1].upper()}" for key, parts in RATIOS.items()},
    "c3_per_c2b": "C3/C2B", "c3_per_c2": "C3/C2", "c2_per_c1": "C2/C1",
}
ACTIVE_PLATFORMS = {"meta", "tiktok"}
SPEND_METRICS = ("spend", "cpc", "cpm", "cpa", "cpl", "cost_per_lpv", "cost_per_message", "roas")
CONTACT_FIELDS = (
    "contact_key,source_group,mkt_created_at,sale_intake_at,marketer_code,current_sale_code,"
    "product_code,market_code,channel,tracking_raw,matched_provider,matched_ad_id,"
    "has_mkt_source,has_sale_source,l4_verified,l5_verified,synced_at"
)
FACT_FIELDS = (
    "provider,account_id,entity_level,entity_id,report_date,source_timezone,currency,"
    "spend,impressions,reach,frequency,clicks,link_clicks,outbound_clicks,landing_page_views,"
    "conversions,conversion_value,leads,purchases,video_views,thruplay,engagements,messages_started,extra_metrics,ingested_at"
)

_V81_CACHE_LOCK = threading.RLock()
_V81_KEY_LOCKS: dict[tuple[str, str, str, str], threading.Lock] = {}
_V81_SNAPSHOT_CACHE: dict[tuple[str, str, str, str], tuple[float, bool, dict]] = {}
_V81_REVALIDATING: set[tuple[str, str, str, str]] = set()
_V81_CACHE_TTL_SEC = 900.0
_V81_STALE_MAX_SEC = 1800.0
_V81_CACHE_MAX_ENTRIES = 16


def _get_key_lock(cache_key: tuple[str, str, str, str]) -> threading.Lock:
    with _V81_CACHE_LOCK:
        lock = _V81_KEY_LOCKS.get(cache_key)
        if lock is None:
            lock = threading.Lock()
            _V81_KEY_LOCKS[cache_key] = lock
        return lock


def invalidate_v81_cache(tenant: str | None = None, *, soft: bool = False) -> None:
    """Invalidate V8.1 prepared window snapshots.

    When soft=True (periodic background Sheets/Ads sync), existing snapshots are marked stale
    and refreshed asynchronously on next read (stale-while-revalidate) so users never hit a
    multi-second cold-cache stall every 5 minutes.
    """
    with _V81_CACHE_LOCK:
        if soft:
            for key, (loaded_at, _stale, bundle) in list(_V81_SNAPSHOT_CACHE.items()):
                if tenant is None or key[0] == tenant:
                    _V81_SNAPSHOT_CACHE[key] = (loaded_at, True, bundle)
            return
        if tenant is None:
            _V81_SNAPSHOT_CACHE.clear()
        else:
            for key in [k for k in _V81_SNAPSHOT_CACHE if k[0] == tenant]:
                _V81_SNAPSHOT_CACHE.pop(key, None)


def _load_prepared_window(fetch, token, tenant, start, end, cutoff):
    """Fetch, prepare, and cache a live tenant reporting window (bypassed for custom test fetchers)."""
    use_cache = fetch is fetch_paginated
    cache_key = (tenant, start, end, cutoff)
    now_mono = time.monotonic()

    def build():
        data = _fetch_inputs(fetch, token, tenant, start, end, cutoff)
        policies = load_kpi_policies(fetch, token, tenant)
        inputs, labels, ads, entity_meta = _prepare(data, start, end, cutoff)
        latest = {
            row["template_code"]: row.get("source_max_date")
            for row in data["sources"] if row["status"] == "connected"
            and row.get("source_kind") in ("google_sheets", "xlsx_local") and row.get("last_synced_at")
        }
        platform_days = defaultdict(set)
        for fact_row in data["facts"]:
            prov = fact_row.get("provider")
            sp = _number(fact_row.get("spend"))
            if prov in ACTIVE_PLATFORMS and _window(fact_row, "report_date", start, end) and sp is not None and sp >= 0:
                platform_days[prov].add(fact_row["report_date"][:10])
        win_start_dt = date.fromisoformat(start)
        win_end_dt = date.fromisoformat(end)
        platform_coverage_gaps: dict[str, dict[str, Any]] = {}
        seen_latest_job_by_provider: set[str] = set()
        for job in data.get("sync_ledger") or []:
            prov = str(job.get("provider") or "").lower()
            if prov not in ACTIVE_PLATFORMS or job.get("status") != "succeeded":
                continue
            if prov not in seen_latest_job_by_provider:
                seen_latest_job_by_provider.add(prov)
                jm = job.get("metrics") if isinstance(job.get("metrics"), dict) else {}
                blocked_count = int(jm.get("blocked_accounts_count") or 0)
                explicit_incomplete = jm.get("complete_coverage") is False
                if blocked_count > 0 or explicit_incomplete:
                    platform_coverage_gaps[prov] = {
                        "provider": prov,
                        "blockedAccountsCount": blocked_count,
                        "blockedAccountIds": list(jm.get("blocked_account_ids") or []),
                        "accountsQueried": jm.get("accounts_queried"),
                        "accountsWithData": jm.get("accounts_with_data"),
                        "reason": "partial_provider_account_coverage",
                    }
            w_from, w_to = job.get("window_start"), job.get("window_end")
            if not w_from or not w_to:
                continue
            try:
                j_from = max(win_start_dt, date.fromisoformat(str(w_from)[:10]))
                j_to = min(win_end_dt, date.fromisoformat(str(w_to)[:10]))
            except ValueError:
                continue
            if j_from <= j_to:
                cur = j_from
                while cur <= j_to:
                    platform_days[prov].add(cur.isoformat())
                    cur += timedelta(days=1)
        synced_platforms = {p for p, observed in platform_days.items() if observed}
        coverage = {
            "sources": data["sources"],
            "marketingThroughWindow": bool(latest.get("EDURA_MARKETING_V1") and latest["EDURA_MARKETING_V1"] >= end),
            "receiptsThroughWindow": bool(latest.get("EDURA_SALE_V1") and latest["EDURA_SALE_V1"] >= end),
            "nonMarketingSaleObserved": any(
                row.get("has_sale_source") and row.get("source_group") in ("hotline", "network", "referral", "other")
                for row in data["contacts"]
            ),
            "clickDefinition": "owner_confirmed_clicks_adr0013",
            "c1ReachMode": "daily_sum_adr0013",
            "syncedPlatforms": sorted(synced_platforms),
            "platformCoverageGaps": platform_coverage_gaps,
            "currency": "provider_reported",
        }
        revision_parts = {
            name: [len(rows), max((r.get("last_synced_at") or r.get("synced_at") or r.get("ingested_at") or r.get("updated_at") or r.get("observed_at") or "" for r in rows), default="")]
            for name, rows in data.items()
        }
        snapshot = sha256(json.dumps([tenant, start, end, cutoff, revision_parts], sort_keys=True).encode()).hexdigest()[:24]
        return {
            "policies": policies, "inputs": inputs, "labels": labels, "ads": ads, "entity_meta": entity_meta,
            "coverage": coverage, "platform_days": platform_days, "snapshot": snapshot,
        }

    def store_bundle(bundle: dict) -> None:
        with _V81_CACHE_LOCK:
            if len(_V81_SNAPSHOT_CACHE) >= _V81_CACHE_MAX_ENTRIES and cache_key not in _V81_SNAPSHOT_CACHE:
                oldest = min(_V81_SNAPSHOT_CACHE, key=lambda k: _V81_SNAPSHOT_CACHE[k][0])
                _V81_SNAPSHOT_CACHE.pop(oldest, None)
            _V81_SNAPSHOT_CACHE[cache_key] = (time.monotonic(), False, bundle)

    def spawn_background_refresh() -> None:
        with _V81_CACHE_LOCK:
            if cache_key in _V81_REVALIDATING:
                return
            _V81_REVALIDATING.add(cache_key)

        def _bg():
            try:
                with _get_key_lock(cache_key):
                    store_bundle(build())
            except Exception:
                pass
            finally:
                with _V81_CACHE_LOCK:
                    _V81_REVALIDATING.discard(cache_key)

        threading.Thread(target=_bg, daemon=True, name="v81-swr-refresh").start()

    if use_cache:
        stale_bundle = None
        with _V81_CACHE_LOCK:
            hit = _V81_SNAPSHOT_CACHE.get(cache_key)
            if hit:
                loaded_at, is_stale, cached_bundle = hit
                age = now_mono - loaded_at
                if not is_stale and age < _V81_CACHE_TTL_SEC:
                    return cached_bundle, True
                if age < _V81_STALE_MAX_SEC:
                    stale_bundle = cached_bundle
        if stale_bundle is not None:
            spawn_background_refresh()
            return stale_bundle, True

    if not use_cache:
        return build(), False

    with _get_key_lock(cache_key):
        with _V81_CACHE_LOCK:
            hit = _V81_SNAPSHOT_CACHE.get(cache_key)
            if hit and not hit[1] and (time.monotonic() - hit[0]) < _V81_CACHE_TTL_SEC:
                return hit[2], True
        bundle = build()
        store_bundle(bundle)
        return bundle, False


def _iso_day(value):
    try:
        return date.fromisoformat(value).isoformat()
    except (ValueError, TypeError):
        raise ValueError("Ngày báo cáo phải có dạng YYYY-MM-DD.") from None


def _unique_keys(raw, allowed, label, limit):
    if raw is None:
        return []
    if not isinstance(raw, list) or len(raw) > limit or any(not isinstance(key, str) or key not in allowed for key in raw):
        raise ValueError(f"{label} có trường chưa hỗ trợ hoặc vượt quá giới hạn {limit} trường.")
    return list(dict.fromkeys(raw))


def _read_filters(raw):
    if raw is None:
        return {}
    if not isinstance(raw, dict) or set(raw) - DIMENSIONS.keys():
        raise ValueError("Bộ lọc chứa trường phân tích chưa hỗ trợ.")
    filters = {}
    for field, values in raw.items():
        if not isinstance(values, list) or len(values) > 100 or any(not isinstance(v, str) or len(v) > 240 for v in values):
            raise ValueError(f"{DIMENSIONS[field]} cần danh sách tối đa 100 giá trị hợp lệ.")
        if values:
            filters[field] = set(values)
    return filters


def _conditions(node, allowed, *, metric=False, depth=0):
    if node is None:
        return lambda _row: True
    if not isinstance(node, dict) or depth > 4:
        raise ValueError("Nhóm điều kiện phải được lồng tối đa bốn cấp.")
    if "conditions" in node:
        children = node["conditions"]
        logic = node.get("logic", "AND")
        if logic not in ("AND", "OR") or not isinstance(children, list) or not 0 < len(children) <= 20:
            raise ValueError("Nhóm điều kiện cần AND hoặc OR cùng 1–20 điều kiện.")
        predicates = [_conditions(child, allowed, metric=metric, depth=depth + 1) for child in children]
        combine = all if logic == "AND" else any
        return lambda row: combine(p(row) for p in predicates)
    field = node.get("field")
    op = node.get("operator")
    value = node.get("value")
    if not isinstance(field, str) or field not in allowed or not isinstance(op, str):
        raise ValueError("Trường điều kiện chưa hỗ trợ tại phạm vi này.")
    if op in ("is_empty", "is_not_empty"):
        return lambda row: (row.get(field) in (None, "unknown", "")) == (op == "is_empty")
    if metric:
        if op in ("status", "kpi_status") and field in ("pl_pct", "cost_per_c2b", "cost_per_c3") and value in (
            "GOOD", "WARNING", "BAD", "UNAVAILABLE", "INSUFFICIENT_DATA", "NOT_APPLICABLE",
        ):
            return lambda row: row.get("kpi", {}).get(field, {}).get("status") == value
        if op == "between" and isinstance(value, list) and len(value) == 2:
            lo, hi = (_number(item) for item in value)
            if lo is not None and hi is not None and lo <= hi:
                return lambda row: (actual := _number(row.get(field))) is not None and lo <= actual <= hi
        target = _number(value)
        comparisons = {
            "eq": lambda a, b: a == b, "neq": lambda a, b: a != b, "gt": lambda a, b: a > b,
            "gte": lambda a, b: a >= b, "lt": lambda a, b: a < b, "lte": lambda a, b: a <= b,
        }
        if op in comparisons and target is not None:
            return lambda row: (actual := _number(row.get(field))) is not None and comparisons[op](actual, target)
    else:
        if op in ("in", "not_in") and isinstance(value, list) and 0 < len(value) <= 100 and all(isinstance(v, str) for v in value):
            targets = set(value)
            return lambda row: (row.get(field) in targets) == (op == "in")
        if isinstance(value, str) and value and len(value) <= 240:
            checks = {
                "eq": lambda a: a == value, "neq": lambda a: a != value,
                "contains": lambda a: value.casefold() in a.casefold(),
                "starts_with": lambda a: a.casefold().startswith(value.casefold()),
                "ends_with": lambda a: a.casefold().endswith(value.casefold()),
            }
            if op in checks:
                return lambda row: field in row and checks[op](row[field])
    raise ValueError("Toán tử hoặc giá trị điều kiện chưa hỗ trợ.")


def _number(value):
    if isinstance(value, bool) or value is None:
        return None
    try:
        value = float(value)
        return value if math.isfinite(value) else None
    except (ValueError, TypeError):
        return None


def _ratio(num, den):
    return num / den if num is not None and den is not None and den > 0 else None


def _ad_key(provider, account, ad):
    return f"{provider}|{account}|{ad}" if provider and account and ad else None


def _window(row, key, start, end):
    value = row.get(key)
    return bool(value and start <= value[:10] <= end)


def _grain(day, grain):
    if grain == "week":
        point = date.fromisoformat(day)
        return (point - timedelta(days=point.weekday())).isoformat()
    return f"{day[:7]}-01" if grain == "month" else day


def _fetch_inputs(fetch, token, tenant, start, end, cutoff):
    tenant_filter = {"tenant_id": f"eq.{tenant}"}
    period = [f"gte.{start}", f"lte.{end}"]
    live_filters = {**tenant_filter, "provider": "in.(meta,tiktok)", "source_type": "eq.live"}
    requests = {
        "sources": ("v_business_data_sources", "template_code,source_kind,status,last_synced_at,source_max_date", "template_code", tenant_filter),
        "contacts": ("v_business_contacts", CONTACT_FIELDS, "contact_key", {
            **tenant_filter, "or": f"(and(mkt_created_at.gte.{start},mkt_created_at.lte.{end}),and(sale_intake_at.gte.{start},sale_intake_at.lte.{end}))",
        }),
        "payments": ("v_business_payments", "tx_key,contact_key,paid_at,amount,currency,payment_status,payment_status_raw,source_sheet,product_code,marketer_code,sale_code,market_code,channel,tracking_raw,is_authoritative,synced_at", "tx_key", {
            **tenant_filter, "is_authoritative": "eq.true", "paid_at": [f"gte.{start}", f"lte.{max(end, cutoff)}"],
        }),
        "messages": ("v_message_events", "event_date,product_code,marketer_code,channel,tracking_key,market_code,message_count,synced_at", "event_date,marketer_code,channel,tracking_key,market_code", {**tenant_filter, "event_date": period}),
        "maps": ("v_ad_tracking_map", "tracking_key,provider,account_id,campaign_id,adset_id,ad_id,ad_name,match_tier,status,marketer_code,product_code,market_code,updated_at", "tracking_key", {**tenant_filter, "status": "eq.verified"}),
        "ads": ("v_ad_entities", "entity_level,provider,account_id,entity_id,name,parent_campaign_id,parent_campaign_name,parent_adset_id,parent_adset_name", "provider,account_id,entity_id", {
            **live_filters, "entity_level": "in.(account,ad)",
        }),
        "facts": ("v_ad_fact_daily", FACT_FIELDS, "report_date,provider,account_id,entity_level,entity_id", {
            **live_filters, "entity_level": "in.(account,ad)", "report_date": period,
        }),
        "sync_ledger": ("v_live_sync_ledger", "provider,status,window_start,window_end,created_at,metrics", "created_at.desc", {
            **tenant_filter, "provider": "in.(meta,tiktok)", "status": "eq.succeeded",
        }),
    }
    cutoff_next = (date.fromisoformat(cutoff) + timedelta(days=1)).isoformat()
    if fetch is fetch_paginated:
        # Fetch only verified_source_date events across the window in parallel; observed_snapshot_change
        # events are fetched ONLY for the contacts inside this window (avoids scanning 31k+ historical
        # snapshot rows whose observed_at is the latest sync timestamp!).
        requests["events_verified"] = (
            "v_contact_level_events",
            "contact_key,level_code,event_kind,occurred_at,observed_at,evidence",
            "contact_key,level_code",
            {**tenant_filter, "event_kind": "eq.verified_source_date", "occurred_at": [f"gte.{start}", f"lte.{cutoff}"]},
        )
    else:
        requests["events"] = (
            "v_contact_level_events",
            "contact_key,level_code,event_kind,occurred_at,observed_at,evidence",
            "contact_key,level_code,event_kind",
            {
                **tenant_filter,
                "or": f"(and(event_kind.eq.verified_source_date,occurred_at.gte.{start},occurred_at.lte.{cutoff}),and(event_kind.eq.observed_snapshot_change,observed_at.gte.{start},observed_at.lt.{cutoff_next}))",
            },
        )

    def fetch_input(item):
        key, (view, fields, order, filters) = item
        return key, fetch(token, view, fields, order, **filters)

    if fetch is fetch_paginated:
        with ThreadPoolExecutor(max_workers=6) as executor:
            data = dict(executor.map(fetch_input, requests.items()))
        # Fetch observed_snapshot_change strictly for contacts in this window (150 keys/chunk in parallel)
        window_contact_keys = sorted({
            str(row.get("contact_key") or "")
            for row in data["contacts"]
            if re.fullmatch(r"[\w:./@+\-=]+", str(row.get("contact_key") or ""))
        })
        obs_chunks = [window_contact_keys[i:i + 150] for i in range(0, len(window_contact_keys), 150)]
        contacts = {row["contact_key"]: row for row in data["contacts"]}
        additional_keys = sorted({
            p["contact_key"] for p in data["payments"]
            if _window(p, "paid_at", start, end) and p["contact_key"] not in contacts
            and re.fullmatch(r"[\w:./@+\-=]+", str(p.get("contact_key") or ""))
        })
        add_chunks = [additional_keys[i:i + 150] for i in range(0, len(additional_keys), 150)]

        def fetch_obs_chunk(chunk):
            return fetch(
                token,
                "v_contact_level_events",
                "contact_key,level_code,event_kind,occurred_at,observed_at,evidence",
                "contact_key,level_code",
                **tenant_filter,
                event_kind="eq.observed_snapshot_change",
                observed_at=[f"gte.{start}", f"lt.{cutoff_next}"],
                contact_key=f"in.({','.join(chunk)})",
            )

        def fetch_add_chunk(chunk):
            return fetch(
                token, "v_business_contacts", CONTACT_FIELDS, "contact_key",
                **tenant_filter, contact_key=f"in.({','.join(chunk)})",
            )

        events_observed = []
        if obs_chunks or add_chunks:
            with ThreadPoolExecutor(max_workers=6) as executor:
                obs_futs = [executor.submit(fetch_obs_chunk, ch) for ch in obs_chunks]
                add_futs = [executor.submit(fetch_add_chunk, ch) for ch in add_chunks]
                for fut in obs_futs:
                    events_observed.extend(fut.result())
                for fut in add_futs:
                    data["contacts"].extend(fut.result())
        data["events"] = data.pop("events_verified", []) + events_observed
        return data
    else:
        data = dict(map(fetch_input, requests.items()))

    # Period receipts may reference older contacts. Fetch their dimensions by key without joining
    # or copying those transactions into cohorts outside the requested window.
    contacts = {row["contact_key"]: row for row in data["contacts"]}
    additional_keys = sorted({
        p["contact_key"] for p in data["payments"]
        if _window(p, "paid_at", start, end) and p["contact_key"] not in contacts
    })
    for pos in range(0, len(additional_keys), 100):
        # Keys are source records rather than request input. Reject PostgREST grammar metacharacters.
        safe = [key for key in additional_keys[pos:pos + 100] if re.fullmatch(r"[\w:./@+\-=]+", key)]
        if safe:
            data["contacts"].extend(fetch(
                token, "v_business_contacts", CONTACT_FIELDS, "contact_key",
                **tenant_filter, contact_key=f"in.({','.join(safe)})",
            ))
    return data


def _canonical(field, value):
    if not isinstance(value, str):
        return "unknown"
    code = value.strip().lower()
    if field in DIMENSION_VALUES:
        return code if code in DIMENSION_VALUES[field] else "unknown"
    if field == "marketer":
        code = _normalize_marketer(code)
        return code if code in MARKETER_CODES else "unknown"
    if field == "page":
        return code.upper() if code.upper() in PAGE_CODES else "unknown"
    if field == "sale":
        code = _normalize_sale(code)
        return code if code in SALE_CODES else "unknown"
    return "unknown"


def _display(field, value, labels):
    if value in ("unknown", "unmapped"):
        return "Khác"
    return labels.get((field, value), DIMENSION_VALUES.get(field, {}).get(value, value))


_TRACKING_NAME_RE = re.compile(r"^(?:(?:Bản\s+sao(?:\s+số\s+\d+)?\s+của|Copy(?:\s+\d+)?\s+of)\s+)*(?:tiktok|fa|fb|meta|ga|gg|zl|zalo)_[a-z0-9]", re.IGNORECASE)
_COPY_PREFIX_RE = re.compile(r"^(?:(?:Bản\s+sao(?:\s+số\s+\d+)?\s+của|Copy(?:\s+\d+)?\s+of)\s+)+", re.IGNORECASE)


def _canonical_tracking_pair(raw: str | None) -> tuple[str, str | None]:
    """Normalize an EDURA ad/tracking string into (canonical_key, display_label) by stripping duplicate-copy prefixes."""
    cleaned = _COPY_PREFIX_RE.sub("", (raw or "").strip()).strip()
    if not cleaned or cleaned.lower() in ("unknown", "chưa xác định", "#n/a", "#ref!"):
        return "unknown", None
    return cleaned.casefold(), cleaned


def _is_structured_tracking_name(raw: str | None) -> bool:
    """Distinguish structured EDURA ad tracking codes (e.g. TIKTOK_mess_xuandt_P122_LPN_MASTERKAIWA) from Spark Ad post captions."""
    text = (raw or "").strip()
    if not text or len(text) > 130 or "\n" in text or "\r" in text:
        return False
    if _TRACKING_NAME_RE.match(text):
        return True
    # Structured codes with underscores and minimal spaces (not long Vietnamese prose captions)
    if "_" in text and text.count(" ") <= 2:
        info = classify_ad_name(text)
        if info.get("marketer_code") or info.get("page_code"):
            return True
    return False


def _canonical_ad_display_name(row: dict) -> str:
    """Prefer structured tracking name (ad -> parent_adset -> parent_campaign) over raw TikTok post caption summaries."""
    ad_name = (row.get("name") or "").strip()
    adset_name = (row.get("parent_adset_name") or "").strip()
    campaign_name = (row.get("parent_campaign_name") or "").strip()
    if _is_structured_tracking_name(ad_name):
        return ad_name
    if _is_structured_tracking_name(adset_name):
        return adset_name
    if _is_structured_tracking_name(campaign_name):
        return campaign_name
    return ad_name or adset_name or campaign_name or str(row.get("entity_id") or "")


_IGNORE_PRODUCT_TOKEN_RE = re.compile(r"ignore_(?:jlpt|kaiwa)", re.IGNORECASE)
_JLPT_TOKEN_RE = re.compile(r"jlpt|(?:^|[_\-\s/])n[1-5](?:cb|vip)?(?:$|[_\-\s/\d+])", re.IGNORECASE)
_KAIWA_TOKEN_RE = re.compile(r"kaiwa|masterkaiwa", re.IGNORECASE)
_KAIWA_ACCOUNT_HINTS = (
    "kaiwa", "edura01", "edura06", "tri dang",
    "eda90", "eda91", "eda92", "eda93", "eda94", "eda95", "eda96", "eda98", "eda99",
)


def _infer_ad_product(
    account_name: str | None = None,
    ad_name: str | None = None,
    adset_name: str | None = None,
    campaign_name: str | None = None,
    mapped_product: str | None = None,
) -> str:
    """Classify an advertising entity or account into canonical EDURA product ('kaiwa' | 'jlpt' | 'unknown')."""
    if mapped_product in ("kaiwa", "jlpt"):
        return mapped_product
    acct = (account_name or "").strip().lower()
    if "jlpt" in acct:
        return "jlpt"
    if "kaiwa" in acct:
        return "kaiwa"
    for raw in (ad_name, adset_name, campaign_name):
        cleaned = _IGNORE_PRODUCT_TOKEN_RE.sub("", str(raw or ""))
        if not cleaned.strip():
            continue
        if _JLPT_TOKEN_RE.search(cleaned):
            return "jlpt"
        if _KAIWA_TOKEN_RE.search(cleaned):
            return "kaiwa"
    if acct and any(hint in acct for hint in _KAIWA_ACCOUNT_HINTS):
        return "kaiwa"
    return "unknown"


def _ad_indexes(data):
    verified_maps = {}
    verified_map_dims = {}
    verified_ad_products = {}
    manual = defaultdict(set)
    labels = {}
    account_names = {}
    for row in data["ads"]:
        if row.get("entity_level") == "account":
            account_names[f"{row['provider']}|{row['account_id']}"] = (row.get("name") or "").strip()
    for row in data["maps"]:
        if row.get("status") != "verified":
            continue
        provider = (row.get("provider") or "").strip().lower()
        account_id = (row.get("account_id") or "").strip()
        campaign_id = (row.get("campaign_id") or "").strip()
        adset_id = (row.get("adset_id") or "").strip()
        ad_id = (row.get("ad_id") or "").strip()
        key = _ad_key(provider, account_id, ad_id)
        mapped_prod = _canonical("product", row.get("product_code"))
        if key and mapped_prod in ("kaiwa", "jlpt"):
            verified_ad_products[key] = mapped_prod
        tkey = (row.get("tracking_key") or "").strip().casefold()
        if tkey:
            if key:
                verified_maps[tkey] = key
            else:
                # Preserve verified Campaign/Adset/Account tracking attribution when ad_id is empty
                # (never fabricates child-Ad attribution when ad_id is empty).
                map_dim = {}
                if provider in ACTIVE_PLATFORMS:
                    map_dim["platform"] = provider
                if provider and account_id:
                    map_dim["account"] = f"{provider}|{account_id}"
                if mapped_prod in ("kaiwa", "jlpt"):
                    map_dim["product"] = mapped_prod
                camp_key = _ad_key(provider, account_id, campaign_id)
                if camp_key:
                    map_dim["campaign"] = camp_key
                    if row.get("ad_name"):
                        labels.setdefault(("campaign", camp_key), row["ad_name"].strip())
                adset_key = _ad_key(provider, account_id, adset_id)
                if adset_key:
                    map_dim["adset"] = adset_key
                if map_dim:
                    verified_map_dims[tkey] = map_dim
        if key and row.get("match_tier") == 7:
            code = _canonical("marketer", row.get("marketer_code"))
            if code != "unknown":
                manual[key].add(code)
    ad_dimensions = {}
    entity_hierarchy_meta = {}
    account_product_votes = defaultdict(set)
    account_marketer_votes = defaultdict(set)
    for row in data["ads"]:
        provider = row["provider"]
        account = row["account_id"]
        acct_key = f"{provider}|{account}"
        if row.get("entity_level") == "account":
            raw_name = (row.get("name") or "").strip()
            labels[("account", acct_key)] = f"{raw_name} ({account})" if raw_name and raw_name != account else account
            entity_hierarchy_meta[("account", acct_key)] = {"provider": provider, "accountKey": acct_key, "accountId": account}
            continue
        key = _ad_key(provider, account, row["entity_id"])
        classification = classify_ad_hierarchy(
            row.get("name") or "",
            adset_name=row.get("parent_adset_name"),
            campaign_name=row.get("parent_campaign_name"),
            provider=provider,
        )
        marketer = _canonical("marketer", classification.get("marketer_code"))
        if key in manual:
            marketer = next(iter(manual[key])) if len(manual[key]) == 1 else "unknown"
        if marketer != "unknown":
            account_marketer_votes[acct_key].add(marketer)
        product = _infer_ad_product(
            account_name=account_names.get(acct_key),
            ad_name=row.get("name"),
            adset_name=row.get("parent_adset_name"),
            campaign_name=row.get("parent_campaign_name"),
            mapped_product=verified_ad_products.get(key),
        )
        if product in ("kaiwa", "jlpt"):
            account_product_votes[acct_key].add(product)
        ad_display = _canonical_ad_display_name(row)
        t_key, t_label = _canonical_tracking_pair(ad_display)
        if t_key != "unknown" and t_label:
            labels.setdefault(("tracking", t_key), t_label)
        dims = {
            "platform": provider, "marketer": marketer,
            "page": _canonical("page", classification.get("page_code")),
            "product": product,
            "account": acct_key,
            "campaign": _ad_key(provider, account, row.get("parent_campaign_id")) or "unknown",
            "adset": _ad_key(provider, account, row.get("parent_adset_id")) or "unknown",
            "ad": key,
            "tracking": t_key,
            "classification_status": classification["classification_status"] if key not in manual else (
                "manual_verified" if len(manual[key]) == 1 else "manual_conflict"
            ),
        }
        if key:
            labels[("ad", key)] = ad_display
        for field, name in (("campaign", "parent_campaign_name"), ("adset", "parent_adset_name")):
            if dims[field] != "unknown":
                labels[(field, dims[field])] = (row.get(name) or "").strip() or dims[field].rsplit("|", 1)[-1]
        if dims["campaign"] != "unknown":
            entity_hierarchy_meta.setdefault(("campaign", dims["campaign"]), {
                "provider": provider, "accountKey": dims["account"], "accountId": account,
                "campaignKey": dims["campaign"],
            })
        if dims["adset"] != "unknown":
            entity_hierarchy_meta.setdefault(("adset", dims["adset"]), {
                "provider": provider, "accountKey": dims["account"], "accountId": account,
                "campaignKey": dims["campaign"] if dims["campaign"] != "unknown" else None,
                "adsetKey": dims["adset"],
            })
        if key:
            entity_hierarchy_meta[("ad", key)] = {
                "provider": provider, "accountKey": dims["account"], "accountId": account,
                "campaignKey": dims["campaign"] if dims["campaign"] != "unknown" else None,
                "adsetKey": dims["adset"] if dims["adset"] != "unknown" else None,
                "adKey": key,
                "adEntityId": str(row.get("entity_id") or ""),
                "marketer": dims["marketer"] if dims["marketer"] != "unknown" else None,
                "page": dims["page"] if dims["page"] != "unknown" else None,
            }
        ad_dimensions[key] = dims
    account_products = {}
    for acct_key, raw_name in account_names.items():
        inferred = _infer_ad_product(account_name=raw_name)
        if inferred in ("kaiwa", "jlpt"):
            account_products[acct_key] = inferred
        elif len(account_product_votes.get(acct_key, set())) == 1:
            account_products[acct_key] = next(iter(account_product_votes[acct_key]))
    for acct_key, votes in account_product_votes.items():
        if acct_key not in account_products and len(votes) == 1:
            account_products[acct_key] = next(iter(votes))
    # Propagate unambiguous single-product account classification to any ads in that account
    # whose creative/campaign name lacked explicit kaiwa/jlpt keywords.
    for dims in ad_dimensions.values():
        if dims.get("product") == "unknown":
            inferred_acct = account_products.get(dims.get("account", ""))
            if inferred_acct in ("kaiwa", "jlpt"):
                dims["product"] = inferred_acct
    account_marketers = {
        acct_key: next(iter(votes))
        for acct_key, votes in account_marketer_votes.items()
        if len(votes) == 1
    }
    return (verified_maps, verified_map_dims), ad_dimensions, labels, entity_hierarchy_meta, account_products, account_marketers


def _business_dimensions(row, links, ad_dimensions, contact=None, *, message=False, labels=None):
    contact = contact or {}
    raw = row.get("tracking_key" if message else "tracking_raw") or contact.get("tracking_raw") or ""
    tkey, tlabel = _canonical_tracking_pair(raw)
    if labels is not None and tkey != "unknown" and tlabel:
        labels.setdefault(("tracking", tkey), tlabel)
    if isinstance(links, tuple):
        ad_links, map_dims = links
    else:
        ad_links, map_dims = links, {}
    ad = ad_dimensions.get(ad_links.get(tkey)) or map_dims.get(tkey, {})
    classification = classify_ad_name(raw, provider=ad.get("platform"))
    platform = ad.get("platform") or _canonical("platform", row.get("matched_provider") or row.get("channel") or contact.get("channel"))
    if platform == "unknown":
        platform = _canonical("platform", classification.get("name_provider"))
    marketer = _canonical("marketer", row.get("marketer_code") or contact.get("marketer_code"))
    if marketer == "unknown":
        marketer = ad.get("marketer") or _canonical("marketer", classification.get("marketer_code"))
    page = ad.get("page") or _canonical("page", classification.get("page_code"))
    dims = {
        **ad,
        "platform": platform, "marketer": marketer, "page": page,
        "market": _canonical("market", row.get("market_code") or contact.get("market_code")),
        "tracking": tkey if tkey != "unknown" else ad.get("tracking", "unknown"),
    }
    if message:
        msg_product = _canonical("product", row.get("product_code"))
        if msg_product == "unknown":
            msg_product = ad.get("product") if ad.get("product") in ("kaiwa", "jlpt") else _infer_ad_product(ad_name=raw)
        if msg_product == "unknown":
            msg_product = "kaiwa"
        dims["product"] = msg_product
    else:
        dims.update({
            "sale": _canonical("sale", row.get("sale_code") or row.get("current_sale_code") or contact.get("current_sale_code")),
            "product": _canonical("product", row.get("product_code") or contact.get("product_code")),
            "source": _canonical("source", row.get("source_group") or contact.get("source_group")),
        })
    return dims


def _eligible(scope, contact, dimensions):
    marketing = contact.get("has_mkt_source") or dimensions.get("source") == "mkt"
    if scope == "sale_all":
        return bool(contact.get("has_sale_source"))
    if scope == "sale_marketing":
        return bool(contact.get("has_sale_source") and marketing)
    return bool(marketing)


def _prepare(data, start, end, cutoff):
    links, ad_dimensions, labels, entity_meta, account_products, account_marketers = _ad_indexes(data)
    contacts = {row["contact_key"]: row for row in data["contacts"]}
    payments = {row["tx_key"]: row for row in data["payments"] if row.get("is_authoritative") is True}
    events = defaultdict(dict)
    verified_event_dates = defaultdict(dict)
    marketing_contact_keys = set()
    through_cutoff = defaultdict(list)
    for row in data["events"]:
        proven = row["event_kind"] == "verified_source_date"
        if _window(row, "occurred_at" if proven else "observed_at", start, cutoff):
            level = row["level_code"].lower()
            if level == "c3" and proven:
                marketing_contact_keys.add(row["contact_key"])
            if level in LEVELS:
                test_code = str(row.get("evidence") or "").rsplit(":", 1)[-1].strip().upper()
                # Owner-confirmed definitions: L4 = scheduled test (any T* status including T1.1/T2.x/T3);
                # L5 = completed test (strictly T3).
                if level == "l5" and test_code.startswith("T") and not test_code.startswith("T3"):
                    continue
                day = row["occurred_at" if proven else "observed_at"][:10]
                contact_events = events[row["contact_key"]]
                contact_events[level] = max(day, contact_events.get(level, day))
                if proven and start <= day <= end:
                    vmap = verified_event_dates[row["contact_key"]]
                    vmap[level] = min(day, vmap.get(level, day))
    for row in payments.values():
        if _window(row, "paid_at", start, cutoff):
            through_cutoff[row["contact_key"]].append(row)

    rows = {"marketing": [], "sale_marketing": [], "sale_all": []}
    for key, contact in contacts.items():
        dims = _business_dimensions(contact, links, ad_dimensions, labels=labels)
        transactions = through_cutoff[key]
        for scope in rows:
            if scope == "marketing" and key not in marketing_contact_keys:
                continue
            cohort_date = "mkt_created_at" if scope == "marketing" else "sale_intake_at"
            if _eligible(scope, contact, dims) and _window(contact, cohort_date, start, end):
                intake = contact[cohort_date]
                levels = {level for level, day in events.get(key, {}).items() if day >= intake}
                if not contact.get("l4_verified"):
                    levels.discard("l4")
                if not contact.get("l5_verified"):
                    levels.discard("l5")
                cohort_transactions = [
                    p for p in transactions if p["paid_at"] >= intake
                    and (dims["product"] == "unknown" or _canonical("product", p.get("product_code")) == dims["product"])
                ]
                # L8new is receipt-only even if SQL preserves a stale status on
                # replay. Legacy snapshot-derived statuses cannot date a milestone.
                status_transactions = [
                    p for p in cohort_transactions if p.get("source_sheet") != "SALE:L8new"
                    and not str(p.get("payment_status_raw") or "").startswith("sale_level:")
                    and (_payment_value(p)[0] or 0) > 0
                ]
                if any(p.get("payment_status") == "full" for p in status_transactions):
                    levels.add("l8")
                if any(p.get("payment_status") == "partial" for p in status_transactions):
                    levels.add("l7")
                if "l8" in levels:
                    levels.discard("l7")
                if _window(contact, "sale_intake_at", intake, cutoff) and contact.get("has_sale_source"):
                    levels.add("l1")
                rows[scope].append(("contact", intake, dims, (levels, cohort_transactions)))

        # Event-date (Ngày lên level) milestones for contacts reaching verified L4/L6 inside [start, end]
        v_dates = verified_event_dates.get(key)
        if v_dates:
            for scope in rows:
                if not _eligible(scope, contact, dims):
                    continue
                if "l4" in v_dates and contact.get("l4_verified"):
                    rows[scope].append(("level_event", v_dates["l4"], dims, ("l4", key)))
                if "l6" in v_dates:
                    rows[scope].append(("level_event", v_dates["l6"], dims, ("l6", key)))
                if "l8" in v_dates:
                    rows[scope].append(("level_event", v_dates["l8"], dims, ("l8", key)))

    for row in payments.values():
        if not _window(row, "paid_at", start, end):
            continue
        contact = contacts.get(row["contact_key"], {})
        dims = _business_dimensions(row, links, ad_dimensions, contact, labels=labels)
        for scope in rows:
            has_sale_payment = dims.get("sale") != "unknown" and str(row.get("source_sheet") or "").startswith("SALE:")
            include_unlinked = not contact and (scope == "marketing" or (scope == "sale_all" and has_sale_payment))
            if _eligible(scope, contact, dims) or include_unlinked:
                rows[scope].append(("payment", row["paid_at"], dims, row))
    for row in data["messages"]:
        if _window(row, "event_date", start, end):
            dims = _business_dimensions(row, links, ad_dimensions, message=True, labels=labels)
            rows["marketing"].append(("message", row["event_date"], dims, row))
    for row in data["facts"]:
        if not _window(row, "report_date", start, end) or row.get("provider") not in ACTIVE_PLATFORMS:
            continue
        provider = row["provider"]
        account = row["account_id"]
        if row["entity_level"] == "account":
            acct_key = f"{provider}|{account}"
            dims = {"platform": provider, "account": acct_key, "product": account_products.get(acct_key, "unknown")}
            labels.setdefault(("account", dims["account"]), account)
        elif row["entity_level"] == "ad":
            key = _ad_key(provider, account, row.get("entity_id"))
            acct_key = f"{provider}|{account}"
            dims = ad_dimensions.get(
                key,
                {
                    "platform": provider,
                    "account": acct_key,
                    "ad": key,
                    "product": account_products.get(acct_key, "unknown"),
                    "marketer": account_marketers.get(acct_key, "unknown"),
                    "tracking": "unknown",
                },
            )
        else:
            continue
        rows["marketing"].append(("ads", row["report_date"], dims, row))
    return rows, labels, ad_dimensions, entity_meta


def _money_total(parts):
    if len(parts) != 1:
        return None
    return next(iter(parts.values()))


class _Bucket:
    def __init__(self):
        self.ads = _new_bucket()
        self.ad_reach = _new_bucket()
        self.spend_days = defaultdict(set)
        self.missing_spend_days = defaultdict(set)
        self.ads_keys = set()
        self.counts = defaultdict(int)
        self.intersections = defaultdict(int)
        self.business_days = defaultdict(set)
        self.period = defaultdict(float)
        self.paid_period = defaultdict(float)
        self.cohort = defaultdict(float)
        self.paying_cohort = defaultdict(float)
        self.fully_paid = defaultdict(float)
        self.ad_keys = set()
        self.missing_ads = 0
        self.unattributed = defaultdict(float)
        self.event_contacts = {"l4": set(), "l6": set(), "l8": set(), "paid_any": set()}

    def add(self, event):
        kind, day, dims, row = event
        key = dims.get("ad")
        if key and key != "unknown":
            self.ad_keys.add(key)
        if kind == "ads":
            provider = row["provider"]
            spend = _number(row.get("spend"))
            valid_spend = spend is not None and spend >= 0
            _accumulate(self.ads, {**row, "spend": spend if valid_spend else None})
            if row["entity_level"] == "ad":
                _accumulate(self.ad_reach, row)
            self.ads_keys.add((provider, row["account_id"], row["entity_id"]))
            (self.spend_days if valid_spend else self.missing_spend_days)[provider].add(day)
        elif kind == "message":
            self.business_days["c2b"].add(day)
            self.counts["message_rows"] += 1
            self.counts["c2b"] += row["message_count"]
        elif kind == "level_event":
            lvl, ckey = row
            self.event_contacts[lvl].add(ckey)
        elif kind == "payment":
            amount, currency = _payment_value(row)
            if amount is not None:
                self.period[currency] += amount
                source_sheet = str(row.get("source_sheet") or "")
                is_mkt_ads_payment = (
                    (dims.get("source") == "mkt" and dims.get("platform") in ACTIVE_PLATFORMS)
                    or source_sheet.startswith(("MKT:", "JLPT_MKT:"))
                )
                if is_mkt_ads_payment:
                    self.paid_period[currency] += amount
                    self.business_days["receipts"].add(day)
                if not key or key == "unknown":
                    self.unattributed[currency] += amount
                if amount > 0 and row.get("contact_key"):
                    self.event_contacts["paid_any"].add(row["contact_key"])
                    if (
                        row.get("payment_status") == "full"
                        and source_sheet != "SALE:L8new"
                        and not str(row.get("payment_status_raw") or "").startswith("sale_level:")
                    ):
                        self.event_contacts["l8"].add(row["contact_key"])
        else:
            levels, txs = row
            self.business_days["cohort"].add(day)
            self.counts["contacts"] += 1
            self.missing_ads += not key or key == "unknown"
            for level in levels:
                self.counts[level] += 1
            for metric, (num, den) in RATIOS.items():
                if num in levels and den in levels:
                    self.intersections[metric] += 1
            paid_any = False
            contact_revenue = defaultdict(float)
            for txn in txs:
                amount, currency = _payment_value(txn)
                if amount is not None:
                    contact_revenue[currency] += amount
                    paid_any |= amount > 0
            for currency, amount in contact_revenue.items():
                self.cohort[currency] += amount
                if paid_any:
                    self.paying_cohort[currency] += amount
                if "l8" in levels:
                    self.fully_paid[currency] += amount
            self.counts["paid_any"] += paid_any


def _payment_value(row):
    amount = _number(row.get("amount"))
    currency = str(row.get("currency") or "").upper()
    if not re.fullmatch(r"[A-Z]{3}", currency):
        return None, None
    if row.get("payment_status") == "refund" and amount is not None:
        amount = -abs(amount)
    return amount, currency


def _metrics(bucket, scope, dims, dates, policies, coverage, expected_platforms, *, ads_supported, platform_days=None):
    # Reach follows Owner-confirmed ADR-0013 (exact single-row reach on 1 grain, daily-summed C1 across multiple rows,
    # None if any active row is missing reach). C2 follows Owner-confirmed ADR-0013 (all platform clicks).
    metrics = finalize_metrics(bucket.ads)
    days = (date.fromisoformat(dates["to"]) - date.fromisoformat(dates["from"])).days + 1
    window = {(date.fromisoformat(dates["from"]) + timedelta(days=offset)).isoformat() for offset in range(days)}
    observed = platform_days or {}
    spend_days = {p: len(bucket.spend_days[p] - bucket.missing_spend_days[p]) for p in expected_platforms}
    bucket_has_invalid_spend = any(bool(bucket.missing_spend_days[p]) for p in expected_platforms)
    if not dims:
        # Overall totals need every expected platform synced on every day of the window at some entity level
        # (account rows alone may be absent for zero-delivery days), and no invalid spend inside this bucket.
        ads_complete = (
            ads_supported
            and bool(expected_platforms)
            and not bucket_has_invalid_spend
            and all(window <= observed.get(p, set()) for p in expected_platforms)
            and bucket.ads["row_count"] > 0
        )
    else:
        # Scoped entity/channel/marketer/page/ad rows: valid whenever the platform has synced facts in the window and
        # this bucket holds no invalid spend rows, without requiring each entity to spend on every calendar day.
        platform_dim = dims.get("platform")
        platform_ok = platform_dim is None or bool(window & observed.get(platform_dim, set()))
        ads_complete = (
            ads_supported
            and platform_ok
            and not bucket_has_invalid_spend
            and bucket.ads["row_count"] > 0
        )
    if not ads_complete:
        for field in SPEND_METRICS:
            metrics[field] = None
    ads_currency = metrics["currency"] if bucket.ads["currencies"] else None
    payment_currency = next(iter(bucket.period)) if len(bucket.period) == 1 else None
    currency = ads_currency or payment_currency
    if ads_currency == "MIXED" or len(bucket.period) > 1 or (ads_currency and payment_currency and ads_currency != payment_currency):
        currency = "MIXED"
        for field in (*SPEND_METRICS, "conversion_value", "aov"):
            metrics[field] = None
    counts = bucket.counts
    contacts_observed = counts["contacts"] > 0
    messages_observed = counts["message_rows"] > 0
    marketing = scope == "marketing"
    metrics.update({key: counts[key] if contacts_observed else None for key in LEVELS})
    c1_ad_val = (
        finalize_metrics(bucket.ad_reach)["reach"]
        if bucket.ad_reach["row_count"] > 0
        else None
    )
    metrics.update(
        c3=counts["contacts"] if marketing and contacts_observed else None,
        c2b=counts["c2b"] if messages_observed else None,
        c1=c1_ad_val if ads_supported else None,
        reach=c1_ad_val if ads_supported else None,
        reach_daily_sum=c1_ad_val if ads_supported else None,
        c2=metrics["clicks"] if ads_supported else None,
        c1_is_daily_sum=bool(ads_supported and c1_ad_val is not None and bucket.ad_reach["row_count"] > 1),
        paid_any=counts["paid_any"] if contacts_observed else None,
        collected_revenue=_money_total(bucket.period),
        cohort_revenue=_money_total(bucket.cohort),
        unattributed_revenue=_money_total(bucket.unattributed),
        currency=currency,
    )
    metrics["c3_per_day"] = _ratio(metrics["c3"], days)
    metrics["arpu_paid"] = _ratio(_money_total(bucket.paying_cohort), metrics["paid_any"])
    metrics["arpu_full"] = _ratio(_money_total(bucket.fully_paid), metrics["l8"])
    metrics["arpu_c3"] = _ratio(metrics["cohort_revenue"], metrics["c3"])
    for field, (numerator, denominator) in RATIOS.items():
        numerator_value = metrics[numerator] if denominator == "c3" else bucket.intersections[field]
        metrics[field] = _ratio(numerator_value, metrics[denominator])
    metrics["c3_per_c2b"] = _ratio(metrics["c3"], metrics["c2b"])
    metrics["c3_per_c2"] = _ratio(metrics["c3"], metrics["c2"])
    metrics["c2_per_c1"] = _ratio(metrics["c2"], metrics["c1"])
    l4_ev = len(bucket.event_contacts["l4"])
    l6_ev = len(bucket.event_contacts["l6"])
    l8_ev = len(bucket.event_contacts["l8"])
    paid_ev = len(bucket.event_contacts["paid_any"])
    metrics["l4_event"] = l4_ev if (contacts_observed or l4_ev > 0) else None
    metrics["l6_event"] = l6_ev if l6_ev > 0 else None
    metrics["l8_event"] = l8_ev if (contacts_observed or l8_ev > 0 or bool(bucket.period)) else None
    metrics["paid_any_event"] = paid_ev if (contacts_observed or paid_ev > 0 or bool(bucket.period)) else None
    metrics["l4_event_per_c3"] = _ratio(metrics["l4_event"], metrics["c3"])
    metrics["l8_event_per_c3"] = _ratio(metrics["l8_event"], metrics["c3"])
    metrics["l8_event_per_l4_event"] = _ratio(metrics["l8_event"], metrics["l4_event"])
    metrics["arpu_event"] = _ratio(metrics["collected_revenue"], metrics["paid_any_event"])
    metrics["cohort_pl_pct"] = _ratio(metrics["spend"], metrics["cohort_revenue"])
    attributed_cash = _money_total(bucket.paid_period) if ads_currency in bucket.paid_period else None
    metrics["attributed_revenue"] = attributed_cash
    metrics["pl_pct"] = _ratio(metrics["spend"], attributed_cash)
    metrics["business_roas"] = _ratio(attributed_cash, metrics["spend"])
    metrics["metricMeta"] = {
        "plDenominator": attributed_cash,
        "collectedRevenue": metrics["collected_revenue"],
        "plBasis": "provider_spend_over_marketing_ads_channel_cash_receipts",
        "intersections": {
            "l8_per_l6": {"numerator": bucket.intersections["l8_per_l6"], "denominator": metrics["l6"]},
            "l6_per_l4": {"numerator": bucket.intersections["l6_per_l4"], "denominator": metrics["l4"]},
            "l5_per_l4": {"numerator": bucket.intersections["l5_per_l4"], "denominator": metrics["l4"]},
            "l8_per_l4": {"numerator": bucket.intersections["l8_per_l4"], "denominator": metrics["l4"]},
        },
    }
    metrics["cost_per_c1_cpm"] = (
        (metrics["spend"] * 1000.0 / metrics["c1"])
        if metrics["spend"] is not None and metrics["c1"] is not None and metrics["c1"] > 0
        else None
    )
    metrics["cost_per_c2"] = _ratio(metrics["spend"], metrics["c2"])
    for field in ("c2b", "c3", *LEVELS):
        metrics[f"cost_per_{field}"] = _ratio(metrics["spend"], metrics[field])
    ads_classifiable = marketing and all(dims.get(key) != "unknown" for key in ("marketer", "page") if key in dims)
    platform_gaps = coverage.get("platformCoverageGaps") or {}
    scoped_verified_entity = any(dims.get(k) not in (None, "", "unknown") for k in ("account", "campaign", "adset", "ad"))
    affected_platform_gaps = [
        platform_gaps[p] for p in expected_platforms if p in platform_gaps
    ]
    population_compatible = scoped_verified_entity or not affected_platform_gaps
    optimization_eligible = bool(ads_complete and population_compatible)
    attach_kpis(
        metrics, date_range=dates, policies=policies,
        coverage={
            "pl_pct": ads_complete and population_compatible and coverage["receiptsThroughWindow"],
            "cost_per_c3": ads_complete and population_compatible and coverage["marketingThroughWindow"],
            "cost_per_c2b": ads_complete and population_compatible and coverage["marketingThroughWindow"],
        },
        applicable=ads_supported and ads_classifiable and ads_currency in (None, "VND"),
        scope={
            "platform": dims.get("platform"),
            "marketer_code": dims.get("marketer"),
            "sale_code": dims.get("sale"),
            "market_code": dims.get("market"),
            "product_code": dims.get("product"),
        },
        denominators={"pl_pct": attributed_cash},
    )
    metrics["coverage"] = {
        "adsDays": dict(sorted(spend_days.items())),
        "adsComplete": ads_complete,
        "populationCompatible": population_compatible,
        "optimizationEligible": optimization_eligible,
        "platformCoverageGaps": affected_platform_gaps,
        "contactsObserved": contacts_observed,
        "messagesObserved": messages_observed,
        "c1IsDailySum": metrics["c1_is_daily_sum"],
        "c1Basis": "ad" if ads_supported else None,
    }
    return metrics


def _identity(dims, group_by):
    return tuple(dims.get(field) or "unknown" for field in group_by)


def _sort_rows(rows, field, direction, group_by):
    if field in group_by:
        order = lambda row: row["dimensionLabels"][field].casefold()
    else:
        order = lambda row: row[field]
    present = [row for row in rows if row.get(field) is not None]
    absent = [row for row in rows if row.get(field) is None]
    return sorted(present, key=order, reverse=direction == "desc") + absent


def _bounds(point, grain, raw_from, raw_to):
    start = date.fromisoformat(point)
    if grain == "week":
        end = start + timedelta(days=6)
    elif grain == "month":
        end = (start.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
    else:
        end = start
    incomplete = point < raw_from or end.isoformat() > raw_to
    return {"from": max(point, raw_from), "to": min(end.isoformat(), raw_to)}, incomplete


def query_v81_performance(token, tenant, req, fetcher=None, *, comparison_membership=None):
    """Shared reporting view. Aggregate facts prior to evaluating metric predicates."""
    now = datetime.now(timezone.utc).date()
    dates = req.get("dateRange") or {}
    if not isinstance(dates, dict):
        raise ValueError("Khoảng ngày báo cáo không hợp lệ.")
    start = _iso_day(dates.get("from", (now - timedelta(days=29)).isoformat()))
    end = _iso_day(dates.get("to", now.isoformat()))
    cutoff = _iso_day(req.get("asOfDate", max(end, now.isoformat())))
    if start > end or end > cutoff or (date.fromisoformat(end) - date.fromisoformat(start)).days > 366:
        raise ValueError("Chọn khoảng tối đa 367 ngày và ngày chốt từ cuối kỳ trở đi.")
    dates = {"from": start, "to": end}
    compare_range = req.get("compareRange")
    if compare_range is not None:
        if not isinstance(compare_range, dict):
            raise ValueError("Khoảng ngày so sánh không hợp lệ.")
        compare_from = _iso_day(compare_range.get("from"))
        compare_to = _iso_day(compare_range.get("to"))
        current_duration = date.fromisoformat(end) - date.fromisoformat(start)
        if compare_to >= start or date.fromisoformat(compare_to) - date.fromisoformat(compare_from) != current_duration:
            raise ValueError("Kỳ so sánh cần đứng trước kỳ hiện tại và có cùng số ngày.")
    scope = req.get("scope", "marketing")
    scopes = ("marketing", "sale_marketing", "sale_all")
    if scope not in scopes:
        raise ValueError("Phạm vi Marketing hoặc Sale chưa hợp lệ.")
    filters = _read_filters(req.get("filters"))
    group_by = _unique_keys(req.get("groupBy"), DIMENSIONS, "Nhóm theo", 4)
    columns = _unique_keys(req.get("columns"), METRICS | DIMENSIONS.keys(), "Cột", 150)
    trend = req.get("trend") or {}
    if not isinstance(trend, dict):
        raise ValueError("Cấu hình xu hướng không hợp lệ.")
    grain = trend.get("grain", "day")
    if grain not in ("day", "week", "month"):
        raise ValueError("Xu hướng hỗ trợ ngày, tuần và tháng.")
    trend_groups = _unique_keys(trend.get("groupBy"), DIMENSIONS, "Nhóm xu hướng", 3)
    trend_metrics = _unique_keys(trend.get("metrics"), METRICS, "Chỉ số xu hướng", 150)
    trend_picks = trend.get("series") or []
    if not isinstance(trend_picks, list) or len(trend_picks) > 100 or any(not isinstance(code, str) for code in trend_picks):
        raise ValueError("Danh sách chuỗi xu hướng không hợp lệ.")
    if not isinstance(req.get("sort") or {}, dict) or not isinstance(req.get("pagination") or {}, dict):
        raise ValueError("Cấu hình sắp xếp hoặc phân trang không hợp lệ.")
    sort = req.get("sort") or {}
    field = sort.get("field", "c3" if scope == "marketing" else "l1")
    direction = sort.get("direction", "desc")
    if not isinstance(field, str) or field not in METRICS | set(group_by) or direction not in ("asc", "desc"):
        raise ValueError("Cột hoặc chiều sắp xếp chưa hợp lệ.")
    paging = req.get("pagination") or {}
    try:
        page = max(1, int(paging.get("page", 1)))
        size = min(1000, max(1, int(paging.get("pageSize", 50))))
    except (ValueError, TypeError):
        raise ValueError("Thông số phân trang phải là số.") from None
    sections = req.get("sections") or []
    if not isinstance(sections, list) or len(sections) > 5:
        raise ValueError("Báo cáo hỗ trợ tối đa năm phần tổng hợp.")
    section_specs = {}
    for section in sections:
        if not isinstance(section, dict):
            raise ValueError("Phần tổng hợp chưa hợp lệ.")
        key, section_scope = section.get("key"), section.get("scope", scope)
        if not isinstance(key, str) or not re.fullmatch(r"[a-zA-Z][\w-]{0,30}", key) or key in section_specs or section_scope not in scopes:
            raise ValueError("Tên hoặc phạm vi phần tổng hợp chưa hợp lệ.")
        section_specs[key] = (section_scope, _unique_keys(section.get("groupBy"), DIMENSIONS, "Nhóm theo", 4))
    detail_selection = req.get("detailSelection") or []
    if not isinstance(detail_selection, list) or len(detail_selection) > 100 or any(
        not isinstance(row, dict) or set(row) != set(group_by) or any(not isinstance(v, str) for v in row.values())
        for row in detail_selection
    ):
        raise ValueError("Phạm vi chi tiết cần khớp các cột phân nhóm.")
    detail_level = req.get("detailLevel")
    if detail_level and detail_level not in AD_HIERARCHY:
        raise ValueError("Cấp chi tiết cần là tài khoản, chiến dịch, nhóm quảng cáo hoặc quảng cáo.")
    dim_filter = _conditions(req.get("conditions"), DIMENSIONS)
    metric_filter = _conditions(req.get("metricConditions"), METRICS, metric=True)
    kpi_filter_spec = _parse_kpi_filter(req.get("kpiFilter"))
    condition_fields = set()

    def collect_fields(condition):
        if isinstance(condition, dict):
            if "field" in condition:
                condition_fields.add(condition["field"])
            for nested in condition.get("conditions") or []:
                collect_fields(nested)

    collect_fields(req.get("conditions"))
    filter_fields = filters.keys() | condition_fields
    fetch = fetcher or fetch_paginated
    bundle, cache_hit = _load_prepared_window(fetch, token, tenant, start, end, cutoff)
    policies = bundle["policies"]
    inputs = bundle["inputs"]
    labels = bundle["labels"]
    ads = bundle["ads"]
    entity_meta = bundle.get("entity_meta") or {}
    coverage = bundle["coverage"]
    platform_days = bundle["platform_days"]
    snapshot = bundle["snapshot"]

    def matches(dims, *, omit=None):
        return all(field == omit or (dims.get(field) or "unknown") in values for field, values in filters.items()) and dim_filter(dims)

    def platform_scope(dims):
        expected = filters.get("platform", ACTIVE_PLATFORMS) & ACTIVE_PLATFORMS
        if "platform" in dims:
            return {dims["platform"]} & expected
        for field in AD_HIERARCHY:
            if dims.get(field) not in (None, "unknown"):
                return {dims[field].split("|", 1)[0]} & expected
        for field in AD_HIERARCHY & filters.keys():
            if "unknown" not in filters[field]:
                expected &= {value.split("|", 1)[0] for value in filters[field]}
        return expected

    def presentation(bucket, write_scope, dims, sub_dates, *, ads_supported=True):
        return _metrics(
            bucket, write_scope, dims, sub_dates, policies, coverage, platform_scope(dims),
            ads_supported=ads_supported, platform_days=platform_days,
        )

    def fact_allowed(event, fields, basis):
        kind, _, dims, row = event
        if kind == "ads":
            return fields <= AD_DIMENSIONS and row["entity_level"] == basis
        if kind == "message":
            return fields <= AD_DIMENSIONS and all(field in dims for field in fields - AD_HIERARCHY)
        return True

    def aggregate(write_scope, groups, sub_dates, *, with_trend=False, detail=False, ordered=True):
        fields = set(groups) | filter_fields
        basis = "ad" if fields & {"marketer", "page", "product", "campaign", "adset", "ad", "tracking"} else "account"
        ads_supported = write_scope == "marketing" and fields <= AD_DIMENSIONS
        eligible = [event for event in inputs[write_scope] if matches(event[2])]
        buckets = defaultdict(_Bucket)
        aggregate_events = []
        ad_reach_events = []
        for event in eligible:
            if fact_allowed(event, fields, basis):
                buckets[_identity(event[2], groups)].add(event)
                aggregate_events.append(event)
            elif ads_supported and event[0] == "ads" and event[3]["entity_level"] == "ad":
                _accumulate(buckets[_identity(event[2], groups)].ad_reach, event[3])
                ad_reach_events.append(event)
        if not groups:
            buckets[()]
        rows = []
        retained = set()
        for key, bucket in sorted(buckets.items()):
            dims = dict(zip(groups, key))
            values = presentation(bucket, write_scope, dims, sub_dates, ads_supported=ads_supported)
            if (comparison_membership is None or key in comparison_membership) and metric_filter(values) and _matches_kpi_filter(values, kpi_filter_spec):
                retained.add(key)
                row_meta = None
                for h_field in ("ad", "adset", "campaign", "account"):
                    if h_field in dims and dims[h_field] != "unknown":
                        base_meta = dict(entity_meta.get((h_field, dims[h_field])) or {})
                        if "provider" not in base_meta and "|" in dims[h_field]:
                            base_meta["provider"] = dims[h_field].split("|", 1)[0]
                        if base_meta.get("accountKey"):
                            base_meta["accountLabel"] = _display("account", base_meta["accountKey"], labels)
                        if base_meta.get("campaignKey"):
                            base_meta["campaignLabel"] = _display("campaign", base_meta["campaignKey"], labels)
                        if base_meta.get("adsetKey"):
                            base_meta["adsetLabel"] = _display("adset", base_meta["adsetKey"], labels)
                        row_meta = base_meta
                        break
                rows.append({
                    "key": json.dumps(key, ensure_ascii=False, separators=(",", ":")),
                    **dims, "dimensionLabels": {f: _display(f, val, labels) for f, val in dims.items()},
                    **({"entityMeta": row_meta} if row_meta else {}),
                    **values,
                })
        if ordered:
            rows = _sort_rows(rows, field, direction, groups)
        totals = _Bucket()
        for event in aggregate_events:
            if _identity(event[2], groups) in retained:
                totals.add(event)
        for event in ad_reach_events:
            if _identity(event[2], groups) in retained:
                _accumulate(totals.ad_reach, event[3])
        take_all = bool(req.get("exportAll")) and req.get("mode") == "export"
        offset = (page - 1) * size if ordered else 0
        result = {
            "summary": presentation(totals, write_scope, {}, sub_dates, ads_supported=ads_supported),
            "rows": rows if take_all else rows[offset:offset + size],
            "pagination": {
                "page": page if ordered else 1, "pageSize": size, "total": len(rows), "totalRows": len(rows),
                "totalPages": max(1, (len(rows) + size - 1) // size),
            },
            "spendBasis": basis if ads_supported else None,
        }
        if detail:
            selected = {_identity(row, groups) for row in detail_selection}
            detail_bucket = _Bucket()
            detail_by_entity = defaultdict(_Bucket)
            for event in eligible:
                identity = _identity(event[2], groups)
                if (identity not in retained or (selected and identity not in selected)):
                    continue
                if event[0] == "ads" and event[3]["entity_level"] != "ad":
                    continue
                if event[0] != "ads" or fields <= AD_DIMENSIONS:
                    detail_bucket.add(event)
                    entity_key = event[2].get(detail_level)
                    if entity_key and entity_key != "unknown":
                        detail_by_entity[entity_key].add(event)
            result["detailScope"] = {"adKeys": sorted(detail_bucket.ad_keys), "unlinked": detail_bucket.missing_ads}
            if detail_level:
                detail_rows = {}
                for key, bucket in detail_by_entity.items():
                    dims = ads.get(key, {}) if detail_level == "ad" else {}
                    detail_row = presentation(
                        bucket, write_scope, {**dims, "platform": key.split("|", 1)[0]}, sub_dates,
                        ads_supported=ads_supported,
                    )
                    if dims:
                        detail_row.update(
                            page_code=dims.get("page"),
                            marketer_code=dims.get("marketer"),
                            classification_status=dims.get("classification_status"),
                        )
                    detail_rows[key] = detail_row
                result["detailRows"] = detail_rows
        if with_trend:
            chart_fields = fields | set(trend_groups)
            chart_basis = "ad" if chart_fields & {"marketer", "page", "product", "campaign", "adset", "ad"} else basis
            chart = defaultdict(_Bucket)
            series = {}
            for event in eligible:
                if _identity(event[2], groups) not in retained:
                    continue
                allowed = fact_allowed(event, chart_fields, chart_basis)
                reach_only = not allowed and chart_fields <= AD_DIMENSIONS and event[0] == "ads" and event[3]["entity_level"] == "ad"
                if not allowed and not reach_only:
                    continue
                point = _grain(event[1], grain)
                key = _identity(event[2], trend_groups)
                series_id = json.dumps(key, ensure_ascii=False, separators=(",", ":"))
                series.setdefault(series_id, " · ".join(_display(f, v, labels) for f, v in zip(trend_groups, key)) or "Tổng")
                if not trend_picks or series_id in trend_picks:
                    if reach_only:
                        _accumulate(chart[(point, key)].ad_reach, event[3])
                    else:
                        chart[(point, key)].add(event)
            chart_rows = []
            if len(chart) > 12000:
                raise ValueError("Chọn ít chuỗi hơn hoặc rút ngắn khoảng ngày để xem biểu đồ.")
            for (point, key), bucket in sorted(chart.items()):
                dims = dict(zip(trend_groups, key))
                series_id = json.dumps(key, ensure_ascii=False, separators=(",", ":"))
                point_dates, partial = _bounds(point, grain, start, end)
                values = presentation(bucket, write_scope, dims, point_dates, ads_supported=write_scope == "marketing" and chart_fields <= AD_DIMENSIONS)
                if trend_metrics:
                    values = {key: value for key, value in values.items() if key in trend_metrics or key in ("kpi", "currency", "coverage")}
                chart_rows.append({
                    "date": point, "seriesKey": series_id, **dims, "dimensionLabels": {f: _display(f, v, labels) for f, v in dims.items()},
                    "incompletePeriod": partial, **values,
                })
            result["trend"] = {"rows": chart_rows, "grain": grain, "groupBy": trend_groups, "series": series, "spendBasis": chart_basis}
        return result, retained

    result, retained = aggregate(scope, group_by, dates, with_trend="trend" in req, detail=comparison_membership is None)
    if compare_range is not None:
        # Align cohort maturity across periods and apply the metric predicate to the
        # current retained group keys only. The previous window uses the same filter scope.
        maturity = date.fromisoformat(cutoff) - date.fromisoformat(end)
        comparison = query_v81_performance(token, tenant, {
            **req, "dateRange": {"from": compare_from, "to": compare_to}, "compareRange": None,
            "asOfDate": (date.fromisoformat(compare_to) + maturity).isoformat(),
            "detailLevel": None, "detailSelection": [], "sections": [], "metricConditions": None,
        }, fetcher=fetcher, comparison_membership=retained)
        result["comparison"] = {
            "dateRange": comparison["dateRange"], "snapshot": comparison["snapshot"],
            "summary": comparison["summary"], "coverage": comparison["coverage"],
        }
        if "trend" in result:
            result["trend"]["comparisonRows"] = comparison["trend"]["rows"]
    include_filter_options = req.get("includeFilterOptions", True) is not False
    filter_options = {}
    filter_labels = {}
    if include_filter_options:
        options_counts: dict[str, dict[str, int]] = {field: defaultdict(int) for field in DIMENSIONS}
        for event in inputs[scope]:
            dims = event[2]
            for option in DIMENSIONS:
                if option in dims and matches(dims, omit=option):
                    options_counts[option][dims[option]] += 1
        for field, cmap in options_counts.items():
            ordered_vals = sorted(cmap.keys(), key=lambda val: (-cmap[val], _display(field, val, labels).casefold()))
            filter_options[field] = [{"value": val, "label": _display(field, val, labels), "count": cmap[val]} for val in ordered_vals]
            # filterOptions already ships {value, label, count}; only populate lightweight filterLabels for non-hierarchy fields
            if field not in ("campaign", "adset", "ad"):
                filter_labels[field] = {val: _display(field, val, labels) for val in ordered_vals}
    return {
        **result, "view": "performance", "dateRange": dates, "scope": scope, "groupBy": group_by, "asOfDate": cutoff,
        "columns": columns or list(group_by) + list(DEFAULT_COLUMNS),
        "kpiFilter": kpi_filter_spec,
        "sections": {
            key: aggregate(write_scope, groups, dates, ordered=False)[0] for key, (write_scope, groups) in section_specs.items()
        },
        "filterOptions": filter_options,
        "filterLabels": filter_labels,
        "countUnit": "facts",
        "coverage": coverage,
        "snapshot": snapshot,
        "cacheHit": cache_hit,
        "queryEngine": "v6_v81_cached" if cache_hit else "v6_v81_windowed",
        "capabilities": {
            "dimensions": DIMENSIONS,
            "providerHierarchy": list(PROVIDER_HIERARCHY),
            "businessFacets": list(BUSINESS_FACETS),
            "metrics": sorted(METRICS),
            "adsDimensions": sorted(AD_DIMENSIONS),
            "timePerspectives": {"revenue": "payment_date", "funnel": "marketing_cohort" if scope == "marketing" else "sale_cohort", "spend": "provider_date"},
            "arpuDenominator": "cohort_paid_any",
            "plBasis": "provider_spend_over_marketing_ads_channel_cash_receipts",
            "definitions": {
                "c1": "C1 cộng lượt tiếp cận theo quảng cáo và ngày theo ADR-0019. Có thể trùng người xem giữa quảng cáo hoặc ngày.",
                "c2": "C2 (Click) lấy tổng lượt nhấp theo nền tảng theo quy ước ADR-0013; lượt click liên kết vẫn chọn xem độc lập.",
                "pl_pct": "PL = Chi tiêu quảng cáo / Doanh thu thực thu gán kênh Marketing Ads (tách riêng với Tổng học phí toàn kỳ gồm cả nguồn ngoài Marketing hoặc chưa gán kênh).",
                "l4": "Số contact có bằng chứng T2.1–T3 hoặc lịch test. Ánh xạ trạng thái vẫn cần xác nhận.",
                "l8_per_l6": "Tỷ lệ giao nhau các contact có bằng chứng đồng thời cả L6 và L8 trong kỳ (không suy diễn mốc L6 bị thiếu từ snapshot L8).",
                "c3_per_c2b": "Tỷ số giữa số C3 duy nhất và số lượt nhắn trong kỳ, hai phép đếm độc lập.",
                "unattributed_revenue": "Học phí thực thu chưa có liên kết quảng cáo đã xác minh.",
            },
        },
    }


def _parse_kpi_filter(raw):
    """Validates V8.3 KPI quick filter spec without overwriting custom metricConditions."""
    if raw in (None, "", "all"):
        return None
    valid_modes = {"any_bad", "warning_only", "all_good", "insufficient"}
    valid_statuses = {"GOOD", "WARNING", "BAD", "INSUFFICIENT_DATA", "UNAVAILABLE"}
    if isinstance(raw, str):
        if raw in valid_modes:
            return {"mode": raw}
        raise ValueError("Bộ lọc nhanh trạng thái KPI không hợp lệ.")
    if isinstance(raw, dict):
        mode = raw.get("mode")
        if mode in (None, "", "all"):
            return None
        if mode in valid_modes:
            return {"mode": mode}
        if mode == "metric":
            metric = raw.get("metric")
            status = raw.get("status")
            if metric not in KPI_METRIC_KEYS or status not in valid_statuses:
                raise ValueError("Chỉ số hoặc trạng thái KPI không hợp lệ.")
            return {"mode": "metric", "metric": metric, "status": status}
    raise ValueError("Bộ lọc nhanh trạng thái KPI không hợp lệ.")


def _matches_kpi_filter(values: dict, spec: dict | None) -> bool:
    """Canonical post-aggregation KPI status evaluator (V8.3 Section 16.2)."""
    if not spec:
        return True
    kpi_map = values.get("kpi") or {}
    mode = spec["mode"]
    if mode == "metric":
        entry = kpi_map.get(spec["metric"])
        return isinstance(entry, dict) and entry.get("status") == spec["status"]
    applicable = [
        kpi_map[m].get("status")
        for m in KPI_METRIC_KEYS
        if isinstance(kpi_map.get(m), dict) and kpi_map[m].get("status") != "NOT_APPLICABLE"
    ]
    if mode == "any_bad":
        return any(st == "BAD" for st in applicable)
    if mode == "warning_only":
        return any(st == "WARNING" for st in applicable) and not any(st == "BAD" for st in applicable)
    if mode == "all_good":
        return len(applicable) > 0 and all(st == "GOOD" for st in applicable)
    if mode == "insufficient":
        return any(st in ("INSUFFICIENT_DATA", "UNAVAILABLE") for st in applicable)
    return True


def query_v81_facets(token, tenant, req, fetcher=None):
    """V8.3 provider-hierarchy vs relational-business facets with self-excluding counts and conflict hints."""
    now = datetime.now(timezone.utc).date()
    dates = req.get("dateRange") or {}
    if not isinstance(dates, dict):
        raise ValueError("Khoảng ngày báo cáo không hợp lệ.")
    start = _iso_day(dates.get("from", (now - timedelta(days=29)).isoformat()))
    end = _iso_day(dates.get("to", now.isoformat()))
    cutoff = _iso_day(req.get("asOfDate", max(end, now.isoformat())))
    if start > end or end > cutoff or (date.fromisoformat(end) - date.fromisoformat(start)).days > 366:
        raise ValueError("Chọn khoảng tối đa 367 ngày và ngày chốt từ cuối kỳ trở đi.")
    scope = req.get("scope", "marketing")
    if scope not in ("marketing", "sale_marketing", "sale_all"):
        raise ValueError("Phạm vi Marketing hoặc Sale chưa hợp lệ.")
    filters = _read_filters(req.get("filters"))
    dim_filter = _conditions(req.get("conditions"), DIMENSIONS)
    auto_prune_hierarchy = bool(req.get("autoPruneHierarchy", False))
    fetch = fetcher or fetch_paginated
    bundle, cache_hit = _load_prepared_window(fetch, token, tenant, start, end, cutoff)
    inputs = bundle["inputs"]
    labels = bundle["labels"]

    def matches_dict(dims, flt, *, omit=None):
        return all(field == omit or (dims.get(field) or "unknown") in values for field, values in flt.items()) and dim_filter(dims)

    # 1. Validate ONLY true provider hierarchy children (account -> campaign -> adset -> ad) against active parent(s)
    provider_active: dict[str, set[str]] = {}
    invalid_provider_children = []
    sanitized_filters: dict[str, list[str]] = {}
    for idx, field in enumerate(PROVIDER_HIERARCHY):
        if field not in filters:
            continue
        if idx == 0 or not provider_active:
            provider_active[field] = set(filters[field])
            sanitized_filters[field] = sorted(filters[field])
            continue
        available_vals = {
            event[2][field]
            for event in inputs[scope]
            if field in event[2] and matches_dict(event[2], provider_active)
        }
        valid_here = []
        for selected in sorted(filters[field]):
            if selected in available_vals:
                valid_here.append(selected)
            else:
                invalid_provider_children.append({
                    "field": field,
                    "fieldLabel": DIMENSIONS[field],
                    "value": selected,
                    "label": _display(field, selected, labels),
                    "reason": "Không thuộc phạm vi cấp cha quảng cáo đang chọn",
                })
        if auto_prune_hierarchy:
            if valid_here:
                provider_active[field] = set(valid_here)
                sanitized_filters[field] = valid_here
        else:
            provider_active[field] = set(filters[field])
            sanitized_filters[field] = sorted(filters[field])

    # 2. Preserve ALL deliberate relational business facets (never silently dropped!)
    active_filters: dict[str, set[str]] = dict(provider_active)
    for field in BUSINESS_FACETS:
        if field in filters:
            active_filters[field] = set(filters[field])
            sanitized_filters[field] = sorted(filters[field])

    # 3. Compute self-excluding facet counts and total matched facts
    options_counts: dict[str, dict[str, int]] = {field: defaultdict(int) for field in DIMENSIONS}
    matched_facts = 0
    for event in inputs[scope]:
        dims = event[2]
        if matches_dict(dims, active_filters):
            matched_facts += 1
        for option in DIMENSIONS:
            if option in dims and matches_dict(dims, active_filters, omit=option):
                options_counts[option][dims[option]] += 1

    # 4. If deliberate intersection is empty, surface explicit conflict hints (without deleting user selections)
    conflict_hints = []
    if matched_facts == 0 and active_filters:
        for field in (*PROVIDER_HIERARCHY, *BUSINESS_FACETS):
            if field not in active_filters:
                continue
            without_count = sum(1 for event in inputs[scope] if matches_dict(event[2], active_filters, omit=field))
            if without_count > 0:
                conflict_hints.append({
                    "field": field,
                    "fieldLabel": DIMENSIONS[field],
                    "selectedValues": sorted(active_filters[field]),
                    "selectedLabels": [_display(field, v, labels) for v in sorted(active_filters[field])],
                    "matchesIfCleared": without_count,
                })

    filter_options = {}
    filter_labels = {}
    for field, cmap in options_counts.items():
        ordered_vals = sorted(cmap.keys(), key=lambda val: (-cmap[val], _display(field, val, labels).casefold()))
        filter_options[field] = [{"value": val, "label": _display(field, val, labels), "count": cmap[val]} for val in ordered_vals]
        filter_labels[field] = {val: _display(field, val, labels) for val in ordered_vals}

    return {
        "view": "facets",
        "dateRange": {"from": start, "to": end},
        "scope": scope,
        "snapshot": bundle["snapshot"],
        "cacheHit": cache_hit,
        "countUnit": "facts",
        "matchedFacts": matched_facts,
        "providerHierarchy": list(PROVIDER_HIERARCHY),
        "businessFacets": list(BUSINESS_FACETS),
        "filterOptions": filter_options,
        "filterLabels": filter_labels,
        "sanitizedFilters": sanitized_filters,
        "invalidProviderChildren": invalid_provider_children,
        "droppedInvalid": invalid_provider_children if auto_prune_hierarchy else [],
        "conflictHints": conflict_hints,
    }
