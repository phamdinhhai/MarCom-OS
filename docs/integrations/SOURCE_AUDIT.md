# Source audit ledger

SRC-01 pinned candidates and ran the Adport CLI smoke test on 2026-12-03. See the [source audit record](../evidence/SRC-01.md) for commits, licenses, commands and fallback decisions. Provider live reads still await authorized connections and bounded tests.

P0-002 added direct package provenance and fixture contract evidence in [P0-002](../evidence/P0-002.md). Adport Meta and Shopee SDK are implementation candidates only. Their live capabilities remain unverified.

| Candidate | Prior observation | Next proof | State |
|---|---|---|---|
| Adport R01 | pinned commit and Apache-2.0 license; CLI `0.19.0` install/help passed | account/report read, tenant isolation, file-level license review | FIXTURE_VERIFIED |
| Get MCP R02–04 | pinned commits, Apache-2.0 `LICENSE`/`NOTICE`, manifests inspected | auth, read-tool allowlist and bounded read after AUTH-01 | NOT_RUN |
| Shopee SDK R12–13 | pinned commits, MIT licenses and manifests inspected | signing fixture, refresh, orders, verify response | NOT_RUN |
| TikTok Shop R14 | pinned commit, MIT license and generated SDK tree inspected | version, signing, scopes, orders/refund, region | NOT_RUN |
| Vietnam R18–20 | R18/R19 pinned MIT repos and R20 docs returned HTTP 200 | actual available account and read orders | NOT_RUN |
| n8n/Metabase R30–31 | pinned commits and license texts inspected | approved internal instance, commercial use, private access | NOT_RUN |
| Bootstrap / dashboard | Bootstrap 5.3.8, MIT, publish commit `25aa8cc0b32f0d1a54be575347e6d84b70b1acd7` | local CSS, browser navigation and tenant checks | FIXTURE_VERIFIED |
| Adport Meta module | `@adport/provider-meta` 0.19.0, Apache-2.0, peeled Adport commit `02c8a12...` | fixture transport account/campaign/Insights read and adapter scope checks | FIXTURE_VERIFIED |
| Shopee SDK | `@congminh1254/shopee-sdk` 2.15.0, MIT, publish commit `8d4788d...` | SDK init, orders/details/returns fixture mapping, pagination and checkpoint contract | FIXTURE_VERIFIED |

SRC-01 records candidate pins and original smoke results. P0-002 records the more recent package choices and tests.

P0-003 adopts Adport Google and TikTok modules at `0.19.0` (Apache-2.0), `tiktok-shop-api@0.1.1` (MIT), `kiotviet-client-sdk@0.5.0` (MIT), and `pg@8.23.1` (MIT). The Adport raw read surfaces preserve unknown metrics. Published package commits, transport fixtures and persistence tests are recorded in [P0-003 evidence](../evidence/P0-003.md).

## Mandatory audit record (one per dependency)
Copy [source audit template](../templates/SOURCE_AUDIT_TEMPLATE.md) here or link a dedicated evidence file. Include repo URL, immutable commit/tag, date, license path/NOTICE, upstream file paths/functions, exact build/smoke test command, sanitized result, API version/scopes, read/write classification, host dependency, secret storage, tenant boundary, known limitations, decision ADOPT/ADAPT/REJECT/REFERENCE and owner. No live secrets or account identifiers.

## Timebox
Half-day per P0 candidate; prioritize usable paths. If blocked by review/credentials record BLOCKED and continue independent tasks; if build/quality fails choose fallback. Keep actual evidence separate from hypotheses. Re-audit on upstream update.
