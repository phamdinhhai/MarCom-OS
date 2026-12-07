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
REQUIRED_INT_CREDENTIALS = {
    "shopee": ("partnerId",),
}
OPTIONAL_CREDENTIALS = {
    "meta": (),
    "google": ("loginCustomerId",),
    "tiktok": ("sandbox",),
    "shopee": (),
    "tiktok_shop": (),
    "kiotviet": (),
}
ASSET_BINDING_KEYS = ("tenant_id", "connection_id", "asset_id", "provider", "currency", "source_timezone")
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


def expected_credential_fields(provider):
    return REQUIRED_INT_CREDENTIALS.get(provider, ()) + REQUIRED_CREDENTIALS.get(provider, ())


def validate_profile(asset, raw=None):
    """Validate MARCOM_PILOT_PROFILES for a scoped asset and return (profile, diagnostic).

    Diagnostics never include credential values or raw profile payloads.
    """
    provider = asset.get("provider")
    if provider not in REQUIRED_CREDENTIALS:
        return None, {
            "status": "invalid",
            "code": "unsupported_provider",
            "summary": "Unsupported provider",
            "missing_fields": [],
            "invalid_fields": [],
        }

    source = os.environ.get("MARCOM_PILOT_PROFILES", "[]") if raw is None else raw
    try:
        profiles = json.loads(source)
    except (ValueError, TypeError):
        return None, {
            "status": "invalid",
            "code": "invalid_json",
            "summary": "Invalid MARCOM_PILOT_PROFILES JSON",
            "missing_fields": [],
            "invalid_fields": [],
        }

    if not isinstance(profiles, list):
        return None, {
            "status": "invalid",
            "code": "invalid_structure",
            "summary": "MARCOM_PILOT_PROFILES must be a JSON array",
            "missing_fields": [],
            "invalid_fields": [],
        }

    if any(not isinstance(item, dict) for item in profiles):
        return None, {
            "status": "invalid",
            "code": "invalid_entry",
            "summary": "Profile entry must be a JSON object",
            "missing_fields": [],
            "invalid_fields": [],
        }

    matches = [p for p in profiles if all(p.get(k) == asset.get(k) for k in ASSET_BINDING_KEYS)]
    if not matches:
        partial = [
            p for p in profiles
            if p.get("tenant_id") == asset.get("tenant_id")
            and p.get("connection_id") == asset.get("connection_id")
            and p.get("asset_id") == asset.get("asset_id")
        ]
        if partial:
            mismatched = [
                k for k in ("provider", "currency", "source_timezone")
                if all(p.get(k) != asset.get(k) for p in partial)
            ]
            return None, {
                "status": "invalid",
                "code": "binding_mismatch",
                "summary": "Owner profile binding mismatch (" + ", ".join(mismatched or ["scope"]) + ")",
                "missing_fields": [],
                "invalid_fields": mismatched,
            }
        return None, {
            "status": "missing",
            "code": "profile_missing",
            "summary": "Owner profile missing",
            "missing_fields": [],
            "invalid_fields": [],
        }

    if len(matches) > 1:
        return None, {
            "status": "invalid",
            "code": "duplicate_profile",
            "summary": "Duplicate owner profile for asset",
            "missing_fields": [],
            "invalid_fields": [],
        }

    profile = matches[0]
    ops = profile.get("operations")
    if not isinstance(ops, list) or not all(isinstance(op, str) and op in LABELS for op in ops):
        return None, {
            "status": "invalid",
            "code": "invalid_operations",
            "summary": "Invalid profile operations list",
            "missing_fields": [],
            "invalid_fields": ["operations"],
        }

    creds = profile.get("credentials")
    if not isinstance(creds, dict):
        return None, {
            "status": "invalid",
            "code": "missing_credentials",
            "summary": "Invalid profile credentials object",
            "missing_fields": list(expected_credential_fields(provider)),
            "invalid_fields": ["credentials"],
        }

    missing_fields = []
    invalid_fields = []

    for name in REQUIRED_INT_CREDENTIALS.get(provider, ()):
        if name not in creds or creds[name] is None:
            missing_fields.append(name)
        elif type(creds[name]) is not int or creds[name] <= 0:
            invalid_fields.append(name)

    for name in REQUIRED_CREDENTIALS[provider]:
        if name not in creds or creds[name] is None:
            missing_fields.append(name)
        elif not isinstance(creds[name], str) or not creds[name].strip():
            invalid_fields.append(name)

    if provider == "tiktok" and "sandbox" in creds and creds["sandbox"] is not None:
        if type(creds["sandbox"]) is not bool:
            invalid_fields.append("sandbox")

    if provider == "google" and "loginCustomerId" in creds and creds["loginCustomerId"] is not None:
        if not isinstance(creds["loginCustomerId"], str) or not creds["loginCustomerId"].strip():
            invalid_fields.append("loginCustomerId")

    if missing_fields or invalid_fields:
        parts = []
        if missing_fields:
            parts.append("missing " + ", ".join(missing_fields))
        if invalid_fields:
            parts.append("invalid " + ", ".join(invalid_fields))
        return None, {
            "status": "invalid",
            "code": "invalid_credentials",
            "summary": "Owner profile invalid (" + "; ".join(parts) + ")",
            "missing_fields": missing_fields,
            "invalid_fields": invalid_fields,
        }

    return profile, {
        "status": "valid",
        "code": "ok",
        "summary": "Owner-managed",
        "missing_fields": [],
        "invalid_fields": [],
    }


def profile_diagnostic(asset, raw=None):
    _, diagnostic = validate_profile(asset, raw=raw)
    return diagnostic


def profile_for(asset):
    profile, _ = validate_profile(asset)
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
        reads += ["discover", "order", "products"]
    if provider == "kiotviet":
        reads += ["discover", "order", "products"]
    verified = timestamp(asset["live_read_verified_at"])
    if not fixture and verified and verified <= now and os.environ.get("MARCOM_PILOT_WORKER_DB"):
        reads += ["sync_ads"] if provider in ADS else ["sync_orders", "sync_refunds"]
    return operations + [op for op in reads if fixture or op in profile["operations"]]


ALLOWED_ERROR_CATEGORIES = frozenset({"auth", "permission", "rate_limit", "schema", "transient", "validation"})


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
        category = None
        try:
            payload = json.loads(result.stderr or "{}")
            if isinstance(payload, dict) and payload.get("category") in ALLOWED_ERROR_CATEGORIES:
                category = payload["category"]
        except ValueError:
            category = None
        raise RuntimeError(f"Provider operation failed ({category})" if category else "Provider operation failed")
    return json.loads(result.stdout)
