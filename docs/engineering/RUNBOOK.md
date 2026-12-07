# Operational runbook — initial checklist

## Bootstrap
Inventory existing repo/stack; establish env.example with placeholder names only, no live values. Provision approved Supabase project, internal n8n and private Metabase; create separate dev/test credentials. Install pinned dependency per audited README. Document exact commands here as implementation proceeds. Avoid provisioning or destructive migrations without owner approval.

## Local implementation test

Run from the workspace in PowerShell with Docker, Python 3.10 or later, and Node 22.13 or later.

```powershell
npm.cmd ci --ignore-scripts
npm.cmd test
node --test workflows/n8n/provider-read-sync.test.js
& ./scripts/test-db.ps1
python -B scripts/local_dashboard.py --test
python scripts/csv_import.py ads tests/fixtures/csv/ads.csv --dry-run
python scripts/csv_import.py sales tests/fixtures/csv/sales.csv --dry-run
```

`test-db.ps1` applies seven migrations in disposable Supabase Postgres. Tests cover tenant isolation, worker leases, atomic provider writes, CSV and reporting. `local_dashboard.py --test` runs six provider fixtures through the scoped worker, then verifies the dashboard and CSV commits over PostgREST. CSV dry-runs return exit 2 for deliberately rejected rows. Add `--browser` for Chromium using Playwright Python 1.49.1 and its installed Chromium browser.

## Launch the local CSV dashboard

```powershell
python -B scripts/local_dashboard.py
```

Open `http://127.0.0.1:4173` and select **Open fixture workspace**. Keep the launcher terminal open. The `--test` mode is different. It exits and removes the database and REST containers after assertions, so it is not the command for an interactive browser session. The launcher loads synthetic Ads and Sales CSV through the same RPC and removes the database and REST containers when the interactive process exits. Use synthetic files in the fixture workspace. The first overview opens the latest comparable fixture day. The date filter includes incomplete reporting days.

For an authorized development Supabase project with migrations and a scoped connection already provisioned, set `SUPABASE_URL` and `SUPABASE_ANON_KEY`, run `python -B apps/web/server.py` and sign in with a short-lived user token. Keep the server on loopback. Project gateway and shared rollout require their own verification.

In the disposable launcher, Integration Center offers manual **Sync … fixture** for the signed operator or admin. It resolves the known fixture job from server configuration and uses the scoped worker. Native provider evidence remains separate from CSV revenue. Use `--port 4174` to start the current fixture build alongside a prior disposable session on 4173.

The [inactive n8n export](../../workflows/n8n/README.md) targets the internal worker envelope. Deployment and runtime validation require an approved private instance. See the [authorization inventory](../evidence/AUTH-01.md) for provider grants, approved assets, token lifecycle and bounded checks.

## CSV exports in an approved development workspace

An administrator provisions an active `provider = 'csv'` connection and configures its one authorized Sales source and store in `marcom_private.csv_sales_sources`. Use the tenant's confirmed timezone, currency and revenue policy. Use authorized exports with stable source, account, store and order IDs.

- Ads requires `date,source,account,timezone,currency,spend`. Optional columns are `impressions,clicks,platform_conversions,platform_value`.
- Sales requires `order_id,source,store,status,amount,currency,placed_at`. Optional columns are `paid_at,refund_amount,net_cogs,fees,other_variable_cost`. A paid order requires `paid_at`. Timestamps use an explicit UTC offset. Refunds use cumulative amount per order. Use explicit zero when the source verifies zero refunds.
- Files are UTF-8 with a header and at most 1 MiB or 1,000 data rows. Exit 0 means all rows validated, exit 1 is an input or commit error, and exit 2 reports rejected lines. With `--commit`, valid rows can be saved even if the CLI exits 2.

```powershell
python scripts/csv_import.py sales <authorized-export.csv> --dry-run
python scripts/csv_import.py sales <authorized-export.csv> --commit <csv-connection-id>
```

Set `SUPABASE_URL`, `SUPABASE_ANON_KEY` and the short-lived `MARCOM_ACCESS_TOKEN` for an authorized operator or admin in the process environment before commit. Identical replay leaves counts and ingestion timestamps stable. A corrected snapshot replaces the matching source grain. Review rows in `v_marketing_overview` under the signed tenant session.

## Daily operation
Review `sync_jobs` failures, `v_sync_health` freshness, token expirations, reconciliation deltas. Alert on stale expected sources, permission revoke, repeated 429, schema drift and abnormal reconciliation. Schedule only verified read jobs. Record ownership, SLA and alert channel during pilot.

## Incident procedures
| Incident | Response |
|---|---|
| Expired token | Stop affected jobs, refresh once under lock if supported; request reauth if invalid. |
| Permission denied | Disable capability, record scope/asset blocker; do not retry with other user token. |
| 429 / outage | Respect Retry-After, reduce concurrency, capped retry; preserve checkpoint. |
| Schema drift | Quarantine affected records, stop mapping, preserve approved raw, fix fixture then replay. |
| Reconciliation delta | Check currency/timezone/status/window/breakdown, source lag; do not invent correction. |
| Tenant leak / secret exposure | Stop affected service/credential, revoke/rotate, contain, notify owner and follow incident policy. |
| Ambiguous mutation | Disable writes for target, independently inspect remote state, reconcile audit, no blind retry. |
| Deployment failure | Roll back app/version, preserve data; compatible forward migration or reviewed recovery. |

## Handoff requirements
Record deployment endpoints (nonsecret), environment names, operator contact, sync schedule, how to run a manual replay, how to revoke connection, backup restore procedure, known blocked capabilities and last test. Until filled, production operations are NOT READY.
## Integration Center pilot profile

1. In an authorized dev or pilot database, provision a `pending` connection with its approved scopes, expiration and vault reference. Add a `marcom_private.provider_assets` row with the approved asset ID, provider, currency and IANA timezone. Leave `live_read_verified_at` unset until the owner records bounded read evidence.
2. Inject `MARCOM_PILOT_PROFILES` as a JSON array from secret storage into the server process. Each object has `tenant_id`, `connection_id`, `asset_id`, `provider`, `currency`, `source_timezone`, `operations` and `credentials`. Bind all six identifiers and dimensions to the provisioned asset. Set `operations` to approved action identifiers such as `test`, `discover`, `campaigns` or `orders`. The fixture launcher deliberately clears live profiles.
3. Start `python -B apps/web/server.py --port 4173` with the authorized Supabase REST configuration. An organization admin signs in, selects the asset and uses **Connect platform**. An operator tests the approved endpoint, selects one completed date and performs the bounded read. Record the granted operation and sanitized result in the evidence ledger.
4. After verification, a database owner may record the timestamp and provision the existing `marcom_private.worker_scopes` grant. Inject the scoped `MARCOM_PILOT_WORKER_DB` and include the approved `sync_ads`, `sync_orders` or `sync_refunds` operation in the asset profile. The dashboard uses the existing fenced worker.
5. **Disconnect** revokes the connection in MarCom OS and prevents later reads and syncs. The platform owner handles upstream token revocation.

| Provider | Credential keys for the injected profile |
|---|---|
| Meta Ads | `accessToken` |
| Google Ads | `clientId`, `clientSecret`, `refreshToken`, `developerToken`, optional `loginCustomerId` |
| TikTok Ads | `appId`, `secret`, `accessToken`, optional `sandbox` |
| Shopee | `partnerId` as a positive integer, `partnerKey`, `accessToken` |
| TikTok Shop | `appKey`, `appSecret`, `accessToken`, `shopCipher` |
| KiotViet | `clientId`, `clientSecret`, `retailerName` |

Rotate Shopee and TikTok Shop pilot tokens through the approved credential store and reload the profile. Keep raw values out of Git, chat and logs. Use `python -B scripts/local_dashboard.py --test --browser` for the disposable path.

### First read-only pilot

Start with a single approved Meta ad account and Shopee shop. Record the app access or review status, read scopes, asset ownership, API version, credential reference and rotation owner in AUTH-01B. Grant only the profile operations selected for the pilot. Meta campaign/day statistics additionally use `campaign_performance`.

Use Integration Center to activate the pending connection, discover the approved asset and test access. Select one completed day for Meta performance and one short Shopee order window. Reconcile spend and currency against Ads Manager, and order IDs, order status and reported amounts against Seller Centre. Record timezone, data grain and the evidence timestamp. Once an owner records successful bounded verification and worker grants, sync one completed day and reconcile the corresponding provider reports. Record separate authorization, live-read and sync results per provider. Keep commerce settlement outside canonical sales until the settlement policy is approved.

### Optional offline marketing audit

Deploy the MIT Claude Ads source at commit `660b53340df3a0fb58347d3b4ea5bd4feff3145b` with its `plugins/paid-ads` control-plane resources. Set `MARCOM_CLAUDE_ADS_ROOT` to that checkout and `MARCOM_CLAUDE_ADS_PYTHON` to the absolute path of a Python 3.11+ interpreter. The web server passes a normalized one-account snapshot by stdin and invokes `claude_ads_core.diagnostics.run_diagnostics`. The host does not need API credentials for this audit. Without the optional runtime the UI still reports source coverage. Missing campaign, search-term and conversion evidence leaves waste and score unknown.

## ForkLab local evaluation

The original Adport checkout in `D:/AI-for-Enterprise/MarCom-OS-ForkLab/adport` is pinned to `be2b4d0e37a814b817b02eb2f49314f86f6dc2e8`. Follow the pinned `docs/cloud/local-development.md` from that checkout and use only the dedicated local Supabase project. Start Supabase with `supabase.cmd start` if its containers are down. Configure local server values through the ignored Cloud environment file or process environment. Use a fresh isolated project when bootstrapping a new database.

The local worktree `adport-marcom` contains branch `marcom-north-star` at `490cd94a`. Install with `corepack.cmd pnpm install --frozen-lockfile` and build with `corepack.cmd pnpm exec turbo run build --filter='@adport/cloud^...'`. For the link test use `ADPORT_CLOUD_BASE_URL=http://localhost:3100` and `MARCOM_ANALYTICS_ORIGIN=http://127.0.0.1:4173`. Start with `corepack.cmd pnpm --filter @adport/cloud start --hostname 127.0.0.1 --port 3100`. Visit the configured `localhost` hostname, sign in with a local test account, and select **MarCom Analytics**. The analytics origin uses a separate hostname and asks for its own sign-in. At deployment, the reverse proxy must supply the browser-facing host and overwrite any incoming forwarded-host header.

For the native reporting slice, configure `MARCOM_REPORTING_TOKEN` on the analytics server and the same value as the Adport server-side `MARCOM_REPORTING_TOKEN`. Configure `MARCOM_REPORTING_READ_TOKEN` on MarCom as a short-lived authorized operator session and set `MARCOM_REPORTING_TENANT` to the permitted tenant. The Adport page sends the tenant mapping and bearer token only from its server process to `/reporting/summary`. The browser receives report data from the authenticated Adport page and never receives the bridge token. Keep the mapping one organization at a time until a reviewed multi-tenant mapping store is available.

`& ./scripts/test-db.ps1 -VerifyRestore` exercises a populated backup and restore on the disposable, network-isolated database. It checks restored CSV totals and cross-tenant denial. The container holds the dump and removes it on exit. This rehearsal covers MarCom reporting and does not restore other subsystems. [P0-006 evidence](../evidence/P0-006.md)
