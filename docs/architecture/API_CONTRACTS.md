# API and adapter contracts — proposals

The proposed `/v1` routes below describe the future service. The current CSV slice uses the Supabase RPC `POST /rest/v1/rpc/import_csv_rows`. It accepts `p_connection_id`, `p_kind` (`ads` or `sales`), and `p_rows` (canonical records), and returns the number of rows changed. The database derives the tenant from the active CSV connection and the signed Supabase user's active admin or operator membership. The CLI uses the public API key and short-lived user token. The committed batch is atomic. The CLI emits rejected line numbers separately. [CSV columns and commands](../engineering/RUNBOOK.md)

The loopback dashboard renders tenant-scoped reads through the signed user session. `POST /csv/preview` validates raw CSV with the CLI parser. `POST /csv/commit` revalidates it and sends valid rows to the same RPC. Both validate the same-origin request and active admin/operator membership. They return valid row count, rejected line details and database rows changed.

The provider worker uses `enqueue_sync_job`, `claim_provider_job`, `provider_job_asset` and `finish_provider_sync` with bound PostgreSQL parameters. The database derives provider, asset and provenance from the leased attempt. The batch contains daily Ads and typed evidence records plus a checkpoint. A dedicated worker login can complete a provider job successfully only through the atomic writer.

`POST /provider-fixture/sync` is a same-origin loopback form action. It verifies the signed operator session and exact disposable fixture connection. The future authenticated n8n endpoint contract is recorded in the inactive workflow export.

| Method / path | Purpose | Access |
|---|---|---|
| GET /v1/connections | List scoped connections/status | viewer |
| POST /v1/connections/{provider}/authorize | Start provider auth; state/PKCE when applicable | admin |
| GET /v1/oauth/{provider}/callback | Exchange code server-side, validate state, bind tenant | signed state/session |
| POST /v1/connections/{id}/test | Test read-only credential and resource access | operator |
| POST /v1/connections/{id}/revoke | Disable and revoke when supported | admin |
| GET /v1/connections/{id}/capabilities | Runtime permission/read/write matrix | viewer |
| POST /v1/sync/jobs | Enqueue connection/resource/window (idempotency key) | operator |
| GET /v1/sync/jobs/{id} | Status, progress, safe error | viewer |
| POST /v1/imports | Validated CSV source, dry-run then commit | operator |
| GET /v1/reports/{overview|ads|revenue|profit|attribution|health} | Filtered canonical aggregates | viewer |
| GET /reporting/commerce | Scoped provider order, return, product and revenue-stage evidence for the Adport shell | server-side reporting token + mapped tenant |
| POST /v1/actions/preview | Validate proposed action; canonical payload/hash | operator (gated) |
| POST /v1/actions/{id}/approve | Approval of exact diff; TTL, actor scope | approver (gated) |
| POST /v1/actions/{id}/execute | Execute approved action only once | scoped worker (gated) |
| POST /v1/webhooks/{provider} | Signature verify, durable event enqueue | provider |
| POST /attribution/events | Authenticated scoped CRM/n8n event batch to `ingest_attribution_events` | operator/admin connection; server-side bearer |
| GET /reporting/attribution | Attribution run summaries with allocated and unattributed revenue | server-side reporting token + mapped tenant |

## Reporting bridge — V8.1 working tree (`V81-01`)

Keep the Python engine private. The Cloud proxy authenticates its session and checks the organization/role before bridging; the engine only accepts the configured reporting tenant with its server-side bearer. The tenant in a request is not an authorization claim.

- `POST /reporting/v6/bi` and `/reporting/v6/bi-export` with `type: "performance"` use the same reporting engine. An optional `compareRange` must precede the selected period, not overlap, and contain the same number of days. The report carries separate comparison coverage and trend rows. CSV/XLSX output must preserve the difference between observed zero and unavailable.
- `POST /reporting/v5/query` and `/reporting/v5/export` can take `reportScope` to derive the scoped Ads membership from BI `detailScope`. They use the same membership; unallocated spend stays `null` in JSON or blank in CSV. Scoped Ads comparison is not supported; the engine omits `compareRange` in this path.
- `/reporting/v6/manage` KPI operations are tenant-scoped. The new optional warning band is a policy field, not an observed metric. See [V8.1 evidence](../evidence/V8-1-review.md) for which fixture, database and live gates have actually run.

## Minimal adapter contract (illustrative TypeScript)
```ts
type Context = { tenantId: string; connectionId: string; requestId: string };
type ReadPage<T> = { records: T[]; nextCursor?: string; partial?: boolean };
interface ReadAdapter {
  test(ctx: Context): Promise<{ ok: boolean; scopes: string[] }>;
  listAccounts(ctx: Context): Promise<ReadPage<unknown>>;
  readPage(ctx: Context, input: { resource: string; cursor?: string; from?: string; to?: string }): Promise<ReadPage<unknown>>;
}
interface WriteAdapter {
  preview(ctx: Context, action: unknown): Promise<unknown>;
  execute(ctx: Context, approvedActionId: string): Promise<unknown>;
  verify(ctx: Context, actionId: string): Promise<unknown>;
}
```

## Integration Center operation contract

`POST /provider-direct-read` accepts the tenant, provisioned connection, asset, operation, completed reporting date and optional campaign or order identifier. The browser sends identifiers only. The server verifies the signed membership, role, exact asset, origin, expiry, source provenance and operation profile before invoking `scripts/provider_operation.js`. Supported local operations include account/shop discovery, campaign and order detail, daily performance, product reads and fixture sync. A direct read does not write the sync ledger. A live sync additionally requires a verified asset and existing worker scope.

The response includes `provenance`, `checkedAt`, `rows`, optional `more`, and `health` for a test operation. Provider order rows label `reportedOrderValue` and `paymentRecordedAt`. `paidRevenue`, `netSales` and `settledRevenue` remain unknown when source evidence is incomplete.

The Commerce reporting view additionally exposes the normalized `items` evidence array for provider order detail. Item identifiers and quantities remain source evidence and do not promote an order into paid or settled revenue.

`POST /rest/v1/rpc/set_integration_connection` is an authenticated, exact-tenant admin operation. Connect requires a pending connection, non-empty server-side `auth_ref`, a live asset and an unexpired connection. Disconnect is a local revoke and fences future worker leases. The RPC never receives raw credentials.
Use runtime validation (e.g. existing Zod/schema library) for provider payloads and canonical mapping. Credentials resolved from server vault via connection context, never passed in arbitrary MCP tool arguments. Separate adapters for Ads, Commerce, CRM, Tracking; optional capabilities instead of pretending everything supports CRUD.

## Job lifecycle
queued → running → succeeded/partial/failed/blocked → replay (new attempt, same dedup grain). Lock per connection/resource/partition. Checkpoint commit in same transaction as successful upsert or after durable batch commit. Failed rows quarantined; partial windows labeled. Error categories: auth, permission, rate_limit, transient, validation, schema_drift, ambiguous_write. Do not retry permission/schema errors automatically.
## Marketing-to-revenue reference contract

For an approved CRM or n8n workflow, use an envelope with `schema_version`, `connection_id`, `event_id`, `event_type`, `occurred_at` with UTC offset, and a source-native `reference_id`. Resolve the tenant and allowed source from the signed connection or scoped worker. Scope event idempotency to tenant, connection and event ID. Reject unsupported versions and cross-tenant references.

| Type | Minimal evidence |
|---|---|
| `lead` | Source lead reference and creation timestamp |
| `conversation` | Source conversation reference and optional lead reference from the same source |
| `touchpoint` | Timestamp, source/channel and optional campaign, click or UTM references |
| `order` | Source order reference and optional canonical order reference resolved by an approved source mapping |
| `payment` | Source payment reference, source order reference, currency and payment status. Amount and settled timestamp remain unknown without evidence. |

Link evidence carries the referenced source, match method and observation time. An explicit source ID or approved mapping may link events. Ambiguous links stay unassigned. Conversation and lead references do not require message bodies, email or phone. Orders map to the single authorized revenue source, and platform conversion values stay in platform reporting. This defines the handoff for ATTR-01. No ingestion route is active for these event types.

## Reach trong báo cáo quảng cáo V5

`/reporting/v5/query` trả `reach` từ các bản ghi theo quảng cáo và ngày trong phạm vi yêu cầu. `reach_daily_sum` là bí danh tương thích. Báo cáo V8.1 trả một chỉ số C1 từ cùng cấp dữ liệu. Giá C1 và C2/C1 sử dụng C1. Tệp CSV/XLSX quy về một cột. [ADR-0019](../adr/0019-dashboard-ads-priority-c1-and-pie-charts.md)

Nội dung quảng cáo yêu cầu `entityLevel: "ad"` và `includeCreativeDetails: true` để đọc tài sản sáng tạo liên kết cùng quảng cáo. `attributed_revenue` là doanh thu thực thu đã gán, `business_roas` là doanh thu đó chia cho chi phí của quảng cáo trong kỳ. Thiếu dữ liệu cho phép tính hoặc chi phí bằng 0 trả `null`.
