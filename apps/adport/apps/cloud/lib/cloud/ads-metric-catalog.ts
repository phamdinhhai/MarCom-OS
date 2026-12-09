export type AdsPlatform = 'meta' | 'tiktok';

export type AdsEntityLevel = 'account' | 'campaign' | 'adset' | 'ad' | 'creative';

export type MetricGroupKey =
  | 'delivery'
  | 'traffic'
  | 'conversion'
  | 'conversion_value'
  | 'video'
  | 'engagement'
  | 'messaging_leads'
  | 'business_funnel'
  | 'platform_specific';

export type MetricFormat =
  | 'currency'
  | 'number'
  | 'percent'
  | 'decimal'
  | 'duration'
  | 'roas'
  | 'text';

export type MetricAggregation = 'sum' | 'ratio' | 'non_additive' | 'snapshot';

export interface MetricDefinition {
  key: string;
  label: string;
  shortLabel: string;
  group: MetricGroupKey;
  format: MetricFormat;
  aggregation: MetricAggregation;
  platforms: AdsPlatform[];
  entityLevels: AdsEntityLevel[];
  description: string;
  formulaNote?: string;
  /** True when the metric is platform-reported (not settled commerce revenue). */
  platformReported?: boolean;
  /** True when higher values are better (for comparison delta badges). */
  higherIsBetter?: boolean;
}

export interface MetricGroupDefinition {
  key: MetricGroupKey;
  label: string;
  description: string;
}

export const METRIC_GROUPS: MetricGroupDefinition[] = [
  { key: 'delivery', label: 'Delivery', description: 'Spend, impressions, reach, frequency, and CPM' },
  { key: 'traffic', label: 'Traffic', description: 'Clicks, link clicks, outbound clicks, landing page views, CTR, and CPC' },
  { key: 'conversion', label: 'Conversion', description: 'Platform-reported results, conversions, purchases, CPA, and CVR' },
  { key: 'conversion_value', label: 'Conversion Value', description: 'Platform-reported conversion value, ROAS, and AOV (separate from settled revenue)' },
  { key: 'video', label: 'Video & Retention', description: 'Video plays, 2s/3s/6s views, ThruPlay, quartiles, hook/hold rates, and watch time' },
  { key: 'engagement', label: 'Engagement', description: 'Post engagements, likes, comments, shares, saves, follows, and profile visits' },
  { key: 'messaging_leads', label: 'Messaging & Leads', description: 'Leads, cost per lead, messaging conversations started, and cost per message' },
  { key: 'business_funnel', label: 'Business Funnel (Sheets MKT/SALE)', description: 'Real deduplicated C3, L2/C3 quality, L4 test, L8 full payment, collected tuition, Business ROAS & PL' },
  { key: 'platform_specific', label: 'Platform-Specific', description: 'Platform-only attributes and funnel signals (Meta / TikTok)' },
];

export const METRIC_CATALOG: MetricDefinition[] = [
  // Delivery
  {
    key: 'spend',
    label: 'Spend',
    shortLabel: 'Spend',
    group: 'delivery',
    format: 'currency',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Total advertising spend reported by the ad platform in account currency.',
    higherIsBetter: false,
  },
  {
    key: 'impressions',
    label: 'Impressions',
    shortLabel: 'Impr.',
    group: 'delivery',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Number of times ads were displayed on screen.',
    higherIsBetter: true,
  },
  {
    key: 'reach',
    label: 'C1 (Reach)',
    shortLabel: 'C1 (Reach)',
    group: 'delivery',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Tổng Reach từng ngày ở cấp đang xem. Một người có thể được tính nhiều lần qua các ngày hoặc các mẫu quảng cáo.',
    higherIsBetter: true,
  },
  {
    key: 'frequency',
    label: 'Frequency',
    shortLabel: 'Freq.',
    group: 'delivery',
    format: 'decimal',
    aggregation: 'non_additive',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Số lượt hiển thị trung bình trên một người theo Reach gốc của nền tảng tại một ngày. Không cộng tần suất giữa các ngày.',
    formulaNote: 'Impressions / platform reach for one daily record',
  },
  {
    key: 'cpm',
    label: 'CPM',
    shortLabel: 'CPM',
    group: 'delivery',
    format: 'currency',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Cost per 1,000 impressions, recomputed from summed spend and summed impressions.',
    formulaNote: '(spend / impressions) * 1000',
    higherIsBetter: false,
  },

  // Traffic
  {
    key: 'clicks',
    label: 'C2 (Click)',
    shortLabel: 'C2 (Click)',
    group: 'traffic',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Total clicks reported by the platform.',
    higherIsBetter: true,
  },
  {
    key: 'link_clicks',
    label: 'Link Clicks',
    shortLabel: 'Link Clicks',
    group: 'traffic',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Clicks on ad links directing users to a destination.',
    higherIsBetter: true,
  },
  {
    key: 'outbound_clicks',
    label: 'Outbound Clicks',
    shortLabel: 'Outbound',
    group: 'traffic',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Meta outbound clicks that take people off Meta-owned properties.',
    higherIsBetter: true,
  },
  {
    key: 'landing_page_views',
    label: 'Landing Page Views',
    shortLabel: 'LPV',
    group: 'traffic',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Sessions where a user clicked an ad link and successfully loaded the destination page.',
    higherIsBetter: true,
  },
  {
    key: 'ctr',
    label: 'CTR',
    shortLabel: 'CTR',
    group: 'traffic',
    format: 'percent',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Click-through rate recomputed from summed clicks and summed impressions.',
    formulaNote: 'clicks / impressions',
    higherIsBetter: true,
  },
  {
    key: 'link_ctr',
    label: 'Link CTR',
    shortLabel: 'Link CTR',
    group: 'traffic',
    format: 'percent',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Link click-through rate recomputed from summed link clicks and summed impressions.',
    formulaNote: 'link_clicks / impressions',
    higherIsBetter: true,
  },
  {
    key: 'cpc',
    label: 'CPC',
    shortLabel: 'CPC',
    group: 'traffic',
    format: 'currency',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Cost per click recomputed from summed spend and summed clicks.',
    formulaNote: 'spend / clicks',
    higherIsBetter: false,
  },
  {
    key: 'cost_per_lpv',
    label: 'Cost / LPV',
    shortLabel: 'Cost/LPV',
    group: 'traffic',
    format: 'currency',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Cost per landing page view.',
    formulaNote: 'spend / landing_page_views',
    higherIsBetter: false,
  },

  // Conversion
  {
    key: 'conversions',
    label: 'Conversions / Results',
    shortLabel: 'Conv.',
    group: 'conversion',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Platform-reported primary conversions or campaign results.',
    platformReported: true,
    higherIsBetter: true,
  },
  {
    key: 'purchases',
    label: 'Purchases',
    shortLabel: 'Purchases',
    group: 'conversion',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Platform-reported purchase events (Meta omni_purchase / TikTok complete_payment).',
    platformReported: true,
    higherIsBetter: true,
  },
  {
    key: 'cpa',
    label: 'Cost / Conversion (CPA)',
    shortLabel: 'CPA',
    group: 'conversion',
    format: 'currency',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Cost per platform-reported conversion, recomputed from summed spend / conversions.',
    formulaNote: 'spend / conversions',
    platformReported: true,
    higherIsBetter: false,
  },
  {
    key: 'cvr',
    label: 'Conversion Rate (CVR)',
    shortLabel: 'CVR',
    group: 'conversion',
    format: 'percent',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Conversion rate from clicks (summed conversions / summed clicks).',
    formulaNote: 'conversions / clicks',
    platformReported: true,
    higherIsBetter: true,
  },

  // Conversion Value (strictly platform-reported, separate from settled revenue)
  {
    key: 'conversion_value',
    label: 'Platform Conv. Value',
    shortLabel: 'Conv. Value',
    group: 'conversion_value',
    format: 'currency',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Platform-reported conversion value (NOT settled business revenue).',
    platformReported: true,
    higherIsBetter: true,
  },
  {
    key: 'roas',
    label: 'Platform ROAS',
    shortLabel: 'ROAS',
    group: 'conversion_value',
    format: 'roas',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Platform-reported return on ad spend (summed conversion_value / summed spend).',
    formulaNote: 'conversion_value / spend',
    platformReported: true,
    higherIsBetter: true,
  },
  {
    key: 'aov',
    label: 'Platform AOV',
    shortLabel: 'AOV',
    group: 'conversion_value',
    format: 'currency',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Average platform-reported value per purchase/conversion.',
    formulaNote: 'conversion_value / purchases_or_conversions',
    platformReported: true,
    higherIsBetter: true,
  },

  // Video & Retention
  {
    key: 'video_views',
    label: 'Video Views',
    shortLabel: 'Video Views',
    group: 'video',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Total video play starts reported by the platform.',
    higherIsBetter: true,
  },
  {
    key: 'video_views_2s',
    label: '2s Video Views',
    shortLabel: '2s Views',
    group: 'video',
    format: 'number',
    aggregation: 'sum',
    platforms: ['tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'TikTok 2-second focused video views.',
    higherIsBetter: true,
  },
  {
    key: 'video_views_3s',
    label: '3s Video Views',
    shortLabel: '3s Views',
    group: 'video',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Meta 3-second video plays.',
    higherIsBetter: true,
  },
  {
    key: 'video_views_6s',
    label: '6s Video Views',
    shortLabel: '6s Views',
    group: 'video',
    format: 'number',
    aggregation: 'sum',
    platforms: ['tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'TikTok 6-second focused video views.',
    higherIsBetter: true,
  },
  {
    key: 'thruplay',
    label: 'ThruPlay / 15s Views',
    shortLabel: 'ThruPlay',
    group: 'video',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Video plays to completion or at least 15 seconds.',
    higherIsBetter: true,
  },
  {
    key: 'video_p25',
    label: 'Video 25% Watched',
    shortLabel: '25% Views',
    group: 'video',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Video plays reaching 25% of duration.',
    higherIsBetter: true,
  },
  {
    key: 'video_p50',
    label: 'Video 50% Watched',
    shortLabel: '50% Views',
    group: 'video',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Video plays reaching 50% of duration.',
    higherIsBetter: true,
  },
  {
    key: 'video_p75',
    label: 'Video 75% Watched',
    shortLabel: '75% Views',
    group: 'video',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Video plays reaching 75% of duration.',
    higherIsBetter: true,
  },
  {
    key: 'video_p100',
    label: 'Video 100% Watched',
    shortLabel: '100% Views',
    group: 'video',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Video plays reaching 100% completion.',
    higherIsBetter: true,
  },
  {
    key: 'hook_rate',
    label: 'Hook Rate (3s/2s ÷ Impr)',
    shortLabel: 'Hook %',
    group: 'video',
    format: 'percent',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Thumb-stop rate: 3s (Meta) or 2s (TikTok) video views divided by impressions.',
    formulaNote: '(video_views_3s || video_views_2s) / impressions',
    higherIsBetter: true,
  },
  {
    key: 'hold_rate',
    label: 'Hold Rate',
    shortLabel: 'Hold %',
    group: 'video',
    format: 'percent',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Retention from hook to ThruPlay / 6s view.',
    formulaNote: '(thruplay || video_views_6s) / (video_views_3s || video_views_2s || video_views)',
    higherIsBetter: true,
  },
  {
    key: 'video_completion_rate',
    label: 'Video Completion Rate',
    shortLabel: 'Complete %',
    group: 'video',
    format: 'percent',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: '100% watched video views divided by impressions.',
    formulaNote: 'video_p100 / impressions',
    higherIsBetter: true,
  },
  {
    key: 'avg_watch_time',
    label: 'Avg Watch Time',
    shortLabel: 'Avg Watch',
    group: 'video',
    format: 'duration',
    aggregation: 'non_additive',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Average video watch duration in seconds.',
    higherIsBetter: true,
  },

  // Engagement
  {
    key: 'engagements',
    label: 'Post Engagements',
    shortLabel: 'Engagements',
    group: 'engagement',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Total social actions on ads (reactions/likes, comments, shares, saves, clicks).',
    higherIsBetter: true,
  },
  {
    key: 'likes',
    label: 'Likes / Reactions',
    shortLabel: 'Likes',
    group: 'engagement',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Paid likes (TikTok) or post reactions (Meta).',
    higherIsBetter: true,
  },
  {
    key: 'comments',
    label: 'Comments',
    shortLabel: 'Comments',
    group: 'engagement',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Comments generated on ads.',
    higherIsBetter: true,
  },
  {
    key: 'shares',
    label: 'Shares',
    shortLabel: 'Shares',
    group: 'engagement',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Shares generated on ads.',
    higherIsBetter: true,
  },
  {
    key: 'saves',
    label: 'Saves',
    shortLabel: 'Saves',
    group: 'engagement',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Meta post saves generated on ads.',
    higherIsBetter: true,
  },
  {
    key: 'follows',
    label: 'Paid Follows',
    shortLabel: 'Follows',
    group: 'engagement',
    format: 'number',
    aggregation: 'sum',
    platforms: ['tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'New TikTok profile followers generated by paid ads.',
    higherIsBetter: true,
  },
  {
    key: 'profile_visits',
    label: 'Profile Visits',
    shortLabel: 'Profile Visits',
    group: 'engagement',
    format: 'number',
    aggregation: 'sum',
    platforms: ['tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'TikTok profile visits attributed to paid ads.',
    higherIsBetter: true,
  },

  // Messaging & Leads
  {
    key: 'leads',
    label: 'Leads',
    shortLabel: 'Leads',
    group: 'messaging_leads',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Platform-reported lead submissions (Meta leads / TikTok onsite or web leads).',
    platformReported: true,
    higherIsBetter: true,
  },
  {
    key: 'cpl',
    label: 'Cost / Lead (CPL)',
    shortLabel: 'CPL',
    group: 'messaging_leads',
    format: 'currency',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Cost per lead recomputed from summed spend / summed leads.',
    formulaNote: 'spend / leads',
    platformReported: true,
    higherIsBetter: false,
  },
  {
    key: 'messages_started',
    label: 'Messaging Conversations',
    shortLabel: 'Messages',
    group: 'messaging_leads',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Meta messaging conversations started from Click-to-Message ads.',
    platformReported: true,
    higherIsBetter: true,
  },
  {
    key: 'cost_per_message',
    label: 'Cost / Message',
    shortLabel: 'Cost/Msg',
    group: 'messaging_leads',
    format: 'currency',
    aggregation: 'ratio',
    platforms: ['meta'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Cost per messaging conversation started.',
    formulaNote: 'spend / messages_started',
    platformReported: true,
    higherIsBetter: false,
  },

  // Business Funnel (Google Sheets MKT + SALE mapped to Ads)
  {
    key: 'c2b',
    label: 'C2B (Raw Leads)',
    shortLabel: 'C2B',
    group: 'business_funnel',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Raw leads captured in Marketing C2B sheet before deduplication.',
    higherIsBetter: true,
  },
  {
    key: 'cost_per_c2b',
    label: 'Cost / C2B',
    shortLabel: 'Giá C2B',
    group: 'business_funnel',
    format: 'currency',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Ad Spend divided by mapped C2B leads.',
    formulaNote: 'spend / c2b',
    higherIsBetter: false,
  },
  {
    key: 'c3',
    label: 'C3 (Real Contacts)',
    shortLabel: 'C3',
    group: 'business_funnel',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Deduplicated Marketing contacts from Google Sheets mapped to this Ad/Campaign.',
    higherIsBetter: true,
  },
  {
    key: 'cost_per_c3',
    label: 'Cost / C3',
    shortLabel: 'Giá C3',
    group: 'business_funnel',
    format: 'currency',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Ad Spend divided by mapped deduplicated C3 contacts.',
    formulaNote: 'spend / c3',
    higherIsBetter: false,
  },
  {
    key: 'l1',
    label: 'L1 (Initial Contact)',
    shortLabel: 'L1',
    group: 'business_funnel',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Mapped C3 contacts verified at L1 stage.',
    higherIsBetter: true,
  },
  {
    key: 'l2',
    label: 'L2 (Right Audience)',
    shortLabel: 'L2',
    group: 'business_funnel',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Mapped C3 contacts qualified as right target audience (L2).',
    higherIsBetter: true,
  },
  {
    key: 'cost_per_l2',
    label: 'Cost / L2',
    shortLabel: 'Giá L2',
    group: 'business_funnel',
    format: 'currency',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Ad Spend divided by mapped L2 contacts.',
    formulaNote: 'spend / l2',
    higherIsBetter: false,
  },
  {
    key: 'l2_per_c3',
    label: 'L2/C3 Quality %',
    shortLabel: 'L2/C3',
    group: 'business_funnel',
    format: 'percent',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Share of mapped C3 contacts verified as right target audience (L2).',
    formulaNote: 'l2 / c3',
    higherIsBetter: true,
  },
  {
    key: 'l3',
    label: 'L3 (Qualified)',
    shortLabel: 'L3',
    group: 'business_funnel',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Mapped contacts progressing to L3 stage.',
    higherIsBetter: true,
  },
  {
    key: 'l4',
    label: 'L4 (Test Scheduled)',
    shortLabel: 'L4',
    group: 'business_funnel',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Mapped C3 contacts confirmed as test-scheduled (Provisional T-status mapping).',
    higherIsBetter: true,
  },
  {
    key: 'l4_per_c3',
    label: 'L4/C3 Test Rate %',
    shortLabel: 'L4/C3',
    group: 'business_funnel',
    format: 'percent',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Share of mapped C3 contacts reaching L4 test scheduled.',
    formulaNote: 'l4 / c3',
    higherIsBetter: true,
  },
  {
    key: 'cost_per_l4',
    label: 'Cost / L4',
    shortLabel: 'Giá L4',
    group: 'business_funnel',
    format: 'currency',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Ad Spend divided by mapped L4 test-scheduled contacts.',
    formulaNote: 'spend / l4',
    higherIsBetter: false,
  },
  {
    key: 'l5',
    label: 'L5 (Tested)',
    shortLabel: 'L5',
    group: 'business_funnel',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Mapped contacts who completed placement test (L5).',
    higherIsBetter: true,
  },
  {
    key: 'l5_per_l4',
    label: 'L5/L4 Show-up %',
    shortLabel: 'L5/L4',
    group: 'business_funnel',
    format: 'percent',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Test completion show-up rate (L5 divided by L4).',
    formulaNote: 'l5 / l4',
    higherIsBetter: true,
  },
  {
    key: 'l6',
    label: 'L6 (Consulted)',
    shortLabel: 'L6',
    group: 'business_funnel',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Mapped contacts consulted post-test (L6).',
    higherIsBetter: true,
  },
  {
    key: 'l7',
    label: 'L7 (Partial Paid)',
    shortLabel: 'L7',
    group: 'business_funnel',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Mapped contacts with partial tuition deposit (strictly separate from L8 full payment).',
    higherIsBetter: true,
  },
  {
    key: 'l8',
    label: 'L8 (Full Tuition)',
    shortLabel: 'L8',
    group: 'business_funnel',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Mapped C3 contacts confirmed paid in full (separate from L7 partial payment).',
    higherIsBetter: true,
  },
  {
    key: 'paid_any',
    label: 'Paid (Any: L7+L8)',
    shortLabel: 'Paid Any',
    group: 'business_funnel',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Mapped contacts with any collected tuition (partial L7 or full L8).',
    higherIsBetter: true,
  },
  {
    key: 'cost_per_l8',
    label: 'Cost / L8',
    shortLabel: 'Giá L8',
    group: 'business_funnel',
    format: 'currency',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Ad Spend divided by mapped full-tuition L8 students.',
    formulaNote: 'spend / l8',
    higherIsBetter: false,
  },
  {
    key: 'l8_per_c3',
    label: 'L8/C3 Close Rate %',
    shortLabel: 'L8/C3',
    group: 'business_funnel',
    format: 'percent',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Full-tuition conversion rate from C3 contacts.',
    formulaNote: 'l8 / c3',
    higherIsBetter: true,
  },
  {
    key: 'l8_per_l4',
    label: 'L8/L4 Close Rate %',
    shortLabel: 'L8/L4',
    group: 'business_funnel',
    format: 'percent',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Full-tuition close rate from L4 test-scheduled contacts.',
    formulaNote: 'l8 / l4',
    higherIsBetter: true,
  },
  {
    key: 'collected_revenue',
    label: 'Collected Tuition',
    shortLabel: 'Thực thu',
    group: 'business_funnel',
    format: 'currency',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Actual collected tuition payments from Sheets mapped to this Ad/Campaign (never allocated from ambiguous tracking links).',
    higherIsBetter: true,
  },
  {
    key: 'arpu_paid',
    label: 'ARPU / Paid Student',
    shortLabel: 'ARPU',
    group: 'business_funnel',
    format: 'currency',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Average Collected Tuition per paid student.',
    formulaNote: 'collected_revenue / paid_any',
    higherIsBetter: true,
  },
  {
    key: 'business_roas',
    label: 'Business ROAS',
    shortLabel: 'Biz ROAS',
    group: 'business_funnel',
    format: 'roas',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Actual Collected Tuition divided by Ad Spend.',
    formulaNote: 'collected_revenue / spend',
    higherIsBetter: true,
  },
  {
    key: 'pl_pct',
    label: 'PL (Spend / Tuition)',
    shortLabel: 'PL %',
    group: 'business_funnel',
    format: 'percent',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Marketing cost ratio: Ad Spend divided by Collected Tuition (lower is better).',
    formulaNote: 'spend / collected_revenue',
    higherIsBetter: false,
  },
  {
    key: 'kpi_target_c3',
    label: 'KPI Target C3',
    shortLabel: 'KPI C3',
    group: 'business_funnel',
    format: 'number',
    aggregation: 'snapshot',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Configured KPI C3 target for the active period.',
    higherIsBetter: true,
  },
  {
    key: 'kpi_achievement_c3',
    label: 'KPI C3 Achievement %',
    shortLabel: 'KPI C3 %',
    group: 'business_funnel',
    format: 'percent',
    aggregation: 'ratio',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Share of KPI C3 target achieved.',
    formulaNote: 'c3 / kpi_target_c3',
    higherIsBetter: true,
  },

  // Platform-specific funnel metrics
  {
    key: 'add_to_cart',
    label: 'Add to Cart',
    shortLabel: 'ATC',
    group: 'platform_specific',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Platform-reported Add to Cart events.',
    platformReported: true,
    higherIsBetter: true,
  },
  {
    key: 'initiate_checkout',
    label: 'Initiate Checkout',
    shortLabel: 'Checkout',
    group: 'platform_specific',
    format: 'number',
    aggregation: 'sum',
    platforms: ['meta', 'tiktok'],
    entityLevels: ['account', 'campaign', 'adset', 'ad', 'creative'],
    description: 'Platform-reported Initiate Checkout events.',
    platformReported: true,
    higherIsBetter: true,
  },
];

export const METRIC_MAP: Record<string, MetricDefinition> = Object.fromEntries(
  METRIC_CATALOG.map((m) => [m.key, m]),
);

export interface ColumnPreset {
  id: string;
  label: string;
  description: string;
  columns: string[];
}

export const REQUIRED_ADS_METRICS = ['spend', 'reach', 'clicks'] as const;

export function isRequiredAdsMetric(key: string): boolean {
  return REQUIRED_ADS_METRICS.some((metric) => metric === key);
}

export function normalizeMetricColumns(columns: readonly string[]): string[] {
  return [...new Set([...REQUIRED_ADS_METRICS, ...columns.map((key) => key === 'reach_daily_sum' ? 'reach' : key)])];
}

export const DEFAULT_COLUMN_PRESETS: ColumnPreset[] = [
  {
    id: 'general',
    label: 'Hiệu suất tổng quan',
    description: 'Chi tiêu, hiển thị, tiếp cận, tần suất, CPM, click, CTR, CPC, chuyển đổi, CPA & ROAS nền tảng',
    columns: normalizeMetricColumns(['spend', 'impressions', 'reach', 'frequency', 'cpm', 'clicks', 'ctr', 'cpc', 'conversions', 'cpa', 'roas']),
  },
  {
    id: 'conversion',
    label: 'Chuyển đổi & Giá trị nền tảng',
    description: 'Click, LPV, chuyển đổi, đơn hàng, giá trị nền tảng báo cáo, ROAS & AOV',
    columns: normalizeMetricColumns(['spend', 'reach', 'clicks', 'link_clicks', 'landing_page_views', 'conversions', 'cvr', 'cpa', 'purchases', 'conversion_value', 'roas', 'aov']),
  },
  {
    id: 'lead_gen',
    label: 'Thu hút Lead & Tin nhắn',
    description: 'Tiếp cận, traffic, Lead, CPL và hội thoại tin nhắn',
    columns: normalizeMetricColumns(['spend', 'impressions', 'reach', 'clicks', 'link_clicks', 'ctr', 'cpc', 'leads', 'cpl', 'messages_started', 'cost_per_message']),
  },
  {
    id: 'creative_video',
    label: 'Nội dung & Video (Hook / Hold)',
    description: 'Lượt xem video, tỷ lệ giữ chân Hook/Hold, tỷ lệ xem hết & tương tác xã hội',
    columns: normalizeMetricColumns(['spend', 'impressions', 'reach', 'video_views', 'video_views_3s', 'video_views_2s', 'thruplay', 'hook_rate', 'hold_rate', 'video_completion_rate', 'likes', 'comments', 'shares', 'ctr', 'conversions']),
  },
  {
    id: 'business_funnel',
    label: 'Phễu kinh doanh (C3 → L8 → Thực thu)',
    description: 'Chi phí Ads ghép C3 thực tế từ Sheets, Giá C3, chất lượng L2/C3, L4, L8, Học phí thực thu, Business ROAS & PL%',
    columns: normalizeMetricColumns(['spend', 'impressions', 'reach', 'clicks', 'ctr', 'c3', 'cost_per_c3', 'l2_per_c3', 'l4', 'cost_per_l4', 'l8', 'collected_revenue', 'business_roas', 'pl_pct']),
  },
];

export type BreakdownKey =
  | 'none'
  | 'date'
  | 'week'
  | 'month'
  | 'platform'
  | 'account'
  | 'placement'
  | 'age'
  | 'gender'
  | 'country'
  | 'device';

export interface BreakdownDefinition {
  key: BreakdownKey;
  label: string;
  kind: 'none' | 'time' | 'dimension' | 'provider_breakdown';
  platforms: AdsPlatform[];
}

export const BREAKDOWN_CATALOG: BreakdownDefinition[] = [
  { key: 'none', label: 'No breakdown', kind: 'none', platforms: ['meta', 'tiktok'] },
  { key: 'date', label: 'By Day', kind: 'time', platforms: ['meta', 'tiktok'] },
  { key: 'week', label: 'By Week', kind: 'time', platforms: ['meta', 'tiktok'] },
  { key: 'month', label: 'By Month', kind: 'time', platforms: ['meta', 'tiktok'] },
  { key: 'platform', label: 'By Platform', kind: 'dimension', platforms: ['meta', 'tiktok'] },
  { key: 'account', label: 'By Account', kind: 'dimension', platforms: ['meta', 'tiktok'] },
  { key: 'placement', label: 'By Placement', kind: 'provider_breakdown', platforms: ['meta', 'tiktok'] },
  { key: 'age', label: 'By Age', kind: 'provider_breakdown', platforms: ['meta', 'tiktok'] },
  { key: 'gender', label: 'By Gender', kind: 'provider_breakdown', platforms: ['meta', 'tiktok'] },
  { key: 'country', label: 'By Country', kind: 'provider_breakdown', platforms: ['meta', 'tiktok'] },
  { key: 'device', label: 'By Device', kind: 'provider_breakdown', platforms: ['meta', 'tiktok'] },
];

export type FilterOperator =
  | 'contains'
  | 'not_contains'
  | 'eq'
  | 'neq'
  | 'starts_with'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'between'
  | 'in'
  | 'not_in'
  | 'is_empty'
  | 'is_not_empty'
  | 'is_null';

export interface FilterCondition {
  id: string;
  field: string;
  operator: FilterOperator;
  value?: string | number | string[] | [number, number] | null;
}

export interface FilterFieldOption {
  key: string;
  label: string;
  kind: 'text' | 'number' | 'enum';
  options?: string[];
}

export const FILTER_FIELDS: FilterFieldOption[] = [
  { key: 'name', label: 'Entity Name', kind: 'text' },
  { key: 'entity_id', label: 'Entity ID', kind: 'text' },
  { key: 'provider', label: 'Platform', kind: 'enum', options: ['meta', 'tiktok'] },
  { key: 'account_id', label: 'Account ID', kind: 'text' },
  { key: 'status', label: 'Status', kind: 'text' },
  { key: 'objective', label: 'Objective', kind: 'text' },
  { key: 'ad_format', label: 'Ad Format', kind: 'text' },
  { key: 'currency', label: 'Currency', kind: 'text' },
  { key: 'spend', label: 'Spend', kind: 'number' },
  { key: 'impressions', label: 'Impressions', kind: 'number' },
  { key: 'reach', label: 'C1 (Reach)', kind: 'number' },
  { key: 'clicks', label: 'Clicks', kind: 'number' },
  { key: 'ctr', label: 'CTR (%)', kind: 'number' },
  { key: 'cpc', label: 'CPC', kind: 'number' },
  { key: 'cpm', label: 'CPM', kind: 'number' },
  { key: 'conversions', label: 'Conversions', kind: 'number' },
  { key: 'cpa', label: 'CPA', kind: 'number' },
  { key: 'conversion_value', label: 'Platform Conv. Value', kind: 'number' },
  { key: 'roas', label: 'Platform ROAS', kind: 'number' },
  { key: 'leads', label: 'Leads', kind: 'number' },
  { key: 'cpl', label: 'CPL', kind: 'number' },
  { key: 'video_views', label: 'Video Views', kind: 'number' },
  { key: 'c3', label: 'C3 (Real Contacts)', kind: 'number' },
  { key: 'cost_per_c3', label: 'Cost / C3', kind: 'number' },
  { key: 'l2_per_c3', label: 'L2/C3 Quality %', kind: 'number' },
  { key: 'l4', label: 'L4 (Test Scheduled)', kind: 'number' },
  { key: 'l8', label: 'L8 (Full Tuition)', kind: 'number' },
  { key: 'collected_revenue', label: 'Collected Tuition', kind: 'number' },
  { key: 'business_roas', label: 'Business ROAS', kind: 'number' },
  { key: 'pl_pct', label: 'PL %', kind: 'number' },
];

export const TEXT_FILTER_OPERATORS: Array<{ value: FilterOperator; label: string }> = [
  { value: 'contains', label: 'contains' },
  { value: 'not_contains', label: 'does not contain' },
  { value: 'eq', label: 'equals' },
  { value: 'neq', label: 'does not equal' },
  { value: 'starts_with', label: 'starts with' },
  { value: 'in', label: 'is one of' },
  { value: 'not_in', label: 'is not one of' },
  { value: 'is_empty', label: 'is empty' },
  { value: 'is_not_empty', label: 'is not empty' },
];

export const NUMBER_FILTER_OPERATORS: Array<{ value: FilterOperator; label: string }> = [
  { value: 'gt', label: '>' },
  { value: 'gte', label: '>=' },
  { value: 'lt', label: '<' },
  { value: 'lte', label: '<=' },
  { value: 'eq', label: '=' },
  { value: 'neq', label: '!=' },
  { value: 'between', label: 'between' },
  { value: 'is_null', label: 'is unknown (null)' },
];

export type DatePresetKey =
  | 'today'
  | 'yesterday'
  | '7d'
  | '14d'
  | '30d'
  | '90d'
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'last_month'
  | 'max'
  | 'custom';

export type ComparisonMode =
  | 'none'
  | 'prev_period'
  | 'prev_week'
  | 'prev_month'
  | 'prev_year'
  | 'custom';

export const DATE_PRESETS: Array<{ key: DatePresetKey; label: string }> = [
  { key: 'today', label: 'Hôm nay' },
  { key: 'yesterday', label: 'Hôm qua' },
  { key: '7d', label: '7 ngày qua' },
  { key: '14d', label: '14 ngày qua' },
  { key: '30d', label: '30 ngày qua' },
  { key: '90d', label: '90 ngày qua' },
  { key: 'this_week', label: 'Tuần này' },
  { key: 'last_week', label: 'Tuần trước' },
  { key: 'this_month', label: 'Tháng này' },
  { key: 'last_month', label: 'Tháng trước' },
  { key: 'max', label: 'Toàn bộ dữ liệu' },
  { key: 'custom', label: 'Tùy chọn ngày' },
];

function formatIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(iso: string, delta: number): string {
  const dt = new Date(`${iso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return formatIsoDate(dt);
}

export function resolveDatePreset(
  preset: DatePresetKey,
  referenceTodayIso?: string,
  minAvailableIso?: string,
): { from: string; to: string } {
  const todayIso = referenceTodayIso || formatIsoDate(new Date());
  const today = new Date(`${todayIso}T00:00:00Z`);
  switch (preset) {
    case 'today':
      return { from: todayIso, to: todayIso };
    case 'yesterday': {
      const y = addDays(todayIso, -1);
      return { from: y, to: y };
    }
    case '7d':
      return { from: addDays(todayIso, -6), to: todayIso };
    case '14d':
      return { from: addDays(todayIso, -13), to: todayIso };
    case '30d':
      return { from: addDays(todayIso, -29), to: todayIso };
    case '90d':
      return { from: addDays(todayIso, -89), to: todayIso };
    case 'this_week': {
      const dayOfWeek = (today.getUTCDay() + 6) % 7; // Monday = 0
      return { from: addDays(todayIso, -dayOfWeek), to: todayIso };
    }
    case 'last_week': {
      const dayOfWeek = (today.getUTCDay() + 6) % 7;
      const lastSunday = addDays(todayIso, -dayOfWeek - 1);
      return { from: addDays(lastSunday, -6), to: lastSunday };
    }
    case 'this_month': {
      const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
      return { from: formatIsoDate(start), to: todayIso };
    }
    case 'last_month': {
      const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
      const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0));
      return { from: formatIsoDate(start), to: formatIsoDate(end) };
    }
    case 'max':
      return { from: minAvailableIso || addDays(todayIso, -364), to: todayIso };
    case 'custom':
    default:
      return { from: addDays(todayIso, -29), to: todayIso };
  }
}

export function resolveComparisonRange(
  from: string,
  to: string,
  mode: ComparisonMode,
): { from: string; to: string } | null {
  if (mode === 'none') return null;
  const startDt = new Date(`${from}T00:00:00Z`);
  const endDt = new Date(`${to}T00:00:00Z`);
  const spanDays = Math.max(1, Math.round((endDt.getTime() - startDt.getTime()) / 86_400_000) + 1);
  if (mode === 'prev_period') {
    const prevEnd = addDays(from, -1);
    return { from: addDays(prevEnd, -(spanDays - 1)), to: prevEnd };
  }
  if (mode === 'prev_week') {
    return { from: addDays(from, -7), to: addDays(to, -7) };
  }
  if (mode === 'prev_month') {
    const pFrom = new Date(Date.UTC(startDt.getUTCFullYear(), startDt.getUTCMonth() - 1, startDt.getUTCDate()));
    const pTo = new Date(Date.UTC(endDt.getUTCFullYear(), endDt.getUTCMonth() - 1, endDt.getUTCDate()));
    return { from: formatIsoDate(pFrom), to: formatIsoDate(pTo) };
  }
  if (mode === 'prev_year') {
    const pFrom = new Date(Date.UTC(startDt.getUTCFullYear() - 1, startDt.getUTCMonth(), startDt.getUTCDate()));
    const pTo = new Date(Date.UTC(endDt.getUTCFullYear() - 1, endDt.getUTCMonth(), endDt.getUTCDate()));
    return { from: formatIsoDate(pFrom), to: formatIsoDate(pTo) };
  }
  return null;
}

/**
 * Formats a metric value while strictly preserving null/undefined as "—" (Unknown)
 * and 0 as a genuine zero value.
 */
export function formatMetricValue(
  key: string,
  value: number | string | null | undefined,
  currency = 'VND',
  locale: 'vi' | 'en' = 'en',
): string {
  if (value === null || value === undefined || value === '') return '—';
  const def = METRIC_MAP[key];
  const format = def?.format ?? 'number';
  if (format === 'text') return String(value);
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return '—';

  switch (format) {
    case 'currency': {
      const zeroDecimal = currency === 'VND' || currency === 'JPY' || currency === 'KRW';
      const formatted = new Intl.NumberFormat(locale === 'vi' ? 'vi-VN' : 'en-US', {
        maximumFractionDigits: zeroDecimal ? 0 : 2,
        minimumFractionDigits: zeroDecimal ? 0 : 2,
      }).format(num);
      if (currency === 'MIXED') return locale === 'vi' ? `${formatted} (đa tiền tệ)` : `${formatted} (mixed)`;
      return locale === 'vi' && currency === 'VND' ? `${formatted}\u00a0₫` : `${formatted} ${currency}`;
    }
    case 'percent':
      return `${(num * 100).toFixed(2)}%`;
    case 'roas':
      return `${num.toFixed(2)}x`;
    case 'decimal':
      return num.toFixed(2);
    case 'duration':
      return `${num.toFixed(1)}s`;
    case 'number':
    default:
      return new Intl.NumberFormat(locale === 'vi' ? 'vi-VN' : 'en-US', {
        maximumFractionDigits: Number.isInteger(num) ? 0 : 2,
      }).format(num);
  }
}

export function formatDeltaPercent(deltaPct: number | null | undefined): string {
  if (deltaPct === null || deltaPct === undefined || !Number.isFinite(deltaPct)) return '—';
  const sign = deltaPct > 0 ? '+' : '';
  return `${sign}${(deltaPct * 100).toFixed(1)}%`;
}
