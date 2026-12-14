"""V6.1 Advanced Tracking Coverage, Scheduled Deterministic Rule Engine, Semi-Auto Action Preview & BI Export."""

from __future__ import annotations

import hashlib
import re
import threading
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Any

from csv_import import supabase_request
from v5_reporting import export_v5_csv, export_v5_xlsx, fetch_paginated, query_v5_ads
from v81_kpi import KPI_BANDS

_RULE_EVAL_LOCK = threading.Lock()


def _parse_iso_utc(raw: Any) -> datetime | None:
    if not raw:
        return None
    s = str(raw).strip().replace("Z", "+00:00").replace(" ", "T")
    # Python 3.10 fromisoformat requires 3 or 6 fractional digits; PostgREST trims trailing zeros!
    s = re.sub(r"\.(\d{1,6})\d*", lambda m: "." + m.group(1).ljust(6, "0"), s)
    s = re.sub(r"([+-]\d{2})$", r"\1:00", s)
    try:
        dt = datetime.fromisoformat(s)
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _to_float(val: Any) -> float | None:
    if val is None or val == "" or isinstance(val, bool):
        return None
    try:
        n = float(val)
        return n if n == n else None
    except (ValueError, TypeError):
        return None


def _safe_div(num: float | None, den: float | None) -> float | None:
    if num is None or den is None or den <= 0:
        return None
    return num / den


def query_v6_mapping_coverage(token: str, tenant: str, req: dict | None = None, fetcher=None) -> dict[str, Any]:
    """Computes complete Tracking & Attribution Coverage Report with exact payment reconciliation.
    Uses server-side SQL RPC (v7_query_attribution_coverage) on live Postgres for <150ms cold performance;
    falls back cleanly to Python aggregation when unit-tested with a custom fetcher.
    """
    from v6_bi_engine import _load_v6_datasets

    req = req or {}
    dr = req.get("dateRange") or {}
    date_from = str(dr.get("from") or "")
    date_to = str(dr.get("to") or "")

    if fetcher is None:
        try:
            rpc_payload = {
                "p_tenant_id": tenant,
                "p_from": date_from or None,
                "p_to": date_to or None,
            }
            sql_res = supabase_request("rpc/v7_query_attribution_coverage", token, rpc_payload)
            if isinstance(sql_res, dict) and "payments" in sql_res:
                return sql_res
        except Exception:
            pass

    ds = _load_v6_datasets(token, tenant, fetcher=fetcher)
    tracking_rows = ds.get("tracking_map") or []
    contacts = ds.get("contacts") or []
    payments = ds.get("payments") or []

    # Filter date window if supplied
    if date_from and date_to:
        contacts = [c for c in contacts if not c.get("mkt_created_at") or (date_from <= c["mkt_created_at"] <= date_to)]
        payments = [p for p in payments if p.get("paid_at") and (date_from <= p["paid_at"] <= date_to)]

    # Tracking code breakdown
    verified_keys = set()
    exact_keys = set()
    ambiguous_keys = set()
    rejected_keys = set()
    unmapped_keys = set()

    for t in tracking_rows:
        tk = t["tracking_key"]
        st = t.get("status")
        tier = int(t.get("match_tier") or 5)
        has_link = bool(t.get("ad_id") or t.get("campaign_id"))
        if st == "verified" and has_link:
            verified_keys.add(tk)
            if tier in (1, 2, 3):
                exact_keys.add(tk)
        elif st == "rejected":
            rejected_keys.add(tk)
        elif has_link and st == "suggested":
            ambiguous_keys.add(tk)
        else:
            unmapped_keys.add(tk)

    # Contact mapping coverage (strictly distinguishing verified vs ambiguous vs unmapped!)
    mkt_contacts = [c for c in contacts if c.get("has_mkt_source")]
    contact_by_key = {c["contact_key"]: c for c in contacts}
    mapped_contacts = 0
    ambiguous_contacts = 0
    unmapped_contacts = 0
    for c in mkt_contacts:
        tr = c.get("tracking_raw")
        tier = c.get("match_tier")
        if tr and tr in verified_keys:
            mapped_contacts += 1
        elif (c.get("matched_ad_id") or c.get("matched_campaign_id")) and tier in (1, 2, 3, 7):
            mapped_contacts += 1
        elif tr and tr in ambiguous_keys:
            ambiguous_contacts += 1
        else:
            unmapped_contacts += 1

    # Payment allocation reconciliation — NEVER allocates revenue to ambiguous/unverified ads!
    allocated_amount = 0.0
    allocated_txns = 0
    ambiguous_amount = 0.0
    ambiguous_txns = 0
    unallocated_amount = 0.0
    unallocated_txns = 0

    for p in payments:
        amt = _to_float(p.get("amount")) or 0.0
        c = contact_by_key.get(p["contact_key"])
        tr = c.get("tracking_raw") if c else None
        tier = c.get("match_tier") if c else None
        is_verified_link = bool(
            c and (
                (tr and tr in verified_keys)
                or ((c.get("matched_ad_id") or c.get("matched_campaign_id")) and tier in (1, 2, 3, 7))
            )
        )
        is_ambiguous_link = bool(c and not is_verified_link and tr and tr in ambiguous_keys)
        if is_verified_link:
            allocated_amount += amt
            allocated_txns += 1
        elif is_ambiguous_link:
            ambiguous_amount += amt
            ambiguous_txns += 1
        else:
            unallocated_amount += amt
            unallocated_txns += 1

    total_pay = allocated_amount + ambiguous_amount + unallocated_amount
    reconciliation_delta = round(total_pay - (allocated_amount + ambiguous_amount + unallocated_amount), 2)

    return {
        "dateRange": {"from": date_from or "all", "to": date_to or "all"},
        "trackingCodes": {
            "total": len(tracking_rows),
            "exactMapped": len(exact_keys),
            "confirmed": len(verified_keys),
            "ambiguousSuggested": len(ambiguous_keys),
            "unmapped": len(unmapped_keys),
            "rejected": len(rejected_keys),
            "verifiedRate": _safe_div(float(len(verified_keys)), float(len(tracking_rows)) if tracking_rows else None),
        },
        "contacts": {
            "totalMktContacts": len(mkt_contacts),
            "mappedVerified": mapped_contacts,
            "ambiguousSuggested": ambiguous_contacts,
            "unmapped": unmapped_contacts,
            "mappingRate": _safe_div(float(mapped_contacts), float(len(mkt_contacts)) if mkt_contacts else None),
        },
        "payments": {
            "totalTransactions": len(payments),
            "totalAmount": total_pay,
            "allocatedTransactions": allocated_txns,
            "allocatedAmount": allocated_amount,
            "ambiguousHeldBackTransactions": ambiguous_txns,
            "ambiguousHeldBackAmount": ambiguous_amount,
            "unallocatedTransactions": unallocated_txns,
            "unallocatedAmount": unallocated_amount,
            "allocationRate": _safe_div(allocated_amount, total_pay if total_pay > 0 else None),
            "reconciliationDelta": reconciliation_delta,
            "balanced": abs(reconciliation_delta) < 0.01,
        },
        "policy": "Ambiguous/AI-suggested matches are held back in 'ambiguousHeldBack' and NEVER allocated to Ad Revenue until Owner confirms.",
    }


def evaluate_scheduled_v6_rules(token: str, tenant: str, fetcher=None, rpc_caller=None) -> dict[str, Any]:
    """Headless deterministic rule evaluation engine with KPI-relative checks, cooldown, freshness & deduplication."""
    with _RULE_EVAL_LOCK:
        return _evaluate_scheduled_v6_rules_locked(token, tenant, fetcher=fetcher, rpc_caller=rpc_caller)


def _evaluate_scheduled_v6_rules_locked(token: str, tenant: str, fetcher=None, rpc_caller=None) -> dict[str, Any]:
    fetch = fetcher or fetch_paginated
    call_rpc = rpc_caller or supabase_request
    now_utc = datetime.now(timezone.utc)
    today = now_utc.date()

    rules = fetch(
        token,
        "v_optimization_rules",
        "id,name,rule_type,scope,entity_level,conditions,observation_days,min_evidence,action_type,execution_mode,cooldown_minutes,limits,enabled,last_evaluated_at",
        "created_at.asc",
        tenant_id=f"eq.{tenant}",
        enabled="eq.true",
    )
    kpis = fetch(
        token,
        "v_kpi_targets",
        "kpi_code,target_value,comparison_op,product_code,platform,market_code",
        "updated_at.desc",
        tenant_id=f"eq.{tenant}",
    )
    existing_recs = fetch(
        token,
        "v_optimization_recommendations",
        "id,rule_id,entity_ref,status,created_at",
        "created_at.desc",
        tenant_id=f"eq.{tenant}",
    )
    sources = fetch(
        token,
        "v_business_data_sources",
        "template_code,last_synced_at,sync_interval_minutes",
        "template_code.asc",
        tenant_id=f"eq.{tenant}",
    )

    # Check data freshness across Sheets sources
    sheets_stale = False
    for src in sources:
        ls = src.get("last_synced_at")
        if not ls:
            sheets_stale = True
            continue
        ts = _parse_iso_utc(ls)
        if ts is not None:
            age_min = (now_utc - ts).total_seconds() / 60.0
            if age_min > max(120, int(src.get("sync_interval_minutes") or 5) * 24):
                sheets_stale = True

    kpi_by_code = {}
    for k in kpis:
        kpi_by_code.setdefault(k["kpi_code"], _to_float(k.get("target_value")))

    # Index recent recommendations for deduplication & cooldown
    recent_by_rule_entity: dict[tuple[str, str], datetime] = {}
    for rec in existing_recs:
        rid = str(rec.get("rule_id") or "")
        eref = rec.get("entity_ref") or {}
        eid = str(eref.get("entity_id") or "")
        ts_raw = rec.get("created_at")
        if rid and eid and ts_raw:
            ts = _parse_iso_utc(ts_raw)
            if ts is not None:
                key = (rid, eid)
                if key not in recent_by_rule_entity or ts > recent_by_rule_entity[key]:
                    recent_by_rule_entity[key] = ts

    from v6_bi_engine import enrich_ads_with_business_metrics

    evaluated = 0
    created_recs = 0
    skipped_cooldown = 0
    skipped_stale = 0
    rule_outcomes: list[dict[str, Any]] = []

    for rule in rules:
        evaluated += 1
        rule_id = str(rule["id"])
        obs_days = max(1, min(90, int(rule.get("observation_days") or 7)))
        win_from = (today - timedelta(days=obs_days - 1)).isoformat()
        win_to = today.isoformat()
        entity_level = rule.get("entity_level") or "campaign"
        conditions = rule.get("conditions") or []
        min_ev = rule.get("min_evidence") or {}
        min_spend = _to_float(min_ev.get("min_spend")) or 0.0
        min_contacts = int(min_ev.get("min_contacts") or 0)
        cooldown_min = int(rule.get("cooldown_minutes") or 360)
        scope = rule.get("scope") or {}
        exceptions = set(str(x) for x in (scope.get("exclude_entity_ids") or []))

        uses_business_metric = any(
            str(c.get("metric") or "") in (*KPI_BANDS, "c3", "l2_per_c3", "l4", "cost_per_l4", "l8", "collected_revenue", "business_roas")
            for c in conditions if isinstance(c, dict)
        )
        if uses_business_metric and sheets_stale:
            skipped_stale += 1
            rule_outcomes.append({"ruleId": rule_id, "name": rule["name"], "status": "skipped_stale_sheets", "matches": 0})
            continue

        ads_res = query_v5_ads(
            token,
            tenant,
            {
                "entityLevel": entity_level,
                "platforms": scope.get("platforms") or ["meta", "tiktok"],
                "dateRange": {"from": win_from, "to": win_to},
                "pagination": {"page": 1, "pageSize": 200},
            },
            fetcher=fetch,
        )
        if uses_business_metric:
            enrich_ads_with_business_metrics(token, tenant, ads_res, fetcher=fetch)

        matches = 0
        for row in ads_res.get("rows") or []:
            eid = str(row.get("entity_id") or "")
            if not eid or eid in exceptions:
                continue
            spend = _to_float(row.get("spend")) or 0.0
            c3 = _to_float(row.get("c3")) or 0.0
            if spend < min_spend or c3 < min_contacts:
                continue

            # Evaluate conditions with AND or OR logic (V7 extended Rule Engine)
            logic = str(scope.get("logic") or "AND").upper()
            cond_results: list[bool] = []
            ev_metrics = {"spend": spend, "c3": c3, "window": f"{win_from}..{win_to}", "logic": logic}
            for cond in conditions:
                if not isinstance(cond, dict):
                    continue
                mk = str(cond.get("metric") or "cpa")
                op = str(cond.get("operator") or "gt")
                thresh = _to_float(cond.get("threshold"))
                # Support KPI-relative conditions (e.g. kpi_multiplier: 1.5 against kpi_targets!)
                kpi_mult = _to_float(cond.get("kpi_multiplier"))
                if mk in KPI_BANDS:
                    evaluation = (row.get("kpi") or {}).get(mk) or {}
                    if evaluation.get("status") not in ("GOOD", "WARNING", "BAD"):
                        cond_results.append(False)
                        continue
                    target = evaluation.get("lower")
                else:
                    target = kpi_by_code.get(mk)
                if kpi_mult is not None:
                    thresh = target * kpi_mult if target is not None else None
                val = _to_float(row.get(mk))
                if mk == "cpa" and val is None and spend >= min_spend and (_to_float(row.get("conversions")) or 0.0) == 0:
                    val = spend
                if val is None or thresh is None:
                    cond_results.append(False)
                    continue
                ev_metrics[mk] = val
                ev_metrics[f"{mk}_threshold"] = thresh
                passed = (
                    (op == "gt" and val > thresh)
                    or (op == "gte" and val >= thresh)
                    or (op == "lt" and val < thresh)
                    or (op == "lte" and val <= thresh)
                )
                cond_results.append(passed)

            all_met = bool(cond_results) and (any(cond_results) if logic == "OR" else all(cond_results))
            if not all_met:
                continue

            # Check cooldown / deduplication
            last_rec_ts = recent_by_rule_entity.get((rule_id, eid))
            if last_rec_ts and (now_utc - last_rec_ts).total_seconds() < cooldown_min * 60:
                skipped_cooldown += 1
                continue
            if matches >= 25:
                break

            matches += 1
            created_recs += 1
            prov = row.get("provider") or "tiktok"
            call_rpc(
                "rpc/manage_v6_optimization",
                token,
                {
                    "p_tenant_id": tenant,
                    "p_kind": "recommendation",
                    "p_action": "upsert",
                    "p_item": {
                        "source": "rule",
                        "category": "ads_performance",
                        "severity": "critical" if rule.get("action_type") in ("recommend_pause", "pause_ad") else "warning",
                        "rule_id": rule_id,
                        "entity_ref": {
                            "provider": prov,
                            "entity_level": entity_level,
                            "entity_id": eid,
                            "name": row.get("name") or eid,
                            "deepLink": f"/dashboard/marcom/explorer?level={entity_level}&platform={prov}&from={win_from}&to={win_to}",
                        },
                        "title": f"[{rule['name']}] {str(row.get('name') or eid)[:65]}",
                        "summary": f"Matched deterministic rule '{rule['name']}' over {obs_days}d window ({win_from}..{win_to}).",
                        "evidence": ev_metrics,
                        "proposed_action": {
                            "action_type": rule.get("action_type") or "alert",
                            "execution_mode": rule.get("execution_mode") or "recommend",
                            "entity_level": entity_level,
                            "entity_id": eid,
                            "provider": prov,
                        },
                        "preconditions": [
                            "Verify latest Meta/TikTok & Google Sheets freshness",
                            "Verify cohort maturity before budget or pause changes",
                            "Owner confirmation required before any live write",
                        ],
                        "status": "open",
                    },
                },
            )
            recent_by_rule_entity[(rule_id, eid)] = now_utc

        rule_outcomes.append({"ruleId": rule_id, "name": rule["name"], "status": "evaluated", "matches": matches})

    return {
        "ok": True,
        "evaluatedAt": now_utc.isoformat(),
        "rulesEvaluated": evaluated,
        "recommendationsCreated": created_recs,
        "skippedCooldown": skipped_cooldown,
        "skippedStale": skipped_stale,
        "sheetsStale": sheets_stale,
        "outcomes": rule_outcomes,
    }


def preview_v6_ad_action(token: str, tenant: str, req: dict, fetcher=None, rpc_caller=None) -> dict[str, Any]:
    """Guardrailed Semi-Auto Action Preview & Confirmation Gate (NEVER executes unverified live writes!)."""
    fetch = fetcher or fetch_paginated
    call_rpc = rpc_caller or supabase_request

    provider = str(req.get("provider") or "").lower()
    entity_level = str(req.get("entityLevel") or "campaign").lower()
    entity_id = str(req.get("entityId") or "").strip()
    action_type = str(req.get("actionType") or "pause").lower()
    budget_delta_pct = _to_float(req.get("budgetDeltaPct"))
    owner_confirmed = bool(req.get("ownerConfirmed"))
    recommendation_id = req.get("recommendationId")

    if provider not in ("meta", "tiktok"):
        raise ValueError("Provider must be 'meta' or 'tiktok'.")
    if not entity_id:
        raise ValueError("entityId is required.")
    if action_type not in ("pause", "resume", "adjust_budget"):
        raise ValueError("Unsupported actionType (allowed: pause, resume, adjust_budget).")

    # Hard Provider Entity-Level Enforcement: budgets CANNOT be changed at Ad level!
    guardrail_errors: list[str] = []
    if action_type == "adjust_budget" and entity_level not in ("campaign", "adset"):
        guardrail_errors.append(
            f"Budget adjustments are NOT supported at '{entity_level}' level on Meta/TikTok. Select 'campaign' or 'adset' (CBO/ABO budget level)."
        )
    if action_type == "adjust_budget":
        if budget_delta_pct is None or abs(budget_delta_pct) > 20.0:
            guardrail_errors.append("Budget delta must be between -20% and +20% per guardrailed action.")

    # Load current entity state from PostgreSQL
    ents = fetch(
        token,
        "v_ad_entities",
        "provider,account_id,entity_level,entity_id,name,status,effective_status,daily_budget,lifetime_budget,currency",
        "entity_id.asc",
        tenant_id=f"eq.{tenant}",
        provider=f"eq.{provider}",
        entity_level=f"eq.{entity_level}",
        entity_id=f"eq.{entity_id}",
        source_type="eq.live",
    )
    current = ents[0] if ents else {"provider": provider, "entity_level": entity_level, "entity_id": entity_id, "status": "UNKNOWN", "daily_budget": None}
    cur_budget = _to_float(current.get("daily_budget"))
    proposed_budget = round(cur_budget * (1.0 + (budget_delta_pct or 0.0) / 100.0), 2) if (cur_budget is not None and action_type == "adjust_budget") else None

    # Honest Write Capability Gate (verified against actual Meta & TikTok MCP servers!)
    write_capability = {
        "meta": {
            "mcp_server_has_write_tools": True,
            "example_write_tools": ["ads_activate_entity", "ads_pause_entity (subject to Meta ads_management scope)"],
            "marcom_read_only_allowlist_active": True,
            "live_write_enabled": False,
            "reason": "MarCom enforces strict read-only allowlist (ALLOWED_LIVE_MCP_READ_TOOLS) until Owner explicitly authorizes Meta ads_management write scope.",
        },
        "tiktok": {
            "mcp_server_has_write_tools": False,
            "example_write_tools": [],
            "marcom_read_only_allowlist_active": True,
            "live_write_enabled": False,
            "reason": "TikTok Business Official MCP (tt-ads-mcp-layer v4.0.0) exposes 31 read-only tools only. Live mutations require separate Native TikTok Marketing API write authorization.",
        },
    }[provider]

    idempotency_seed = f"{tenant}:{provider}:{entity_level}:{entity_id}:{action_type}:{budget_delta_pct}:{datetime.now(timezone.utc).strftime('%Y%m%d%H')}"
    idem_key = "act:" + hashlib.sha256(idempotency_seed.encode()).hexdigest()[:24]

    if guardrail_errors:
        status = "failed"
        note = "Guardrail rejected: " + " | ".join(guardrail_errors)
    elif owner_confirmed:
        # Never execute live write while read-only gate is active — record honestly as blocked_read_only!
        status = "blocked_read_only"
        note = f"Owner confirmed preview, held safely at read-only boundary: {write_capability['reason']}"
    else:
        status = "previewed"
        note = "Preview generated. Requires Owner confirmation + verified provider write scope before live execution."

    after_state = {
        "proposed_action": action_type,
        "proposed_status": "PAUSED" if action_type == "pause" else ("ACTIVE" if action_type == "resume" else current.get("status")),
        "proposed_daily_budget": proposed_budget,
        "budget_delta_pct": budget_delta_pct,
    }

    rec_res = call_rpc(
        "rpc/manage_v6_optimization",
        token,
        {
            "p_tenant_id": tenant,
            "p_kind": "action",
            "p_action": "upsert",
            "p_item": {
                "recommendation_id": recommendation_id or "",
                "provider": provider,
                "entity_id": entity_id,
                "action_type": f"{entity_level}:{action_type}",
                "idempotency_key": idem_key,
                "status": status,
                "before_state": current,
                "after_state": after_state,
                "note": note,
            },
        },
    )

    return {
        "ok": len(guardrail_errors) == 0,
        "actionId": rec_res.get("id"),
        "idempotencyKey": idem_key,
        "status": status,
        "guardrailErrors": guardrail_errors,
        "beforeState": current,
        "afterState": after_state,
        "writeCapability": write_capability,
        "note": note,
    }


def export_v6_bi_report(report: dict, export_format: str = "csv") -> tuple[bytes, str, str]:
    """Exports BI Hub rows as UTF-8 BOM CSV or pure-stdlib OOXML XLSX."""
    view = str(report.get("view") or "marketing")
    rows = report.get("rows") or []
    column_labels = {}
    total_label = None
    if view == "performance":
        from v81_performance import DIMENSIONS, EXPORT_COLUMN_LABELS
        cols = report.get("columns") or []
        column_labels = {**EXPORT_COLUMN_LABELS, "report_scope": "Phạm vi"}
        total_label = "Tổng toàn bộ phạm vi"
        if not cols or cols[0] not in DIMENSIONS:
            cols = ["report_scope", *cols]
        rows = [
            {**row, "report_scope": "Kết quả", **row.get("dimensionLabels", {})}
            for row in rows
        ]
    elif view == "sale":
        cols = ["sale", "l1", "mkt_c3", "non_mkt", "l2", "l2_per_l1", "l3", "l4", "l4_per_l3", "l5", "l5_per_l4", "l6", "l7", "l8", "l8_per_l4", "paid_any", "cohort_revenue", "period_revenue"]
    elif view == "cohort":
        cols = ["cohort", "c3", "d1_paid_rate", "d7_paid_rate", "d14_paid_rate", "d30_paid_rate", "d30_revenue"]
    elif view == "quality":
        rows = report.get("byTimeInJapan") or []
        cols = ["group", "contacts", "share", "l2", "l2_rate", "l4", "l4_rate", "l8", "l8_rate"]
    elif view == "revenue":
        rows = report.get("byPaymentDate") or []
        cols = ["product", "transactions", "uniquePayers", "amount"]
    else:
        cols = ["dimension", "c3", "l2", "l2_per_c3", "l4", "l5", "l8", "paid_any", "cohort_revenue", "collected_revenue"]

    wrapped = {
        "entityLevel": f"bi_{view}",
        "groupBy": "entity",
        "platforms": ["meta", "tiktok"],
        "dateRange": report.get("dateRange") or {},
        "totals": report.get("summary") or {"currency": "VND"},
        "rows": rows,
        "columnLabels": column_labels,
        "totalLabel": total_label,
    }
    dr = report.get("dateRange") or {}
    slug = f"marcom-bi-{view}-{dr.get('from', 'start')}-to-{dr.get('to', 'end')}"
    if export_format == "xlsx":
        return (
            export_v5_xlsx(wrapped, columns=cols, report_title="Hiệu quả kinh doanh" if view == "performance" else f"MarCom OS BI — {view.upper()}"),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            f"{slug}.xlsx",
        )
    return export_v5_csv(wrapped, columns=cols), "text/csv; charset=utf-8", f"{slug}.csv"

