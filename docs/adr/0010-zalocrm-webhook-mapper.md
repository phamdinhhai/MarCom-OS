# ADR-0010 — Isolated ZaloCRM webhook mapper boundary (ATTR-01E)

Date: 2026-12-06 | Status: Accepted for internal fixture evaluation | Owner: MarCom OS Engineering

## Context

The owner authorized internal ZaloCRM evaluation with no external code execution, no live Zalo account, and no external service dependency. Upstream ZaloCRM (AGPL-3.0) and `zca-js` (MIT, unofficial Zalo client protocol) carry copyleft and/or unofficial-protocol risks that must not be linked into or copied into the MarCom OS runtime.

MarCom OS already enforces a strict attribution v1 contract (`packages/attribution/contract.js` + `supabase/migrations/20261205000100_attribution_events.sql`) requiring source-scoped events (`lead`, `conversation`, `touchpoint`, `order`, `payment`), explicit timezone timestamps, deterministic idempotency, conflict rejection, and exact order-reference matching without customer PII.

## Decision

Implement `ATTR-01E` cleanly inside the monorepo (`packages/attribution/zalocrm-mapper.js`) without copying, vendoring, or executing any code from AGPL ZaloCRM or MIT `zca-js`:

1. Verify external ZaloCRM webhook envelopes using constant-time HMAC-SHA256 (`crypto.timingSafeEqual`) over the raw UTF-8/Buffer request payload against a server-side secret, rejecting missing, malformed, or tampered signatures before parsing.
2. Derive tenant and connection scope strictly from trusted server-side context, ignoring any scope fields inside the untrusted webhook envelope.
3. Map only allowlisted events to attribution v1 (`schemaVersion: "1.0.0"`, `source: "zalocrm"`):
   - `contact.created`, `contact.updated` -> `lead`
   - `message.received`, `message.sent` -> `conversation`
   - Emit an optional `touchpoint` event only when an explicit non-empty `orderReference` field is present; never infer order references from free-text message bodies.
   - Ignore all unsupported events deterministically with an empty event list.
4. Strip all customer PII (names, phone numbers, emails, addresses, avatars, message text, attachments, free-form notes/tags) by projecting only allowlisted non-PII attribution v1 fields through `normalizeEvent` and `dedupeEvents`.
5. Derive deterministic `eventId` values from delivery ID (or natural source reference + UTC timestamp when no delivery ID is supplied) so identical replays deduplicate cleanly while conflicting replays with altered semantic fields are rejected by `dedupeEvents`.

## Alternatives

- **Embed or vendor upstream ZaloCRM (AGPL-3.0) or `zca-js` (MIT)**: Rejected due to AGPL copyleft obligations, unofficial client risk, and the owner constraint prohibiting external code execution.
- **Accept unsigned webhooks or infer orders from chat text**: Rejected because unsigned ingestion breaks webhook integrity and fuzzy/text extraction violates attribution exact-reference rules and PII minimization.

## Consequences

- Zero new runtime dependencies and zero AGPL/`zca-js` code in the monorepo.
- Fixture verification covers signature integrity, PII stripping, deterministic replay/conflict detection, ignored events, and compatibility with `normalizeEvent`, `dedupeEvents`, and `attributeRevenue`.
- Live ZaloCRM webhook routing and production deployment remain gated on an approved external webhook publisher, server-side secret provisioning, and owner sign-off (G13 remains OPEN for live matched-path evidence).

## Validation / reversal

Validated via `node --test packages/attribution/zalocrm-mapper.test.js` and full `npm test`. Can be reversed or superseded cleanly by removing `packages/attribution/zalocrm-mapper.js` without altering core attribution schema or tables.
