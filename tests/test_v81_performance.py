"""Regression coverage for V8.1 report membership and business arithmetic."""

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps" / "web"))
sys.path.insert(0, str(ROOT / "scripts"))

from v6_bi_engine import query_v6_bi
from v6_sheets_connector import normalize_edura_sale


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


def test_cascading_facets_and_conflict_auto_guard():
    # Selecting marketer=xuandt must narrow page options to P130 only (excluding nhannv's P132),
    # and passing conflicting page=P132 must flag it in droppedInvalid and sanitize it out.
    facets = _report(view="facets", filters={"marketer": ["xuandt"], "page": ["P132"]})
    assert facets["view"] == "facets"
    pages = {opt["value"]: opt for opt in facets["filterOptions"]["page"]}
    assert "P130" in pages and pages["P130"]["count"] > 0
    assert "P132" not in pages
    assert facets["sanitizedFilters"] == {"marketer": ["xuandt"]}
    assert len(facets["droppedInvalid"]) == 1
    assert facets["droppedInvalid"][0]["field"] == "page" and facets["droppedInvalid"][0]["value"] == "P132"
