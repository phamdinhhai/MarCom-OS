# System design — fast-track

## Quyết định baseline
Adopt engine chạy độc lập trước; không fork monorepo upstream hoặc xây universal engine đầy đủ ngày đầu. Dùng TypeScript adapter mỏng, n8n orchestration nội bộ, Supabase Postgres và Metabase nội bộ; Next.js UI sau khi data flow đúng. Chọn framework backend hiện có thay vì thêm framework mới. Một runtime cho mỗi provider/resource, không sync trùng từ Adport và MCP khác.

```mermaid
flowchart TD
  A[Official Ads API / MCP / SDK] --> C[Thin provider adapters]
  B[Commerce / POS / CRM API or CSV] --> C
  C --> J[n8n internal scheduler / job worker]
  J --> R[Raw source records + job ledger]
  R --> N[Canonical Postgres tables]
  N --> V[SQL views / reconciliation]
  V --> D[Internal Metabase / Next.js]
  V --> I[Read-only AI analytics optional]
  D --> P[Approval gateway default disabled]
  P --> C
```

## Boundaries
- Gateway: tenant/auth, connections, capabilities, jobs; no direct browser calls to provider secrets.
- Provider: auth, list accounts, read pages, map response; optional write only via gateway. No BI logic in SDK.
- n8n: scheduler/webhook/alerts and calling internal APIs; no authoritative revenue/approval logic in workflows. Use existing license-approved internal instance.
- Postgres: canonical source of truth, tenant isolation, job state, dedup; SQL views serve analytics. No ClickHouse/Airflow/CDP initially.
- BI: internal Metabase with access scoping; avoid public links; customer-facing Next.js only when needed.

## Proposed target paths (create only as needed)
```text
apps/api/           # minimal internal service / existing framework
apps/web/           # deferred minimal product UI
packages/contracts/ # canonical types
packages/connectors/ads/{meta,google,tiktok}/
packages/connectors/commerce/{shopee,tiktok-shop,lazada}/
packages/connectors/vietnam/{pancake,kiotviet,sapo}/
packages/sync/      # job state, mapping, checkpoint
supabase/migrations/
workflows/n8n/      # sanitized export only
 tests/fixtures/    # synthetic/redacted data
third-party-notices/
```

## Runtime options
A (preferred): Adport locally via supported CLI/library/MCP; small wrapper; keep process bounded, credentials scoped per tenant. If no reliable path by D2, switch individual provider to Get MCP Ads or official SDK. B: direct SDK/REST, no AI required. C: CSV/authorized export demo only when access blocked. Avoid porting Rust/Java/PHP entire apps; sidecar only when measurably faster and deployable.

## Scaling and failure
Per-connection concurrency limit, database advisory lock/job lease, durable checkpoint, backoff with provider Retry-After, dead-letter/replay, webhook signature check, duplicate suppression, re-fetch mutable date windows. Use durable DB job ledger even if n8n schedules. Store raw only if license/privacy allow; redact PII, retention configurable. Avoid uncontrolled parallel requests and process-wide shared tokens.
