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
                "tracking_raw": "AD_A", "matched_provider": "tiktok", "matched_campaign_id": "c1",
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


if __name__ == "__main__":
    unittest.main()
