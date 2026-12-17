"""V6.0 Google Sheets & EDURA XLSX Connector, PII-Minimized Normalizer & 7-Tier Ad Matcher."""

from __future__ import annotations

import hashlib
import re
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from csv_import import supabase_request
from v5_reporting import fetch_paginated
from v8_1_ad_classification import MARKETER_NAME_ALIASES, classify_ad_name

NS = {
    "m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}

ERROR_TOKENS = frozenset({"#REF!", "#N/A", "#DIV/0!", "#VALUE!", "#NAME?", "#ERROR!", "#NUM!"})

# Exact known default local workbook paths (for zero-credential local verification & reconciliation)
DEFAULT_LOCAL_WORKBOOKS = {
    "EDURA_MARKETING_V1": "docs/Copy of 1. BC MKT TT.xlsx",
    "EDURA_SALE_V1": "docs/Copy of BÁO CÁO SALE - MKT.xlsx",
    "EDURA_JLPT_MARKETING_V1": "docs/1. BC MKT JLPT 2021.xlsx",
}


def _clean_str(val: Any, max_len: int = 512) -> str | None:
    if val is None:
        return None
    s = str(val).strip()
    if not s or s.upper() in ERROR_TOKENS:
        return None
    return s[:max_len]


def _is_error_cell(val: Any) -> bool:
    if val is None:
        return False
    return str(val).strip().upper() in ERROR_TOKENS


def _parse_amount(val: Any) -> float | None:
    if val is None or _is_error_cell(val):
        return None
    if isinstance(val, (int, float)) and not isinstance(val, bool):
        return float(val) if val >= 0 else None
    s = str(val).strip().replace(",", "").replace("₫", "").replace("VND", "").strip()
    if not s:
        return None
    try:
        num = float(s)
        return num if num >= 0 else None
    except ValueError:
        return None


def _parse_date(val: Any) -> str | None:
    """Parses Excel serial dates, ISO dates, or dd/mm/yyyy; strictly rejects 1899-12-30 artifacts."""
    if val is None or _is_error_cell(val):
        return None
    if isinstance(val, (int, float)) and not isinstance(val, bool):
        serial = int(val)
        if 42000 <= serial <= 55000:  # ~2015 to ~2050
            dt = date(1899, 12, 30) + timedelta(days=serial)
            return dt.isoformat()
        return None
    s = str(val).strip()
    if not s:
        return None
    # Numeric string serial
    if re.fullmatch(r"\d{5}(\.\d+)?", s):
        serial = int(float(s))
        if 42000 <= serial <= 55000:
            return (date(1899, 12, 30) + timedelta(days=serial)).isoformat()
        return None
    # ISO YYYY-MM-DD (optionally with timestamp)
    m_iso = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})", s)
    if m_iso:
        try:
            d = date(int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3)))
            if 2018 <= d.year <= 2035:
                return d.isoformat()
        except ValueError:
            return None
    # VN DD/MM/YYYY
    m_vn = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{4})", s)
    if m_vn:
        try:
            d = date(int(m_vn.group(3)), int(m_vn.group(2)), int(m_vn.group(1)))
            if 2018 <= d.year <= 2035:
                return d.isoformat()
        except ValueError:
            return None
    return None


def _normalize_id(val: Any) -> str | None:
    s = _clean_str(val, 120)
    if not s:
        return None
    if re.fullmatch(r"\d+\.0+", s):
        s = s.split(".", 1)[0]
    low = s.lower()
    if low in ("id", "ma", "mã", "1", "1.0", "2", "3", "stt") or low.startswith("id ") or "ngày" in low:
        return None
    if len(s) < 4:
        return None
    return s


# Canonical EDURA personnel & dimension validation (rejects numeric contact IDs, channel tokens, and header artifacts)
NON_PERSONNEL_TOKENS = frozenset({
    "sale", "sales", "tên sale", "ten sale", "marketer", "mkt", "nhân viên", "nhan vien",
    "mess", "message", "fb", "facebook", "meta", "tiktok", "tt", "ads", "page", "fanpage",
    "ib", "inbox", "hotline", "network", "referral", "gt", "hvgt", "ga", "google",
    "x", "xx", "xxx", "không", "khong", "none", "null", "n/a", "na", "-", "--", "old", "test", "spam",
    "chưa chia", "chua chia", "chưa có", "chua co", "unknown", "other", "khác",
})

MARKETER_CANONICAL_ALIASES: dict[str, str] = {
    "mkt xuandt": "xuandt",
    "mkt nhannv": "nhannv",
    "mkt datkh": "datkh",
    "mkt anhvtp": "anhvtp",
    "tự tim": "tự tìm",
    "tu tim": "tự tìm",
    **MARKETER_NAME_ALIASES,
}

SALE_CANONICAL_ALIASES: dict[str, str] = {
    "khanhtk2": "khanhkt2",
}


def _normalize_marketer(val: Any) -> str | None:
    s = _clean_str(val, 120)
    if not s:
        return None
    low = re.sub(r"\s+", " ", s.strip().lower())
    low = MARKETER_CANONICAL_ALIASES.get(low, low)
    if low.startswith("mkt ") and len(low) > 4:
        low = low[4:].strip()
    if low in NON_PERSONNEL_TOKENS or len(low) < 2:
        return None
    # Reject numeric IDs, phone numbers, dates, or URLs
    if re.fullmatch(r"[\d.,/\-:]+", low) or "http" in low or "@" in low:
        return None
    return low


def _strip_vn_accents(text: str) -> str:
    import unicodedata
    decomposed = unicodedata.normalize("NFKD", text.replace("đ", "d").replace("Đ", "D"))
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


def _normalize_sale(val: Any) -> str | None:
    s = _clean_str(val, 120)
    if not s:
        return None
    low = re.sub(r"\s+", " ", _strip_vn_accents(s.strip().lower()))
    low = SALE_CANONICAL_ALIASES.get(low, low)
    if low in NON_PERSONNEL_TOKENS or len(low) < 2:
        return None
    # Strictly reject numeric contact IDs (e.g. 420288655 / 427894753), dates, URLs, or multi-word sentences
    if re.fullmatch(r"[\d.,/\-:]+", low) or re.fullmatch(r"\d{6,}", low) or "http" in low or "@" in low:
        return None
    if len(low.split()) > 3:
        return None
    return low


def _normalize_channel(raw_channel: str | None, tracking: str | None = None) -> str:
    channel = (raw_channel or "").strip().upper()
    if "TIKTOK" in channel or channel in ("TT", "TT ADS"):
        return "tiktok"
    if channel in ("FA", "FB", "META", "META ADS", "FACEBOOK", "FACEBOOK ADS"):
        return "meta"
    if channel in ("GA", "GOOGLE ADS"):
        return "ga_legacy"
    if "HOTLINE" in channel:
        return "hotline"
    if "NETWORK" in channel:
        return "network"
    if "GIỚI THIỆU" in channel or channel in ("GT", "REFERRAL"):
        return "referral"
    prefix = (tracking or "").strip().upper().partition("_")[0]
    if prefix in ("FA", "FB", "META"):
        return "meta"
    if prefix in ("TT", "TIKTOK"):
        return "tiktok"
    if prefix == "GA":
        return "ga_legacy"
    return "unknown"


def _normalize_source_group(raw_source: str | None, channel: str, has_mkt: bool) -> str:
    s = (raw_source or "").lower()
    if "hotline" in s:
        return "hotline"
    if "network" in s:
        return "network"
    if "giới thiệu" in s or "referral" in s or "hvgt" in s:
        return "referral"
    if has_mkt or channel in ("meta", "tiktok", "ga_legacy") or "mkt" in s or "ads" in s or "fanpage" in s or "tiktok" in s:
        return "mkt"
    return "other" if s else "unknown"


def _normalize_product(raw_course: str | None, default_prod: str = "unknown") -> str:
    course = (raw_course or "").lower()
    if "jlpt" in course or re.search(r"\bn[1-5]\b", course):
        return "jlpt"
    if "kaiwa" in course or "giao tiếp" in course:
        return "kaiwa"
    return default_prod


def _normalize_market(raw_addr: str | None) -> str:
    address = (raw_addr or "").upper()
    if any(value in address for value in ("NHẬT", "JAPAN", "TOKYO", "OSAKA")) or address.strip() == "JP":
        return "jp"
    if any(value in address for value in ("VIỆT", "HÀ NỘI", "HCM")) or address.strip() == "VN":
        return "vn"
    return "unknown"


def _legacy_message_bucket_dimensions(raw_channel: str | None, raw_market: str | None, tracking: str) -> tuple[str, str]:
    # These values are part of the existing message-event primary key. Keep
    # its identity on sync replay until an audited rekey can preserve counts.
    combined_channel = f"{raw_channel or ''} {tracking}".upper()
    if "TIKTOK" in combined_channel or combined_channel.startswith("TT_"):
        channel = "tiktok"
    elif any(value in combined_channel for value in ("FA", "FB", "META", "FACEBOOK")):
        channel = "meta"
    elif "GA_" in combined_channel or combined_channel.strip() == "GA":
        channel = "ga_legacy"
    elif "HOTLINE" in combined_channel:
        channel = "hotline"
    elif any(value in combined_channel for value in ("NETWORK", "GIỚI THIỆU", "GT")):
        channel = "referral"
    else:
        channel = "unknown"

    combined_market = f"{raw_market or ''} {tracking}".upper()
    if any(value in combined_market for value in ("NHẬT", "JAPAN", "JP", "LPN", "TOKYO", "OSAKA")):
        market = "jp"
    elif any(value in combined_market for value in ("VIỆT", "VN", "HÀ NỘI", "HCM")):
        market = "vn"
    else:
        market = "unknown"
    return channel, market


def _normalize_level(raw_level: str | None) -> str | None:
    if not raw_level:
        return None
    m = re.match(r"^(L[1-8])", raw_level.strip().upper())
    return m.group(1) if m else None


def _normalize_time_in_japan(raw_val: str | None) -> str:
    if not raw_val:
        return "unknown"
    s = raw_val.strip().lower()
    if s in ("dưới 3 tháng", "chuẩn bị qua", "mới về") or "dưới 3 tháng" in s or "chuẩn bị qua" in s or "mới về" in s:
        return "under_3m_or_preparing"
    if "dưới 1 năm" in s or "dưới 3 năm" in s or "hơn 3 năm" in s or "trên 3 tháng" in s or "năm" in s:
        return "over_3m_verified"
    if "ở vn" in s or "việt nam" in s:
        return "in_vietnam"
    return "unknown"


def _col_index(col_letters: str) -> int:
    idx = 0
    for ch in col_letters:
        idx = idx * 26 + (ord(ch.upper()) - ord("A") + 1)
    return idx - 1


def read_xlsx_sheets(xlsx_path: Path, wanted_sheets: list[str], max_rows_per_sheet: int = 120000) -> dict[str, list[list[Any]]]:
    """Zero-dependency streaming OOXML .xlsx reader returning cell arrays for requested sheets."""
    out: dict[str, list[list[Any]]] = {}
    with zipfile.ZipFile(xlsx_path, "r") as zf:
        wb = ET.fromstring(zf.read("xl/workbook.xml"))
        rels = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
        rel_map = {el.attrib["Id"]: el.attrib["Target"] for el in rels}
        sheet_targets: dict[str, str] = {}
        for s in wb.findall(".//m:sheet", NS):
            name = s.attrib["name"]
            rid = s.attrib["{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"]
            if name in wanted_sheets:
                t = rel_map[rid].lstrip("/")
                if not t.startswith("xl/"):
                    t = "xl/" + t
                sheet_targets[name] = t

        # Load shared strings once via streaming iterparse
        shared: list[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            with zf.open("xl/sharedStrings.xml") as f:
                for _ev, elem in ET.iterparse(f, events=("end",)):
                    if elem.tag == "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}si":
                        shared.append("".join(t.text or "" for t in elem.iter("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t")))
                        elem.clear()

        for name in wanted_sheets:
            target = sheet_targets.get(name)
            if not target:
                continue
            rows: list[list[Any]] = []
            with zf.open(target) as f:
                for _ev, elem in ET.iterparse(f, events=("end",)):
                    if elem.tag == "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}row":
                        row_vals: dict[int, Any] = {}
                        max_c = -1
                        for c in elem:
                            ref = c.attrib.get("r", "")
                            col_str = "".join(ch for ch in ref if ch.isalpha())
                            if not col_str:
                                continue
                            ci = _col_index(col_str)
                            if ci > 36:
                                continue
                            ctype = c.attrib.get("t", "")
                            v_el = c.find("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}v")
                            is_el = c.find("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}is")
                            val: Any = None
                            if ctype == "s" and v_el is not None and v_el.text:
                                idx = int(v_el.text)
                                val = shared[idx] if idx < len(shared) else None
                            elif ctype == "inlineStr" and is_el is not None:
                                val = "".join(t.text or "" for t in is_el.iter("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t"))
                            elif ctype == "e" and v_el is not None:
                                val = v_el.text  # preserve error token for Data Quality Checks!
                            elif v_el is not None and v_el.text is not None:
                                raw_v = v_el.text
                                if ctype in ("str", "b"):
                                    val = raw_v
                                else:
                                    try:
                                        val = float(raw_v) if "." in raw_v else int(raw_v)
                                    except ValueError:
                                        val = raw_v
                            if val is not None and str(val).strip() != "":
                                row_vals[ci] = val
                                if ci > max_c:
                                    max_c = ci
                        if max_c >= 0:
                            arr = [row_vals.get(i) for i in range(max_c + 1)]
                            rows.append(arr)
                        elem.clear()
                        if len(rows) >= max_rows_per_sheet:
                            break
            out[name] = rows
    return out


def _cell(row: list[Any], idx: int) -> Any:
    return row[idx] if idx < len(row) else None


def normalize_edura_marketing(
    sheets: dict[str, list[list[Any]]],
    ad_entities: list[dict] | None = None,
    min_date_cutoff: str | None = None,
) -> dict[str, Any]:
    """Normalizes EDURA_MARKETING_V1 sheets into canonical PII-free contacts, payments, messages, tracking & quality checks."""
    contacts: dict[str, dict] = {}
    level_events: list[dict] = []
    payments: dict[str, dict] = {}
    messages_agg: dict[tuple, int] = defaultdict(int)
    tracking_seen: dict[str, dict] = {}
    quality_checks: list[dict] = []
    max_date_seen: str | None = None

    today_iso = date.today().isoformat()
    future_date_anomalies = 0
    invalid_sale_tokens = 0
    invalid_mkt_tokens = 0

    def bump_max(d: str | None):
        nonlocal max_date_seen, future_date_anomalies
        if not d:
            return
        if d > today_iso:
            future_date_anomalies += 1
            return
        if max_date_seen is None or d > max_date_seen:
            max_date_seen = d

    # 1. C3 K (Kaiwa Marketing Contacts) — strict PII stripping (skip Col H Name!)
    # Col 20 (U) is a VLOOKUP Contact ID (420xxxxxx); Col 21 (V) is the actual Sale alias! NEVER fallback to Col 20.
    c3k_rows = sheets.get("C3 K") or []
    c3k_dups = 0
    c3k_missing_id = 0
    c3k_seen_ids: set[str] = set()
    for r in c3k_rows[1:]:
        raw_id = _normalize_id(_cell(r, 0))
        mkt_date = _parse_date(_cell(r, 2))
        if not raw_id:
            if mkt_date:
                c3k_missing_id += 1
            continue
        if min_date_cutoff and mkt_date and mkt_date < min_date_cutoff:
            continue
        if raw_id in c3k_seen_ids:
            c3k_dups += 1
        c3k_seen_ids.add(raw_id)
        bump_max(mkt_date)

        raw_mkt = _clean_str(_cell(r, 1), 120)
        marketer = _normalize_marketer(raw_mkt)
        if raw_mkt and not marketer:
            invalid_mkt_tokens += 1
        tracking = _clean_str(_cell(r, 5), 500)
        channel = _normalize_channel(_clean_str(_cell(r, 3), 64), tracking)
        product = _normalize_product(_clean_str(_cell(r, 6), 64), default_prod="kaiwa")
        market = _normalize_market(_clean_str(_cell(r, 10), 128))
        test_raw = _clean_str(_cell(r, 12), 64)
        l4_date = _parse_date(_cell(r, 13))
        l8_flag_val = _parse_amount(_cell(r, 14))
        l8_from_c3k = bool(l8_flag_val is not None and l8_flag_val >= 1)
        l8_date = _parse_date(_cell(r, 16))
        level_raw = _clean_str(_cell(r, 17), 128) or _clean_str(_cell(r, 22), 32)
        level_short = "L8" if l8_from_c3k else _normalize_level(level_raw)
        raw_sale = _clean_str(_cell(r, 21), 120)
        sale_name = _normalize_sale(raw_sale)
        if raw_sale and not sale_name:
            invalid_sale_tokens += 1
        l4_ok = bool((test_raw and test_raw.upper().startswith("T")) or l4_date)
        l5_ok = bool(test_raw and test_raw.upper().startswith("T3"))

        ckey = f"id:{raw_id}"
        row_hash = hashlib.sha256(f"{ckey}|{mkt_date}|{marketer}|{tracking}|{level_short}|{test_raw}".encode()).hexdigest()[:32]
        contacts[ckey] = {
            "contact_key": ckey,
            "source_id": raw_id,
            "source_group": "mkt",
            "mkt_created_at": mkt_date,
            "sale_intake_at": None,
            "marketer_code": marketer,
            "current_sale_code": sale_name,
            "product_code": product,
            "market_code": market,
            "channel": channel,
            "tracking_raw": tracking,
            "current_level": level_short,
            "current_level_raw": level_raw,
            "l4_verified": l4_ok,
            "l4_date": l4_date,
            "l5_verified": l5_ok,
            "l5_date": l4_date if l5_ok else None,
            "test_status_raw": test_raw,
            "time_in_japan_group": "unknown",
            "has_mkt_source": True,
            "has_sale_source": False,
            "provisional_flags": {
                "dedup_rule": "provisional_id_only",
                "l4_test_mapping": "provisional_t_prefix" if l4_ok else None,
            },
            "row_hash": row_hash,
        }
        if mkt_date:
            level_events.append({
                "contact_key": ckey, "level_code": "C3",
                "event_kind": "verified_source_date", "occurred_at": mkt_date, "evidence": "C3 K",
            })
        if l4_ok:
            level_events.append({
                "contact_key": ckey, "level_code": "L4",
                "event_kind": "verified_source_date" if l4_date else "observed_snapshot_change",
                "occurred_at": l4_date, "evidence": f"C3 K:{test_raw}",
            })
        if (level_short == "L8" or l8_from_c3k) and l8_date:
            level_events.append({
                "contact_key": ckey, "level_code": "L8",
                "event_kind": "verified_source_date",
                "occurred_at": l8_date, "evidence": "C3 K:L8_date",
            })
        if tracking and tracking not in tracking_seen:
            tracking_seen[tracking] = classify_ad_name(tracking)

    # 2. Data dưới 3 tháng — enriches time_in_japan_group (strictly strips J..P PII!)
    for r in (sheets.get("Data dưới 3 tháng") or [])[1:]:
        raw_id = _normalize_id(_cell(r, 2))
        if not raw_id:
            continue
        ckey = f"id:{raw_id}"
        tij_raw = _clean_str(_cell(r, 23), 128)
        if ckey in contacts and tij_raw:
            contacts[ckey]["time_in_japan_raw"] = tij_raw
            contacts[ckey]["time_in_japan_group"] = _normalize_time_in_japan(tij_raw)

    # 3. C2B — daily message counts
    for r in (sheets.get("C2B") or []):
        ev_date = _parse_date(_cell(r, 5))
        if not ev_date:
            continue
        if min_date_cutoff and ev_date < min_date_cutoff:
            continue
        bump_max(ev_date)
        marketer = _normalize_marketer(_cell(r, 4)) or "unknown"
        tracking = _clean_str(_cell(r, 8), 500) or "unknown"
        channel, market = _legacy_message_bucket_dimensions(
            _clean_str(_cell(r, 6), 64), _clean_str(_cell(r, 13), 64), tracking,
        )
        messages_agg[(ev_date, marketer, channel, tracking, market)] += 1
        if tracking != "unknown" and tracking not in tracking_seen:
            tracking_seen[tracking] = classify_ad_name(tracking)

    # 4. L8 (Kaiwa — secondary cross-check, is_authoritative=False if L8new is synced; preserved cleanly)
    l8_ref_errors = 0
    l8_occ: dict[tuple[str, str, int], int] = defaultdict(int)
    for r in (sheets.get("L8") or []):
        if _is_error_cell(_cell(r, 7)) or _is_error_cell(_cell(r, 11)):
            l8_ref_errors += 1
        raw_id = _normalize_id(_cell(r, 0))
        amt = _parse_amount(_cell(r, 1))
        paid_at = _parse_date(_cell(r, 2))
        if not raw_id or amt is None or amt <= 0 or not paid_at:
            continue
        if min_date_cutoff and paid_at < min_date_cutoff:
            continue
        bump_max(paid_at)
        marketer = _normalize_marketer(_cell(r, 3))
        market = _normalize_market(_clean_str(_cell(r, 4), 64))
        tracking = _clean_str(_cell(r, 7), 500)
        sale = _normalize_sale(_cell(r, 9))
        channel = _normalize_channel(_clean_str(_cell(r, 11), 64), tracking)
        amt_int = int(round(amt))
        l8_occ[(raw_id, paid_at, amt_int)] += 1
        tx_key = f"mkt_l8:{raw_id}:{paid_at}:{amt_int}:{l8_occ[(raw_id, paid_at, amt_int)]}"
        payments[tx_key] = {
            "tx_key": tx_key,
            "contact_key": f"id:{raw_id}",
            "product_code": "kaiwa",
            "paid_at": paid_at,
            "amount": amt,
            "tuition_due": None,
            "currency": "VND",
            "payment_status": "unknown",
            "payment_status_raw": "mkt_l8_sheet",
            "marketer_code": marketer,
            "sale_code": sale,
            "market_code": market,
            "channel": channel,
            "tracking_raw": tracking,
            "source_sheet": "MKT:L8",
            "is_authoritative": False,  # SALE:L8new is authoritative for Kaiwa to prevent double-counting!
        }

    # 5. L8_JLPT (Authoritative JLPT payments until EDURA_JLPT_MARKETING_V1 is connected!)
    jlpt_na_errors = 0
    jlpt_occ: dict[tuple[str, str, int], int] = defaultdict(int)
    for r in (sheets.get("L8_JLPT") or []):
        if any(_is_error_cell(_cell(r, c)) for c in (20, 23, 24)):
            jlpt_na_errors += 1
        raw_id = _normalize_id(_cell(r, 0))
        paid_at = _parse_date(_cell(r, 4))
        tuition_due = _parse_amount(_cell(r, 10))
        amt = _parse_amount(_cell(r, 11))
        if not raw_id or amt is None or amt <= 0 or not paid_at:
            continue
        if min_date_cutoff and paid_at < min_date_cutoff:
            continue
        bump_max(paid_at)
        status_raw = _clean_str(_cell(r, 12), 128) or ""
        s_low = status_raw.lower()
        if "full" in s_low or "đủ" in s_low or "hoàn thành" in s_low or (tuition_due and tuition_due > 0 and amt >= tuition_due):
            p_status = "full"
        elif "cọc" in s_low or "phần" in s_low or "partial" in s_low or "lần" in s_low or (tuition_due and amt < tuition_due):
            p_status = "partial"
        else:
            p_status = "unknown"
        sale = _normalize_sale(_cell(r, 2))
        # BC tổng (JLPT) filters L8 & DT lũy kế by column Q (index 16), falling back to U (20) only if Q is blank
        marketer = _normalize_marketer(_cell(r, 16)) or _normalize_marketer(_cell(r, 20))
        market = _normalize_market(_clean_str(_cell(r, 19), 64))
        tracking = _clean_str(_cell(r, 23), 500)
        channel = _normalize_channel(_clean_str(_cell(r, 24), 64), tracking)
        amt_int = int(round(amt))
        jlpt_occ[(raw_id, paid_at, amt_int)] += 1
        tx_key = f"mkt_l8_jlpt:{raw_id}:{paid_at}:{amt_int}:{jlpt_occ[(raw_id, paid_at, amt_int)]}"
        payments[tx_key] = {
            "tx_key": tx_key,
            "contact_key": f"id:{raw_id}",
            "product_code": "jlpt",
            "paid_at": paid_at,
            "amount": amt,
            "tuition_due": tuition_due,
            "currency": "VND",
            "payment_status": p_status,
            "payment_status_raw": status_raw or None,
            "marketer_code": marketer,
            "sale_code": sale,
            "market_code": market,
            "channel": channel,
            "tracking_raw": tracking,
            "source_sheet": "MKT:L8_JLPT",
            "is_authoritative": True,
        }

    # Build 7-tier tracking map against known ad_entities (live Meta & TikTok ads/campaigns!)
    tracking_map_rows = _match_tracking_to_ads(tracking_seen, ad_entities or [])
    matched_by_key = {t["tracking_key"]: t for t in tracking_map_rows if t["status"] == "verified"}
    unmapped_count = 0
    for c in contacts.values():
        tr = c.get("tracking_raw")
        if tr and tr in matched_by_key:
            m = matched_by_key[tr]
            c["matched_provider"] = m.get("provider")
            c["matched_campaign_id"] = m.get("campaign_id")
            c["matched_ad_id"] = m.get("ad_id")
            c["match_tier"] = m.get("match_tier")
        elif tr:
            unmapped_count += 1

    # Quality checks
    if c3k_dups > 0:
        quality_checks.append({
            "check_key": "mkt:c3k:duplicate_ids",
            "source_code": "EDURA_MARKETING_V1",
            "category": "duplicate_id",
            "severity": "warning",
            "title": "Duplicate Contact IDs deduplicated in C3 K",
            "detail": f"Detected and deduplicated {c3k_dups} duplicate ID row(s) in C3 K.",
            "affected_count": c3k_dups,
        })
    if l8_ref_errors > 0:
        quality_checks.append({
            "check_key": "mkt:l8:ref_errors",
            "source_code": "EDURA_MARKETING_V1",
            "category": "formula_error",
            "severity": "warning",
            "title": "#REF! formula errors in MKT L8 tracking lookup",
            "detail": f"Found {l8_ref_errors} row(s) with #REF! in L8 sheet; MarCom bypasses broken formulas and cross-joins via contact_key.",
            "affected_count": l8_ref_errors,
        })
    if jlpt_na_errors > 0:
        quality_checks.append({
            "check_key": "mkt:l8_jlpt:na_errors",
            "source_code": "EDURA_MARKETING_V1",
            "category": "formula_error",
            "severity": "warning",
            "title": "#N/A lookup errors in MKT L8_JLPT",
            "detail": f"Found {jlpt_na_errors} row(s) with #N/A in L8_JLPT; JLPT C3 coverage remains provisional until full JLPT contact source is confirmed.",
            "affected_count": jlpt_na_errors,
        })
    if unmapped_count > 0:
        quality_checks.append({
            "check_key": "mkt:tracking:unmapped",
            "source_code": "EDURA_MARKETING_V1",
            "category": "unmapped_tracking",
            "severity": "info",
            "title": "Marketing contacts awaiting verified Ad ID mapping",
            "detail": f"{unmapped_count} contacts have tracking strings not yet matched to an active Meta/TikTok Ad ID. Review in Data Mapping.",
            "affected_count": unmapped_count,
        })

    messages_rows = [
        {
            "event_date": k[0], "product_code": "kaiwa", "marketer_code": k[1], "channel": k[2],
            "tracking_key": k[3], "market_code": k[4], "message_count": cnt,
        }
        for k, cnt in messages_agg.items()
    ]

    return {
        "source_max_date": max_date_seen,
        "contacts": list(contacts.values()),
        "level_events": level_events,
        "payments": list(payments.values()),
        "messages": messages_rows,
        "tracking_map": tracking_map_rows,
        "quality_checks": quality_checks,
        "row_counts": {
            "contacts": len(contacts),
            "payments": len(payments),
            "messages_buckets": len(messages_rows),
            "tracking_keys": len(tracking_map_rows),
        },
    }


def normalize_edura_sale(
    sheets: dict[str, list[list[Any]]],
    ad_entities: list[dict] | None = None,
    min_date_cutoff: str | None = None,
) -> dict[str, Any]:
    """Normalizes EDURA_SALE_V1 sheets (Total, C3, L4, L8new) — fixes thompt/B:H omission, L8 double count & AE/AF shift!"""
    contacts: dict[str, dict] = {}
    level_events: list[dict] = []
    payments: dict[str, dict] = {}
    tracking_seen: dict[str, dict] = {}
    quality_checks: list[dict] = []
    max_date_seen: str | None = None

    today_iso = date.today().isoformat()
    sale_future_anomalies = 0

    def bump_max(d: str | None):
        nonlocal max_date_seen, sale_future_anomalies
        if not d:
            return
        if d > today_iso:
            sale_future_anomalies += 1
            return
        if max_date_seen is None or d > max_date_seen:
            max_date_seen = d

    # Lookup maps from C3 (ID -> Sale) and L4 (ID -> test status/date)
    sale_by_id: dict[str, str] = {}
    c3_dups = 0
    for r in sheets.get("C3") or []:
        rid = _normalize_id(_cell(r, 0))
        sname = _normalize_sale(_cell(r, 1))
        if rid and sname:
            if rid in sale_by_id:
                c3_dups += 1
            sale_by_id[rid] = sname

    for r in (sheets.get("Tên sale") or [])[1:]:
        rid = _normalize_id(_cell(r, 0))
        sname = _normalize_sale(_cell(r, 1))
        if rid and sname and rid not in sale_by_id:
            sale_by_id[rid] = sname

    l4_by_id: dict[str, tuple[str | None, str | None]] = {}
    for r in sheets.get("L4") or []:
        rid = _normalize_id(_cell(r, 0))
        t_status = _clean_str(_cell(r, 1), 64)
        t_date = _parse_date(_cell(r, 2))
        if rid and (t_status or t_date):
            # Prefer highest test stage (T3 > T2.3 > T2.2 > T2.1)
            prev = l4_by_id.get(rid)
            if not prev or (t_status and t_status.upper().startswith("T3")):
                l4_by_id[rid] = (t_status, t_date)

    # Total sheet (Row 0 = 1.0..34.0 indices; Row 1/2 = headers & filter summary; data starts from row 3+)
    total_dups = 0
    missing_tij = 0
    total_rows = sheets.get("Total") or []
    for r in total_rows:
        raw_id = _normalize_id(_cell(r, 2))
        if not raw_id:
            continue
        contact_date = _parse_date(_cell(r, 4))
        intake_date = _parse_date(_cell(r, 1)) or contact_date
        if min_date_cutoff and contact_date and contact_date < min_date_cutoff:
            continue
        bump_max(contact_date)
        bump_max(intake_date)

        ckey = f"id:{raw_id}"
        if ckey in contacts:
            total_dups += 1

        marketer = _normalize_marketer(_cell(r, 3))
        tracking = _clean_str(_cell(r, 7), 500)
        channel = _normalize_channel(_clean_str(_cell(r, 5), 64), tracking)
        source_raw = _clean_str(_cell(r, 6), 128)
        source_group = _normalize_source_group(source_raw, channel, has_mkt=bool(marketer))
        product = _normalize_product(_clean_str(_cell(r, 8), 64))
        market = _normalize_market(_clean_str(_cell(r, 12), 128))
        level_raw = _clean_str(_cell(r, 17), 128) or _clean_str(_cell(r, 25), 32)
        level_short = _normalize_level(level_raw)
        reject_reason = _clean_str(_cell(r, 21), 256)
        occupation = _clean_str(_cell(r, 22), 160)
        tij_raw = _clean_str(_cell(r, 23), 128)
        tij_group = _normalize_time_in_japan(tij_raw)
        if tij_group == "unknown":
            missing_tij += 1

        sale_code = _normalize_sale(_cell(r, 24)) or sale_by_id.get(raw_id)
        test_from_total = _clean_str(_cell(r, 26), 64)
        test_date_total = _parse_date(_cell(r, 27))
        l4_ext = l4_by_id.get(raw_id, (None, None))
        test_raw = test_from_total or l4_ext[0]
        l4_date = test_date_total or l4_ext[1]
        l4_ok = bool(test_raw and test_raw.upper().startswith("T"))
        l5_ok = bool(test_raw and test_raw.upper().startswith("T3"))

        row_hash = hashlib.sha256(f"{ckey}|{intake_date}|{sale_code}|{level_short}|{test_raw}".encode()).hexdigest()[:32]
        contacts[ckey] = {
            "contact_key": ckey,
            "source_id": raw_id,
            "source_group": source_group,
            "mkt_created_at": contact_date if source_group == "mkt" else None,
            "sale_intake_at": intake_date,
            "marketer_code": marketer,
            "current_sale_code": sale_code,
            "product_code": product,
            "market_code": market,
            "channel": channel,
            "tracking_raw": tracking,
            "current_level": level_short,
            "current_level_raw": level_raw,
            "l4_verified": l4_ok,
            "l4_date": l4_date,
            "l5_verified": l5_ok,
            "l5_date": l4_date if l5_ok else None,
            "test_status_raw": test_raw,
            "time_in_japan_group": tij_group,
            "time_in_japan_raw": tij_raw,
            "occupation": occupation,
            "reject_reason": reject_reason,
            "has_mkt_source": source_group == "mkt",
            "has_sale_source": True,
            "provisional_flags": {
                "l4_test_mapping": "provisional_t_prefix" if l4_ok else None,
            },
            "row_hash": row_hash,
        }
        if intake_date:
            level_events.append({
                "contact_key": ckey, "level_code": "L1",
                "event_kind": "verified_source_date", "occurred_at": intake_date, "evidence": "SALE:Total",
            })
        if l4_ok:
            level_events.append({
                "contact_key": ckey, "level_code": "L4",
                "event_kind": "verified_source_date" if l4_date else "observed_snapshot_change",
                "occurred_at": l4_date, "evidence": f"SALE:L4:{test_raw}",
            })
        if l5_ok:
            level_events.append({
                "contact_key": ckey, "level_code": "L5",
                "event_kind": "verified_source_date" if l4_date else "observed_snapshot_change",
                "occurred_at": l4_date, "evidence": f"SALE:L4:{test_raw}",
            })
        if level_short in ("L2", "L3", "L6", "L7", "L8"):
            level_events.append({
                "contact_key": ckey, "level_code": level_short,
                "event_kind": "observed_snapshot_change",
                "occurred_at": None, "evidence": f"SALE:Total:{level_raw}",
            })
        if tracking and tracking not in tracking_seen:
            tracking_seen[tracking] = classify_ad_name(tracking)

    # L8new (Authoritative Kaiwa Payment Transactions — NEVER dedup solely by contact_id!)
    l8new_occ: dict[tuple[str, str, int], int] = defaultdict(int)
    for r in (sheets.get("L8new") or [])[1:]:
        raw_id = _normalize_id(_cell(r, 0))
        amt = _parse_amount(_cell(r, 1))
        paid_at = _parse_date(_cell(r, 2))
        if not raw_id or amt is None or amt <= 0 or not paid_at:
            continue
        if min_date_cutoff and paid_at < min_date_cutoff:
            continue
        bump_max(paid_at)
        ckey = f"id:{raw_id}"
        c_meta = contacts.get(ckey) or {}
        marketer = _normalize_marketer(_cell(r, 3)) or c_meta.get("marketer_code")
        market = _normalize_market(_clean_str(_cell(r, 4), 64))
        sale_code = _normalize_sale(c_meta.get("current_sale_code")) or sale_by_id.get(raw_id)
        # L8new proves a receipt, not partial/full tuition. Total's contact level
        # belongs to its observed snapshot event, not to this transaction.
        amt_int = int(round(amt))
        l8new_occ[(raw_id, paid_at, amt_int)] += 1
        tx_key = f"sale_l8new:{raw_id}:{paid_at}:{amt_int}:{l8new_occ[(raw_id, paid_at, amt_int)]}"
        payments[tx_key] = {
            "tx_key": tx_key,
            "contact_key": ckey,
            "product_code": c_meta.get("product_code") if c_meta.get("product_code") in ("kaiwa", "jlpt") else "kaiwa",
            "paid_at": paid_at,
            "amount": amt,
            "tuition_due": None,
            "currency": "VND",
            "payment_status": "unknown",
            "payment_status_raw": "l8new:receipt_only",
            "marketer_code": marketer,
            "sale_code": sale_code,
            "market_code": market if market != "unknown" else c_meta.get("market_code", "unknown"),
            "channel": c_meta.get("channel") or "unknown",
            "tracking_raw": c_meta.get("tracking_raw"),
            "source_sheet": "SALE:L8new",
            "is_authoritative": True,
        }

    tracking_map_rows = _match_tracking_to_ads(tracking_seen, ad_entities or [])
    matched_by_key = {t["tracking_key"]: t for t in tracking_map_rows if t["status"] == "verified"}
    for c in contacts.values():
        tr = c.get("tracking_raw")
        if tr and tr in matched_by_key:
            m = matched_by_key[tr]
            c["matched_provider"] = m.get("provider")
            c["matched_campaign_id"] = m.get("campaign_id")
            c["matched_ad_id"] = m.get("ad_id")
            c["match_tier"] = m.get("match_tier")

    if total_dups > 0 or c3_dups > 0:
        quality_checks.append({
            "check_key": "sale:dedup:ids",
            "source_code": "EDURA_SALE_V1",
            "category": "duplicate_id",
            "severity": "info",
            "title": "Duplicate IDs normalized in SALE workbook",
            "detail": f"Deduplicated {total_dups} duplicate ID(s) in Total and {c3_dups} overlap row(s) in C3 lookup.",
            "affected_count": total_dups + c3_dups,
        })
    if missing_tij > 0:
        quality_checks.append({
            "check_key": "sale:time_in_japan:missing",
            "source_code": "EDURA_SALE_V1",
            "category": "schema_drift",
            "severity": "warning",
            "title": "High missing rate on Time-in-Japan field",
            "detail": f"{missing_tij} Sale contacts have no Time-in-Japan value; kept explicitly as 'unknown' (never counted as >3 months).",
            "affected_count": missing_tij,
        })

    return {
        "source_max_date": max_date_seen,
        "contacts": list(contacts.values()),
        "level_events": level_events,
        "payments": list(payments.values()),
        "messages": [],
        "tracking_map": tracking_map_rows,
        "quality_checks": quality_checks,
        "row_counts": {
            "contacts": len(contacts),
            "payments": len(payments),
            "tracking_keys": len(tracking_map_rows),
        },
    }


def normalize_edura_jlpt_marketing(
    sheets: dict[str, list[list[Any]]],
    ad_entities: list[dict] | None = None,
    min_date_cutoff: str | None = None,
) -> dict[str, Any]:
    """Normalizes EDURA_JLPT_MARKETING_V1 (1. BC MKT JLPT 2021: C3 J, C2B, L8, L6) with strict PII stripping."""
    contacts: dict[str, dict] = {}
    level_events: list[dict] = []
    payments: dict[str, dict] = {}
    messages_agg: dict[tuple, int] = defaultdict(int)
    tracking_seen: dict[str, dict] = {}
    quality_checks: list[dict] = []
    max_date_seen: str | None = None
    today_iso = date.today().isoformat()

    def bump_max(d: str | None):
        nonlocal max_date_seen
        if not d or d > today_iso:
            return
        if max_date_seen is None or d > max_date_seen:
            max_date_seen = d

    # 1. C3 J (JLPT Marketing Contacts — strips K Name, L Email, M Phone, O Zalo!)
    c3j_dups = 0
    c3j_seen: set[str] = set()
    for r in (sheets.get("C3 J") or [])[1:]:
        raw_id = _normalize_id(_cell(r, 3))
        mkt_date = _parse_date(_cell(r, 5))
        if not raw_id:
            continue
        if min_date_cutoff and mkt_date and mkt_date < min_date_cutoff:
            continue
        if raw_id in c3j_seen:
            c3j_dups += 1
        c3j_seen.add(raw_id)
        bump_max(mkt_date)

        sale_name = _normalize_sale(_cell(r, 2))
        marketer = _normalize_marketer(_cell(r, 4))
        tracking = _clean_str(_cell(r, 8), 500)
        channel = _normalize_channel(_clean_str(_cell(r, 6), 64), tracking)
        market = _normalize_market(_clean_str(_cell(r, 13), 128))
        l6_raw = _clean_str(_cell(r, 17), 64)
        l6_date = _parse_date(_cell(r, 18))
        c3j_l8_flag = _parse_amount(_cell(r, 19))
        l8_from_c3j = bool(c3j_l8_flag is not None and c3j_l8_flag >= 1)
        c3j_l8_date = _parse_date(_cell(r, 21))
        level_raw = _clean_str(_cell(r, 22), 128) or l6_raw
        level_short = "L8" if l8_from_c3j else _normalize_level(level_raw)

        ckey = f"id:{raw_id}"
        row_hash = hashlib.sha256(f"{ckey}|jlpt|{mkt_date}|{marketer}|{tracking}|{level_short}".encode()).hexdigest()[:32]
        contacts[ckey] = {
            "contact_key": ckey,
            "source_id": raw_id,
            "source_group": "mkt",
            "mkt_created_at": mkt_date,
            "sale_intake_at": None,
            "marketer_code": marketer,
            "current_sale_code": sale_name,
            "product_code": "jlpt",
            "market_code": market,
            "channel": channel,
            "tracking_raw": tracking,
            "current_level": level_short,
            "current_level_raw": level_raw,
            "l4_verified": False,
            "l4_date": None,
            "l5_verified": False,
            "l5_date": None,
            "test_status_raw": None,
            "time_in_japan_group": "unknown",
            "has_mkt_source": True,
            "has_sale_source": False,
            "provisional_flags": {"dedup_rule": "provisional_id_only", "source_workbook": "EDURA_JLPT_MARKETING_V1"},
            "row_hash": row_hash,
        }
        if mkt_date:
            level_events.append({
                "contact_key": ckey, "level_code": "C3",
                "event_kind": "verified_source_date", "occurred_at": mkt_date, "evidence": "JLPT_MKT:C3 J",
            })
        if l6_date or (l6_raw and l6_raw.upper().startswith("L6")) or level_short == "L6":
            level_events.append({
                "contact_key": ckey, "level_code": "L6",
                "event_kind": "verified_source_date" if l6_date else "observed_snapshot_change",
                "occurred_at": l6_date, "evidence": f"JLPT_MKT:C3 J:{l6_raw or level_short or 'L6'}",
            })
        if l8_from_c3j and c3j_l8_date:
            level_events.append({
                "contact_key": ckey, "level_code": "L8",
                "event_kind": "verified_source_date",
                "occurred_at": c3j_l8_date, "evidence": "JLPT_MKT:C3 J:L8_date",
            })
        if tracking and tracking not in tracking_seen:
            tracking_seen[tracking] = classify_ad_name(tracking)

    # 2. L6 sheet (enriches L6 milestone for JLPT contacts)
    for r in (sheets.get("L6") or []):
        raw_id = _normalize_id(_cell(r, 2))
        if not raw_id:
            continue
        ckey = f"id:{raw_id}"
        lvl = _normalize_level(_clean_str(_cell(r, 16), 128) or _clean_str(_cell(r, 22), 32))
        if ckey in contacts and lvl == "L6":
            if not contacts[ckey].get("current_level"):
                contacts[ckey]["current_level"] = "L6"
            level_events.append({
                "contact_key": ckey, "level_code": "L6",
                "event_kind": "observed_snapshot_change",
                "occurred_at": None, "evidence": "JLPT_MKT:L6",
            })

    # 3. C2B (JLPT daily message counts — isolated with product_code='jlpt')
    for r in (sheets.get("C2B") or [])[1:]:
        ev_date = _parse_date(_cell(r, 3))
        if not ev_date:
            continue
        if min_date_cutoff and ev_date < min_date_cutoff:
            continue
        bump_max(ev_date)
        marketer = _normalize_marketer(_cell(r, 2)) or "unknown"
        tracking = _clean_str(_cell(r, 6), 500) or "unknown"
        channel, market = _legacy_message_bucket_dimensions(
            _clean_str(_cell(r, 4), 64), _clean_str(_cell(r, 11), 64), tracking,
        )
        messages_agg[(ev_date, marketer, channel, tracking, market)] += 1
        if tracking != "unknown" and tracking not in tracking_seen:
            tracking_seen[tracking] = classify_ad_name(tracking)

    # 4. L8 (Authoritative JLPT Payment Transactions — supersedes IMPORTRANGE MKT:L8_JLPT!)
    jlpt_occ: dict[tuple[str, str, int], int] = defaultdict(int)
    for r in (sheets.get("L8") or []):
        raw_id = _normalize_id(_cell(r, 0))
        paid_at = _parse_date(_cell(r, 4))
        tuition_due = _parse_amount(_cell(r, 10))
        amt = _parse_amount(_cell(r, 11))
        if not raw_id or amt is None or amt <= 0 or not paid_at:
            continue
        if min_date_cutoff and paid_at < min_date_cutoff:
            continue
        bump_max(paid_at)
        status_raw = _clean_str(_cell(r, 12), 128) or ""
        s_low = status_raw.lower()
        if "full" in s_low or "đủ" in s_low or "hoàn thành" in s_low or (tuition_due and tuition_due > 0 and amt >= tuition_due):
            p_status = "full"
        elif "cọc" in s_low or "phần" in s_low or "partial" in s_low or "lần" in s_low or (tuition_due and amt < tuition_due):
            p_status = "partial"
        else:
            p_status = "unknown"
        sale = _normalize_sale(_cell(r, 2))
        # BC tổng (JLPT) filters L8 & DT lũy kế by column Q (index 16), falling back to U (20) only if Q is blank
        marketer = _normalize_marketer(_cell(r, 16)) or _normalize_marketer(_cell(r, 20))
        market = _normalize_market(_clean_str(_cell(r, 19), 64))
        tracking = _clean_str(_cell(r, 23), 500)
        channel = _normalize_channel(_clean_str(_cell(r, 24), 64), tracking)
        amt_int = int(round(amt))
        jlpt_occ[(raw_id, paid_at, amt_int)] += 1
        tx_key = f"jlpt_mkt_l8:{raw_id}:{paid_at}:{amt_int}:{jlpt_occ[(raw_id, paid_at, amt_int)]}"
        payments[tx_key] = {
            "tx_key": tx_key,
            "contact_key": f"id:{raw_id}",
            "product_code": "jlpt",
            "paid_at": paid_at,
            "amount": amt,
            "tuition_due": tuition_due,
            "currency": "VND",
            "payment_status": p_status,
            "payment_status_raw": status_raw or None,
            "marketer_code": marketer,
            "sale_code": sale,
            "market_code": market,
            "channel": channel,
            "tracking_raw": tracking,
            "source_sheet": "JLPT_MKT:L8",
            "is_authoritative": True,
        }
        ckey = f"id:{raw_id}"
        if ckey in contacts:
            if p_status == "full":
                contacts[ckey]["current_level"] = "L8"
            elif p_status == "partial" and contacts[ckey].get("current_level") != "L8":
                contacts[ckey]["current_level"] = "L7"
        level_events.append({
            "contact_key": ckey,
            "level_code": "L8",
            "event_kind": "verified_source_date",
            "occurred_at": paid_at,
            "evidence": f"JLPT_MKT:L8:{status_raw or p_status}",
        })
        if p_status == "partial":
            level_events.append({
                "contact_key": ckey,
                "level_code": "L7",
                "event_kind": "verified_source_date",
                "occurred_at": paid_at,
                "evidence": f"JLPT_MKT:L8:{status_raw or 'partial'}",
            })

    tracking_map_rows = _match_tracking_to_ads(tracking_seen, ad_entities or [])
    for item in tracking_map_rows:
        if item.get("product_code") in (None, "", "unknown"):
            item["product_code"] = "jlpt"
    matched_by_key = {t["tracking_key"]: t for t in tracking_map_rows if t["status"] == "verified"}
    for c in contacts.values():
        tr = c.get("tracking_raw")
        if tr and tr in matched_by_key:
            m = matched_by_key[tr]
            c["matched_provider"] = m.get("provider")
            c["matched_campaign_id"] = m.get("campaign_id")
            c["matched_ad_id"] = m.get("ad_id")
            c["match_tier"] = m.get("match_tier")

    if c3j_dups > 0:
        quality_checks.append({
            "check_key": "jlpt_mkt:c3j:duplicate_ids",
            "source_code": "EDURA_JLPT_MARKETING_V1",
            "category": "duplicate_id",
            "severity": "info",
            "title": "Duplicate Contact IDs deduplicated in JLPT C3 J",
            "detail": f"Detected and deduplicated {c3j_dups} duplicate ID row(s) in C3 J.",
            "affected_count": c3j_dups,
        })

    messages_rows = [
        {
            "event_date": k[0], "product_code": "jlpt", "marketer_code": k[1], "channel": k[2],
            "tracking_key": k[3], "market_code": k[4], "message_count": cnt,
        }
        for k, cnt in messages_agg.items()
    ]

    return {
        "source_max_date": max_date_seen,
        "contacts": list(contacts.values()),
        "level_events": level_events,
        "payments": list(payments.values()),
        "messages": messages_rows,
        "tracking_map": tracking_map_rows,
        "quality_checks": quality_checks,
        "row_counts": {
            "contacts": len(contacts),
            "payments": len(payments),
            "messages_buckets": len(messages_rows),
            "tracking_keys": len(tracking_map_rows),
        },
    }


def _parse_ddmm_with_my(raw_date: Any, raw_my: Any) -> str | None:
    """Parses DD/MM or full date serial using 'MM/YYYY' column X as year fallback."""
    direct = _parse_date(raw_date)
    if direct:
        return direct
    s = _clean_str(raw_date, 32) or ""
    m_dm = re.match(r"^(\d{1,2})/(\d{1,2})$", s)
    if not m_dm:
        return None
    day, month = int(m_dm.group(1)), int(m_dm.group(2))
    my = _clean_str(raw_my, 32) or ""
    m_my = re.match(r"^(\d{1,2})/(\d{4})$", my)
    year = int(m_my.group(2)) if m_my else None
    if year is None or not (1 <= month <= 12) or not (1 <= day <= 31):
        return None
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        return None


def normalize_edura_jlpt_sale(
    sheets: dict[str, list[list[Any]]],
    *,
    ad_entities: list[dict] | None = None,
    min_date_cutoff: str | None = None,
) -> dict[str, Any]:
    """Normalizes EDURA_JLPT_SALE_V1 (Edura_ Sales_MKT_HỌP 2026: Tổng JLPT + JLPT.<sale> owner mapping) with strict PII stripping."""
    sale_owner_by_id: dict[str, tuple[str, str | None]] = {}
    for sheet_name, rows in sheets.items():
        if not sheet_name.startswith("JLPT."):
            continue
        sale_code = _normalize_sale(sheet_name.split(".", 1)[1])
        if not sale_code:
            continue
        for r in rows[1:]:
            intake_raw = _cell(r, 0)
            raw_id = _normalize_id(_cell(r, 1))
            if not raw_id:
                continue
            intake_date = _parse_date(intake_raw)
            if raw_id not in sale_owner_by_id or (intake_date and not sale_owner_by_id[raw_id][1]):
                sale_owner_by_id[raw_id] = (sale_code, intake_date)

    contacts: dict[str, dict[str, Any]] = {}
    level_events: list[dict[str, Any]] = []
    tracking_seen: dict[str, dict[str, Any]] = {}
    quality_checks: list[dict[str, Any]] = []
    max_date_seen: str | None = None

    def bump_max(d: str | None) -> None:
        nonlocal max_date_seen
        if d and (max_date_seen is None or d > max_date_seen):
            max_date_seen = d

    for r in (sheets.get("Tổng JLPT") or [])[1:]:
        raw_id = _normalize_id(_cell(r, 2))
        if not raw_id:
            continue
        my_raw = _cell(r, 23)
        mkt_date = _parse_ddmm_with_my(_cell(r, 4), my_raw)
        intake_date = _parse_ddmm_with_my(_cell(r, 1), my_raw)
        owner_info = sale_owner_by_id.get(raw_id)
        sale_code = owner_info[0] if owner_info else None
        if not intake_date and owner_info and owner_info[1]:
            intake_date = owner_info[1]
        # In Edura_ Sales_MKT_HỌP 2026 (`Báo cáo. Contacts phát sinh_JLPT`), column B (`Ngày nhận cts`)
        # is blank for most JLPT rows and Sale reports filter on column E (`Ngày phát sinh CTS`).
        if not intake_date and mkt_date:
            intake_date = mkt_date

        ref_date = mkt_date or intake_date
        if min_date_cutoff and ref_date and ref_date < min_date_cutoff:
            continue
        bump_max(mkt_date)
        bump_max(intake_date)

        marketer = _clean_str(_normalize_marketer(_cell(r, 3)), 128)
        sale_code = _clean_str(sale_code, 128)
        raw_id = raw_id[:150]
        tracking = _clean_str(_cell(r, 7), 500)
        channel = _normalize_channel(_clean_str(_cell(r, 5), 64), tracking)
        source_group = _normalize_source_group(_clean_str(_cell(r, 6), 128), channel, has_mkt=False)
        market = _normalize_market(_clean_str(_cell(r, 12), 64))
        level_raw = _clean_str(_cell(r, 16), 128)
        level_short = _normalize_level(_clean_str(_cell(r, 22), 32) or level_raw)
        reject_reason = _clean_str(_cell(r, 19), 200) or _clean_str(_cell(r, 25), 200)

        ckey = f"id:{raw_id}"
        row_hash = hashlib.sha256(
            "|".join(str(x) for x in (
                ckey, "jlpt_sale", mkt_date, intake_date, marketer, sale_code, channel,
                market, tracking, level_short, level_raw, reject_reason,
            )).encode()
        ).hexdigest()[:32]
        contacts[ckey] = {
            "contact_key": ckey,
            "source_id": raw_id,
            "source_group": source_group,
            "mkt_created_at": mkt_date,
            "sale_intake_at": intake_date,
            "marketer_code": marketer,
            "current_sale_code": sale_code,
            "product_code": "jlpt",
            "market_code": market,
            "channel": channel,
            "tracking_raw": tracking,
            "current_level": level_short,
            "current_level_raw": level_raw,
            "l4_verified": bool(level_short in ("L4", "L5", "L6", "L7", "L8")),
            "l4_date": None,
            "l5_verified": bool(level_short in ("L5", "L6", "L7", "L8")),
            "l5_date": None,
            "test_status_raw": None,
            "time_in_japan_group": "unknown",
            "reject_reason": reject_reason,
            "has_mkt_source": False,
            "has_sale_source": True,
            "provisional_flags": {
                "dedup_rule": "provisional_id_only",
                "source_workbook": "EDURA_JLPT_SALE_V1",
            },
            "row_hash": row_hash,
        }
        if intake_date:
            level_events.append({
                "contact_key": ckey,
                "level_code": "L1",
                "event_kind": "verified_source_date",
                "occurred_at": intake_date,
                "evidence": "JLPT_SALE:Tong_JLPT",
            })
        if level_short in ("C3", "L1", "L2", "L3", "L4", "L5", "L6", "L7", "L8"):
            # Mirror `Báo cáo. Contacts phát sinh_JLPT` R14..R21 cumulative snapshot funnel (L2..L6)
            # using observed_snapshot_change (occurred_at=None) so historical milestone dates are never fabricated.
            funnel_order = ("L2", "L3", "L4", "L5", "L6")
            if level_short in funnel_order:
                upto = funnel_order[: funnel_order.index(level_short) + 1]
            elif level_short in ("L7", "L8"):
                upto = (*funnel_order, level_short)
            else:
                upto = (level_short,)
            for lvl_code in upto:
                level_events.append({
                    "contact_key": ckey,
                    "level_code": lvl_code,
                    "event_kind": "observed_snapshot_change",
                    "occurred_at": None,
                    "evidence": f"JLPT_SALE:Tong_JLPT:{level_raw or level_short}"[:250],
                })
        if tracking and tracking not in tracking_seen:
            tracking_seen[tracking] = classify_ad_name(tracking)

    tracking_map_rows = _match_tracking_to_ads(tracking_seen, ad_entities or [])
    for item in tracking_map_rows:
        if item.get("product_code") in (None, "", "unknown"):
            item["product_code"] = "jlpt"
    matched_by_key = {t["tracking_key"]: t for t in tracking_map_rows if t["status"] == "verified"}
    for c in contacts.values():
        tr = c.get("tracking_raw")
        if tr and tr in matched_by_key:
            c["matched_provider"] = matched_by_key[tr]["provider"]
            c["matched_campaign_id"] = matched_by_key[tr]["campaign_id"]
            c["matched_ad_id"] = matched_by_key[tr]["ad_id"]
            c["match_tier"] = matched_by_key[tr]["match_tier"]

    sale_mapped = sum(1 for c in contacts.values() if c.get("current_sale_code"))
    quality_checks.append({
        "check_key": "jlpt_sale:owner_coverage",
        "source_code": "EDURA_JLPT_SALE_V1",
        "category": "reconciliation_diff",
        "severity": "info",
        "title": "JLPT Sale owner tab mapping",
        "detail": f"Matched {sale_mapped}/{len(contacts)} JLPT Sale contacts to individual JLPT.<sale> tabs.",
        "affected_count": len(contacts),
    })

    return {
        "source_max_date": max_date_seen,
        "contacts": list(contacts.values()),
        "level_events": level_events,
        "payments": [],
        "messages": [],
        "tracking_map": tracking_map_rows,
        "quality_checks": quality_checks,
        "row_counts": {
            "contacts": len(contacts),
            "sale_mapped": sale_mapped,
            "tracking_keys": len(tracking_map_rows),
        },
    }


_COPY_PREFIX_RE = re.compile(
    r"^(?:(?:Bản\s+sao(?:\s+số\s+\d+)?\s+của|Copy(?:\s+\d+)?\s+of)\s+)+",
    re.IGNORECASE,
)


def _strip_copy_prefix(name: str) -> str:
    return _COPY_PREFIX_RE.sub("", name.strip()).strip()


def _match_tracking_to_ads(tracking_seen: dict[str, dict], ad_entities: list[dict]) -> list[dict]:
    """Runs Tiers 1, 3, 5, and 6 matching of Sheet tracking strings against live Meta/TikTok ad_entities.
    When multiple child Ads/Campaigns share the exact same tracking name inside one unambiguous Account
    (standard EDURA practice on Meta/TikTok), verifies Account (and Campaign if unique) without
    arbitrarily fabricating a single child Ad ID."""
    by_entity_id: dict[str, list[dict]] = defaultdict(list)
    by_name_lower: dict[str, list[dict]] = defaultdict(list)
    campaigns_by_name: dict[str, list[dict]] = defaultdict(list)

    for ent in ad_entities:
        eid = str(ent.get("entity_id") or "").strip()
        ename = _strip_copy_prefix(str(ent.get("name") or ""))
        lvl = ent.get("entity_level")
        if eid and lvl in ("ad", "campaign"):
            by_entity_id[eid].append(ent)
        if ename:
            low = ename.lower()
            if lvl == "ad":
                by_name_lower[low].append(ent)
            elif lvl == "campaign":
                campaigns_by_name[low].append(ent)

    out: list[dict] = []
    for tkey, cls in tracking_seen.items():
        low = _strip_copy_prefix(tkey).lower()
        row = {
            "tracking_key": tkey,
            "provider": cls.get("provider"),
            "account_id": None,
            "campaign_id": None,
            "adset_id": None,
            "ad_id": None,
            "ad_name": None,
            "match_tier": 5,
            "confidence": 0.45,
            "status": "suggested",
            "product_code": cls.get("product_code") or "unknown",
            "market_code": cls.get("market_code") or "unknown",
            "marketer_code": cls.get("marketer_code"),
            "page_code": cls.get("page_code"),
            "campaign_purpose": cls.get("campaign_purpose"),
            "classification_status": cls.get("classification_status"),
        }
        candidates = by_entity_id.get(tkey.strip()) or by_name_lower.get(low) or campaigns_by_name.get(low) or []
        if len(candidates) == 1:
            ent = candidates[0]
            is_ad = ent["entity_level"] == "ad"
            exact_id = tkey.strip() in by_entity_id
            ad_classification = classify_ad_name(ent.get("name"), provider=ent["provider"]) if is_ad else {}
            row.update({
                "provider": ent["provider"],
                "account_id": ent["account_id"],
                "campaign_id": ent.get("parent_campaign_id") if is_ad else ent["entity_id"],
                "adset_id": ent.get("parent_adset_id"),
                "ad_id": ent["entity_id"] if is_ad else None,
                "ad_name": ent.get("name"),
                "match_tier": 1 if exact_id else 3,
                "confidence": 1.0 if exact_id else (0.95 if is_ad else 0.92),
                "status": "verified",
                "marketer_code": ad_classification.get("marketer_code") or row["marketer_code"],
                "page_code": ad_classification.get("page_code") or row["page_code"],
                "campaign_purpose": ad_classification.get("campaign_purpose") or row["campaign_purpose"],
                "classification_status": ad_classification.get("classification_status", "campaign_only"),
            })
        elif candidates:
            # Multiple ads/campaigns share the same tracking code: verify unambiguous parent Account / Campaign
            # without inventing child Ad attribution.
            unique_accounts = {(e.get("provider"), e.get("account_id")) for e in candidates if e.get("account_id")}
            unique_campaigns = {
                (e.get("provider"), e.get("account_id"), e.get("parent_campaign_id") if e.get("entity_level") == "ad" else e.get("entity_id"))
                for e in candidates
                if (e.get("parent_campaign_id") if e.get("entity_level") == "ad" else e.get("entity_id"))
            }
            if len(unique_accounts) == 1:
                prov, acct_id = next(iter(unique_accounts))
                camp_id = next(iter(unique_campaigns))[2] if len(unique_campaigns) == 1 else None
                row.update({
                    "provider": prov,
                    "account_id": acct_id,
                    "campaign_id": camp_id,
                    "ad_id": None,
                    "ad_name": _strip_copy_prefix(tkey),
                    "match_tier": 3,
                    "confidence": 0.92 if camp_id else 0.88,
                    "status": "verified",
                    "classification_status": "campaign_only" if camp_id else "account_only",
                })
            else:
                row["classification_status"] = "ambiguous_identity"
        elif len(low) >= 10:
            suggestions = [
                ent
                for campaign, entities in campaigns_by_name.items()
                if low in campaign or campaign in low
                for ent in entities
            ]
            if len(suggestions) == 1:
                ent = suggestions[0]
                row.update({
                    "provider": ent["provider"],
                    "account_id": ent["account_id"],
                    "campaign_id": ent["entity_id"],
                    "ad_name": ent.get("name"),
                    "match_tier": 6,
                    "confidence": 0.7,
                })
        out.append(row)
    return out


def _chunked(items: list, size: int):
    for i in range(0, len(items), size):
        yield items[i : i + size]


def sync_v6_business_source(
    token: str,
    tenant: str,
    template_code: str,
    source_kind: str,
    name: str,
    sheets_data: dict[str, list[list[Any]]] | None = None,
    local_xlsx_path: Path | None = None,
    spreadsheet_url: str | None = None,
    spreadsheet_id: str | None = None,
    auth_mode: str = "service_account",
    sync_interval_minutes: int = 5,
    min_date_cutoff: str | None = "2026-09-01",
) -> dict[str, Any]:
    """Parses live Google Sheets or local EDURA XLSX and persists atomically in chunks to PostgreSQL."""
    if template_code not in ("EDURA_MARKETING_V1", "EDURA_SALE_V1", "EDURA_JLPT_MARKETING_V1", "EDURA_JLPT_SALE_V1"):
        raise ValueError(f"Unsupported template_code: {template_code}")

    if sheets_data is None:
        if local_xlsx_path is None or not local_xlsx_path.is_file():
            raise ValueError(f"Local workbook not found for {template_code}")
        wanted = (
            ["C3 K", "C2B", "L8", "L8_JLPT", "Data dưới 3 tháng", "Tên ads"]
            if template_code == "EDURA_MARKETING_V1"
            else ["C3 J", "C2B", "L8", "L6"]
            if template_code == "EDURA_JLPT_MARKETING_V1"
            else ["Total", "C3", "Tên sale", "L4", "L8new"]
        )
        sheets_data = read_xlsx_sheets(local_xlsx_path, wanted)

    # Fetch live Meta/TikTok ad_entities for Tier 1 / Tier 3 / Tier 6 matching!
    ad_entities = fetch_paginated(
        token,
        "v_ad_entities",
        "provider,account_id,entity_level,entity_id,name,parent_campaign_id,parent_adset_id",
        "provider,entity_level",
        tenant_id=f"eq.{tenant}",
        source_type="eq.live",
        entity_level="in.(campaign,ad)",
    )

    normalized = (
        normalize_edura_marketing(sheets_data, ad_entities=ad_entities, min_date_cutoff=min_date_cutoff)
        if template_code == "EDURA_MARKETING_V1"
        else normalize_edura_jlpt_marketing(sheets_data, ad_entities=ad_entities, min_date_cutoff=min_date_cutoff)
        if template_code == "EDURA_JLPT_MARKETING_V1"
        else normalize_edura_jlpt_sale(sheets_data, ad_entities=ad_entities, min_date_cutoff=min_date_cutoff)
        if template_code == "EDURA_JLPT_SALE_V1"
        else normalize_edura_sale(sheets_data, ad_entities=ad_entities, min_date_cutoff=min_date_cutoff)
    )

    # Prevent double-counting JLPT payments: if authoritative JLPT_MKT:L8 already exists, keep MKT:L8_JLPT non-authoritative
    if template_code == "EDURA_MARKETING_V1":
        jlpt_direct = fetch_paginated(
            token, "v_business_payments", "tx_key", "tx_key.asc",
            tenant_id=f"eq.{tenant}", source_sheet="eq.JLPT_MKT:L8", is_authoritative="eq.true", limit="1",
        )
        if jlpt_direct:
            for p in normalized["payments"]:
                if p.get("source_sheet") == "MKT:L8_JLPT":
                    p["is_authoritative"] = False
    protected_tracking = {
        row["tracking_key"]: row
        for row in fetch_paginated(
            token, "v_ad_tracking_map",
            "tracking_key,provider,campaign_id,ad_id,match_tier,status",
            "tracking_key.asc", tenant_id=f"eq.{tenant}",
            **{"or": "(match_tier.eq.7,status.eq.rejected)"},
        )
    }
    for contact in normalized["contacts"]:
        manual = protected_tracking.get(contact.get("tracking_raw"))
        if manual is not None:
            verified = manual["status"] == "verified"
            contact.update({
                "matched_provider": manual["provider"] if verified else None,
                "matched_campaign_id": manual["campaign_id"] if verified else None,
                "matched_ad_id": manual["ad_id"] if verified else None,
                "match_tier": manual["match_tier"] if verified else None,
            })

    source_meta = {
        "source_kind": source_kind,
        "template_code": template_code,
        "name": name,
        "spreadsheet_url": spreadsheet_url or "",
        "spreadsheet_id": spreadsheet_id or "",
        "auth_mode": auth_mode,
        "sync_interval_minutes": sync_interval_minutes,
        "source_max_date": normalized.get("source_max_date") or "",
        "row_counts": normalized.get("row_counts") or {},
        "metadata": {"min_date_cutoff": min_date_cutoff, "sheets_ingested": sorted(sheets_data.keys())},
    }

    # Strict batch deduplication matching every PostgreSQL ON CONFLICT key (prevents SQLSTATE 21000)
    contacts = list({str(c.get("contact_key") or "").strip(): c for c in normalized["contacts"] if str(c.get("contact_key") or "").strip()}.values())
    level_events = list({
        (str(e.get("contact_key") or "").strip(), str(e.get("level_code") or ""), str(e.get("event_kind") or "")): e
        for e in normalized["level_events"]
        if str(e.get("contact_key") or "").strip()
    }.values())
    payments = list({str(p.get("tx_key") or "").strip(): p for p in normalized["payments"] if str(p.get("tx_key") or "").strip()}.values())
    msg_dedup: dict[tuple[str, str, str, str, str, str], dict] = {}
    for m in normalized["messages"]:
        mk = (
            str(m.get("event_date") or ""),
            (str(m.get("product_code") or "").strip() or "kaiwa"),
            (str(m.get("marketer_code") or "").strip() or "unknown"),
            (str(m.get("channel") or "").strip() or "unknown"),
            (str(m.get("tracking_key") or "").strip() or "unknown")[:512],
            (str(m.get("market_code") or "").strip() or "unknown"),
        )
        if not mk[0]:
            continue
        if mk in msg_dedup:
            msg_dedup[mk]["message_count"] = int(msg_dedup[mk].get("message_count") or 0) + int(m.get("message_count") or 0)
        else:
            msg_dedup[mk] = {
                "event_date": mk[0],
                "product_code": mk[1],
                "marketer_code": mk[2],
                "channel": mk[3],
                "tracking_key": mk[4],
                "market_code": mk[5],
                "message_count": int(m.get("message_count") or 0),
            }
    messages = list(msg_dedup.values())
    tracking_map_by_key = {t["tracking_key"][:512]: t for t in normalized["tracking_map"]}
    tracking_map = [item for key, item in tracking_map_by_key.items() if key not in protected_tracking]
    quality_checks = list({str(q.get("check_key") or "").strip(): q for q in normalized["quality_checks"] if str(q.get("check_key") or "").strip()}.values())
    classification_counts = Counter(item["classification_status"] for item in tracking_map)
    for status, title in (
        ("provider_conflict", "Tên quảng cáo khác nền tảng gốc"),
        ("ambiguous_identity", "Tracking trùng nhiều quảng cáo hoặc chiến dịch"),
        ("unknown_dimension", "Mã Marketing hoặc Page chưa được xác minh"),
    ):
        if classification_counts[status]:
            quality_checks.append({
                "check_key": f"{template_code}:tracking:{status}",
                "source_code": template_code,
                "category": "unmapped_tracking",
                "severity": "warning",
                "title": title,
                "detail": "Cần rà soát mã hoặc định danh quảng cáo trong nguồn tracking.",
                "affected_count": classification_counts[status],
            })

    totals = {
        "contacts_changed": 0, "events_changed": 0, "payments_changed": 0,
        "messages_changed": 0, "tracking_changed": 0, "checks_changed": 0,
        "messages_pruned": 0, "payments_pruned": 0,
    }
    chunk_size = 1200
    sync_started_at = datetime.now(timezone.utc).isoformat()

    # Only prune stale buckets/payments for products & sheets that actually yielded > 0 valid rows in this sync
    prune_message_product = None
    if messages:
        prune_message_product = "jlpt" if template_code == "EDURA_JLPT_MARKETING_V1" else "kaiwa"
    prune_payment_sheets = sorted({str(p.get("source_sheet") or "") for p in payments if p.get("source_sheet")})

    # First call writes source + quality checks + tracking + first chunk of contacts/payments/messages
    c_chunks = list(_chunked(contacts, chunk_size)) or [[]]
    e_chunks = list(_chunked(level_events, chunk_size)) or [[]]
    p_chunks = list(_chunked(payments, chunk_size)) or [[]]
    m_chunks = list(_chunked(messages, chunk_size)) or [[]]
    t_chunks = list(_chunked(tracking_map, chunk_size)) or [[]]

    max_iters = max(len(c_chunks), len(e_chunks), len(p_chunks), len(m_chunks), len(t_chunks))
    last_res = {}
    for i in range(max_iters):
        is_final = i == max_iters - 1
        rpc_payload: dict[str, Any] = {
            "p_tenant_id": tenant,
            "p_source": source_meta,
            "p_contacts": c_chunks[i] if i < len(c_chunks) else [],
            "p_level_events": e_chunks[i] if i < len(e_chunks) else [],
            "p_payments": p_chunks[i] if i < len(p_chunks) else [],
            "p_messages": m_chunks[i] if i < len(m_chunks) else [],
            "p_tracking_map": t_chunks[i] if i < len(t_chunks) else [],
            "p_quality_checks": quality_checks if i == 0 else [],
        }
        if is_final and (prune_message_product or prune_payment_sheets):
            rpc_payload.update({
                "p_prune_stale": True,
                "p_sync_started_at": sync_started_at,
                "p_min_date": min_date_cutoff,
                "p_prune_message_product": prune_message_product,
                "p_prune_payment_sheets": prune_payment_sheets,
            })
        res = supabase_request("rpc/ingest_v6_business_sync", token, rpc_payload)
        last_res = res
        for k in totals:
            totals[k] += int(res.get(k) or 0)

    return {
        "ok": True,
        "templateCode": template_code,
        "sourceId": last_res.get("source_id"),
        "sourceMaxDate": normalized.get("source_max_date"),
        "sheetsParsed": sorted(sheets_data.keys()),
        "rowCounts": normalized.get("row_counts"),
        "persisted": totals,
    }
