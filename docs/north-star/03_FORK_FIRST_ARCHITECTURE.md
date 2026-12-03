# 03 — Fork-first architecture & adoption decision

## Default topology (proposed, runtime verification first)
```
Internal entrypoint / Main app shell (Adport Cloud candidate)
  |-- Ads operations: upstream Adport Cloud, provider packages, read/write policy
  |-- Commerce navigation: VentaSync separate application (conditional license/runtime)
  |-- Analytics: existing MarCom OS (Postgres, worker, reporting, CSV, provider data)
  |-- Intelligence: Claude Ads offline snapshot CLI/service
  `-- CRM / events: existing n8n or webhook, optional Sapo/Pancake/KiotViet
```
Use native UI and API of subsystem. Direct links first, then shared navigation or reverse proxy when useful. No iframe that disables CSP, no auth cookie sharing across apps, no database coupling to undocumented tables. Separate DB/project IDs, port/network names, service identities and credentials. Never run upstream reset against current data. For internal single organization, keep existing tenant protections; do not build distributed SaaS features for hypothetical scale.

## Decision spike F0
1. Preserve P0-004 commit/current HEAD, tests and working tree. Use separate worktree/branch for integration; clone upstream into isolated candidate workspace. No remote push without explicit request. Record exact SHA, lockfile, version, license/NOTICE, local launch command and environment requirements.
2. Adport `apps/cloud` first: follow pinned `docs/cloud/local-development.md`. Verify actual local self-hosted login, connections, account management, reports, approvals, tool API, policy, audit. Document what is UI vs API-only vs hosted-only. Adport packages 0.19.0 already used; do not assume main branch matches that release. Try pin compatible with existing providers first; if newer needed, test separately.
3. Nalarin full app as alternative: Docker Compose at pinned release; verify per-user OAuth, account selection, campaign explorer, actual non-demo reports; avoid starting duplicate production-facing OAuth callback URLs. Select one Ads shell.
4. VentaSync full app: Community capabilities, shop connection, orders, products, returns, APIs, fees/settlement; license approval before adoption, do not bypass Pro. Lemon Ecom as alternative only if legally and operationally viable.
5. Record score with browser evidence; default timebox 2h per candidate (one repair attempt for environment/setup, no rewrite); unresolved -> fallback. Clone/build must follow normal dependency provenance and review install scripts before running; use disposable env no real credentials while testing untrusted upstream.

| Score criterion | Weight | Evidence required |
|---|---:|---|
| Native usable UI / core journeys | 30 | browser flow with fixture/test asset, menus actually function |
| Connection & provider operations | 25 | real auth implementation + account/test/read path; live only when allowed |
| Build and self-host | 20 | reproducible start/stop with documented dependencies |
| Adaptation cost | 15 | minimal changes, stable API, route/link, no fork rewrite |
| License / security / data isolation | 10 | actual license, secrets, authorization verified |

Score 0–5 each, weighted /100; license/security and build are hard gates regardless of score. No runtime evidence = NOT_RUN, not high score. Prefer existing shell if candidate fails or integration cost exceeds current UI extension. Do not select based on stars or source size.

## Bridge contract
- Each provider connection maps internal organization + external asset + origin + credential reference. Use explicit owner-reviewed mapping, not matching display name.
- One primary credential owner per provider asset; other systems consume approved API/secret reference, never copy tokens into multiple DBs unnecessarily. Token refresh owner explicit, avoid racing refresh. If subsystem cannot expose a supported read API, use existing SDK adapter with separately authorized read scope or export; do not scrape hidden endpoints by default.
- One primary sync owner per resource/grain. Adport/VentaSync can own operational data; MarCom stores analytical snapshots. Use stable IDs, API pagination, bounded time windows and existing writer. CSV remains fallback and not additional authoritative copy.
- Cross-subsystem data through versioned API, exported report or approved webhook. No direct writes to upstream DB. No new broker unless required; existing n8n or worker sufficient.
- Integrate menu first. Keep login separate initially if faster; only adopt upstream SSO when needed and supported. Enforce authentication on every route, not merely portal page.

## Reuse inventory
Keep P0-004 DB/RLS/worker, CSV, SQL, six provider adapters, tests and dashboard fallback. Freeze custom connection UX unless upstream fails. Reuse existing direct provider runner and durable writer; don't duplicate ledger in n8n. MarCom becomes analytics/bridge rather than replace functional upstream apps. For each feature: upstream function/path + chosen integration boundary + delta code + tests. A library not an application is not a shell candidate.
