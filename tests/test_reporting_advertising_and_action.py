"""Tests for /reporting/advertising and /reporting/provider-action server-to-server routes."""

import json
import os
import sys
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps" / "web"))
import server  # noqa: E402

TENANT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
META_CONN = "00000000-0000-0000-0000-000000001001"
TIKTOK_CONN = "00000000-0000-0000-0000-000000001003"


class ReportingAdvertisingAndActionTest(unittest.TestCase):
    def setUp(self):
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Dashboard)
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        self.env_patch = mock.patch.dict(
            os.environ,
            {
                "MARCOM_REPORTING_TOKEN": "test-reporting-secret",
                "MARCOM_REPORTING_READ_TOKEN": "test-operator-jwt",
                "MARCOM_REPORTING_TENANT": TENANT,
                "MARCOM_PROVIDER_FIXTURE_TENANT": TENANT,
            },
            clear=False,
        )
        self.env_patch.start()

    def tearDown(self):
        self.env_patch.stop()
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join(timeout=5)

    def _request(self, method, path, body=None, headers=None):
        req_headers = dict(headers or {})
        data = None
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            req_headers.setdefault("Content-Type", "application/json")
        req = Request(f"http://127.0.0.1:{self.port}{path}", data=data, headers=req_headers, method=method)
        try:
            with urlopen(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except HTTPError as exc:
            payload = json.loads(exc.read().decode("utf-8"))
            exc.close()
            return exc.code, payload

    def test_reporting_advertising_denies_wrong_bearer_and_returns_comparison_with_null_preservation(self):
        status, _ = self._request("GET", f"/reporting/advertising?tenant={TENANT}&from=2026-12-01&to=2026-12-01")
        self.assertEqual(status, 403)

        def fake_query(token, table, columns, **filters):
            if table == "v_provider_ads_daily":
                return [
                    {
                        "report_date": "2026-12-01",
                        "provider": "meta",
                        "source_type": "provider_fixture",
                        "account_id": "123",
                        "currency": "VND",
                        "source_timezone": "Asia/Ho_Chi_Minh",
                        "spend": "100000",
                        "impressions": 10000,
                        "clicks": 250,
                        "platform_conversions": 10,
                        "platform_value": "400000",
                    },
                    {
                        "report_date": "2026-12-01",
                        "provider": "tiktok",
                        "source_type": "provider_fixture",
                        "account_id": "9001",
                        "currency": "VND",
                        "source_timezone": "Asia/Ho_Chi_Minh",
                        "spend": "50000",
                        "impressions": 5000,
                        "clicks": 100,
                        "platform_conversions": 5,
                        "platform_value": None,
                    },
                ]
            if table == "provider_evidence":
                return [
                    {
                        "provider": "meta",
                        "source_type": "provider_fixture",
                        "asset_id": "123",
                        "external_id": "camp-meta-1",
                        "source_label": "Meta Prospecting",
                        "source_status": "ACTIVE",
                        "source_updated_at": "2026-12-01T00:00:00Z",
                        "ingested_at": "2026-12-01T01:00:00Z",
                    },
                    {
                        "provider": "tiktok",
                        "source_type": "provider_fixture",
                        "asset_id": "9001",
                        "external_id": "camp-tt-1",
                        "source_label": "TikTok Launch",
                        "source_status": "ENABLE",
                        "source_updated_at": "2026-12-01T00:00:00Z",
                        "ingested_at": "2026-12-01T01:00:00Z",
                    },
                ]
            return []

        with mock.patch.object(
            server,
            "context",
            return_value=({"id": TENANT, "base_currency": "VND", "reporting_timezone": "Asia/Ho_Chi_Minh"}, "admin"),
        ), mock.patch.object(server, "query", side_effect=fake_query):
            status, body = self._request(
                "GET",
                f"/reporting/advertising?tenant={TENANT}&from=2026-12-01&to=2026-12-01",
                headers={"Authorization": "Bearer test-reporting-secret"},
            )
        self.assertEqual(status, 200)
        self.assertEqual(body["provenance"], "Provider fixture")
        self.assertEqual(body["totals"]["spend"], 150000.0)
        self.assertEqual(body["totals"]["clicks"], 350.0)
        # TikTok platform_value is None -> total platform_value and ROAS stay None (unknown, never coerced to 0)
        self.assertIsNone(body["totals"]["platform_value"])
        self.assertIsNone(body["totals"]["roas"])
        self.assertEqual([item["provider"] for item in body["platform_comparison"]], ["meta", "tiktok"])
        self.assertEqual(body["platform_comparison"][0]["roas"], 4.0)
        self.assertIsNone(body["platform_comparison"][1]["roas"])
        self.assertEqual(len(body["campaigns"]), 2)
        self.assertEqual(len(body["daily_rows"]), 2)

    def test_reporting_provider_action_executes_meta_read_and_fixture_sync(self):
        fake_conn = {
            "id": META_CONN,
            "provider": "meta",
            "status": "active",
            "expires_at": None,
            "revoked_at": None,
            "scopes": ["ads_read"],
        }
        fake_asset = {
            "connection_id": META_CONN,
            "asset_id": "123",
            "provider": "meta",
            "source_type": "provider_fixture",
            "currency": "VND",
            "source_timezone": "Asia/Ho_Chi_Minh",
            "live_read_verified_at": None,
        }
        with mock.patch.object(
            server,
            "context",
            return_value=({"id": TENANT, "base_currency": "VND", "reporting_timezone": "Asia/Ho_Chi_Minh"}, "admin"),
        ), mock.patch.object(server, "connections", return_value=[fake_conn]), mock.patch.object(
            server, "integration_assets", return_value=[fake_asset]
        ), mock.patch.object(
            server,
            "run_provider_operation",
            return_value={
                "provenance": "Provider fixture",
                "rows": [
                    {
                        "date": "2026-12-01",
                        "spend": 100000,
                        "impressions": 10000,
                        "clicks": 200,
                        "platformConversions": 5,
                        "platformValue": 300000,
                    }
                ],
            },
        ), mock.patch.object(server, "run_fixture") as mock_fixture:
            # Cross-origin rejected even with valid bearer
            status_x, _ = self._request(
                "POST",
                "/reporting/provider-action",
                body={"tenant": TENANT, "connection": META_CONN, "asset": "123", "operation": "performance"},
                headers={"Authorization": "Bearer test-reporting-secret", "Origin": "https://evil.example"},
            )
            self.assertEqual(status_x, 403)

            # Server-to-server without Origin succeeds for Meta performance read
            status, body = self._request(
                "POST",
                "/reporting/provider-action",
                body={"tenant": TENANT, "connection": META_CONN, "asset": "123", "operation": "performance"},
                headers={"Authorization": "Bearer test-reporting-secret"},
            )
            self.assertEqual(status, 200)
            self.assertEqual(body["rows"][0]["ctr"], "2.00%")
            self.assertEqual(body["rows"][0]["roas"], "3.00×")

            # Fixture sync invokes run_fixture
            sync_status, sync_body = self._request(
                "POST",
                "/reporting/provider-action",
                body={"tenant": TENANT, "connection": META_CONN, "asset": "123", "operation": "fixture_sync"},
                headers={"Authorization": "Bearer test-reporting-secret"},
            )
            self.assertEqual(sync_status, 200)
            self.assertTrue(sync_body["synced"])
            self.assertEqual(sync_body["provider"], "meta")
            mock_fixture.assert_called_once()


if __name__ == "__main__":
    unittest.main()
