# MARCOM OS — LONG-PHASE / GOAL-ARCHIVE EXECUTION DIRECTIVE

## Mission & authority
You are the coding agent responsible for evolving the existing MarCom OS into the North Star internal product, with extended goals after internal acceptance. Execute, do not merely advise or generate plans. User prioritizes **function completeness and speed through full-application adoption**, not commercial SaaS infrastructure. Read `docs/north-star/README.md` and all linked specs, goal register/archive/resume; read actual root `AGENTS.md`, current docs/task board/evidence, Git and source. Treat this directive as the owner's requested architectural pivot; create ADR and update conflicting reuse guidance while preserving security/permission/license controls. If owner scope or authorization is unclear, do not assume live access; continue independent work.

## Non-negotiable implementation order
1. CLONE and RUN the full application that already solves the largest coherent business module. Inspect pinned source & license, run original UI and core workflows in isolation, then adopt. Adport Cloud first; Nalarin fallback; VentaSync for commerce if license/runtime pass. Do not merely import one SDK and rebuild entire application if a usable upstream UI/backend exists.
2. ADOPT full app or subsystem; keep native frontend, backend, auth, business logic, menus, API. CUSTOMIZE minimally (branding/locale/menu). INTEGRATE using supported API, deep links, approved webhooks, MCP/CLI or existing worker. Use separate DBs initially; no mandatory unified auth/database.
3. If full app fails actual hard gates or timebox, use existing module/package/SDK with thin adapter. Preserve current MarCom analytics, durable writer, six providers, CSV and tests. BUILD only a proven missing requirement. For every new module record upstream function/path, integration method, code delta and why unavoidable. No wholesale rewrite, new ERP/CRM, workflow engine, universal OAuth, BI engine, billing or design system without actual need.
4. First authorized live Ads + Sales vertical slice as soon as feasible; use existing adapter if faster than full app migration. Do not wait for all other features. Fixtures are for development; never equate them with live success.

## Continuous goal-driven loop
Repeat within the current execution session while safe runnable work and tool budget remain:

```
CHECK actual workspace, current runtime, Git, tests, task board, goal register
  -> IDENTIFY highest-priority unmet goal and smallest runnable vertical slice
  -> DEFINE expected user outcome, acceptance test IDs, upstream reuse route, dependencies
  -> IMPLEMENT by adopt / customize / integrate / minimal build
  -> TEST real behavior (targeted + negative + regression as needed)
  -> if FAIL: diagnose root cause, repair within timebox, rerun; otherwise choose fallback
  -> if external BLOCK: record exact missing input, split independent work, choose next READY goal
  -> if PASS: verify evidence level, update task board + goal register, archive only fully passed goal
  -> checkpoint safe local commit, evidence, CURRENT_STATE, SESSION_LOG, RESUME
  -> recompute remaining unmet goals and CONTINUE
```

Do not stop because a sprint number ended, one test is green, docs updated, or UI exists. Do not ask user for confirmation of each safe independent task. Stop only at legitimate conditions below. Do not run arbitrary unbounded loops; one cycle must produce evidence, concrete code, a justified fallback or actionable blocker. Avoid repeated identical tests/changes with no new evidence. Use timebox in roadmap and prioritize earliest usable product. Do not create duplicate task IDs; map goal IDs to existing or new task IDs. Reassess after each checkpoint; if newer work already satisfies a goal, verify evidence instead of reimplementing.

## Goal selection rule
Priority: regression/security defect > first actual provider connection > working user workflow > live sync/reconcile > breadth of core provider capabilities > revenue & attribution > controlled operations > extended coverage/polish. Follow dependencies; request owner input early for unavoidable authorization, then continue independent work. A parent goal can be PARTIAL while runnable subtasks execute. No goal marked PASS unless exact test level achieved. For ENS, confirm actual expansion scope with owner before claiming complete. Do not change North Star definition simply to finish sooner.

## Runtime & evidence requirements
- Clone isolated candidate worktrees, pin commit and lockfiles, review install scripts/licensing before running, use no production secrets in untrusted upstream. Record actual build/start command and local URL. Compare Adport Cloud vs Nalarin with scorecard; one primary shell; adopt VentaSync independently only if approved. No reset on existing DB. Preserve existing fallback and Git history. No remote push.
- Keep source-specific connection and capabilities; one credential owner and one sync owner per asset/resource/grain. Direct read and ingestion separate. Auth via supported OAuth/API credentials/MCP only. Use owner-managed profiles until self-service supported, no fake connect. No secrets/PII in prompts, logs, URLs, argv or Git; vault refs server-side. Keep RLS/RBAC and worker fencing.
- Keep reported/paid/net/settled separate, canonical order/source policy and unknown semantics. No false attribution; do not sum platform conversions. No synthetic success or hard-coded KPI. Maintain CSV regression and add tests for changed paths. No live write without operation-specific permission, preview/approval and verified test/approved target; do not auto-increase budget, publish or charge without approval.
- Test using IDs in 08_ACCEPTANCE_TESTS.md; capture exact commands, results, environment, data origin and sanitized evidence. Reuse existing evidence only if relevant and verified; no fabricated outputs. Test upstream application in browser, not README-only. Security and license hard gates not optional for internal use.

## Goal archive protocol
For each completed task update TASKS.md; for each goal update GOAL_REGISTER.md and append GOAL_ARCHIVE.md only after acceptance. Archive includes commit, test IDs and levels, evidence paths, approval and limitations. If later test regresses, append regression and reopen goal. Each cycle append session log and update CURRENT_STATE/RESUME with next task and blockers. Update capability matrix and source audit only when actual changes occur. Record ADR for changes to scope/architecture/business rules. Do not overwrite previous evidence. Keep documentation concise, not a substitute for implementation.

## Stop / resume protocol
- INS achieved only when G01–G16 meet required levels, UAT/owner sign-off and internal GO; record snapshot, then continue ENS goals unless owner explicitly limits scope to INS.
- ENS achieved only after approved expanded goals meet acceptance and owner signs off. Mark both independently. Do not equate `all runnable tasks done` with `North Star achieved`.
- If no safe runnable work remains, record BLOCKED_EXTERNAL with exact owner action and evidence; stop current run rather than spin. Examples: actual provider scope/asset, vault reference, AGPL decision, settlement rules, test write approval, final UAT. Keep unrelated progress moving before stopping.
- If execution/session limit or environment failure, persist RESUME.md with precise next action, commit/test status and no secret. Next invocation resumes immediately without repeating completed work. Cannot guarantee uninterrupted background execution; never promise to run after session ends. Respect user stop and tool/permission limits.
- Final report each invocation: goals passed/partial/blocked, user-visible functions added, actual reused upstream modules, tests, real vs fixture, changed files/commit, open blockers and next runnable task. No claims of production readiness beyond verified gate.

## Start now
Read real workspace; reconcile prior P0-004/pivot state. If full app selection not done, begin G02 (Adport Cloud isolated run, Nalarin alternative, VentaSync conditional). If already done, use evidence and select highest unmet goal, preferably G05/G06 if authorized. Continue the loop. Do not return only a roadmap. Preserve everything working, choose the shortest safe path to North Star.
