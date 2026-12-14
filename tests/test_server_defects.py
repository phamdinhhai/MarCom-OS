"""Focused regression tests for apps/web/server.py and provider operation error propagation."""

import csv
from decimal import Decimal
import io
from http.server import ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from uuid import UUID

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps" / "web"))

import provider_operations  # noqa: E402
import server  # noqa: E402


TENANT = str(UUID(int=0x2001))
CONNECTION = str(UUID(int=0x2002))


def start_server():
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Dashboard)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, f"http://127.0.0.1:{httpd.server_port}"


def request_json(url, method="GET", headers=None, body=None):
    req = Request(url, data=body, headers=headers or {}, method=method)
    try:
        with urlopen(req, timeout=5) as resp:
            return resp.status, json.loads(resp.read().decode())
    except HTTPError as exc:
        with exc:
            return exc.code, json.loads(exc.read().decode())


class V81ScopedAdsBridgeTests(unittest.TestCase):
    def setUp(self):
        self.httpd, self.base = start_server()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)
        env = patch.dict(os.environ, {
            "MARCOM_REPORTING_TOKEN": "rep-token",
            "MARCOM_REPORTING_READ_TOKEN": "read-token",
            "MARCOM_REPORTING_TENANT": TENANT,
        })
        env.start()
        self.addCleanup(env.stop)
        self.headers = {"Authorization": "Bearer rep-token", "Content-Type": "application/json"}
        self.payload = {
            "tenant": TENANT,
            "dateRange": {"from": "2026-12-01", "to": "2026-12-02"},
            "compareRange": {"from": "2026-11-29", "to": "2026-11-30"},
            "entityLevel": "ad",
            "reportScope": {"scope": "marketing", "groupBy": ["marketer"], "selection": {"marketer": "fixture"}},
            "columns": ["name", "spend", "cost_per_c3"],
        }

    def test_scoped_query_and_export_share_membership_and_hide_unallocated_cost(self):
        ad_key = "meta|account|ad"
        performance = {
            "detailScope": {"adKeys": [ad_key], "unlinked": {}},
            "detailRows": {ad_key: {"c3": 3, "cost_per_c3": None}},
            "snapshot": "fixture-snapshot",
            "spendBasis": None,
        }

        def fake_ads(token, tenant, payload, *, ad_membership, prepare_rows):
            self.assertEqual((token, tenant), ("read-token", TENANT))
            self.assertEqual(ad_membership, {ad_key})
            self.assertIsNone(payload["compareRange"])
            report = {
                "groupBy": "entity", "entityLevel": "ad", "dateRange": payload["dateRange"],
                "rows": [{"provider": "meta", "account_id": "account", "entity_id": "ad", "name": "Fixture ad", "spend": 50}],
                "totals": {"spend": 50}, "timeSeries": [{"spend": 50}], "currencyBreakdown": {"VND": {"spend": 50}},
            }
            prepare_rows(report)
            return report

        body = json.dumps(self.payload).encode()
        with patch.object(server, "query_v6_bi", return_value=performance) as bi, \
             patch.object(server, "query_v5_ads", side_effect=fake_ads) as ads:
            status, report = request_json(f"{self.base}/reporting/v5/query", "POST", self.headers, body)
            self.assertEqual(status, 200)
            self.assertEqual(report["reportDetail"], {"unlinked": {}, "snapshot": "fixture-snapshot", "allocatedCost": False})
            self.assertEqual(report["rows"][0]["c3"], 3)
            self.assertIsNone(report["rows"][0]["cost_per_c3"])
            for row in (report["rows"][0], report["totals"], report["timeSeries"][0], report["currencyBreakdown"]["VND"]):
                self.assertIsNone(row["spend"])
            req = Request(f"{self.base}/reporting/v5/export", data=body, headers=self.headers, method="POST")
            with urlopen(req, timeout=5) as response:
                self.assertEqual(response.status, 200)
                self.assertEqual(response.headers.get_content_type(), "text/csv")
                rows = list(csv.reader(io.StringIO(response.read().decode("utf-8-sig"))))
            self.assertEqual(rows[1], ["Fixture ad", "", ""])
            self.assertTrue(ads.call_args.args[2]["exportAll"])
            self.assertEqual(bi.call_count, 2)
            for call in bi.call_args_list:
                token, tenant, params = call.args
                self.assertEqual((token, tenant), ("read-token", TENANT))
                self.assertEqual(params["view"], "performance")
                self.assertEqual(params["detailLevel"], "ad")
                self.assertEqual(params["detailSelection"], self.payload["reportScope"]["selection"])

    def test_other_tenant_never_reaches_reporting_engines(self):
        body = json.dumps({**self.payload, "tenant": str(UUID(int=0x3001))}).encode()
        with patch.object(server, "query_ads_workspace") as workspace:
            for suffix in ("query", "export"):
                with self.subTest(suffix=suffix):
                    status, _ = request_json(f"{self.base}/reporting/v5/{suffix}", "POST", self.headers, body)
                    self.assertEqual(status, 403)
            workspace.assert_not_called()


class ReportingSummarySpendAggregationTests(unittest.TestCase):
    def test_none_followed_by_numeric_preserves_unknown_without_crashing(self):
        org = {"id": TENANT, "name": "Test Org", "base_currency": "VND", "reporting_timezone": "Asia/Ho_Chi_Minh"}

        def fake_query(token, table, columns, **filters):
            if table == "v_marketing_overview":
                return [{"report_date": "2026-12-01", "spend": Decimal("100"), "net_revenue": Decimal("400"),
                         "gross_sales": Decimal("450"), "mer": Decimal("4"), "contribution_profit": Decimal("50"),
                         "paid_orders": 1, "orders_with_known_refunds": 1, "orders_with_known_costs": 1,
                         "ads_rows_unaligned": 0, "oldest_ads_ingested_at": None, "oldest_sales_ingested_at": None}]
            if table == "v_provider_ads_summary":
                return [
                    {"provider": "meta", "source_type": "live", "spend": None},
                    {"provider": "meta", "source_type": "live", "spend": Decimal("250.5")},
                    {"provider": "google", "source_type": "live", "spend": Decimal("100")},
                    {"provider": "google", "source_type": "live", "spend": None},
                    {"provider": "tiktok", "source_type": "live", "spend": Decimal("40")},
                    {"provider": "tiktok", "source_type": "live", "spend": Decimal("60")},
                ]
            if table == "v_dashboard_orders":
                return []
            return []

        with patch.object(server, "context", return_value=(org, "operator")), \
             patch.object(server, "query", side_effect=fake_query), \
             patch.object(server, "query_batch", return_value=[]), \
             patch.object(server, "connections", return_value=[]):
            result = server.reporting_summary("tok", TENANT, "2026-12-01", "2026-12-01", compare=False)

        breakdown = {row["channel"]: row["value"] for row in result["spend_breakdown"]}
        self.assertIsNone(breakdown["Meta Ads · Verified live"])
        self.assertIsNone(breakdown["Google Ads · Verified live"])
        self.assertEqual(breakdown["TikTok Ads · Verified live"], 100.0)


class DateParamValidationTests(unittest.TestCase):
    def setUp(self):
        self.httpd, self.base = start_server()
        self.env_patch = patch.dict(os.environ, {
            "MARCOM_REPORTING_TOKEN": "rep-token",
            "MARCOM_REPORTING_TENANT": TENANT,
        })
        self.env_patch.start()
        self.session_id = "test-session-id"
        server.Dashboard.sessions[self.session_id] = (time.time() + 300, "user-jwt")

    def tearDown(self):
        server.Dashboard.sessions.pop(self.session_id, None)
        self.env_patch.stop()
        self.httpd.shutdown()
        self.httpd.server_close()

    def test_reporting_routes_reject_empty_dates_but_keep_omitted_fixture_default(self):
        headers = {"Authorization": "Bearer rep-token"}
        with patch.object(server, "reporting_summary", return_value={"ok": True}) as summary_mock:
            status, body = request_json(f"{self.base}/reporting/summary?tenant={TENANT}&from=&to=2026-12-01", headers=headers)
            self.assertEqual(status, 400)
            self.assertIn("error", body)
            summary_mock.assert_not_called()

            status, body = request_json(f"{self.base}/reporting/summary?tenant={TENANT}&from=2026-12-01&to=", headers=headers)
            self.assertEqual(status, 400)
            summary_mock.assert_not_called()

            status, body = request_json(f"{self.base}/reporting/summary?tenant={TENANT}", headers=headers)
            self.assertEqual(status, 200)
            summary_mock.assert_called_once_with("rep-token", TENANT, server.DAY, server.DAY, False)

        with patch.object(server, "commerce_report", return_value={"ok": True}) as commerce_mock:
            status, _ = request_json(f"{self.base}/reporting/commerce?tenant={TENANT}&from=", headers=headers)
            self.assertEqual(status, 400)
            commerce_mock.assert_not_called()

            status, _ = request_json(f"{self.base}/reporting/commerce?tenant={TENANT}", headers=headers)
            self.assertEqual(status, 200)
            commerce_mock.assert_called_once_with("rep-token", TENANT, server.DAY, server.DAY)

        with patch.object(server, "audit_result", return_value={"status": "evaluated"}) as audit_mock:
            status, _ = request_json(
                f"{self.base}/reporting/audit?tenant={TENANT}&connection={CONNECTION}&account=123&day=",
                headers=headers,
            )
            self.assertEqual(status, 400)
            audit_mock.assert_not_called()

            status, _ = request_json(
                f"{self.base}/reporting/audit?tenant={TENANT}&connection={CONNECTION}&account=123",
                headers=headers,
            )
            self.assertEqual(status, 200)
            audit_mock.assert_called_once_with("rep-token", TENANT, CONNECTION, "123", server.DAY)

    def test_provider_direct_read_live_rejects_missing_or_empty_day_while_fixture_keeps_default(self):
        org = {"id": TENANT, "name": "Org", "base_currency": "VND", "reporting_timezone": "Asia/Ho_Chi_Minh"}
        conn = {"id": CONNECTION, "provider": "meta", "status": "active", "scopes": ["ads_read"],
                "csv_is_fixture": False, "expires_at": None, "revoked_at": None}
        live_asset = {"connection_id": CONNECTION, "provider": "meta", "asset_id": "123",
                      "currency": "VND", "source_timezone": "Asia/Ho_Chi_Minh",
                      "source_type": "live", "live_read_verified_at": "2026-12-01T00:00:00Z"}
        fixture_asset = dict(live_asset, source_type="provider_fixture", live_read_verified_at=None)
        headers = {"Origin": self.base, "Cookie": f"marcom_session={self.session_id}"}

        for payload in (
            dict(tenant=TENANT, connection=CONNECTION, asset="123", operation="performance"),
            dict(tenant=TENANT, connection=CONNECTION, asset="123", operation="performance", day=""),
        ):
            with patch.object(server, "context", return_value=(org, "operator")), \
                 patch.object(server, "connections", return_value=[conn]), \
                 patch.object(server, "integration_assets", return_value=[live_asset]), \
                 patch.object(server, "available", return_value=["performance"]), \
                 patch.object(server, "run_provider_operation") as run_mock:
                status, body = request_json(
                    f"{self.base}/provider-direct-read", method="POST",
                    headers=headers, body=urlencode(payload).encode(),
                )
                self.assertEqual(status, 400)
                self.assertEqual(body["error"], "Invalid direct read request")
                run_mock.assert_not_called()

        with patch.object(server, "context", return_value=(org, "operator")), \
             patch.object(server, "connections", return_value=[conn]), \
             patch.object(server, "integration_assets", return_value=[fixture_asset]), \
             patch.object(server, "available", return_value=["test"]), \
             patch.object(server, "run_provider_operation", return_value={"health": "Reachable", "rows": []}) as run_mock:
            status, body = request_json(
                f"{self.base}/provider-direct-read", method="POST", headers=headers,
                body=urlencode(dict(tenant=TENANT, connection=CONNECTION, asset="123", operation="test", day="")).encode(),
            )
            self.assertEqual(status, 200)
            self.assertEqual(body["health"], "Reachable")
            self.assertEqual(run_mock.call_args.args[2], server.DAY)

    def test_marketing_audit_rejects_empty_date_values(self):
        headers = {"Origin": self.base, "Cookie": f"marcom_session={self.session_id}"}
        org = {"id": TENANT, "name": "Org", "base_currency": "VND", "reporting_timezone": "Asia/Ho_Chi_Minh"}
        with patch.object(server, "context", return_value=(org, "operator")):
            status, _ = request_json(
                f"{self.base}/marketing-audit", method="POST", headers=headers,
                body=urlencode(dict(tenant=TENANT, connection=CONNECTION, account="123", day="")).encode(),
            )
            self.assertEqual(status, 400)


class ProviderErrorPropagationTests(unittest.TestCase):
    def setUp(self):
        self.httpd, self.base = start_server()
        self.session_id = "err-session-id"
        server.Dashboard.sessions[self.session_id] = (time.time() + 300, "user-jwt")

    def tearDown(self):
        server.Dashboard.sessions.pop(self.session_id, None)
        self.httpd.shutdown()
        self.httpd.server_close()

    def test_provider_operations_run_propagates_bounded_category_and_hides_raw_stderr(self):
        asset = {"tenant_id": TENANT, "connection_id": CONNECTION, "provider": "meta", "asset_id": "123",
                 "currency": "VND", "source_timezone": "Asia/Ho_Chi_Minh", "source_type": "provider_fixture"}

        fake_rate_limit = subprocess.CompletedProcess(
            args=["node"], returncode=1, stdout="", stderr=json.dumps({"category": "rate_limit", "secret": "never-expose"}),
        )
        with patch.object(provider_operations.subprocess, "run", return_value=fake_rate_limit):
            with self.assertRaises(RuntimeError) as ctx:
                provider_operations.run(asset, "test", "2026-12-01", "", "k1")
        self.assertEqual(str(ctx.exception), "Provider operation failed (rate_limit)")
        self.assertNotIn("never-expose", str(ctx.exception))

        fake_unknown = subprocess.CompletedProcess(
            args=["node"], returncode=1, stdout="", stderr="raw stack trace with token=abc123",
        )
        with patch.object(provider_operations.subprocess, "run", return_value=fake_unknown):
            with self.assertRaises(RuntimeError) as ctx:
                provider_operations.run(asset, "test", "2026-12-01", "", "k2")
        self.assertEqual(str(ctx.exception), "Provider operation failed")
        self.assertNotIn("abc123", str(ctx.exception))

    def test_provider_direct_read_returns_bounded_error_category_and_redacts_unlisted_errors(self):
        org = {"id": TENANT, "name": "Org", "base_currency": "VND", "reporting_timezone": "Asia/Ho_Chi_Minh"}
        conn = {"id": CONNECTION, "provider": "meta", "status": "active", "scopes": ["ads_read"],
                "csv_is_fixture": False, "expires_at": None, "revoked_at": None}
        asset = {"connection_id": CONNECTION, "provider": "meta", "asset_id": "123",
                 "currency": "VND", "source_timezone": "Asia/Ho_Chi_Minh",
                 "source_type": "provider_fixture", "live_read_verified_at": None}
        headers = {"Origin": self.base, "Cookie": f"marcom_session={self.session_id}"}
        payload = urlencode(dict(tenant=TENANT, connection=CONNECTION, asset="123", operation="test")).encode()

        with patch.object(server, "context", return_value=(org, "operator")), \
             patch.object(server, "connections", return_value=[conn]), \
             patch.object(server, "integration_assets", return_value=[asset]), \
             patch.object(server, "available", return_value=["test"]), \
             patch.object(server, "run_provider_operation", side_effect=RuntimeError("Provider operation failed (rate_limit)")):
            status, body = request_json(f"{self.base}/provider-direct-read", method="POST", headers=headers, body=payload)
        self.assertEqual(status, 502)
        self.assertEqual(body["error"], "Provider operation failed (rate_limit)")

        with patch.object(server, "context", return_value=(org, "operator")), \
             patch.object(server, "connections", return_value=[conn]), \
             patch.object(server, "integration_assets", return_value=[asset]), \
             patch.object(server, "available", return_value=["test"]), \
             patch.object(server, "run_provider_operation", side_effect=RuntimeError("internal secret=xyz")):
            status, body = request_json(f"{self.base}/provider-direct-read", method="POST", headers=headers, body=payload)
        self.assertEqual(status, 502)
        self.assertEqual(body["error"], "Provider read or sync failed")


if __name__ == "__main__":
    unittest.main()
