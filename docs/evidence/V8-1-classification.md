# V8.1 EDURA source and classification audit

Baseline `a5418ac723d906641adc519f1b7251be5e497d8d`. The audit opened the two Owner workbooks read-only and queried the existing `marcom-engine-db` with SELECT statements. It recorded counts and coverage without retaining contacts, workbook files, connection IDs or provider credentials.

## Owner workbooks

The Marketing workbook contains `BC tổng (Kaiwa)`, `Link tracking`, `Copy of Link tracking`, `Chi phí K`, `C2B`, `C3 K`, `L8`, `L8_JLPT`, `Tên ads` and `Data dưới 3 tháng`. `Tên ads` uses date and name columns with a headerless import. `Chi phí K` has the raw count and spend fields plus the legacy surcharge marker. Marketing personnel codes use the assigned personnel field in `C3 K` column B. The `L8_JLPT` worksheet covers payments for JLPT independently of Kaiwa. JLPT contact cohort coverage remains unverified.

| Name column examined | Meta single underscore | TikTok single underscore |
| --- | ---: | ---: |
| `Tên ads` B | 19,006 | 3,283 |
| `Chi phí K` C | 1,792 | 3,073 |
| `C3 K` F | 13,708 | 14,340 |
| `C2B` I | 10,854 | 20,690 |
| `L8_JLPT` X | 425 | 447 |
| `Link tracking` A | 5 | 19 |
| `Copy of Link tracking` A | 5 | 19 |

These are worksheet rows matching the structural pattern, before dictionary validation. The second underscore is supported through the Owner contract and tested with isolated examples. The code dictionary contains 53 Page codes corroborated between the `Tên ads` catalog and a tracking, cost or payment tab with a recognized Marketer. The display label is the Page code. Provider, Page name, product and market need their own verified sources.

The Sale workbook contains 45 sheets. `Total` begins with numbered columns followed by header rows. `Tên sale` and `C3` contain ID-to-alias lookups while the individual Sale tabs identify personnel independently. `L4` contains a test status and date where available. `L8new` contains ID, amount, transaction date, marketer and region. `Báo cáo MKT new` and `Báo cáo MKT cũ` have different source formulas and population scope. The code dictionary uses verified worksheet labels and observed aliases. Uncorroborated tokens remain reviewable.

`BC tổng (Kaiwa)!AJ3` divides `AF3` payment-date revenue by `AC3`, the sum of the legacy L8 flag in `C3 K` O filtered by its L8 date in Q. `AK3` divides `Y3` contact-cohort revenue by `T3`, the sum of the same flag filtered by creation date in C. The corresponding workbook PL formulas use `F3 / AF3` and `F3 / Y3`. Each ARPU has a distinct denominator perspective and inherits the workbook's provisional L8 flag.

## Persisted source and mapping evidence

| Source | Latest recorded sync UTC | Latest source date | Recorded payload |
| --- | --- | --- | --- |
| EDURA Marketing Google Sheets | 2026-12-09 08:39:32 | 2026-12-09 | 38,317 contacts, 7,123 payments, 9,652 message buckets |
| EDURA Sale Google Sheets | 2026-12-09 08:35:35 | 2026-12-09 | 26,911 contacts, 5,928 payments |

Both rows recorded `connected`. These are persisted sync records from the existing integration. A fresh live poll is a separate verification gate. The persisted Ad inventory identified nine Meta and 510 TikTok Ad records marked `live`. Provider refresh verification belongs to the integrated runtime check.

Before projection, 65/65 exact tier 3 mappings, 2,059/2,146 tier 5 suggestions and 13/13 tier 6 suggestions had `mess` in the Marketer field. The audit found zero tier 7 Owner-verified rows. The parser now extracts the personnel and Page slots explicitly, retains provider/account/Ad identities, exposes conflicts and leaves ambiguous exact-name matches unassigned. The connector preserves existing Owner-verified and rejected mappings when replaying source data. New mapping results carry a Page code in the normalized projection. The existing ingestion RPC has no Page column and intentionally continues to store original tracking lineage. Read-time projection reclassifies historical and new names without changing stored IDs.

The authoritative database payment inventory had 5,928 `SALE:L8new` rows and 1,195 `MKT:L8_JLPT` rows. The 5,928 `MKT:L8` rows are non-authoritative. The two authoritative sources had zero cross-source matches on the same contact, date, amount and currency. One same-source equal-value signature in JLPT needs installment review. `SALE:L8new` includes 28 rows tagged JLPT with 178,950,165 VND in total. A positional `tx_key` can change when a workbook revision shifts source rows. Source reconciliation must address that before importing overlapping revisions.

## Verification and boundaries

- `python -m pytest -q tests/test_v8_1_ad_classification.py` passed all 7 cases, including both prefixes and separators, whitespace and case, unknown values, a provider conflict, duplicate names and an Owner-verified mapping retained on replay.
- Marketing XLSX dry run parsed 38,253 contacts, 7,115 payment rows, 9,616 message buckets and 2,627 tracking keys. The latest parsed source date was 2026-12-08.
- Sale XLSX dry run parsed 26,847 contacts, 5,923 payments and 1,617 tracking keys. The latest parsed source date was 2026-12-08.
- The existing message bucket key includes legacy channel and market values. A new key on replay would retain the previous bucket and double-count messages. The connector retains the previous key encoding until an audited rekey is available. Market coverage for these buckets remains provisional.
- Historical verification used read-only access with the original records in place. Existing source uniqueness by tenant and template must be addressed before an XLSX import coexists with a connected source of the same template. Pending reconciliation includes multiset payment signature parity by workbook. Further read-only Docker commands stalled after the first database inventory.
