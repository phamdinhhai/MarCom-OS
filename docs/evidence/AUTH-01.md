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

## P0-003 connection setup

These steps prepare read access. Record the app registration and review decision, exact granted permissions, approved asset IDs, server-side credential reference, and expiry or rotation owner for each connection. An approved tenant owner must identify the assets allowed for the pilot. Use the provider's current console and API version to confirm grant names and test-account restrictions.

| Provider | App registration and review | Scope and asset permission | Connection and token lifecycle | Bounded live verification |
|---|---|---|---|---|
| Meta Ads | Configure a Meta app with Marketing API access and record the applicable App Review, business verification and access level. | Request `ads_read` or the approved read equivalent. Assign the operator or system user to the exact ad accounts. | Resolve the authorized access token from a server-side reference. Record expiry, renewal or reauthorization and disconnect handling. | List accounts, retrieve campaign metadata and reconcile one day of account Insights with Ads Manager in account currency and timezone. |
| Google Ads | Configure the Google Cloud OAuth client and consent screen. Obtain a developer token via the Google Ads manager account and record its access level and applicable review. | OAuth scope is `https://www.googleapis.com/auth/adwords`. Verify customer and manager-path access separately. | Store refresh material and developer token server-side. Record customer and manager IDs, refresh rotation and revocation handling. Keep connector operations read-only. | Check accessible customers and run bounded read-only GAQL for one permitted customer's campaign and day metrics. Compare currency, timezone and conversions against the source. |
| TikTok Ads | Create a Business API app and record the access tier and app approval required for Ads reporting. | Request the advertiser and reporting reads used by the adapter. Confirm access to the exact advertiser in Business Center. | Complete authorized account linking. Store token and expiry metadata server-side and record reauthorization and revocation. | Discover the advertiser, list campaigns and reconcile a one-day report with the source account. |
| Shopee | Register the Open Platform partner app for the seller's market and record app and API-category approval. | Confirm the shop grant includes orders and returns reads for that market. | Bind the signed shop authorization result to one shop and tenant. Store access and refresh material server-side and track expiry and revocation. | Read one bounded order window with details and returns. Record source totals and refund status, and use settlement evidence for recognized revenue. |
| TikTok Shop | Register a Partner Center app in the seller's market and verify app review, API versions and market eligibility. | Confirm approved access for shop discovery, Orders and Returns. Record Finance scopes separately if settlement is in scope. | Resolve the authorized shop and shop cipher, bind to one tenant connection and store access and refresh material server-side. Record expiry and revocation paths. | Verify one bounded shop order page and returns page. Compare order currency and return status with seller records. |
| KiotViet | Confirm the retailer's API access with its authorized owner. | Restrict the connector to the authorized retailer and approved order or invoice operations. | Configure the client credentials and retailer identity through a scoped server-side secret reference. Document access-token expiry and client credential rotation. | Read a bounded order or invoice window and compare totals and payment states with the approved retailer export. |

Before a live read, record explicit authorization for the exact connection and operation. Record which credentials were authorized using references only. Save sanitized coverage, timestamps, source comparisons and errors. Connectors, SDKs and MCP servers still require the relevant application review, scopes and asset permissions. This sprint has no authorization or live-read evidence for these providers.

- [Meta Marketing API](https://developers.facebook.com/docs/marketing-apis/)
- [Google Ads OAuth and developer token](https://developers.google.com/google-ads/api/docs/oauth/overview)
- [TikTok Business API](https://business-api.tiktok.com/portal/docs)
- [Shopee Open Platform](https://open.shopee.com/)
- [TikTok Shop Partner Center](https://partner.tiktokshop.com/docv2)
- [KiotViet SDK candidate](https://github.com/epoxyteam/kiotviet-client-sdk)
