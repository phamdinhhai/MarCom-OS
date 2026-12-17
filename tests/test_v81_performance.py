"""Regression coverage for V8.1 report membership and business arithmetic."""

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps" / "web"))
sys.path.insert(0, str(ROOT / "scripts"))

from v6_bi_engine import query_v6_bi
from v6_sheets_connector import normalize_edura_jlpt_marketing, normalize_edura_jlpt_sale, normalize_edura_sale


def _report(*, customize=None, **overrides):
    def ad(ad_id, person, page):
        return {
            "provider": "meta", "account_id": "account", "entity_id": ad_id,
            "name": f"FA_mess__{person}_{page}_ignore_jlpt_JP", "parent_campaign_id": "campaign",
        }

    def contact(key, ad_row, source="mkt"):
        return {
            "contact_key": key, "source_group": source, "has_mkt_source": source == "mkt", "has_sale_source": True,
            "mkt_created_at": "2026-12-01" if source == "mkt" else None, "sale_intake_at": "2026-12-01",
            "current_sale_code": "thompt", "product_code": "kaiwa", "channel": "meta",
            "tracking_raw": ad_row and ad_row["name"], "l4_verified": True,
        }

    def payment(key, tx, day, amount, status, authoritative=True, currency="VND"):
        return {
            "contact_key": key, "tx_key": tx, "paid_at": day, "amount": amount, "currency": currency,
            "payment_status": status, "is_authoritative": authoritative, "product_code": "kaiwa",
        }

    def event(key, level):
        return {
            "contact_key": key, "level_code": level, "event_kind": "verified_source_date", "occurred_at": "2026-12-01",
        }

    def fact(key, level, day, spend):
        return {
            "provider": "meta", "account_id": "account", "entity_id": key, "entity_level": level,
            "report_date": day, "spend": spend, "impressions": 200, "reach": 150, "clicks": 20, "link_clicks": 12,
            "currency": "VND", "source_type": "live",
        }

    ads = [ad("1", "xuandt", "P130"), ad("2", "nhannv", "P132")]
    data = {
        "v_ad_entities": ads,
        "v_ad_tracking_map": [
            {
                "provider": "meta", "account_id": "account", "ad_id": row["entity_id"],
                "tracking_key": row["name"], "status": "verified", "match_tier": 3, "marketer_code": "mess",
            }
            for row in ads
        ],
        "v_business_contacts": [contact("c1", ads[0]), contact("c2", ads[1]), contact("c3", None, "hotline")],
        "v_business_payments": [
            payment("c1", "tx-1", "2026-12-01", 1_000_000, "partial"),
            payment("c1", "tx-2", "2026-12-03", 2_000_000, "full"),
            payment("c1", "duplicate", "2026-12-01", 1_000_000, "unknown", authoritative=False),
            payment("c2", "tx-3", "2026-12-02", 400_000, "unknown"),
            payment("c3", "tx-4", "2026-12-02", 500_000, "full"),
        ],
        "v_ad_fact_daily": [
            fact("account", "account", "2026-12-01", 180_000), fact("account", "account", "2026-12-02", 180_000),
            fact("1", "ad", "2026-12-01", 100_000), fact("1", "ad", "2026-12-02", 105_000),
            fact("2", "ad", "2026-12-01", 80_000), fact("2", "ad", "2026-12-02", 75_000),
        ],
        "v_contact_level_events": [
            event("c1", "C3"), event("c2", "C3"), event("c1", "L4"), event("c2", "L6"), event("c3", "L4"),
        ],
        "v_message_events": [
            {"event_date": "2026-12-01", "channel": "meta", "tracking_key": ads[0]["name"], "message_count": 2},
            {"event_date": "2026-12-02", "channel": "meta", "tracking_key": ads[1]["name"], "message_count": 1},
        ],
        "v_business_data_sources": [
            {
                "template_code": source, "source_kind": "google_sheets", "status": "connected",
                "source_max_date": "2026-12-03", "last_synced_at": "2026-12-03T00:00:00Z",
            }
            for source in ("EDURA_MARKETING_V1", "EDURA_SALE_V1")
        ],
    }
    if customize:
        customize(data)

    def fetch(_token, view, *_args, **params):
        if view == "v_ad_fact_daily":
            assert params["source_type"] == "eq.live"
        return list(data.get(view, []))

    return query_v6_bi("token", "tenant", {
        "view": "performance", "dateRange": {"from": "2026-12-01", "to": "2026-12-02"}, "asOfDate": "2026-12-03",
        **overrides,
    }, fetcher=fetch)


def test_contact_intersections_payment_cutoffs_and_non_additive_reach():
    report = _report(filters={"platform": ["meta"]})
    summary = report["summary"]
    assert summary["spend"] == 360_000
    assert summary["collected_revenue"] == 1_400_000
    assert summary["cohort_revenue"] == 3_400_000
    assert summary["c3"] == 2 and summary["c2b"] == 3
    assert summary["l8"] == 1 and summary["l7"] == 0
    assert summary["l6_per_l4"] == 0  # L6 and L4 were observed for different contacts.
    assert summary["l8_per_l6"] == 0
    # ADR-0013: C1 is the daily-summed Reach (flagged non-unique) and C2 is all platform clicks.
    assert summary["c1"] is not None and summary["coverage"]["c1IsDailySum"]
    assert summary["c2"] == 40 and summary["clicks"] == 40 and summary["link_clicks"] == 24


def test_grouped_post_aggregation_scope_controls_totals_trends_and_details():
    report = _report(
        groupBy=["marketer", "page"], filters={"platform": ["meta"], "marketer": ["xuandt", "nhannv"]},
        metricConditions={"logic": "OR", "conditions": [
            {"field": "cost_per_c3", "operator": "gt", "value": 200_000},
            {"field": "pl_pct", "operator": "gt", "value": 0.5},
        ]},
        detailSelection=[{"marketer": "xuandt", "page": "P130"}], detailLevel="ad",
        trend={"grain": "day", "groupBy": ["page"], "metrics": ["spend", "c3"]},
        pagination={"pageSize": 1},
    )
    assert report["rows"][0]["marketer"] == "xuandt"
    assert report["summary"]["spend"] == 205_000
    assert report["summary"]["c3"] == 1
    assert report["detailScope"]["adKeys"] == ["meta|account|1"]
    assert report["detailRows"]["meta|account|1"]["collected_revenue"] == 1_000_000
    assert [row["spend"] for row in report["trend"]["rows"]] == [100_000, 105_000]
    assert "mess" not in report["filterOptions"]["marketer"]


def test_ad_roas_uses_only_its_verified_cash_and_spend():
    def customize(data):
        for ad in data["v_ad_entities"]:
            ad["creative_id"] = "shared-creative"
        for fact in data["v_ad_fact_daily"]:
            fact["conversion_value"] = 90_000_000

    details = _report(customize=customize, detailLevel="ad")["detailRows"]
    assert details["meta|account|1"]["attributed_revenue"] == 1_000_000
    assert details["meta|account|1"]["business_roas"] == pytest.approx(1_000_000 / 205_000)
    assert details["meta|account|2"]["attributed_revenue"] == 400_000
    assert details["meta|account|2"]["business_roas"] == pytest.approx(400_000 / 155_000)


def test_sale_scope_and_pagination_cannot_allocate_ads_spend():
    report = _report(
        scope="sale_all", groupBy=["sale"], detailLevel="campaign", pagination={"page": 2, "pageSize": 1},
        sections=[{"key": "saleMkt", "scope": "sale_marketing", "groupBy": ["sale"]}],
    )
    assert report["rows"] == []
    assert report["summary"]["l1"] == 3
    assert report["summary"]["collected_revenue"] == 1_900_000
    assert report["summary"]["spend"] is None and report["summary"]["pl_pct"] is None
    assert report["coverage"]["nonMarketingSaleObserved"]
    assert report["sections"]["saleMkt"]["rows"][0]["l1"] == 2
    assert report["detailRows"]["meta|account|campaign"]["spend"] is None
    assert report["detailScope"]["unlinked"] == 1


def test_multifield_nested_dimension_filters_and_rejected_invalid_metric():
    report = _report(
        groupBy=["platform", "marketer", "page"],
        conditions={"logic": "AND", "conditions": [
            {"field": "platform", "operator": "eq", "value": "meta"},
            {"logic": "OR", "conditions": [
                {"field": "page", "operator": "eq", "value": "P130"},
                {"field": "marketer", "operator": "starts_with", "value": "nha"},
            ]},
        ]},
    )
    assert report["pagination"]["total"] == 2
    with pytest.raises(ValueError, match="chưa hỗ trợ"):
        _report(metricConditions={"field": "arbitrary_sql", "operator": "eq", "value": 1})


def test_l8new_preserves_installments_but_does_not_inherit_snapshot_status():
    def total_row(key, status):
        row = [None] * 28
        row[1], row[2], row[4], row[17] = "2026-12-01", key, "2026-12-01", status
        return row

    normalized = normalize_edura_sale({
        "Total": [total_row("test-a", "L8"), total_row("test-b", "L7")],
        "L8new": [
            ["ID", "amount", "date"],
            ["test-a", 100, "2026-12-01"], ["test-a", 200, "2026-12-02"],
            ["test-b", 300, "2026-12-02"],
        ],
    })
    receipts = normalized["payments"]
    assert len({row["tx_key"] for row in receipts}) == len(receipts) == 3
    assert sum(row["amount"] for row in receipts) == 600
    assert all(row["is_authoritative"] and row["payment_status"] == "unknown"
               and row["payment_status_raw"] == "l8new:receipt_only" and row["tuition_due"] is None for row in receipts)
    assert [(event["level_code"], event["occurred_at"]) for event in normalized["level_events"]
            if event["event_kind"] == "observed_snapshot_change"] == [("L8", None), ("L7", None)]


@pytest.mark.parametrize("status_marker", [None, "sale_level:L8", "l8new:receipt_only"])
def test_receipt_only_cash_does_not_backdate_observed_l8(status_marker):
    def customize(data):
        first, second, _, unverified, _ = data["v_business_payments"]
        first.update(payment_status="full", source_sheet="SALE:L8new", payment_status_raw=status_marker)
        second.update(payment_status="partial", source_sheet="SALE:L8new", payment_status_raw="sale_level:L7")
        unverified.update(payment_status="full", amount=0)
        data["v_contact_level_events"].append({
            "contact_key": "c1", "level_code": "L8", "event_kind": "observed_snapshot_change",
            "occurred_at": None, "observed_at": "2026-12-04T09:00:00Z", "evidence": "SALE:Total:L8",
        })

    request = {"customize": customize, "filters": {"platform": ["meta"]}}
    before = _report(**request)["summary"]
    assert before["l8"] == before["l7"] == 0
    assert before["paid_any"] == 1
    assert before["collected_revenue"] == 1_000_000
    assert before["cohort_revenue"] == 3_000_000
    assert before["arpu_full"] is None
    after = _report(**request, asOfDate="2026-12-04")["summary"]
    assert after["l8"] == 1 and after["l7"] == after["l2"] == 0
    assert after["collected_revenue"] == before["collected_revenue"]
    assert after["arpu_full"] == 3_000_000
    explicit_partial = _report(filters={"platform": ["meta"]}, asOfDate="2026-12-02")["summary"]
    assert explicit_partial["l7"] == 1 and explicit_partial["l8"] == 0


@pytest.mark.parametrize("bad_spend", [None, "NaN", -5])
def test_partial_spend_is_unknown_even_with_another_good_account_on_the_day(bad_spend):
    def customize(data):
        first, second, *_ = data["v_ad_fact_daily"]
        second["spend"] = bad_spend
        data["v_ad_fact_daily"].append({**second, "account_id": "other", "entity_id": "other", "spend": 75_000})
        data["v_contact_level_events"][1]["occurred_at"] = "2026-12-02"
        data["v_business_contacts"][1]["mkt_created_at"] = "2026-12-02"

    report = _report(customize=customize, filters={"platform": ["meta"]}, trend={"metrics": ["spend"]})
    summary = report["summary"]
    assert summary["coverage"]["adsDays"] == {"meta": 1}
    assert not summary["coverage"]["adsComplete"]
    assert all(summary[metric] is None for metric in ("spend", "cost_per_c3", "cost_per_c2b", "pl_pct", "cpc", "business_roas"))
    assert summary["kpi"]["cost_per_c3"]["status"] == "INSUFFICIENT_DATA"
    assert summary["c3"] == 2 and summary["clicks"] == 60
    assert [point["spend"] for point in report["trend"]["rows"]] == [180_000, None]


def test_observed_zero_is_spend_coverage_but_a_missing_platform_is_not():
    def customize(data):
        for fact in data["v_ad_fact_daily"]:
            fact["spend"] = 0
        data["v_contact_level_events"][1]["occurred_at"] = "2026-12-02"
        data["v_business_contacts"][1]["mkt_created_at"] = "2026-12-02"

    report = _report(customize=customize, groupBy=["platform"])
    total, row = report["summary"], report["rows"][0]
    assert total["coverage"]["adsDays"] == {"meta": 2, "tiktok": 0}
    assert total["spend"] is None and total["cost_per_c3"] is None
    assert row["coverage"]["adsComplete"] and row["spend"] == row["cost_per_c3"] == 0
    assert row["kpi"]["cost_per_c3"]["status"] == "GOOD"
    scoped = _report(customize=customize, groupBy=["account"])["rows"]
    assert next(row for row in scoped if row["account"] == "meta|account")["spend"] == 0


def test_comparison_does_not_fill_a_missing_day_with_a_partial_spend_total():
    def customize(data):
        current = data["v_ad_fact_daily"][0]
        data["v_ad_fact_daily"].append({**current, "report_date": "2026-11-29", "spend": 180_000})

    result = _report(customize=customize, filters={"platform": ["meta"]},
                     compareRange={"from": "2026-11-29", "to": "2026-11-30"})
    assert result["summary"]["spend"] == 360_000
    previous = result["comparison"]["summary"]
    assert previous["coverage"]["adsDays"] == {"meta": 1}
    assert previous["spend"] is None and previous["cost_per_c3"] is None


def test_succeeded_sync_ledger_covers_zero_delivery_days_for_paused_platform():
    def customize(data):
        # Meta only delivered on day 1 (day 2 paused), while TikTok delivered on both days;
        # sync_ledger proves Meta was successfully synced across the full 2-day window.
        data["v_ad_fact_daily"] = [
            row for row in data["v_ad_fact_daily"] if not (row["provider"] == "meta" and row["report_date"] == "2026-12-02")
        ] + [
            {"provider": "tiktok", "account_id": "tt-acc", "entity_id": "tt-acc", "entity_level": "account",
             "report_date": "2026-12-01", "spend": 100_000, "impressions": 100, "reach": 80, "clicks": 10, "currency": "VND", "source_type": "live"},
            {"provider": "tiktok", "account_id": "tt-acc", "entity_id": "tt-acc", "entity_level": "account",
             "report_date": "2026-12-02", "spend": 100_000, "impressions": 100, "reach": 80, "clicks": 10, "currency": "VND", "source_type": "live"},
        ]
        data["v_live_sync_ledger"] = [
            {"provider": "meta", "status": "succeeded", "window_start": "2026-12-01", "window_end": "2026-12-02", "created_at": "2026-12-03T00:00:00Z"},
            {"provider": "tiktok", "status": "succeeded", "window_start": "2026-12-01", "window_end": "2026-12-02", "created_at": "2026-12-03T00:00:00Z"},
        ]

    report = _report(customize=customize)
    summary = report["summary"]
    assert summary["coverage"]["adsComplete"] is True
    assert summary["spend"] == 380_000
    assert summary["cost_per_c3"] == 190_000
    assert summary["kpi"]["cost_per_c3"]["status"] == "WARNING"


def test_v83_relational_facets_preserve_business_filters_and_report_conflict_hints():
    # V8.3 Section 16.1: Business dimensions (marketer, page) are relational facets —
    # deliberate zero-match combinations MUST be preserved (not auto-deleted) with conflictHints,
    # while self-excluding counts still show valid sibling options (P130 for xuandt).
    facets = _report(view="facets", filters={"marketer": ["xuandt"], "page": ["P132"]})
    assert facets["view"] == "facets"
    assert facets["countUnit"] == "facts"
    assert facets["matchedFacts"] == 0
    assert facets["sanitizedFilters"] == {"marketer": ["xuandt"], "page": ["P132"]}
    assert facets["droppedInvalid"] == []
    pages = {opt["value"]: opt for opt in facets["filterOptions"]["page"]}
    assert "P130" in pages and pages["P130"]["count"] > 0
    assert "P132" not in pages
    hint_fields = {h["field"] for h in facets["conflictHints"]}
    assert "page" in hint_fields and "marketer" in hint_fields


def test_v83_provider_hierarchy_reports_invalid_child():
    # True provider hierarchy (platform -> account -> campaign -> adset -> ad) reports mismatched child
    facets = _report(view="facets", filters={"platform": ["tiktok"], "campaign": ["meta|cmp1"]})
    assert len(facets["invalidProviderChildren"]) == 1
    assert facets["invalidProviderChildren"][0]["field"] == "campaign"
    assert facets["invalidProviderChildren"][0]["value"] == "meta|cmp1"
    # With explicit autoPruneHierarchy=True, only provider child is pruned
    pruned = _report(view="facets", filters={"platform": ["tiktok"], "campaign": ["meta|cmp1"]}, autoPruneHierarchy=True)
    assert pruned["sanitizedFilters"] == {"platform": ["tiktok"]}
    assert len(pruned["droppedInvalid"]) == 1


def test_v83_kpi_quick_filter_semantics_and_custom_condition_composition():
    # Create two marketers: xuandt (ALL GOOD: pl<28%, c2b<70k, c3<180k) vs nhannv (mixed: pl GOOD, c3 BAD)
    def customize(data):
        data["v_ad_fact_daily"] = [
            {"provider": "meta", "account_id": "account", "entity_id": "1", "entity_level": "ad",
             "report_date": "2026-12-01", "spend": 100_000, "impressions": 100, "reach": 80, "clicks": 10, "currency": "VND", "source_type": "live"},
            {"provider": "meta", "account_id": "account", "entity_id": "1", "entity_level": "ad",
             "report_date": "2026-12-02", "spend": 0, "impressions": 0, "reach": 0, "clicks": 0, "currency": "VND", "source_type": "live"},
            {"provider": "meta", "account_id": "account", "entity_id": "2", "entity_level": "ad",
             "report_date": "2026-12-01", "spend": 250_000, "impressions": 100, "reach": 80, "clicks": 10, "currency": "VND", "source_type": "live"},
            {"provider": "meta", "account_id": "account", "entity_id": "2", "entity_level": "ad",
             "report_date": "2026-12-02", "spend": 0, "impressions": 0, "reach": 0, "clicks": 0, "currency": "VND", "source_type": "live"},
        ]
        data["v_live_sync_ledger"] = [
            {"provider": "meta", "status": "succeeded", "window_start": "2026-12-01", "window_end": "2026-12-02", "created_at": "2026-12-03T00:00:00Z"},
        ]
        data["v_message_events"] = [
            {"event_date": "2026-12-01", "channel": "meta", "marketer_code": "xuandt", "page_code": "P130", "message_count": 3},
            {"event_date": "2026-12-01", "channel": "meta", "marketer_code": "nhannv", "page_code": "P132", "message_count": 5},
        ]
        data["v_business_payments"] = [
            {"contact_key": "c1", "tx_key": "t1", "paid_at": "2026-12-01", "amount": 1_000_000, "currency": "VND", "product_code": "kaiwa", "payment_status": "full", "is_authoritative": True},
            {"contact_key": "c2", "tx_key": "t2", "paid_at": "2026-12-01", "amount": 2_000_000, "currency": "VND", "product_code": "kaiwa", "payment_status": "full", "is_authoritative": True},
        ]

    all_good = _report(customize=customize, groupBy=["marketer"], kpiFilter={"mode": "all_good"})
    any_bad = _report(customize=customize, groupBy=["marketer"], kpiFilter={"mode": "any_bad"})
    assert [r["marketer"] for r in all_good["rows"]] == ["xuandt"]
    assert [r["marketer"] for r in any_bad["rows"]] == ["nhannv"]
    # Verify metricMeta & attributed_revenue disclosure on summary
    assert all_good["summary"]["attributed_revenue"] == 1_000_000
    assert all_good["summary"]["metricMeta"]["plDenominator"] == 1_000_000
    assert "intersections" in all_good["summary"]["metricMeta"]
    # Custom metricConditions MUST compose with kpiFilter (never overwritten!)
    composed = _report(
        customize=customize,
        groupBy=["marketer"],
        kpiFilter={"mode": "all_good"},
        metricConditions={"logic": "AND", "conditions": [{"field": "spend", "operator": "gt", "value": 150_000}]},
    )
    assert composed["rows"] == []


def test_v83_cohort_and_revenue_multi_value_filters_no_widening():
    from v6_bi_engine import query_v6_bi

    contacts = [
        {"contact_key": "k1", "has_mkt_source": True, "has_sale_source": True, "mkt_created_at": "2026-11-16",
         "sale_intake_at": "2026-11-16", "source_group": "mkt", "channel": "tiktok", "matched_provider": "tiktok",
         "marketer_code": "xuandt", "current_sale_code": "sale1", "product_code": "kaiwa", "market_code": "jp",
         "tracking_raw": "TIKTOK_mess_xuandt_P130_A", "current_level": "L8", "matched_ad_id": "ad1", "match_tier": 1},
        {"contact_key": "k2", "has_mkt_source": True, "has_sale_source": True, "mkt_created_at": "2026-11-17",
         "sale_intake_at": "2026-11-17", "source_group": "mkt", "channel": "meta", "matched_provider": "meta",
         "marketer_code": "nhannv", "current_sale_code": "sale2", "product_code": "kaiwa", "market_code": "jp",
         "tracking_raw": "FA_mess_nhannv_P132_B", "current_level": "L4", "matched_ad_id": "ad2", "match_tier": 1},
        {"contact_key": "k3", "has_mkt_source": True, "has_sale_source": True, "mkt_created_at": "2026-11-18",
         "sale_intake_at": "2026-11-18", "source_group": "mkt", "channel": "tiktok", "matched_provider": "tiktok",
         "marketer_code": "datkh", "current_sale_code": "sale3", "product_code": "jlpt", "market_code": "vn",
         "tracking_raw": "TIKTOK_mess_datkh_P119_C", "current_level": "L8", "matched_ad_id": "ad3", "match_tier": 1},
    ]
    payments = [
        {"contact_key": "k1", "paid_at": "2026-11-18", "amount": 5_000_000, "product_code": "kaiwa", "market_code": "jp", "marketer_code": "xuandt", "sale_code": "sale1", "channel": "tiktok", "payment_status": "full"},
        {"contact_key": "k3", "paid_at": "2026-11-20", "amount": 7_000_000, "product_code": "jlpt", "market_code": "vn", "marketer_code": "datkh", "sale_code": "sale3", "channel": "tiktok", "payment_status": "partial"},
    ]

    def fake_fetch(token, table, *args, **kwargs):
        if table == "v_business_contacts":
            return contacts
        if table == "v_business_payments":
            return payments
        return []

    # Multi-value marketer=["xuandt", "nhannv"] MUST exclude datkh (never widen to all!)
    coh = query_v6_bi("tok", "t1", {
        "view": "cohort",
        "dateRange": {"from": "2026-11-16", "to": "2026-11-20"},
        "asOfDate": "2026-11-25",
        "filters": {"marketer": ["xuandt", "nhannv"], "account": ["acc1"]},
    }, fetcher=fake_fetch)
    assert len(coh["rows"]) == 1
    assert coh["rows"][0]["c3"] == 2
    assert coh["rows"][0]["cohort"] == "2026-11-16 .. 2026-11-20"  # Clamped to exact requested dates!
    assert coh["rows"][0]["d1_mature"] is True and coh["rows"][0]["d3_mature"] is True
    assert coh["rows"][0]["d7_mature"] is False and coh["rows"][0]["d7_paid_rate"] is None
    assert coh["rows"][0]["d3_l8_rate"] == 0.5 and coh["rows"][0]["d3_paid_rate"] == 0.5
    # Unsupported account filter MUST be disclosed explicitly
    assert any(u["field"] == "account" for u in coh["unsupportedFilters"])

    rev = query_v6_bi("tok", "t1", {
        "view": "revenue",
        "dateRange": {"from": "2026-11-16", "to": "2026-11-20"},
        "asOfDate": "2026-11-25",
        "filters": {"marketer": ["xuandt", "nhannv"], "page": ["P130"]},
    }, fetcher=fake_fetch)
    assert rev["paymentDateTotal"] == 5_000_000
    assert rev["mappedAdsTotal"] == 5_000_000
    assert rev["reconciliation"]["balanced"] is True
    assert rev["reconciliation"]["delta"] == 0.0


def test_v9_symmetric_partial_account_coverage_suppresses_kpi_for_meta_and_tiktok():
    """V9.0 P0: Incomplete account coverage on EITHER Meta or TikTok must suppress GOOD/BAD KPI classification."""
    import v81_performance

    for provider in ("meta", "tiktok"):
        v81_performance.invalidate_v81_cache()

        def _customize(data, prov=provider):
            for key in ("v_ad_entities", "v_ad_fact_daily"):
                for row in data[key]:
                    row["provider"] = prov
            for row in data["v_business_contacts"]:
                row["channel"] = prov
            for row in data["v_message_events"]:
                row["channel"] = prov
            data["v_live_sync_ledger"] = [
                {
                    "provider": prov,
                    "status": "succeeded",
                    "window_start": "2026-12-01",
                    "window_end": "2026-12-02",
                    "created_at": "2026-12-03T00:00:00Z",
                    "metrics": {
                        "complete_coverage": False,
                        "blocked_accounts_count": 2,
                        "blocked_account_ids": ["blocked_acc_1", "blocked_acc_2"],
                        "accounts_queried": 6,
                        "accounts_with_data": 1,
                    },
                }
            ]

        result = _report(customize=_customize, groupBy=["platform"])
        # Overall summary covers the blocked provider -> MUST suppress GOOD/BAD and disable optimization
        assert result["summary"]["coverage"]["populationCompatible"] is False
        assert result["summary"]["coverage"]["optimizationEligible"] is False
        assert result["summary"]["kpi"]["cost_per_c3"]["status"] == "INSUFFICIENT_DATA"
        assert result["summary"]["kpi"]["pl_pct"]["status"] == "INSUFFICIENT_DATA"

        # Platform-level row MUST also be INSUFFICIENT_DATA, never GOOD or BAD
        blocked_row = next(r for r in result["rows"] if r["platform"] == provider)
        assert blocked_row["coverage"]["optimizationEligible"] is False
        assert blocked_row["kpi"]["cost_per_c3"]["status"] == "INSUFFICIENT_DATA"
        assert blocked_row["kpi"]["pl_pct"]["status"] == "INSUFFICIENT_DATA"

        # Explicitly scoped verified ad rows remain classifiable; unknown/unmapped ad rows stay guarded
        scoped = _report(customize=_customize, groupBy=["ad"])
        verified_ads = [r for r in scoped["rows"] if r.get("ad") != "unknown"]
        assert len(verified_ads) > 0
        assert all(r["coverage"]["populationCompatible"] is True for r in verified_ads)


def test_bc_mkt_tt_excel_metric_parity_and_account_entity_labels():
    """Verify full BC MKT TT Excel metrics (Giá C1 CPM, Giá C2, C3/ngày, C3/C2, L8/L4 event, ARPU event) and account labels."""
    def _customize(data):
        data["v_ad_entities"].append({
            "entity_level": "account",
            "provider": "meta",
            "account_id": "account",
            "entity_id": "account",
            "name": "EDA91",
        })
        # Add an in-period full L8 payment so l8_event > 0
        data["v_business_payments"].append({
            "contact_key": "c1",
            "tx_key": "tx-full-in-window",
            "paid_at": "2026-12-02",
            "amount": 2_000_000,
            "currency": "VND",
            "payment_status": "full",
            "is_authoritative": True,
            "product_code": "kaiwa",
        })

    result = _report(customize=_customize, filters={"platform": ["meta"]}, groupBy=["account"])
    acct_row = next(r for r in result["rows"] if r["account"] == "meta|account")
    assert acct_row["dimensionLabels"]["account"] == "EDA91 (account)"
    assert acct_row["entityMeta"]["provider"] == "meta"

    # Spend = 360_000, C1 = 600 from ad facts, C2 (Clicks across 2 days) = 40, C3 = 2 across 2 days
    assert acct_row["spend"] == 360_000
    assert acct_row["c1"] == 600
    assert "c1_account" not in acct_row
    assert acct_row["cost_per_c1_cpm"] == pytest.approx(360_000 * 1000.0 / 600)
    assert acct_row["c2"] == 40
    assert acct_row["cost_per_c2"] == pytest.approx(360_000 / 40)
    assert acct_row["c3"] == 2
    assert acct_row["c3_per_day"] == pytest.approx(2 / 2)
    assert acct_row["c3_per_c2"] == pytest.approx(2 / 40)
    assert acct_row["l4_event"] == 1
    assert acct_row["l8_event"] == 1
    assert acct_row["paid_any_event"] == 2
    assert acct_row["l8_event_per_l4_event"] == pytest.approx(1.0)
    assert acct_row["arpu_event"] == pytest.approx(acct_row["collected_revenue"] / 2)


def test_ad_display_prefers_structured_tracking_name_and_campaign_level_maps_resolve():
    """TikTok ads with Spark Ad post captions must display structured tracking names, and campaign-only verified maps must resolve at campaign/account grain without fabricating child-Ad attribution."""
    def _customize(data):
        data["v_ad_entities"].append({
            "entity_level": "ad",
            "provider": "tiktok",
            "account_id": "tt-acc-1",
            "entity_id": "tt-ad-99",
            "name": "🔴ĐÓNG HỌC PHÍ 1 LẦN THẤY ĐAU VÍ? EDURA CHIA KỲ KHÔNG ĐỘI CHI PHÍ...",
            "parent_campaign_id": "tt-camp-99",
            "parent_campaign_name": "TIKTOK_mess_xuandt_P122_LPN_MASTERKAIWA",
            "parent_adset_id": "tt-adset-99",
            "parent_adset_name": "TIKTOK_mess_xuandt_P122_LPN_MASTERKAIWA",
        })
        data["v_ad_fact_daily"].append({
            "provider": "tiktok", "account_id": "tt-acc-1", "entity_id": "tt-ad-99", "entity_level": "ad",
            "report_date": "2026-12-01", "spend": 500_000, "impressions": 10_000, "reach": 8_000, "clicks": 100,
            "link_clicks": 80, "currency": "VND", "source_type": "live",
        })
        data["v_ad_tracking_map"].append({
            "provider": "tiktok", "account_id": "tt-acc-1", "campaign_id": "tt-camp-99",
            "adset_id": "", "ad_id": "", "ad_name": "TIKTOK_mess_xuandt_P122_LPN_MASTERKAIWA",
            "tracking_key": "TIKTOK_mess_xuandt_P122_LPN_MASTERKAIWA", "status": "verified", "match_tier": 3,
        })
        data["v_business_contacts"].append({
            "contact_key": "c-tt-1", "source_group": "mkt", "has_mkt_source": True, "has_sale_source": True,
            "mkt_created_at": "2026-12-01", "sale_intake_at": "2026-12-01",
            "current_sale_code": "thompt", "product_code": "kaiwa", "channel": "tiktok",
            "tracking_raw": "TIKTOK_mess_xuandt_P122_LPN_MASTERKAIWA", "l4_verified": True,
        })
        data["v_contact_level_events"].append({
            "contact_key": "c-tt-1", "level_code": "C3", "event_kind": "verified_source_date", "occurred_at": "2026-12-01",
        })
        data["v_message_events"].append({
            "event_date": "2026-12-01", "channel": "tiktok",
            "tracking_key": "TIKTOK_mess_xuandt_P122_LPN_MASTERKAIWA", "message_count": 7,
        })

    # 1. Ad tab displays structured tracking name (NOT raw caption!) and does NOT fabricate child-Ad C3 when ad_id is empty
    ad_report = _report(customize=_customize, filters={"platform": ["tiktok"]}, groupBy=["ad"])
    tt_ad_row = next(r for r in ad_report["rows"] if r["ad"] == "tiktok|tt-acc-1|tt-ad-99")
    assert tt_ad_row["dimensionLabels"]["ad"] == "TIKTOK_mess_xuandt_P122_LPN_MASTERKAIWA"
    assert tt_ad_row["c3"] is None

    # 2. Campaign tab resolves verified campaign-level C2B & C3 alongside Spend/C1/C2!
    camp_report = _report(customize=_customize, filters={"platform": ["tiktok"]}, groupBy=["campaign"])
    tt_camp_row = next(r for r in camp_report["rows"] if r["campaign"] == "tiktok|tt-acc-1|tt-camp-99")
    assert tt_camp_row["dimensionLabels"]["campaign"] == "TIKTOK_mess_xuandt_P122_LPN_MASTERKAIWA"
    assert tt_camp_row["spend"] == 500_000
    assert tt_camp_row["c2b"] == 7
    assert tt_camp_row["c3"] == 1
    assert tt_camp_row["cost_per_c3"] == 500_000


def test_v92_pl_includes_mkt_jlpt_payments_arpu_matches_paying_contacts_and_product_filters_ads():
    """V9.2 regression: MKT:L8_JLPT enters pl_pct denominator, arpu_event uses paid_any_event,
    L4 includes T1.1 while L5 stays T3-only, and product filter ('kaiwa'|'jlpt') slices Ads & C2B cleanly."""
    def _customize(data):
        data["v_ad_entities"] = [
            {"entity_level": "account", "provider": "tiktok", "account_id": "acc-k", "entity_id": "acc-k", "name": "Kaiwa 2"},
            {"entity_level": "account", "provider": "tiktok", "account_id": "acc-j", "entity_id": "acc-j", "name": "JLPT01"},
            {"entity_level": "ad", "provider": "tiktok", "account_id": "acc-k", "entity_id": "ad-k",
             "name": "TIKTOK_mess_xuandt_P130_LPN_MASTERKAIWA", "parent_campaign_id": "cmp-k"},
            {"entity_level": "ad", "provider": "tiktok", "account_id": "acc-j", "entity_id": "ad-j",
             "name": "TIKTOK_mess_datkh_P119_LPN_N4", "parent_campaign_id": "cmp-j"},
        ]
        data["v_ad_fact_daily"] = [
            {"provider": "tiktok", "account_id": "acc-k", "entity_id": "acc-k", "entity_level": "account",
             "report_date": "2026-12-01", "spend": 1_000_000, "impressions": 1000, "reach": 800, "clicks": 50, "currency": "VND", "source_type": "live"},
            {"provider": "tiktok", "account_id": "acc-k", "entity_id": "acc-k", "entity_level": "account",
             "report_date": "2026-12-02", "spend": 1_000_000, "impressions": 1000, "reach": 800, "clicks": 50, "currency": "VND", "source_type": "live"},
            {"provider": "tiktok", "account_id": "acc-j", "entity_id": "acc-j", "entity_level": "account",
             "report_date": "2026-12-01", "spend": 500_000, "impressions": 500, "reach": 400, "clicks": 25, "currency": "VND", "source_type": "live"},
            {"provider": "tiktok", "account_id": "acc-j", "entity_id": "acc-j", "entity_level": "account",
             "report_date": "2026-12-02", "spend": 500_000, "impressions": 500, "reach": 400, "clicks": 25, "currency": "VND", "source_type": "live"},
            {"provider": "tiktok", "account_id": "acc-k", "entity_id": "ad-k", "entity_level": "ad",
             "report_date": "2026-12-01", "spend": 1_000_000, "impressions": 1000, "reach": 800, "clicks": 50, "currency": "VND", "source_type": "live"},
            {"provider": "tiktok", "account_id": "acc-k", "entity_id": "ad-k", "entity_level": "ad",
             "report_date": "2026-12-02", "spend": 1_000_000, "impressions": 1000, "reach": 800, "clicks": 50, "currency": "VND", "source_type": "live"},
            {"provider": "tiktok", "account_id": "acc-j", "entity_id": "ad-j", "entity_level": "ad",
             "report_date": "2026-12-01", "spend": 500_000, "impressions": 500, "reach": 400, "clicks": 25, "currency": "VND", "source_type": "live"},
            {"provider": "tiktok", "account_id": "acc-j", "entity_id": "ad-j", "entity_level": "ad",
             "report_date": "2026-12-02", "spend": 500_000, "impressions": 500, "reach": 400, "clicks": 25, "currency": "VND", "source_type": "live"},
        ]
        data["v_ad_tracking_map"] = []
        data["v_business_contacts"] = [
            {"contact_key": "k1", "source_group": "mkt", "has_mkt_source": True, "has_sale_source": True,
             "mkt_created_at": "2026-12-01", "sale_intake_at": "2026-12-01", "marketer_code": "xuandt",
             "product_code": "kaiwa", "channel": "tiktok", "l4_verified": True, "l5_verified": False},
            {"contact_key": "k2", "source_group": "mkt", "has_mkt_source": True, "has_sale_source": True,
             "mkt_created_at": "2026-12-01", "sale_intake_at": "2026-12-01", "marketer_code": "xuandt",
             "product_code": "kaiwa", "channel": "tiktok", "l4_verified": True, "l5_verified": True},
        ]
        data["v_contact_level_events"] = [
            {"contact_key": "k1", "level_code": "C3", "event_kind": "verified_source_date", "occurred_at": "2026-12-01"},
            {"contact_key": "k2", "level_code": "C3", "event_kind": "verified_source_date", "occurred_at": "2026-12-01"},
            {"contact_key": "k1", "level_code": "L4", "event_kind": "verified_source_date", "occurred_at": "2026-12-01", "evidence": "SALE:L4:T1.1"},
            {"contact_key": "k1", "level_code": "L5", "event_kind": "verified_source_date", "occurred_at": "2026-12-01", "evidence": "SALE:L4:T1.1"},
            {"contact_key": "k2", "level_code": "L4", "event_kind": "verified_source_date", "occurred_at": "2026-12-02", "evidence": "SALE:L4:T3"},
            {"contact_key": "k2", "level_code": "L5", "event_kind": "verified_source_date", "occurred_at": "2026-12-02", "evidence": "SALE:L4:T3"},
        ]
        data["v_business_payments"] = [
            # Kaiwa SALE:L8new receipt-only payments (one has stale payment_status='full' to test guard!)
            {"contact_key": "k1", "tx_key": "sale_l8new:k1:2026-12-01:5000000:1", "paid_at": "2026-12-01",
             "amount": 5_000_000, "currency": "VND", "payment_status": "full", "payment_status_raw": "l8new:receipt_only",
             "source_sheet": "SALE:L8new", "product_code": "kaiwa", "marketer_code": "xuandt", "is_authoritative": True},
            {"contact_key": "k2", "tx_key": "sale_l8new:k2:2026-12-02:3000000:1", "paid_at": "2026-12-02",
             "amount": 3_000_000, "currency": "VND", "payment_status": "unknown", "payment_status_raw": "l8new:receipt_only",
             "source_sheet": "SALE:L8new", "product_code": "kaiwa", "marketer_code": "xuandt", "is_authoritative": True},
            # JLPT MKT:L8_JLPT payment WITHOUT a linked contact (channel unknown) — MUST enter pl_pct denominator!
            {"contact_key": "j1", "tx_key": "mkt_l8_jlpt:j1:2026-12-01:4000000:1", "paid_at": "2026-12-01",
             "amount": 4_000_000, "currency": "VND", "payment_status": "full", "payment_status_raw": "Full phí",
             "source_sheet": "MKT:L8_JLPT", "product_code": "jlpt", "marketer_code": "datkh", "is_authoritative": True},
        ]
        data["v_live_sync_ledger"] = [
            {"provider": "meta", "status": "succeeded", "window_start": "2026-12-01", "window_end": "2026-12-02", "created_at": "2026-12-03T00:00:00Z"},
            {"provider": "tiktok", "status": "succeeded", "window_start": "2026-12-01", "window_end": "2026-12-02", "created_at": "2026-12-03T00:00:00Z"},
        ]
        data["v_message_events"] = [
            {"event_date": "2026-12-01", "product_code": "kaiwa", "channel": "tiktok", "marketer_code": "xuandt", "message_count": 10},
            {"event_date": "2026-12-01", "product_code": "jlpt", "channel": "tiktok", "marketer_code": "datkh", "message_count": 6},
        ]

    # 1. Marketer breakdown (no platform filter): datkh PL uses MKT:L8_JLPT (1M / 4M = 25%) even when channel is unknown!
    mkt = _report(customize=_customize, groupBy=["marketer"])
    datkh = next(r for r in mkt["rows"] if r["marketer"] == "datkh")
    assert datkh["spend"] == 1_000_000
    assert datkh["collected_revenue"] == 4_000_000
    assert datkh["pl_pct"] == pytest.approx(0.25)
    assert datkh["l8_event"] == 1
    assert datkh["paid_any_event"] == 1
    assert datkh["arpu_event"] == pytest.approx(4_000_000)

    # 2. Kaiwa product filter: Spend=2M, C1=1600, C2=100, C2B=10, L4 includes T1.1 (2), L5 T3-only (1),
    #    SALE:L8new stale full guarded (l8_event=0), paid_any_event=2, arpu_event=8M/2=4M!
    kaiwa = _report(customize=_customize, filters={"product": ["kaiwa"]})["summary"]
    assert kaiwa["spend"] == 2_000_000
    assert kaiwa["c1"] == 1_600
    assert kaiwa["c2"] == 100
    assert kaiwa["c2b"] == 10
    assert kaiwa["c3"] == 2
    assert kaiwa["l4"] == 2
    assert kaiwa["l4_event"] == 2
    assert kaiwa["l5"] == 1
    assert kaiwa["l8_event"] == 0
    assert kaiwa["paid_any_event"] == 2
    assert kaiwa["arpu_event"] == pytest.approx(4_000_000)
    assert kaiwa["pl_pct"] == pytest.approx(2_000_000 / 8_000_000)

    # 3. JLPT product filter: Spend=1M, C1=800, C2=50, C2B=6, Rev=4M, PL=25%
    jlpt = _report(customize=_customize, filters={"product": ["jlpt"]})["summary"]
    assert jlpt["spend"] == 1_000_000
    assert jlpt["c1"] == 800
    assert jlpt["c2"] == 50
    assert jlpt["c2b"] == 6
    assert jlpt["collected_revenue"] == 4_000_000
    assert jlpt["pl_pct"] == pytest.approx(0.25)


def test_normalize_edura_jlpt_marketing_and_stable_tx_keys():
    """Verify EDURA_JLPT_MARKETING_V1 parser (C3 J, C2B, L8) strips PII, scopes C2B as jlpt, and produces row-index-independent tx_keys."""
    c3j_row = [None] * 25
    c3j_row[2], c3j_row[3], c3j_row[4], c3j_row[5] = "hantt2", "10099901", "datkh", "2026-12-05"
    c3j_row[6], c3j_row[8], c3j_row[9], c3j_row[13] = "TIKTOK", "TIKTOK_mess_datkh_P119_N4", "JLPT", "JP"
    c3j_row[17], c3j_row[18], c3j_row[22] = "L6", "2026-12-06", "L6: Đã tư vấn"
    c3j_row[10], c3j_row[11], c3j_row[12] = "Secret Student", "secret@example.com", "0999888777"

    c2b_row = [None] * 14
    c2b_row[2], c2b_row[3], c2b_row[4], c2b_row[6], c2b_row[11] = "datkh", "2026-12-05", "TIKTOK", "TIKTOK_mess_datkh_P119_N4", "JP"

    l8_row = [None] * 28
    l8_row[0], l8_row[2], l8_row[4], l8_row[10], l8_row[11], l8_row[12] = "10099901", "hantt2", "2026-12-07", 8_000_000, 4_000_000, "Thanh toán lần 1"
    l8_row[16], l8_row[19], l8_row[23], l8_row[24] = "datkh", "Nhật Bản", "TIKTOK_mess_datkh_P119_N4", "TIKTOK"

    norm = normalize_edura_jlpt_marketing({
        "C3 J": [["hdr"], c3j_row],
        "C2B": [["hdr"], c2b_row],
        "L8": [["hdr"], ["hdr2"], l8_row, l8_row],
    })
    assert len(norm["contacts"]) == 1
    assert norm["contacts"][0]["product_code"] == "jlpt"
    assert "Secret Student" not in str(norm["contacts"][0])
    assert len(norm["messages"]) == 1
    assert norm["messages"][0]["product_code"] == "jlpt"
    assert norm["messages"][0]["message_count"] == 1
    assert len(norm["payments"]) == 2
    assert {p["tx_key"] for p in norm["payments"]} == {
        "jlpt_mkt_l8:10099901:2026-12-07:4000000:1",
        "jlpt_mkt_l8:10099901:2026-12-07:4000000:2",
    }
    assert all(p["source_sheet"] == "JLPT_MKT:L8" and p["payment_status"] == "partial" for p in norm["payments"])


def test_normalize_edura_jlpt_sale_maps_owner_and_strips_pii():
    """EDURA_JLPT_SALE_V1: Tổng JLPT rows + JLPT.<sale> owner tabs -> contacts without PII, no crash."""
    tong = [None] * 28
    tong[1], tong[2], tong[3], tong[4] = "22/03", "10054330", "datkh", "22/03"
    tong[5], tong[6], tong[7] = "TIKTOK", "IB", "TIKTOK_mess_datkh_P131_C183_M199_LPN_N3+"
    tong[9], tong[10], tong[12] = "kieu_tho.01", "secret text", "JP"
    tong[15], tong[16], tong[22], tong[23] = "secret@example.com", "L8: Full HP", "L8", "03/2026"
    norm = normalize_edura_jlpt_sale({
        "Tổng JLPT": [["hdr"], tong],
        "JLPT.TamTTT": [["hdr"], ["22/03/2026", "10054330"]],
    })
    assert len(norm["contacts"]) == 1
    c = norm["contacts"][0]
    assert c["product_code"] == "jlpt" and c["has_sale_source"] is True and c["has_mkt_source"] is False
    assert c["source_group"] == "mkt"
    assert c["current_level"] == "L8" and c["current_sale_code"]
    assert c["row_hash"] and len(c["row_hash"]) == 32
    assert "secret" not in str(c) and "kieu_tho" not in str(c)
    assert norm["row_counts"]["contacts"] == 1
    valid_categories = {"duplicate_id", "missing_id", "formula_error", "unmapped_tracking", "stale_source", "reconciliation_diff", "schema_drift"}
    assert all(q["category"] in valid_categories for q in norm["quality_checks"])
    assert all(e["level_code"] in {"C3", "L1", "L2", "L3", "L4", "L5", "L6", "L7", "L8"} for e in norm["level_events"])


def test_reconciliation_ad_product_duplicate_prefix_and_vn_sale_accents():
    """Reconciliation fixes: duplicate campaign prefix, glued kaiwa/jlpt tokens, QuânNV accent strip, JLPT sale intake fallback."""
    from v8_1_ad_classification import classify_ad_name
    from v81_performance import _infer_ad_product

    dup = classify_ad_name("Bản sao số 1 của TIKTOK_mess_nhannv_P119_LPN_SENSEIBAOTIN", provider="tiktok")
    assert dup["marketer_code"] == "nhannv" and dup["page_code"] == "P119"
    dang = classify_ad_name("FA_mess_dangnh_P40_001_001_LPN_source1", provider="meta")
    assert dang["marketer_code"] == "dangnh" and dang["page_code"] == "P40"

    assert _infer_ad_product(ad_name="FA_mess_nhannv_P28_C1299_M1334_LPN_kaiwaNHAPVAI") == "kaiwa"
    assert _infer_ad_product(ad_name="FA_mess_datkh_P21_C183_M172_LPN_baodojlpt") == "jlpt"

    # JLPT Sale: blank col B intake falls back to col E mkt_date, QuânNV -> quannv, L6 emits cumulative L2..L6 snapshot events
    tong = [None] * 28
    tong[1], tong[2], tong[3], tong[4] = "", "10057938", "datkh", "15/12"
    tong[5], tong[6], tong[7] = "TIKTOK", "IB", "TIKTOK_mess_datkh_P131_LPN_N3+"
    tong[12], tong[16], tong[22], tong[23] = "JP", "L6: Đã tư vấn lộ trình", "L6", "12/2026"
    norm = normalize_edura_jlpt_sale({
        "Tổng JLPT": [["hdr"], tong],
        "JLPT.QuânNV": [["hdr"], ["", "10057938"]],
    })
    c = norm["contacts"][0]
    assert c["sale_intake_at"] == "2026-12-15"
    assert c["current_sale_code"] == "quannv"
    snap_levels = {e["level_code"] for e in norm["level_events"] if e["event_kind"] == "observed_snapshot_change"}
    assert {"L2", "L3", "L4", "L5", "L6"} <= snap_levels

    # Brand prefix before _mess_ (e.g. TIKTOK_Shiraki_mess_xuandt_P126_...)
    shiraki = classify_ad_name("TIKTOK_Shiraki_mess_xuandt_P126_LPN_demoxuacu", provider="tiktok")
    assert shiraki["marketer_code"] == "xuandt" and shiraki["page_code"] == "P126"

    # Tracking-level grouping joins multi-ad spend/C1/C2 with Sheet C2B/C3/L8/revenue cleanly without splitting child ad_ids
    from v6_sheets_connector import _match_tracking_to_ads
    matched = _match_tracking_to_ads(
        {"FA_mess_datkh_P21_C183_M172_LPN_baodojlpt": {"provider": "meta", "product_code": "jlpt"}},
        [
            {"provider": "meta", "account_id": "932807305894815", "entity_level": "ad", "entity_id": "ad1", "name": "FA_mess_datkh_P21_C183_M172_LPN_baodojlpt", "parent_campaign_id": "c1"},
            {"provider": "meta", "account_id": "932807305894815", "entity_level": "ad", "entity_id": "ad2", "name": "FA_mess_datkh_P21_C183_M172_LPN_baodojlpt", "parent_campaign_id": "c2"},
        ],
    )
    assert matched[0]["status"] == "verified"
    assert matched[0]["account_id"] == "932807305894815"
    assert matched[0]["ad_id"] is None  # Never fabricates single child ad_id

    tracking_rep = _report(groupBy=["tracking"])
    assert any(r.get("tracking") != "unknown" and r.get("spend") and r.get("c3") for r in tracking_rep["rows"])


def test_c1_uses_only_ad_reach_for_summary_trend_and_ratios():
    def _custom(data):
        # Set distinct account-level reach (3000) vs ad-level reach (5000) to verify separation & formula denominator
        for f in data["v_ad_fact_daily"]:
            if f["entity_level"] == "account":
                f["reach"] = 3000
                f["spend"] = 500_000
                f["clicks"] = 50
            elif f["entity_level"] == "ad":
                f["reach"] = 5000
                f["spend"] = 500_000
                f["clicks"] = 50

    ov = _report(customize=_custom, filters={"platform": ["meta"]}, groupBy=[],
                 trend={"grain": "day", "metrics": ["c1"]})
    s = ov["summary"]
    assert "c1_account" not in s
    assert s["c1"] == s["reach"] == 20_000
    assert sum(row["c1"] for row in ov["trend"]["rows"]) == s["c1"]
    assert s["cost_per_c1_cpm"] == pytest.approx(s["spend"] * 1000.0 / s["c1"])
    assert s["c2_per_c1"] == pytest.approx(s["c2"] / s["c1"])

    mkt = _report(customize=_custom, filters={"platform": ["meta"]}, groupBy=["marketer"])
    assert mkt["summary"]["c1"] == s["c1"]
    assert "c1_account" not in mkt["summary"]

    def account_only(data):
        data["v_ad_fact_daily"] = [row for row in data["v_ad_fact_daily"] if row["entity_level"] == "account"]

    missing = _report(customize=account_only, filters={"platform": ["meta"]}, groupBy=[])["summary"]
    assert missing["c1"] is None
    assert missing["cost_per_c1_cpm"] is None
