# Adport capability-to-product mapping

The MarCom main application adopts Adport Cloud v0.19.1 modules in the fork instead of rebuilding advertising operations.

| Product function | Upstream implementation | Product route / integration | Verification |
|---|---|---|---|
| Platform connections | `apps/cloud/app/dashboard/connections/page.tsx`, `connection-view.ts`, `provider-connections.tsx`, `lib/cloud/provider-oauth.ts` | `/dashboard/connections`, native OAuth start/callback, scoped connection records | Upstream focused connection/OAuth tests and fork typecheck/build |
| Account discovery and selection | `apps/cloud/app/dashboard/accounts/page.tsx`, `account-selection.ts`, `account-access-manager.tsx`, `lib/cloud/repository.ts` | `/dashboard/accounts`, `/account-selection` | Upstream account selection tests and source pin |
| Campaign reports | `apps/cloud/app/dashboard/reports/page.tsx`, `report-view.tsx`, `lib/cloud/reads.ts` | `/dashboard/reports` | Existing Adport report route and fork build |
| Campaign and ad operations | `apps/cloud/lib/cloud/runtime.ts`, provider runtime packages under `packages/*`, MCP tool catalog | Native reports, API and MCP surfaces | Read paths adopted. Live credentials required for provider output. Mutations remain gated. |
| Creative library | `apps/cloud/app/dashboard/assets/page.tsx`, `asset-library.tsx`, `lib/cloud/media.ts` | `/dashboard/assets` | Upstream source and build verified |
| Policies | `apps/cloud/app/dashboard/policies/page.tsx`, `policy-form.tsx`, `lib/cloud/policy-settings.ts` | `/dashboard/policies` | Native policy UI retained |
| Approvals | `apps/cloud/app/dashboard/approvals/page.tsx`, `approval-queue.tsx`, `approve-button.tsx` | `/dashboard/approvals` | Native approval queue retained. No live write enabled by MarCom. |
| Audit history | `apps/cloud/app/dashboard/audit/page.tsx`, `history-view.tsx`, `lib/cloud/audit-history.ts` | `/dashboard/audit` | Native audit route retained |
| REST API | `apps/cloud/app/api/v1/accounts`, `apps/cloud/app/api/v1/tools/[tool]` | Adport API/MCP boundary | Native route source verified; authorization remains upstream-controlled |
| MarCom Analytics | Fork additions `apps/cloud/app/dashboard/marcom/page.tsx`, `lib/marcom-analytics.ts` | `/dashboard/marcom` | Root reporting contract and bridge tests |
| Commerce | Fork additions `apps/cloud/app/dashboard/marcom/commerce/page.tsx` | `/dashboard/marcom/commerce` | Root Commerce fixture/reporting suite; native Adport UAT pending |
| Attribution | Fork additions `apps/cloud/app/dashboard/marcom/attribution/page.tsx` | `/dashboard/marcom/attribution` | Root attribution execution fixture; native Adport UAT pending |

Adport owns advertising authentication, account scope, provider runtime, reports, approvals and audit. MarCom owns provenance-aware SQL reporting, Commerce evidence, attribution execution and CSV fallback. The integration keeps separate sessions and never places credentials in browser URLs.
