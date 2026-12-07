export type PlatformFamilyId =
  | 'meta_ads'
  | 'tiktok_ads'
  | 'tiktok_social'
  | 'tiktok_shop'
  | 'meta_social'
  | 'google_ads';

export type IntegrationType = 'sdk_api' | 'mcp' | 'cli' | 'browser' | 'webhook' | 'file_import';

export type RuntimeType =
  | 'native_adapter'
  | 'remote_http_mcp'
  | 'local_http_mcp'
  | 'hosted_mcp'
  | 'local_browser_profile'
  | 'local_cli'
  | 'file_upload';

export type AuthProfileType =
  | 'oauth_authorization_code'
  | 'oauth_pkce_dcr'
  | 'user_access_token'
  | 'system_user_token'
  | 'direct_api_token'
  | 'remote_mcp_oauth'
  | 'remote_mcp_user_token'
  | 'remote_mcp_system_user_token'
  | 'remote_mcp_token'
  | 'hosted_mcp_api_key'
  | 'signed_api_request'
  | 'file_import';

export type AuthHandlerKind =
  | 'adport_oauth'
  | 'direct_ads_token'
  | 'mcp_token_connect'
  | 'mcp_oauth_pkce'
  | 'navigate';

export interface AuthFieldSpec {
  name: string;
  label: string;
  type: 'text' | 'password' | 'url' | 'checkbox' | 'select';
  required?: boolean;
  placeholder?: string;
  hint?: string;
  defaultValue?: string;
  options?: Array<{ value: string; label: string }>;
}

export interface AuthProfileOption {
  id: string;
  label: string;
  type: AuthProfileType;
  handler: AuthHandlerKind;
  summary: string;
  tokenLifespan: string;
  requiredScopes: string[];
  clientToMcpAuth?: string;
  mcpToProviderAuth?: string;
  fields: AuthFieldSpec[];
  navigateHref?: string;
}

export interface ConnectionMethodSpec {
  id: string;
  platform: PlatformFamilyId;
  providerKey: 'meta' | 'tiktok' | 'tiktok_social' | 'tiktok_shop' | 'google';
  label: string;
  integrationType: IntegrationType;
  runtimeType: RuntimeType;
  defaultEndpoint?: string;
  canonicalEndpoints?: string[];
  mcpProfile?: 'meta_ads_official_mcp' | 'tiktok_business_official_mcp' | 'tiktok_social_official_mcp' | 'google_ads_official' | 'adport_mcp';
  discoveryTool?: string | null;
  summary: string;
  capabilities: string[];
  syncSupport: {
    directRead: boolean;
    manualSync: boolean;
    scheduledSync: boolean;
    webhook: boolean;
    reconnectBehavior: string;
  };
  authOptions: AuthProfileOption[];
}

export interface PlatformFamilySpec {
  id: PlatformFamilyId;
  label: string;
  shortLabel: string;
  badge: string;
  description: string;
}

export const PLATFORM_FAMILIES: PlatformFamilySpec[] = [
  {
    id: 'meta_ads',
    label: 'Meta Ads',
    shortLabel: 'Meta Ads',
    badge: 'Primary',
    description: 'Native Marketing API, Official Meta Ads MCP, Community/Hosted MCP, and CSV import.',
  },
  {
    id: 'tiktok_ads',
    label: 'TikTok Ads (Business)',
    shortLabel: 'TikTok Ads',
    badge: 'Primary',
    description: 'TikTok for Business API, Official Business MCP (30-day auth), and Community/Hosted MCP.',
  },
  {
    id: 'tiktok_social',
    label: 'TikTok Social / Organic',
    shortLabel: 'TikTok Social',
    badge: 'Organic',
    description: 'Separate audience from Business API: Official Social MCP (1-year auth) and Display API v2.',
  },
  {
    id: 'meta_social',
    label: 'Meta Pages & Instagram',
    shortLabel: 'Pages & IG',
    badge: 'Organic',
    description: 'Facebook Pages and Instagram Business read-only Graph insights and webhooks.',
  },
  {
    id: 'tiktok_shop',
    label: 'TikTok Shop',
    shortLabel: 'TikTok Shop',
    badge: 'Commerce',
    description: 'Partner API / SDK with signed requests (App Key, App Secret, Shop Cipher).',
  },
  {
    id: 'google_ads',
    label: 'Google Ads',
    shortLabel: 'Google Ads',
    badge: 'Available',
    description: 'Google Ads OAuth 2.0 and Official Google Ads MCP (Streamable HTTP).',
  },
];

export const CONNECTION_METHOD_CATALOG: ConnectionMethodSpec[] = [
  // ── META ADS ──────────────────────────────────────────────────────────────
  {
    id: 'meta_official_mcp',
    platform: 'meta_ads',
    providerKey: 'meta',
    label: 'Official Meta Ads MCP',
    integrationType: 'mcp',
    runtimeType: 'remote_http_mcp',
    defaultEndpoint: 'https://mcp.facebook.com/ads',
    canonicalEndpoints: ['https://mcp.facebook.com/ads'],
    mcpProfile: 'meta_ads_official_mcp',
    discoveryTool: 'ads_get_ad_accounts',
    summary: 'Connect directly to Meta’s Official Ads MCP server (https://mcp.facebook.com/ads) via OAuth, User Access Token, or Employee System User Token.',
    capabilities: ['Discover ad accounts', 'Read campaigns & ad entities', 'Read insights & opportunity score', 'Direct read'],
    syncSupport: {
      directRead: true,
      manualSync: true,
      scheduledSync: false,
      webhook: false,
      reconnectBehavior: 'Rotate token or re-authorize OAuth when expired',
    },
    authOptions: [
      {
        id: 'system_user_token',
        label: 'System User Token (Employee)',
        type: 'remote_mcp_system_user_token',
        handler: 'mcp_token_connect',
        summary: 'Use a Meta Business Manager System User Access Token (Employee role) with ads_mcp_management + ads_read.',
        tokenLifespan: 'Long-lived / non-expiring (managed in Business Manager)',
        requiredScopes: ['ads_mcp_management', 'ads_read'],
        clientToMcpAuth: 'Bearer System User Access Token sent to https://mcp.facebook.com/ads',
        mcpToProviderAuth: 'Managed server-side by Meta Official MCP using the authorized token audience',
        fields: [
          { name: 'label', label: 'Connection label', type: 'text', required: true, defaultValue: 'Meta Official MCP (System User)', placeholder: 'e.g. Meta Official MCP - Main BM' },
          { name: 'endpoint_url', label: 'MCP Server URL', type: 'url', required: true, defaultValue: 'https://mcp.facebook.com/ads' },
          { name: 'access_token', label: 'Employee System User Access Token', type: 'password', required: true, placeholder: 'EAA...', hint: 'Meta Business Settings → System Users (Employee role) → Generate token with ads_mcp_management & ads_read.' },
        ],
      },
      {
        id: 'user_access_token',
        label: 'User Access Token',
        type: 'remote_mcp_user_token',
        handler: 'mcp_token_connect',
        summary: 'Paste an already-authorized Meta User Access Token carrying ads_mcp_management + ads_read.',
        tokenLifespan: 'Up to 60 days (long-lived user token)',
        requiredScopes: ['ads_mcp_management', 'ads_read'],
        clientToMcpAuth: 'Bearer User Access Token sent to https://mcp.facebook.com/ads',
        mcpToProviderAuth: 'Managed server-side by Meta Official MCP',
        fields: [
          { name: 'label', label: 'Connection label', type: 'text', required: true, defaultValue: 'Meta Official MCP (User Token)' },
          { name: 'endpoint_url', label: 'MCP Server URL', type: 'url', required: true, defaultValue: 'https://mcp.facebook.com/ads' },
          { name: 'access_token', label: 'Meta User Access Token', type: 'password', required: true, placeholder: 'EAA...' },
        ],
      },
      {
        id: 'oauth_login',
        label: 'OAuth Login (Facebook Login for Business)',
        type: 'remote_mcp_oauth',
        handler: 'mcp_oauth_pkce',
        summary: 'Authorize via Facebook Login for Business OAuth 2.0 + S256 PKCE using your Meta App ID & App Secret.',
        tokenLifespan: '60-day long-lived OAuth token',
        requiredScopes: ['ads_mcp_management', 'ads_read'],
        clientToMcpAuth: 'OAuth 2.0 Bearer token issued for Meta Official MCP',
        mcpToProviderAuth: 'Managed server-side by Meta Official MCP',
        fields: [
          { name: 'label', label: 'Connection label', type: 'text', required: true, defaultValue: 'Meta Official MCP (OAuth)' },
          { name: 'endpoint_url', label: 'MCP Server URL', type: 'url', required: true, defaultValue: 'https://mcp.facebook.com/ads' },
          { name: 'client_id', label: 'Meta App ID (leave blank to use server META_APP_ID)', type: 'text', required: false, placeholder: '123456789012' },
          { name: 'client_secret', label: 'Meta App Secret (leave blank to use server META_APP_SECRET)', type: 'password', required: false },
        ],
      },
    ],
  },
  {
    id: 'meta_native_api',
    platform: 'meta_ads',
    providerKey: 'meta',
    label: 'Native Marketing API / SDK',
    integrationType: 'sdk_api',
    runtimeType: 'native_adapter',
    summary: 'Connect directly to Meta Graph Marketing API via Adport’s native Meta provider (discovers Ad Accounts & Pages, enables full reporting and sync).',
    capabilities: ['Discover ad accounts & Pages', 'Read campaigns, ad sets, ads', 'Daily performance', 'Direct Read & Sync'],
    syncSupport: {
      directRead: true,
      manualSync: true,
      scheduledSync: true,
      webhook: true,
      reconnectBehavior: 'Rotate token or re-authorize OAuth',
    },
    authOptions: [
      {
        id: 'system_user_token',
        label: 'System User Access Token',
        type: 'system_user_token',
        handler: 'direct_ads_token',
        summary: 'Recommended for internal use: paste a Business Manager System User Token to immediately discover and select ad accounts.',
        tokenLifespan: 'Non-expiring / Business Manager managed',
        requiredScopes: ['ads_read'],
        fields: [
          { name: 'access_token', label: 'Meta System User Access Token', type: 'password', required: true, placeholder: 'EAA...', hint: 'Business Settings → Users → System Users → Generate Token with ads_read.' },
          { name: 'app_id', label: 'Meta App ID (optional)', type: 'text', required: false },
          { name: 'app_secret', label: 'Meta App Secret (optional, for appsecret_proof)', type: 'password', required: false },
        ],
      },
      {
        id: 'user_access_token',
        label: 'User Access Token',
        type: 'user_access_token',
        handler: 'direct_ads_token',
        summary: 'Use an already-authorized Meta User Access Token without repeating OAuth.',
        tokenLifespan: 'Short-lived or 60-day long-lived',
        requiredScopes: ['ads_read'],
        fields: [
          { name: 'access_token', label: 'Meta User Access Token', type: 'password', required: true, placeholder: 'EAA...' },
          { name: 'app_id', label: 'Meta App ID (optional)', type: 'text', required: false },
          { name: 'app_secret', label: 'Meta App Secret (optional)', type: 'password', required: false },
        ],
      },
      {
        id: 'oauth_login',
        label: 'OAuth Login (Facebook Login for Business)',
        type: 'oauth_authorization_code',
        handler: 'adport_oauth',
        summary: 'One-click OAuth via server-configured META_APP_ID, META_APP_SECRET, and META_LOGIN_CONFIG_ID.',
        tokenLifespan: '60 days (long-lived exchange)',
        requiredScopes: ['ads_read', 'ads_management'],
        fields: [],
      },
    ],
  },
  {
    id: 'meta_community_mcp',
    platform: 'meta_ads',
    providerKey: 'meta',
    label: 'Self-hosted / Community Meta MCP',
    integrationType: 'mcp',
    runtimeType: 'local_http_mcp',
    summary: 'Connect to a locally hosted Meta MCP server over Streamable HTTP (e.g. local GoMarble / Get MCP Ads / Pipeboard self-hosted HTTP server).',
    capabilities: ['Tool discovery', 'Read-only tool invocation', 'Direct read'],
    syncSupport: {
      directRead: true,
      manualSync: false,
      scheduledSync: false,
      webhook: false,
      reconnectBehavior: 'Restart local MCP server or update bearer token',
    },
    authOptions: [
      {
        id: 'local_mcp_http_token',
        label: 'Local Streamable HTTP (optional Bearer token)',
        type: 'remote_mcp_token',
        handler: 'mcp_token_connect',
        summary: 'Connect to your local or internal Meta MCP HTTP endpoint. Provider Meta credentials stay inside the MCP server itself.',
        tokenLifespan: 'Managed by local MCP server process',
        requiredScopes: [],
        clientToMcpAuth: 'Optional Bearer token for local/internal HTTP transport (loopback HTTP or HTTPS)',
        mcpToProviderAuth: 'Configured inside the self-hosted MCP server runtime (separate from MarCom client auth)',
        fields: [
          { name: 'label', label: 'Connection label', type: 'text', required: true, defaultValue: 'Self-hosted Meta MCP' },
          { name: 'endpoint_url', label: 'Local / Internal MCP URL', type: 'url', required: true, placeholder: 'http://127.0.0.1:8080/mcp' },
          { name: 'access_token', label: 'Client-to-MCP Bearer Token (optional)', type: 'password', required: false, hint: 'Only if your local MCP server requires Authorization: Bearer.' },
        ],
      },
    ],
  },
  {
    id: 'meta_hosted_mcp',
    platform: 'meta_ads',
    providerKey: 'meta',
    label: 'Third-party Hosted MCP (Pipeboard / GoMarble)',
    integrationType: 'mcp',
    runtimeType: 'hosted_mcp',
    summary: 'Connect to an approved third-party hosted MCP gateway using your service API key or Bearer token (never sends raw Meta credentials).',
    capabilities: ['Tool discovery', 'Read-only account & campaign tools', 'Direct read'],
    syncSupport: {
      directRead: true,
      manualSync: false,
      scheduledSync: false,
      webhook: false,
      reconnectBehavior: 'Rotate hosted service API key or re-authenticate on hosted service',
    },
    authOptions: [
      {
        id: 'hosted_mcp_api_key',
        label: 'Hosted Service API Key / Bearer Token',
        type: 'hosted_mcp_api_key',
        handler: 'mcp_token_connect',
        summary: 'Authenticate MarCom OS to the third-party hosted MCP service. Meta account authorization is managed inside that service.',
        tokenLifespan: 'Managed by hosted MCP provider',
        requiredScopes: [],
        clientToMcpAuth: 'Service API Key / Bearer token for the hosted MCP gateway',
        mcpToProviderAuth: 'Managed by the third-party service (Pipeboard / Adspirer / GoMarble)',
        fields: [
          { name: 'label', label: 'Connection label', type: 'text', required: true, defaultValue: 'Hosted Meta MCP' },
          { name: 'endpoint_url', label: 'Hosted MCP HTTPS URL', type: 'url', required: true, placeholder: 'https://mcp.pipeboard.co/meta-ads-mcp' },
          { name: 'access_token', label: 'Hosted Service API Key / Token', type: 'password', required: true },
        ],
      },
    ],
  },
  {
    id: 'meta_report_import',
    platform: 'meta_ads',
    providerKey: 'meta',
    label: 'Ads Manager Report Import (CSV)',
    integrationType: 'file_import',
    runtimeType: 'file_upload',
    summary: 'Import exported Meta Ads Manager reports through MarCom’s CSV ingestion pipeline with replay deduplication.',
    capabilities: ['Historical report import', 'Reconciliation fallback'],
    syncSupport: {
      directRead: false,
      manualSync: true,
      scheduledSync: false,
      webhook: false,
      reconnectBehavior: 'Upload new export file anytime',
    },
    authOptions: [
      {
        id: 'csv_import',
        label: 'CSV Export File',
        type: 'file_import',
        handler: 'navigate',
        navigateHref: '/dashboard/marcom',
        summary: 'Use scripts/csv_import.py ads <file.csv> --commit or review imported CSV reports in MarCom Analytics.',
        tokenLifespan: 'No token required',
        requiredScopes: [],
        fields: [],
      },
    ],
  },

  // ── TIKTOK ADS (BUSINESS) ─────────────────────────────────────────────────
  {
    id: 'tiktok_business_official_mcp',
    platform: 'tiktok_ads',
    providerKey: 'tiktok',
    label: 'Official TikTok Business MCP',
    integrationType: 'mcp',
    runtimeType: 'remote_http_mcp',
    defaultEndpoint: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer',
    canonicalEndpoints: [
      'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer',
      'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-flat',
    ],
    mcpProfile: 'tiktok_business_official_mcp',
    discoveryTool: 'advertiser_info_get',
    summary: 'Connect to TikTok for Business Official MCP (30-day authorization lifespan, scope mcp:tt4b) via OAuth + S256 PKCE (DCR) or MCP API Access Token.',
    capabilities: ['Discover advertisers', 'Read campaigns, ad groups, ads', 'Integrated reporting', 'Direct read'],
    syncSupport: {
      directRead: true,
      manualSync: true,
      scheduledSync: false,
      webhook: false,
      reconnectBehavior: 'Refresh/re-authorize every 30 days',
    },
    authOptions: [
      {
        id: 'oauth_pkce_dcr',
        label: 'OAuth 2.0 + PKCE (Dynamic Client Registration)',
        type: 'oauth_pkce_dcr',
        handler: 'mcp_oauth_pkce',
        summary: 'Automatically registers an OAuth client via TikTok DCR (or uses your Client ID), signs in with S256 PKCE, and stores encrypted tokens.',
        tokenLifespan: '30 days (TikTok Business MCP policy)',
        requiredScopes: ['mcp:tt4b'],
        clientToMcpAuth: 'OAuth 2.0 Bearer token issued by TikTok Business MCP (scope mcp:tt4b)',
        mcpToProviderAuth: 'Managed server-side by TikTok Business MCP',
        fields: [
          { name: 'label', label: 'Connection label', type: 'text', required: true, defaultValue: 'TikTok Business Official MCP (OAuth)' },
          {
            name: 'endpoint_url',
            label: 'Official TikTok Business MCP Server',
            type: 'select',
            required: true,
            defaultValue: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer',
            options: [
              { value: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer', label: 'Layered server (tt-ads-mcp-layer)' },
              { value: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-flat', label: 'Flat server (tt-ads-mcp-flat)' },
            ],
          },
          { name: 'client_id', label: 'Pre-registered Client ID (optional — leave blank for automatic DCR)', type: 'text', required: false },
        ],
      },
      {
        id: 'mcp_api_token',
        label: 'MCP API Access Token',
        type: 'remote_mcp_token',
        handler: 'mcp_token_connect',
        summary: 'Paste an authorized TikTok Business MCP Bearer Access Token directly (do not reuse a Display API or Shop token).',
        tokenLifespan: '30 days',
        requiredScopes: ['mcp:tt4b'],
        clientToMcpAuth: 'Bearer Access Token for TikTok Business MCP audience',
        mcpToProviderAuth: 'Managed server-side by TikTok Business MCP',
        fields: [
          { name: 'label', label: 'Connection label', type: 'text', required: true, defaultValue: 'TikTok Business Official MCP (Token)' },
          {
            name: 'endpoint_url',
            label: 'Official TikTok Business MCP Server',
            type: 'select',
            required: true,
            defaultValue: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer',
            options: [
              { value: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-layer', label: 'Layered server (tt-ads-mcp-layer)' },
              { value: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-flat', label: 'Flat server (tt-ads-mcp-flat)' },
            ],
          },
          { name: 'access_token', label: 'TikTok Business MCP Access Token', type: 'password', required: true },
        ],
      },
    ],
  },
  {
    id: 'tiktok_native_api',
    platform: 'tiktok_ads',
    providerKey: 'tiktok',
    label: 'Native Business API / SDK',
    integrationType: 'sdk_api',
    runtimeType: 'native_adapter',
    summary: 'Connect directly to TikTok for Business Marketing API via Adport’s native TikTok provider.',
    capabilities: ['Discover advertisers', 'Read campaigns, ad groups, ads', 'Daily metrics & monetary conversion value', 'Direct Read & Sync'],
    syncSupport: {
      directRead: true,
      manualSync: true,
      scheduledSync: true,
      webhook: false,
      reconnectBehavior: 'Rotate access token or re-authorize Business OAuth',
    },
    authOptions: [
      {
        id: 'direct_api_token',
        label: 'Direct Business API Access Token',
        type: 'direct_api_token',
        handler: 'direct_ads_token',
        summary: 'Paste your TikTok Business API Access Token with your Business App ID & App Secret to discover and select advertisers immediately.',
        tokenLifespan: 'Long-lived Business API token',
        requiredScopes: [],
        fields: [
          { name: 'access_token', label: 'TikTok Business Access Token', type: 'password', required: true },
          { name: 'app_id', label: 'TikTok App ID', type: 'text', required: true, placeholder: '7000000000123' },
          { name: 'secret', label: 'TikTok App Secret', type: 'password', required: true },
          { name: 'sandbox', label: 'Use TikTok Sandbox API', type: 'checkbox', required: false },
        ],
      },
      {
        id: 'oauth_login',
        label: 'OAuth Login (TikTok for Business)',
        type: 'oauth_authorization_code',
        handler: 'adport_oauth',
        summary: 'One-click OAuth via server-configured TIKTOK_APP_ID and TIKTOK_APP_SECRET.',
        tokenLifespan: 'Business OAuth grant',
        requiredScopes: [],
        fields: [],
      },
    ],
  },
  {
    id: 'tiktok_community_mcp',
    platform: 'tiktok_ads',
    providerKey: 'tiktok',
    label: 'Self-hosted / Community TikTok MCP',
    integrationType: 'mcp',
    runtimeType: 'local_http_mcp',
    summary: 'Connect to a self-hosted TikTok Ads MCP server over Streamable HTTP.',
    capabilities: ['Tool discovery', 'Read-only tool invocation', 'Direct read'],
    syncSupport: {
      directRead: true,
      manualSync: false,
      scheduledSync: false,
      webhook: false,
      reconnectBehavior: 'Restart local MCP server or rotate bearer token',
    },
    authOptions: [
      {
        id: 'local_mcp_http_token',
        label: 'Local Streamable HTTP (optional Bearer token)',
        type: 'remote_mcp_token',
        handler: 'mcp_token_connect',
        summary: 'Connect to your local or internal TikTok MCP HTTP server. TikTok API credentials stay in the local server.',
        tokenLifespan: 'Managed by local MCP server',
        requiredScopes: [],
        clientToMcpAuth: 'Optional Bearer token for local/internal HTTP transport',
        mcpToProviderAuth: 'Configured inside the self-hosted MCP server runtime',
        fields: [
          { name: 'label', label: 'Connection label', type: 'text', required: true, defaultValue: 'Self-hosted TikTok MCP' },
          { name: 'endpoint_url', label: 'Local / Internal MCP URL', type: 'url', required: true, placeholder: 'http://127.0.0.1:8081/mcp' },
          { name: 'access_token', label: 'Client-to-MCP Bearer Token (optional)', type: 'password', required: false },
        ],
      },
    ],
  },
  {
    id: 'tiktok_hosted_mcp',
    platform: 'tiktok_ads',
    providerKey: 'tiktok',
    label: 'Third-party Hosted TikTok MCP',
    integrationType: 'mcp',
    runtimeType: 'hosted_mcp',
    summary: 'Connect to an approved hosted MCP gateway using service-specific credentials.',
    capabilities: ['Tool discovery', 'Read-only reporting tools', 'Direct read'],
    syncSupport: {
      directRead: true,
      manualSync: false,
      scheduledSync: false,
      webhook: false,
      reconnectBehavior: 'Rotate hosted service key',
    },
    authOptions: [
      {
        id: 'hosted_mcp_api_key',
        label: 'Hosted Service API Key / Bearer Token',
        type: 'hosted_mcp_api_key',
        handler: 'mcp_token_connect',
        summary: 'Authenticate MarCom OS to the third-party hosted MCP gateway.',
        tokenLifespan: 'Managed by hosted service',
        requiredScopes: [],
        clientToMcpAuth: 'Service API Key / Bearer token',
        mcpToProviderAuth: 'Managed by hosted MCP provider',
        fields: [
          { name: 'label', label: 'Connection label', type: 'text', required: true, defaultValue: 'Hosted TikTok MCP' },
          { name: 'endpoint_url', label: 'Hosted MCP HTTPS URL', type: 'url', required: true, placeholder: 'https://...' },
          { name: 'access_token', label: 'Hosted Service API Key / Token', type: 'password', required: true },
        ],
      },
    ],
  },

  // ── TIKTOK SOCIAL / ORGANIC ───────────────────────────────────────────────
  {
    id: 'tiktok_social_official_mcp',
    platform: 'tiktok_social',
    providerKey: 'tiktok_social',
    label: 'Official TikTok Social MCP',
    integrationType: 'mcp',
    runtimeType: 'remote_http_mcp',
    defaultEndpoint: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social',
    canonicalEndpoints: ['https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social'],
    mcpProfile: 'tiktok_social_official_mcp',
    discoveryTool: 'account_user_get',
    summary: 'Official organic social read-only MCP (1-year authorization lifespan, completely separate token audience from TikTok Business Ads).',
    capabilities: ['Creator profile & insights', 'Organic post & comment reads', 'Direct read'],
    syncSupport: {
      directRead: true,
      manualSync: false,
      scheduledSync: false,
      webhook: false,
      reconnectBehavior: 'Re-authorize annually (1-year lifespan)',
    },
    authOptions: [
      {
        id: 'oauth_pkce_dcr',
        label: 'OAuth 2.0 + PKCE (Dynamic Client Registration)',
        type: 'oauth_pkce_dcr',
        handler: 'mcp_oauth_pkce',
        summary: 'Sign in via TikTok Social MCP OAuth 2.0 + S256 PKCE with automatic DCR.',
        tokenLifespan: '1 year (TikTok Social MCP policy)',
        requiredScopes: [],
        clientToMcpAuth: 'OAuth 2.0 Bearer token issued for TikTok Social MCP',
        mcpToProviderAuth: 'Managed server-side by TikTok Social MCP',
        fields: [
          { name: 'label', label: 'Connection label', type: 'text', required: true, defaultValue: 'TikTok Social Official MCP (OAuth)' },
          { name: 'endpoint_url', label: 'MCP Server URL', type: 'url', required: true, defaultValue: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social' },
          { name: 'client_id', label: 'Pre-registered Client ID (optional — leave blank for automatic DCR)', type: 'text', required: false },
        ],
      },
      {
        id: 'mcp_api_token',
        label: 'Social MCP Access Token',
        type: 'remote_mcp_token',
        handler: 'mcp_token_connect',
        summary: 'Paste an authorized TikTok Social MCP Bearer token directly (separate from TikTok Ads Business token).',
        tokenLifespan: '1 year',
        requiredScopes: [],
        clientToMcpAuth: 'Bearer token for TikTok Social MCP',
        mcpToProviderAuth: 'Managed server-side by TikTok Social MCP',
        fields: [
          { name: 'label', label: 'Connection label', type: 'text', required: true, defaultValue: 'TikTok Social Official MCP (Token)' },
          { name: 'endpoint_url', label: 'MCP Server URL', type: 'url', required: true, defaultValue: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social' },
          { name: 'access_token', label: 'TikTok Social MCP Access Token', type: 'password', required: true },
        ],
      },
    ],
  },
  {
    id: 'tiktok_display_api',
    platform: 'tiktok_social',
    providerKey: 'tiktok_social',
    label: 'TikTok Display API v2',
    integrationType: 'sdk_api',
    runtimeType: 'native_adapter',
    summary: 'Organic profile, video analytics, and TikTok-Signature webhooks.',
    capabilities: ['Profile & stats', 'Video catalog & metrics', 'Signed webhook verification'],
    syncSupport: {
      directRead: true,
      manualSync: false,
      scheduledSync: false,
      webhook: true,
      reconnectBehavior: 'Refresh OAuth token via S256 PKCE',
    },
    authOptions: [
      {
        id: 'display_api_view',
        label: 'Open Social Analytics & Readiness',
        type: 'oauth_pkce_dcr',
        handler: 'navigate',
        navigateHref: '/dashboard/marcom/social',
        summary: 'View TikTok Social Display API readiness, scopes, and fixture preview.',
        tokenLifespan: 'Refreshable OAuth grant',
        requiredScopes: ['user.info.basic', 'user.info.stats', 'video.list'],
        fields: [],
      },
    ],
  },

  // ── META PAGES & INSTAGRAM ────────────────────────────────────────────────
  {
    id: 'meta_social_graph',
    platform: 'meta_social',
    providerKey: 'meta',
    label: 'Facebook Pages & Instagram Graph API',
    integrationType: 'sdk_api',
    runtimeType: 'native_adapter',
    summary: 'Organic Page followers, post engagement, Instagram Business media insights, and X-Hub-Signature-256 webhooks.',
    capabilities: ['Page discovery', 'Instagram Business insights', 'Signed webhooks'],
    syncSupport: {
      directRead: true,
      manualSync: false,
      scheduledSync: false,
      webhook: true,
      reconnectBehavior: 'Rotate Page/System User token',
    },
    authOptions: [
      {
        id: 'social_analytics_view',
        label: 'Open Social Analytics & Readiness',
        type: 'user_access_token',
        handler: 'navigate',
        navigateHref: '/dashboard/marcom/social',
        summary: 'Inspect Facebook Pages & Instagram Business scopes, webhooks, and fixture preview.',
        tokenLifespan: 'Page / System User token',
        requiredScopes: ['pages_show_list', 'pages_read_engagement', 'instagram_basic', 'instagram_manage_insights'],
        fields: [],
      },
    ],
  },

  // ── TIKTOK SHOP ───────────────────────────────────────────────────────────
  {
    id: 'tiktok_shop_partner_api',
    platform: 'tiktok_shop',
    providerKey: 'tiktok_shop',
    label: 'TikTok Shop Partner API / SDK',
    integrationType: 'sdk_api',
    runtimeType: 'native_adapter',
    summary: 'Signed seller requests (App Key, App Secret, Access Token, Shop Cipher) strictly isolated from TikTok Ads and TikTok Social.',
    capabilities: ['Shop discovery', 'Orders & refunds', 'Product catalog', 'Worker sync'],
    syncSupport: {
      directRead: true,
      manualSync: true,
      scheduledSync: true,
      webhook: false,
      reconnectBehavior: 'Rotate seller refresh token in server vault',
    },
    authOptions: [
      {
        id: 'signed_api_request',
        label: 'Signed Partner Credentials (Server Vault)',
        type: 'signed_api_request',
        handler: 'navigate',
        navigateHref: '/dashboard/marcom/commerce',
        summary: 'Configured via MARCOM_PILOT_PROFILES (appKey, appSecret, accessToken, shopCipher).',
        tokenLifespan: 'Seller token + refresh rotation',
        requiredScopes: [],
        fields: [],
      },
    ],
  },

  // ── GOOGLE ADS ────────────────────────────────────────────────────────────
  {
    id: 'google_ads_official_mcp',
    platform: 'google_ads',
    providerKey: 'google',
    label: 'Official Google Ads MCP',
    integrationType: 'mcp',
    runtimeType: 'local_http_mcp',
    mcpProfile: 'google_ads_official',
    discoveryTool: 'customers_list_accessible_customers',
    summary: 'Connect to the pinned official googleads/google-ads-mcp server (v0.0.6, Apache-2.0) running over Streamable HTTP.',
    capabilities: ['List accessible customers', 'GAQL search read', 'Direct read'],
    syncSupport: {
      directRead: true,
      manualSync: false,
      scheduledSync: false,
      webhook: false,
      reconnectBehavior: 'Refresh Google ADC / OAuth credentials on MCP host',
    },
    authOptions: [
      {
        id: 'local_mcp_http_token',
        label: 'Streamable HTTP Bearer Token',
        type: 'remote_mcp_token',
        handler: 'mcp_token_connect',
        summary: 'Connect to your self-hosted Official Google Ads MCP HTTP server.',
        tokenLifespan: 'Managed by Google Ads MCP server host',
        requiredScopes: [],
        clientToMcpAuth: 'Optional Bearer token for HTTP transport',
        mcpToProviderAuth: 'Google Ads OAuth / ADC + Developer Token on the MCP server host',
        fields: [
          { name: 'label', label: 'Connection label', type: 'text', required: true, defaultValue: 'Google Ads Official MCP' },
          { name: 'endpoint_url', label: 'Google Ads MCP HTTP URL', type: 'url', required: true, placeholder: 'http://127.0.0.1:8090/mcp' },
          { name: 'access_token', label: 'Client-to-MCP Bearer Token (optional)', type: 'password', required: false },
        ],
      },
    ],
  },
  {
    id: 'google_native_oauth',
    platform: 'google_ads',
    providerKey: 'google',
    label: 'Native Google Ads OAuth 2.0',
    integrationType: 'sdk_api',
    runtimeType: 'native_adapter',
    summary: 'Connect Google Ads via Adport’s native OAuth 2.0 flow (requires GOOGLE_ADS_CLIENT_ID & GOOGLE_ADS_CLIENT_SECRET).',
    capabilities: ['Discover customer accounts', 'Campaign & daily reporting', 'Direct Read & Sync'],
    syncSupport: {
      directRead: true,
      manualSync: true,
      scheduledSync: true,
      webhook: false,
      reconnectBehavior: 'Automatic refresh token rotation',
    },
    authOptions: [
      {
        id: 'oauth_login',
        label: 'Google OAuth 2.0',
        type: 'oauth_authorization_code',
        handler: 'adport_oauth',
        summary: 'Sign in with Google Ads OAuth 2.0 when configured on the server.',
        tokenLifespan: 'Refresh token',
        requiredScopes: ['https://www.googleapis.com/auth/adwords'],
        fields: [],
      },
    ],
  },
];

export function findConnectionMethod(methodId: string): ConnectionMethodSpec | undefined {
  return CONNECTION_METHOD_CATALOG.find(item => item.id === methodId);
}

export function findAuthOption(methodId: string, authOptionId: string): {
  method: ConnectionMethodSpec;
  authOption: AuthProfileOption;
} | null {
  const method = findConnectionMethod(methodId);
  if (!method) return null;
  const authOption = method.authOptions.find(opt => opt.id === authOptionId);
  if (!authOption) return null;
  return { method, authOption };
}
