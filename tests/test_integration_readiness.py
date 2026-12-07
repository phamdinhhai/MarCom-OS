"""Focused unit tests for Integration Center readiness and non-secret profile diagnostics."""

import json
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps" / "web"))

import provider_operations  # noqa: E402
import server  # noqa: E402


def sample_asset(provider="meta", source_type="live", live_read_verified_at=None, asset_id="123"):
    return {
        "tenant_id": "00000000-0000-0000-0000-000000000001",
        "connection_id": "00000000-0000-0000-0000-000000001001",
        "asset_id": asset_id,
        "provider": provider,
        "currency": "VND",
        "source_timezone": "Asia/Ho_Chi_Minh",
        "source_type": source_type,
        "live_read_verified_at": live_read_verified_at,
    }


def sample_profile(asset, credentials, operations=None):
    return {
        "tenant_id": asset["tenant_id"],
        "connection_id": asset["connection_id"],
        "asset_id": asset["asset_id"],
        "provider": asset["provider"],
        "currency": asset["currency"],
        "source_timezone": asset["source_timezone"],
        "credentials": credentials,
        "operations": ["test"] if operations is None else operations,
    }


class ProviderProfileDiagnosticsTest(unittest.TestCase):
    def test_invalid_env_json_reports_invalid_env_without_secret_leak(self):
        asset = sample_asset()
        with mock.patch.dict(os.environ, {"MARCOM_PILOT_PROFILES": "{not-json-secret-value"}):
            profile, code, missing = provider_operations.inspect_profile(asset)
            text = provider_operations.profile_diagnostic_text(asset)
        self.assertIsNone(profile)
        self.assertEqual(code, "invalid_env")
        self.assertEqual(missing, ())
        self.assertIn("invalid JSON", text)
        self.assertNotIn("secret-value", text)

    def test_missing_profile_reports_missing(self):
        asset = sample_asset()
        with mock.patch.dict(os.environ, {"MARCOM_PILOT_PROFILES": "[]"}):
            profile, code, missing = provider_operations.inspect_profile(asset)
            text = provider_operations.profile_diagnostic_text(asset)
        self.assertIsNone(profile)
        self.assertEqual(code, "missing")
        self.assertEqual(missing, ())
        self.assertEqual(text, "Owner profile missing")

    def test_duplicate_profile_reports_duplicate(self):
        asset = sample_asset()
        entry = sample_profile(asset, {"accessToken": "tok-1"})
        with mock.patch.dict(os.environ, {"MARCOM_PILOT_PROFILES": json.dumps([entry, entry])}):
            profile, code, _ = provider_operations.inspect_profile(asset)
            text = provider_operations.profile_diagnostic_text(asset)
        self.assertIsNone(profile)
        self.assertEqual(code, "duplicate")
        self.assertIn("Duplicate", text)
        self.assertNotIn("tok-1", text)

    def test_invalid_operations_reports_invalid_operations(self):
        asset = sample_asset()
        entry = sample_profile(asset, {"accessToken": "tok-1"}, operations=["test", "write_budget"])
        with mock.patch.dict(os.environ, {"MARCOM_PILOT_PROFILES": json.dumps([entry])}):
            profile, code, _ = provider_operations.inspect_profile(asset)
            text = provider_operations.profile_diagnostic_text(asset)
        self.assertIsNone(profile)
        self.assertEqual(code, "invalid_operations")
        self.assertIn("operations", text)
        self.assertNotIn("tok-1", text)

    def test_missing_credentials_lists_only_field_names_not_values(self):
        asset = sample_asset(provider="kiotviet", asset_id="77")
        entry = sample_profile(asset, {"clientId": "secret-client-id", "clientSecret": "  "})
        with mock.patch.dict(os.environ, {"MARCOM_PILOT_PROFILES": json.dumps([entry])}):
            profile, code, missing = provider_operations.inspect_profile(asset)
            text = provider_operations.profile_diagnostic_text(asset)
        self.assertIsNone(profile)
        self.assertEqual(code, "missing_credentials")
        self.assertEqual(missing, ("clientSecret", "retailerName"))
        self.assertIn("clientSecret", text)
        self.assertIn("retailerName", text)
        self.assertNotIn("secret-client-id", text)

    def test_shopee_invalid_partner_id_reports_non_secret_diagnostic(self):
        asset = sample_asset(provider="shopee", asset_id="10")
        entry = sample_profile(asset, {"partnerId": "42", "partnerKey": "secret-key", "accessToken": "secret-token"})
        with mock.patch.dict(os.environ, {"MARCOM_PILOT_PROFILES": json.dumps([entry])}):
            profile, code, missing = provider_operations.inspect_profile(asset)
            text = provider_operations.profile_diagnostic_text(asset)
        self.assertIsNone(profile)
        self.assertEqual(code, "invalid_partner_id")
        self.assertEqual(missing, ("partnerId",))
        self.assertIn("partnerId", text)
        self.assertNotIn("secret-key", text)
        self.assertNotIn("secret-token", text)

    def test_valid_shopee_profile_is_ready(self):
        asset = sample_asset(provider="shopee", asset_id="10")
        entry = sample_profile(asset, {"partnerId": 42, "partnerKey": "secret-key", "accessToken": "secret-token"})
        with mock.patch.dict(os.environ, {"MARCOM_PILOT_PROFILES": json.dumps([entry])}):
            profile, code, missing = provider_operations.inspect_profile(asset)
            text = provider_operations.profile_diagnostic_text(asset)
        self.assertEqual(profile, entry)
        self.assertEqual(code, "ready")
        self.assertEqual(missing, ())
        self.assertEqual(text, "Owner-managed profile ready")


class IntegrationPanelReadinessTest(unittest.TestCase):
    def render_panel(self, cfg, assets, env_profiles="[]"):
        tenant = "00000000-0000-0000-0000-000000000001"
        with mock.patch.dict(os.environ, {"MARCOM_PILOT_PROFILES": env_profiles}):
            with mock.patch.object(server, "query_batch", return_value=[]):
                with mock.patch.object(server, "integration_assets", return_value=assets):
                    return server.integration_panel("tok", tenant, "eq." + tenant, cfg, "admin", "Asia/Ho_Chi_Minh")

    def test_unconfigured_providers_never_claim_read_adapter_ready(self):
        html = self.render_panel(cfg=[], assets=[])
        self.assertNotIn("Read adapter ready", html)
        self.assertIn("Not configured · No provisioned connection or owner profile", html)
        self.assertIn("partnerId (integer), partnerKey, accessToken", html)
        self.assertIn("clientId, clientSecret, retailerName", html)
        self.assertIn("appKey, appSecret, accessToken, shopCipher", html)

    def test_fixture_and_missing_live_profile_states_are_truthful(self):
        fixture_conn = {
            "id": "00000000-0000-0000-0000-000000001001",
            "provider": "meta",
            "status": "active",
            "scopes": ["ads_read"],
            "csv_is_fixture": False,
            "expires_at": None,
            "revoked_at": None,
        }
        live_conn = {
            "id": "00000000-0000-0000-0000-000000001006",
            "provider": "kiotviet",
            "status": "active",
            "scopes": ["invoices.read"],
            "csv_is_fixture": False,
            "expires_at": None,
            "revoked_at": None,
        }
        fixture_asset = sample_asset(provider="meta", source_type="provider_fixture")
        live_asset = sample_asset(provider="kiotviet", source_type="live", asset_id="77") | {
            "connection_id": live_conn["id"],
        }
        partial_profile = sample_profile(live_asset, {"clientId": "kv-secret-id"})
        html = self.render_panel(
            cfg=[fixture_conn, live_conn],
            assets=[fixture_asset, live_asset],
            env_profiles=json.dumps([partial_profile]),
        )
        self.assertNotIn("Read adapter ready", html)
        self.assertIn("Fixture only · Live authorization required", html)
        self.assertIn("Configuration required · Owner profile incomplete or missing", html)
        self.assertIn("Owner profile missing required credential fields: clientSecret, retailerName", html)
        self.assertNotIn("kv-secret-id", html)

    def test_pending_and_verified_live_states_are_distinct(self):
        pending_conn = {
            "id": "00000000-0000-0000-0000-000000001001",
            "provider": "meta",
            "status": "pending",
            "scopes": ["ads_read"],
            "csv_is_fixture": False,
            "expires_at": None,
            "revoked_at": None,
        }
        verified_conn = {
            "id": "00000000-0000-0000-0000-000000001004",
            "provider": "shopee",
            "status": "active",
            "scopes": ["orders.read"],
            "csv_is_fixture": False,
            "expires_at": None,
            "revoked_at": None,
        }
        pending_asset = sample_asset(provider="meta", source_type="live")
        verified_asset = sample_asset(
            provider="shopee",
            source_type="live",
            live_read_verified_at="2026-12-01T00:00:00Z",
            asset_id="10",
        ) | {"connection_id": verified_conn["id"]}
        profiles = [
            sample_profile(pending_asset, {"accessToken": "meta-secret"}, operations=["test"]),
            sample_profile(verified_asset, {"partnerId": 42, "partnerKey": "sp-key", "accessToken": "sp-tok"}, operations=["test"]),
        ]
        html = self.render_panel(
            cfg=[pending_conn, verified_conn],
            assets=[pending_asset, verified_asset],
            env_profiles=json.dumps(profiles),
        )
        self.assertNotIn("Read adapter ready", html)
        self.assertIn("Owner profile configured · Activation pending", html)
        self.assertIn("Live read verified", html)
        self.assertNotIn("meta-secret", html)
        self.assertNotIn("sp-key", html)
        self.assertNotIn("sp-tok", html)


if __name__ == "__main__":
    unittest.main()
