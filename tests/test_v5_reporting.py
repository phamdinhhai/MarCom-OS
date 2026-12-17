"""Unit tests for V5.0 Meta & TikTok Ads Intelligence query, ratio/non-additive math, and CSV/XLSX export."""

from __future__ import annotations

import io
import sys
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "apps" / "web"))

from v5_reporting import (  # noqa: E402
    coverage_v5_report,
    export_v5_csv,
    export_v5_xlsx,
    query_v5_ads,
)


SAMPLE_ENTITIES = [
    {"provider": "meta", "account_id": "m1", "entity_level": "account", "entity_id": "m1", "name": "EDA90 Meta", "status": "ACTIVE", "currency": "VND", "source_timezone": "Asia/Ho_Chi_Minh", "synced_at": "2026-12-08T01:00:00Z"},
    {"provider": "tiktok", "account_id": "t1", "entity_level": "account", "entity_id": "t1", "name": "Kaiwa 2 TikTok", "status": "STATUS_ENABLE", "currency": "VND", "source_timezone": "Asia/Bangkok", "synced_at": "2026-12-08T01:05:00Z"},
    {"provider": "meta", "account_id": "m1", "entity_level": "campaign", "entity_id": "mc1", "name": "Meta Lead Gen", "status": "ACTIVE", "objective": "OUTCOME_LEADS", "currency": "VND", "source_timezone": "Asia/Ho_Chi_Minh"},
    {"provider": "tiktok", "account_id": "t1", "entity_level": "campaign", "entity_id": "tc1", "name": "TikTok Video Scale", "status": "ACTIVE", "currency": "VND", "source_timezone": "Asia/Bangkok"},
    {"provider": "meta", "account_id": "m1", "entity_level": "adset", "entity_id": "mas1", "name": "Broad VN 25-40", "status": "ACTIVE", "parent_campaign_id": "mc1", "parent_campaign_name": "Meta Lead Gen", "currency": "VND"},
    {"provider": "meta", "account_id": "m1", "entity_level": "ad", "entity_id": "mad1", "name": "Video Hook A", "status": "ACTIVE", "parent_campaign_id": "mc1", "parent_campaign_name": "Meta Lead Gen", "parent_adset_id": "mas1", "parent_adset_name": "Broad VN 25-40", "creative_id": "cr1", "ad_format": "VIDEO", "currency": "VND"},
    {"provider": "meta", "account_id": "m1", "entity_level": "ad", "entity_id": "mad2", "name": "Video Hook A Copy", "status": "ACTIVE", "parent_campaign_id": "mc1", "parent_campaign_name": "Meta Lead Gen", "parent_adset_id": "mas1", "parent_adset_name": "Broad VN 25-40", "creative_id": "cr1", "ad_format": "VIDEO", "currency": "VND"},
    {"provider": "tiktok", "account_id": "t1", "entity_level": "ad", "entity_id": "tad1", "parent_campaign_id": "tc1", "currency": "VND"},
    {"provider": "meta", "account_id": "m1", "entity_level": "creative", "entity_id": "cr1", "name": "Master Video Creative 1", "status": "ACTIVE", "ad_format": "VIDEO", "creative_title": "Learn Fast", "creative_cta": "SIGN_UP", "currency": "VND"},
]

SAMPLE_FACTS = [
    # Account-level daily (two days for Meta -> tests non-additive Reach/Frequency!)
    {"provider": "meta", "account_id": "m1", "entity_level": "account", "entity_id": "m1", "report_date": "2026-12-05", "currency": "VND", "spend": 100000, "impressions": 10000, "reach": 8000, "frequency": 1.25, "clicks": 200, "conversions": 10, "conversion_value": 500000, "extra_metrics": {"video_views_3s": 3000}},
    {"provider": "meta", "account_id": "m1", "entity_level": "account", "entity_id": "m1", "report_date": "2026-12-06", "currency": "VND", "spend": 200000, "impressions": 30000, "reach": 20000, "frequency": 1.5, "clicks": 600, "conversions": 20, "conversion_value": 700000, "extra_metrics": {"video_views_3s": 9000}},
    # Single day for TikTok with distinct account and ad reach
    {"provider": "tiktok", "account_id": "t1", "entity_level": "account", "entity_id": "t1", "report_date": "2026-12-06", "currency": "VND", "spend": 500000, "impressions": 50000, "reach": 40000, "frequency": 1.25, "clicks": 1000, "conversions": 50, "conversion_value": None, "extra_metrics": {"video_views_2s": 15000}},
    # Campaign-level daily
    {"provider": "meta", "account_id": "m1", "entity_level": "campaign", "entity_id": "mc1", "report_date": "2026-12-06", "currency": "VND", "spend": 200000, "impressions": 30000, "reach": 20000, "clicks": 600, "conversions": 20, "conversion_value": 700000, "extra_metrics": {}},
    {"provider": "tiktok", "account_id": "t1", "entity_level": "campaign", "entity_id": "tc1", "report_date": "2026-12-06", "currency": "VND", "spend": 500000, "impressions": 50000, "reach": 40000, "clicks": 1000, "conversions": 50, "conversion_value": None, "extra_metrics": {}},
    # Ad reach differs from account reach. Meta's two ads share the same creative.
    {"provider": "meta", "account_id": "m1", "entity_level": "ad", "entity_id": "mad1", "report_date": "2026-12-05", "currency": "VND", "reach": 9000},
    {"provider": "tiktok", "account_id": "t1", "entity_level": "ad", "entity_id": "tad1", "report_date": "2026-12-06", "currency": "VND", "reach": 45000},
    {"provider": "meta", "account_id": "m1", "entity_level": "ad", "entity_id": "mad1", "report_date": "2026-12-06", "currency": "VND", "spend": 120000, "impressions": 20000, "reach": 14000, "clicks": 400, "conversions": 12, "conversion_value": 480000, "thruplay": 2000, "extra_metrics": {"video_views_3s": 6000}},
    {"provider": "meta", "account_id": "m1", "entity_level": "ad", "entity_id": "mad2", "report_date": "2026-12-06", "currency": "VND", "spend": 80000, "impressions": 10000, "reach": 8000, "clicks": 200, "conversions": 8, "conversion_value": 220000, "thruplay": 1000, "extra_metrics": {"video_views_3s": 3000}},
]


def _mock_fetcher(_token, view, _select, _order=None, **filters):
    if view == "v_ad_entities":
        rows = list(SAMPLE_ENTITIES)
    elif view == "v_ad_fact_daily":
        rows = list(SAMPLE_FACTS)
    elif view == "v_ad_breakdown_daily":
        rows = []
    elif view == "v_live_sync_ledger":
        rows = []
    else:
        rows = []

    if "entity_level" in filters:
        f = filters["entity_level"]
        if f.startswith("eq."):
            lvl = f[3:]
            rows = [r for r in rows if r.get("entity_level") == lvl]
        elif f.startswith("in.("):
            lvls = set(f[4:-1].split(","))
            rows = [r for r in rows if r.get("entity_level") in lvls]
    if "provider" in filters:
        f = filters["provider"]
        if f.startswith("in.("):
            provs = set(f[4:-1].split(","))
            rows = [r for r in rows if r.get("provider") in provs]
    if "report_date" in filters:
        for cond in filters["report_date"]:
            if cond.startswith("gte."):
                rows = [r for r in rows if r["report_date"] >= cond[4:]]
            elif cond.startswith("lte."):
                rows = [r for r in rows if r["report_date"] <= cond[4:]]
    return rows


class V5ReportingTests(unittest.TestCase):
    def test_ratio_recomputation_and_daily_reach(self):
        res = query_v5_ads(
            "tok",
            "tenant-1",
            {
                "entityLevel": "account",
                "platforms": ["meta", "tiktok"],
                "dateRange": {"from": "2026-12-05", "to": "2026-12-06"},
                "compareRange": {"from": "2026-12-06", "to": "2026-12-06"},
                "groupBy": "entity",
            },
            fetcher=_mock_fetcher,
        )
        by_id = {r["entity_id"]: r for r in res["rows"]}

        # C1 sums ad-level reach across both days. Frequency is only available at the daily grain.
        meta = by_id["m1"]
        self.assertEqual(meta["spend"], 300000.0)
        self.assertEqual(meta["impressions"], 40000.0)
        self.assertEqual(meta["clicks"], 800.0)
        self.assertEqual(meta["reach"], 31000.0)
        self.assertEqual(meta["reach_daily_sum"], meta["reach"])
        self.assertIsNone(meta["frequency"])
        self.assertAlmostEqual(meta["ctr"], 800.0 / 40000.0)
        self.assertAlmostEqual(meta["roas"], 1200000.0 / 300000.0)
        self.assertAlmostEqual(meta["hook_rate"], 12000.0 / 40000.0)

        # TikTok uses ad reach. Missing conversion_value stays None.
        tiktok = by_id["t1"]
        self.assertEqual(tiktok["reach"], 45000.0)
        self.assertIsNone(tiktok["conversion_value"])
        self.assertIsNone(tiktok["roas"])

        # Overall blended totals recomputed strictly from sums
        self.assertEqual(res["totals"]["spend"], 800000.0)
        self.assertEqual(res["totals"]["impressions"], 90000.0)
        self.assertAlmostEqual(res["totals"]["ctr"], 1800.0 / 90000.0)
        self.assertEqual(res["totals"]["reach"], 76000.0)
        self.assertEqual(res["currencyBreakdown"]["VND"]["reach"], 76000.0)
        self.assertEqual(res["comparisonTotals"]["reach"], 67000.0)
        self.assertEqual(res["deltas"]["reach"]["delta"], 9000.0)
        self.assertNotIn("_reach_incomplete", meta)
        self.assertIsNone(res["totals"]["frequency"])

    def test_daily_reach_totals_ignore_entities_without_facts(self):
        def fetcher(token, view, select, order=None, **filters):
            rows = _mock_fetcher(token, view, select, order, **filters)
            if view == "v_ad_entities" and rows:
                rows.append({**SAMPLE_ENTITIES[0], "account_id": "empty", "entity_id": "empty"})
            return rows

        report = query_v5_ads(
            "tok", "tenant-1",
            {"entityLevel": "account", "dateRange": {"from": "2026-12-05", "to": "2026-12-06"}},
            fetcher=fetcher,
        )
        rows = {row["entity_id"]: row for row in report["rows"]}
        self.assertIsNone(rows["empty"]["reach"])
        self.assertEqual(report["totals"]["reach"], 76000.0)

    def test_creative_aggregation_and_video_ratios(self):
        res = query_v5_ads(
            "tok",
            "tenant-1",
            {
                "entityLevel": "creative",
                "platforms": ["meta"],
                "dateRange": {"from": "2026-12-06", "to": "2026-12-06"},
            },
            fetcher=_mock_fetcher,
        )
        self.assertEqual(len(res["rows"]), 1)
        cr = res["rows"][0]
        self.assertEqual(cr["entity_id"], "cr1")
        self.assertEqual(cr["associated_ads_count"], 2)
        self.assertEqual(cr["spend"], 200000.0)
        self.assertEqual(cr["reach"], 22000.0)
        self.assertAlmostEqual(cr["hook_rate"], 9000.0 / 30000.0)
        self.assertAlmostEqual(cr["hold_rate"], 3000.0 / 9000.0)

    def test_multi_condition_filters_and_csv_xlsx_export(self):
        res = query_v5_ads(
            "tok",
            "tenant-1",
            {
                "entityLevel": "campaign",
                "platforms": ["meta", "tiktok"],
                "dateRange": {"from": "2026-12-06", "to": "2026-12-06"},
                "filters": {
                    "logic": "AND",
                    "conditions": [
                        {"field": "spend", "operator": "gte", "value": 300000},
                        {"field": "name", "operator": "contains", "value": "TikTok"},
                    ],
                },
                "exportAll": True,
            },
            fetcher=_mock_fetcher,
        )
        self.assertEqual(len(res["rows"]), 1)
        self.assertEqual(res["rows"][0]["entity_id"], "tc1")

        csv_bytes = export_v5_csv(res, columns=["provider", "name", "spend", "clicks", "ctr"])
        csv_text = csv_bytes.decode("utf-8-sig")
        self.assertIn("TikTok Video Scale", csv_text)
        self.assertIn("TOTAL (1 rows)", csv_text)
        reach_csv = export_v5_csv(res, columns=["name", "reach_daily_sum", "reach"]).decode("utf-8-sig")
        self.assertEqual(reach_csv.splitlines()[0].count("Reach"), 1)
        self.assertIn(",45000", reach_csv)

        xlsx_bytes = export_v5_xlsx(res, columns=["provider", "name", "spend", "clicks"], report_title="Test V5 Export")
        with zipfile.ZipFile(io.BytesIO(xlsx_bytes), "r") as zf:
            names = set(zf.namelist())
            self.assertIn("[Content_Types].xml", names)
            self.assertIn("xl/workbook.xml", names)
            self.assertIn("xl/worksheets/sheet1.xml", names)
            self.assertIn("xl/worksheets/sheet2.xml", names)
            sheet1 = zf.read("xl/worksheets/sheet1.xml").decode("utf-8")
            self.assertIn("TikTok Video Scale", sheet1)
            sheet2 = zf.read("xl/worksheets/sheet2.xml").decode("utf-8")
            self.assertIn("Test V5 Export", sheet2)

    def test_coverage_report_counts_all_levels(self):
        cov = coverage_v5_report("tok", "tenant-1", fetcher=_mock_fetcher)
        by_p = {p["provider"]: p for p in cov["platforms"]}
        self.assertEqual(by_p["meta"]["accounts"], 1)
        self.assertEqual(by_p["meta"]["campaigns"], 1)
        self.assertEqual(by_p["meta"]["adsets"], 1)
        self.assertEqual(by_p["meta"]["ads"], 2)
        self.assertEqual(by_p["meta"]["creatives"], 1)
        self.assertEqual(by_p["meta"]["minDate"], "2026-12-05")
        self.assertEqual(by_p["meta"]["maxDate"], "2026-12-06")


if __name__ == "__main__":
    unittest.main()
