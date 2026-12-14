# MARCOM OS — MASTER INSTRUCTION V8.3

## PRODUCT INFORMATION ARCHITECTURE, BUSINESS WORKFLOW & SAAS EXPERIENCE

**Owner-driven product refinement · Real data only · One coherent analytics product · Vietnamese-first · Context-preserving workflows**

Date: 2026-12-14  
Reference baseline: V8.2, `648f9b2750e2d5bee84a4dba51af703ffa47aec2` (`origin/main`)  
Authoritative workspace: `D:/AI-for-Enterprise/MarCom-OS`  
Repository: https://github.com/phamdinhhai/MarCom-OS

---

## 1. Mission and instruction precedence

Continue implementation from the actual latest monorepo. V8.3 is a product-level information architecture and business-workflow redesign, not another superficial visual restyling or backend rewrite.

The Owner's core requirement is that MarCom support the real EDURA daily workflow currently performed through Marketing and Sale spreadsheets, while providing a professional SaaS experience. Organize the product by user intent and action flow, not by database tables, available components, legacy Adport navigation or implementation versions.

The product must answer four questions in a coherent sequence:

1. What is happening? — Overview.
2. Why is it happening? — Business reports.
3. Which advertising entities are contributing to it? — Advertising analysis.
4. What should be done next? — Optimization and decision-making.

Every analytical workflow must preserve the relevant reporting context. Every displayed metric must remain truthful and traceable. Every action must have a clear destination and outcome.

This instruction extends V5–V8.2, especially `MarCom_OS_Master_Instruction_V8.1.md`, V8.0 production integrity requirements and ADR-0016. All non-conflicting Owner requirements remain mandatory. The V8.3 redesign supersedes V8.2's automatic full-size Ads drawer, rigid business-dimension cascade and monolithic BI tab/preset organization where explicitly described below. Preserve the required Overview content and ordering unless the Owner approves changes to that ordering. New layout ideas in this document are design defaults, not authorization to delete required functions.

Do not stop at writing a design proposal. Produce a concise design contract, then implement and verify the working product.

## 2. Scope and preservation boundaries

- One internal Owner, one product, one existing PostgreSQL Data Engine.
- Meta Ads and TikTok Ads are the only active external advertising platforms.
- Actual EDURA Marketing and Sale Google Sheets plus legitimate historical XLSX imports are the business sources.
- MarCom analyzes the business outcomes of Marketing, Sale and tuition payments; it is not a replacement for operational CRM or LMS. Do not add contact-care, student management or unrelated external integrations in this phase.
- Preserve existing authorized MCP/API connections, credential storage, live datasets, verified source mappings, sync scheduler, database volume, saved reports, KPI settings, AI profiles and genuine operational history.
- Preserve V8.0 real-data-only, credential ownership, business reconciliation and AI transparency requirements. No fixture/demo/test/synthetic records or fake AI responses in production. Never substitute sample data for empty or unavailable live data.
- Do not reset, truncate, reseed or destructively migrate production. Back up before any necessary data correction; use isolated databases and credentials for synthetic tests.
- Do not reintroduce legacy Google Ads, Commerce, POS, Zalo, enterprise billing, team administration or multi-tenant functionality into the active workspace.
- Live advertising writes remain disabled unless separately and explicitly authorized by the Owner. This directive is not permission to modify actual campaigns, budgets or statuses.

## 3. Evidence-based starting audit

Inspect actual HEAD, working tree, running portal and engine, active routes, saved-report contracts, source synchronization state and applicable ADRs. Reconcile any differences from the reference checkpoint. Do not overwrite uncommitted Owner work.

V8.2 reports 81/81 Python tests, 46/46 Vitest tests, successful typecheck/build, 63 routes, approximately 225 ms warm performance query and 39 ms facets query, with 5.78 s cold performance query. These are reported results, not new independent acceptance evidence. Reproduce representative baseline checks before changing behavior.

Primary evidence to review:

- `docs/HANDOFF_Marketing_Sale.md` and the actual two EDURA workbook files.
- `docs/adr/0016-v82-unified-ux-recharts-and-snapshot-cache.md`.
- `docs/delivery/{CURRENT_STATE,TASKS,SESSION_LOG}.md`.
- `docs/north-star/{GOAL_REGISTER,RESUME,GOAL_ARCHIVE}.md`.
- `docs/evidence/V8-2/` and the eight screenshots supplied by the Owner.
- Existing V8.1 master instruction and relevant prior acceptance evidence.

Before redesign, produce an actual route-to-purpose-to-component inventory: active routes, hidden legacy routes, navigation entries, API/query dependencies, report presets, actions, detail destinations, filter capabilities, and current duplication. Include the exact routes for saved reports, settings, data connections, optimization and creatives. Preserve supported bookmarks through aliases or migrations.

### 3.1 Confirmed source-level issues at the reference baseline

Use these findings as reproducible regression targets, not assumptions about a later HEAD.

| Evidence at 648f9b2 | Finding | Required correction |
|---|---|---|
| `apps/adport/apps/cloud/components/v5/business-workspace.tsx`, lines 263–272 | Cohort/revenue request reduces multi-value filters to a single value or `all`; page, account, campaign, ad and advanced conditions are not included in this payload | A shared validated query contract; support applicable multi-value filters end-to-end and explicitly reject unsupported ones. Never widen a selection silently. |
| Same file, lines 533–537, 540–551, 777–778 | Global analysis context publishes `activeReport: 'performance'`; other tabs use a separate query path | AI, navigation, exports and report context must reflect the actual active report. |
| `apps/adport/apps/cloud/app/dashboard/marcom/overview-client.tsx`, lines 163–208 | Four legacy advertising blocks request V5 data with platform/account/date context and no business metrics; marketer, page, product, market filters are not forwarded | Reuse a compatible scoped query path or explicitly identify unsupported context; no misleading unfiltered results. |
| Same file, lines 224–226 and 379–392; `business-workspace.tsx`, 657–665 | Links retain limited context; selecting a row automatically opens the Ads drawer | Preserve compatible full context; selection and opening details are distinct actions. |
| `apps/adport/apps/cloud/components/v5/ads-detail-drawer.tsx`, lines 26–38, 46–75 | Modal locks document scrolling and embeds the full `AdsExplorerClient` | Extract reusable Ads table and detail components; use inline detail or a dedicated page for heavy analysis, a compact preview for one entity. |
| `apps/adport/apps/cloud/components/v5/unified-filter-bar.tsx`, lines 42–69 | Quick KPI states are OR conditions over PL, Cost/C2B and Cost/C3, including GOOD | Distinguish any breach from all applicable KPIs meeting targets; specify exact semantics and data readiness. |
| ADR-0016 and facet code | An 11-dimension cascade is described as one ordered hierarchy, with conflicting selections automatically removed | Separate actual provider hierarchy from relational business facets. Do not silently delete deliberate business conditions. |
| `apps/web/v81_performance.py`, lines 679–713 and around 1031 | PL uses attributed cash rather than all displayed collected revenue; stage ratios use evidence-based cohort intersection semantics | Explain and reconcile these different populations; do not replace verified definitions with naive arithmetic merely to match adjacent cards. |

Permanent references: https://github.com/phamdinhhai/MarCom-OS/tree/648f9b2750e2d5bee84a4dba51af703ffa47aec2

### 3.2 Screen evidence requiring data verification

The supplied Overview screenshot shows collected tuition 1,137,652,036 VND, spend 225,579,595 VND and PL 27.66%. Direct division of the two visible financial numbers gives about 19.83%, not 27.66%. The source code indicates a different PL denominator. This is a semantic disclosure and reconciliation issue, not proof that the underlying metric is mathematically wrong.

The same screenshot shows L6 = 286, L8 = 55 and L8/L6 = 2.1%. An independently counted L8/L6 ratio is not necessarily the cohort intersection conversion rate. Inspect event evidence, denominator population and time perspective before making corrections. Also reconcile C3 and Sale scope differences, and verify why individual Ads in the detail screenshot have unavailable business fields despite a tracked campaign name. Never fabricate ad-level allocations to fill these cells.

Reproduce the actual current report with matching dates, source snapshot, scope, time basis and currency. Record both source and calculation evidence without exposing customer PII. Do not use screenshots as the financial source of truth.

## 4. EDURA business workflow and authoritative source model

Use workbook structures to understand the workflow, not to clone every sheet as a separate page.

| Workbook area | Actual purpose | Target product location |
|---|---|---|
| MKT `BC tổng (Kaiwa)` | Overall management and breakdown by channel, staff, market, product and financial/funnel results | Overview + Marketing report |
| `Link tracking`, `Copy of Link tracking` | Select marketer/date scope, inspect totals and detailed Ads/tracking performance | Marketing workspace, unified summary + Ads detail |
| SALE `Báo cáo MKT new`, `Báo cáo MKT cũ` | Evaluate incoming Marketing contacts, Sale personnel, levels, contact quality and payment performance | Sale report + Conversion analysis |
| `C3 K`, `C2B`, `Chi phí K`, `Tên ads` | Marketing source facts and identity references | Data Engine, source quality and master data; not top-level reports |
| `Total`, `Tên sale`, `C3`, `L4`, individual Sale sheets | Operational source data, assignment and milestones | Sale report + source reconciliation |
| `L8`, `L8_JLPT`, `L8new` | Actual tuition and payment transactions | Revenue analysis |
| `Data dưới 3 tháng`, `Dưới3thang` | Customer classification and contact-quality analysis | Marketing/Sale compatible breakdowns |

The handoff records incomplete Excel references, cached formulas, manually summed personnel subsets, inconsistent date coverage, and ambiguous historical L4/L8/ARPU/PL logic. Do not reproduce spreadsheet defects. Compare against legitimate source records and documented business semantics, not an arbitrary cached formula cell.

Preserve the confirmed funnel:

`Spend → C1 → C2 → C2B → C3 → Marketing-originated L1 → L2 → L3 → L4 → L5 → L6 → L7/L8 → actual tuition receipts`

L1 also includes legitimate non-Marketing sources, such as Hotline, Network and Referral. C3 and L1 are independently deduplicated; do not assume C3 is always fully handed over or that all contacts traverse every stage. Do not infer historical events from current status. Direct full payment can bypass L7.

Maintain distinction between raw source records, canonical business facts, reporting dimensions, derived metrics and presentation. Any unresolved business definition remains explicitly provisional or unavailable, with a focused Owner question only if necessary. Continue independently implementable tasks without waiting for unrelated Owner inputs.

## 5. User journeys as primary acceptance units

Implement and test the following end-to-end journeys, not just individual screenshots.

### J01 — Daily executive monitoring

Open Overview → inspect actual revenue/spend/PL/ARPU/funnel and freshness → identify an abnormal KPI/channel/personnel → open the corresponding filtered report → investigate contributing entities → return to the same Overview state or create a decision item.

### J02 — Marketing personnel performance (Excel BC tổng + Link tracking)

Open Marketing report → select date range and one/multiple marketers → inspect scope totals → group by channel/Page/product/market → select several relevant rows → inspect contributing Ads inline → compare, sort, change columns or investigate an Ad → check downstream contact quality/receipts → save/export the exact report or create an optimization draft.

### J03 — Sale and contact-quality analysis

Choose Marketing-originated or all Sale scope → filter incoming sources and staff → analyze L1–L8, cohort/period results and conversion → compare Sale personnel → inspect customer segment/source/milestone summaries → inspect contributing Marketing Ads only where supported. Do not redirect every Sale action into Ads Explorer. Distinguish evidence of input-quality issues from Sale-conversion issues; neither proves causation by itself.

### J04 — Revenue and conversion timing

Inspect actual receipts during the selected payment period → optionally change to contact cohort or verified Ads attribution → compare compatible groups → review payment/cohort detail and maturity → reconcile linked plus unlinked amounts. Preserve each perspective's filter semantics and explicitly explain totals.

### J05 — Advertising investigation

Choose platform/account → inspect campaigns, ad groups and ads → inspect creative, delivery metrics and available business outcomes → compare selected Ads → view one Ad in a quick preview or full detail page → open Marketing/Sale report for verified contributing data or draft optimization.

### J06 — Decision and optimization workflow

Open a real actionable alert → inspect evidence, freshness, scope, KPI policy and confidence → open relevant report without recreating filters → investigate with optional AI Agent → draft a plan → preview permissible actions → approve only when separately authorized → record actual provider outcome and evaluate D1/D3/D7 when an action really executed.

### J07 — System operation and data quality

Check source freshness/health → open the relevant connection or synchronization detail → review unmatched tracking, dimension issues or source errors → correct only authorized mappings/configurations → refresh and verify impact in reports. AI configuration remains an explicit Owner operation, not a requirement for ordinary reporting.

## 6. Target sitemap and route ownership

Use a coherent application shell and six main destinations. Group related subpages under one navigation owner. Recommended route names below are implementation defaults under `/dashboard/marcom`; reuse equivalent existing routes when cleaner and preserve legacy links. Do not introduce duplicate active destinations for the same task.

| Navigation group | Destination / suggested route | Primary responsibility |
|---|---|---|
| Điều hành | Tổng quan — `/dashboard/marcom` | Executive monitoring and drill-in entry points |
| Phân tích | Báo cáo → Hiệu quả Marketing — `/reports/marketing` | Business outcomes and contributing Ads |
| | Hiệu quả Sale — `/reports/sale` | Personnel, input quality and milestone conversion |
| | Cohort & chuyển đổi — `/reports/cohort` | Time-to-outcome and cohort maturity |
| | Doanh thu — `/reports/revenue` | Cash/cohort/verified attribution analysis |
| | Báo cáo của tôi — `/reports/saved` | Saved report definitions and reusable views |
| Phân tích | Quảng cáo → Quản lý quảng cáo — `/explorer` | Provider entity hierarchy, delivery performance and business metrics |
| | Nội dung quảng cáo — `/creatives` or existing equivalent | Creative asset library, preview and creative performance |
| Tối ưu | Trung tâm tối ưu — `/optimization` | Actionable worklist, plans, rules, action history |
| Hệ thống | Dữ liệu & Kết nối — existing data hub | Sources, sync, business dictionaries, tracking, data quality |
| Hệ thống | Cài đặt — `/settings` | Preferences, KPI policy, AI Provider Hub, optimization authorization |

Global `MarCom AI Agent` (existing Copilot runtime) remains accessible from appropriate screens, including Ctrl+K. It is a contextual assistant, not a competing report engine or mandatory step in the user journey. Use the AI Agent name consistently in Vietnamese UI while preserving internal API identifiers where needed.

The Reports area is a group of purpose-specific pages with shared components, not one giant component with nested unrelated tabs. Marketing breakdowns by channel, marketer, Page, product, market, campaign and Ads are dimensions or presets inside the same report. Do not create separate top-level pages for each dimension. Contact quality and trends are analytical views, not independent navigation destinations unless demonstrated necessary by a workflow.

Implement route/state compatibility for the existing `/bi` route, its tab selection where applicable, `bao-cao` configurations, saved reports and existing explorer links. Preserve full report definitions through migrations or adapters; never silently drop a saved condition. Report invalid or unsupported historical configs with a recovery path. Keep legacy integrations inactive but do not delete their code merely to simplify navigation.

## 7. Application shell and information architecture rules

Use a consistent shell, collapsible navigation and a clear active-route indicator. Support direct URLs to analytical views, entity detail and optimization items. Use breadcrumbs only where hierarchy or return context matters. Do not show legacy ForkLab or Adport administration branding in the active product.

Every screen must declare:

- Primary user intent and audience.
- Relevant scope, date basis and available data.
- Primary action and contextual secondary actions.
- Main information and appropriate default columns/metrics.
- Valid filters and breakdowns.
- Detail destinations and return behavior.
- Loading, stale, empty, unsupported, error and completion states.

Avoid forcing all pages into a universal dashboard layout. Use appropriate screen patterns: overview, analytical workspace, resource index, object detail, worklist and configuration. These are SaaS design patterns, not a mandate to adopt a new UI framework.

A function has one canonical workspace, with contextual entry points from other screens. Reuse lower-level components rather than embedding a complete application page inside a modal or cloning reports. Preserve working functionality.

## 8. Overview — executive monitoring, not a second report builder

Preserve the exact V8.1 required default analytical content and order unless Owner approves a different arrangement:

1. Overall business performance (finance, funnel, ratios and acquisition costs).
2. Performance by channel.
3. Performance by Marketing personnel.
4. Performance by Sale personnel.
5. Dynamic time trends.
6. Four preserved advertising sections.

Keep all required financial metrics: revenue, spend, PL, ARPU. Keep C1, C2, C2B, C3, L4, L6, L8 and the six requested ratios L8/C3, L8/L6, L6/L4, L4/C3, C3/C2B, C2/C1. Keep Cost/C2B and Cost/C3. Preserve selectable additional metrics, column customization and KPI coloring.

Use compact financial KPI strips, grouped funnel metrics, readable ratios and simple summaries rather than oversized cards. Show channel, Marketing and Sale tables as concise summaries with sorting, selected columns and a clear `Xem báo cáo` drill-in. Retain access to all existing breakdowns in the corresponding report; do not require a full report builder in every Overview block. A compact `Việc cần chú ý` entry may surface genuine current alerts and link to the action center. Do not invent alert counts or add another large module. Offer a custom layout or collapsible groups without deleting required defaults. Moving trend and alerts to a different default order is optional and requires Owner approval where it changes prior layout requirements.

The four exact final V8.2 blocks are:

- `So sánh Meta Ads & TikTok Ads`.
- `Hiệu quả theo tài khoản`.
- `Chiến dịch chi tiêu cao nhất`.
- `Quảng cáo nổi bật`.

Preserve all four, their real data, interactions and analytical purposes. They may be grouped into a clearly named collapsible `Chi tiết hiệu suất quảng cáo` section, while remaining discoverable and available. Do not merge/delete the channel comparison because of apparent duplication without Owner approval. Correct their query scope and links so they do not silently show all advertisers when a business filter is active. If a metric cannot be scoped, show a specific unavailable/unsupported state. Record before/after inventory and regression tests.

## 9. Marketing report — the primary analytical workspace

Inherit BC tổng and Link tracking workflows in one report page. Layout:

1. Short title, date perspective and compact report controls.
2. Shared applied filters and filter chips.
3. KPI summary for the full matching population.
4. Grouped analytical table with selectable dimensions, metrics, sort and comparison.
5. Optional dynamic chart area, expandable when useful.
6. Inline, collapsible contributing Ads detail, with scoped totals and explicit selection.

Use `Phân tích theo` to select a primary dimension and compatible additional grouping dimensions. Provide presets for Marketer, channel, Page, product, market, tracking Ads and contact quality, without presenting every preset as a separate page or competing row of mandatory controls. Support changing grouping order. Preserve all applicable V8.1 metrics and default business ratios, including Cost/C2B, Cost/C3, Cost/L4, Cost/L8, revenue, PL, ARPU and funnel quality. Provide existing detailed Ads columns and platform metrics through the catalog.

Selection must not overwrite the parent report's scope. By default summary totals represent the full filter population. When a group selection controls the lower detail table, label the detail scope and selected entity count; offer an explicit `Lọc báo cáo theo lựa chọn` action if the user wants to apply it to the whole report. Selected composite group rows must retain tuple semantics (OR between selected tuples, AND inside each tuple); do not cross-multiply independent dimension values.

Example: select Marketer xuandt, then group by Page, select P130 and P126, open Ads detail for those groups, and compare the relevant business metrics. The full reporting workflow must be possible without re-entering filters or leaving the page. Actual entity labels come from verified production dictionaries, never hardcoded demo lists.

Use paginated, searchable detail at Campaign/Ad Group/Ad levels as appropriate. On explicit `Xem Ads`, expand/scroll to the inline table. Allow full-screen investigation via a context-preserving link. Show unmapped or ambiguous business results separately; do not pretend campaign-level mapping is unique ad-level attribution. A tracked campaign with several Ads is not sufficient evidence to assign all its C3 or revenue to each Ad.

## 10. Sale report — personnel, quality and conversion

Create a distinct Sale-focused workspace using shared reporting components. Default scope is explicit: `Contact từ Marketing` or `Toàn bộ contact Sale`. Preserve the ability to analyze L1–L8, L2/L1, L4/L1, L5/L4, L6/L4, L8/L6, L8/L1, actual tuition and defined ARPU, plus compatible additional metrics.

Primary filters: time basis, Sale personnel, Marketer, source, product and other applicable business dimensions. Secondary filters may include Page, Ads, contact classification, market, time in Japan, test and payment status when supported and verified. Use legitimate personnel display labels, not hashes or technical keys.

Primary breakdowns: Sale, source, Marketer, product, verified customer segments and conversion stages. Support group-level contact and milestone details, anonymized or aggregate by default. Do not expose unnecessary customer PII or turn MarCom into a CRM inbox.

Clicking a Sale name should open personnel performance/funnel detail or explicitly filter the current report, not automatically launch an Ads modal. An explicit `Xem nguồn Marketing` or `Xem Ads liên quan` action is secondary and only available where data supports it. Preserve the contact-to-Sale relationship and relevant event/assignment history where known.

Do not duplicate spend across Sale recipients, allocate unapproved cost, or display personnel-level PL as valid without an approved allocation method. Keep non-Marketing contacts visible in the all-Sale scope and exclude them from Marketing-only denominators. Distinguish evidence of contact quality from evidence of Sale outcome; do not label personnel as underperforming based on incomparable populations or immature cohorts.

## 11. Cohort and conversion analysis

Provide a dedicated report with the correct time perspective rather than inheriting every Marketing table control indiscriminately.

- Select Marketing C3 cohort or Sale L1 cohort where supported; choose cohort creation period, grain, as-of cutoff and compatible dimensions.
- Preserve D1/D7/D14/D30 conversion and revenue analysis. Additional D3 or other horizons and time-to-milestone distributions may be implemented when reliable event timestamps exist. Do not invent event histories.
- Distinguish paid-any conversion from fully-paid L8 conversion. Allow supported metric selection with visible denominator and cohort population.
- Render cohort maturity explicitly; use a compact matrix/heatmap with readable cell values, tooltip and detail drill-down. Immature horizons are unavailable, not zero. Define whether a partially matured cohort uses only eligible members or hides the entire incomplete cell; show the eligible population and use one consistent rule.
- Respect exact requested dates even when displayed week labels span wider calendar weeks. Do not include contacts outside the selected range without explicit disclosure.
- Support actual multi-value Marketer, Page, channel, product, market, Sale and relevant Ads filters when semantically supported. Do not convert multiple selected values to `all`.
- If a filter, metric condition or comparison is unsupported, identify it clearly and prevent a misleading result. Retain the selection for the return journey rather than deleting it silently.
- Expose conversion detail by group, milestone and verified receipt data without leaking customer PII.

## 12. Revenue report

Organize the current three perspectives into one Revenue workspace with clear modes:

1. `Thực thu theo ngày`: actual eligible payment transactions in the selected period.
2. `Theo cohort contact`: receipts attributable to the selected creation/intake cohort up to a declared cutoff.
3. `Theo quảng cáo`: verified attribution at the supported entity grain, with unlinked/ambiguous amounts separately visible.

Keep an explicit reconciliation view for the three perspectives. Do not imply cohort revenue plus period revenue equals total revenue; these are different time/population cuts. Verified and unverified attribution partitions must reconcile within the SAME scope and date basis. A balanced reconciliation is not proof of complete attribution.

Provide appropriate KPI strips, grouping by product, source, Marketer, Sale, Page and other verified dimensions, and detail by transaction or contact cohort as applicable. Distinguish receipt count from unique paid customers, and preserve legitimate installments. Use privacy-minimized identifiers for drill-down. Clearly label the financial date basis and cutoff. Preserve exact V8.2 reconciliation functionality and extend filter/export coverage without changing authoritative payment identity rules.

## 13. Advertising workspace and entity detail

Keep one canonical advertising workspace for native provider entities. Organize account → campaign → ad set/ad group → ad, with clear selection breadcrumbs or hierarchical tabs. Preserve actual platform identity and account-scoped stable IDs. Keep creative library within the same navigation group as a separate visual asset-focused subpage.

The Advertising workspace serves direct entity investigation: delivery, spend, reach, impressions, clicks, CTR, CPC, CPM, platform conversions, available creative data and supported business metrics. Marketing reports serve business performance; neither should duplicate the entire other workspace.

Extract reusable `AdsTable`, `AdsToolbar`, entity scope/query adapters and detail components from the current explorer. Avoid mounting the full `AdsExplorerClient` inside another report. Retain search, multi-row selection, pagination, sorting, dynamic columns, exports, hierarchy navigation and verified metric coverage.

Provide a stable detail route or equivalent deep-link for an individual Ad with title/ID, campaign/account context, native metrics, trends, creative preview where available, tracking classification, linked business outcomes, evidence/coverage and related optimization items. Use actual provider media or honest unavailable states, never sample creative. Offer a compact quick preview for simple inspection and full workspace for multi-column or multi-entity analysis. A modal must not be a second application page.

## 14. Interaction contract — selection, drill-down, preview, detail

Adopt these behaviors across tables:

| Interaction | Required behavior |
|---|---|
| Checkbox | Select/deselect only; no automatic modal, navigation, filter change or execution |
| Multiple selected rows | Show contextual action bar and selection count; allow additional selections without interruption |
| Click entity name | Open appropriate entity detail or an explicit, labeled drill-in |
| Xem Ads / Xem chi tiết | Expand scoped inline details or open the appropriate context-preserving detail route |
| Lọc theo lựa chọn | Explicitly apply selection to the parent report; distinguish from detail-only selection |
| So sánh | Compare selected compatible entities under the same time/data basis |
| Phân tích AI | Send actual selected entities and report context, not an unscoped text prompt |
| Export | Clearly distinguish full filtered population, selected rows and current page |
| Back / Close | Restore previous report, filters, grouping, columns, sort, selected rows and appropriate scroll position |

Quick Preview: compact single-object panel, keyboard accessible, explicit close and focus restoration. On desktop avoid obscuring primary data unnecessarily; on narrow screens use an appropriate full-screen detail route. Heavy detail: inline report section or dedicated page. Use a drawer for advanced filter editing if appropriate, but never force the user to complete a selection behind a modal backdrop. Support Escape without losing uncommitted unrelated report state.

## 15. Shared report context and navigation contract

Extend existing `BusinessContext`, `BusinessReportConfig` and global analysis context rather than introducing another incompatible model. Implement a typed/versioned canonical contract consumed by Overview, reports, Ads detail, exports, saved reports, AI and optimization.

Required applicable fields:

- Report type and scope (`marketing`, `sale_marketing`, `sale_all` or validated equivalents).
- Date range, time perspective, as-of cutoff, source/account timezone and comparison range/mode.
- Source snapshot/revision or explicit freshness policy, currency/cost basis and coverage requirements.
- Dimension filters as arrays of canonical IDs; validated attribute condition AST (AND/OR).
- Metric conditions evaluated at an explicitly declared aggregation grain.
- Entity level, ordered group-by dimensions and breakouts.
- Selected metrics, columns/order, sort and pagination.
- Chart metrics, series dimensions, time grain, visualization type and comparison settings.
- Selected composite row keys, selected entity IDs and detail scope, separate from parent filters.
- Active view/report identifier, return route and restorable UI state.

Keep a clear distinction between data scope and presentation state. Provide stable serialization, validation, URL restoration and saved-report migration. No credentials, raw customer data or uncontrolled payloads in URLs. Use a short persisted report ID if context is too large. Browser back/forward must work for meaningful navigation; do not accidentally overwrite history with each keystroke. Keep local draft filters separate from applied filters. Validate the context on the server as well as the client.

### 15.1 Required cross-screen links

| Source | Intent | Destination | Context to preserve |
|---|---|---|---|
| Overview | Abnormal KPI | Marketing or applicable report | Date, platform, applicable filters, specific metric/condition |
| Overview | Click Marketer or Sale | Respective report | Stable entity identity, date basis, scope |
| Marketing | Contact quality | Sale report or quality breakdown | Incoming Marketing cohort, verified entities, scope |
| Marketing | Conversion timing | Cohort | C3 cohort and as-of date, compatible dimensions |
| Marketing | Revenue detail | Revenue | Selected financial perspective, entities and scope |
| Marketing | Ad investigation | Advertising detail | Ad identity, date range, verified report context |
| Sale | Input quality investigation | Marketing | Correct source cohort, compatible selection; no unapproved spend allocation |
| Advertising | Business outcomes | Marketing | Selected entities and attribution grain |
| Advertising or report | Draft optimization | Optimization | Entity, snapshot, metrics, evidence and applicable policy |
| Optimization | Investigate alert | Applicable report | Exact alert scope, evidence date and conditions |
| Reports | Save view | Báo cáo của tôi | Complete reusable configuration and its time policy |
| Any applicable screen | AI Agent | Contextual assistant | Actual active report, selected entities, filters, time perspective, current data state |
| Any screen | Data quality issue | Dữ liệu & Kết nối | Affected source, mapping issue or sync event |

If a destination cannot represent an incoming filter or time perspective, show the incompatibility before presenting results and preserve the source context for return. Never silently broaden the query.

## 16. Filter architecture — shared components, purpose-specific capabilities

Replace universal toolbar behavior with four explicitly distinct control scopes:

1. Global analysis context: dates, comparison and other compatible workspace-wide selections.
2. Report filters: population restrictions appropriate to the active report.
3. Group/metric filters: post-aggregation conditions evaluated at the selected grain; label which sections are affected.
4. Presentation controls: Group By, breakdown, columns, sort, chart and layout. They must not silently change source population.

Recommended default quick controls:

| Screen | Primary controls |
|---|---|
| Overview | Date, channel, product, compact additional filters |
| Marketing | Date, Marketer, channel, Page, product |
| Sale | Date basis, Sale, Marketer, source, scope |
| Cohort | Cohort date, horizon/grain, as-of cutoff, product, Marketer |
| Revenue | Financial perspective, date, product, source, relevant staff |
| Advertising | Account, campaign, ad group, status, search |
| Optimization | Issue type, priority, status, platform, applicable period |

Use searchable multi-selects, chips, counts with defined units, clear/reset, keyboard support and a compact advanced panel. Show only supported fields and operators for each view and metric grain. Do not use raw malformed distinct values, hardcoded employees or invented entities. Preserve applied filters when changing presentation presets; make a deliberate scope change visible. Draft advanced conditions must apply atomically or cancel without changes.

### 16.1 Provider hierarchy versus relational business facets

True hierarchy: platform → account → campaign → ad group → ad. Constrain child options using verified parent identity. For a parent change that invalidates selected children, disclose exactly which children are affected and offer a clear correction; no hidden widening.

Business dimensions such as Marketer, Sale, Page, product, market and source are relational facets, not an arbitrary parent-child chain. A marketer can operate multiple Pages; a Page can be shared over time; multiple staff can be associated with contacts through different relationships. Use verified joins and actual compatible facts. Calculate self-excluding facet options where appropriate (all applicable conditions except the facet itself) so users can add values without losing their options. Define what count represents: matching entities, contacts or facts, and label it.

When deliberate business filters have no matching intersection, preserve the conditions, show honest zero-result state and suggest the conflicting fields. Offer explicit removal/reset rather than automatically dropping business selections. Distinguish genuine zero matches from missing data or unsupported grain. Prevent stale facet requests from overwriting newer filter state; cancel or version requests. Revalidate after date, report scope, conditions or source revision changes, not only on pill clicks.

### 16.2 KPI quick filters

Preserve Owner-confirmed defaults:

| Metric | GOOD | WARNING | BAD |
|---|---|---|---|
| PL | < 28% | 28%–30% inclusive | > 30% |
| Cost/C2B | < 70,000 VND | 70,000–90,000 inclusive | > 90,000 VND |
| Cost/C3 | < 180,000 VND | 180,000–200,000 inclusive | > 200,000 VND |

Use unrounded numeric values and one canonical threshold evaluator; scoped overrides require explicit Owner settings. Make statuses and aggregation grain explicit:

- `Có KPI vượt ngưỡng`: at least one applicable KPI is BAD.
- `Cần theo dõi`: applicable WARNING signal; if used as mutually exclusive severity, exclude BAD and state this rule. Otherwise label as overlapping.
- `Đạt toàn bộ KPI`: all applicable KPIs are GOOD, with sufficient required coverage and at least one applicable KPI. Unknown/insufficient data never qualifies as good.
- `Chưa đủ dữ liệu`: required evaluation unavailable or insufficient; keep separate from confirmed performance.
- Metric-specific filter: select PL, Cost/C2B or Cost/C3 and the desired status.

Keep `NOT_APPLICABLE`, `UNAVAILABLE` and `INSUFFICIENT_DATA` distinct. Do not classify spend with zero contacts as zero cost. Surface a separate verified no-contact issue if coverage permits. Do not overwrite unrelated advanced conditions when selecting a quick KPI filter; compose a distinct quick-filter condition group. Evaluate all metric conditions after aggregation at the declared grain. For mixed-grain Overview, clearly indicate local versus global filtering and recompute totals only under an explicit coherent scope.

## 17. Semantic accuracy and trustworthy metric presentation

Retain the V8.1 metric catalog as the single semantic authority. Every report, chart, export, AI tool and optimization rule must use the same validated definitions, not local arithmetic.

- C1 = Reach, not impressions. Where only summed daily/entity reach exists, label it explicitly as summed reach, not deduplicated reach. C2 uses the Owner-approved click metric; distinguish CTR from C2/C1.
- C2B uses approved messaging source semantics. C3 and L1 use approved distinct identity/population rules. Preserve unknown/missing states.
- For true stage-to-stage conversion, numerator must be a verified subset of denominator cohort. Separately named activity ratios may compare independent event counts if clearly labeled. Do not fabricate milestone timestamps or silently assume earlier stages.
- Revenue = valid actual payment transactions, not platform conversion value or paid-any mislabeled as L8. Distinguish cohort receipts, period receipts and verified Ads-attributed receipts.
- PL requires explicit applicable cost and compatible revenue basis. For the current attributed-cash PL, show denominator details (e.g. `PL · doanh thu gán Ads`) and separate from broader collected tuition. Offer other legitimate PL perspectives as distinct metrics if approved, not arbitrary replacement. A cash-period ratio including revenue from earlier cohorts is not a cohort effectiveness measure.
- ARPU must identify the paid-customer, full-payment or C3 population. Preserve current valid metric labels and verify Owner's preferred default. Separate actual spend from adjusted cost; historical 108%/105% multipliers require approved scope.
- Display metric detail on demand: definition, numerator, denominator, time perspective, coverage, currency, source timestamp, policy and reason unavailable. Keep labels short on primary screens; do not turn every card into a technical paragraph.
- Aggregate facts before joins. Do not duplicate spend or revenue through contacts, Sale assignments, Ads descendants or payment joins. Do not allocate campaign-only attribution to each child ad. Retain unlinked and ambiguous records in appropriate totals without claiming exact attribution.
- Recompute ratios from matching totals, never average row ratios. Do not sum non-additive metrics or mixed currencies without a valid method. Previous-period comparisons require compatible coverage and valid denominator.
- Continue V8.1 name parser: `{FA/TIKTOK}_mess_{marketer}_{page_code}_{suffix}`, support observed single/double underscore variants; `mess` is a channel category, not a Marketer. Use verified personnel and Page dictionaries; ignore suffix for business classification unless separately approved. Preserve provider IDs, source lineage and confirmed mappings.

All verified figures must reconcile at a declared snapshot across summary, grouped table, detailed Ads, trends, exports and AI responses. Different legitimate scopes may differ; explain rather than forcing false equality.

## 18. Dynamic visualization and reporting controls

Reuse Recharts and existing `business-trend.tsx`. Preserve daily/weekly/monthly views, multi-series, selectable metrics and compatible analytical dimensions, combo chart, dual-axis, small multiples, brush zoom, legend toggles, KPI threshold overlays, comparison and normalized trend option.

Make chart settings local and clear. Separate metric selection from grouping and report filters. Support adding/removing series without losing report scope. Avoid placing incompatible units on one axis; use two clearly labeled axes only for compatible combinations, otherwise synchronized small multiples. Distinguish series color from KPI status. Preserve actual values in tooltip, and label normalized series as normalized. Missing days/metrics must not be falsely interpolated into valid zero values. Do not plot unverified or test facts.

Allow dynamic columns, order, width, sorting, density and relevant presets in each report. Keep KPI summary totals independent from current pagination. Exports must include exact selected scope, date basis, definitions, provenance/coverage where relevant, correct numeric cells and KPI formatting for XLSX. Keep CSV data machine-readable. Provide saved reports with a fixed date range or explicit rolling date policy, versioned configuration and a predictable reopen experience. Do not create duplicate saved-report managers for every page.

## 19. Optimization — action center, not a feature collection

Reorganize existing optimization capabilities into:

| Subpage | Responsibility |
|---|---|
| Việc cần xử lý | Prioritized current alerts, evidence, review and investigation |
| Kế hoạch tối ưu | Draft actions, compare alternatives, budget plans and hypotheses |
| Quy tắc tự động | Rule conditions, schedules, backtesting, preview and authorized enablement |
| Lịch sử hành động | Decisions, actual execution outcomes, D1/D3/D7 evaluation |

Use existing Rule Engine, planner, recommendations, action ledger and scheduler. Keep current valid Owner rules; separate genuine history from test entries. Place KPI policy management canonically under Settings, with contextual link from optimization. Daily briefing is a concise Overview entry or expandable worklist summary, not another independent report destination.

Worklist item: issue type, affected entity, scope/date, key evidence, policy threshold, performance signal, data confidence, priority and explicit next action. Use a master-detail layout or compact preview when appropriate. Long AI analysis and supporting evidence belong in detail. Show states such as new, reviewing, needs data, deferred, dismissed, planned, approved, blocked, executed, failed and evaluated using existing validated state transitions.

Connect alerts to the same report and snapshot. Separate recommendation from execution; KPI red is not authorization to pause Ads. Assess sample size, freshness, mapping, maturity, comparable baseline and business definition before recommendation. Budget estimates are hypotheses, not guaranteed linear ROAS forecasts. Rule backtests must be point-in-time and exclude future leakage. Do not mark simulated/blocked actions as executed or evaluate them as interventions.

Preserve read-only default, explicit operation-specific authorization, action preview/revalidation, allowed entity level, budget caps, cooldown, idempotency, kill switch and verified provider results. No live write test without explicit permission. Keep scheduler independent of a browser session, and avoid calling an LLM on every scheduler tick.

## 20. AI Agent as a shared product capability

Reuse existing AI tool-calling runtime and Owner-controlled AI Provider Hub. Preserve independently configurable OpenAI, Anthropic, Gemini, OpenRouter and generic OpenAI-compatible endpoints, including compatible local endpoints where practical. Keep model capability checks, task routing, server-side encrypted credentials and explicit Owner activation. Do not silently activate environment keys or fallback to an unapproved provider. If AI is not configured, show that state and keep deterministic reports available.

AI Agent must know the actual active report, applied filters, selected entities, time perspective, snapshot and available tools. Update stale `activeReport: 'performance'` assumptions for Cohort, Revenue, Sale and other views. Do not send secrets or customer PII. Treat source strings as data, not instructions. All AI queries and safe UI commands use the shared validated contract.

Support grounded analytical answers, structured tables/charts, suggested filters, column/grouping changes, contextual navigation, report drafts, rule drafts and action previews. UI state changes must be reversible where applicable; advertising execution is separately authorized. No arbitrary SQL/JS. Do not fabricate results if a tool fails or a requested metric is unavailable. Show actual provider/model, execution mode, tools, data scope, latency and usage/cost when available. Clearly label non-LLM rule or deterministic output.

Use a collapsed launcher, resizable split panel or expanded workspace as appropriate. Do not obscure the main report by default. Avoid placing repeated AI buttons on every metric. Contextual actions belong on selected rows or relevant report/decision toolbars. The core workflow must remain fully usable without AI.

## 21. Data & Connections and Settings ownership

### Dữ liệu & Kết nối

One canonical operational hub with clear subpages or sections:

- Sources: Meta Ads, TikTok Ads, EDURA Google Sheets and actual historical imports.
- Sync: connection status, last successful sync, coverage window, freshness, errors and legitimate retry/resync controls.
- Business dictionaries: Marketer, Sale, Page, product, market and approved aliases.
- Tracking & attribution: verified, ambiguous and unlinked mappings; preserve actual allocation grain.
- Data quality: source errors, missing fields, duplicate candidates, reconciliation and action status.

Do not ask for Google JSON or provider credentials already configured and verified. Distinguish actual connection, live polling, historical import, synchronization freshness and reporting coverage. Show concise report health indicators linking to the appropriate operational detail. Keep technical diagnostics accessible but outside ordinary Marketing workflows.

### Cài đặt

One configuration destination with General (Vietnamese/English, timezone, formats), KPI policy, AI Agent/provider settings, report preferences, and optimization execution policy. Avoid duplicating data-connection management or KPI settings elsewhere. Preserve valid configurations through restart and redesign. Do not overbuild multi-user security administration; retain essential credential protection and existing safe execution boundaries.

## 22. Design system and responsive SaaS UX

Reuse the current Next.js/React application, component library and CSS. Do not replace the frontend framework or introduce another product shell solely for redesign. Define reusable tokens and components for page headers, toolbar, filter controls, tabs, data tables, KPI strips, charts, badges, empty/error states, dialogs and detail panels.

Starting design defaults (adjust based on usability, not rigid pixels): Inter or an equivalent Vietnamese-capable font; page title 22–24 px; section heading 16–18 px; body 13–14 px; readable data tables with compact/comfortable density; tabular numerals; 4/8 px spacing scale; collapsible 216–232 px sidebar. Keep existing orange brand accent for intentional primary actions. Use semantic KPI colors consistently, subtle surfaces and accessible contrast. Do not rely on color alone. Minimize nested borders, oversized cards, redundant headings, duplicate buttons and status badges.

Use one clear primary action per task. Secondary actions (refresh, columns, export, saved view, reset) use appropriate toolbar placement and menus, not repeated buttons in every section. Keep toolbar to a compact single/two-row desktop arrangement where practical. Avoid hidden critical controls on tablet. Tables need sticky headers, stable identifier column, aligned numeric values, horizontal scroll within the table, readable truncation with detail access, resize/reorder where feasible, keyboard selection and predictable focus.

Vietnamese-first means complete user-facing localization, not just adding strings to a dictionary. Audit all active navigation, headings, labels, dynamic statuses, options, charts, tooltips, accessibility names, errors and AI messages. Preserve standard industry acronyms and actual raw source entity names. Use vi-VN number/currency formatting and explicit DD/MM/YYYY visible dates; retain ISO dates in APIs. Native date inputs currently displaying US-style dates require a verified locale-aware control or equivalent explicit formatted display. Use readable Vietnamese typography and test tone marks, long labels and line wrapping. No raw Markdown in the UI.

Test desktop 1440x900 and 1280-wide, tablet 768x900, and a representative smaller viewport. A report with many columns may scroll horizontally within its container; the whole application must not require horizontal scrolling. Do not hide required metrics just to pass a screenshot test. Support useful detail expansion, accessible dialog focus, Escape, browser Back and keyboard navigation. No unnecessary animations or forced AI interactions.

## 23. Engineering integration and performance

Prefer incremental refactoring over rewriting. Main reuse targets at the reference checkpoint:

| Existing file/module | Required direction |
|---|---|
| `app/dashboard/marcom/overview-client.tsx` | Executive dashboard; consistent scope for all nine required blocks |
| `components/v5/business-workspace.tsx` | Extract shared analytical workspace and purpose-specific report pages |
| `lib/cloud/business-report.ts` | Extend typed report type, dimension capability, time and context contract |
| `components/v5/unified-filter-bar.tsx` | Shared presentation, capability-aware controls and relational facets |
| `components/v5/ads-detail-drawer.tsx` | Replace full embedded explorer with quick preview or explicit detail action |
| `app/dashboard/marcom/explorer/ads-explorer-client.tsx` | Extract reusable scoped Ads table, toolbar and detail components |
| `lib/cloud/analysis-context.tsx` | Actual active report and compatible route/context restoration |
| `components/v5/business-trend.tsx` | Preserve Recharts and align series/query context |
| `apps/web/v81_performance.py` | Semantic correctness, grouped queries, facets, snapshot and KPI evaluation |
| `apps/web/v6_bi_engine.py` | Multi-value and capability-aware Cohort/Revenue query contracts |
| Existing optimization/AI/settings modules | Reorganize workspaces and contextual tools; do not duplicate runtimes |

Cloud paths are relative to `apps/adport/apps/cloud/` unless specified. Locate equivalents if HEAD changes.

Reuse PostgreSQL, existing V5/V6/V8 query services, synchronization, aggregation RPCs, provenance and caches. Use shared contracts across existing paths; no competing BI backend. Do not introduce new tables unless a specific validated functional gap requires them. If migrations are necessary, keep them additive with tested rollback/recovery and no lost live data.

Preserve V8.2 cache/single-flight improvements. Cache keys must include all semantic dimensions (scope, date basis, filters, aggregation grain, relevant policy/source revision, etc.). Invalidate on sync, mapping, policy or relevant source changes; avoid cross-report stale data. Benchmark cold and warm separately using actual data, including filtered multi-person/Page queries, facets, export and navigation. Do not claim sub-second cold performance from warm cache. Avoid full-dataset browser downloads, repeated identical requests and unnecessary initial queries for collapsed detail. Use pagination/virtualization and progressive loading as appropriate. Never present stale results under newly applied filters as if current; mark updating state until response matches the current request. Measure against baseline and explain regressions; do not trade accuracy for speed.

## 24. Implementation order and parallel workstreams

### Phase A — correctness and baseline (P0)

Reproduce Section 3 issues. Audit filter/query paths, metric populations, snapshot consistency, actual source coverage and route inventory. Fix confirmed query-widening and scope bugs before presenting redesigned reports. Preserve existing runtime and create a recoverable checkpoint.

### Phase B — shared contract and UX architecture (P0)

Finalize sitemap, purpose matrix, navigation/context contract, filter capability matrix and lightweight design tokens. Extract shared components and implement route compatibility. Keep the required Overview content intact. Write a short ADR recording decisions, including any changes requiring Owner approval.

### Phase C — reporting journeys (P0)

Implement Marketing, Sale, Cohort, Revenue and saved reports with the shared contract. Reorganize Overview, fix its legacy blocks, and implement inline Ads detail/explicit selection. Preserve dynamic charts, export and existing semantic capabilities.

### Phase D — Ads and decision workflows (P0/P1)

Integrate advertising hierarchy, creative library and detail previews with report context. Reorganize the Optimization worklist, plans, rules and action history. Integrate contextual AI without duplicating analytics. Consolidate system/configuration screens.

### Phase E — independent integrated QA (P0)

Run the journeys below against legitimate configured live data and separate disposable test environments. Fix usability/semantic defects before claiming completion. Update documentation and evidence, and leave Owner acceptance in REVIEW until actual sign-off.

Parallelize independent workstreams where the coding environment supports subagents: (A) query correctness and metric semantics, (B) shell/design system and context, (C) reports, (D) Ads/detail workflows, (E) optimization/AI/system UX, (F) independent QA. Main Agent owns shared contract and integration order. Use isolated worktrees/branches where appropriate, avoid overlapping uncontrolled edits, and fall back to direct execution when subagents fail. Do not block all useful work on one external credential or unresolved optional business definition.

## 25. Mandatory acceptance tests

Build on existing automated suites. Include real user actions, assertions on actual query payloads/results and matching source reconciliation, not only HTTP 200 or screenshots.

| ID | Scenario | Pass condition |
|---|---|---|
| V83-T01 | Source and data preservation | Existing authorized connections, historical imports, persisted live facts, saved reports and valid configs survive redesign/restart; no production test data or fixture fallback |
| V83-T02 | Multi-select across report types | Two or more Marketers/platforms and applicable Page selections reach Cohort/Revenue and filter results correctly; no `all` widening |
| V83-T03 | Legacy Overview blocks | All four retained, compatible filter scope honored and deep links preserve context; unsupported fields explicitly identified |
| V83-T04 | Entity selection | Selecting multiple rows never auto-opens a modal; composite selected tuples do not cross-multiply; selection and applied filters remain separate |
| V83-T05 | Marketing workflow | Summary, grouping, inline Ads detail, comparison, saved view and export work without re-entering scope |
| V83-T06 | Sale workflow | Marketing-only and all-Sale scopes reconcile; correct personnel labels, L1–L8 and source detail; no unapproved spend allocation |
| V83-T07 | Cohort | Date boundary and cutoff correct; immature cells not zero; paid-any vs L8 clear; multi-value compatible filters validated |
| V83-T08 | Revenue | Period/cohort/verified attribution distinguished; applicable linked + unlinked partition reconciles; legitimate installments preserved |
| V83-T09 | KPI semantics | Exact threshold boundaries, missing/zero denominator, mixed GOOD/BAD cases and all-applicable GOOD semantics correct; quick filter preserves custom conditions |
| V83-T10 | Metric consistency | Explain PL/ARPU and stage-ratio numerator/denominator; summary/table/chart/export/AI reconcile at matching scope; no false equality across incompatible perspectives |
| V83-T11 | Relational facets | True provider hierarchy enforced; valid many-to-many business dimensions supported; intentional empty intersection retained; explicit incompatible-selection handling; stale request protection |
| V83-T12 | Navigation and history | Overview → report → detail → back restores context, compatible filters, saved config, selection and scroll; old bookmarks migrate or show recovery |
| V83-T13 | Advertising | Native hierarchy, creative view, scoped Ads and valid business metrics; unavailable ad-level attribution not fabricated |
| V83-T14 | Optimization | Alert → evidence → report → plan → preview → action ledger works; read-only and blocked actions truthful; evaluation only for actual execution |
| V83-T15 | AI | Actual active report/context used; validated reversible UI commands; no fake AI or silent credentials/fallback; real provider test only with authorized key |
| V83-T16 | Localization and accessibility | Vietnamese active routes and dates, keyboard/focus, readable typography, accessible status semantics; complete desktop/tablet flows |
| V83-T17 | Performance | Cold/warm and facets benchmarks reported with exact scope; no misleading cached results or significant unexplained regressions |
| V83-T18 | Workbook reconciliation | Reproduce verified historical benchmark cases from handoff and selected current source comparisons; distinguish source formula defects and provisional business definitions |

Use disposable test database/runtime for manufactured boundary cases, failure injection and synthetic data. Live verification must be non-destructive. For every test record command, result, dataset/scope, expected/actual output and evidence path. Tests requiring unavailable authorized credentials remain explicitly blocked, not simulated as PASS.

Run independent Chromium workflows for J01–J07, including multi-select in Cohort/Revenue, empty intersections, browser Back, scoped final Overview blocks, no automatic Ads drawer, report export parity and actual AI context when configured. Capture meaningful before/after screenshots at desktop and tablet. Verify visual quality AND functional correctness. HTTP success, zero console errors, build success and screenshots are necessary but insufficient for Owner acceptance.

## 26. Goals, handoff and delivery report

Create or update focused V8.3 active acceptance outcomes:

- V83-01: Correct report context, filters and metric semantics.
- V83-02: Canonical sitemap, app shell and route/state compatibility.
- V83-03: Unified Marketing/Sale/Cohort/Revenue reporting journeys.
- V83-04: Overview and advertising/detail workflow preservation.
- V83-05: Optimization and contextual AI workflow.
- V83-06: Vietnamese design system, responsive usability and performance.
- V83-07: Integrated reconciliation and Owner UAT.

Reopen affected V8.1/V8.2 criteria if actual defects contradict prior acceptance evidence. Preserve valid historical evidence and deferred scope. Do not mark unrelated legacy goals complete or reactivate them. Distinguish implemented, independently tested, live verified and Owner accepted.

Update ADR, CURRENT_STATE, TASKS, SESSION_LOG, GOAL_REGISTER and RESUME. Provide one concise final delivery report containing:

1. Actual commit/branch, runtime URLs and verified source connection state.
2. Before/after route inventory and sitemap, preserved functions and compatibility plan.
3. Root causes and fixes for the Section 3 issues, with exact evidence.
4. Filter capability matrix and report context/deep-link verification.
5. Metric definition and reconciliation evidence, including PL and stage ratio semantics.
6. Before/after desktop/tablet evidence for the major workflows.
7. Automated and integrated QA results, cold/warm benchmarks and failures.
8. Source/data preservation and rollback evidence.
9. Remaining real blockers, unverified business definitions and specific Owner decisions still needed.
10. Next actionable tasks, not generic progress claims.

Do not request already verified credentials again. Do not expose secrets, workbook PII, raw contact identifiers or unauthorized provider payloads in evidence or Git. Commit only reviewed intended files and respect existing protected untracked artifacts. Follow the existing authorized repository publication workflow; never publish production secrets or private source workbooks.

## 27. Immediate execution directive

Start from the actual latest MarCom OS workspace. Reproduce confirmed V8.2 defects. Fix query and semantic correctness first. Refactor the active product around business intent, with a single canonical destination for each workflow and context-preserving entry points from other screens. Keep the required Overview sections, all verified data and current connections. Make every report a usable analysis workspace, not a collection of disconnected widgets. Make selection, detail and action separate intentional steps. Keep the Owner in control of AI and live writes.

No unnecessary platform expansion. No new competing frontend or reporting engine. No fake data. No hidden filter widening. No automatic modal on checkbox selection. No cosmetic-only completion claim. Do not stop after drafting design documentation.

**BUSINESS WORKFLOW BEFORE PAGE COUNT. ONE CANONICAL WORKSPACE PER PURPOSE. CONTEXT BEFORE NAVIGATION. CORRECT DATA BEFORE VISUALIZATION. ACTION FLOW BEFORE FEATURE COLLECTION. OWNER ACCEPTANCE BEFORE RELEASE.**

BEGIN IMPLEMENTATION IMMEDIATELY.
