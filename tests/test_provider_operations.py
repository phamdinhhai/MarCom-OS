"""Unit tests for server-owned pilot profile validation and non-secret diagnostics."""

import json
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps" / "web"))

import provider_operations as po  # noqa: E402
import server as web_server  # noqa: E402


def base_asset(provider="meta", asset_id="123"):
    return {
        "tenant_id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        "connection_id": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        "asset_id": asset_id,
        "provider": provider,
        "currency": "VND",
        "source_timezone": "Asia/Ho_Chi_Minh",
        "source_type": "live",
        "live_read_verified_at": None,
    }


def make_profile(asset, credentials, operations=None):
    return {
        "tenant_id": asset["tenant_id"],
        "connection_id": asset["connection_id"],
        "asset_id": asset["asset_id"],
        "provider": asset["provider"],
        "currency": asset["currency"],
        "source_timezone": asset["source_timezone"],
        "operations": ["test"] if operations is None else operations,
        "credentials": credentials,
    }


class ProviderProfileValidationTest(unittest.TestCase):
    def test_valid_profiles_for_all_six_providers(self):
        cases = [
            ("meta", "123", {"accessToken": "tok-meta"}),
            ("tiktok", "1001", {"appId": "app-1", "secret": "sec-1", "accessToken": "tok-tt", "sandbox": True}),
            (
                "google",
                "1234567890",
                {
                    "clientId": "cid",
                    "clientSecret": "csec",
                    "refreshToken": "rtok",
                    "developerToken": "dtok",
                    "loginCustomerId": "9999999999",
                },
            ),
            ("shopee", "10", {"partnerId": 2001, "partnerKey": "pkey", "accessToken": "tok-sp"}),
            (
                "tiktok_shop",
                "shop-1",
                {"appKey": "akey", "appSecret": "asec", "accessToken": "tok-ts", "shopCipher": "cipher-1"},
            ),
            ("kiotviet", "77", {"clientId": "cid", "clientSecret": "csec", "retailerName": "demo-retail"}),
        ]
        for provider, asset_id, creds in cases:
            with self.subTest(provider=provider):
                asset = base_asset(provider=provider, asset_id=asset_id)
                raw = json.dumps([make_profile(asset, creds)])
                profile, diag = po.validate_profile(asset, raw=raw)
                self.assertIsNotNone(profile)
                self.assertEqual(diag["status"], "valid")
                self.assertEqual(diag["code"], "ok")
                self.assertEqual(diag["missing_fields"], [])
                self.assertEqual(diag["invalid_fields"], [])

    def test_malformed_json_and_non_array_return_structured_diagnostic_without_secrets(self):
        asset = base_asset("meta", "123")
        secret_marker = "TOP-SECRET-VALUE-999"
        profile, diag = po.validate_profile(asset, raw='{"accessToken":"' + secret_marker)
        self.assertIsNone(profile)
        self.assertEqual(diag["status"], "invalid")
        self.assertEqual(diag["code"], "invalid_json")
        self.assertNotIn(secret_marker, json.dumps(diag))

        profile, diag = po.validate_profile(asset, raw=json.dumps({"not": "a list"}))
        self.assertIsNone(profile)
        self.assertEqual(diag["status"], "invalid")
        self.assertEqual(diag["code"], "invalid_structure")

    def test_missing_profile_distinguished_from_invalid_profile(self):
        asset = base_asset("meta", "123")
        profile, diag = po.validate_profile(asset, raw="[]")
        self.assertIsNone(profile)
        self.assertEqual(diag["status"], "missing")
        self.assertEqual(diag["code"], "profile_missing")
        self.assertEqual(diag["summary"], "Owner profile missing")

    def test_snake_case_drift_reports_missing_camel_case_fields_without_leaking_values(self):
        secret_marker = "SECRET-SHOPEE-KEY-DO-NOT-LEAK"
        asset = base_asset("shopee", "10")
        drifted = make_profile(
            asset,
            {
                "partner_id": 12345,
                "partner_key": secret_marker,
                "access_token": "tok-should-not-leak",
            },
        )
        profile, diag = po.validate_profile(asset, raw=json.dumps([drifted]))
        self.assertIsNone(profile)
        self.assertEqual(diag["status"], "invalid")
        self.assertEqual(diag["code"], "invalid_credentials")
        self.assertEqual(diag["missing_fields"], ["partnerId", "partnerKey", "accessToken"])
        self.assertEqual(diag["invalid_fields"], [])
        self.assertNotIn(secret_marker, json.dumps(diag))
        self.assertNotIn("tok-should-not-leak", json.dumps(diag))

    def test_invalid_credential_types_and_optional_fields(self):
        shopee = base_asset("shopee", "10")
        profile, diag = po.validate_profile(
            shopee,
            raw=json.dumps([make_profile(shopee, {"partnerId": "1001", "partnerKey": "k", "accessToken": "   "})]),
        )
        self.assertIsNone(profile)
        self.assertEqual(diag["code"], "invalid_credentials")
        self.assertEqual(diag["invalid_fields"], ["partnerId", "accessToken"])

        tiktok = base_asset("tiktok", "1001")
        profile, diag = po.validate_profile(
            tiktok,
            raw=json.dumps([
                make_profile(tiktok, {"appId": "a", "secret": "s", "accessToken": "t", "sandbox": "true"})
            ]),
        )
        self.assertIsNone(profile)
        self.assertEqual(diag["code"], "invalid_credentials")
        self.assertEqual(diag["invalid_fields"], ["sandbox"])

    def test_binding_mismatch_and_duplicate_profile_and_invalid_operations(self):
        asset = base_asset("meta", "123")
        wrong_currency = make_profile(asset, {"accessToken": "tok"})
        wrong_currency["currency"] = "USD"
        profile, diag = po.validate_profile(asset, raw=json.dumps([wrong_currency]))
        self.assertIsNone(profile)
        self.assertEqual(diag["status"], "invalid")
        self.assertEqual(diag["code"], "binding_mismatch")
        self.assertEqual(diag["invalid_fields"], ["currency"])

        valid = make_profile(asset, {"accessToken": "tok"})
        profile, diag = po.validate_profile(asset, raw=json.dumps([valid, valid]))
        self.assertIsNone(profile)
        self.assertEqual(diag["code"], "duplicate_profile")

        bad_ops = make_profile(asset, {"accessToken": "tok"}, operations=["test", "write_budget"])
        profile, diag = po.validate_profile(asset, raw=json.dumps([bad_ops]))
        self.assertIsNone(profile)
        self.assertEqual(diag["code"], "invalid_operations")
        self.assertEqual(diag["invalid_fields"], ["operations"])

    def test_integration_panel_surfaces_invalid_profile_diagnostic_without_secrets(self):
        asset = base_asset("tiktok", "1001")
        connection = {
            "id": asset["connection_id"],
            "provider": "tiktok",
            "status": "pending",
            "scopes": ["reporting:read"],
            "csv_is_fixture": False,
            "expires_at": None,
            "revoked_at": None,
        }
        secret_marker = "TIKTOK-RAW-SECRET-XYZ"
        bad_profile = make_profile(asset, {"appId": "app-1", "secret": secret_marker})
        with (
            mock.patch.dict(os.environ, {"MARCOM_PILOT_PROFILES": json.dumps([bad_profile])}),
            mock.patch.object(web_server, "query_batch", return_value=[]),
            mock.patch.object(web_server, "integration_assets", return_value=[asset]),
        ):
            html = web_server.integration_panel(
                "tok", asset["tenant_id"], "eq." + asset["tenant_id"], [connection], "admin", "Asia/Ho_Chi_Minh"
            )
        self.assertIn("Profile validation", html)
        self.assertIn("Owner profile invalid (missing accessToken)", html)
        self.assertNotIn("Owner profile missing", html)
        self.assertNotIn(secret_marker, html)

    def test_owner_actions_matches_required_profile_credential_keys(self):
        owner_actions = (ROOT / "docs" / "OWNER_ACTIONS.md").read_text(encoding="utf-8")
        for provider in po.REQUIRED_CREDENTIALS:
            for key in po.expected_credential_fields(provider):
                with self.subTest(provider=provider, key=key):
                    self.assertIn(f"`{key}`", owner_actions)


if __name__ == "__main__":
    unittest.main()
