# Risk and decision register

| ID | Risk | Severity | Mitigation / trigger | Owner |
|---|---|---|---|---|
| RK-01 | Platform App Review or scope delay | High | Request early; use available authorized source or clearly labeled CSV; no bypass | TBD |
| RK-02 | Adport/Get MCP build fails or incomplete live API | High | Half-day spike; per-provider official SDK fallback | TBD |
| RK-03 | Upstream license conflicts with closed-source SaaS | High | Pin/license review; permissive packages preferred; reference-only for uncertain repos | TBD |
| RK-04 | Cross-tenant access or token exposure | Critical | RLS/composite keys, scoped workers, vault, negative tests, private BI | TBD |
| RK-05 | Double counting Ads attribution or mirrored orders | High | canonical order dedup, evidence-based mapping, separate platform revenue | TBD |
| RK-06 | Stale/incomplete data, late adjustments | High | freshness, checkpoints, re-fetch windows, reconciliation, unknown handling | TBD |
| RK-07 | Unapproved spend or mutation retry | Critical | default deny, exact approval, ceilings, verify; ambiguous timeout halt | TBD |
| RK-08 | Scope/time overrun from custom engine or many services | High | no full ERP/UI/CDP initially; one vertical slice, timeboxed adoption | TBD |
| RK-09 | Missing COGS/fees/identity evidence | Medium | partial coverage, unknown source, no invented profit/attribution | TBD |
| RK-10 | Provider rate limits/version drift | High | pin, fixture contract tests, bounded retries, monitor errors | TBD |
| RK-11 | Fixture values or import provenance mistaken for live data | High | Explicit fixture flag on CSV connection, separate import label and capability states, loopback fixture stack | Codex |
| RK-12 | Durable provider mapping mistaken for CSV compatibility | High | Validate provider-specific upsert grain and settlement policy before activating scheduler and admitting provider rows into reporting | TBD |
| RK-13 | Provider source total mistaken for settled commerce revenue | High | Keep provider evidence separate, leave settled amount unknown and require owner settlement policy | Codex |
| RK-14 | Provider worker replay changes checkpoint or duplicate source rows | High | Stable source identity, atomic finish, fenced attempt and disposable replay test | Codex |
| RK-15 | Upstream application dependency or migration regression blocks adoption | High | Keep isolated worktree, pin immutable commit, run clean build and retain MarCom fallback. Do not patch upstream in the main runtime without review. | Codex |
| RK-16 | Cross-subsystem link accidentally shares authentication or secrets | Critical | Use server-configured allowlisted HTTPS/loopback origin, separate sessions and browser boundary tests. No cookie sharing or token query parameters. | Codex |

## Open decisions (owner input)
D-01: First real pilot tenant and accessible accounts. D-02: Revenue recognition/FX/timezone. D-03: Existing deployment, actual engineering capacity and preferred backend. D-04: Commercial license review and app-review owner. D-05: Approved first mutation use case and limits (deferred).

P0-002 uses VND and Asia/Ho_Chi_Minh provisionally. Confirm refund settlement, tax/shipping/discount treatment, cross-source order reconciliation, comparison range and external rollout before live pilot. [ADR-0005](../adr/0005-local-dashboard-and-pilot-defaults.md)
## P0-004

- Live reads remain blocked until app review, asset permissions, vault references and tenant ownership are recorded. The profile contract rejects unbound credentials.
- A pending live asset is visible as `Live verification pending`. It cannot be used for sync or direct reads until the operation profile and activation gate pass.
- Provider item totals and payment timestamps are source evidence. Settlement, net sales and contribution policy remain unresolved for native commerce sources.
- The UI remains a loopback Bootstrap application. Shared demo exposure and production deployment remain out of scope.
