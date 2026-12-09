"""Unit tests for MarCom OS V6.0 — EDURA Sheets/XLSX normalization, PII stripping, T01-T17 reconciliation & Rule Backtesting."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "apps" / "web"))

from v6_sheets_connector import normalize_edura_marketing, normalize_edura_sale  # noqa: E402
from v6_bi_engine import backtest_v6_rule, query_v6_bi, run_v6_ai_agent_query  # noqa: E402
from v6_advanced import (  # noqa: E402
    evaluate_scheduled_v6_rules,
    export_v6_bi_report,
    preview_v6_ad_action,
    query_v6_mapping_coverage,
)
from v7_workspace_engine import (  # noqa: E402
    build_v7_budget_scenarios,
    build_v7_optimization_diagnosis,
    compute_data_readiness,
    evaluate_post_action_outcomes,
    generate_v7_proactive_briefing,
)


class V6BusinessIntelligenceTests(unittest.TestCase):
    def test_t01_t10_mkt_dedup_pii_stripping_and_1899_date_guard(self):
        sheets = {
            "C3 K": [
                ["ID", "Marketer", "Ngày", "Kênh", "Nguồn", "Tên Ads", "Khóa", "Tên", "", "", "Địa chỉ", "", "L4", "Ngày lên L4"],
                # T01: Two duplicate IDs for same contact -> deduplicated to 1 C3, PII Name stripped!
                ["420999001", "xuandt", "01/12/2026", "TIKTOK", "MKT", "TIKTOK_mess_xuandt_P130_LPN_TEST", "Kaiwa", "Nguyen Van Secret", "", "", "Nhật Bản", "", "T2.1", "02/12/2026"],
                ["420999001", "xuandt", "01/12/2026", "TIKTOK", "MKT", "TIKTOK_mess_xuandt_P130_LPN_TEST", "Kaiwa", "Nguyen Van Secret", "", "", "Nhật Bản", "", "T3", "03/12/2026"],
                # T10: Empty ID & serial 0 (1899-12-30) MUST be rejected
                ["", "xuandt", 0, "TIKTOK", "MKT", "BAD_ROW", "Kaiwa", "No ID"],
            ],
            "L8": [
                # Headerless row 1 with #REF! tracking error -> still records payment & logs quality check!
                ["420999001", "2000000", "05/12/2026", "xuandt", "Nhật Bản", "", "", "#REF!", "", "thompt", "", "#REF!"],
            ],
        }
        ad_entities = [
            {"provider": "tiktok", "account_id": "acc1", "entity_level": "campaign", "entity_id": "cmp1", "name": "TIKTOK_mess_xuandt_P130_LPN_TEST"},
        ]
        res = normalize_edura_marketing(sheets, ad_entities=ad_entities, min_date_cutoff="2026-11-01")
        self.assertEqual(len(res["contacts"]), 1)
        c = res["contacts"][0]
        self.assertEqual(c["contact_key"], "id:420999001")
        self.assertEqual(c["mkt_created_at"], "2026-12-01")
        self.assertEqual(c["matched_campaign_id"], "cmp1")
        self.assertEqual(c["match_tier"], 3)
        self.assertTrue(c["l5_verified"])
        # Strict PII check: customer name NEVER stored anywhere on normalized contact
        self.assertNotIn("Nguyen Van Secret", str(c))
        # Quality checks capture duplicate ID + #REF!
        cats = {dq["category"] for dq in res["quality_checks"]}
        self.assertIn("duplicate_id", cats)
        self.assertIn("formula_error", cats)

    def test_t06_t09_multi_installment_payment_date_vs_cohort_and_unmatured_cohort(self):
        # T06 + T09: Contact created 2026-12-01 pays 2M on 2026-12-05 (deposit) and 5M on 2026-12-15 (full).
        # Period 2026-12-01..2026-12-07 MUST report 2M Payment-Date Revenue (NOT 7M shifted to 05/12!).
        contacts = [
            {
                "contact_key": "id:1001", "source_id": "1001", "source_group": "mkt",
                "mkt_created_at": "2026-12-01", "sale_intake_at": "2026-12-01",
                "marketer_code": "xuandt", "current_sale_code": "thompt",
                "product_code": "kaiwa", "market_code": "jp", "channel": "tiktok",
                "tracking_raw": "AD_A", "matched_provider": "tiktok", "matched_campaign_id": "c1", "match_tier": 3,
                "current_level": "L8", "l4_verified": True, "l5_verified": True,
                "time_in_japan_group": "under_3m_or_preparing",
                "has_mkt_source": True, "has_sale_source": True,
            },
            # T02: Non-MKT Hotline contact -> counted in Sale L1, NOT in MKT C3!
            {
                "contact_key": "id:1002", "source_id": "1002", "source_group": "hotline",
                "mkt_created_at": None, "sale_intake_at": "2026-12-02",
                "marketer_code": None, "current_sale_code": "thompt",
                "product_code": "kaiwa", "market_code": "jp", "channel": "hotline",
                "tracking_raw": None, "matched_provider": None, "matched_campaign_id": None,
                "current_level": "L2", "l4_verified": False, "l5_verified": False,
                "time_in_japan_group": "unknown",
                "has_mkt_source": False, "has_sale_source": True,
            },
        ]
        payments = [
            {"tx_key": "tx1", "contact_key": "id:1001", "product_code": "kaiwa", "paid_at": "2026-12-05", "amount": 2000000, "currency": "VND", "payment_status": "partial", "marketer_code": "xuandt", "sale_code": "thompt", "market_code": "jp", "is_authoritative": True},
            {"tx_key": "tx2", "contact_key": "id:1001", "product_code": "kaiwa", "paid_at": "2026-12-15", "amount": 5000000, "currency": "VND", "payment_status": "full", "marketer_code": "xuandt", "sale_code": "thompt", "market_code": "jp", "is_authoritative": True},
        ]

        def mock_fetch(_tok, view, _sel, _ord=None, **_f):
            if view == "v_business_contacts":
                return contacts
            if view == "v_business_payments":
                return payments
            return []

        # 3-View Revenue as of 2026-12-16 for window 2026-12-01..2026-12-07
        rev = query_v6_bi("tok", "t1", {"view": "revenue", "dateRange": {"from": "2026-12-01", "to": "2026-12-07"}, "asOfDate": "2026-12-16"}, fetcher=mock_fetch)
        self.assertEqual(rev["paymentDateTotal"], 2000000.0)
        self.assertEqual(rev["cohortTotal"], 7000000.0)
        self.assertEqual(rev["mappedAdsTotal"], 2000000.0)

        # Sale Performance includes thompt dynamically with L1=2 (1 MKT + 1 Hotline), MKT C3=1, Period Rev=2M!
        sale = query_v6_bi("tok", "t1", {"view": "sale", "dateRange": {"from": "2026-12-01", "to": "2026-12-07"}}, fetcher=mock_fetch)
        self.assertEqual(len(sale["rows"]), 1)
        thom = sale["rows"][0]
        self.assertEqual(thom["sale"], "thompt")
        self.assertEqual(thom["l1"], 2)
        self.assertEqual(thom["mkt_c3"], 1)
        self.assertEqual(thom["non_mkt"], 1)
        self.assertEqual(thom["period_revenue"], 2000000.0)

        # Cohort Matrix as of 2026-12-10: week 2026-11-30..2026-12-06 has D1 matured (4d elapsed), D7/D14/D30 MUST be None (unmatured)!
        coh = query_v6_bi("tok", "t1", {"view": "cohort", "dateRange": {"from": "2026-12-01", "to": "2026-12-07"}, "asOfDate": "2026-12-10"}, fetcher=mock_fetch)
        self.assertEqual(len(coh["rows"]), 1)
        row = coh["rows"][0]
        self.assertTrue(row["d1_mature"])
        self.assertFalse(row["d7_mature"])
        self.assertIsNone(row["d7_paid_rate"])
        self.assertIsNone(row["d30_paid_rate"])

    def test_point_in_time_rule_backtest_no_future_leakage(self):
        facts = [
            # Campaign spends 500k on day 1 with 0 conv -> triggers CPA > 150k rule on day 1;
            # then converts 10 times on day 3 -> backtest records laterConversions = 10 as false-positive diagnostic!
            {"provider": "tiktok", "account_id": "a1", "entity_id": "c1", "report_date": "2026-12-01", "spend": 500000, "impressions": 10000, "clicks": 100, "conversions": 0},
            {"provider": "tiktok", "account_id": "a1", "entity_id": "c1", "report_date": "2026-12-03", "spend": 200000, "impressions": 5000, "clicks": 80, "conversions": 10},
        ]
        ents = [{"provider": "tiktok", "entity_id": "c1", "name": "Delayed Converter Campaign"}]

        def mock_fetch(_tok, view, _sel, _ord=None, **_f):
            return facts if view == "v_ad_fact_daily" else (ents if view == "v_ad_entities" else [])

        bt = backtest_v6_rule("tok", "t1", {"metric": "cpa", "operator": "gt", "threshold": 150000, "minSpend": 300000, "observationDays": 2, "lookbackDays": 14}, fetcher=mock_fetch)
        self.assertEqual(bt["triggeredCount"], 1)
        self.assertEqual(bt["laterConvertedCount"], 1)
        self.assertEqual(bt["triggers"][0]["evalDate"], "2026-12-01")
        self.assertEqual(bt["triggers"][0]["laterConversions"], 10.0)

    def test_v61_mapping_coverage_ambiguous_revenue_never_allocated(self):
        tracking = [
            {"tracking_key": "AD_VERIFIED", "provider": "tiktok", "campaign_id": "c1", "ad_id": "a1", "match_tier": 3, "confidence": 0.95, "status": "verified"},
            {"tracking_key": "AD_AMBIG", "provider": "meta", "campaign_id": "c2", "ad_id": "a2", "match_tier": 5, "confidence": 0.55, "status": "suggested"},
            {"tracking_key": "AD_UNMAPPED", "provider": None, "campaign_id": None, "ad_id": None, "match_tier": 5, "confidence": 0.0, "status": "suggested"},
        ]
        contacts = [
            {"contact_key": "id:1", "mkt_created_at": "2026-12-01", "has_mkt_source": True, "tracking_raw": "AD_VERIFIED", "matched_ad_id": "a1", "match_tier": 3},
            {"contact_key": "id:2", "mkt_created_at": "2026-12-02", "has_mkt_source": True, "tracking_raw": "AD_AMBIG", "matched_ad_id": "a2", "match_tier": 5},
            {"contact_key": "id:3", "mkt_created_at": "2026-12-03", "has_mkt_source": True, "tracking_raw": "AD_UNMAPPED", "matched_ad_id": None, "match_tier": None},
        ]
        payments = [
            {"tx_key": "p1", "contact_key": "id:1", "paid_at": "2026-12-05", "amount": 5000000, "product_code": "kaiwa", "is_authoritative": True},
            {"tx_key": "p2", "contact_key": "id:2", "paid_at": "2026-12-05", "amount": 3000000, "product_code": "kaiwa", "is_authoritative": True},
            {"tx_key": "p3", "contact_key": "id:3", "paid_at": "2026-12-05", "amount": 2000000, "product_code": "kaiwa", "is_authoritative": True},
        ]

        def mock_fetch(_tok, view, _sel, _ord=None, **_f):
            if view == "v_ad_tracking_map":
                return tracking
            if view == "v_business_contacts":
                return contacts
            if view == "v_business_payments":
                return payments
            return []

        cov = query_v6_mapping_coverage("tok", "t1", {}, fetcher=mock_fetch)
        self.assertEqual(cov["trackingCodes"]["confirmed"], 1)
        self.assertEqual(cov["trackingCodes"]["ambiguousSuggested"], 1)
        self.assertEqual(cov["trackingCodes"]["unmapped"], 1)
        self.assertEqual(cov["payments"]["allocatedAmount"], 5000000.0)
        self.assertEqual(cov["payments"]["ambiguousHeldBackAmount"], 3000000.0)
        self.assertEqual(cov["payments"]["unallocatedAmount"], 2000000.0)
        self.assertTrue(cov["payments"]["balanced"])
        self.assertEqual(cov["payments"]["reconciliationDelta"], 0.0)

    def test_v61_scheduled_rules_kpi_multiplier_and_cooldown(self):
        from datetime import datetime, timezone

        today_str = datetime.now(timezone.utc).date().isoformat()
        now_iso = datetime.now(timezone.utc).isoformat()
        rules = [
            {
                "id": "rule-1",
                "name": "CPA > 1.5x KPI",
                "entity_level": "campaign",
                "conditions": [{"metric": "cpa", "operator": "gt", "kpi_multiplier": 1.5}],
                "observation_days": 7,
                "min_evidence": {"min_spend": 100000},
                "action_type": "recommend_pause",
                "execution_mode": "recommend",
                "cooldown_minutes": 360,
                "scope": {},
                "enabled": True,
            },
        ]
        kpis = [{"kpi_code": "cpa", "target_value": 100000}]
        facts = [{"provider": "tiktok", "account_id": "a1", "entity_id": "cmp1", "report_date": today_str, "spend": 250000, "impressions": 5000, "clicks": 50, "conversions": 1}]
        ents = [{"provider": "tiktok", "account_id": "a1", "entity_level": "campaign", "entity_id": "cmp1", "name": "High CPA Campaign", "currency": "VND"}]
        existing_recs = []
        rpc_calls = []

        def mock_fetch(_tok, view, _sel, _ord=None, **_f):
            if view == "v_optimization_rules":
                return rules
            if view == "v_kpi_targets":
                return kpis
            if view == "v_optimization_recommendations":
                return existing_recs
            if view == "v_business_data_sources":
                return [{"template_code": "EDURA_MARKETING_V1", "last_synced_at": now_iso, "sync_interval_minutes": 5}]
            if view == "v_ad_fact_daily":
                return facts
            if view == "v_ad_entities":
                return ents
            return []

        def mock_rpc(endpoint, _tok, payload):
            rpc_calls.append((endpoint, payload))
            existing_recs.append({"id": "rec-1", "rule_id": "rule-1", "entity_ref": {"entity_id": "cmp1"}, "status": "open", "created_at": now_iso})
            return {"id": "rec-1"}

        # Cycle 1: triggers because CPA (250k) > 1.5 * 100k (150k)
        res1 = evaluate_scheduled_v6_rules("tok", "t1", fetcher=mock_fetch, rpc_caller=mock_rpc)
        self.assertEqual(res1["rulesEvaluated"], 1)
        self.assertEqual(res1["recommendationsCreated"], 1)
        self.assertEqual(len(rpc_calls), 1)

        # Cycle 2: immediately skipped by cooldown deduplication!
        res2 = evaluate_scheduled_v6_rules("tok", "t1", fetcher=mock_fetch, rpc_caller=mock_rpc)
        self.assertEqual(res2["recommendationsCreated"], 0)
        self.assertEqual(res2["skippedCooldown"], 1)

    def test_v61_semi_auto_action_guardrails_and_bi_xlsx_export(self):
        logged = []

        def mock_fetch(*_a, **_kw):
            return [{"provider": "meta", "entity_level": "campaign", "entity_id": "cmp-9", "status": "ACTIVE", "daily_budget": 1000000}]

        def mock_rpc(_ep, _tok, payload):
            logged.append(payload)
            return {"id": "act-1"}

        # Ad-level budget adjustment MUST be rejected by guardrail
        bad = preview_v6_ad_action("tok", "t1", {"provider": "meta", "entityLevel": "ad", "entityId": "ad-1", "actionType": "adjust_budget", "budgetDeltaPct": 10}, fetcher=mock_fetch, rpc_caller=mock_rpc)
        self.assertFalse(bad["ok"])
        self.assertEqual(bad["status"], "failed")
        self.assertTrue(any("campaign" in e for e in bad["guardrailErrors"]))

        # Campaign pause confirmed by Owner is held safely at read-only boundary
        safe = preview_v6_ad_action("tok", "t1", {"provider": "meta", "entityLevel": "campaign", "entityId": "cmp-9", "actionType": "pause", "ownerConfirmed": True}, fetcher=mock_fetch, rpc_caller=mock_rpc)
        self.assertTrue(safe["ok"])
        self.assertEqual(safe["status"], "blocked_read_only")
        self.assertFalse(safe["writeCapability"]["live_write_enabled"])

        # BI CSV & XLSX export sanity check
        report = {"view": "sale", "dateRange": {"from": "2026-12-01", "to": "2026-12-07"}, "rows": [{"sale": "thompt", "l1": 10, "mkt_c3": 8, "non_mkt": 2, "l2": 7, "l2_per_l1": 0.7, "l3": 5, "l4": 4, "l4_per_l3": 0.8, "l5": 3, "l5_per_l4": 0.75, "l6": 3, "l7": 1, "l8": 2, "l8_per_l4": 0.5, "paid_any": 3, "cohort_revenue": 15000000, "period_revenue": 12000000}]}
        csv_bytes, csv_ct, csv_name = export_v6_bi_report(report, "csv")
        self.assertTrue(csv_bytes.startswith(b"\xef\xbb\xbf"))
        self.assertIn("thompt", csv_bytes.decode("utf-8"))
        self.assertIn("text/csv", csv_ct)
        self.assertTrue(csv_name.endswith(".csv"))

        xlsx_bytes, xlsx_ct, xlsx_name = export_v6_bi_report(report, "xlsx")
        self.assertTrue(xlsx_bytes.startswith(b"PK\x03\x04"))
        self.assertIn("spreadsheetml", xlsx_ct)
        self.assertTrue(xlsx_name.endswith(".xlsx"))

    def test_v7_data_readiness_diagnosis_budget_briefing_and_d1_d3_d7_eval(self):
        from datetime import datetime, timedelta, timezone

        now = datetime.now(timezone.utc)
        today = now.date()
        d_prev = (today - timedelta(days=5)).isoformat()
        d_post = (today - timedelta(days=2)).isoformat()
        now_iso = now.isoformat()

        # Data readiness blocks auto-mutation when mappingRate < 40%
        dr_low = compute_data_readiness(
            {"contacts": {"mappingRate": 0.08}, "payments": {"allocationRate": 0.05, "ambiguousHeldBackAmount": 1000, "totalAmount": 50000}},
            [{"template_code": "EDURA_MARKETING_V1", "last_synced_at": now_iso}],
        )
        self.assertEqual(dr_low["level"], "partial")
        self.assertFalse(dr_low["safeForAutoMutation"])

        facts = [
            {"provider": "tiktok", "account_id": "a1", "entity_level": "campaign", "entity_id": "cmp_waste", "report_date": d_prev, "spend": 2500000, "impressions": 50000, "reach": 42000, "clicks": 200, "conversions": 0},
            {"provider": "tiktok", "account_id": "a1", "entity_level": "campaign", "entity_id": "cmp_waste", "report_date": d_post, "spend": 1200000, "impressions": 30000, "reach": 25000, "clicks": 150, "conversions": 0},
        ]
        ents = [{"provider": "tiktok", "account_id": "a1", "entity_level": "campaign", "entity_id": "cmp_waste", "name": "High Spend Zero C3", "currency": "VND"}]
        actions = [
            {"id": "act-99", "provider": "tiktok", "entity_id": "cmp_waste", "action_type": "campaign:pause", "status": "executed", "created_at": f"{(today - timedelta(days=4)).isoformat()}T08:00:00+00:00"},
            {"id": "act-100", "provider": "tiktok", "entity_id": "cmp_waste", "action_type": "campaign:pause", "status": "blocked_read_only", "created_at": f"{(today - timedelta(days=4)).isoformat()}T08:00:00+00:00"},
        ]

        def mock_fetch(_tok, view, _sel, _ord=None, **_f):
            if view == "v_ad_fact_daily":
                return facts
            if view == "v_ad_entities":
                return ents
            if view == "v_business_data_sources":
                return [{"template_code": "EDURA_MARKETING_V1", "last_synced_at": now_iso}]
            if view == "v_optimization_actions":
                return actions
            return []

        rpc_log = []

        def mock_rpc(ep, _tok, payload):
            rpc_log.append((ep, payload))
            return {"ok": True, "id": "b-1"}

        diag = build_v7_optimization_diagnosis("tok", "t1", {"dateRange": {"from": d_prev, "to": today.isoformat()}}, fetcher=mock_fetch)
        self.assertGreaterEqual(diag["queueSummary"]["potentialWaste"], 1)
        self.assertIn("dataReadiness", diag)
        self.assertEqual(diag["decisionQueue"][0]["observedMetrics"]["reach"], 67000.0)
        waste = next(item for item in diag["decisionQueue"] if item["proposedActionType"] == "pause")
        self.assertEqual(
            waste["deepLink"],
            f"/dashboard/marcom/explorer?level=campaign&platform=tiktok&accountId=a1&campaignId=cmp_waste&from={d_prev}&to={today.isoformat()}",
        )

        bud = build_v7_budget_scenarios("tok", "t1", {"dateRange": {"from": d_prev, "to": today.isoformat()}, "totalTargetBudget": 100000000}, fetcher=mock_fetch)
        self.assertEqual(bud["planningBudget"], 100000000.0)
        self.assertEqual(bud["testingReserveBudget"], 15000000.0)
        self.assertGreaterEqual(len(bud["reductionCandidates"]), 1)
        self.assertEqual(bud["reductionCandidates"][0]["reach"], 67000.0)
        self.assertEqual(bud["platformAllocations"][0]["clicks"], 350.0)

        brief = generate_v7_proactive_briefing("tok", "t1", "daily", fetcher=mock_fetch, rpc_caller=mock_rpc)
        self.assertTrue(brief["ok"])
        self.assertIn("Bản tin Marketing", brief["briefing"]["summary_md"])

        ev = evaluate_post_action_outcomes("tok", "t1", fetcher=mock_fetch, rpc_caller=mock_rpc)
        self.assertTrue(ev["ok"])
        self.assertEqual(ev["evaluatedCount"], 1)
        self.assertTrue(ev["actions"][0]["evaluation_d1"]["mature"])
        self.assertTrue(ev["actions"][0]["evaluation_d3"]["mature"])
        self.assertFalse(ev["actions"][0]["evaluation_d7"]["mature"])
        self.assertFalse(ev["actions"][1]["evaluation_d1"]["applicable"])

    def test_v8_master_dictionaries_reject_ids_and_channel_tokens(self):
        from v6_sheets_connector import _normalize_marketer, _normalize_sale

        # Reject numeric customer IDs & header words in Sale filter
        self.assertIsNone(_normalize_sale("420288655"))
        self.assertIsNone(_normalize_sale("427894753"))
        self.assertIsNone(_normalize_sale("Sale"))
        self.assertIsNone(_normalize_sale("x"))
        self.assertEqual(_normalize_sale("trangnl"), "trangnl")
        self.assertEqual(_normalize_sale("khanhtk2"), "khanhkt2")

        # Reject channel tokens & normalize aliases in Marketer filter
        self.assertIsNone(_normalize_marketer("mess"))
        self.assertIsNone(_normalize_marketer("FB"))
        self.assertIsNone(_normalize_marketer("không"))
        self.assertIsNone(_normalize_marketer("xx"))
        self.assertEqual(_normalize_marketer("MKT xuandt"), "xuandt")
        self.assertEqual(_normalize_marketer("tự tim"), "tự tìm")
        self.assertEqual(_normalize_marketer("huynnn"), "huynn")


if __name__ == "__main__":
    unittest.main()
