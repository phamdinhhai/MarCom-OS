# Source notes & verification boundaries

## User-supplied basis
- Original `MarCom_OS_Project_Docs.zip`: AGENTS.md, REPOSITORY_REGISTER.md (R01–R41), product/business rules, architecture/task board. Used as baseline; this pack does not overwrite it.
- P0-002.md, P0-003.md, DATA_MODEL.md, ADR-0006 and n8n README uploaded earlier: evidence for fixture persistence, SDK pins, CSV regression, worker scopes, data provenance. Exact P0-003 pins: Adport provider 0.19.0, TikTok Shop `tiktok-shop-api@0.1.1`, KiotViet `kiotviet-client-sdk@0.5.0`, PostgreSQL worker `pg@8.23.1`. P0-004 owner report (commit d7e90fc) is newest supplied implementation report, no full source or P0-004 evidence file was attached here. Later strategic-pivot discussion is proposed direction only.
- Prior screenshots/reports show local product and integration readiness, not actual provider authorization. No current local app access or live testing performed by this documentation task.

## Upstream research references
- [Adport repo](https://github.com/ynnickw/adport), [local development](https://github.com/ynnickw/adport/blob/main/docs/cloud/local-development.md): previous research indicated full Cloud app, OAuth, reports and policy. Actual pinned application run still required.
- [Nalarin repo](https://github.com/masgant99/nalarin-agentic-ads-studio): current public README search result describes full paid-media app, OAuth and Docker Compose. Runtime unverified.
- [VentaSync repo](https://github.com/VentaVerse/ventasync), [Community scope](https://docs.ventasync.com/getting-started/what-ventasync-does), [store pages](https://docs.ventasync.com/channels/a-stores-pages): public docs describe Community marketplaces and connection/catalog/order screens; verify pinned edition and license before running.
- [Claude Ads repo](https://github.com/AgriciDaniel/claude-ads), [releases](https://github.com/AgriciDaniel/claude-ads/releases): snapshot/diagnostic contracts and CLI; do not assume live connector capability.
- [Supabase local isolation](https://supabase.com/docs/guides/local-development/running-multiple-local-projects): use separate project/port configurations for simultaneous workspaces. Verify CLI version and avoid reset of real project.

Catalog compiles prior conversation research plus limited current cross-check of main candidates on 2026-12-03. Many smaller leads have not been individually revalidated; no star counts, exhaustive GitHub claim, or blanket license/runtime guarantee. Exact version, origin, permissions, license and actual module availability must be verified before adoption. Product target, score weights, phase timeboxes, thresholds, and tests are author-proposed planning decisions subject to owner confirmation, not facts observed in repository.
