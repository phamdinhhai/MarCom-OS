# Data model — MVP logical contract

Nine Supabase migrations implement CSV ingestion, scoped provider writing, connection actions, reporting, provider line-item detail and attribution event persistence. New organizations use provisional VND and Asia/Ho_Chi_Minh defaults. Source identifiers are text, monetary values are numeric, and tenancy is enforced through composite foreign keys and read policies.

## Provider persistence

- `marcom_private.provider_assets` binds a provider asset to its tenant, connection, currency, IANA timezone and origin. The provider job partition is the authorized asset ID. Fixture and live assets have independent provenance scopes.
- `ad_performance_daily` reuses the account/day grain. Native rows carry the provider asset and `provider_fixture` or `live`. CSV rows retain `csv` and require spend. Missing native metrics remain NULL.
- `provider_evidence` keeps campaigns, orders, minimized items and refund requests by stable source ID. Native order totals and refunds have no settled amount until settlement is reconciled. This table feeds provider evidence views. The CSV canonical `orders` table still supplies recognized revenue.
- `v_provider_ads_daily`, `v_provider_ads_summary`, `v_provider_commerce` and `v_provider_sync` are security-invoker views. Provider Ads summary groups by provider, provenance, currency and timezone. A missing spend in a group leaves the group total unknown.
- A bounded complete provider window commits observation rows, job success and checkpoint through one fenced database call. CSV retains its existing authenticated import RPC. [ADR-0006](../adr/0006-provider-evidence-and-optional-bi.md)
- `attribution_events` stores the source-scoped CRM/n8n envelope with an idempotent tenant + connection + event key. `attribution_results` stores model version, exact-match evidence, allocated revenue and an explicit unattributed amount. The authenticated ingestion RPC accepts only active admin/operator connections and rejects conflicting replays.
- The attribution runner uses the existing `sync_jobs` lease for resource `attribution` and partition `fixture`. Security-definer worker functions return tenant-scoped canonical eligible orders and touchpoints, then persist results atomically with run ID and model version.

## Implemented CSV slice

- `ad_performance_daily` stores one CSV account/date snapshot per source and connection. The original currency and source timezone stay attached to each snapshot. Optional platform metrics stay separate from actual sales.
- `orders` stores one snapshot per external order ID within the tenant's configured sales source and store. Gross, cumulative refund and optional cost fields use exact decimals. Original paid timestamps are converted to the organization's reporting day in the revenue view.
- `v_ads_daily` reports account-level daily aggregates by tenant, source date, timezone and currency. `v_revenue_daily` aggregates eligible paid orders by tenant, reporting day and currency. `v_marketing_overview` merges these scopes and exposes row counts, timezone mismatch counts, refund/cost coverage and oldest ingestion timestamps. Unknown or zero denominators leave MER undefined. Missing reconciliation inputs leave profit undefined. See [ADR-0004](../adr/0004-csv-fallback-contract.md).
- Tenant reads run under Supabase user RLS. A dedicated worker login uses `marcom_private.worker_scopes` for tenant, connection, resource and partition. It receives ledger function execution privileges. The lease attempt fences stale workers, and successful completion can advance the checkpoint once the adapter batch is durable.

| Table | Key / unique grain | Required fields / meaning |
|---|---|---|
| organizations | id | name, base_currency, reporting_timezone |
| memberships | tenant_id,user_id | role, status |
| platform_connections | tenant_id,id | provider, auth_ref (vault pointer), scopes, expires_at, status, revoked_at |
| ad_accounts | tenant_id,connection_id,external_id | currency, timezone, account name |
| campaigns / ad_groups / ads | tenant_id,ad_account_id,external_id | parent ID, name, status, objective, updated_at |
| ad_performance_daily | tenant_id,ad_account_id,entity_type,entity_id,source_date,metric_context | spend, currency, impressions, clicks, platform_conversions, platform_value, attribution_window, fetched_at; one grain per query breakdown |
| stores | tenant_id,connection_id,external_id | currency, timezone, channel |
| orders | tenant_id,store_id,external_id | canonical_order_id, placed_at, paid_at, source status, normalized status, gross, discounts, tax, currency |
| order_items | tenant_id,order_id,external_item_id | SKU, qty, unit price, COGS nullable |
| order_refunds | tenant_id,order_id,external_refund_id | amount, state, occurred_at |
| order_links | tenant_id,source_order_id,canonical_order_id | match evidence, source-of-truth policy, review status |
| marketplace_fees / payouts | tenant_id,store_id,external_id | amount, type, order ref if present, currency, settlement date |
| customers / leads | tenant_id,id | source reference, minimized identifier, consent flags; access restricted |
| customer_touchpoints | tenant_id,event_id | lead/customer ref nullable, timestamp, source, UTM/referral/click ID, evidence_type |
| conversion_events | tenant_id,event_id | order/payment reference, type, value, currency, occurred_at, consent eligibility |
| attribution_results | tenant_id,canonical_order_id,model_version,touchpoint_id | allocated amount, evidence, run_id |
| sync_jobs | tenant_id,id | connection/resource/window, status, attempt, lease, error_category, metrics |
| sync_checkpoints | tenant_id,connection_id,resource,partition | cursor/watermark, updated_at |
| raw_records | tenant_id,id | source, resource, fetched_at, checksum, protected payload pointer |
| action_approvals / action_audit_logs | tenant_id,id | exact target, payload_hash, actor, state, expiry, correlation ID, verify status |
| conversion_deliveries | tenant_id,event_id,destination | external receipt, status, retry policy |

## Canonical views
- `v_ads_daily`: normalized spend at account/campaign level; select one grain, never sum campaign + ad group + ad totals together.
- `v_revenue_daily`: canonical orders only, paid/eligible policy, refund adjustment policy documented, currency/timezone.
- `v_marketing_overview`: spend + net revenue + MER by tenant/date/currency. No exact channel revenue if match absent.
- `v_profit_daily`: contribution profit + completeness flags; do not assume missing COGS/fee = 0.
- `v_attribution`: allocated revenue and unknown revenue separate from platform metrics.
- `v_sync_health`: last successful fetch, staleness, errors, coverage.

## Mapping rules
Preserve raw identifiers as strings, avoid JS unsafe integer conversion; no implicit exchange rates; derive local day using explicit reporting timezone; never rewrite historical source date without versioned mapping. Distinguish null (unknown), zero, and not applicable. Store metric definitions and breakdown/attribution contexts. On schema change, add migration + backward-compatible mapping, replay test and ADR if semantic changes.
## P0-004 additions

`v_integration_assets` exposes the provisioned connection, account/shop, currency, timezone and provenance to an active tenant. A live asset may remain pending until a trusted bounded read records `live_read_verified_at`. `v_provider_product_activity` summarizes item/model IDs and quantities from provider order evidence by date and source. `v_provider_commerce_detail` adds payment timestamp and the normalized `items` evidence array to the source-evidence view. It does not promote reported order values into canonical sales.
