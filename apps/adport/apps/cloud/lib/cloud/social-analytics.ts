export type SocialChannelId = 'facebook_pages' | 'instagram_business' | 'tiktok_social';

export type SocialReadinessState = 'READY_LIVE' | 'BLOCKED_EXTERNAL';

export interface SocialChannelSpec {
  id: SocialChannelId;
  provider: 'meta' | 'tiktok';
  name: string;
  readiness: SocialReadinessState;
  requiredEnvVars: readonly string[];
  missingEnvVars: string[];
  requiredScopes: readonly string[];
  webhookContract: string;
  capabilities: readonly string[];
  ownerAction: string;
}

export interface SocialFixturePreview {
  channel: SocialChannelId;
  provenance: 'Fixture preview — not live';
  checkedAt: string;
  account: {
    id: string;
    name: string;
    handle: string;
    followers: number | null;
    following: number | null;
  };
  insights: Array<{
    metric: string;
    period: string;
    value: number | null;
  }>;
  content: Array<{
    id: string;
    title: string;
    publishedAt: string;
    views: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
  }>;
}

function hasEnv(envMap: Record<string, string | undefined>, key: string): boolean {
  const value = envMap[key];
  return typeof value === 'string' && value.trim().length > 0;
}

export function listSocialChannels(envMap: Record<string, string | undefined> = process.env): SocialChannelSpec[] {
  const metaMissing = ['META_APP_ID', 'META_APP_SECRET'].filter(key => !hasEnv(envMap, key));
  const tiktokMissing = ['TIKTOK_APP_ID', 'TIKTOK_APP_SECRET'].filter(key => !hasEnv(envMap, key));

  return [
    {
      id: 'facebook_pages',
      provider: 'meta',
      name: 'Facebook Pages',
      readiness: metaMissing.length === 0 ? 'READY_LIVE' : 'BLOCKED_EXTERNAL',
      requiredEnvVars: ['META_APP_ID', 'META_APP_SECRET'],
      missingEnvVars: metaMissing,
      requiredScopes: ['pages_show_list', 'pages_read_engagement', 'read_insights'],
      webhookContract: 'Meta Graph Webhook (hub.challenge + X-Hub-Signature-256 HMAC)',
      capabilities: ['Page discovery', 'Post & engagement reads', 'Daily page insights', 'Webhook ingestion'],
      ownerAction: metaMissing.length
        ? `Set ${metaMissing.join(', ')} in apps/adport/apps/cloud/.env.local and authorize Page read scopes in Meta App Review.`
        : 'Meta App credentials detected; authorize your Page via OAuth and select your Page asset.',
    },
    {
      id: 'instagram_business',
      provider: 'meta',
      name: 'Instagram Business',
      readiness: metaMissing.length === 0 ? 'READY_LIVE' : 'BLOCKED_EXTERNAL',
      requiredEnvVars: ['META_APP_ID', 'META_APP_SECRET'],
      missingEnvVars: metaMissing,
      requiredScopes: ['instagram_basic', 'instagram_manage_insights', 'pages_show_list'],
      webhookContract: 'Meta Graph Webhook (X-Hub-Signature-256 HMAC)',
      capabilities: ['Linked IG account discovery', 'Media & reel listing', 'Account & media insights'],
      ownerAction: metaMissing.length
        ? `Set ${metaMissing.join(', ')} in apps/adport/apps/cloud/.env.local and link your Instagram Business account to a Facebook Page.`
        : 'Meta App credentials detected; authorize linked Instagram Business account via OAuth.',
    },
    {
      id: 'tiktok_social',
      provider: 'tiktok',
      name: 'TikTok Social / Organic',
      readiness: tiktokMissing.length === 0 ? 'READY_LIVE' : 'BLOCKED_EXTERNAL',
      requiredEnvVars: ['TIKTOK_APP_ID', 'TIKTOK_APP_SECRET'],
      missingEnvVars: tiktokMissing,
      requiredScopes: ['user.info.basic', 'user.info.stats', 'video.list'],
      webhookContract: 'TikTok-Signature (t/s HMAC-SHA256 + replay window)',
      capabilities: ['Creator profile & stats', 'Video catalog & query', 'Video views/likes/comments/shares', 'S256 PKCE OAuth'],
      ownerAction: tiktokMissing.length
        ? `Set ${tiktokMissing.join(', ')} in apps/adport/apps/cloud/.env.local and enable TikTok Display API v2 scopes.`
        : 'TikTok App credentials detected; authorize your TikTok creator account via S256 PKCE OAuth.',
    },
  ];
}

export function buildSocialFixturePreview(channel: SocialChannelId, checkedAt = new Date().toISOString()): SocialFixturePreview {
  if (channel === 'facebook_pages') {
    return {
      channel,
      provenance: 'Fixture preview — not live',
      checkedAt,
      account: {
        id: 'page_fixture_1001',
        name: 'MarCom Brand Page (Fixture)',
        handle: '@marcom.fixture',
        followers: 48200,
        following: null,
      },
      insights: [
        { metric: 'page_impressions_unique', period: 'day (2026-12-01)', value: 19450 },
        { metric: 'page_post_engagements', period: 'day (2026-12-01)', value: 1840 },
        { metric: 'page_views_total', period: 'day (2026-12-01)', value: 920 },
      ],
      content: [
        {
          id: 'post_fb_901',
          title: 'Year-end product showcase video',
          publishedAt: '2026-12-01T02:00:00Z',
          views: 14200,
          likes: 640,
          comments: 58,
          shares: 42,
        },
        {
          id: 'post_fb_902',
          title: 'Customer story carousel',
          publishedAt: '2026-11-30T09:30:00Z',
          views: 8750,
          likes: 310,
          comments: 21,
          shares: 19,
        },
      ],
    };
  }
  if (channel === 'instagram_business') {
    return {
      channel,
      provenance: 'Fixture preview — not live',
      checkedAt,
      account: {
        id: 'ig_fixture_2001',
        name: 'MarCom Studio IG (Fixture)',
        handle: '@marcomstudio.fixture',
        followers: 27650,
        following: 184,
      },
      insights: [
        { metric: 'reach', period: 'day (2026-12-01)', value: 15800 },
        { metric: 'accounts_engaged', period: 'day (2026-12-01)', value: 1290 },
        { metric: 'profile_views', period: 'day (2026-12-01)', value: 640 },
      ],
      content: [
        {
          id: 'ig_media_301',
          title: 'Behind-the-scenes Reel',
          publishedAt: '2026-12-01T05:00:00Z',
          views: 22400,
          likes: 1120,
          comments: 74,
          shares: 96,
        },
        {
          id: 'ig_media_302',
          title: 'Product comparison guide',
          publishedAt: '2026-11-29T11:00:00Z',
          views: 9100,
          likes: 430,
          comments: 29,
          shares: 38,
        },
      ],
    };
  }
  return {
    channel: 'tiktok_social',
    provenance: 'Fixture preview — not live',
    checkedAt,
    account: {
      id: 'tt_open_fixture_3001',
      name: 'MarCom Official TikTok (Fixture)',
      handle: '@marcom.tiktok.fixture',
      followers: 63400,
      following: 45,
    },
    insights: [
      { metric: 'video_views_7d', period: '7d (ending 2026-12-01)', value: 148200 },
      { metric: 'likes_total', period: 'account lifetime', value: 412500 },
      { metric: 'video_count', period: 'account lifetime', value: 84 },
    ],
    content: [
      {
        id: 'tt_vid_701',
        title: '30s product demo hook A',
        publishedAt: '2026-12-01T08:00:00Z',
        views: 84500,
        likes: 5210,
        comments: 194,
        shares: 312,
      },
      {
        id: 'tt_vid_702',
        title: 'Unboxing & quick FAQ',
        publishedAt: '2026-11-30T10:15:00Z',
        views: 41300,
        likes: 2380,
        comments: 87,
        shares: 129,
      },
    ],
  };
}
