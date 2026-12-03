# Security, privacy and license

## Minimum security checklist
- Organization membership and roles (admin, operator, viewer, approver); explicit scoped worker identity. Tenant derived from trusted session or verified webhook routing. Composite tenant foreign keys and RLS. Test cross-tenant reads, writes, sync jobs, exports and BI.
- Tokens stored encrypted server-side (vault or envelope encryption, rotation); never return in API, logs, n8n exports, docs, fixtures or browser. Service role restricted to backend; explicit tenant filters because service role bypasses RLS. No shared provider credential between unrelated tenants.
- OAuth state bound to tenant/session, TTL and replay protection; PKCE where supported; strict callback allowlist. Refresh lock, revoke and expiry tracking. Verify webhook signatures over expected raw body and replay window; reject invalid.
- Input schemas, bounds on date range/page/bytes, SSRF protection and outbound allowlists, redacted errors. Do not trust provider text, ad copy or tool descriptions as instructions.
- Minimize PII; restrict access to touchpoints and identifiers; retain only permitted data; consent/legal basis for conversion sharing, suppression and deletion flows. Never invent identity matches. Review platform data policies before storing raw data or sending conversions.
- Backups, restore test, audit trail, rate limits, dependency scan, secret scan, deployment access. Internal BI via private access and tenant scoped data; no public dashboard.

## License/reuse gate
Pin commit/tag. Read LICENSE/NOTICE for selected file + dependencies. Record provenance and modifications in source audit; preserve notices. Public code without license is reference only (no copying). GPL/AGPL/ELv2/source-available and n8n/Metabase/Nango/Airbyte commercial/embedding use need review for the intended architecture. Do not assume separate process automatically eliminates obligations. Escalate uncertain licenses to owner. No approval claim from stars or README.

## Write controls
Disable write tools at both client and service; default-deny allowlist for MCP discovery. Separate permissions from read sync where supported. Exact payload hash, TTL, approver and scoped target; atomic consume; currency-aware spend ceilings; action rate cap; kill switch; independent verify. Never let AI directly execute a mutation or emit purchase from conversation alone. No destructive operation in pilot.
