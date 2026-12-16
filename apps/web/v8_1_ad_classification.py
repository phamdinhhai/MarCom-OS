"""EDURA Ad naming convention and canonical dimension lookup."""

import re
from collections.abc import Collection


AD_NAME_PATTERN = re.compile(
    r"^(?:(?:Bản\s+sao(?:\s+số\s+\d+)?\s+của|Copy(?:\s+\d+)?\s+of)\s+)*"
    r"(?P<platform>FA|TIKTOK)_(?:[a-z0-9]+_)?mess_{1,2}"
    r"(?P<marketer>[^_]+)_(?P<page_code>[^_]+)(?:_.*)?$",
    re.IGNORECASE,
)

# Owner workbooks (`1. BC MKT TT`, `1. BC MKT JLPT 2021`, live Meta/TikTok ads).
MARKETER_CODES = frozenset({
    "anhvtp", "dangnh", "datkh", "huynn", "manhnd", "nampv", "ngocptb",
    "nhannv", "oanhntp", "sinhtn", "thompt", "thuyttt", "tridm", "tungnt",
    "uyennut", "xuandt",
})
MARKETER_NAME_ALIASES = {"huynnn": "huynn"}

# Internal codes in `Tên ads` B, corroborated in `Chi phí K` C, `C3 K` F,
# `C2B` I, `L8_JLPT` X, or live Meta/TikTok ad names with a known Marketer.
PAGE_CODES = frozenset({
    "P00", "P01", "P02", "P05", "P06", "P07", "P08", "P10", "P12", "P14",
    "P16", "P19", "P20", "P21", "P24", "P26", "P27", "P28", "P30", "P31",
    "P32", "P34", "P37", "P40", "P43", "P52", "P59", "P60", "P67", "P78",
    "P80", "P91", "P100", "P101", "P103", "P105", "P106", "P107", "P110",
    "P111", "P115", "P118", "P119", "P120", "P121", "P122", "P125", "P126",
    "P128", "P130", "P131", "P132", "P133", "P134", "P135",
})

# Owner Sale workbook personnel tabs and aliases in `Tên sale` / `C3` B / `Edura_ Sales_MKT_HỌP 2026`.
SALE_CODES = frozenset({
    "anhbv", "anhctp", "anhnm", "anhntn", "anhvnn", "dienhth", "duyenlt",
    "duyennt", "giangtt", "hanpn", "hantt2", "hienntt", "hoavd", "huept",
    "huongntt", "huongtt", "huyenptk", "khanhkt", "khanhkt2", "lienqtm",
    "linhltn", "linhnt", "linhtna", "nguyendtt", "nguyenltn", "ninhntn",
    "phuongdt", "phuongnt", "quannv", "sangdt1", "sinhtn", "tamttt",
    "thanhkb", "thaodt", "thompt", "thuct", "thunh", "thuongbt", "tramnn",
    "trangnl", "tridm", "trinhnh", "vanlt", "vytm", "yentth",
})


def classify_ad_name(
    name: str | None,
    *,
    provider: str | None = None,
    marketers: Collection[str] = MARKETER_CODES,
    pages: Collection[str] = PAGE_CODES,
) -> dict[str, str | None]:
    """Classify the Ad name while retaining the actual provider identity."""
    match = AD_NAME_PATTERN.fullmatch((name or "").strip())
    result = {
        "original_name": name,
        "provider": provider,
        "name_provider": None,
        "campaign_purpose": None,
        "marketer_code": None,
        "page_code": None,
        "classification_status": "malformed",
    }
    if match is None:
        return result

    name_provider = "meta" if match["platform"].upper() == "FA" else "tiktok"
    result["name_provider"] = name_provider
    result["provider"] = provider or name_provider
    result["campaign_purpose"] = "message"
    if provider is not None and provider.strip().lower() != name_provider:
        result["classification_status"] = "provider_conflict"
        return result

    marketer = match["marketer"].strip().lower()
    marketer = MARKETER_NAME_ALIASES.get(marketer, marketer)
    page = match["page_code"].strip().upper()
    result["marketer_code"] = marketer if marketer in marketers and marketer != "mess" else None
    result["page_code"] = page if page in pages else None
    result["classification_status"] = (
        "classified" if result["marketer_code"] and result["page_code"] else "unknown_dimension"
    )
    return result


def classify_ad_hierarchy(
    ad_name: str | None,
    *,
    adset_name: str | None = None,
    campaign_name: str | None = None,
    provider: str | None = None,
    marketers: Collection[str] = MARKETER_CODES,
    pages: Collection[str] = PAGE_CODES,
) -> dict[str, str | None]:
    """Classify an Ad from its own name first; only if the Ad name is freeform copy (malformed),
    inherit the exact EDURA naming convention from its parent Ad Set / Ad Group or Campaign."""
    primary = classify_ad_name(ad_name, provider=provider, marketers=marketers, pages=pages)
    if primary["classification_status"] != "malformed":
        return {**primary, "classified_from": "ad"}
    for source_level, candidate in (("adset", adset_name), ("campaign", campaign_name)):
        if not candidate:
            continue
        parsed = classify_ad_name(candidate, provider=provider, marketers=marketers, pages=pages)
        if parsed["classification_status"] != "malformed":
            return {**parsed, "original_name": ad_name, "classified_from": source_level}
    return {**primary, "classified_from": None}
