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
| POST /v1/actions/preview | Validate proposed action; canonical payload/hash | operator (gated) |
| POST /v1/actions/{id}/approve | Approval of exact diff; TTL, actor scope | approver (gated) |
| POST /v1/actions/{id}/execute | Execute approved action only once | scoped worker (gated) |
| POST /v1/webhooks/{provider} | Signature verify, durable event enqueue | provider |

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
Use runtime validation (e.g. existing Zod/schema library) for provider payloads and canonical mapping. Credentials resolved from server vault via connection context, never passed in arbitrary MCP tool arguments. Separate adapters for Ads, Commerce, CRM, Tracking; optional capabilities instead of pretending everything supports CRUD.

## Job lifecycle
queued → running → succeeded/partial/failed/blocked → replay (new attempt, same dedup grain). Lock per connection/resource/partition. Checkpoint commit in same transaction as successful upsert or after durable batch commit. Failed rows quarantined; partial windows labeled. Error categories: auth, permission, rate_limit, transient, validation, schema_drift, ambiguous_write. Do not retry permission/schema errors automatically.
