# CLAUDE.md — MarCom OS Native Development Guide (VPS `/srv/marcom`)

This file equips coding agents running on VPS `123.31.39.227` (`ubuntu-2vcpu-4gb-1-0ui6p`) with immediate continuity so development resumes seamlessly without restarting discovery.

## 1. Mandatory Startup Reading Order

Before planning or editing code, read:
1. [AGENTS.md](AGENTS.md) — non-negotiable engineering, security, read-only, attribution & DoD rules.
2. [docs/README.md](docs/README.md) — documentation index.
3. [docs/delivery/CURRENT_STATE.md](docs/delivery/CURRENT_STATE.md), [docs/delivery/TASKS.md](docs/delivery/TASKS.md), [docs/delivery/ROADMAP.md](docs/delivery/ROADMAP.md).
4. [docs/north-star/README.md](docs/north-star/README.md), [docs/north-star/LONG_PHASE_AGENT_INSTRUCTION.md](docs/north-star/LONG_PHASE_AGENT_INSTRUCTION.md), [docs/north-star/GOAL_REGISTER.md](docs/north-star/GOAL_REGISTER.md), [docs/north-star/RESUME.md](docs/north-star/RESUME.md).
5. [docs/HANDOFF_Marketing_Sale.md](docs/HANDOFF_Marketing_Sale.md) — EDURA Marketing & Sale business definitions (`C1–C3`, `L1–L8`, `PL`, `DT theo cts`, `DT lũy kế`, `ARPU`, Paid-any vs L8).
6. [docs/MarCom_OS_Master_Instruction_V9.0.md](docs/MarCom_OS_Master_Instruction_V9.0.md) — V9.0 architecture & UX contract ([ADR-0018](docs/adr/0018-v90-product-design-rebaseline-and-workflow-contract.md)).

## 2. Authoritative Product Scope & Policy Decisions (Ratified)

- **Active advertising platforms ONLY:** Meta Ads and TikTok Ads, plus the two EDURA Google Sheets business sources (`EDURA_MARKETING_V1`, `EDURA_SALE_V1`). Do NOT expand to Google Ads, Shopee, Lazada, Zalo, CRM, POS, billing, or SaaS multi-tenant admin.
- **Internal single-user workspace:** Keep `MARCOM_INTERNAL_SINGLE_USER=1`; enforce tenant boundaries (`tenant.organizationId`), encrypted server-side credential vaults, and strict **default read-only** ad mutations (`V7-07` remains `DISABLED` / read-only unless explicit Owner approval is recorded).
- **Owner Policy Decisions (V9.0):**
  1. Overview preserves the 4 Ads blocks inside a collapsible lower section honoring active page filters.
  2. `Hiệu quả Marketing` includes embedded `Chuyển đổi theo thời gian (D1–D30)` tab (shared with Sale), unifies the 4 Ads hierarchy tables (`Tài khoản`, `Chiến dịch`, `Nhóm quảng cáo`, **`Quảng cáo`** default) directly inside `Hiệu quả Marketing` (not a separate workflow-breaking page), removes the `Ngày tạo C3 / Ngày đạt Level / Song song hai chiều` switcher so **both tables always display 29-column `Song song hai chiều` (`BC MKT TT` parity)** with 2-tier Excel grouped headers preserved even when customizing columns.
  3. Symmetric Meta & TikTok coverage guard (`Đạt KPI · Theo dõi · Vượt ngưỡng · Chưa đủ dữ liệu`): never classify partial coverage as `GOOD`/`BAD` unless explicitly scoped to a verified entity.
  4. Hide incomplete `EN` toggle (keep Vietnamese default + preserve `lib/i18n/`).
- **VPS Development-Only Data Boundary:** Never store real customer PII, production workbooks, or Windows private SSH keys/credential stores on this dev VPS. Use synthetic dev data (`marcom-engine-db`) or sanitized fixtures unless Owner explicitly authorizes staged integration.

## 3. VPS Runtime Layout & Resource-Constrained Workflow (2 vCPU · 4 GB RAM · 40 GB HDD)

- **Workspace:** `/srv/marcom` (branch `main`, Git remote `https://github.com/phamdinhhai/MarCom-OS.git`).
- **Python environment:** `/srv/marcom/.venv` (Python 3.14.4 + `pytest`, `openpyxl`).
- **Node/pnpm:** Node `v22.24.0` + `pnpm@11.8.0` (`apps/adport`).
- **Loopback Services (`127.0.0.1` only; public traffic via Caddy TLS `https://marcom.losa247.vn`):**
  - `marcom-engine.service`: `/srv/marcom/.venv/bin/python -u -B /srv/marcom/scripts/local_dashboard.py --persistent --port 4173` (Data Engine + `marcom-engine-db` + `marcom-engine-rest`, logs `/srv/marcom/logs/engine.log`).
  - `marcom-cloud.service`: Next.js `@adport/cloud` on `127.0.0.1:3110` (logs `/srv/marcom/logs/cloud.log`).
  - Docker Compose (`/srv/marcom/ops/adport-dev-compose.yml`): `supabase_db_adport` (`127.0.0.1:55322`) + `supabase_auth_adport` (`127.0.0.1:55321`, GoTrue v2.170.0).
- **Mandatory Concurrency & Memory Guardrails (4 GB RAM):**
  - Always set `export NODE_OPTIONS="--max-old-space-size=2048"` before TypeScript, Vitest, or Next.js builds.
  - Run **one** heavy build or test command at a time; never run `turbo run` unrestricted across all packages simultaneously.
  - Always pass `--maxWorkers=1` to Vitest and `--workspace-concurrency=1` to workspace package builds.
  - Run `pnpm exec next typegen` before `pnpm exec tsc --noEmit --incremental false` on clean `.next` trees so Next 16 `RouteContext` types exist.

## 4. Standard Verification & Ops Commands

- **Python unit/engine tests (fast):**
  `/srv/marcom/.venv/bin/pytest tests/ -q`
- **Cloud typecheck & targeted tests (single worker):**
  `cd /srv/marcom/apps/adport/apps/cloud && NODE_OPTIONS="--max-old-space-size=2048" pnpm exec next typegen && NODE_OPTIONS="--max-old-space-size=2048" pnpm exec tsc --noEmit --incremental false && NODE_OPTIONS="--max-old-space-size=2048" pnpm exec vitest run --maxWorkers=1 test/v9-gate-c-production.test.tsx test/v81-report-restore.test.tsx`
- **Build Cloud app:**
  `cd /srv/marcom/apps/adport/apps/cloud && NODE_OPTIONS="--max-old-space-size=2048" pnpm build`
- **Status check (`marcomdev`):**
  `/srv/marcom/ops/vps-status.sh`
- **Service Start / Stop / Update / Rollback (`root` via `ssh marcom-new`):**
  `systemctl {start|stop|restart|status} marcom-engine marcom-cloud caddy`
