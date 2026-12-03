# 09 — Long-phase execution roadmap

Phases are outcomes, not fixed sprints or mandatory waiting periods. Goal register is source of outcome truth; task board holds execution detail. Timebox exploratory work, not security. Parallelize independent tasks when execution environment permits, avoid simultaneous edits to shared files/migrations. Reuse evidence and do not rerun costly tests unnecessarily; run impacted tests + regression before merge/release.

| Long phase | Goal IDs | Main work / dependency | Exit evidence | Fallback while blocked |
|---|---|---|---|---|
| L0 Preserve & select | G01,G02 | inspect current HEAD; isolate upstream; run full Adport Cloud, Nalarin if needed, VentaSync | real app screenshots, start commands, score/ADR | existing P0-004 UI + SDK, no rewrite |
| L1 Product shell | G03,G04 | adopt main app UI/auth/connections; link commerce and analytics | sign-in, protected routes, native menus | separate links/login, no SSO requirement |
| L2 Live vertical slice | G05,G06,G07 | one authorized Ads + Sales; direct read, initial sync and reconciliation; schedule | sanitized live evidence, UI | request owner input; use fixture UI without declaring live |
| L3 Core functional coverage | G08,G09,G10,G12 | expand all six core + Lazada + CRM path; reuse upstream capability; reports & commerce | provider-specific read/sync matrix, browser UAT | alternative approved official SDK/MCP; record gap |
| L4 Business truth | G11,G13,G14 | approved canonical revenue, lead-order match, audit/insights | reconciliation & attribution test, deterministic diagnostics | reported metrics separate; unknown, no fake matches |
| L5 Controlled operations | G15 | preview/approval/test execution; upstream Ads & commerce actions | exact operation receipt & read-after-write | dry-run only, remains BLOCKED for required live/test gate |
| L6 Internal acceptance | G16 | deployment, private access, backup/restore, 5 journeys, owner sign-off | internal GO record | local private fixture demo; no achieved claim |
| L7 Extended coverage | G17,G18,G19,G20,G21,G22 | additional platforms, conversion, organic, attribution, automation, quality | ENS evidence and owner sign-off | defer only via scope ADR; no arbitrary target reduction |

L2 may start before L1 fully polished if owner can authorize one existing adapter. L3/L4 parallel with approval wait. Do not repeatedly build synthetic fixtures for the same already proven path. Prioritize the longest blocker dependency (app registration/permission) immediately; make owner action explicit.

## Timebox defaults (not promised schedule)
- Full app run spike: 2 hours/candidate, one bounded repair attempt. Then fallback or mark blocked. Do not spend a day rebuilding a failing upstream app. Selection may take longer only for owner-approved reason.
- Missing upstream capability: 30–60 min inspect exports/docs/test sample; choose one fallback. Implement smallest user-visible slice.
- Each work cycle: one outcome/task with concrete pass criteria, test then commit checkpoint if appropriate. No doc-only sprint unless genuinely blocked.
- Prioritize function completion over visual polish, avoid commercial-only features. Preserve current controls. A regression fix is higher priority than expanding breadth.

## Owner inputs (request only when relevant, do not ask for raw secrets in chat)
1. Internal pilot workspace and permitted hosting/network, role/users; license approval for AGPL VentaSync and any other restricted dependency.
2. At least one authorized Ads account + one commerce/POS asset first, then remaining providers. Provider app registration/review, scopes, credential vault references, allowed windows; test asset and separate approval for write.
3. Authoritative source-of-truth + settlement policy; sample export reconciliation with minimized data.
4. CRM lead/order mapping and consent policy; private n8n if used (otherwise local runner).
5. Final UAT, approved scope substitutions, internal release approval. Never fabricate these decisions.
