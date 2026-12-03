# AUTH-01 evidence

Date: 2026-12-03
Status: `BLOCKED_PERMISSION`

No authorized Ads, POS, CRM or marketplace account, OAuth application, tenant owner, granted scope, app-review status or credential reference was supplied for this session.

## Required input to unblock

- First pilot tenant and owner
- One authorized Ads connection and one authorized revenue source
- Server-side credential reference and granted read scopes
- App-review status where the provider requires it

ADS-01 and SALES-01 remain blocked. Provider-specific requested scopes and app-review requirements depend on the selected assets. CSV-01 is the fixture-verified fallback.

## P0-002 authorization inventory

| Candidate | Requested operations | Authorization evidence needed | Current state |
|---|---|---|---|
| Meta via Adport | Account discovery, campaign list and one-day Ads Insights read | Approved ad account IDs, currency and timezone, asset assignment, `ads_read` or approved equivalent, vault reference, App Review status and expiry | No authorized asset or grant recorded |
| Shopee seller shop | Orders list/details and returns list for one shop | Partner app approval and market, shop grant for Orders and Returns, expiry, vault-backed token store reference and settled-refund evidence | No authorized asset or grant recorded |
| CSV dashboard | Tenant read and operator CSV RPC | Signed Supabase user, one scoped CSV connection and authorized exports | Verified on disposable HTTP using synthetic sessions |
| Internal n8n / private BI | Ledger schedule and scoped read-only BI | Approved instances, intended-use licenses, owner and scoped credential references | Pending owner decision |

Implementation and evidence requirements are recorded under AUTH-01A, ADS-01A, SALES-01A and BI-01A. Permission grants and bounded live or private verification remain separate gates. [Task board](../delivery/TASKS.md)
