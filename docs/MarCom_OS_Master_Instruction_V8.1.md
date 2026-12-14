# MARCOM OS — MASTER INSTRUCTION V8.1

## BUSINESS REPORTING & ANALYTICS WORKSPACE

**REAL DATA ONLY · BUSINESS-FIRST REPORTING · MULTIDIMENSIONAL FILTERS · UNIFIED SUMMARY & AD DETAIL · KPI CONDITIONAL FORMATTING · DYNAMIC VISUALIZATION**

## 1. EXECUTION CONTEXT

Continue from the actual latest MarCom OS monorepo.

- Authoritative workspace: `D:/AI-for-Enterprise/MarCom-OS`
- Repository: https://github.com/phamdinhhai/MarCom-OS
- Inspect actual HEAD, working tree, running services, database schema, active connections and frontend before making changes.

This directive extends V5.0 (Ads Intelligence), V6.0/V6.1 (Marketing & Sale BI), V7.0 (AI-native workspace) and V8.0 (Production Data Integrity & Product Experience). All non-conflicting requirements remain active. V8.1 overrides conflicting report layout, classification, KPI thresholds, filter behavior and acceptance requirements.

The Owner explicitly requests conditional formatting, a business-first Overview, reports by channel and Marketing/Sale personnel, correct advertising-name classification, Page reporting, multi-field/multi-value filters, selectable metrics and dimensions, multi-series charts, and summary plus detailed Ads in one report workspace.

Do not restart the product, replace working backend infrastructure or introduce a competing reporting engine. Execute changes in the current monorepo. This is a functional implementation directive, not a request for another architecture proposal.

## 2. STRICT PRODUCT SCOPE

One internal Owner, one coherent product, one existing PostgreSQL Data Engine.

Active advertising platforms: Meta Ads and TikTok Ads only.

Active business sources: EDURA Marketing Google Sheets, EDURA Sale Google Sheets and legitimate historical XLSX imports provided by the Owner.

Preserve authorized MCP/API/SDK connections, credential vaults, Google configuration, real data, sync jobs, valid saved reports and Owner settings. Do not request already-configured credentials again unless actual verification establishes a problem.

Do not expand Google Ads, Commerce, CRM, POS, Zalo, organic social, enterprise administration, billing or multi-tenant SaaS. Keep historical implementations and evidence inactive where appropriate.

## 3. AUTHORITATIVE BUSINESS KNOWLEDGE

Inspect the actual source documents and live schemas:

- `docs/HANDOFF_Marketing_Sale.md`
- `Copy of 1. BC MKT TT.xlsx`
- `Copy of BÁO CÁO SALE - MKT.xlsx`
- Existing Owner-connected Google Sheets.
- Owner-confirmed definitions and prior product directives.

Marketing workbook: inspect `BC tổng (Kaiwa)`, `Link tracking`, `Copy of Link tracking`, `Chi phí K`, `C2B`, `C3 K`, `L8`, `L8_JLPT`, `Tên ads`, `Data dưới 3 tháng` and other relevant actual source tabs.

Sale workbook: inspect `Báo cáo MKT new`, `Báo cáo MKT cũ`, `Total`, `Tên sale`, `C3`, `L4`, `L8new` and individual Sale sheets.

Inherit the analytical capabilities, not the historical formula errors. Owner-confirmed definitions override legacy labels/formulas. Verify actual source headers and data types. Do not assume complete JLPT coverage from a Kaiwa-only source.

## 4. PRODUCTION REAL-DATA-ONLY POLICY

All V8.0 data-integrity requirements remain mandatory.

Production must never consume or display fixtures, demos, synthetic contacts, test payments, mock provider responses, hardcoded KPI values, test rules/actions/recommendations, or fake AI output. Legitimate Owner-provided XLSX records are real historical business data, not fixtures.

Audit source provenance through database, views, query RPCs, API, caches, frontend, filter options, exports, optimization and AI. Reconcile overlapping XLSX and live Sheets records without duplicating contacts/payments. Preserve verified advertising facts and source lineage.

Before cleanup: create a recoverable backup, inventory source identities, produce a sanitized cleanup manifest, quarantine uncertain records and exclude confirmed test data from production queries. Do not broadly DELETE, TRUNCATE, reset or reseed the production database. Preserve valid Owner-created records. Use disposable environments for synthetic and destructive tests.

When real data is absent, stale, incomplete or unsupported, display that state honestly. Never silently fallback to fixtures or substitute zero for unavailable data. Verify existing live Sheets polling independently from successful Google JSON setup and XLSX ingestion. Do not modify actual source sheets for artificial test scenarios.

## 5. BUSINESS METRIC CONTRACT

Preserve approved EDURA semantics:

| Metric | Definition / authoritative source |
|---|---|
| Spend | Actual advertising spend from Meta/TikTok |
| C1 | Reach from advertising platforms |
| C2 | Owner-approved click metric from advertising platforms; do not silently equate all clicks and link clicks |
| C2B | Messaging volume from EDURA business data, under approved source semantics |
| C3 | Deduplicated Marketing contacts |
| L1 | Deduplicated contacts accepted for Sale care |
| L2 | Correct target customer |
| L3 | Interested in product |
| L4 | Scheduled test |
| L5 | Completed test |
| L6 | Received learning roadmap consultation |
| L7 | Partially paid tuition |
| L8 | Fully paid tuition |
| Revenue | Valid actual tuition payment transactions |
| PL | Applicable cost / compatible revenue × 100% |
| Business ROAS | Attributable Marketing revenue / compatible advertising spend |
| ARPU | Revenue / explicitly defined customer population |

Do not treat positive payment as L8. Do not infer that every contact passed all lower levels. Do not fabricate historical milestone dates. Keep paid-any, partial-paid and full-paid distinct. Distinguish platform conversion value and actual tuition payments.

Cost per stage = compatible Spend / valid stage count. Recompute ratios from compatible numerators and denominators; never average displayed ratios blindly.

Preserve exact payment transactions, source identity and approved deduplication; unresolved business rules must be clearly provisional, not silently decided.

## 6. GLOBAL KPI CONDITIONAL FORMATTING ENGINE

Implement ONE reusable deterministic KPI evaluator, shared by reporting UI, exports, optimization and AI tools. Do not duplicate threshold logic in individual components.

### 6.1 Owner-confirmed default thresholds

| KPI | GOOD — GREEN | WARNING — YELLOW | BAD — RED |
|---|---:|---:|---:|
| PL | < 28% | 28%–30%, inclusive | > 30% |
| Cost per C2B | < 70,000 VND | 70,000–90,000 VND, inclusive | > 90,000 VND |
| Cost per C3 | < 180,000 VND | 180,000–200,000 VND, inclusive | > 200,000 VND |

The shorthand 70/90/180/200 is interpreted as thousands of VND. Use unrounded values for classification. Normalize PL units explicitly (fraction vs percentage) to avoid 100× errors.

### 6.2 Validity and presentation

Support GOOD, WARNING, BAD, UNAVAILABLE, INSUFFICIENT_DATA and NOT_APPLICABLE. Missing, invalid or unsupported metrics must not appear green. If spend > 0 and C3 = 0, the cost per C3 is undefined; display `—` and generate a separate no-contact warning only if source coverage is sufficient. Apply the same rule to zero C2B and zero/unknown revenue denominators.

Use subtle colored cell backgrounds and readable foreground colors, not whole-row coloring. Suggested semantic palette: green `#E5F4EA`/`#166534`, yellow `#FFF3CD`/`#92600B`, red `#FDE8E7`/`#B91C1C`, neutral gray for unavailable data. Adapt for accessible contrast in supported themes. Include status text/tooltips; do not rely on color alone. Distinguish KPI threshold status from period-over-period movement.

### 6.3 Application and policy

Apply consistently to Overview, channel, Marketing personnel, Page, Campaign, Ad Group, individual Ad, compatible custom reports, saved reports, optimization, AI analytical results, chart threshold overlays and XLSX cell formatting. CSV exports retain raw numeric data and may include an explicit status field.

Reuse KPI Target Management. Owner-confirmed defaults apply unless an explicit applicable Owner-defined scoped policy exists. Support effective dates and deterministic precedence; prevent ambiguous overlapping policies. Do not invent custom thresholds for other KPIs.

## 7. REBUILD OVERVIEW — EXACT OWNER-REQUESTED STRUCTURE

Replace the advertising-centric default Overview with a business-first Marketing & Sale Performance Overview. Retain platform-specific metrics as selectable options. Use the existing application shell, routes and reporting services.

### 7.1 Overall business performance

Required financial metrics: Revenue, Spend, PL, ARPU.

Required funnel counts, visible by default: L8, L6, L4, C3, C2B, C2, C1.

Required ratios: L8/C3, L8/L6 (Owner's shorthand L8/6), L6/L4, L4/C3, C3/C2B, C2/C1.

Required cost metrics: Cost per C2B and Cost per C3.

Make L1–L8, cost per applicable stage, Business ROAS, all valid additional ratios and available platform-specific metrics selectable. Group financial results, funnel counts, conversion efficiency and acquisition costs into compact analytical sections. Do not create oversized cards for every field.

Allow Owner to add/remove/reorder visible metrics. Clearly indicate date perspective, currency, coverage and applicable KPI policy. C2/C1 is clicks divided by reach, not automatically a unique-person conversion rate or standard CTR. For stage-to-stage cohort rates, use the intersection of customers with evidence of both relevant milestones within the denominator cohort; if displaying independently counted events as a ratio, label it explicitly. Do not infer missing stages.

### 7.2 Performance by channel

Show Meta Ads, TikTok Ads and combined totals where compatible. Include selectable financial, funnel, conversion and acquisition-cost metrics. Apply KPI conditional formatting, sorting and row selection. Support expansion/drill-down by Account, Marketer, Page, Product, Market, Campaign, Ad Group and Ad.

Business grouping is configurable; do not force a fake provider hierarchy. Preserve non-Ads sources in relevant business reports without assigning them Ads spend.

### 7.3 Performance by Marketing personnel

Rows represent legitimate Marketing personnel from canonical dictionaries.

Default/selectable metrics include Revenue, Spend, PL, ARPU, C1, C2, C2B, C3, L4, L6, L8, Cost per C2B/C3/L4/L8 and all six requested ratios. Support additional catalog metrics.

Allow Marketer, Marketer + channel, Marketer + Page, Marketer + product, Marketer + market, Marketer + campaign, Marketer + Ads, and compatible Marketer + Sale breakdowns. Enable multi-selection, comparison, sortable metrics, shared KPI colors and inline access to contributing Ads.

Do not duplicate spend through Sale assignments or contact/payment joins.

### 7.4 Performance by Sale personnel

Rows represent actual Sale personnel, using authoritative business labels, not hashes or malformed identifiers.

Selectable metrics: L1–L8, L2/L1, L4/L1, L5/L4, L6/L4, L8/L6, L8/L1, valid tuition revenue and ARPU. Other compatible metrics may be selected.

Provide explicit scopes:

- Marketing-originated Sale contacts.
- All legitimate Sale contacts (Marketing, Hotline, Network, Referral, and other valid sources).

Do not use C3 as an unconditional denominator for all Sale results. Do not allocate full Ad spend to every Sale receiving contacts from that Ad. Sale-level spend, PL or acquisition cost is unavailable unless an approved allocation policy exists. Support multi-person selection, comparison and compatible breakdowns.

### 7.5 Dynamic daily trends

Replace single-metric chart selection with multi-metric and multi-dimension selection. Daily view is mandatory; weekly/monthly views should be supported. See Section 14.

### 7.6 Preserve the existing last four Overview sections

The Owner explicitly requires the final four current Overview sections to remain. Inspect actual latest source and running screen before editing. Record their identities and current behavior. Preserve analytical content, data sources, interactions and navigation. Styling, localization and data-integrity fixes are allowed; deletion or replacement by invented sections is not.

Provide a before/after inventory and regression evidence for all four. Do not guess their names from older partial screenshots.

## 8. OVERVIEW UX AND INFORMATION ARCHITECTURE

Arrange the page in this order: compact shared controls; overall business financial/funnel/ratio/cost performance; channel; Marketing personnel; Sale personnel; multi-series trends; the four preserved final sections.

Use compact KPI strips, readable tables, collapsible secondary details, progressive disclosure and useful drill-down. Avoid excessive text, redundant buttons, badges, technical descriptions and oversized decorative cards. A primary action and contextual secondary controls should be clear on each screen.

Preserve Vietnamese-first navigation and previous V8.0 user-flow principles. Use current route/component architecture instead of a new frontend. Make desktop and tablet workflows practical. Copilot must not obscure essential table content; use a resizable split view or appropriate responsive mode.

All sections consume the same validated reporting context, snapshot/version and metric definitions. Local interactions must clearly indicate whether they affect the entire report or only a subsection/detail table.

## 9. ADVERTISING NAME CLASSIFICATION

Owner-provided naming convention:

`{FA/TIKTOK}_mess_{marketer}_{page_code}_{suffix}`

Support the Owner's double-underscore variant after `mess` and the observed single-underscore variant:

- `FA_mess_{marketer}_{page_code}_{suffix}`
- `FA_mess__{marketer}_{page_code}_{suffix}`
- `TIKTOK_mess_{marketer}_{page_code}_{suffix}`
- `TIKTOK_mess__{marketer}_{page_code}_{suffix}`

Semantics: FA = Meta Ads; TIKTOK = TikTok Ads; mess = messaging advertising category; marketer = Marketing personnel identifier; page_code = internal business Page code; suffix = irrelevant to the requested classification.

Do not classify `mess` as Marketer. Do not infer product, market, personnel or Page from arbitrary suffix tokens. Preserve the complete original Ad name.

Reference parser (verify actual naming variants before adoption):

```python
import re

AD_NAME_PATTERN = re.compile(
    r"^(?P<platform>FA|TIKTOK)_mess_+"
    r"(?P<marketer>[^_]+)_"
    r"(?P<page_code>[^_]+)"
    r"(?:_.*)?$",
    re.IGNORECASE,
)
```

Validate actual Marketer and Page tokens against dictionaries. Support legitimate case/whitespace normalization. Unknown/malformed names remain reviewable, not forcibly classified.

Actual provider account ID and Ad ID are authoritative identities. If the name prefix conflicts with provider identity, preserve provider identity and flag the naming inconsistency. Page codes are not automatically provider Page/account IDs.

Reclassify existing Ads, historical names and tracking, and newly synchronized records. Preserve confirmed manual mappings, original IDs and historical name lineage. Do not assume a Campaign or Ad Group has one Marketer/Page if children are mixed. Derive classification at the valid grain. Back up and validate historical changes before applying them.

## 10. PAGE AND PERSONNEL MASTER DATA

Reuse or extend canonical dimension dictionaries. Page data: stable internal ID, Page code, display name where verified, platform where verified, product/market where verified, active state, source lineage and mapping state. If a Page name is unknown, display the legitimate Page code; do not invent names or infer product/market from suffixes.

Support Page as a multi-select filter, grouping dimension, column, chart breakdown, saved-report parameter, AI query parameter and optimization scope.

Normalize Platform, Channel, Account, Campaign, Ad Group, Ad, Creative, Marketer, Sale, Page, Product, Market, Contact Source, Customer Classification, Level, Test Status and Payment Status. Store raw source value separately from canonical ID, normalized value, display label, lineage and verification status.

Audit parser headers, numbered columns, headerless sheets, formatted/unformatted values, formulas, date serials, numeric values, duplicates and mappings. Resolve Sale labels from authoritative personnel data; preserve approved aliases, do not invent personal names. Never populate ordinary filter labels from unvalidated raw DISTINCT values or hashes. Keep unknown/ambiguous categories explicit.

## 11. SHARED MULTIDIMENSIONAL REPORTING ENGINE

Extend the existing V5/V6/V7 query, semantic catalog and PostgreSQL RPCs. Do not create independent calculations per page or a separate BI platform/database.

Every report should use a validated configuration for scope, date range, time perspective, entity level, dimensions, metrics, filters, group-by, breakdown, sort, compare, pagination, column order and visualization. The same contract drives tables, charts, summary, exports and Copilot.

Distinguish:

- Filter: restrict data.
- Group by: define reporting rows/series.
- Breakdown: further split compatible results.
- Metrics: measures computed from data.
- Columns: presentation selection and ordering.
- Sort: result ordering.
- Compare: period or entity comparison.

Support one or multiple compatible grouping dimensions: Platform; Marketer; Marketer + Page; Platform + Marketer + Page; Product + Market; Sale + Product; Campaign + Ad; Date + Platform; Date + Marketer, etc. Allow ordering grouping dimensions and expanding/collapsing rows. Do not force irrelevant dimensions into all reports.

For every metric define its unit, source, supported dimensions/grain, time perspective, aggregation behavior, prerequisites and validity. Maintain a capability matrix. Reject incompatible combinations with a Vietnamese explanation rather than silently ignoring filters or producing misleading numbers.

## 12. BUSINESS-SPECIFIC MULTI-FIELD FILTER BUILDER

Preserve Global Analysis Context while avoiding a universal oversized dropdown bar.

### 12.1 Three layers

1. Shared quick filters: date range, comparison, platform/channel, and appropriate product/market/account controls.
2. Context-specific filters: relevant business dimensions for the current report and entity level.
3. Advanced filter builder: searchable field/value selection, multi-condition groups and metric predicates.

Support selecting one or multiple fields and one or multiple values in every applicable categorical field. Include search, active chips, remove individual selections, clear all, apply/cancel, saved presets and restorable URL state. Use actual normalized production dimensions and server-side search/pagination for large option sets. Do not hardcode sample names or Page codes.

### 12.2 Field capability matrix

| Report | Primary fields | Additional compatible fields |
|---|---|---|
| Ads | Platform, account, Campaign, Ad Group, Ad, status, date | Marketer, Page, product, market, creative, placement, performance conditions |
| Marketing | Marketer, Page, channel, product, market, C3 date | Ads hierarchy, customer classification, contact source, Sale, test/level/payment status |
| Sale | Sale, intake date, product, source, market | Marketer, Page, mapped Ads, level, test, payment, customer classification |
| Cohort | Cohort type, cohort dates, product, market | Platform, Marketer, Sale, Page, mapped Ads, cohort maturity |
| Revenue | Payment date or contact-cohort perspective, product, Sale | Marketer, channel, Page, mapped Ads, payment status, amount |

Only expose combinations actually supported by the semantic contract. Where spend cannot be attributed to a Sale/customer subset, mark affected cost metrics unavailable or explicitly present their separate Ads scope. Never silently report full cost as allocated cost.

### 12.3 Cascading and dependent options

Platform → Account → Campaign → Ad Set/Ad Group → Ad. Also use verified business relationships among Marketer, Page, product, market and contact/Sale dimensions where appropriate. Child options must reflect parent selections. Preserve compatible selections and explain/reset invalid ones. Avoid silently dropping applicable filters. Provide explicit Unknown/Unmapped options when relevant.

### 12.4 Operators and condition groups

Categorical: equals, not equals, in, not in, contains, starts/ends with where valid, is empty, is not empty. Numeric: greater/less than, greater/less than or equal, equals, between. Dates: range and applicable relative periods. KPI status filters: good/warning/bad/unavailable where valid.

Default multiple values inside a field to OR (IN); different quick-filter fields combine with AND. Advanced filters must support explicit AND/OR grouping with clear parentheses and validation. Do not evaluate arbitrary user/model SQL.

Example valid configuration (illustrative only):

```text
Platform IN [Meta, TikTok]
AND Marketer IN [xuandt, nhannv]
AND Page IN [P130, P132]
AND Product = Kaiwa
AND (Cost per C3 > 200000 OR PL > 30%)
```

Distinguish row/dimension predicates from post-aggregation metric predicates. Cost per C3 > 200,000 at Ad level must evaluate the Ad's aggregate spend and C3 over the selected reporting window, not filter individual daily rows before aggregation. Define how advanced metric filters affect detail membership, totals and chart scope; preserve consistent semantics across exports and AI.

## 13. UNIFIED SUMMARY AND DETAILED ADS WORKSPACE

The Owner explicitly rejects requiring separate report and Ads Explorer screens to complete one analysis workflow. Reuse the existing Ads Explorer table as an embeddable component; retain its standalone route as a shortcut if useful.

Required layout inside applicable reports:

1. Shared compact report toolbar and active filter chips.
2. Summary KPIs for the current full scope.
3. Configurable aggregate table (channel, Marketer, Page, Sale or other compatible grouping).
4. Detailed Ads table directly below, with entity-level tabs for Account, Campaign, Ad Set/Ad Group, Ad and applicable Creative/Page views.

Click/select aggregate rows to constrain the details below. Clearly show the selected scope and allow clearing selection. Support one or multiple selected rows, hierarchy drill-down, breadcrumbs, sorting, search, pagination, customizable columns, sticky headers and pinned identity columns. Allow relevant deep-analysis and Copilot actions from selected entities without leaving the report unnecessarily.

Example workflow: choose period → filter Marketer → select Page → inspect summary → view contributing Ads below → sort by Cost per C3 or PL → select Ads → compare or analyze with Copilot.

The summary must represent all eligible matching records, not the current page of the detail table. Recompute total ratios from valid numerators/denominators. Provide explicitly labeled unattributed/unmapped business totals, explain reconciliation gaps and avoid assigning them to arbitrary Ads. For Sale-focused reports, show only Ads linked to the selected contact/Sale scope and preserve the cost-allocation restrictions.

Both standalone Ads Explorer and embedded detail must use the same query contract, provenance checks, column catalog and metric logic. Do not implement duplicate reporting calculations.

## 14. DYNAMIC MULTI-SERIES VISUALIZATION

Every applicable dashboard/report/chart must allow selecting one or multiple supported metrics and one or multiple compatible analytical dimensions. Add/remove fields without source-code changes or complete page reload. Allow configuration of chart metrics independently of visible table columns where useful.

Required trend controls:

- Time grain: daily (mandatory), weekly, monthly where compatible.
- Metrics: Spend, Revenue, C1, C2, C2B, C3, L1–L8, Cost per applicable stage, PL, ARPU, ROAS, all six requested ratios and available platform metrics.
- Group by: overall, platform, account, Marketer, Sale, Page, product, market, Campaign, Ad Group, Ad and compatible combinations.
- Selected series: one or multiple entities/values within the chosen grouping.
- Compare: previous period or selected compatible peer groups.
- View: line/bar/combo where meaningful, synchronized small multiples, and optional normalized relative-trend view.

Support adding/removing series, legend toggles, hover tooltips, metric units, exact dates, missing values, period comparisons and threshold overlays for PL, Cost per C2B and Cost per C3. Preserve real values in tooltips and exports. Do not plot invented history or replace missing dates with zero. Mark incomplete periods.

Unit handling: monetary totals, counts, percentages, cost per contact/message, ARPU and ROAS have different semantics. Use a common axis only for compatible units, at most two clearly labeled axes for appropriate dual-axis views, and synchronized panels when more unit groups are selected. Do not use misleading common scales. Normalized trends must state the baseline and preserve original values.

Use the existing chart library and semantic query engine. Limit visual clutter through selectable series and pagination/explicit top-N grouping where needed; never silently omit data from totals. Save chart configuration with reports.

## 15. DYNAMIC COLUMNS, PRESETS AND EXPORTS

Provide a searchable metric/dimension selector grouped by business category: identity, financial, Marketing funnel, Sale funnel, acquisition cost, conversion ratios, KPI evaluation, delivery, traffic, conversions, creative and provider-specific fields.

Allow adding/removing/reordering/pinning columns; restoring defaults; selecting multiple metrics simultaneously; changing grouping; choosing sort keys; saving named views; and selecting relevant default presets.

Initial presets:

| Preset | Grouping | Default analytical focus |
|---|---|---|
| Tổng quan quản trị | Overall | Revenue, Spend, PL, ARPU, funnel, ratios |
| Hiệu quả kênh | Platform/channel | Spend, C1–C3, acquisition costs, L8, PL |
| Hiệu quả Marketing | Marketer | Spend, C3, L4, L6, L8, revenue, PL |
| Hiệu quả Sale | Sale | L1–L8, conversion rates, revenue, ARPU |
| Hiệu quả Page | Page | Spend, C2B, C3, L4, L8, PL |
| Hiệu quả sản phẩm | Product | Spend, revenue, PL, ARPU |
| Tracking Ads | Ad | Full compatible business funnel and platform metrics |
| Chất lượng contact | Marketer/Page/Ad | L2/C3, L4/C3, L8/C3 and sample coverage |
| Xu hướng | Date/week/month | User-selected metrics and groupings |

Store configuration, not duplicated snapshots of all business data. Preserve existing saved reports and migrate their configuration safely where needed.

CSV/XLSX export must reflect the same scope, selected columns, grouping, sort, date perspective and metric predicates. Provide current-page vs all-matching export explicitly. Use proper types, VND/date formatting, IDs as strings, and applicable KPI cell formatting in XLSX. Preserve null/zero distinctions and exclude credentials/customer PII not needed for reports.

## 16. TIME PERSPECTIVES, FINANCIAL ACCURACY AND AGGREGATION

Retain the distinctions present in EDURA workbooks between contact-based and period-based outcomes. Inspect actual formula definitions rather than assuming identical labels imply identical semantics.

- Advertising performance date: actual provider reporting date and timezone.
- Marketing cohort: C3 creation date, outcomes as of a declared cutoff.
- Sale cohort: L1 intake date, outcomes as of a declared cutoff.
- Level events: actual proven milestone dates.
- Payment date: valid actual transaction dates.
- Snapshot: current/historical observed state at a declared as-of time.

Do not combine unrelated populations or temporal scopes into misleading conversion rates. Distinguish cash-period PL/ROAS from cohort-based PL/ROAS and clearly label each. Separate actual event time from first observation time. Cohort maturity and missing historical evidence must remain explicit.

ARPU: inspect `arpu lũy kế` and `arpu sx contact` in the workbook. Expose compatible distinct metrics for revenue per paid customer, revenue of fully paid customers per fully paid customer, and cohort revenue per C3 if supported. Do not silently choose an unconfirmed default denominator. Report the denominator definition or provisional state until Owner confirms it.

Spend: raw platform spend is authoritative. Keep adjusted cost separate; apply historical 108%/105% surcharge rules only if explicitly confirmed for the correct scope. Do not silently apply old Excel factors to all spend. PL uses the approved applicable cost basis; label the basis.

Reconcile payment source overlap without deleting legitimate installments. Preserve payment dates, refund/correction semantics where verified, and unallocated/ambiguous revenue. Do not treat balanced allocation as proof of complete attribution.

Aggregate facts at the proper grain before joining contact/payment datasets. No duplicated spend, contacts or revenue. Reach and other unique metrics are non-additive across overlapping entities/dates; retrieve compatible provider-level totals or mark unavailable. Use weighted/recomputed ratios, not arithmetic mean of ratios. Never sum currencies without approved conversion. Do not display misleading prior-period percentage changes when coverage is incomplete or denominator invalid.

## 17. AI, KPI AND OPTIMIZATION INTEGRATION

Preserve V8.0 Owner-controlled AI Provider Hub: OpenAI, Anthropic, Gemini, OpenRouter, generic OpenAI-compatible and compatible local endpoints where practical. Configurable API credentials, model selection, capability verification and explicit task routing. No silent use of developer/environment credentials, no fake AI, no unapproved fallback. Display actual provider/model/mode/tool execution/usage where available. Keep credentials server-side, protected and absent from logs, Git, exports and model prompts.

Copilot must use the same report context, canonical dimensions, metric catalog, KPI threshold policy, filters and query results. Extend typed tools to select multiple fields, apply grouped conditions, select metrics/columns, set groupings, configure charts, open filtered details and draft reports. Validate actions and allow undo for reversible UI changes.

Example: "Tìm Ads của xuandt có Giá C3 màu đỏ hoặc PL vượt ngưỡng trong 7 ngày qua." The Copilot must use the configured actual KPI thresholds, real data and post-aggregation filter semantics, then open the corresponding unified report with summary and Ads details.

Optimization: green = meets default/applicable policy; yellow = monitor; red = investigate; insufficient data = verify before judging. KPI status alone is not authorization to pause or scale an Ad. Assess freshness, attribution, sample size, maturity, business definition validity and compatible scope. Separate performance signal from confidence.

Preserve read-only default and existing action guardrails. This directive does not authorize live budget/status changes. Only explicitly authorized operation-specific writes or bounded Owner-approved automation may execute, with preview/revalidation, limits, cooldown, idempotency, kill switch and verified provider outcome. Deterministic reporting and rules do not require an LLM.

## 18. VIETNAMESE-FIRST AND PERFORMANCE

All active user-facing workflows must be Vietnamese-first: headings, dynamic labels, filters, operators, statuses, charts, tooltips, errors, modals, export headers and AI. Keep standard marketing acronyms and real source names/IDs. Use `vi-VN` formatting, DD/MM/YYYY dates, correct VND, percent and ROAS units. Render Markdown correctly. Remove unnecessary upstream/dev branding and technical explanatory text from daily workflows.

Use server-side filtering/aggregation, bounded projections, pagination, indexed queries and existing RPCs. Preserve V7 query improvements and verify parity against correct reference calculations. Measure cold and warm query latency and actual filter-to-render latency. Avoid downloading full historical contact datasets to the browser. Cancel stale requests and avoid displaying results from a previous filter context. Use consistent dataset/snapshot identifiers for report reconciliation.

## 19. REUSE AND IMPLEMENTATION PLAN

Inspect actual source paths before editing; the following are previously reported components, not guaranteed current filenames:

- `overview-client.tsx`: Overview sections.
- `ads-explorer-client.tsx`: reusable detailed Ads table.
- `bi-hub-client.tsx`: unified business reporting workspace.
- `ads-metric-catalog.ts`: semantic metric catalog and shared thresholds.
- `analysis-context.tsx`: multi-field filters, dimensions and view state.
- `v6_sheets_connector.py`: source parser and normalized classification.
- `v6_bi_engine.py`, `v5_reporting.py`: shared query and aggregation paths.
- `v7_workspace_engine.py`: optimization integration.
- `v6-ai-agent.ts`: Copilot and typed report/UI tools.

Reuse current components, dependencies, worker, DB and reporting engine. Prefer existing working table/chart libraries. Do not create redundant frameworks or add unrelated modules.

Parallel workstreams where practical, with shared contracts owned by Main Agent:

| Priority | Workstream | Deliverable |
|---|---|---|
| P0 | Data audit and classification | Correct Marketer/Page/Sale, historical reclassification, real-data-only integrity |
| P0 | KPI evaluator | Shared exact thresholds and validity states |
| P0 | Reporting semantics and filters | Multi-field/multi-value selection, grouping, compatible metric queries |
| P0 | Overview | All five requested sections and preservation of last four sections |
| P0 | Unified reports | Summary plus detailed Ads within one workspace |
| P0 | Charts | Multi-series/multi-dimension trends with selectable metrics |
| P1 | Presets and export | Dynamic columns, saved views, CSV/XLSX |
| P1 | AI/optimization | Shared KPI and report context integration |
| P0 | Independent QA | Source-to-UI reconciliation and real user-flow tests |

Execute independent tasks concurrently if resources permit; use isolated worktrees and disposable test databases. Continue directly when delegation is unavailable. Data and semantic verification gate final report acceptance, not every independent frontend task. Do not stop at a design document, mockup or catalog-only change.

## 20. MANDATORY ACCEPTANCE TESTS

### KPI conditional formatting

- Test PL immediately below 28%, exactly 28%, exactly 30%, and above 30%.
- Test C2B cost 69,999; 70,000; 90,000; 90,001 VND.
- Test C3 cost 179,999; 180,000; 200,000; 200,001 VND.
- Test unrounded boundary values, fraction/percentage conversion, missing/zero denominator and incomplete coverage.
- Verify the same status in Overview, channel/Marketer/Ad reports, compatible XLSX export, AI and optimization.

### Data and classification

- Verify both underscore variants, both platform prefixes, valid personnel and Page codes, unknown/malformed names and actual provider/name conflicts.
- Verify `mess` never becomes Marketer; suffix is ignored for business classification.
- Verify historical reclassification preserves provider IDs and confirmed manual mappings.
- Verify Sale and Marketer labels against authoritative sources.
- Verify production excludes synthetic/test records from queries, UI, export and AI, with no fixture fallback.
- Verify overlap between XLSX and live Sheets does not duplicate contacts/payments.

### Overview and reporting

- Verify Revenue, Spend, PL, ARPU, C1/C2/C2B/C3/L4/L6/L8 and all six requested ratios.
- Verify by-channel, by-Marketer and by-Sale sections and both Sale scopes.
- Identify and preserve all four pre-existing final Overview sections.
- Verify single and multiple filter fields/values, cascading choices, AND/OR conditions, metric predicates after aggregation, grouping and column selection.
- Select one/multiple aggregate rows and inspect corresponding Ads below without navigating away.
- Verify all-matching totals are independent of detail pagination.
- Verify no duplicate spend/payment, valid ratios, no invalid Reach aggregation, no unsupported Sale cost allocation, and explicit unmapped categories.
- Verify same-context totals reconcile across Overview, BI, Ads, chart, export and AI.
- Verify date perspective, currency, timezones, period comparison coverage and null/zero distinctions.

### Visualization and UX

- Add/remove multiple metrics and grouping dimensions in a daily trend chart.
- Verify units/axes, legend toggles, missing data, threshold overlays and supported weekly/monthly views.
- Verify saved views restore selected metrics, columns, filters and groupings.
- Verify CSV/XLSX export reflects all selected scope/fields and XLSX KPI colors.
- Verify Vietnamese localization, readable dense layouts, desktop/tablet workflows and Copilot does not obscure essential data.
- Verify owner-controlled AI states and real provider/model metadata; no simulated AI responses.

Use isolated synthetic test fixtures for edge cases and non-destructive production checks on actual authorized data. HTTP 200, build success and zero console errors alone are insufficient. Capture actual interactions, rendered screenshots and source-to-DB-to-UI reconciliation evidence. Do not claim Owner acceptance without Owner sign-off.

## 21. GOAL REGISTER AND DELIVERY EVIDENCE

Keep all V8.0 requirements active. Add focused V8.1 outcomes for KPI formatting, business Overview, corrected classification, multidimensional filtering/reporting, unified summary/details, dynamic visualization, and integrated Owner UAT. Preserve historical evidence and defer unrelated goals. Do not substitute a completion percentage for acceptance gates.

Update CURRENT_STATE, TASKS, GOAL_REGISTER, RESUME and SESSION_LOG with actual outcomes and exact blockers. Record actual latest commit and runtime URLs. Distinguish implemented, fixture-verified, real-XLSX verified, live-Sheets verified, reconciled and Owner-accepted. Do not request Owner credentials that already exist and work.

Required delivery report:

- Actual HEAD, runtime URLs, preserved live connections and production provenance.
- Data audit and corrected canonical dimensions; backup/rollback and historical reclassification evidence.
- KPI evaluator boundary tests and screenshot/export evidence.
- Overview section inventory before/after, including the preserved last four.
- Filter and metric capability matrix; query parity/reconciliation results.
- Actual summary-to-Ad drill-down, multi-select filters and dynamic chart interactions.
- Live source freshness, mapping coverage and any unresolved data/financial definitions.
- AI/provider configuration and actual verified execution mode where relevant.
- Cold/warm timings, test commands/results, failures and regression scope.
- Remaining specific local implementation gaps and genuine Owner-dependent decisions.

Do not commit credentials, raw customer PII, local XLSX reference files or protected untracked artifacts. Preserve legitimate runtime data. Do not mark a goal PASS based on implementation alone.

## 22. IMMEDIATE EXECUTION DIRECTIVE

Begin from the actual latest workspace. Preserve working connections and data. Correct data classification first, reuse the shared semantic engine, implement all requested Overview sections and colors, unify summary and detail reports, and deliver flexible filters and visualization. Continue independently executable work even when an unresolved business definition requires Owner confirmation; label provisional results and exclude them from consequential optimization.

REAL DATA ONLY.

EXACT OWNER-CONFIRMED KPI THRESHOLDS.

BUSINESS-FIRST OVERVIEW.

CORRECT MARKETER AND PAGE CLASSIFICATION.

MULTI-FIELD AND MULTI-VALUE FILTERS.

SELECTABLE METRICS AND DIMENSIONS.

SUMMARY AND AD DETAILS IN ONE WORKSPACE.

MULTI-SERIES DAILY TRENDS.

PRESERVE THE FOUR EXISTING FINAL OVERVIEW SECTIONS.

VIETNAMESE FIRST.

OWNER-CONTROLLED AI.

ONE INTERNAL PRODUCT. ONE OWNER. ONE SHARED REPORTING ENGINE.

BEGIN IMPLEMENTATION IMMEDIATELY.
