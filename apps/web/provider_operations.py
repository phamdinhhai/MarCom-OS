"""Server-owned pilot configuration and bounded provider execution."""

import json
import os
import subprocess
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ADS = {"meta", "google", "tiktok"}
REQUIRED_CREDENTIALS = {
    "meta": ("accessToken",),
    "google": ("clientId", "clientSecret", "refreshToken", "developerToken"),
    "tiktok": ("appId", "secret", "accessToken"),
    "shopee": ("partnerKey", "accessToken"),
    "tiktok_shop": ("appKey", "appSecret", "accessToken", "shopCipher"),
    "kiotviet": ("clientId", "clientSecret", "retailerName"),
}
PROFILE_FIELD_SPECS = {
    "meta": ("accessToken",),
    "google": ("clientId", "clientSecret", "refreshToken", "developerToken"),
    "tiktok": ("appId", "secret", "accessToken"),
    "shopee": ("partnerId (integer)", "partnerKey", "accessToken"),
    "tiktok_shop": ("appKey", "appSecret", "accessToken", "shopCipher"),
    "kiotviet": ("clientId", "clientSecret", "retailerName"),
}
PROFILE_DIAGNOSTICS = {
    "ready": "Owner-managed profile ready",
    "missing": "Owner profile missing",
    "invalid_env": "MARCOM_PILOT_PROFILES is invalid JSON",
    "duplicate": "Duplicate owner profiles for asset",
    "invalid_operations": "Owner profile operations list is invalid",
    "missing_credentials": "Owner profile missing required credential fields",
    "invalid_partner_id": "Owner profile requires positive integer partnerId",
    "invalid_profile": "Owner profile structure is invalid",
}
LABELS = {
    "test": "Test connection", "discover": "Discover account / shop",
    "campaigns": "List campaigns", "campaign": "Campaign details", "performance": "Read daily performance",
    "campaign_performance": "Campaign performance",
    "orders": "List orders", "order": "Order details", "products": "List products",
    "sync_ads": "Sync Ads metrics", "sync_orders": "Sync orders", "sync_refunds": "Sync refunds",
    "connect": "Connect platform", "disconnect": "Disconnect",
}
RESOURCES = {"sync_ads": "provider.ads", "sync_orders": "provider.orders", "sync_refunds": "provider.refunds"}


def timestamp(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00")) if value else None


def inspect_profile(asset):
    """Return (profile_or_none, diagnostic_code, missing_field_names) without exposing secrets."""
    try:
        profiles = json.loads(os.environ.get("MARCOM_PILOT_PROFILES", "[]"))
    except (ValueError, TypeError):
        return None, "invalid_env", ()
    if not isinstance(profiles, list):
        return None, "invalid_env", ()
    keys = ("tenant_id", "connection_id", "asset_id", "provider", "currency", "source_timezone")
    try:
        matches = [p for p in profiles if isinstance(p, dict) and all(p.get(k) == asset[k] for k in keys)]
    except (KeyError, TypeError):
        return None, "invalid_profile", ()
    if not matches:
        return None, "missing", ()
    if len(matches) > 1:
        return None, "duplicate", ()
    profile = matches[0]
    creds, ops = profile.get("credentials"), profile.get("operations")
    if not isinstance(creds, dict):
        return None, "invalid_profile", ()
    if not isinstance(ops, list) or not all(isinstance(op, str) and op in LABELS for op in ops):
        return None, "invalid_operations", ()
    provider = asset.get("provider")
    if provider not in REQUIRED_CREDENTIALS:
        return None, "invalid_profile", ()
    missing = tuple(
        name for name in REQUIRED_CREDENTIALS[provider]
        if not (isinstance(creds.get(name), str) and creds[name].strip())
    )
    if missing:
        return None, "missing_credentials", missing
    if provider == "shopee" and (type(creds.get("partnerId")) is not int or creds["partnerId"] <= 0):
        return None, "invalid_partner_id", ("partnerId",)
    return profile, "ready", ()


def profile_diagnostic_text(asset):
    _, code, missing = inspect_profile(asset)
    message = PROFILE_DIAGNOSTICS[code]
    if code == "missing_credentials" and missing:
        return f"{message}: {', '.join(missing)}"
    return message


def profile_for(asset):
    profile, _, _ = inspect_profile(asset)
    return profile


def available(tenant, role, connection, asset):
    if role not in ("operator", "admin") or connection["revoked_at"] or connection["status"] == "revoked":
        return []
    provider = asset["provider"]
    fixture = asset["source_type"] == "provider_fixture"
    profile = None if fixture else profile_for(asset)
    now = datetime.now(timezone.utc)
    expiry = timestamp(connection["expires_at"])
    unexpired = not expiry or expiry > now
    status = connection["status"]
    operations = []
    if role == "admin":
        if status == "pending" and profile and unexpired:
            operations.append("connect")
        operations.append("disconnect")
    if status != "active" or not unexpired:
        return operations
    if fixture and tenant != os.environ.get("MARCOM_PROVIDER_FIXTURE_TENANT"):
        return operations
    if not fixture and not profile:
        return operations
    reads = ["test"]
    if provider in ADS:
        reads += ["discover", "campaigns", "performance"]
    else:
        reads += ["orders"]
    if provider == "meta":
        reads += ["campaign", "campaign_performance"]
    if provider == "shopee":
        reads += ["discover", "order", "products"]
    if provider == "tiktok_shop":
        reads += ["discover", "order"]
    verified = timestamp(asset["live_read_verified_at"])
    if not fixture and verified and verified <= now and os.environ.get("MARCOM_PILOT_WORKER_DB"):
        reads += ["sync_ads"] if provider in ADS else ["sync_orders", "sync_refunds"]
    return operations + [op for op in reads if fixture or op in profile["operations"]]


def run(asset, operation, day, record_id, key):
    fixture = asset["source_type"] == "provider_fixture"
    profile = None if fixture else profile_for(asset)
    request = dict(asset=asset, operation=operation, day=day, recordId=record_id)
    if not fixture:
        if not profile or operation not in profile["operations"]:
            raise RuntimeError("Provider operation unavailable")
        request["credentials"] = profile["credentials"]
    if operation in RESOURCES:
        request.update(operation="sync", resource=RESOURCES[operation],
                       workerDb=os.environ["MARCOM_PILOT_WORKER_DB"], key=key)
    child_env = {key: value for key, value in os.environ.items() if not key.upper().startswith("MARCOM_")}
    if fixture and os.environ.get("MARCOM_PROVIDER_FIXTURE_TENANT"):
        child_env["MARCOM_PROVIDER_FIXTURE_TENANT"] = os.environ["MARCOM_PROVIDER_FIXTURE_TENANT"]
    result = subprocess.run(["node", str(ROOT / "scripts/provider_operation.js")], cwd=ROOT,
                            input=json.dumps(request), text=True, encoding="utf-8", env=child_env,
                            capture_output=True, timeout=35 if operation in RESOURCES else 22)
    if result.returncode:
        raise RuntimeError("Provider operation failed")
    return json.loads(result.stdout)
