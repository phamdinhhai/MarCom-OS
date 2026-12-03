# 07 — Data, finance, attribution & evidence

Keep current P0-003/P0-004 contracts and evolve with backward-compatible migration. Provider evidence is not recognized revenue; existing canonical CSV orders remain baseline until owner-approved source selection and revenue policy. Never merge fixture and live by default. Keep source provenance, asset, reporting window, fetched_at and metric context. Use decimal money and string IDs. No implicit FX conversion; normalize with documented rates if needed, else separate currencies.

## Required semantic layers
- Raw/minimized provider evidence (retention appropriate, no unnecessary PII), immutable external IDs and data lineage.
- Normalized facts at explicit grain: tenant + provider + external asset + date + entity level + metric/attribution context. Don't sum parent + child levels. Missing field remains unknown, separate from zero; mark incomplete totals.
- Canonical orders: unique source record + canonical order link, authoritative source per shop/business/channel/period. Avoid CSV + POS + marketplace double count. Matching exact IDs or owner-reviewed mapping, not fuzzy phone/name as automatic match. Disputed links quarantine.
- Reported order value = provider value as defined; paid revenue = verified paid events under approved rules; net sales = recognized eligible gross less known discounts/refunds per policy; settled revenue = reconciled settlement amount (may differ from net sales and cash receipt); contribution = eligible net revenue less ad spend and documented variable costs, not accounting net profit. Refunds cumulative vs incremental explicit; fee/payout not double subtracted.
- Owner approves revenue date basis (paid, completed or settlement), refund date/restatement, tax/VAT, shipping, discounts, fees, cost allocation, currency, source hierarchy and cancelled/unpaid/partial/refund rules. Until then report provider evidence and provisional values clearly, not authoritative totals.

## Attribution first-party minimum
1. Ingest approved lead/conversation/web events containing first-party event ID, timestamp, source, UTM/click/referral/campaign ID when actually supplied. CRM/n8n is preferred, no new CRM. Collect only permitted identifiers with consent/legal basis and retention controls.
2. Link lead/customer reference to order/payment using exact source keys or manual reviewed mapping. AI cannot declare a sale or payment; trusted order/payment event is authoritative.
3. Start deterministic model (last eligible non-direct touch or explicit referral per owner-approved window); record model version, lookback, source evidence and timestamp. One canonical order counted once; unresolved goes unattributed. Cross-platform click→marketplace order often cannot be linked; do not infer exact link from aggregates.
4. First-party ROAS = attributed eligible net revenue / matching spend at same scope; platform ROAS stays separate. MER = total eligible net revenue / all included ads spend, not causal. CPA/CAC/CPO labels follow actual denominators. No zero denominator math. Multi-touch allocations must sum to canonical eligible revenue including unattributed; version & replay on refunds.
5. Later add approved conversion uploads (dedup event ID, consent, scope, platform-specific requirements, receipt and retries), read-only diagnostics. MMM/CLV only after data sufficiency assessment; no causal claims without suitable design.

## Reporting acceptance
Existing CSV regression: 100,000,000 VND spend; 470,000,000 net revenue; MER 4.70×; contribution 80,000,000. Preserve even after main app fork. New provider fixtures independent. Test 1 order appears in CSV and Shopee => one recognized order, not two; refund restatement/replay; different timezones/currencies; missing costs and metrics; campaign vs account grain; unmatched touchpoint; partial payment; cancelled and unpaid; platform conversion larger than real revenue must not alter real revenue.
