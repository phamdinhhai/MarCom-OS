"""Validate Ads/Sales exports and optionally commit valid rows through Supabase."""

import argparse
import csv
import io
import json
import os
import re
import sys
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

MAX_BYTES = 1_048_576
MAX_ROWS = 1000

ADS_REQUIRED = dict(
    date="source_date", source="source_name", account="account_id",
    timezone="source_timezone", currency="currency", spend="spend",
)
ADS_OPTIONAL = dict(
    impressions="impressions", clicks="clicks",
    platform_conversions="platform_conversions", platform_value="platform_value",
)
SALES_REQUIRED = dict(
    order_id="external_order_id", source="source_name", store="store_id",
    status="status", amount="gross", currency="currency", placed_at="placed_at",
)
SALES_OPTIONAL = dict(
    paid_at="paid_at", refund_amount="refund_amount", net_cogs="net_cogs",
    fees="fees", other_variable_cost="other_variable_cost",
)
PAID_STATUSES = {"paid", "fulfilled", "partially_refunded", "refunded"}
UNPAID_STATUSES = {"pending", "unpaid", "cancelled"}


class InvalidField(ValueError):
    def __init__(self, field, message):
        super().__init__(message)
        self.field = field


def text_field(row, field):
    value = row[field]
    if not value or len(value) > 128 or any(ord(char) < 32 for char in value):
        raise InvalidField(field, "expected 1 to 128 characters without control characters")
    return value


def amount(row, field, required=False):
    value = row.get(field, "")
    if not value and not required:
        return None
    if not re.fullmatch(r"[0-9]{1,18}(\.[0-9]{1,6})?", value):
        raise InvalidField(field, "expected a non-negative decimal with up to six fractional digits")
    return value


def count(row, field):
    value = row.get(field, "")
    if not value:
        return None
    if not re.fullmatch(r"[0-9]{1,19}", value) or int(value) > 2**63 - 1:
        raise InvalidField(field, "expected a non-negative 64-bit integer")
    return int(value)


def timestamp(row, field, required=False):
    value = row.get(field, "")
    if not value and not required:
        return None
    try:
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-](0\d|1\d|2[0-3]):[0-5]\d)", value, re.ASCII):
            raise ValueError
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise InvalidField(field, "expected an ISO timestamp with an explicit offset") from None


def validate(kind, row):
    currency = row["currency"].upper()
    if not re.fullmatch("[A-Z]{3}", currency):
        raise InvalidField("currency", "expected a three-letter currency code")
    source = text_field(row, "source")

    if kind == "ads":
        try:
            day = date.fromisoformat(row["date"]).isoformat()
        except ValueError:
            raise InvalidField("date", "expected an ISO calendar date") from None
        if day != row["date"]:
            raise InvalidField("date", "expected YYYY-MM-DD")
        timezone = text_field(row, "timezone")
        if not re.fullmatch(r"(UTC|[A-Za-z0-9_+-]+(/[A-Za-z0-9_+-]+)+)", timezone):
            raise InvalidField("timezone", "expected a named timezone such as Asia/Ho_Chi_Minh")
        account = text_field(row, "account")
        return (source, account, day), dict(
            source_name=source, account_id=account, source_date=day, source_timezone=timezone,
            currency=currency, spend=amount(row, "spend", required=True),
            impressions=count(row, "impressions"), clicks=count(row, "clicks"),
            platform_conversions=amount(row, "platform_conversions"),
            platform_value=amount(row, "platform_value"),
        )

    order_id = text_field(row, "order_id")
    store = text_field(row, "store")
    status = row["status"].lower()
    if status == "canceled":
        status = "cancelled"
    if status not in PAID_STATUSES | UNPAID_STATUSES:
        raise InvalidField("status", "unsupported order status")
    placed_at = timestamp(row, "placed_at", required=True)
    paid_at = timestamp(row, "paid_at", required=status in PAID_STATUSES)
    if paid_at is not None and paid_at < placed_at:
        raise InvalidField("paid_at", "must be at or after placed_at")
    gross = amount(row, "amount", required=True)
    refund = amount(row, "refund_amount")
    if refund is not None:
        refund_value, gross_value = Decimal(refund), Decimal(gross)
        if refund_value > gross_value:
            raise InvalidField("refund_amount", "must be at most the gross amount")
        if status == "refunded" and refund_value != gross_value:
            raise InvalidField("refund_amount", "must equal gross for a fully refunded order")
        if status == "partially_refunded" and not 0 < refund_value < gross_value:
            raise InvalidField("refund_amount", "must be positive and less than gross for a partial refund")
    return (source, store, order_id), dict(
        source_name=source, store_id=store, external_order_id=order_id,
        status=status, currency=currency, gross=gross, refund_amount=refund,
        placed_at=placed_at.isoformat(), paid_at=paid_at.isoformat() if paid_at else None,
        net_cogs=amount(row, "net_cogs"), fees=amount(row, "fees"),
        other_variable_cost=amount(row, "other_variable_cost"),
    )


def read_csv(kind, path):
    with path.open("rb") as handle:
        payload = handle.read(MAX_BYTES + 1)
    return parse_csv(kind, payload)


def parse_csv(kind, payload):
    if kind not in ("ads", "sales"):
        raise ValueError("Unknown CSV type")
    if len(payload) > MAX_BYTES:
        raise ValueError("CSV exceeds 1 MiB")
    stream = io.StringIO(payload.decode("utf-8-sig"), newline="")
    reader = csv.reader(stream, strict=True)
    header = next(reader, [])
    required, optional = (ADS_REQUIRED, ADS_OPTIONAL) if kind == "ads" else (SALES_REQUIRED, SALES_OPTIONAL)
    names = set(header)
    if len(names) != len(header) or not required.keys() <= names or names - (required.keys() | optional.keys()):
        raise ValueError("CSV header is missing required columns or contains extra or duplicate columns")

    records, rejected, seen = [], [], set()
    for index, fields in enumerate(reader, start=1):
        if index > MAX_ROWS:
            raise ValueError("CSV exceeds 1000 rows")
        try:
            if len(fields) != len(header):
                raise InvalidField("row", "field count does not match the header")
            row = dict(zip(header, (field.strip() for field in fields)))
            key, record = validate(kind, row)
            if key in seen:
                raise InvalidField("row", "duplicate record grain")
            seen.add(key)
            records.append(record)
        except InvalidField as exc:
            rejected.append(dict(line=reader.line_num, field=exc.field, message=str(exc)))
    return records, rejected


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def supabase_request(path, access_token, payload=None):
    local_rest = os.environ.get("MARCOM_LOCAL_REST_URL")
    base = urlsplit(local_rest or os.environ.get("SUPABASE_URL", ""))
    key = os.environ.get("SUPABASE_ANON_KEY")
    loopback = base.hostname in ("localhost", "127.0.0.1", "::1")
    valid_scheme = base.scheme == "https" or (base.scheme == "http" and loopback)
    if (not valid_scheme or not base.hostname or base.username or base.password or
            base.path not in ("", "/") or base.query or base.fragment or
            (local_rest and not loopback) or (not key and not local_rest) or not access_token):
        raise ValueError("A Supabase REST endpoint and authenticated session are required")
    prefix = "/" if local_rest else "/rest/v1/"
    request = Request(
        base.geturl().rstrip("/") + prefix + path,
        data=None if payload is None else json.dumps(payload).encode(),
        headers={"apikey": key or "", "Authorization": "Bearer " + access_token, "Content-Type": "application/json"},
    )
    with build_opener(NoRedirect()).open(request, timeout=30) as response:
        return json.load(response, parse_float=Decimal)


def commit(connection, kind, rows):
    try:
        return supabase_request(
            "rpc/import_csv_rows", os.environ.get("MARCOM_ACCESS_TOKEN"),
            dict(p_connection_id=connection, p_kind=kind, p_rows=rows),
        )
    except HTTPError as exc:
        raise ValueError(f"Supabase import rejected (HTTP {exc.code})") from None
    except (URLError, TimeoutError):
        raise ValueError("Supabase import request failed") from None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=("ads", "sales"))
    parser.add_argument("input", type=Path)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true")
    mode.add_argument("--commit", metavar="CSV_CONNECTION_ID")
    args = parser.parse_args()

    try:
        records, rejected = read_csv(args.kind, args.input)
        summary = dict(source_type="csv", mode="commit" if args.commit else "dry-run",
                       valid_count=len(records), rejected_count=len(rejected), changed_rows=0)
        for record in rejected:
            print(json.dumps(record), file=sys.stderr)
        if args.commit and records:
            summary["changed_rows"] = commit(args.commit, args.kind, records)
    except (ValueError, UnicodeError, OSError, csv.Error) as exc:
        print(f"CSV import failed: {exc}" if isinstance(exc, ValueError) else "CSV input is unreadable or malformed", file=sys.stderr)
        return 1

    print(json.dumps(summary, sort_keys=True))
    return 2 if rejected else 0


if __name__ == "__main__":
    raise SystemExit(main())
