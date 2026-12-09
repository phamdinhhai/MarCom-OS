# V5.0 Meta & TikTok Ads Intelligence — Data Coverage Report

Generated: **2026-12-09 (UTC)**  
Product Target: **MARCOM ADS INTELLIGENCE V1** (Internal Single-User · 2 Platforms Only: Meta Ads & TikTok Ads)  
Authoritative Storage: Persistent PostgreSQL (`marcom-engine-pgdata` · migration `20261208000100_v5_ads_intelligence.sql`)  
Provenance: `verified_live` (no fixture rows mixed into live queries)

---

## 1. Live Entity & Fact Coverage Summary (Measured in PostgreSQL)

| Platform | Connection | Accounts | Campaigns | Ad Sets / Ad Groups | Ads | Creatives | Account/Day | Campaign/Day | Ad Set/Day | Ad/Day | Breakdown Rows | Date Range |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| **Meta Ads** | Official MCP (`System User`, `https://mcp.facebook.com/ads`) | 6 enabled (8 discovered) | 8 | 9 | 9 | 0 (see notes) | 19 | 256 | 288 | 288 | 0 | `2026-11-08 → 2026-12-09` |
| **TikTok Ads** | Official MCP (`OAuth 2.0 + S256 PKCE + DCR`) | 8 (7 enabled, 5 active) | 269 | 388+ | 466+ | 466+ | 135 | 1,047 | 1,376 | 1,697 | 135 (`placement`) | `2026-11-08 → 2026-12-09` |
| **Blended Total** | 2 Active Platforms | **14** | **277** | **397+** | **475+** | **475+ queryable** | **154** | **1,303** | **1,664** | **1,985** | **135** | `2026-11-08 → 2026-12-09` |

> **Note on Meta Creatives:** `ads_get_creatives` is allowlisted and invoked non-fatally during sync. For accounts where `ads_get_creatives` does not return creative records without extra creative-ID filters, `v5_reporting.py` accurately maps each ad's daily facts to its `creative_id` / ad record without fabricating missing thumbnails or copy; missing thumbnail URLs display an explicit truthful placeholder in Creative Analytics.

---

## 2. Lifecycle Coverage Matrix (`SUPPORTED → VERIFIED`)

Legend: `YES` = verified at this stage · `PARTIAL` = subset supported by account/API · `NO` = unavailable or not returned by provider MCP on current accounts (shown as `—` Unknown, never fabricated as `0`).

### 2A. Entity Hierarchy & Grain

| Resource / Grain | Platform | SUPPORTED | AUTHORIZED | RETRIEVED | PERSISTED | QUERYABLE | AVAILABLE IN REPORTS | VERIFIED |
|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Ad Account metadata (`ad_entities`) | Meta Ads | YES | YES | YES | YES (6) | YES | YES | YES |
| Ad Account metadata (`ad_entities`) | TikTok Ads | YES | YES | YES | YES (8) | YES | YES | YES |
| Campaign metadata (`ad_entities`) | Meta Ads | YES | YES | YES | YES (8) | YES | YES | YES |
| Campaign metadata (`ad_entities`) | TikTok Ads | YES | YES | YES | YES (250) | YES | YES | YES |
| Ad Set / Ad Group metadata (`ad_entities`) | Meta Ads | YES | YES | YES | YES (9) | YES | YES | YES |
| Ad Set / Ad Group metadata (`ad_entities`) | TikTok Ads | YES | YES | YES | YES (388) | YES | YES | YES |
| Ad metadata (`ad_entities`) | Meta Ads | YES | YES | YES | YES (9) | YES | YES | YES |
| Ad metadata (`ad_entities`) | TikTok Ads | YES | YES | YES | YES (466) | YES | YES | YES |
| Creative metadata & rollup (`ad_entities` / `creative` level) | Meta Ads | PARTIAL | PARTIAL | PARTIAL (ad-linked) | PARTIAL (ad-linked) | YES | YES | YES |
| Creative metadata & rollup (`ad_entities` / `creative` level) | TikTok Ads | YES | YES | YES (466) | YES (466) | YES | YES | YES |
| Daily facts: Account/Day (`ad_fact_daily`) | Meta + TikTok | YES | YES | YES | YES (154) | YES | YES | YES |
| Daily facts: Campaign/Day (`ad_fact_daily`) | Meta + TikTok | YES | YES | YES | YES (1,226) | YES | YES | YES |
| Daily facts: Ad Set/Day (`ad_fact_daily`) | Meta + TikTok | YES | YES | YES | YES (1,533) | YES | YES | YES |
| Daily facts: Ad/Day (`ad_fact_daily`) | Meta + TikTok | YES | YES | YES | YES (1,833) | YES | YES | YES |

### 2B. Metric Groups & Calculations

| Metric Group | Key Fields | Meta Ads Live | TikTok Ads Live | Aggregation / Accuracy Rule |
|---|---|---|---|---|
| **Delivery** | `spend`, `impressions`, `reach`, `frequency`, `cpm` | `VERIFIED` | `VERIFIED` | `spend`/`impressions` additive; `cpm` recomputed `(spend/impressions)*1000`; `reach`/`frequency` strictly **non-additive** (`null` across multi-day/multi-entity rollups) |
| **Traffic** | `clicks`, `link_clicks`, `outbound_clicks`, `landing_page_views`, `ctr`, `link_ctr`, `cpc`, `cost_per_lpv` | `VERIFIED` | `VERIFIED` | Ratios recomputed from summed totals; missing LPV/outbound preserved as `null` (`—`) |
| **Conversion** | `conversions`, `purchases`, `cpa`, `cvr` | `VERIFIED` | `VERIFIED` | Platform-reported conversions strictly tagged as platform-reported |
| **Conversion Value** | `conversion_value`, `roas`, `aov` | `VERIFIED` (where reported) | `PARTIAL` (null when account runs lead/messaging) | Strictly separate from settled business revenue; `null` never coerced to `0` |
| **Video & Retention** | `video_views`, `video_views_2s`, `video_views_3s`, `video_views_6s`, `thruplay`, `video_p25/50/75/100`, `hook_rate`, `hold_rate`, `video_completion_rate`, `avg_watch_time` | `VERIFIED` (`3_second_video_plays` + `video_thruplay_watched_actions` live) | `VERIFIED` (`100%` rows across all 4 levels: `video_play_actions`, `2s/6s`, `p25/50/75/100`, `average_video_play`) | Stored in `ad_fact_daily` + `extra_metrics jsonb`; `hook_rate`/`hold_rate` recomputed from sums |
| **Engagement** | `engagements`, `likes`, `comments`, `shares`, `saves`, `follows`, `profile_visits` | `VERIFIED` (`post_engagement`, `post_reaction`, `comment`, `post_save` live) | `VERIFIED` (`100%` rows across all 4 levels: `likes`, `comments`, `shares`, `follows`, `profile_visits`, non-negative guard on net unfollows) | Stored in `ad_fact_daily` + `extra_metrics jsonb` |
| **Messaging & Leads** | `leads`, `cpl`, `messages_started`, `cost_per_message` | `SUPPORTED` (rich-metric fallback) | `SUPPORTED` (`onsite_form`) | Ratios recomputed from sums |

### 2C. Breakdowns & Exports

| Capability | Status | Details |
|---|---|---|
| Time breakdowns (`By Day`, `By Week`, `By Month`) | `VERIFIED` | Computed dynamically from real `ad_fact_daily` rows |
| Entity/Dimension breakdowns (`By Platform`, `By Account`) | `VERIFIED` | Computed dynamically from unified query engine |
| Provider breakdown (`By Placement`) | `VERIFIED` (TikTok: 127 rows) / `PARTIAL` (Meta: unavailable without dedicated breakdown tool arg) | Persisted separately in `ad_breakdown_daily` so standard totals are never duplicated |
| Provider breakdowns (`Age`, `Gender`, `Country`, `Device`) | `SUPPORTED` (schema + query engine ready) | `ad_breakdown_daily` + UI selector ready; empty rows render truthful empty state |
| CSV Export (`POST /api/marcom/v5/export` `format=csv`) | `VERIFIED` | UTF-8 BOM, exports ALL matching rows (not current page) + summary footer |
| Excel XLSX Export (`POST /api/marcom/v5/export` `format=xlsx`) | `VERIFIED` | Pure-stdlib OOXML `.xlsx` (32,396 bytes verified live) with `Report Data` + `Report Metadata` sheets |
| Saved Reports & Custom Column Presets (`public.saved_reports`) | `VERIFIED` | Full Create / List / Update / Delete roundtrip verified in PostgreSQL |

---

## 3. Known Limitations & External Constraints

1. **Meta Account MCP Rollout:** 2 of 8 discovered Meta ad accounts report `is_ads_mcp_enabled: false` from Meta's server; only the 6 MCP-enabled accounts (`EDA90` currently spending) are queried.
2. **Meta Rich Fields Fallback:** When Meta's `ads_get_ad_entities` rejects an extended field on a specific level/account, the runner automatically falls back to verified core fields so sync never fails.
3. **TikTok Rich Metrics Fallback:** TikTok `report_integrated_get` can reject certain video/conversion columns depending on campaign objective (`REACH` vs `LEAD` vs `CONVERSION`); the runner automatically retries with verified core fields to preserve complete spend/impressions/clicks/conversions coverage.
4. **Frozen Out-of-Scope Platforms (V5.0):** Google Ads, GA4, GSC, TikTok Organic/Social, Facebook Pages, Instagram Organic, Zalo, Shopee, TikTok Shop, KiotViet, CRM, POS, Commerce, Attribution, Billing/Plans/Teams are frozen and hidden from the active V5.0 UI while preserved intact in the backend codebase for future phases.
