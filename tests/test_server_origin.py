"""Regression tests for POST Origin / CSRF enforcement in apps.web.server."""

import importlib.util
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
import json
import os
from pathlib import Path
import sys
import threading
import unittest
from unittest import mock
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parents[1]
TENANT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
OTHER_TENANT = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
CONNECTION = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa"
ATTRIBUTION_TOKEN = "test-attribution-bearer-token"


def _load_server_module():
    web_dir = str(ROOT / "apps" / "web")
    if web_dir not in sys.path:
        sys.path.insert(0, web_dir)
    spec = importlib.util.spec_from_file_location(
        "marcom_web_server",
        ROOT / "apps" / "web" / "server.py",
    )
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


class AttributionOriginEnforcementTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server_mod = _load_server_module()
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), cls.server_mod.Dashboard)
        cls.base = f"http://127.0.0.1:{cls.httpd.server_port}"
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.thread.join(timeout=5)

    def _post(self, path, body, headers=None):
        conn = HTTPConnection("127.0.0.1", self.httpd.server_port, timeout=5)
        try:
            conn.request("POST", path, body=body, headers=headers or {})
            resp = conn.getresponse()
            raw = resp.read().decode("utf-8")
            try:
                payload = json.loads(raw)
            except json.JSONDecodeError:
                payload = raw
            return resp.status, payload
        finally:
            conn.close()

    def _attribution_payload(self, tenant=TENANT):
        return json.dumps({
            "tenant": tenant,
            "connection": CONNECTION,
            "events": [
                {
                    "schemaVersion": "1.0.0",
                    "eventId": "evt-001",
                    "eventType": "touchpoint",
                    "occurredAt": "2026-12-01T08:00:00+07:00",
                    "referenceId": "ref-001",
                    "source": "fixture-crm",
                }
            ],
        }).encode("utf-8")

    def test_attribution_events_allows_server_to_server_bearer_without_origin(self):
        env = {
            "MARCOM_ATTRIBUTION_TOKEN": ATTRIBUTION_TOKEN,
            "MARCOM_ATTRIBUTION_TENANT": TENANT,
        }
        with mock.patch.dict(os.environ, env, clear=False), \
             mock.patch.object(self.server_mod, "supabase_request", return_value=1) as rpc_mock:
            status, body = self._post(
                "/attribution/events",
                self._attribution_payload(),
                headers={
                    "Authorization": "Bearer " + ATTRIBUTION_TOKEN,
                    "Content-Type": "application/json",
                },
            )
        self.assertEqual(status, 200)
        self.assertEqual(body, {"changed": 1, "tenant": TENANT, "connection": CONNECTION})
        rpc_mock.assert_called_once()
        rpc_path, rpc_token, rpc_body = rpc_mock.call_args.args
        self.assertEqual(rpc_path, "rpc/ingest_attribution_events")
        self.assertEqual(rpc_token, ATTRIBUTION_TOKEN)
        self.assertEqual(rpc_body["p_connection_id"], CONNECTION)
        self.assertEqual(len(rpc_body["p_events"]), 1)

    def test_attribution_events_rejects_missing_or_wrong_bearer_without_origin(self):
        env = {
            "MARCOM_ATTRIBUTION_TOKEN": ATTRIBUTION_TOKEN,
            "MARCOM_ATTRIBUTION_TENANT": TENANT,
        }
        with mock.patch.dict(os.environ, env, clear=False), \
             mock.patch.object(self.server_mod, "supabase_request") as rpc_mock:
            status_no_auth, body_no_auth = self._post(
                "/attribution/events",
                self._attribution_payload(),
                headers={"Content-Type": "application/json"},
            )
            status_bad_auth, body_bad_auth = self._post(
                "/attribution/events",
                self._attribution_payload(),
                headers={
                    "Authorization": "Bearer wrong-token",
                    "Content-Type": "application/json",
                },
            )
        self.assertEqual(status_no_auth, 403)
        self.assertEqual(body_no_auth, {"error": "Attribution ingestion unavailable"})
        self.assertEqual(status_bad_auth, 403)
        self.assertEqual(body_bad_auth, {"error": "Attribution ingestion unavailable"})
        rpc_mock.assert_not_called()

    def test_attribution_events_rejects_cross_origin_header(self):
        env = {
            "MARCOM_ATTRIBUTION_TOKEN": ATTRIBUTION_TOKEN,
            "MARCOM_ATTRIBUTION_TENANT": TENANT,
        }
        with mock.patch.dict(os.environ, env, clear=False), \
             mock.patch.object(self.server_mod, "supabase_request") as rpc_mock:
            status, body = self._post(
                "/attribution/events",
                self._attribution_payload(),
                headers={
                    "Authorization": "Bearer " + ATTRIBUTION_TOKEN,
                    "Origin": "http://example.invalid",
                    "Content-Type": "application/json",
                },
            )
        self.assertEqual(status, 403)
        self.assertEqual(body, {"error": "Invalid origin"})
        rpc_mock.assert_not_called()

    def test_attribution_events_rejects_wrong_tenant_without_origin(self):
        env = {
            "MARCOM_ATTRIBUTION_TOKEN": ATTRIBUTION_TOKEN,
            "MARCOM_ATTRIBUTION_TENANT": TENANT,
        }
        with mock.patch.dict(os.environ, env, clear=False), \
             mock.patch.object(self.server_mod, "supabase_request") as rpc_mock:
            status, body = self._post(
                "/attribution/events",
                self._attribution_payload(tenant=OTHER_TENANT),
                headers={
                    "Authorization": "Bearer " + ATTRIBUTION_TOKEN,
                    "Content-Type": "application/json",
                },
            )
        self.assertEqual(status, 400)
        self.assertEqual(body, {"error": "Invalid attribution event batch"})
        rpc_mock.assert_not_called()

    def test_cookie_authenticated_browser_post_routes_still_require_origin(self):
        session_id = "test-session-id"
        self.server_mod.Dashboard.sessions[session_id] = (10**12, "fake-jwt")
        try:
            routes = [
                ("/logout", b""),
                ("/login", urlencode({"token": "fake-jwt"}).encode()),
                ("/provider-fixture/sync", urlencode({"tenant": TENANT, "connection": CONNECTION}).encode()),
                ("/provider-direct-read", urlencode({"tenant": TENANT, "connection": CONNECTION, "asset": "123", "operation": "test"}).encode()),
                ("/marketing-audit", urlencode({"tenant": TENANT, "connection": CONNECTION, "account": "123"}).encode()),
                (f"/csv/preview?kind=ads&tenant={TENANT}", b"date,source,account,timezone,currency,spend\n"),
                (f"/csv/commit?kind=ads&tenant={TENANT}", b"date,source,account,timezone,currency,spend\n"),
            ]
            for path, body in routes:
                with self.subTest(path=path, case="missing_origin"):
                    status, resp = self._post(
                        path,
                        body,
                        headers={"Cookie": f"marcom_session={session_id}"},
                    )
                    self.assertEqual(status, 403)
                    self.assertEqual(resp, {"error": "Invalid origin"})
                with self.subTest(path=path, case="cross_origin"):
                    status, resp = self._post(
                        path,
                        body,
                        headers={
                            "Cookie": f"marcom_session={session_id}",
                            "Origin": "http://example.invalid",
                        },
                    )
                    self.assertEqual(status, 403)
                    self.assertEqual(resp, {"error": "Invalid origin"})
        finally:
            self.server_mod.Dashboard.sessions.pop(session_id, None)


if __name__ == "__main__":
    unittest.main()
