"""Track C — V10.0 Multi-level Optimization Diagnosis & Post-Action Evaluation tests."""
from __future__ import annotations

from datetime import date, timedelta
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "apps" / "web") not in sys.path:
    sys.path.insert(0, str(ROOT / "apps" / "web"))
if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))

import v7_workspace_engine as v7  # noqa: E402


def _make_daily_fact(
    provider: str,
    account_id: str,
    entity_level: str,
    entity_id: str,
    day: date,
    spend: float,
    clicks: int = 100,
    impressions: int = 2000,
    reach: int = 1500,
    conversions: int = 5,
) -> dict:
    return {
        "provider": provider,
        "account_id": account_id,
        "entity_level": entity_level,
        "entity_id": entity_id,
        "report_date": day.isoformat(),
        "spend": spend,
        "clicks": clicks,
        "impressions": impressions,
        "reach": reach,
        "conversions": conversions,
    }


def test_post_action_skips_unexecuted_and_preview_only():
    today = date.today()
    action_day = today - timedelta(days=10)
    actions = [
        {
            "id": "act-preview",
            "provider": "meta",
            "entity_id": "adset_1",
            "action_type": "adjust_budget",
            "status": "preview_only",
            "before_state": {"entity_level": "adset", "account_id": "act_1"},
            "after_state": {"verified_at": f"{action_day.isoformat()}T09:00:00Z"},
            "created_at": f"{action_day.isoformat()}T08:00:00Z",
        },
        {
            "id": "act-approved",
            "provider": "meta",
            "entity_id": "adset_1",
            "action_type": "pause",
            "status": "approved",
            "before_state": {"entity_level": "adset", "account_id": "act_1"},
            "after_state": {},
            "created_at": f"{action_day.isoformat()}T08:00:00Z",
        },
    ]

    def fake_fetch(_token, view, *_args, **_kwargs):
        if view == "v_optimization_actions":
            return actions
        if view == "v_ad_fact_daily":
            return [
                _make_daily_fact("meta", "act_1", "adset", "adset_1", action_day - timedelta(days=i), 500_000)
                for i in range(1, 8)
            ] + [
                _make_daily_fact("meta", "act_1", "adset", "adset_1", action_day + timedelta(days=i), 300_000)
                for i in range(1, 8)
            ]
        return []

    rpc_calls = []

    def fake_rpc(path, _token, body=None, **_kwargs):
        rpc_calls.append((path, body))
        return {}

    result = v7.evaluate_post_action_outcomes("tok", "tenant-1", fetcher=fake_fetch, rpc_caller=fake_rpc)
    assert result["ok"] is True
    assert result["evaluatedCount"] == 0
    assert len(rpc_calls) == 0
    for row in result["actions"]:
        assert row["evaluation_d1"]["applicable"] is False
        assert row["evaluation_d7"]["applicable"] is False
        assert row["evaluation_d14"]["applicable"] is False
        assert row["evaluation_d30"]["applicable"] is False


def test_post_action_counts_distinct_dates_excludes_action_day_and_computes_d1_d3_d7_d14_d30():
    today = date.today()
    # Action executed 10 days ago so complete_post_days = 9 -> D1, D3, D7 mature; D14 & D30 immature
    exec_day = today - timedelta(days=10)
    created_day = exec_day - timedelta(days=2)

    actions = [
        {
            "id": "act-verified",
            "provider": "meta",
            "entity_id": "adset_99",
            "action_type": "adjust_budget",
            "status": "executed_verified",
            "before_state": {"entity_level": "adset", "account_id": "act_99"},
            "after_state": {"verified_at": f"{exec_day.isoformat()}T14:30:00Z"},
            "created_at": f"{created_day.isoformat()}T08:00:00Z",
        }
    ]

    facts = []
    # 7 full days before exec_day (spend 1,000,000/day)
    for i in range(1, 8):
        d = exec_day - timedelta(days=i)
        facts.append(_make_daily_fact("meta", "act_99", "adset", "adset_99", d, 1_000_000, clicks=100, conversions=10))
    # Partial execution day itself (MUST be excluded from both pre and post!)
    facts.append(_make_daily_fact("meta", "act_99", "adset", "adset_99", exec_day, 9_999_999, clicks=999, conversions=99))
    # 7 full days after exec_day (spend 800,000/day)
    for i in range(1, 8):
        d = exec_day + timedelta(days=i)
        facts.append(_make_daily_fact("meta", "act_99", "adset", "adset_99", d, 800_000, clicks=120, conversions=12))
    # Different account_id row on exec_day + 1 (MUST be filtered out by account_id!)
    facts.append(_make_daily_fact("meta", "act_other", "adset", "adset_99", exec_day + timedelta(days=1), 5_000_000))

    def fake_fetch(_token, view, *_args, **_kwargs):
        if view == "v_optimization_actions":
            return actions
        if view == "v_ad_fact_daily":
            return facts
        return []

    rpc_calls = []

    def fake_rpc(path, _token, body=None, **_kwargs):
        rpc_calls.append((path, body))
        return {}

    result = v7.evaluate_post_action_outcomes("tok", "tenant-1", fetcher=fake_fetch, rpc_caller=fake_rpc)
    assert result["ok"] is True
    assert result["evaluatedCount"] == 1
    assert len(rpc_calls) == 1

    ev = result["actions"][0]
    # D1: anchored to confirmed execution date, excludes partial execution day, 1 pre day (1M) vs 1 post day (800k)
    assert ev["evaluation_d1"]["mature"] is True
    assert ev["evaluation_d1"]["anchorDate"] == exec_day.isoformat()
    assert ev["evaluation_d1"]["anchorSource"] == "confirmed_execution"
    assert ev["evaluation_d1"]["excludedPartialActionDay"] == exec_day.isoformat()
    assert ev["evaluation_d1"]["daysObserved"] == 1
    assert ev["evaluation_d1"]["spend"] == 800_000.0
    assert ev["evaluation_d1"]["baselineEqualWindow"]["daysObserved"] == 1
    assert ev["evaluation_d1"]["baselineEqualWindow"]["spend"] == 1_000_000.0

    # D3: 3 pre days (3M) vs 3 post days (2.4M)
    assert ev["evaluation_d3"]["mature"] is True
    assert ev["evaluation_d3"]["daysObserved"] == 3
    assert ev["evaluation_d3"]["spend"] == 2_400_000.0
    assert ev["evaluation_d3"]["baselineEqualWindow"]["spend"] == 3_000_000.0

    # D7: 7 pre days (7M) vs 7 post days (5.6M)
    assert ev["evaluation_d7"]["mature"] is True
    assert ev["evaluation_d7"]["daysObserved"] == 7
    assert ev["evaluation_d7"]["spend"] == 5_600_000.0
    assert ev["evaluation_d7"]["baselineEqualWindow"]["spend"] == 7_000_000.0

    # D14 & D30 must be immature (complete_post_days = 9 < 14)
    assert ev["evaluation_d14"]["mature"] is False
    assert ev["evaluation_d30"]["mature"] is False


def test_multi_level_entity_business_attachment_never_fabricates_child_ad_c3(monkeypatch):
    """Child Ad rows must NOT inherit fabricated/divided campaign-level C3 or revenue when no Ad-level tracking exists."""
    ads_report = {
        "dateRange": {"from": "2026-11-01", "to": "2026-11-30"},
        "platforms": ["meta"],
        "rows": [
            {"provider": "meta", "account_id": "act_1", "entity_id": "ad_1", "entity_level": "ad", "name": "Ad A", "spend": 2_000_000},
            {"provider": "meta", "account_id": "act_1", "entity_id": "ad_2", "entity_level": "ad", "name": "Ad B", "spend": 3_000_000},
        ],
    }
    fake_report = {
        "rows": [
            {
                "ad": "meta|act_1|ad_1",
                "c2b": 20,
                "c3": 10,
                "l4": 3,
                "l8": 1,
                "paid_any": 1,
                "collected_revenue": 15_000_000,
                "cost_per_c3": 200_000,
                "pl_pct": 0.133,
            }
        ],
    }
    import v6_bi_engine
    monkeypatch.setattr(v6_bi_engine, "query_v6_bi", lambda *_a, **_kw: fake_report)
    v7._attach_entity_business_report("tok", "tenant-1", ads_report, entity_level="ad")

    row_a = next(r for r in ads_report["rows"] if r["entity_id"] == "ad_1")
    row_b = next(r for r in ads_report["rows"] if r["entity_id"] == "ad_2")
    assert row_a["c3"] == 10
    assert row_a["collected_revenue"] == 15_000_000
    assert row_a["attributionGrain"] == "ad"
    # Ad B had no exact match -> must stay unattributed (never fabricated from Campaign!)
    assert row_b.get("c3") is None
    assert row_b.get("collected_revenue") is None
    assert row_b["attributionGrain"] == "provider_delivery_only"
