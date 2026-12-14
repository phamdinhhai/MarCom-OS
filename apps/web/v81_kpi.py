"""Deterministic EDURA KPI bands for reports, exports, and decision support."""

from decimal import Decimal, InvalidOperation


KPI_BANDS = {
    "pl_pct": (Decimal("0.28"), Decimal("0.30"), "fraction", "collected_revenue"),
    "cost_per_c2b": (Decimal("70000"), Decimal("90000"), "VND", "c2b"),
    "cost_per_c3": (Decimal("180000"), Decimal("200000"), "VND", "c3"),
}
KPI_SCOPE = ("platform", "product_code", "market_code", "marketer_code", "sale_code")
KPI_STATUS_LABELS = {
    "GOOD": "Đạt",
    "WARNING": "Theo dõi",
    "BAD": "Vượt ngưỡng",
    "UNAVAILABLE": "Chưa có chỉ số",
    "INSUFFICIENT_DATA": "Chưa đủ dữ liệu",
    "NOT_APPLICABLE": "Không áp dụng",
}
KPI_COLORS = {
    "GOOD": ("E5F4EA", "166534"),
    "WARNING": ("FFF3CD", "92600B"),
    "BAD": ("FDE8E7", "B91C1C"),
    "UNAVAILABLE": ("F1F5F9", "475569"),
    "INSUFFICIENT_DATA": ("F1F5F9", "475569"),
    "NOT_APPLICABLE": ("F1F5F9", "475569"),
}


def _normalized(value, unit, expected_unit):
    if value is None or isinstance(value, bool):
        return None
    try:
        number = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None
    if not number.is_finite() or number < 0:
        return None
    if expected_unit == "fraction" and str(unit).lower() in ("%", "percent", "percentage"):
        return number / 100
    return number if str(unit).lower() == expected_unit.lower() else None


def load_kpi_policies(fetch, token, tenant):
    """Use the existing tenant-scoped KPI management view across deployment versions."""
    return fetch(token, "v_kpi_targets", "*", "effective_from.desc,id.asc", tenant_id=f"eq.{tenant}")


def _resolve_policy(metric, date_range, scope, policies):
    lower, upper, unit, _ = KPI_BANDS[metric]
    report_from, report_to = date_range.get("from"), date_range.get("to")
    matches = []
    if report_from and report_to:
        for policy in policies:
            if policy.get("kpi_code") != metric or policy.get("is_provisional") or policy.get("comparison_op") != "lte":
                continue
            policy_from = policy.get("effective_from") or "0001-01-01"
            policy_to = policy.get("effective_to") or "9999-12-31"
            if policy_to < report_from or policy_from > report_to:
                continue
            values = tuple(str(policy.get(k) or "all").strip().lower() for k in KPI_SCOPE)
            if any(v != "all" and v != str(scope.get(k) or "").strip().lower() for k, v in zip(KPI_SCOPE, values)):
                continue
            band_low = _normalized(policy.get("target_value"), policy.get("unit"), unit)
            band_high = _normalized(policy.get("warning_max"), policy.get("unit"), unit)
            if band_low is None or band_high is None or band_low > band_high:
                continue
            specificity = tuple(v != "all" for v in values)
            # More constraints first, then platform → product → market → Marketing → Sale.
            rank = (sum(specificity), specificity)
            matches.append((rank, policy_from, policy_to, band_low, band_high, policy.get("id")))

    if not matches:
        return lower, upper, "edura_v81", False
    highest_rank = max(match[0] for match in matches)
    strongest = [match for match in matches if match[0] == highest_rank]
    if len(strongest) != 1 or strongest[0][1] > report_from or strongest[0][2] < report_to:
        return None, None, None, True
    _, _, _, lower, upper, policy_id = strongest[0]
    return lower, upper, str(policy_id), False


def evaluate_kpi(metric, value, *, unit, denominator=None, spend=None, covered=None,
                 applicable=True, date_range=None, scope=None, policies=()):
    _, _, expected_unit, _ = KPI_BANDS[metric]
    lower, upper, policy_id, mixed_policy = _resolve_policy(metric, date_range or {}, scope or {}, policies)
    amount = _normalized(value, unit, expected_unit)
    denominator = _normalized(denominator, "VND", "VND")
    spend = _normalized(spend, "VND", "VND")
    if not applicable:
        status = "NOT_APPLICABLE"
    elif denominator is None:
        status = "UNAVAILABLE"
    elif covered is not True or mixed_policy:
        status = "INSUFFICIENT_DATA"
    elif denominator == 0 or amount is None:
        status = "UNAVAILABLE"
    elif amount < lower:
        status = "GOOD"
    elif amount <= upper:
        status = "WARNING"
    else:
        status = "BAD"

    message = KPI_STATUS_LABELS[status]
    warning = None
    if applicable and covered is True and denominator == 0 and spend is not None and spend > 0:
        warning = {"pl_pct": "NO_REVENUE", "cost_per_c2b": "NO_MESSAGES", "cost_per_c3": "NO_CONTACTS"}[metric]
    if mixed_policy and status == "INSUFFICIENT_DATA":
        message = "Kỳ báo cáo có nhiều ngưỡng KPI. Chọn kỳ nằm trong một khoảng hiệu lực."

    return {
        "status": status,
        "label": message,
        "lower": float(lower) if lower is not None else None,
        "upper": float(upper) if upper is not None else None,
        "unit": expected_unit,
        "policyId": policy_id,
        "warning": warning,
    }


def attach_kpis(row, *, date_range=None, scope=None, policies=(), coverage=None,
                applicable=True, denominators=None):
    """Evaluate unrounded metrics with per-metric applicability and coverage."""
    units_supported = str(row.get("currency") or "VND").upper() == "VND"
    row_scope = {**row, "platform": row.get("platform") or row.get("provider"), **(scope or {})}
    denominator_values = denominators or {}
    row["kpi"] = {
        metric: evaluate_kpi(
            metric,
            row.get(metric),
            unit=unit,
            denominator=denominator_values.get(metric, row.get(denominator_key)),
            spend=row.get("spend"),
            covered=coverage.get(metric) if isinstance(coverage, dict) else coverage,
            applicable=units_supported and (applicable.get(metric, False) if isinstance(applicable, dict) else applicable),
            date_range=date_range,
            scope=row_scope,
            policies=policies,
        )
        for metric, (_, _, unit, denominator_key) in KPI_BANDS.items()
    }
    return row
