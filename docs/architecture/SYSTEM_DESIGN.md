# System design — internal product adoption

## Fork-first architecture
Run complete pinned upstream applications in isolation. The selected Ads application owns operator navigation, login, connections, reports and approvals available at its pin. Commerce retains its own login, database and license checks. The existing MarCom SQL, CSV ingestion, scoped adapters, jobs and reconciliation remain the Analytics & Data Engine. Claude Ads runs offline on authorized snapshots. [ADR-0009](../adr/0009-fork-first-internal-product.md)

```mermaid
flowchart LR
  A[Ads Main Application] -->|Authorized reads| D[MarCom Analytics and Data Engine]
  C[Commerce application] -->|Approved exports or API| D
  F[CSV and authorized legacy adapters] --> D
  D -->|Scoped snapshot| M[Claude Ads diagnostics]
  A -->|Internal links| C
  A -->|Internal links| D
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
Evaluate original Adport Cloud and Nalarin UI/backend stacks. Evaluate VentaSync Community separately. Integrate with existing APIs, CLI, MCP, n8n and navigation links. Start with separate sessions and stores. Select one ingestion route per provider resource to preserve deduplication. [P0-006 evidence](../evidence/P0-006.md)

## Scaling and failure
Per-connection concurrency limit, database advisory lock/job lease, durable checkpoint, backoff with provider Retry-After, dead-letter/replay, webhook signature check, duplicate suppression, re-fetch mutable date windows. Use durable DB job ledger even if n8n schedules. Store raw only if license/privacy allow; redact PII, retention configurable. Avoid uncontrolled parallel requests and process-wide shared tokens.
