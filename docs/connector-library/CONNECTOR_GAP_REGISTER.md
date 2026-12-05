# Connector gap register

| Gap | Current state | Next executable action | External dependency |
|---|---|---|---|
| Meta OAuth | Adapter and callback implemented, card shows configuration-required | Configure app fields and run callback/asset selection fixture, then bounded live read | Meta app approval, app values, ad account grant |
| Google OAuth | Adapter and callback implemented, card shows configuration-required | Configure Google app and customer manager context, then bounded live read | Google verification, client values, customer authorization |
| TikTok OAuth | Adapter and callback implemented, card shows configuration-required | Configure Business app and run advertiser discovery | TikTok app approval, app values, advertiser grant |
| Commerce profile lifecycle | SDK readers, profile schema and worker path implemented | Provision one owner profile and run test → discover → initial sync | Shopee/TikTok Shop/KiotViet credentials and shop/branch grants |
| Reports provider errors | Native empty state verified | Add connected-account fixture transports for expired, denied and provider-error responses | None for fixtures |
| Official Meta/TikTok MCP | No public official endpoint/transport contract verified | Re-check only when provider publishes an authorized endpoint | Provider documentation and approved client access |
| Lazada | No selected adopted module in main runtime | Select a licensed SDK and implement bounded seller discovery | Owner scope and license decision |
| Sapo/Pancake | No tenant-approved implementation | Select official API/MCP path and define event/order contract | Owner app registration and credentials |

