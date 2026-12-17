"""MarCom OS V7.0: Multi-Layer Optimization Diagnosis, Peer-Group Anomaly Detection,
Extended AND/OR Rules, Budget Optimization Planner, Proactive Daily Briefings & Post-Action Evaluation (D1/D3/D7).
All calculations are deterministic (zero LLM dependency) and separate performance signals from data confidence.
"""

from __future__ import annotations

import math
import statistics
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlencode
from typing import Any

from csv_import import supabase_request
from v5_reporting import fetch_paginated, query_v5_ads
from v81_kpi import KPI_BANDS, attach_kpis


def _to_float(val: Any) -> float | None:
    if val is None or val == "" or isinstance(val, bool):
        return None
    try:
        n = float(val)
        return n if math.isfinite(n) else None
    except (ValueError, TypeError):
        return None


def _safe_div(num: float | None, den: float | None) -> float | None:
    if num is None or den is None or den <= 0:
        return None
    return num / den


def compute_data_readiness(coverage: dict[str, Any], sources: list[dict[str, Any]]) -> dict[str, Any]:
    """Computes truthful Data Readiness indicator separating coverage, freshness, and automation safety."""
    contacts = coverage.get("contacts") or {}
    payments = coverage.get("payments") or {}
    mapping_rate = _to_float(contacts.get("mappingRate")) or 0.0
    alloc_rate = _to_float(payments.get("allocationRate")) or 0.0
    ambiguous_amt = _to_float(payments.get("ambiguousHeldBackAmount")) or 0.0
    total_pay = _to_float(payments.get("totalAmount")) or 0.0

    now_utc = datetime.now(timezone.utc)
    stale_sources: list[str] = []
    for src in sources:
        ls = src.get("last_synced_at")
        if not ls:
            stale_sources.append(str(src.get("template_code") or "unknown"))
            continue
        try:
            ts_str = str(ls).replace("Z", "+00:00").replace(" ", "T")
            dt = datetime.fromisoformat(ts_str.split(".")[0] + ("+00:00" if "+" not in ts_str.split(".")[0] else ""))
            age_hours = (now_utc - dt).total_seconds() / 3600.0
            if age_hours > 24:
                stale_sources.append(str(src.get("template_code") or "unknown"))
        except ValueError:
            pass

    reasons: list[str] = []
    if not sources:
        reasons.append("Chưa có nguồn Google Sheets/XLSX nào được đồng bộ.")
    if stale_sources:
        reasons.append(f"Nguồn dữ liệu cũ hơn 24h: {', '.join(stale_sources)}.")
    if mapping_rate < 0.25:
        reasons.append(f"Tỷ lệ gắn mã theo dõi C3 xác thực thấp ({mapping_rate * 100:.1f}%) — do lịch sử kinh doanh dài hơn cửa sổ đồng bộ Ads hoặc mã tracking chưa chuẩn hóa.")
    if ambiguous_amt > 0 and total_pay > 0:
        reasons.append(f"Đang giữ lại {ambiguous_amt:,.0f} VND học phí từ các mã tracking mơ hồ (chưa xác nhận).")

    if not sources or mapping_rate < 0.05:
        level = "insufficient"
        label = "Chưa đủ độ tin cậy tự động hóa"
    elif stale_sources or mapping_rate < 0.40:
        level = "partial"
        label = "Đủ cho phân tích · Cần xác nhận thủ công"
    else:
        level = "ready"
        label = "Sẵn sàng tối ưu dữ liệu"

    return {
        "level": level,
        "label": label,
        "safeForAutoMutation": False,
        "contactMappingRate": mapping_rate,
        "paymentAllocationRate": alloc_rate,
        "ambiguousHeldBackAmount": ambiguous_amt,
        "staleSources": stale_sources,
        "reasons": reasons,
    }


def _attach_entity_business_report(token, tenant, ads_report, entity_level="campaign", fetcher=None):
    from v6_bi_engine import query_v6_bi

    rows = ads_report.get("rows") or []
    if not rows:
        return
    dates = ads_report["dateRange"]
    valid_group = entity_level if entity_level in ("account", "campaign", "adset", "ad", "tracking") else "campaign"
    report = query_v6_bi(token, tenant, {
        "view": "performance", "scope": "marketing", "dateRange": dates,
        "filters": {"platform": ads_report["platforms"]},
        "groupBy": [valid_group],
        "pagination": {"page": 1, "pageSize": 500},
    }, fetcher=fetcher)
    by_key = {}
    for brow in report.get("rows") or []:
        dim_val = brow.get(valid_group)
        if dim_val and dim_val != "unknown":
            by_key[str(dim_val)] = brow
    for row in rows:
        if valid_group == "account":
            key = f"{row.get('provider') or ''}|{row.get('entity_id') or ''}"
        elif valid_group == "tracking":
            key = str(row.get("tracking") or row.get("name") or "").strip().casefold()
        else:
            key = "|".join(str(row.get(field) or "") for field in ("provider", "account_id", "entity_id"))
        values = by_key.get(key)
        if values is None:
            attach_kpis(row, date_range=dates)
            row["attributionGrain"] = "provider_delivery_only"
            continue
        for field in ("c1", "c1_account", "c2", "c2b", "c3", "l2_per_c3", "l4", "l6", "l8", "paid_any",
                      "cohort_revenue", "collected_revenue", "business_roas", "cost_per_c2b", "cost_per_c3", "pl_pct", "kpi", "coverage"):
            if field in values:
                row[field] = values.get(field)
        row["attributionGrain"] = valid_group


def build_v7_optimization_diagnosis(
    token: str,
    tenant: str,
    req: dict[str, Any] | None = None,
    fetcher=None,
) -> dict[str, Any]:
    """Multi-layer entity-aware optimization diagnosis (Delivery -> Creative -> Traffic -> C3 -> Quality -> Sale -> Tuition -> Efficiency)
    supporting account, campaign, adset, ad, and tracking grains with peer-group anomaly detection, per-entity confidence,
    and truthful action eligibility (never fabricating child-Ad business attribution)."""
    from v6_advanced import query_v6_mapping_coverage

    fetch = fetcher or fetch_paginated
    req = req or {}
    today = datetime.now(timezone.utc).date()
    dr = req.get("dateRange") or {}
    date_from = str(dr.get("from") or (today - timedelta(days=29)).isoformat())
    date_to = str(dr.get("to") or today.isoformat())
    requested_level = str(req.get("entityLevel") or "campaign").lower()
    if requested_level not in ("account", "campaign", "adset", "ad", "tracking"):
        requested_level = "campaign"
    v5_level = "ad" if requested_level == "tracking" else requested_level

    ads_res = query_v5_ads(
        token,
        tenant,
        {
            "entityLevel": v5_level,
            "platforms": req.get("platforms") or ["meta", "tiktok"],
            "dateRange": {"from": date_from, "to": date_to},
            "pagination": {"page": 1, "pageSize": 150},
        },
        fetcher=fetch,
    )
    _attach_entity_business_report(token, tenant, ads_res, entity_level=requested_level, fetcher=fetcher)

    coverage = query_v6_mapping_coverage(token, tenant, {"dateRange": {"from": date_from, "to": date_to}}, fetcher=fetcher)
    sources = fetch(
        token,
        "v_business_data_sources",
        "template_code,name,source_kind,status,last_synced_at,source_max_date,sync_interval_minutes",
        "template_code.asc",
        tenant_id=f"eq.{tenant}",
    )
    kpis = fetch(
        token,
        "v_kpi_targets",
        "kpi_code,label,target_value,comparison_op,unit,product_code,market_code,platform",
        "updated_at.desc",
        tenant_id=f"eq.{tenant}",
    )
    readiness = compute_data_readiness(coverage, sources)

    kpi_map = {str(k.get("kpi_code")): _to_float(k.get("target_value")) for k in kpis}
    rows = ads_res.get("rows") or []

    # Peer-group baseline computation by platform (same platform + same window, avoiding apples-to-oranges ranking)
    by_platform: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        if (_to_float(r.get("spend")) or 0.0) > 0:
            by_platform[str(r.get("provider") or "unknown")].append(r)

    peer_medians: dict[str, dict[str, float | None]] = {}
    for plat, p_rows in by_platform.items():
        ctrs = [_to_float(x.get("ctr")) for x in p_rows if _to_float(x.get("ctr")) is not None]
        cpcs = [_to_float(x.get("cpc")) for x in p_rows if _to_float(x.get("cpc")) is not None]
        cc3s = [_to_float(x.get("cost_per_c3")) for x in p_rows if _to_float(x.get("cost_per_c3")) is not None]
        peer_medians[plat] = {
            "median_ctr": statistics.median(ctrs) if ctrs else None,
            "median_cpc": statistics.median(cpcs) if cpcs else None,
            "median_cost_per_c3": statistics.median(cc3s) if cc3s else None,
            "sample_campaigns": len(p_rows),
        }

    decision_queue: list[dict[str, Any]] = []
    seen_dedup: set[str] = set()

    def push_item(
        dedup_key: str,
        queue_type: str,
        severity: str,
        layer: str,
        row: dict[str, Any],
        title: str,
        possible_causes: list[str],
        recommended_action: str,
        action_type: str,
        expected_hypothesis: str,
        risks: list[str],
        perf_signal: str,
        confidence_label: str,
    ):
        if dedup_key in seen_dedup:
            return
        seen_dedup.add(dedup_key)
        plat = str(row.get("provider") or "tiktok")
        eid = str(row.get("entity_id") or "portfolio")
        acct_id = str(row.get("account_id") or "")
        spend = _to_float(row.get("spend"))
        c3 = _to_float(row.get("c3"))
        l4 = _to_float(row.get("l4"))
        l8 = _to_float(row.get("l8"))
        rev = _to_float(row.get("collected_revenue"))
        attr_grain = str(row.get("attributionGrain") or requested_level)
        cov_row = row.get("coverage") if isinstance(row.get("coverage"), dict) else {}
        opt_eligible = bool(cov_row.get("optimizationEligible", True))
        if requested_level == "tracking":
            eligibility = "analytical_only_tracking"
        elif not opt_eligible:
            eligibility = "blocked_insufficient_data"
        elif action_type == "adjust_budget" and requested_level == "ad":
            eligibility = "requires_parent_budget_owner"
        elif action_type in ("pause", "resume", "adjust_budget"):
            eligibility = "eligible_manual_preview"
        else:
            eligibility = "advisory_review"
        sev_weight = {"critical": 40, "warning": 25, "opportunity": 20, "info": 10}.get(severity, 10)
        spend_weight = min(40.0, ((spend or 0.0) / 1_000_000.0) * 4.0)
        conf_weight = 20 if "Cao" in confidence_label else (12 if "Trung bình" in confidence_label or "cỡ mẫu" in confidence_label else 5)
        priority_score = round(sev_weight + spend_weight + conf_weight, 1)
        decision_queue.append({
            "dedupKey": dedup_key,
            "queueType": queue_type,
            "severity": severity,
            "priorityScore": priority_score,
            "lifecycleStatus": "new",
            "layer": layer,
            "title": title,
            "entityRef": {
                "provider": plat,
                "accountId": acct_id,
                "entityLevel": requested_level,
                "entityId": eid,
                "name": str(row.get("name") or eid),
            },
            "affectedEntities": [{"entityLevel": requested_level, "entityId": eid, "name": str(row.get("name") or eid)}],
            "platform": plat,
            "accountId": acct_id or None,
            "attributionGrain": attr_grain,
            "actionEligibility": eligibility,
            "analysisPeriod": {"from": date_from, "to": date_to},
            "observedMetrics": {
                "spend": spend,
                "impressions": _to_float(row.get("impressions")),
                "reach": _to_float(row.get("reach")),
                "clicks": _to_float(row.get("clicks")),
                "ctr": _to_float(row.get("ctr")),
                "cpc": _to_float(row.get("cpc")),
                "c3": c3,
                "cost_per_c2b": _to_float(row.get("cost_per_c2b")),
                "cost_per_c3": _to_float(row.get("cost_per_c3")),
                "l2_per_c3": _to_float(row.get("l2_per_c3")),
                "l4": l4,
                "l8": l8,
                "collected_revenue": rev,
                "business_roas": _to_float(row.get("business_roas")),
                "pl_pct": _to_float(row.get("pl_pct")),
            },
            "applicableKpi": {
                "l2_per_c3_target": kpi_map.get("l2_per_c3"),
                "business_roas_target": kpi_map.get("business_roas"),
                **(row.get("kpi") or {}),
            },
            "comparisonBaseline": peer_medians.get(plat) or {},
            "sampleSize": {"spend": spend, "c3": c3, "l4": l4, "l8": l8},
            "cohortMaturity": "D7–D30 phụ thuộc ngày tạo contact; không kết luận doanh thu sớm cho cohort chưa đủ ngày.",
            "sourceFreshness": {"staleSources": readiness["staleSources"]},
            "attributionCoverage": {
                "contactMappingRate": readiness["contactMappingRate"],
                "paymentAllocationRate": readiness["paymentAllocationRate"],
            },
            "performanceSignal": perf_signal,
            "dataConfidence": confidence_label,
            "possibleCauses": possible_causes,
            "recommendedAction": recommended_action,
            "proposedActionType": action_type,
            "expectedBenefitHypothesis": expected_hypothesis,
            "risks": risks,
            "requiredAuthorization": "Xác nhận của Chủ sở hữu (Read-Only mặc định; không tự thực thi write).",
            "deepLink": "/dashboard/marcom/explorer?" + urlencode({
                "level": "campaign",
                "platform": plat,
                "accountId": row.get("account_id") or "",
                "campaignId": eid,
                "from": date_from,
                "to": date_to,
            }),
        })

    for r in rows:
        plat = str(r.get("provider") or "tiktok")
        eid = str(r.get("entity_id") or "")
        name = str(r.get("name") or eid)
        spend = _to_float(r.get("spend")) or 0.0
        ctr = _to_float(r.get("ctr"))
        c3 = int(_to_float(r.get("c3")) or 0)
        kpi = r.get("kpi") or {}
        l2_c3 = _to_float(r.get("l2_per_c3"))
        rev = _to_float(r.get("collected_revenue")) or 0.0
        broas = _to_float(r.get("business_roas"))
        peer = peer_medians.get(plat) or {}
        med_ctr = peer.get("median_ctr")

        # 1. Potential Waste (high spend with zero mapped C3 & zero conversions)
        conv = _to_float(r.get("conversions"))
        if spend >= 1_500_000 and conv == 0 and (kpi.get("cost_per_c3") or {}).get("warning") == "NO_CONTACTS":
            push_item(
                f"waste:{plat}:{eid}",
                "potential_waste",
                "critical",
                "business_efficiency",
                r,
                f"Chi phí cao nhưng chưa ghi nhận C3 hoặc chuyển đổi: {name[:55]}",
                ["Ngân sách đã chi lớn nhưng chưa ghi nhận C3 xác thực hay chuyển đổi nền tảng.", "Có thể do mã tracking chưa khớp hoặc tệp đối tượng/creative không chuyển đổi."],
                "Kiểm tra mã theo dõi trước; nếu xác nhận không sinh C3, xem xét tạm dừng Campaign hoặc giảm 20% ngân sách.",
                "pause",
                "Giả thuyết: giảm chi phí lãng phí hằng ngày nếu chiến dịch thực sự không mang về contact.",
                ["Rủi ro độ trễ dữ liệu hoặc contact chưa được map mã tracking."],
                "Cần cảnh báo chi phí",
                "Trung bình (phụ thuộc tỷ lệ map tracking)",
            )

        # 2. High-Performing Scaling Candidate (verified Business ROAS >= 3.0x & C3 >= 20)
        if broas is not None and broas >= 3.0 and c3 >= 20 and rev >= 15_000_000 and (kpi.get("pl_pct") or {}).get("status") == "GOOD":
            push_item(
                f"scale:{plat}:{eid}",
                "high_performing",
                "opportunity",
                "tuition_payment",
                r,
                f"Ứng viên nhân rộng hiệu quả cao (ROAS {broas:.2f}x): {name[:50]}",
                ["Đạt doanh thu thực thu xác thực cao so với chi phí quảng cáo.", "Đủ cỡ mẫu C3 và thanh toán thực tế."],
                "Xem xét tăng ngân sách từng bước (+15% đến +20% ở cấp chiến dịch hoặc nhóm quảng cáo) và theo dõi Giá C3 trong 3–7 ngày.",
                "adjust_budget",
                "Giả thuyết: mở rộng sản lượng C3 và học phí thực thu (lưu ý ROAS có thể giảm dần khi tăng ngân sách).",
                ["Tăng ngân sách đột ngột có thể kích hoạt lại pha máy học (learning phase) và đẩy Giá C3 tăng."],
                "Hiệu suất vượt trội",
                "Cao (có học phí thực thu xác thực)",
            )

        # 3. Contact Quality Issue (L2/C3 < 55% with C3 >= 15)
        if l2_c3 is not None and l2_c3 < 0.55 and c3 >= 15:
            push_item(
                f"quality:{plat}:{eid}",
                "contact_quality",
                "warning",
                "contact_quality",
                r,
                f"Chất lượng khách tiềm năng thấp (L2/C3 = {l2_c3*100:.1f}%): {name[:50]}",
                ["Tỷ lệ khách đúng đối tượng (L2/C3) thấp hơn ngưỡng khuyến nghị.", "Thông điệp quảng cáo hoặc form câu hỏi lọc chưa sàng lọc đúng thị trường/thời gian ở Nhật."],
                "Rà soát lại hook nội dung, thêm câu hỏi sàng lọc trong form/tin nhắn và kiểm tra tệp mục tiêu.",
                "review",
                "Giả thuyết: nâng tỷ lệ L2/C3 giúp giảm tải cho Sale và tăng tỷ lệ lên lịch test L4.",
                ["Thắt chặt bộ lọc có thể làm Giá C3 tăng nhẹ nhưng cải thiện chi phí trên mỗi L4/L8."],
                "Suy giảm chất lượng lead",
                "Cao (dựa trên C3 đã phân loại)",
            )

        # 4. Mẫu quảng cáo giảm hiệu quả / Low CTR vs Peer Median
        if spend >= 1_000_000 and ctr is not None and med_ctr is not None and med_ctr > 0 and ctr < med_ctr * 0.55:
            push_item(
                f"creative:{plat}:{eid}",
                "creative_fatigue",
                "warning",
                "creative_effectiveness",
                r,
                f"Dấu hiệu mẫu quảng cáo giảm hiệu quả (CTR {ctr*100:.2f}% < 55% trung vị): {name[:48]}",
                [f"CTR hiện tại ({ctr*100:.2f}%) thấp hơn đáng kể so với trung vị cùng nền tảng {plat.upper()} ({med_ctr*100:.2f}%)."],
                "Làm mới 3 giây đầu (hook) hoặc thay thế nhóm mẫu quảng cáo mới trong cùng nhóm quảng cáo.",
                "review",
                "Giả thuyết: khôi phục CTR về mức trung vị giúp giảm CPC và Giá C3.",
                ["CTR thấp không phải lúc nào cũng đồng nghĩa ROAS thấp nếu tệp click có ý định mua cao."],
                "Suy giảm tương tác Creative",
                "Cao (dữ liệu delivery trực tiếp từ nền tảng)",
            )

        # Diagnose the shared report signal, with an independent sample-size check.
        for code, label, sample in (("cost_per_c3", "Giá C3", c3), ("cost_per_c2b", "Giá C2B", r.get("c2b")), ("pl_pct", "PL", r.get("paid_any"))):
            signal = (kpi.get(code) or {}).get("status")
            if signal not in ("WARNING", "BAD") or (_to_float(sample) or 0) < 10:
                continue
            band = kpi[code]
            value = _to_float(r.get(code))
            if value is None:
                continue
            observed = f"{value:.2%}" if band["unit"] == "fraction" else f"{value:,.0f} VND"
            push_item(
                f"{code}:{plat}:{eid}",
                "conversion_deterioration",
                "warning" if signal == "BAD" else "info",
                "contact_acquisition",
                r,
                f"{label} {observed} · {band['label']} · {name[:45]}",
                ["KPI được đánh giá theo ngưỡng có hiệu lực của báo cáo."],
                "Đối chiếu chi phí, kết quả phễu và phạm vi gắn mã theo dõi.",
                "review",
                "Xác định phần chênh đến từ chi phí, chất lượng contact hay độ chín của cohort.",
                ["Kết quả còn phụ thuộc độ mới và mức độ bao phủ nguồn."],
                band["label"],
                "Đã qua kiểm tra cỡ mẫu tối thiểu",
            )

    # Sort queue: critical -> warning -> opportunity
    sev_rank = {"critical": 0, "warning": 1, "opportunity": 2, "info": 3}
    decision_queue.sort(key=lambda x: (sev_rank.get(x["severity"], 9), -(x["observedMetrics"].get("spend") or 0)))

    return {
        "dateRange": {"from": date_from, "to": date_to},
        "dataReadiness": readiness,
        "peerBaselines": peer_medians,
        "queueSummary": {
            "total": len(decision_queue),
            "potentialWaste": sum(1 for x in decision_queue if x["queueType"] == "potential_waste"),
            "highPerforming": sum(1 for x in decision_queue if x["queueType"] == "high_performing"),
            "contactQuality": sum(1 for x in decision_queue if x["queueType"] == "contact_quality"),
            "creativeFatigue": sum(1 for x in decision_queue if x["queueType"] == "creative_fatigue"),
            "conversionDeterioration": sum(1 for x in decision_queue if x["queueType"] == "conversion_deterioration"),
        },
        "decisionQueue": decision_queue[:40],
        "kpiRows": [
            {"name": row.get("name"), "entityId": row.get("entity_id"), "provider": row.get("provider"),
             "currency": row.get("currency"), "kpi": row.get("kpi"), **{key: row.get(key) for key in KPI_BANDS}}
            for row in rows
        ],
        "disclaimer": "Phân tích so sánh quan sát trên dữ liệu thực tế; không khẳng định quan hệ nhân quả tuyệt đối. Điểm hiệu suất luôn tách biệt khỏi độ tin cậy dữ liệu.",
    }


def build_v7_budget_scenarios(
    token: str,
    tenant: str,
    req: dict[str, Any] | None = None,
    fetcher=None,
) -> dict[str, Any]:
    """Generates explainable Budget Allocation Scenarios (Testing / Scaling / Reduction) grounded in live spend & business ROAS.
    Never fabricates projected revenue or assumes linear constant ROAS.
    """
    fetch = fetcher or fetch_paginated
    req = req or {}
    today = datetime.now(timezone.utc).date()
    dr = req.get("dateRange") or {}
    date_from = str(dr.get("from") or (today - timedelta(days=29)).isoformat())
    date_to = str(dr.get("to") or today.isoformat())
    cadence = str(req.get("cadence") or "monthly")
    target_budget = _to_float(req.get("totalTargetBudget"))

    ads_res = query_v5_ads(
        token,
        tenant,
        {
            "entityLevel": "campaign",
            "platforms": ["meta", "tiktok"],
            "dateRange": {"from": date_from, "to": date_to},
            "pagination": {"page": 1, "pageSize": 100},
        },
        fetcher=fetch,
    )
    _attach_entity_business_report(token, tenant, ads_res, entity_level="campaign", fetcher=fetcher)
    saved_plans = fetch(
        token,
        "v_budget_plans",
        "id,name,cadence,period_start,period_end,currency,total_target_budget,allocations,notes,status,updated_at",
        "updated_at.desc",
        tenant_id=f"eq.{tenant}",
    )

    rows = [r for r in (ads_res.get("rows") or []) if (_to_float(r.get("spend")) or 0.0) > 0]
    total_actual_spend = sum(_to_float(r.get("spend")) or 0.0 for r in rows)
    base_budget = target_budget if (target_budget is not None and target_budget > 0) else total_actual_spend

    by_platform: dict[str, dict[str, float]] = defaultdict(lambda: {"spend": 0.0, "campaigns": 0})
    delivery_by_platform: dict[str, list[dict]] = defaultdict(list)
    scaling_candidates = []
    reduction_candidates = []
    testing_candidates = []

    for r in rows:
        plat = str(r.get("provider") or "unknown")
        sp = _to_float(r.get("spend")) or 0.0
        c3 = _to_float(r.get("c3"))
        rev = _to_float(r.get("collected_revenue"))
        broas = _to_float(r.get("business_roas"))
        by_platform[plat]["spend"] += sp
        by_platform[plat]["campaigns"] += 1
        delivery_by_platform[plat].append(r)
        kpi = r.get("kpi") or {}

        entry = {
            "provider": plat,
            "entityLevel": "campaign",
            "entityId": r.get("entity_id"),
            "name": r.get("name"),
            "currency": r.get("currency") or "VND",
            "currentWindowSpend": sp,
            "reach": _to_float(r.get("reach")),
            "clicks": _to_float(r.get("clicks")),
            "c3": int(c3) if c3 is not None else None,
            "cost_per_c3": _to_float(r.get("cost_per_c3")),
            "collected_revenue": rev,
            "business_roas": broas,
            "kpi": kpi,
        }
        if broas is not None and broas >= 2.5 and (c3 or 0) >= 15 and (kpi.get("pl_pct") or {}).get("status") == "GOOD":
            scaling_candidates.append({**entry, "suggestedDeltaPct": 15, "rationale": f"ROAS thực tế {broas:.2f}x với {int(c3)} C3 xác thực."})
        elif sp >= 1_500_000 and (kpi.get("cost_per_c3") or {}).get("warning") == "NO_CONTACTS":
            reduction_candidates.append({**entry, "suggestedDeltaPct": -20, "rationale": "Chi phí cao nhưng chưa ghi nhận C3 xác thực trong kỳ."})
        elif sp < 1_500_000:
            testing_candidates.append({**entry, "suggestedDeltaPct": 0, "rationale": "Đang ở ngưỡng ngân sách thử nghiệm — tiếp tục thu thập cỡ mẫu."})

    def sum_reported_delivery(platform: str, field: str) -> float | None:
        values = [_to_float(row.get(field)) for row in delivery_by_platform[platform]]
        if any(value is None for value in values):
            return None
        return sum(value for value in values if value is not None)

    platform_allocations = []
    for plat, stats in sorted(by_platform.items()):
        share = _safe_div(stats["spend"], total_actual_spend)
        platform_c3 = sum_reported_delivery(plat, "c3")
        platform_revenue = sum_reported_delivery(plat, "collected_revenue")
        platform_allocations.append({
            "platform": plat,
            "actualSpend": stats["spend"],
            "reach": sum_reported_delivery(plat, "reach"),
            "clicks": sum_reported_delivery(plat, "clicks"),
            "actualShare": share,
            "suggestedBudget": round(base_budget * share, 0) if share is not None else None,
            "c3": int(platform_c3) if platform_c3 is not None else None,
            "collectedRevenue": platform_revenue,
            "observedBusinessRoas": _safe_div(platform_revenue, stats["spend"]),
            "campaigns": int(stats["campaigns"]),
        })

    return {
        "cadence": cadence,
        "dateRange": {"from": date_from, "to": date_to},
        "totalActualSpend": total_actual_spend,
        "planningBudget": base_budget,
        "testingReserveBudget": round(base_budget * 0.15, 0),
        "platformAllocations": platform_allocations,
        "scalingCandidates": sorted(scaling_candidates, key=lambda x: x["collected_revenue"], reverse=True)[:10],
        "reductionCandidates": sorted(reduction_candidates, key=lambda x: x["currentWindowSpend"], reverse=True)[:10],
        "testingCandidates": testing_candidates[:10],
        "savedPlans": saved_plans[:10],
        "caveat": "Kịch bản phân bổ mang tính gợi ý dựa trên dữ liệu quá khứ; ROAS thực tế KHÔNG cố định tuyến tính khi tăng ngân sách và chưa bao gồm thay đổi thực tế trên nền tảng.",
    }


def evaluate_post_action_outcomes(
    token: str,
    tenant: str,
    fetcher=None,
    rpc_caller=None,
) -> dict[str, Any]:
    """Evaluates logged optimization_actions over D1/D3/D7 follow-up observation windows using real ad_fact_daily rows.
    Explicitly preserves observational caveats (never claims guaranteed causality).
    """
    fetch = fetcher or fetch_paginated
    call_rpc = rpc_caller or supabase_request
    today = datetime.now(timezone.utc).date()

    actions = fetch(
        token,
        "v_optimization_actions",
        "id,provider,entity_id,action_type,status,before_state,after_state,note,created_at,evaluation_d1,evaluation_d3,evaluation_d7,evaluated_at",
        "created_at.desc",
        tenant_id=f"eq.{tenant}",
    )
    if not actions:
        return {"ok": True, "evaluatedCount": 0, "actions": []}

    lookback_from = (today - timedelta(days=65)).isoformat()
    facts = fetch(
        token,
        "v_ad_fact_daily",
        "provider,account_id,entity_level,entity_id,report_date,spend,impressions,reach,clicks,conversions",
        "report_date.asc",
        tenant_id=f"eq.{tenant}",
        source_type="eq.live",
        report_date=f"gte.{lookback_from}",
    )
    facts_by_key: dict[tuple[str, str, str], list[dict]] = defaultdict(list)
    facts_by_entity: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for f in facts:
        prov = str(f.get("provider") or "")
        lvl = str(f.get("entity_level") or "")
        eid = str(f.get("entity_id") or "")
        facts_by_key[(prov, lvl, eid)].append(f)
        facts_by_entity[(prov, eid)].append(f)

    updated = 0
    out_actions = []
    for act in actions[:50]:
        act_status = str(act.get("status") or "").lower()
        if act_status not in ("executed", "executed_verified", "succeeded"):
            not_exec = {
                "applicable": False,
                "mature": False,
                "note": "Chưa thực thi live đã xác minh — không đánh giá hiệu quả sau thực thi.",
            }
            out_actions.append({
                **act,
                "evaluation_d1": not_exec,
                "evaluation_d3": not_exec,
                "evaluation_d7": not_exec,
                "evaluation_d14": not_exec,
                "evaluation_d30": not_exec,
            })
            continue

        after_st = act.get("after_state") if isinstance(act.get("after_state"), dict) else {}
        before_st = act.get("before_state") if isinstance(act.get("before_state"), dict) else {}
        confirmed_ts = str(after_st.get("verified_at") or after_st.get("executed_at") or act.get("created_at") or "")
        anchor_source = "confirmed_execution" if (after_st.get("verified_at") or after_st.get("executed_at")) else "created_at_fallback"
        try:
            act_date = date.fromisoformat(confirmed_ts[:10])
        except ValueError:
            act_date = today
        # Exclude partial execution day: full post-action days begin at act_date + 1
        complete_post_days = max(0, (today - act_date).days - 1)
        prov = str(act.get("provider") or "")
        eid = str(act.get("entity_id") or "")
        elvl = str(before_st.get("entity_level") or after_st.get("entity_level") or "")
        acct_filter = str(before_st.get("account_id") or after_st.get("account_id") or "")
        efacts = facts_by_key.get((prov, elvl, eid)) if elvl else None
        if not efacts:
            efacts = facts_by_entity.get((prov, eid)) or []
        if acct_filter:
            efacts = [x for x in efacts if not x.get("account_id") or str(x.get("account_id")) == acct_filter]

        def window_stats(start_d: date, end_d: date, expected_days: int) -> dict[str, Any]:
            s_iso, e_iso = start_d.isoformat(), end_d.isoformat()
            sub = [x for x in efacts if s_iso <= str(x.get("source_date") or x.get("report_date") or "")[:10] <= e_iso]
            distinct_dates = sorted({str(x.get("source_date") or x.get("report_date") or "")[:10] for x in sub if x.get("source_date") or x.get("report_date")})
            sp = sum(_to_float(x.get("spend")) or 0.0 for x in sub)
            clk = sum(_to_float(x.get("clicks")) or 0.0 for x in sub)
            imp = sum(_to_float(x.get("impressions")) or 0.0 for x in sub)
            conv = sum(_to_float(x.get("conversions")) or 0.0 for x in sub)
            obs = len(distinct_dates)
            return {
                "window": f"{s_iso}..{e_iso}",
                "expectedDays": expected_days,
                "daysObserved": obs,
                "completeWindow": obs >= expected_days,
                "spend": sp,
                "spendPerDay": _safe_div(sp, obs),
                "clicks": clk,
                "ctr": _safe_div(clk, imp),
                "cpc": _safe_div(sp, clk),
                "conversions": conv,
                "cpa": _safe_div(sp, conv),
            }

        def build_horizon(days_n: int) -> dict[str, Any]:
            if complete_post_days < days_n:
                return {
                    "applicable": True,
                    "mature": False,
                    "expectedDays": days_n,
                    "completePostDays": complete_post_days,
                    "anchorDate": act_date.isoformat(),
                    "anchorSource": anchor_source,
                    "excludedPartialActionDay": act_date.isoformat(),
                    "note": f"Chưa đủ {days_n} ngày trọn vẹn sau ngày thực thi ({complete_post_days}/{days_n} ngày, đã loại ngày thao tác một phần {act_date.isoformat()}).",
                }
            post_w = window_stats(act_date + timedelta(days=1), act_date + timedelta(days=days_n), days_n)
            pre_w = window_stats(act_date - timedelta(days=days_n), act_date - timedelta(days=1), days_n)
            return {
                **post_w,
                "applicable": True,
                "mature": True,
                "anchorDate": act_date.isoformat(),
                "anchorSource": anchor_source,
                "excludedPartialActionDay": act_date.isoformat(),
                "baselineEqualWindow": pre_w,
                "baseline7d": window_stats(act_date - timedelta(days=7), act_date - timedelta(days=1), 7),
                "caveat": "Quan sát đồng thời trên hai cửa sổ bằng nhau (đã loại ngày thao tác); không đồng nghĩa chứng minh quan hệ nhân quả do mùa vụ hoặc thay đổi đồng thời khác.",
            }

        d1 = build_horizon(1)
        d3 = build_horizon(3)
        d7 = build_horizon(7)
        d14 = build_horizon(14)
        d30 = build_horizon(30)

        if act.get("id") and complete_post_days >= 1:
            call_rpc(
                "rpc/update_v7_action_evaluation",
                token,
                {"p_tenant_id": tenant, "p_action_id": act["id"], "p_d1": d1, "p_d3": d3, "p_d7": d7},
            )
            updated += 1
        out_actions.append({
            **act,
            "evaluation_d1": d1,
            "evaluation_d3": d3,
            "evaluation_d7": d7,
            "evaluation_d14": d14,
            "evaluation_d30": d30,
        })

    return {
        "ok": True,
        "evaluatedCount": updated,
        "actions": out_actions,
        "caveat": "Đánh giá D1/D3/D7 tính đến độ trễ chuyển đổi và pha máy học; chỉ dùng hỗ trợ tinh chỉnh quy tắc, không khẳng định nhân quả tuyệt đối.",
    }


def generate_v7_proactive_briefing(
    token: str,
    tenant: str,
    kind: str = "daily",
    fetcher=None,
    rpc_caller=None,
) -> dict[str, Any]:
    """Generates and persists a deterministic Vietnamese daily/on-demand marketing briefing without calling LLM on every tick."""
    call_rpc = rpc_caller or supabase_request
    today = datetime.now(timezone.utc).date()
    date_from = (today - timedelta(days=6)).isoformat()
    date_to = today.isoformat()

    diag = build_v7_optimization_diagnosis(token, tenant, {"dateRange": {"from": date_from, "to": date_to}}, fetcher=fetcher)
    q = diag["decisionQueue"]
    qs = diag["queueSummary"]
    dr = diag["dataReadiness"]

    lines = [
        f"### Bản tin Marketing & Tối ưu Quảng cáo ({date_from} → {date_to})",
        f"- **Mức độ sẵn sàng dữ liệu:** {dr['label']} (Tỷ lệ map C3 xác thực: {dr['contactMappingRate']*100:.1f}%, phân bổ học phí: {dr['paymentAllocationRate']*100:.1f}%).",
        f"- **Hàng đợi quyết định:** **{qs['total']}** mục ưu tiên ({qs['potentialWaste']} lãng phí tiềm năng · {qs['highPerforming']} ứng viên nhân rộng · {qs['contactQuality']} chất lượng contact · {qs['creativeFatigue']} mẫu quảng cáo giảm hiệu quả).",
    ]
    if q:
        lines.append("\n#### Các mục cần chú ý nhất:")
        for item in q[:5]:
            lines.append(f"- **[{item['severity'].upper()}]** {item['title']} → _{item['recommendedAction']}_")
    else:
        lines.append("- Không phát hiện bất thường nghiêm trọng mới trong 7 ngày qua.")
    if dr["reasons"]:
        lines.append("\n#### Cảnh báo độ tin cậy dữ liệu:")
        for rsn in dr["reasons"]:
            lines.append(f"- {rsn}")

    summary_md = "\n".join(lines)
    record = {
        "briefing_date": today.isoformat(),
        "briefing_kind": kind if kind in ("daily", "weekly", "on_demand") else "daily",
        "llm_mode": "deterministic",
        "model": "marcom-v7-deterministic-briefing",
        "title": f"Bản tin hiệu suất MarCom OS ({today.strftime('%d/%m/%Y')})",
        "summary_md": summary_md,
        "highlights": {
            "queueSummary": qs,
            "topItems": [{"title": i["title"], "severity": i["severity"], "deepLink": i["deepLink"]} for i in q[:5]],
        },
        "data_readiness": dr,
    }
    res = call_rpc("rpc/upsert_v7_ai_briefing", token, {"p_tenant_id": tenant, "p_item": record})
    return {"ok": True, "id": res.get("id"), "briefing": record}
