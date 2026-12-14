from pathlib import Path
import sys
from unittest.mock import patch

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "apps" / "web"))

from v8_1_ad_classification import classify_ad_name
from v6_sheets_connector import _match_tracking_to_ads, sync_v6_business_source


@pytest.mark.parametrize("prefix,provider", [("FA", "meta"), ("tiktok", "tiktok")])
@pytest.mark.parametrize("separator", ["_", "__"])
def test_owner_format_preserves_original_and_ignores_suffix(prefix, provider, separator):
    name = f" {prefix}_MeSs{separator} XuandT _ p130 _JLPT_JP_nhannv_P132 "
    result = classify_ad_name(name, provider=provider)
    assert result == {
        "original_name": name,
        "provider": provider,
        "name_provider": provider,
        "campaign_purpose": "message",
        "marketer_code": "xuandt",
        "page_code": "P130",
        "classification_status": "classified",
    }


def test_unknown_malformed_and_provider_conflict():
    unknown = classify_ad_name("FA_mess_mess_P999_xuandt_P130")
    assert unknown["classification_status"] == "unknown_dimension"
    assert unknown["marketer_code"] is None
    assert unknown["page_code"] is None
    assert classify_ad_name("sale_note_FA_mess_xuandt_P130")["classification_status"] == "malformed"
    assert classify_ad_name("FA_mess___xuandt_P130")["classification_status"] == "malformed"
    conflict = classify_ad_name("FA_mess_xuandt_P130", provider="tiktok")
    assert conflict["classification_status"] == "provider_conflict"
    assert conflict["provider"] == "tiktok"
    assert conflict["name_provider"] == "meta"
    assert conflict["marketer_code"] is None
    assert conflict["page_code"] is None


def test_ad_identity_and_ambiguous_name_require_distinct_handling():
    name = "FA_mess__xuandt_P130_example"
    entity = {
        "entity_id": "1001", "entity_level": "ad", "name": name,
        "provider": "tiktok", "account_id": "test-1", "parent_campaign_id": "test-campaign",
    }
    duplicate = dict(entity, entity_id="1002", provider="meta", account_id="test-2")
    rows = _match_tracking_to_ads(
        {key: classify_ad_name(key) for key in (name, "1001")}, [entity, duplicate],
    )
    assert rows[0]["ad_id"] is None
    assert rows[0]["classification_status"] == "ambiguous_identity"
    assert rows[1]["provider"] == "tiktok"
    assert rows[1]["account_id"] == "test-1"
    assert rows[1]["ad_id"] == "1001"
    assert rows[1]["ad_name"] == name
    assert rows[1]["classification_status"] == "provider_conflict"


def test_sync_preserves_owner_verified_mapping_and_ad_identity():
    name = "FA_mess_xuandt_P130_example"
    source_rows = {"C3 K": [[], [12345, "xuandt", "2026-10-01", "FA", None, name]]}
    manual = {
        "tracking_key": name, "provider": "meta", "campaign_id": "owner-campaign",
        "ad_id": "owner-ad", "match_tier": 7, "status": "verified",
    }

    def fetch(_token, view, *_args, **_filters):
        return [manual] if view == "v_ad_tracking_map" else []

    with (
        patch("v6_sheets_connector.fetch_paginated", side_effect=fetch),
        patch("v6_sheets_connector.supabase_request", return_value={}) as write,
    ):
        sync_v6_business_source("token", "tenant", "EDURA_MARKETING_V1", "google_sheets", "Test", sheets_data=source_rows)

    payload = write.call_args.args[2]
    assert payload["p_tracking_map"] == []
    assert payload["p_contacts"][0]["matched_ad_id"] == "owner-ad"
    assert payload["p_contacts"][0]["matched_campaign_id"] == "owner-campaign"
    assert payload["p_contacts"][0]["match_tier"] == 7


def test_freeform_ad_copy_inherits_convention_from_parent_adset_then_campaign():
    from v8_1_ad_classification import classify_ad_hierarchy

    copy = "KHÓA KAIWA HỌC NHANH BA THÁNG, TIẾN BỘ TỨC THÌ"
    via_adset = classify_ad_hierarchy(copy, adset_name="TIKTOK_mess_xuandt_P122_LPN_X", provider="tiktok")
    assert (via_adset["marketer_code"], via_adset["page_code"], via_adset["classified_from"]) == ("xuandt", "P122", "adset")
    assert via_adset["original_name"] == copy
    via_campaign = classify_ad_hierarchy(copy, adset_name="free text", campaign_name="FA_mess__nhannv_P132_a", provider="meta")
    assert (via_campaign["marketer_code"], via_campaign["classified_from"]) == ("nhannv", "campaign")
    own = classify_ad_hierarchy("FA_mess_datkh_P131_x", adset_name="TIKTOK_mess_xuandt_P122_y", provider="meta")
    assert own["marketer_code"] == "datkh" and own["classified_from"] == "ad"
    none = classify_ad_hierarchy(copy, adset_name="free", campaign_name="free", provider="tiktok")
    assert none["classification_status"] == "malformed" and none["classified_from"] is None
    assert classify_ad_hierarchy("FA_mess_P130_x", provider="meta")["marketer_code"] != "mess"
    assert classify_ad_hierarchy("FA_mess_xuandt_P130_x", provider="tiktok")["classification_status"] == "provider_conflict"
