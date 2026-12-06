"""Positive and negative unit + HTTP tests for official Zalo OA webhook ingestion."""

import hashlib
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
ZALO_CONN_A = str(UUID(int=0x1010))
ZALO_CONN_B = str(UUID(int=0x2010))
APP_ID_A = "360846524940903967"
APP_ID_B = "360846524940903968"
OA_ID_A = "388613280878808645"
OA_ID_B = "388613280878808646"
OA_SECRET_A = "fixture-zalo-oa-secret-a"
OA_SECRET_B = "fixture-zalo-oa-secret-b"


def sign_zalo_oa(app_id, raw_body, timestamp_raw, oa_secret_key):
    digest = hashlib.sha256(
        app_id.encode("utf-8") + raw_body + timestamp_raw.encode("utf-8") + oa_secret_key.encode("utf-8")
    ).hexdigest()
    return "mac=" + digest


def make_user_message_payload(app_id=APP_ID_A, oa_id=OA_ID_A, sender_id="246845883529197922",
                              user_id_by_app="552177279717587730", event_name="user_send_text",
                              msg_id="96d3cdf3af150460909", text="Sensitive customer PII 0901234567",
                              attachments=None, quote_msg_id=None, timestamp_ms=None):
    ts = str(int(time.time() * 1000)) if timestamp_ms is None else str(timestamp_ms)
    message = {"msg_id": msg_id}
    if text is not None:
        message["text"] = text
    if attachments is not None:
        message["attachments"] = attachments
    if quote_msg_id is not None:
        message["quote_msg_id"] = quote_msg_id
    body = {
        "app_id": app_id,
        "sender": {"id": sender_id},
        "recipient": {"id": oa_id},
        "event_name": event_name,
        "message": message,
        "timestamp": ts,
    }
    if user_id_by_app is not None:
        body["user_id_by_app"] = user_id_by_app
    return json.dumps(body, separators=(",", ":")).encode("utf-8"), ts


def make_follow_payload(app_id=APP_ID_A, oa_id=OA_ID_A, follower_id="24684588352919792",
                        user_id_by_app="552172779717587730", event_name="follow",
                        source="oa_profile", timestamp_ms=None):
    ts = str(int(time.time() * 1000)) if timestamp_ms is None else str(timestamp_ms)
    body = {
        "oa_id": oa_id,
        "follower": {"id": follower_id},
        "event_name": event_name,
        "app_id": app_id,
        "timestamp": ts,
    }
    if source is not None:
        body["source"] = source
    if user_id_by_app is not None:
        body["user_id_by_app"] = user_id_by_app
    return json.dumps(body, separators=(",", ":")).encode("utf-8"), ts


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


class ZaloOaWebhookUnitTests(unittest.TestCase):
    def setUp(self):
        self.routes = {
            (APP_ID_A, OA_ID_A): {
                "app_id": APP_ID_A,
                "oa_id": OA_ID_A,
                "tenant_id": TENANT_A,
                "connection_id": ZALO_CONN_A,
                "oa_secret_key": OA_SECRET_A,
                "ingest_token": "tok-zalo-a",
            },
            (APP_ID_B, OA_ID_B): {
                "app_id": APP_ID_B,
                "oa_id": OA_ID_B,
                "tenant_id": TENANT_B,
                "connection_id": ZALO_CONN_B,
                "oa_secret_key": OA_SECRET_B,
                "ingest_token": "tok-zalo-b",
            },
        }
        self.store = FakeAttributionStore({
            ZALO_CONN_A: {"tenant_id": TENANT_A, "token": "tok-zalo-a", "active": True},
            ZALO_CONN_B: {"tenant_id": TENANT_B, "token": "tok-zalo-b", "active": True},
        })

    def test_valid_user_message_normalizes_without_pii_and_deduplicates_replay(self):
        now_s = 1_765_000_000
        ts_ms = now_s * 1000
        raw_body, ts_raw = make_user_message_payload(
            timestamp_ms=ts_ms,
            msg_id="msg-zalo-001",
            text="Customer phone 0901234567 address 123 Le Loi",
            attachments=[{"type": "image", "payload": {"url": "https://cdn.example/private.jpg"}}],
            quote_msg_id="msg-parent-001",
        )
        sig = sign_zalo_oa(APP_ID_A, raw_body, ts_raw, OA_SECRET_A)

        first = server.ingest_zalo_oa_webhook(raw_body, sig, routes=self.routes, now=now_s, requester=self.store.request)
        self.assertEqual(first, {
            "provider": "zalo_oa",
            "tenant": TENANT_A,
            "connection": ZALO_CONN_A,
            "event_id": f"zalo_oa:{OA_ID_A}:msg-zalo-001",
            "event_type": "conversation",
            "changed": 1,
            "deduplicated": False,
        })

        replay = server.ingest_zalo_oa_webhook(raw_body, sig, routes=self.routes, now=now_s + 20, requester=self.store.request)
        self.assertEqual(replay["changed"], 0)
        self.assertTrue(replay["deduplicated"])
        self.assertEqual(len(self.store.events), 1)

        stored_event = self.store.calls[0][2][0]
        self.assertEqual(stored_event["schemaVersion"], "1.0.0")
        self.assertEqual(stored_event["eventType"], "conversation")
        self.assertEqual(stored_event["referenceId"], f"zalo_oa:{OA_ID_A}:user:246845883529197922")
        self.assertEqual(stored_event["source"], "zalo_oa_webhook")
        self.assertEqual(stored_event["payload"]["attachment_count"], 1)
        self.assertTrue(stored_event["payload"]["has_text"])
        self.assertEqual(stored_event["payload"]["quote_msg_id"], "msg-parent-001")
        # Free-form message text and attachment URLs must not be persisted.
        serialized = json.dumps(stored_event)
        self.assertNotIn("0901234567", serialized)
        self.assertNotIn("private.jpg", serialized)
        self.assertNotIn(OA_SECRET_A, serialized)

    def test_valid_follow_event_normalizes_to_lead_and_deduplicates_replay(self):
        now_s = 1_765_000_000
        ts_ms = now_s * 1000
        raw_body, ts_raw = make_follow_payload(event_name="follow", source="social_plugin", timestamp_ms=ts_ms)
        sig = sign_zalo_oa(APP_ID_A, raw_body, ts_raw, OA_SECRET_A)

        first = server.ingest_zalo_oa_webhook(raw_body, sig, routes=self.routes, now=now_s, requester=self.store.request)
        self.assertEqual(first["event_type"], "lead")
        self.assertEqual(first["event_id"], f"zalo_oa:{OA_ID_A}:follow:24684588352919792:{ts_raw}")
        self.assertEqual(first["changed"], 1)
        self.assertFalse(first["deduplicated"])

        replay = server.ingest_zalo_oa_webhook(raw_body, sig, routes=self.routes, now=now_s + 10, requester=self.store.request)
        self.assertEqual(replay["changed"], 0)
        self.assertTrue(replay["deduplicated"])

        stored_event = self.store.calls[0][2][0]
        self.assertEqual(stored_event["eventType"], "lead")
        self.assertEqual(stored_event["payload"]["source"], "social_plugin")

    def test_cross_tenant_oa_routing_isolates_routes_and_rejects_wrong_secret_or_app_id(self):
        now_s = 1_765_000_000
        ts_ms = now_s * 1000
        body_b, ts_b = make_follow_payload(app_id=APP_ID_B, oa_id=OA_ID_B, follower_id="999888777", timestamp_ms=ts_ms)
        sig_b = sign_zalo_oa(APP_ID_B, body_b, ts_b, OA_SECRET_B)
        result_b = server.ingest_zalo_oa_webhook(body_b, sig_b, routes=self.routes, now=now_s, requester=self.store.request)
        self.assertEqual(result_b["tenant"], TENANT_B)
        self.assertEqual(result_b["connection"], ZALO_CONN_B)

        # Signing tenant B payload with tenant A's OA secret must fail closed.
        wrong_secret_sig = sign_zalo_oa(APP_ID_B, body_b, ts_b, OA_SECRET_A)
        with self.assertRaises(server.AccessDenied):
            server.ingest_zalo_oa_webhook(body_b, wrong_secret_sig, routes=self.routes, now=now_s, requester=self.store.request)

        # Mismatched (app_id, oa_id) pair across tenants must fail closed.
        mixed_body, ts_m = make_follow_payload(app_id=APP_ID_A, oa_id=OA_ID_B, timestamp_ms=ts_ms)
        mixed_sig = sign_zalo_oa(APP_ID_A, mixed_body, ts_m, OA_SECRET_A)
        with self.assertRaises(server.AccessDenied):
            server.parse_zalo_oa_webhook_event(mixed_body, mixed_sig, routes=self.routes, now=now_s)

    def test_tampered_raw_body_or_malformed_signature_is_denied(self):
        now_s = 1_765_000_000
        ts_ms = now_s * 1000
        raw_body, ts_raw = make_user_message_payload(timestamp_ms=ts_ms)
        sig = sign_zalo_oa(APP_ID_A, raw_body, ts_raw, OA_SECRET_A)

        # Raw bytes changed by trailing whitespace must fail signature verification.
        with self.assertRaises(server.AccessDenied):
            server.parse_zalo_oa_webhook_event(raw_body + b" ", sig, routes=self.routes, now=now_s)
        # Missing mac= prefix must fail.
        with self.assertRaises(server.AccessDenied):
            server.parse_zalo_oa_webhook_event(raw_body, sig[4:], routes=self.routes, now=now_s)
        with self.assertRaises(server.AccessDenied):
            server.parse_zalo_oa_webhook_event(raw_body, "", routes=self.routes, now=now_s)

    def test_unmapped_oa_and_duplicate_route_config_fail_closed(self):
        now_s = 1_765_000_000
        ts_ms = now_s * 1000
        unknown_body, ts_u = make_follow_payload(app_id=APP_ID_A, oa_id="999999999", timestamp_ms=ts_ms)
        sig = sign_zalo_oa(APP_ID_A, unknown_body, ts_u, OA_SECRET_A)
        with self.assertRaises(server.AccessDenied):
            server.parse_zalo_oa_webhook_event(unknown_body, sig, routes=self.routes, now=now_s)

        prev = os.environ.get("MARCOM_ZALO_OA_WEBHOOK_ROUTES")
        try:
            os.environ["MARCOM_ZALO_OA_WEBHOOK_ROUTES"] = json.dumps([
                {"app_id": APP_ID_A, "oa_id": OA_ID_A, "tenant_id": TENANT_A,
                 "connection_id": ZALO_CONN_A, "oa_secret_key": OA_SECRET_A, "ingest_token": "tok-a"},
                {"app_id": APP_ID_A, "oa_id": OA_ID_A, "tenant_id": TENANT_B,
                 "connection_id": ZALO_CONN_B, "oa_secret_key": OA_SECRET_B, "ingest_token": "tok-b"},
            ])
            self.assertEqual(server.zalo_oa_webhook_routes(), {})
        finally:
            if prev is None:
                os.environ.pop("MARCOM_ZALO_OA_WEBHOOK_ROUTES", None)
            else:
                os.environ["MARCOM_ZALO_OA_WEBHOOK_ROUTES"] = prev

    def test_rejects_expired_window_future_skew_unsupported_events_and_control_chars(self):
        now_s = 1_765_000_000
        # 301 seconds old
        old_body, old_ts = make_user_message_payload(timestamp_ms=(now_s - 301) * 1000)
        with self.assertRaises(ValueError):
            server.parse_zalo_oa_webhook_event(old_body, sign_zalo_oa(APP_ID_A, old_body, old_ts, OA_SECRET_A),
                                               routes=self.routes, now=now_s)
        # 301 seconds in the future
        future_body, future_ts = make_user_message_payload(timestamp_ms=(now_s + 301) * 1000)
        with self.assertRaises(ValueError):
            server.parse_zalo_oa_webhook_event(future_body, sign_zalo_oa(APP_ID_A, future_body, future_ts, OA_SECRET_A),
                                               routes=self.routes, now=now_s)
        # Unsupported event (e.g. oa_send_text or user_submit_info which contains PII)
        unsupported_body, unsup_ts = make_user_message_payload(event_name="oa_send_text", timestamp_ms=now_s * 1000)
        with self.assertRaises(ValueError):
            server.parse_zalo_oa_webhook_event(unsupported_body, sign_zalo_oa(APP_ID_A, unsupported_body, unsup_ts, OA_SECRET_A),
                                               routes=self.routes, now=now_s)
        # Control characters in msg_id
        bad_msg_body, bad_ts = make_user_message_payload(msg_id="msg\n001", timestamp_ms=now_s * 1000)
        with self.assertRaises(ValueError):
            server.parse_zalo_oa_webhook_event(bad_msg_body, sign_zalo_oa(APP_ID_A, bad_msg_body, bad_ts, OA_SECRET_A),
                                               routes=self.routes, now=now_s)

    def test_conflicting_replay_with_same_msg_id_is_rejected(self):
        now_s = 1_765_000_000
        first_body, first_ts = make_user_message_payload(
            event_name="user_send_text", msg_id="msg-conflict-1", timestamp_ms=now_s * 1000
        )
        server.ingest_zalo_oa_webhook(
            first_body, sign_zalo_oa(APP_ID_A, first_body, first_ts, OA_SECRET_A),
            routes=self.routes, now=now_s, requester=self.store.request
        )
        conflict_body, conflict_ts = make_user_message_payload(
            event_name="user_send_image", msg_id="msg-conflict-1", timestamp_ms=(now_s + 5) * 1000
        )
        with self.assertRaises(HTTPError) as ctx:
            server.ingest_zalo_oa_webhook(
                conflict_body, sign_zalo_oa(APP_ID_A, conflict_body, conflict_ts, OA_SECRET_A),
                routes=self.routes, now=now_s + 5, requester=self.store.request
            )
        self.assertEqual(ctx.exception.code, 400)


class ZaloOaWebhookHttpTests(unittest.TestCase):
    def setUp(self):
        self.store = FakeAttributionStore({
            ZALO_CONN_A: {"tenant_id": TENANT_A, "token": "tok-zalo-a", "active": True},
        })
        self.orig_requester = server.supabase_request
        server.supabase_request = self.store.request
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Dashboard)
        self.port = self.httpd.server_address[1]
        self.base = f"http://127.0.0.1:{self.port}"
        self.webhook_url = f"{self.base}/webhooks/zalo-oa"
        self.orig_routes = os.environ.get("MARCOM_ZALO_OA_WEBHOOK_ROUTES")
        os.environ["MARCOM_ZALO_OA_WEBHOOK_ROUTES"] = json.dumps([{
            "app_id": APP_ID_A,
            "oa_id": OA_ID_A,
            "tenant_id": TENANT_A,
            "connection_id": ZALO_CONN_A,
            "oa_secret_key": OA_SECRET_A,
            "ingest_token": "tok-zalo-a",
        }])
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        server.supabase_request = self.orig_requester
        if self.orig_routes is None:
            os.environ.pop("MARCOM_ZALO_OA_WEBHOOK_ROUTES", None)
        else:
            os.environ["MARCOM_ZALO_OA_WEBHOOK_ROUTES"] = self.orig_routes

    def post_webhook(self, raw_body, signature=None, headers=None):
        req_headers = {"Content-Type": "application/json"}
        if signature is not None:
            req_headers["X-ZEvent-Signature"] = signature
        if headers:
            req_headers.update(headers)
        req = Request(self.webhook_url, data=raw_body, headers=req_headers, method="POST")
        try:
            with urlopen(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except HTTPError as exc:
            body = json.loads(exc.read().decode("utf-8"))
            exc.close()
            return exc.code, body

    def test_http_endpoint_accepts_signed_zalo_oa_post_without_origin_and_enforces_security_gates(self):
        now_ms = int(time.time() * 1000)
        raw_body, ts_raw = make_user_message_payload(msg_id="http-zalo-1", timestamp_ms=now_ms)
        sig = sign_zalo_oa(APP_ID_A, raw_body, ts_raw, OA_SECRET_A)

        status, body = self.post_webhook(raw_body, signature=sig)
        self.assertEqual(status, 200)
        self.assertEqual(body["provider"], "zalo_oa")
        self.assertEqual(body["event_type"], "conversation")
        self.assertEqual(body["changed"], 1)
        self.assertFalse(body["deduplicated"])
        self.assertEqual(body["tenant"], TENANT_A)
        self.assertEqual(body["connection"], ZALO_CONN_A)

        # Identical replay deduplicates idempotently.
        status, body = self.post_webhook(raw_body, signature=sig)
        self.assertEqual(status, 200)
        self.assertEqual(body["changed"], 0)
        self.assertTrue(body["deduplicated"])

        # Conflicting replay returns 409 without leaking secret.
        conflict, conflict_ts = make_user_message_payload(
            event_name="user_send_file", msg_id="http-zalo-1", timestamp_ms=now_ms
        )
        status, body = self.post_webhook(conflict, signature=sign_zalo_oa(APP_ID_A, conflict, conflict_ts, OA_SECRET_A))
        self.assertEqual(status, 409)
        self.assertNotIn(OA_SECRET_A, json.dumps(body))

        # Invalid signature returns 403 without leaking secret.
        status, body = self.post_webhook(raw_body, signature="mac=" + "0" * 64)
        self.assertEqual(status, 403)
        self.assertNotIn(OA_SECRET_A, json.dumps(body))

        # Stale timestamp returns 400.
        stale, stale_ts = make_user_message_payload(msg_id="http-zalo-old", timestamp_ms=now_ms - 600_000)
        status, body = self.post_webhook(stale, signature=sign_zalo_oa(APP_ID_A, stale, stale_ts, OA_SECRET_A))
        self.assertEqual(status, 400)

        # Revoked connection returns 403 from persistence layer.
        self.store.connections[ZALO_CONN_A]["active"] = False
        fresh, fresh_ts = make_user_message_payload(msg_id="http-zalo-revoked", timestamp_ms=now_ms)
        status, body = self.post_webhook(fresh, signature=sign_zalo_oa(APP_ID_A, fresh, fresh_ts, OA_SECRET_A))
        self.assertEqual(status, 403)

        # Existing browser-authenticated POST routes still enforce Origin header.
        req = Request(self.base + "/logout", data=b"", method="POST")
        with self.assertRaises(HTTPError) as ctx:
            urlopen(req, timeout=5)
        self.assertEqual(ctx.exception.code, 403)


if __name__ == "__main__":
    unittest.main()
