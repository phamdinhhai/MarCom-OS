# MarCom OS V10.0 — Gate B Design Review Package & Track C Verification Evidence

**Date:** 2026-12-17  
**Deployed Commit:** `1b99713` (`main`)  
**Isolated Gate B Preview URL:** `https://marcom.losa247.vn/dashboard/marcom/v10-preview`  
**Untouched Production Baseline:** `https://marcom.losa247.vn/dashboard/marcom/optimization`  
**Execution Safety State:** `mode: read_only` (default), `killSwitchActive: false` — **ZERO live writes executed.**

---

## 1. Track C Backend, Action Boundary & AI Accuracy Evidence (ALL AUTOMATED GATES PASS)

| Suite | Command | Result | Key Coverage |
|---|---|---|---|
| Python V10 + V8.1 | `python -m pytest tests/test_v10_optimization.py tests/test_v81_performance.py -q` | **29/29 PASS** (`0.21s`) | Multi-level entity attachment without child-Ad C3/revenue fabrication; post-action `D1/D3/D7/D14/D30` anchored to confirmed execution timestamp, excluding partial action day, distinct date counting, blocking unexecuted/preview-only actions; full V8.1 performance & KPI parity |
| TypeScript Action Boundary | `pnpm exec vitest run test/v10-action-executor.test.ts` | **7/7 PASS** (`65ms`) | Default `read_only` gate; Ad-level budget rejected with `suggestedBudgetOwner`; ABO Campaign budget rejected when no CBO budget; VND zero-decimal vs USD 2-decimal minor units; `payloadHash` tampering rejected; post-approval Kill Switch blocks execution; Meta pause read-back verification (`executed_verified`) & idempotency (1 POST only); Bulk `eligible[]` vs `rejected[]` split (TikTok auth blocked) |
| TypeScript AI Accuracy + 25-Q Gold Suite | `pnpm exec vitest run test/v10-ai-accuracy-gold.test.ts` | **29/29 PASS** (`27ms`) | Strict JSON tool-arg parser (`parseToolArgumentsStrict` — zero `{}` fallback on malformed JSON); valid-JSON bounded payload serializer (`boundStructuredPayload` — zero raw `.slice()` JSON corruption + `{ truncated, totalRows, returnedRows }`); prompt-injection & PII sanitizer (`sanitizeUntrustedText`); deterministic `StructuredAiResponse` visual grounding; **25/25 EDURA gold KPI boundary questions** (`PL <28%/28-30%/>30%`, `Giá C2B <70k/70-90k/>90k`, `Giá C3 <180k/180-200k/>200k`) |
| TypeScript Typecheck | `pnpm exec tsc --noEmit` | **0 errors** | Full `@adport/cloud` strict typecheck |
| VPS Production Build (`123.31.39.227`) | `RAYON_NUM_THREADS=1 NODE_OPTIONS="--max-old-space-size=1280" pnpm --filter @adport/cloud build` | **PASS** (`2.1m` compile + `71s` tsc + `64/64` static pages) | Deployed `1b99713`; `marcom-engine` (`127.0.0.1:4173`, 75.8 MB) & `marcom-cloud` (`127.0.0.1:3110`, 208 MB) `active` with `2,931 MB` available RAM |

---

## 2. Live Provider Write Capability Matrix (Verified Read-Only Against VPS Vault)

| Provider | Connection | Live Read | MCP Write Tools | Native API Write Scope | Pause/Resume | Budget Edit | Status |
|---|---|---|---|---|---|---|---|
| **Meta Ads** | `0bf5a035-1a02-4b66-94af-874b55dc7416` (System User) | Verified (`v27.0`) | `0` (40 read-only) | **`ads_management: granted`** (live `/me/permissions`) | Campaign / AdSet / Ad ready | AdSet (ABO, VND zero-decimal) & CBO Campaign ready; **Ad-level rejected by platform** | `authorized_ready` (locked behind Owner `read_only` gate until approved) |
| **TikTok Ads** | `128d553c-69a9-40fa-8189-01526b27adba` (Official MCP OAuth) | Verified (`31` tools) | `0` (31 read-only) | **Blocked** (`code: 40105` on Marketing API `v1.3` with MCP token) | `contract_tested_blocked_auth` | `contract_tested_blocked_auth` | Truthfully gated until Owner connects native TikTok Marketing API `v1.3` write token |

---

## 3. Isolated Gate B Preview Architecture (`/dashboard/marcom/v10-preview`)

Implements all 5 canonical subviews under `Trung tâm Tối ưu Quảng cáo` against live read-only EDURA data (`/api/marcom/v6/bi`, `/api/marcom/v6/optimization`, `/api/marcom/v10/actions`) without modifying production `/dashboard/marcom/optimization`:

1. **`Tối ưu quảng cáo` (Default Table-First — `R01, R02, M01, M02, M03, M04`):**
   - Hierarchy tabs (`Tài khoản / Chiến dịch / Nhóm QC / Quảng cáo / Mã Tracking`, default `Quảng cáo`) + quick views (`Tất cả / Cần xử lý / Cơ hội tăng NS / Đang theo dõi / Chưa đủ dữ liệu`).
   - Separated independent filters: search, platform, delivery status, KPI status, optimization lifecycle, execution capability, and page size `{15, 25, 50, 100}`.
   - Dense table with sticky left full-name entity column + pinned right `Tối ưu` column (`Chi tiết` + `Xem trước`), multi-select `SelectionActionBar`, inline right-side Investigation Drawer (`Tổng quan / Bằng chứng / Phương án / Lịch sử`), and live read-only Action Preview Modal (live Meta state, CBO/ABO owner check, `payloadHash`, policy checks).
2. **`Việc cần xử lý` (`R03, R04, M05`):** Master-detail deduplicated worklist separating severity from data confidence.
3. **`Kế hoạch tối ưu` (`M06`):** Actionable plan builder from selected entities and budget scenarios with non-linear ROAS caveat.
4. **`Quy tắc tự động` (`R05, R06, M07`):** Visual AND/OR condition group builder + live Dry-Run on real rows + Vietnamese NL rule draft via Copilot (new rules always inactive).
5. **`Lịch sử & kết quả` (`M08`):** Live Meta/TikTok Capability Matrix, policy guardrails (`read_only`, `±20%`, `50M VND/day`, `5 actions/day`, `360m cooldown`, Kill Switch), and draft/receipt ledger.
6. **Upgraded Global Copilot (`M09`):** Renders deterministic server-grounded `StructuredAiResponse` (`kpi_strip`, `comparison_table`) above Markdown synthesis so visuals never hallucinate numbers.

---

## 4. Browser QA Status & Pending Owner Gate B Actions

- **Automated Chrome DevTools QA:** Attempted immediately post-deploy; Chrome timed out waiting for the Owner to click **"Allow"** on Chrome's **"Allow remote debugging?"** prompt.
- **Next step to complete Gate B:**
  1. Owner opens `https://marcom.losa247.vn/dashboard/marcom/v10-preview` directly to inspect the live interactive prototype (zero live writes can occur while `mode = read_only`), and/or clicks **Allow** on Chrome remote debugging so the agent can complete automated 3-viewport (`1440×900`, `1280×800`, `768×1024`) paired before/after screenshot capture.
  2. **Explicit Owner Gate B Decision Requested:**
     - Approve V10.0 design to proceed to **Gate C** (promoting V10 workspace into `/dashboard/marcom/optimization`), OR list requested UI/workflow adjustments.
     - Separately confirm whether to keep `mode = read_only` or authorize a single controlled Meta test target (e.g., 1 paused/low-budget ABO Ad Set on `EDA95`) for **Gate D** live write verification.
