"""Positive and negative unit + HTTP tests for Shopee webhook ingestion."""

import hashlib
import hmac
import json
import os
import sys
import threading
import time
import unittest
from http.server import ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import UUID

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps" / "web"))
import server


TENANT_A = str(UUID(int=0xAAAA))
TENANT_B = str(UUID(int=0xBBBB))
SHOPEE_CONN_A = str(UUID(int=0x1004))
SHOPEE_CONN_B = str(UUID(int=0x2004))
PARTNER_KEY_A = "fixture-shopee-partner-key-a"
PARTNER_KEY_B = "fixture-shopee-partner-key-b"
CALLBACK_URL = "https://marcom.internal.test/webhooks/shopee"


def sign_shopee(callback_url, raw_body, partner_key):
    return hmac.new(
        partner_key.encode("utf-8"),
        callback_url.encode("utf-8") + b"|" + raw_body,
        hashlib.sha256,
    ).hexdigest()


def make_order_payload(shop_id=10, ordersn="261206ORDER001", status="READY_TO_SHIP",
                       timestamp=None, update_time=None, code=3, msg_id=None, extra=None):
    now = int(time.time()) if timestamp is None else timestamp
    body = {
        "shop_id": shop_id,
        "code": code,
        "timestamp": now,
        "data": {
            "ordersn": ordersn,
            "status": status,
            "update_time": now if update_time is None else update_time,
        },
    }
    if msg_id is not None:
        body["msg_id"] = msg_id
    if extra:
        body.update(extra)
    return json.dumps(body, separators=(",", ":")).encode("utf-8")


class FakeAttributionStore:
    """In-memory equivalent of public.ingest_attribution_events replay/conflict semantics."""

    def __init__(self, connections):
        self.connections = connections
        self.events = {}
        self.calls = []

    def request(self, path, token, payload=None):
        assert path == "rpc/ingest_attribution_events"
        conn_id = payload["p_connection_id"]
        conn = self.connections.get(conn_id)
        if not conn or conn["token"] != token or not conn["active"]:
            raise HTTPError(path, 403, "Forbidden", {}, BytesIO(b""))
        tenant_id = conn["tenant_id"]
        self.calls.append((tenant_id, conn_id, payload["p_events"]))
        changed = 0
        for event in payload["p_events"]:
            key = (tenant_id, conn_id, event["eventId"])
            existing = self.events.get(key)
            if existing is not None:
                if existing != event["payload"]:
                    raise HTTPError(path, 400, "Conflicting replay", {}, BytesIO(b""))
                continue
            self.events[key] = event["payload"]
            changed += 1
        return changed


class ShopeeWebhookUnitTests(unittest.TestCase):
    def setUp(self):
        self.routes = {
            10: {
                "shop_id": 10,
                "tenant_id": TENANT_A,
                "connection_id": SHOPEE_CONN_A,
                "partner_key": PARTNER_KEY_A,
                "callback_url": CALLBACK_URL,
                "ingest_token": "tok-a",
            },
            20: {
                "shop_id": 20,
                "tenant_id": TENANT_B,
                "connection_id": SHOPEE_CONN_B,
                "partner_key": PARTNER_KEY_B,
                "callback_url": CALLBACK_URL,
                "ingest_token": "tok-b",
            },
        }
        self.store = FakeAttributionStore({
            SHOPEE_CONN_A: {"tenant_id": TENANT_A, "token": "tok-a", "active": True},
            SHOPEE_CONN_B: {"tenant_id": TENANT_B, "token": "tok-b", "active": True},
        })

    def test_valid_order_webhook_maps_tenant_verifies_raw_signature_and_deduplicates_replay(self):
        now = 1_765_000_000
        raw_body = make_order_payload(shop_id=10, ordersn="order-001", status="READY_TO_SHIP",
                                      timestamp=now, update_time=now - 5, msg_id="msg-001")
        signature = sign_shopee(CALLBACK_URL, raw_body, PARTNER_KEY_A)

        first = server.ingest_shopee_webhook(raw_body, signature, routes=self.routes, now=now, requester=self.store.request)
        self.assertEqual(first, {
            "provider": "shopee",
            "tenant": TENANT_A,
            "connection": SHOPEE_CONN_A,
            "event_id": "shopee:msg-001",
            "changed": 1,
            "deduplicated": False,
        })
        # Identical replay within the replay window succeeds with changed=0 and deduplicated=True.
        replay = server.ingest_shopee_webhook(raw_body, signature, routes=self.routes, now=now + 30, requester=self.store.request)
        self.assertEqual(replay["changed"], 0)
        self.assertTrue(replay["deduplicated"])
        self.assertEqual(len(self.store.events), 1)
        stored_event = self.store.calls[0][2][0]
        self.assertEqual(stored_event["schemaVersion"], "1.0.0")
        self.assertEqual(stored_event["eventType"], "order")
        self.assertEqual(stored_event["referenceId"], "order-001")
        self.assertEqual(stored_event["orderReference"], "order-001")
        self.assertEqual(stored_event["source"], "shopee_webhook")
        self.assertEqual(stored_event["payload"]["shop_id"], 10)
        self.assertEqual(stored_event["payload"]["status"], "READY_TO_SHIP")

    def test_cross_tenant_shop_mapping_isolates_routes_and_rejects_wrong_partner_key(self):
        now = 1_765_000_000
        body_b = make_order_payload(shop_id=20, ordersn="order-b-1", status="COMPLETED", timestamp=now)
        sig_b = sign_shopee(CALLBACK_URL, body_b, PARTNER_KEY_B)
        result_b = server.ingest_shopee_webhook(body_b, sig_b, routes=self.routes, now=now, requester=self.store.request)
        self.assertEqual(result_b["tenant"], TENANT_B)
        self.assertEqual(result_b["connection"], SHOPEE_CONN_B)

        # Signing shop 20's payload with tenant A's partner key must be denied.
        wrong_sig = sign_shopee(CALLBACK_URL, body_b, PARTNER_KEY_A)
        with self.assertRaises(server.AccessDenied):
            server.ingest_shopee_webhook(body_b, wrong_sig, routes=self.routes, now=now, requester=self.store.request)

    def test_tampered_raw_body_or_missing_signature_is_denied(self):
        now = 1_765_000_000
        raw_body = make_order_payload(shop_id=10, ordersn="order-001", timestamp=now)
        signature = sign_shopee(CALLBACK_URL, raw_body, PARTNER_KEY_A)
        # Adding whitespace changes raw bytes even though parsed JSON is identical.
        tampered_body = raw_body + b" "
        with self.assertRaises(server.AccessDenied):
            server.parse_shopee_webhook_event(tampered_body, signature, routes=self.routes, now=now)
        with self.assertRaises(server.AccessDenied):
            server.parse_shopee_webhook_event(raw_body, "", routes=self.routes, now=now)
        with self.assertRaises(server.AccessDenied):
            server.parse_shopee_webhook_event(raw_body, "not-a-hex-signature", routes=self.routes, now=now)

    def test_unmapped_shop_and_duplicate_route_config_fail_closed(self):
        now = 1_765_000_000
        raw_body = make_order_payload(shop_id=999, ordersn="order-unknown", timestamp=now)
        sig = sign_shopee(CALLBACK_URL, raw_body, PARTNER_KEY_A)
        with self.assertRaises(server.AccessDenied):
            server.parse_shopee_webhook_event(raw_body, sig, routes=self.routes, now=now)

        # Duplicate shop_id across two tenants in MARCOM_SHOPEE_WEBHOOK_ROUTES must fail closed.
        prev = os.environ.get("MARCOM_SHOPEE_WEBHOOK_ROUTES")
        try:
            os.environ["MARCOM_SHOPEE_WEBHOOK_ROUTES"] = json.dumps([
                {"shop_id": 10, "tenant_id": TENANT_A, "connection_id": SHOPEE_CONN_A,
                 "partner_key": PARTNER_KEY_A, "callback_url": CALLBACK_URL, "ingest_token": "tok-a"},
                {"shop_id": 10, "tenant_id": TENANT_B, "connection_id": SHOPEE_CONN_B,
                 "partner_key": PARTNER_KEY_B, "callback_url": CALLBACK_URL, "ingest_token": "tok-b"},
            ])
            self.assertEqual(server.shopee_webhook_routes(), {})
        finally:
            if prev is None:
                os.environ.pop("MARCOM_SHOPEE_WEBHOOK_ROUTES", None)
            else:
                os.environ["MARCOM_SHOPEE_WEBHOOK_ROUTES"] = prev

    def test_rejects_expired_replay_window_future_skew_and_unsupported_codes(self):
        now = 1_765_000_000
        # Too old (301s ago)
        old_body = make_order_payload(shop_id=10, timestamp=now - 301)
        with self.assertRaises(ValueError):
            server.parse_shopee_webhook_event(old_body, sign_shopee(CALLBACK_URL, old_body, PARTNER_KEY_A),
                                              routes=self.routes, now=now)
        # Too far in the future (301s ahead)
        future_body = make_order_payload(shop_id=10, timestamp=now + 301)
        with self.assertRaises(ValueError):
            server.parse_shopee_webhook_event(future_body, sign_shopee(CALLBACK_URL, future_body, PARTNER_KEY_A),
                                              routes=self.routes, now=now)
        # Unsupported Shopee push code (e.g. code=0 test push or code=99)
        unsupported = make_order_payload(shop_id=10, timestamp=now, code=99)
        with self.assertRaises(ValueError):
            server.parse_shopee_webhook_event(unsupported, sign_shopee(CALLBACK_URL, unsupported, PARTNER_KEY_A),
                                              routes=self.routes, now=now)
        # Control characters in ordersn or msg_id are rejected
        bad_order = make_order_payload(shop_id=10, ordersn="order\n001", timestamp=now)
        with self.assertRaises(ValueError):
            server.parse_shopee_webhook_event(bad_order, sign_shopee(CALLBACK_URL, bad_order, PARTNER_KEY_A),
                                              routes=self.routes, now=now)
        # Missing msg_id produces deterministic composite event_id that deduplicates cleanly
        no_msg = make_order_payload(shop_id=10, ordersn="order-002", status="PROCESSED",
                                    timestamp=now, update_time=now - 10)
        sig_no_msg = sign_shopee(CALLBACK_URL, no_msg, PARTNER_KEY_A)
        first = server.ingest_shopee_webhook(no_msg, sig_no_msg, routes=self.routes, now=now, requester=self.store.request)
        second = server.ingest_shopee_webhook(no_msg, sig_no_msg, routes=self.routes, now=now + 5, requester=self.store.request)
        self.assertEqual(first["event_id"], f"shopee:10:order_status:order-002:PROCESSED:{now - 10}")
        self.assertEqual(first["changed"], 1)
        self.assertEqual(second["changed"], 0)
        self.assertTrue(second["deduplicated"])

    def test_conflicting_replay_with_same_msg_id_is_rejected(self):
        now = 1_765_000_000
        first_body = make_order_payload(shop_id=10, ordersn="order-001", status="READY_TO_SHIP",
                                        timestamp=now, msg_id="msg-conflict")
        server.ingest_shopee_webhook(first_body, sign_shopee(CALLBACK_URL, first_body, PARTNER_KEY_A),
                                     routes=self.routes, now=now, requester=self.store.request)
        conflict_body = make_order_payload(shop_id=10, ordersn="order-001", status="CANCELLED",
                                           timestamp=now + 10, msg_id="msg-conflict")
        with self.assertRaises(HTTPError) as ctx:
            server.ingest_shopee_webhook(conflict_body, sign_shopee(CALLBACK_URL, conflict_body, PARTNER_KEY_A),
                                         routes=self.routes, now=now + 10, requester=self.store.request)
        self.assertEqual(ctx.exception.code, 400)


class ShopeeWebhookHttpTests(unittest.TestCase):
    def setUp(self):
        self.store = FakeAttributionStore({
            SHOPEE_CONN_A: {"tenant_id": TENANT_A, "token": "tok-a", "active": True},
        })
        self.orig_requester = server.supabase_request
        server.supabase_request = self.store.request
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Dashboard)
        self.port = self.httpd.server_address[1]
        self.base = f"http://127.0.0.1:{self.port}"
        self.callback_url = f"{self.base}/webhooks/shopee"
        self.orig_routes = os.environ.get("MARCOM_SHOPEE_WEBHOOK_ROUTES")
        os.environ["MARCOM_SHOPEE_WEBHOOK_ROUTES"] = json.dumps([{
            "shop_id": 10,
            "tenant_id": TENANT_A,
            "connection_id": SHOPEE_CONN_A,
            "partner_key": PARTNER_KEY_A,
            "callback_url": self.callback_url,
            "ingest_token": "tok-a",
        }])
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        server.supabase_request = self.orig_requester
        if self.orig_routes is None:
            os.environ.pop("MARCOM_SHOPEE_WEBHOOK_ROUTES", None)
        else:
            os.environ["MARCOM_SHOPEE_WEBHOOK_ROUTES"] = self.orig_routes

    def post_webhook(self, raw_body, signature=None, headers=None):
        req_headers = {"Content-Type": "application/json"}
        if signature is not None:
            req_headers["Authorization"] = signature
        if headers:
            req_headers.update(headers)
        req = Request(self.callback_url, data=raw_body, headers=req_headers, method="POST")
        try:
            with urlopen(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except HTTPError as exc:
            body = json.loads(exc.read().decode("utf-8"))
            exc.close()
            return exc.code, body

    def test_http_endpoint_accepts_signed_provider_post_without_origin_and_enforces_security_gates(self):
        now = int(time.time())
        raw_body = make_order_payload(shop_id=10, ordersn="order-http-1", status="READY_TO_SHIP",
                                      timestamp=now, msg_id="http-msg-1")
        sig = sign_shopee(self.callback_url, raw_body, PARTNER_KEY_A)

        # Provider POST has no browser Origin header and succeeds with valid HMAC.
        status, body = self.post_webhook(raw_body, signature=sig)
        self.assertEqual(status, 200)
        self.assertEqual(body["changed"], 1)
        self.assertFalse(body["deduplicated"])
        self.assertEqual(body["tenant"], TENANT_A)
        self.assertEqual(body["connection"], SHOPEE_CONN_A)

        # Replay of identical webhook is deduplicated idempotently.
        status, body = self.post_webhook(raw_body, signature=sig)
        self.assertEqual(status, 200)
        self.assertEqual(body["changed"], 0)
        self.assertTrue(body["deduplicated"])

        # Conflicting replay with same msg_id returns 409 without leaking secret/DB details.
        conflict = make_order_payload(shop_id=10, ordersn="order-http-1", status="CANCELLED",
                                      timestamp=now, msg_id="http-msg-1")
        status, body = self.post_webhook(conflict, signature=sign_shopee(self.callback_url, conflict, PARTNER_KEY_A))
        self.assertEqual(status, 409)
        self.assertNotIn(PARTNER_KEY_A, json.dumps(body))

        # Invalid signature returns 403.
        status, body = self.post_webhook(raw_body, signature="0" * 64)
        self.assertEqual(status, 403)
        self.assertNotIn(PARTNER_KEY_A, json.dumps(body))

        # Stale timestamp returns 400.
        stale = make_order_payload(shop_id=10, ordersn="order-old", timestamp=now - 600)
        status, body = self.post_webhook(stale, signature=sign_shopee(self.callback_url, stale, PARTNER_KEY_A))
        self.assertEqual(status, 400)

        # Revoked connection returns 403 from persistence layer.
        self.store.connections[SHOPEE_CONN_A]["active"] = False
        fresh = make_order_payload(shop_id=10, ordersn="order-revoked", timestamp=now, msg_id="http-msg-revoked")
        status, body = self.post_webhook(fresh, signature=sign_shopee(self.callback_url, fresh, PARTNER_KEY_A))
        self.assertEqual(status, 403)

        # Existing browser-authenticated POST routes still enforce Origin header.
        req = Request(self.base + "/logout", data=b"", method="POST")
        with self.assertRaises(HTTPError) as ctx:
            urlopen(req, timeout=5)
        self.assertEqual(ctx.exception.code, 403)


if __name__ == "__main__":
    unittest.main()
