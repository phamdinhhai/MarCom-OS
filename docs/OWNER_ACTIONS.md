# MarCom OS owner actions

This checklist is for the internal pilot. It contains no credentials. Store secret values in the approved server-side secret store and record only the vault reference in the pilot profile.

| Provider | Required application configuration | Required permission and asset authorization | Official setup documentation | Exact owner action | Secure configuration location | Feature unlocked after authorization | Live verification |
|---|---|---|---|---|---|---|---|
| Meta Ads | Create a Meta app, enable Marketing API, configure the approved callback and complete App Review when required | `ads_read` and access to the selected ad account | [Meta Marketing API](https://developers.facebook.com/docs/marketing-apis/) | Provide one approved ad account, granted scopes, app-review state and a server-side vault reference to the operator | Server-side vault entry referenced by the pilot profile | Account discovery, campaigns, daily insights and read-only audit | Run the bounded Meta read workflow in `docs/engineering/RUNBOOK.md` and attach sanitized account/date evidence |
| Google Ads | Create a Google Cloud project, enable Google Ads API, configure OAuth consent and approved redirect URI | Google Ads API read scope and access to the selected customer account | [Google Ads API authentication](https://developers.google.com/google-ads/api/docs/oauth/overview) | Approve the consent configuration, select one customer account and provide the refresh-token vault reference | Server-side vault entry referenced by the pilot profile | Customer discovery, campaigns and daily performance | Run the bounded Google Ads read workflow with one customer and one completed date |
| TikTok Ads | Register the TikTok Business API application and configure the approved redirect URI | Reporting read permission and access to the selected advertiser | [TikTok Business API](https://business-api.tiktok.com/portal/docs) | Approve the app, grant reporting access to one advertiser and provide the vault reference | Server-side vault entry referenced by the pilot profile | Advertiser discovery, campaigns and daily performance | Run the bounded TikTok Ads read workflow with one advertiser and one completed date |
| Shopee | Register a Shopee Open Platform partner app for the seller market | Order, product and return read permissions for the selected shop | [Shopee Open Platform](https://open.shopee.com/) | Authorize one shop, confirm order and return scopes, and provide the server-side token reference | Server-side vault entry referenced by the pilot profile | Shop discovery, orders, items, returns and incremental sync | Run `node scripts/provider_operation.js` through the scoped pilot profile for one update window |
| TikTok Shop | Register the approved TikTok Shop app for the target region and version | Shop, order, product and return read permissions | [TikTok Shop Open Platform](https://partner.tiktokshop.com/) | Approve the region-specific app, select one shop and provide the token/secret vault reference | Server-side vault entry referenced by the pilot profile | Shop discovery, orders, line items, returns and incremental sync | Run the bounded TikTok Shop read workflow for one shop and completed date |
| KiotViet | Create an approved KiotViet application or private integration | Invoice/order, branch and return read permissions for the selected business | [KiotViet developer portal](https://www.kiotviet.vn/) | Authorize one business and branch, confirm invoice and return scopes, and provide the server-side token reference | Server-side vault entry referenced by the pilot profile | Branch discovery, invoices, products and returns | Run the bounded KiotViet read workflow for one branch and completed date |

## Connection record required from the owner

For each provider, provide the tenant, provider, authorized asset ID, granted scopes, app-review status, credential vault reference, credential rotation owner and an allowed read window. The operator records these values in the pilot profile without copying secret material into Git, browser URLs, command arguments or logs.

## Verification result states

- `not_configured` means the provider application or callback is not configured.
- `authorization_pending` means the application exists but the user or asset grant is incomplete.
- `permission_denied` means the provider rejected the requested read scope.
- `fixture_verified` means only the local provider fixture passed.
- `live_verified` requires the bounded read, sanitized evidence and scope record to pass.

Live write operations remain disabled until an operation-specific approval and verification record exists.
