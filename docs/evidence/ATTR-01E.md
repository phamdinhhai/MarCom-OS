# ATTR-01E — Isolated ZaloCRM webhook verification and attribution v1 mapper

Date: 2026-12-06. Local monorepo fixture evaluation only. No live Zalo account, no external service, no external code execution, and no code copied from AGPL ZaloCRM or MIT `zca-js`.

## Source audit note

| Candidate | License | Handling in ATTR-01E | Decision |
|---|---|---|---|
| ZaloCRM (upstream) | AGPL-3.0 | Not cloned, not executed, not copied. Treated strictly as an external webhook producer boundary. | EXTERNAL_WEBHOOK_BOUNDARY_ONLY |
| `zca-js` | MIT (unofficial Zalo client protocol) | Not installed, not executed, not copied. | REJECT_IN_CORE_RUNTIME |
| `packages/attribution/zalocrm-mapper.js` | First-party MarCom OS (Node built-in `node:crypto` + existing `./contract`) | Clean-room HMAC-SHA256 verifier and PII-stripping attribution v1 mapper. | IMPLEMENTED_FIXTURE_VERIFIED |

## Functional outcome

- `verifyZaloCrmSignature` / `signZaloCrmEnvelope`: constant-time HMAC-SHA256 verification (`crypto.timingSafeEqual`) over raw request bytes (`Buffer` or UTF-8 string), supporting `sha256=<hex>` and raw 64-char hex digests, rejecting missing secret/body/signature, malformed hex, wrong secret, and tampered payloads.
- `mapZaloCrmEnvelope` / `ingestSignedZaloCrmWebhook`:
  - `contact.created`, `contact.updated` -> attribution v1 `lead` (`referenceId: zalocrm:contact:<id>`)
  - `message.received`, `message.sent` -> attribution v1 `conversation` (`referenceId: zalocrm:conversation:<id>` or `zalocrm:message:<id>`)
  - Optional `touchpoint` emitted only when an explicit non-empty `orderReference` is present (never extracted from free text)
  - Unsupported events return `{ status: 'ignored', eventName, events: [] }`
  - Deterministic `eventId` derivation validated via `normalizeEvent` and `dedupeEvents`
  - Strict PII stripping: only allowlisted attribution v1 fields (`schemaVersion`, `tenantId`, `connectionId`, `eventId`, `eventType`, `occurredAt`, `referenceId`, `source`, optional `orderReference`) are emitted; tenant/connection scope comes solely from trusted server context.

## Verification

- `node --test packages/attribution/zalocrm-mapper.test.js` — 7 tests passed (signature verification/tamper/missing/malformed, contact->lead PII stripping, message->conversation PII stripping, optional touchpoint + `attributeRevenue` reconciliation, unsupported ignored events, deterministic IDs + identical replay dedupe + conflicting replay rejection, fixture contract validation).
- `npm test` — 23 tests passed, 0 failed.

## Gate status

`ATTR-01E` is complete for internal fixture contract verification. No live Zalo account or external service was contacted; live webhook provisioning and G13 live matched-path acceptance remain open.
