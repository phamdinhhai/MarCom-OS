# ADR-0009 — Fork-first internal product

Accepted as the project strategy for P0-006 on 2026-12-03.

Clone and pin complete upstream applications. Build them in isolated environments, verify original login and navigation, and select the Ads Main Application using evidence from Adport Cloud and Nalarin. Evaluate VentaSync Community for Commerce and adopt the Claude Ads diagnostic CLI for normalized offline snapshots.

Keep the tested upstream frontend, backend, account controls and business workflows. Customize branding, navigation or language at the selected pin. Integrate the Commerce subsystem and the existing MarCom Analytics & Data Engine through read interfaces, exports and private links. Maintain each subsystem's authentication and database boundary.

Preserve the existing MarCom source, Git history and database. Upstream migrations run against newly provisioned local databases. Only authorized providers can supply live data. An existing upstream preview or approval workflow does not grant permission to mutate provider state.

Adport Cloud is the primary local candidate at v0.19.1. The pilot fallback remains the existing MarCom runtime while application acceptance is open. AGPL obligations and plan checks apply to VentaSync Community, including when it runs as a separate internal service. Internal North Star follows G01–G16 and owner UAT. Extended North Star follows the scope separately confirmed by the owner. Commercial rollout and public signup remain deferred. [Evaluation evidence](../evidence/P0-006.md) · [North Star](../north-star/01_NORTH_STAR.md)
