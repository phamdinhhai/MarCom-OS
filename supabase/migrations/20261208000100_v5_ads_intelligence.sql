begin;

-- Migration 20261208000100: V5.0 Meta & TikTok Ads Intelligence canonical hierarchy,
-- full-level daily facts (account/campaign/adset/ad), separate breakdowns, and saved reports.
-- Strictly additive: preserves all existing V4.x tables, views, RLS policies, and live rows.

-- 1. Unified Ad Entities table (Account -> Campaign -> Ad Set/Ad Group -> Ad -> Creative)
create table if not exists public.ad_entities (
  tenant_id uuid not null references public.organizations(id),
  connection_id uuid not null,
  provider text not null check (provider in ('meta', 'tiktok', 'google')),
  account_id text not null check (length(account_id) between 1 and 128),
  entity_level text not null check (entity_level in ('account', 'campaign', 'adset', 'ad', 'creative')),
  entity_id text not null check (length(entity_id) between 1 and 160),
  name text check (length(name) <= 1024),
  status text check (length(status) <= 128),
  effective_status text check (length(effective_status) <= 128),
  parent_campaign_id text check (length(parent_campaign_id) <= 160),
  parent_campaign_name text check (length(parent_campaign_name) <= 1024),
  parent_adset_id text check (length(parent_adset_id) <= 160),
  parent_adset_name text check (length(parent_adset_name) <= 1024),
  creative_id text check (length(creative_id) <= 160),
  objective text check (length(objective) <= 160),
  buying_type text check (length(buying_type) <= 128),
  budget_type text check (length(budget_type) <= 64),
  daily_budget numeric check (daily_budget is null or daily_budget >= 0),
  lifetime_budget numeric check (lifetime_budget is null or lifetime_budget >= 0),
  optimization_goal text check (length(optimization_goal) <= 160),
  bid_strategy text check (length(bid_strategy) <= 160),
  ad_format text check (length(ad_format) <= 128),
  creative_title text check (length(creative_title) <= 1024),
  creative_body text check (length(creative_body) <= 4000),
  creative_cta text check (length(creative_cta) <= 160),
  thumbnail_url text check (length(thumbnail_url) <= 2048),
  landing_page_url text check (length(landing_page_url) <= 2048),
  video_duration_sec numeric check (video_duration_sec is null or video_duration_sec >= 0),
  currency text not null default 'VND' check (currency ~ '^[A-Z]{3}$'),
  source_timezone text not null default 'Asia/Ho_Chi_Minh',
  metadata jsonb not null default '{}'::jsonb,
  source_type text not null check (source_type in ('provider_fixture', 'live')),
  synced_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, provider, account_id, entity_level, entity_id, source_type),
  foreign key (tenant_id, connection_id) references public.platform_connections (tenant_id, id)
);

create index if not exists ad_entities_lookup_idx
  on public.ad_entities (tenant_id, source_type, entity_level, provider, account_id);
create index if not exists ad_entities_parent_idx
  on public.ad_entities (tenant_id, provider, account_id, parent_campaign_id, parent_adset_id);

alter table public.ad_entities enable row level security;
drop policy if exists ad_entities_members on public.ad_entities;
create policy ad_entities_members on public.ad_entities for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.ad_entities from public, anon, authenticated, service_role;
grant select on public.ad_entities to authenticated;

-- 2. Unified Daily Fact table at all 4 reporting levels (account / campaign / adset / ad)
-- Core metrics indexed as typed columns; extended/platform-specific metrics in extra_metrics jsonb.
create table if not exists public.ad_fact_daily (
  tenant_id uuid not null references public.organizations(id),
  connection_id uuid not null,
  provider text not null check (provider in ('meta', 'tiktok', 'google')),
  account_id text not null check (length(account_id) between 1 and 128),
  entity_level text not null check (entity_level in ('account', 'campaign', 'adset', 'ad')),
  entity_id text not null check (length(entity_id) between 1 and 160),
  source_date date not null,
  source_timezone text not null default 'Asia/Ho_Chi_Minh',
  currency text not null default 'VND' check (currency ~ '^[A-Z]{3}$'),
  attribution_window text check (length(attribution_window) <= 64),
  spend numeric check (spend is null or spend >= 0),
  impressions bigint check (impressions is null or impressions >= 0),
  reach bigint check (reach is null or reach >= 0),
  frequency numeric check (frequency is null or frequency >= 0),
  clicks bigint check (clicks is null or clicks >= 0),
  link_clicks bigint check (link_clicks is null or link_clicks >= 0),
  outbound_clicks bigint check (outbound_clicks is null or outbound_clicks >= 0),
  landing_page_views bigint check (landing_page_views is null or landing_page_views >= 0),
  conversions numeric check (conversions is null or conversions >= 0),
  conversion_value numeric check (conversion_value is null or conversion_value >= 0),
  leads numeric check (leads is null or leads >= 0),
  purchases numeric check (purchases is null or purchases >= 0),
  video_views bigint check (video_views is null or video_views >= 0),
  thruplay bigint check (thruplay is null or thruplay >= 0),
  engagements bigint check (engagements is null or engagements >= 0),
  messages_started numeric check (messages_started is null or messages_started >= 0),
  extra_metrics jsonb not null default '{}'::jsonb,
  source_type text not null check (source_type in ('provider_fixture', 'live')),
  ingested_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, provider, account_id, entity_level, entity_id, source_date, source_type),
  foreign key (tenant_id, connection_id) references public.platform_connections (tenant_id, id)
);

create index if not exists ad_fact_daily_query_idx
  on public.ad_fact_daily (tenant_id, source_type, entity_level, source_date desc, provider, account_id);
create index if not exists ad_fact_daily_entity_idx
  on public.ad_fact_daily (tenant_id, provider, account_id, entity_level, entity_id, source_date desc);

alter table public.ad_fact_daily enable row level security;
drop policy if exists ad_fact_daily_members on public.ad_fact_daily;
create policy ad_fact_daily_members on public.ad_fact_daily for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.ad_fact_daily from public, anon, authenticated, service_role;
grant select on public.ad_fact_daily to authenticated;

-- 3. Separate Breakdown Daily Facts (never mixed into standard totals)
create table if not exists public.ad_breakdown_daily (
  tenant_id uuid not null references public.organizations(id),
  connection_id uuid not null,
  provider text not null check (provider in ('meta', 'tiktok', 'google')),
  account_id text not null check (length(account_id) between 1 and 128),
  entity_level text not null check (entity_level in ('account', 'campaign', 'adset', 'ad')),
  entity_id text not null check (length(entity_id) between 1 and 160),
  source_date date not null,
  breakdown_type text not null check (breakdown_type in ('age', 'gender', 'country', 'placement', 'device')),
  breakdown_value text not null check (length(breakdown_value) between 1 and 160),
  source_timezone text not null default 'Asia/Ho_Chi_Minh',
  currency text not null default 'VND' check (currency ~ '^[A-Z]{3}$'),
  spend numeric check (spend is null or spend >= 0),
  impressions bigint check (impressions is null or impressions >= 0),
  reach bigint check (reach is null or reach >= 0),
  clicks bigint check (clicks is null or clicks >= 0),
  conversions numeric check (conversions is null or conversions >= 0),
  conversion_value numeric check (conversion_value is null or conversion_value >= 0),
  extra_metrics jsonb not null default '{}'::jsonb,
  source_type text not null check (source_type in ('provider_fixture', 'live')),
  ingested_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, provider, account_id, entity_level, entity_id, source_date, breakdown_type, breakdown_value, source_type),
  foreign key (tenant_id, connection_id) references public.platform_connections (tenant_id, id)
);

create index if not exists ad_breakdown_daily_query_idx
  on public.ad_breakdown_daily (tenant_id, source_type, breakdown_type, source_date desc, provider, account_id);

alter table public.ad_breakdown_daily enable row level security;
drop policy if exists ad_breakdown_daily_members on public.ad_breakdown_daily;
create policy ad_breakdown_daily_members on public.ad_breakdown_daily for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.ad_breakdown_daily from public, anon, authenticated, service_role;
grant select on public.ad_breakdown_daily to authenticated;

-- 4. Saved Reports & Custom Column Presets
create table if not exists public.saved_reports (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.organizations(id),
  report_kind text not null default 'report' check (report_kind in ('report', 'column_preset')),
  name text not null check (length(btrim(name)) between 1 and 200),
  description text check (length(description) <= 1000),
  config jsonb not null default '{}'::jsonb,
  created_by uuid,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);

create index if not exists saved_reports_lookup_idx
  on public.saved_reports (tenant_id, report_kind, updated_at desc);

alter table public.saved_reports enable row level security;
drop policy if exists saved_reports_members on public.saved_reports;
create policy saved_reports_members on public.saved_reports for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.saved_reports from public, anon, authenticated, service_role;
grant select on public.saved_reports to authenticated;

-- 5. Security-invoker Reporting Views
create or replace view public.v_ad_entities with (security_invoker = true) as
select tenant_id, connection_id, provider, account_id, entity_level, entity_id,
  name, status, effective_status, parent_campaign_id, parent_campaign_name,
  parent_adset_id, parent_adset_name, creative_id, objective, buying_type,
  budget_type, daily_budget, lifetime_budget, optimization_goal, bid_strategy,
  ad_format, creative_title, creative_body, creative_cta, thumbnail_url,
  landing_page_url, video_duration_sec, currency, source_timezone,
  metadata, source_type, synced_at
from public.ad_entities;

create or replace view public.v_ad_fact_daily with (security_invoker = true) as
select tenant_id, connection_id, provider, account_id, entity_level, entity_id,
  source_date as report_date, source_timezone, currency, attribution_window,
  spend, impressions, reach, frequency, clicks, link_clicks, outbound_clicks,
  landing_page_views, conversions, conversion_value, leads, purchases,
  video_views, thruplay, engagements, messages_started, extra_metrics,
  source_type, ingested_at
from public.ad_fact_daily;

create or replace view public.v_ad_breakdown_daily with (security_invoker = true) as
select tenant_id, connection_id, provider, account_id, entity_level, entity_id,
  source_date as report_date, breakdown_type, breakdown_value, source_timezone,
  currency, spend, impressions, reach, clicks, conversions, conversion_value,
  extra_metrics, source_type, ingested_at
from public.ad_breakdown_daily;

create or replace view public.v_saved_reports with (security_invoker = true) as
select id, tenant_id, report_kind, name, description, config, created_at, updated_at
from public.saved_reports;

revoke all on public.v_ad_entities, public.v_ad_fact_daily, public.v_ad_breakdown_daily, public.v_saved_reports
  from public, anon, authenticated, service_role;
grant select on public.v_ad_entities, public.v_ad_fact_daily, public.v_ad_breakdown_daily, public.v_saved_reports
  to authenticated;

-- 6. Atomic V5.0 Ads Sync Ingestion RPC (operator/admin only, idempotent upserts)
create or replace function public.ingest_v5_ads_sync(
  p_tenant_id uuid,
  p_connection_id uuid,
  p_provider text,
  p_auth_ref text,
  p_window_start date,
  p_window_end date,
  p_idempotency_key text,
  p_entities jsonb default '[]'::jsonb,
  p_fact_daily jsonb default '[]'::jsonb,
  p_breakdown_daily jsonb default '[]'::jsonb,
  p_metrics jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_uid uuid;
  v_now timestamptz := clock_timestamp();
  v_entities_changed integer := 0;
  v_facts_changed integer := 0;
  v_breakdowns_changed integer := 0;
  v_job_id uuid;
begin
  v_uid := marcom_private.session_user_id();
  if v_uid is null or not exists (
    select 1 from public.memberships m
    where m.tenant_id = p_tenant_id and m.user_id = v_uid
      and m.status = 'active' and m.role in ('admin', 'operator')
  ) then
    raise exception 'Operator or admin access required for V5 ads sync ingestion' using errcode = '42501';
  end if;

  if p_provider not in ('meta', 'tiktok') then
    raise exception 'V5 Ads Intelligence supports only meta and tiktok providers: %', p_provider using errcode = '22023';
  end if;
  if p_window_start is null or p_window_end is null or p_window_start > p_window_end then
    raise exception 'Invalid V5 sync window' using errcode = '22023';
  end if;

  insert into public.platform_connections (id, tenant_id, provider, auth_ref, status, revoked_at)
  values (
    p_connection_id,
    p_tenant_id,
    p_provider,
    left(coalesce(nullif(btrim(p_auth_ref), ''), 'vault:mcp:' || p_connection_id::text), 256),
    'active',
    null
  )
  on conflict (id) do update set
    status = 'active',
    revoked_at = null,
    auth_ref = excluded.auth_ref
  where public.platform_connections.tenant_id = p_tenant_id
    and public.platform_connections.provider = p_provider;

  -- Upsert entities (account, campaign, adset, ad, creative)
  insert into public.ad_entities as e (
    tenant_id, connection_id, provider, account_id, entity_level, entity_id,
    name, status, effective_status, parent_campaign_id, parent_campaign_name,
    parent_adset_id, parent_adset_name, creative_id, objective, buying_type,
    budget_type, daily_budget, lifetime_budget, optimization_goal, bid_strategy,
    ad_format, creative_title, creative_body, creative_cta, thumbnail_url,
    landing_page_url, video_duration_sec, currency, source_timezone,
    metadata, source_type, synced_at
  )
  select
    p_tenant_id, p_connection_id, p_provider, btrim(x.account_id), x.entity_level, btrim(x.entity_id),
    left(nullif(btrim(x.name), ''), 1024),
    left(nullif(btrim(x.status), ''), 128),
    left(nullif(btrim(x.effective_status), ''), 128),
    left(nullif(btrim(x.parent_campaign_id), ''), 160),
    left(nullif(btrim(x.parent_campaign_name), ''), 1024),
    left(nullif(btrim(x.parent_adset_id), ''), 160),
    left(nullif(btrim(x.parent_adset_name), ''), 1024),
    left(nullif(btrim(x.creative_id), ''), 160),
    left(nullif(btrim(x.objective), ''), 160),
    left(nullif(btrim(x.buying_type), ''), 128),
    left(nullif(btrim(x.budget_type), ''), 64),
    x.daily_budget,
    x.lifetime_budget,
    left(nullif(btrim(x.optimization_goal), ''), 160),
    left(nullif(btrim(x.bid_strategy), ''), 160),
    left(nullif(btrim(x.ad_format), ''), 128),
    left(nullif(btrim(x.creative_title), ''), 1024),
    left(nullif(btrim(x.creative_body), ''), 4000),
    left(nullif(btrim(x.creative_cta), ''), 160),
    left(nullif(btrim(x.thumbnail_url), ''), 2048),
    left(nullif(btrim(x.landing_page_url), ''), 2048),
    x.video_duration_sec,
    case when x.currency ~ '^[A-Z]{3}$' then x.currency else 'VND' end,
    case when exists (select 1 from pg_catalog.pg_timezone_names z where z.name = x.source_timezone)
      then x.source_timezone else 'Asia/Ho_Chi_Minh' end,
    coalesce(x.metadata, '{}'::jsonb),
    'live',
    v_now
  from jsonb_to_recordset(coalesce(p_entities, '[]'::jsonb)) as x(
    account_id text, entity_level text, entity_id text, name text, status text, effective_status text,
    parent_campaign_id text, parent_campaign_name text, parent_adset_id text, parent_adset_name text,
    creative_id text, objective text, buying_type text, budget_type text, daily_budget numeric,
    lifetime_budget numeric, optimization_goal text, bid_strategy text, ad_format text,
    creative_title text, creative_body text, creative_cta text, thumbnail_url text,
    landing_page_url text, video_duration_sec numeric, currency text, source_timezone text,
    metadata jsonb
  )
  where nullif(btrim(x.account_id), '') is not null
    and nullif(btrim(x.entity_id), '') is not null
    and x.entity_level in ('account', 'campaign', 'adset', 'ad', 'creative')
  on conflict (tenant_id, provider, account_id, entity_level, entity_id, source_type) do update set
    connection_id = excluded.connection_id,
    name = coalesce(excluded.name, e.name),
    status = coalesce(excluded.status, e.status),
    effective_status = coalesce(excluded.effective_status, e.effective_status),
    parent_campaign_id = coalesce(excluded.parent_campaign_id, e.parent_campaign_id),
    parent_campaign_name = coalesce(excluded.parent_campaign_name, e.parent_campaign_name),
    parent_adset_id = coalesce(excluded.parent_adset_id, e.parent_adset_id),
    parent_adset_name = coalesce(excluded.parent_adset_name, e.parent_adset_name),
    creative_id = coalesce(excluded.creative_id, e.creative_id),
    objective = coalesce(excluded.objective, e.objective),
    buying_type = coalesce(excluded.buying_type, e.buying_type),
    budget_type = coalesce(excluded.budget_type, e.budget_type),
    daily_budget = coalesce(excluded.daily_budget, e.daily_budget),
    lifetime_budget = coalesce(excluded.lifetime_budget, e.lifetime_budget),
    optimization_goal = coalesce(excluded.optimization_goal, e.optimization_goal),
    bid_strategy = coalesce(excluded.bid_strategy, e.bid_strategy),
    ad_format = coalesce(excluded.ad_format, e.ad_format),
    creative_title = coalesce(excluded.creative_title, e.creative_title),
    creative_body = coalesce(excluded.creative_body, e.creative_body),
    creative_cta = coalesce(excluded.creative_cta, e.creative_cta),
    thumbnail_url = coalesce(excluded.thumbnail_url, e.thumbnail_url),
    landing_page_url = coalesce(excluded.landing_page_url, e.landing_page_url),
    video_duration_sec = coalesce(excluded.video_duration_sec, e.video_duration_sec),
    currency = excluded.currency,
    source_timezone = excluded.source_timezone,
    metadata = e.metadata || excluded.metadata,
    synced_at = v_now;
  get diagnostics v_entities_changed = row_count;

  -- Upsert daily facts at account/campaign/adset/ad levels
  insert into public.ad_fact_daily as f (
    tenant_id, connection_id, provider, account_id, entity_level, entity_id, source_date,
    source_timezone, currency, attribution_window,
    spend, impressions, reach, frequency, clicks, link_clicks, outbound_clicks,
    landing_page_views, conversions, conversion_value, leads, purchases,
    video_views, thruplay, engagements, messages_started, extra_metrics,
    source_type, ingested_at
  )
  select
    p_tenant_id, p_connection_id, p_provider, btrim(x.account_id), x.entity_level, btrim(x.entity_id), x.source_date,
    case when exists (select 1 from pg_catalog.pg_timezone_names z where z.name = x.source_timezone)
      then x.source_timezone else 'Asia/Ho_Chi_Minh' end,
    case when x.currency ~ '^[A-Z]{3}$' then x.currency else 'VND' end,
    left(nullif(btrim(x.attribution_window), ''), 64),
    x.spend, x.impressions, x.reach, x.frequency, x.clicks, x.link_clicks, x.outbound_clicks,
    x.landing_page_views, x.conversions, x.conversion_value, x.leads, x.purchases,
    x.video_views, x.thruplay, x.engagements, x.messages_started,
    coalesce(x.extra_metrics, '{}'::jsonb),
    'live',
    v_now
  from jsonb_to_recordset(coalesce(p_fact_daily, '[]'::jsonb)) as x(
    account_id text, entity_level text, entity_id text, source_date date,
    source_timezone text, currency text, attribution_window text,
    spend numeric, impressions bigint, reach bigint, frequency numeric,
    clicks bigint, link_clicks bigint, outbound_clicks bigint, landing_page_views bigint,
    conversions numeric, conversion_value numeric, leads numeric, purchases numeric,
    video_views bigint, thruplay bigint, engagements bigint, messages_started numeric,
    extra_metrics jsonb
  )
  where nullif(btrim(x.account_id), '') is not null
    and nullif(btrim(x.entity_id), '') is not null
    and x.entity_level in ('account', 'campaign', 'adset', 'ad')
    and x.source_date is not null
  on conflict (tenant_id, provider, account_id, entity_level, entity_id, source_date, source_type) do update set
    connection_id = excluded.connection_id,
    source_timezone = excluded.source_timezone,
    currency = excluded.currency,
    attribution_window = coalesce(excluded.attribution_window, f.attribution_window),
    spend = excluded.spend,
    impressions = excluded.impressions,
    reach = coalesce(excluded.reach, f.reach),
    frequency = coalesce(excluded.frequency, f.frequency),
    clicks = excluded.clicks,
    link_clicks = coalesce(excluded.link_clicks, f.link_clicks),
    outbound_clicks = coalesce(excluded.outbound_clicks, f.outbound_clicks),
    landing_page_views = coalesce(excluded.landing_page_views, f.landing_page_views),
    conversions = excluded.conversions,
    conversion_value = excluded.conversion_value,
    leads = coalesce(excluded.leads, f.leads),
    purchases = coalesce(excluded.purchases, f.purchases),
    video_views = coalesce(excluded.video_views, f.video_views),
    thruplay = coalesce(excluded.thruplay, f.thruplay),
    engagements = coalesce(excluded.engagements, f.engagements),
    messages_started = coalesce(excluded.messages_started, f.messages_started),
    extra_metrics = f.extra_metrics || excluded.extra_metrics,
    ingested_at = v_now;
  get diagnostics v_facts_changed = row_count;

  -- Upsert separate breakdown daily facts
  insert into public.ad_breakdown_daily as b (
    tenant_id, connection_id, provider, account_id, entity_level, entity_id, source_date,
    breakdown_type, breakdown_value, source_timezone, currency,
    spend, impressions, reach, clicks, conversions, conversion_value, extra_metrics,
    source_type, ingested_at
  )
  select
    p_tenant_id, p_connection_id, p_provider, btrim(x.account_id), x.entity_level, btrim(x.entity_id), x.source_date,
    x.breakdown_type, left(btrim(x.breakdown_value), 160),
    case when exists (select 1 from pg_catalog.pg_timezone_names z where z.name = x.source_timezone)
      then x.source_timezone else 'Asia/Ho_Chi_Minh' end,
    case when x.currency ~ '^[A-Z]{3}$' then x.currency else 'VND' end,
    x.spend, x.impressions, x.reach, x.clicks, x.conversions, x.conversion_value,
    coalesce(x.extra_metrics, '{}'::jsonb),
    'live',
    v_now
  from jsonb_to_recordset(coalesce(p_breakdown_daily, '[]'::jsonb)) as x(
    account_id text, entity_level text, entity_id text, source_date date,
    breakdown_type text, breakdown_value text, source_timezone text, currency text,
    spend numeric, impressions bigint, reach bigint, clicks bigint,
    conversions numeric, conversion_value numeric, extra_metrics jsonb
  )
  where nullif(btrim(x.account_id), '') is not null
    and nullif(btrim(x.entity_id), '') is not null
    and nullif(btrim(x.breakdown_value), '') is not null
    and x.entity_level in ('account', 'campaign', 'adset', 'ad')
    and x.breakdown_type in ('age', 'gender', 'country', 'placement', 'device')
    and x.source_date is not null
  on conflict (tenant_id, provider, account_id, entity_level, entity_id, source_date, breakdown_type, breakdown_value, source_type) do update set
    connection_id = excluded.connection_id,
    source_timezone = excluded.source_timezone,
    currency = excluded.currency,
    spend = excluded.spend,
    impressions = excluded.impressions,
    reach = coalesce(excluded.reach, b.reach),
    clicks = excluded.clicks,
    conversions = excluded.conversions,
    conversion_value = excluded.conversion_value,
    extra_metrics = b.extra_metrics || excluded.extra_metrics,
    ingested_at = v_now;
  get diagnostics v_breakdowns_changed = row_count;

  -- Record V5 sync ledger job
  insert into public.sync_jobs (
    tenant_id, connection_id, resource, partition_key, window_start, window_end,
    idempotency_key, status, attempt, metrics, created_at, updated_at
  ) values (
    p_tenant_id, p_connection_id, 'provider.ads.v5', 'all', p_window_start, p_window_end,
    left(coalesce(nullif(btrim(p_idempotency_key), ''), 'v5:' || p_provider || ':' || to_char(v_now, 'YYYYMMDDHH24MISSMS')), 200),
    'succeeded', 1,
    coalesce(p_metrics, '{}'::jsonb) || jsonb_build_object(
      'entities_changed', v_entities_changed,
      'facts_changed', v_facts_changed,
      'breakdowns_changed', v_breakdowns_changed
    ),
    v_now, v_now
  )
  on conflict (tenant_id, connection_id, idempotency_key) do update set
    status = 'succeeded',
    attempt = public.sync_jobs.attempt + 1,
    metrics = excluded.metrics,
    updated_at = v_now
  returning id into v_job_id;

  insert into public.sync_checkpoints (
    tenant_id, connection_id, resource, partition_key, cursor, watermark, updated_at
  ) values (
    p_tenant_id, p_connection_id, 'provider.ads.v5', 'all',
    p_window_start::text || '..' || p_window_end::text,
    v_now, v_now
  )
  on conflict (tenant_id, connection_id, resource, partition_key) do update set
    cursor = excluded.cursor,
    watermark = excluded.watermark,
    updated_at = v_now;

  return jsonb_build_object(
    'job_id', v_job_id,
    'entities_changed', v_entities_changed,
    'facts_changed', v_facts_changed,
    'breakdowns_changed', v_breakdowns_changed,
    'synced_at', v_now
  );
end;
$$;

revoke all on function public.ingest_v5_ads_sync(uuid, uuid, text, text, date, date, text, jsonb, jsonb, jsonb, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.ingest_v5_ads_sync(uuid, uuid, text, text, date, date, text, jsonb, jsonb, jsonb, jsonb)
  to authenticated;

-- 7. Saved Report / Custom Column Preset CRUD RPCs (operator/admin)
create or replace function public.upsert_saved_report(
  p_tenant_id uuid,
  p_id uuid,
  p_report_kind text,
  p_name text,
  p_description text,
  p_config jsonb
)
returns jsonb
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_uid uuid;
  v_now timestamptz := clock_timestamp();
  v_row public.saved_reports%rowtype;
begin
  v_uid := marcom_private.session_user_id();
  if v_uid is null or not exists (
    select 1 from public.memberships m
    where m.tenant_id = p_tenant_id and m.user_id = v_uid
      and m.status = 'active' and m.role in ('admin', 'operator')
  ) then
    raise exception 'Operator or admin access required for saved reports' using errcode = '42501';
  end if;

  if p_report_kind not in ('report', 'column_preset') then
    raise exception 'Invalid report kind' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.saved_reports (tenant_id, report_kind, name, description, config, created_by, created_at, updated_at)
    values (p_tenant_id, p_report_kind, left(btrim(p_name), 200), left(nullif(btrim(coalesce(p_description, '')), ''), 1000), coalesce(p_config, '{}'::jsonb), v_uid, v_now, v_now)
    returning * into v_row;
  else
    update public.saved_reports
    set name = left(btrim(p_name), 200),
        description = left(nullif(btrim(coalesce(p_description, '')), ''), 1000),
        config = coalesce(p_config, '{}'::jsonb),
        updated_at = v_now
    where id = p_id and tenant_id = p_tenant_id
    returning * into v_row;
    if v_row.id is null then
      raise exception 'Saved report not found' using errcode = 'P0002';
    end if;
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'report_kind', v_row.report_kind,
    'name', v_row.name,
    'description', v_row.description,
    'config', v_row.config,
    'created_at', v_row.created_at,
    'updated_at', v_row.updated_at
  );
end;
$$;

create or replace function public.delete_saved_report(
  p_tenant_id uuid,
  p_id uuid
)
returns boolean
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_uid uuid;
  v_deleted integer := 0;
begin
  v_uid := marcom_private.session_user_id();
  if v_uid is null or not exists (
    select 1 from public.memberships m
    where m.tenant_id = p_tenant_id and m.user_id = v_uid
      and m.status = 'active' and m.role in ('admin', 'operator')
  ) then
    raise exception 'Operator or admin access required' using errcode = '42501';
  end if;

  delete from public.saved_reports where id = p_id and tenant_id = p_tenant_id;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke all on function public.upsert_saved_report(uuid, uuid, text, text, text, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.upsert_saved_report(uuid, uuid, text, text, text, jsonb)
  to authenticated;

revoke all on function public.delete_saved_report(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.delete_saved_report(uuid, uuid)
  to authenticated;

-- 8. Safe additive mirror from existing V4.2 live tables so existing Meta/TikTok live data
-- is immediately queryable in V5 even before the first expanded V5 sync runs.
insert into public.ad_entities (
  tenant_id, connection_id, provider, account_id, entity_level, entity_id,
  name, status, currency, source_timezone, source_type, synced_at
)
select
  pe.tenant_id, pe.connection_id, pe.provider, pe.asset_id,
  case when pe.kind = 'account' then 'account' else 'campaign' end,
  pe.external_id,
  pe.source_label,
  pe.source_status,
  coalesce(nullif(pe.currency, ''), 'VND'),
  coalesce(nullif(pe.source_timezone, ''), 'Asia/Ho_Chi_Minh'),
  pe.source_type,
  pe.ingested_at
from public.provider_evidence pe
where pe.provider in ('meta', 'tiktok')
  and pe.kind in ('account', 'campaign')
  and pe.source_type = 'live'
on conflict (tenant_id, provider, account_id, entity_level, entity_id, source_type) do nothing;

insert into public.ad_fact_daily (
  tenant_id, connection_id, provider, account_id, entity_level, entity_id, source_date,
  source_timezone, currency, spend, impressions, clicks, conversions, conversion_value,
  source_type, ingested_at
)
select
  d.tenant_id, d.connection_id, d.source_name, d.account_id, 'account', d.account_id, d.source_date,
  d.source_timezone, d.currency, d.spend, d.impressions, d.clicks, d.platform_conversions, d.platform_value,
  d.source_type, d.ingested_at
from public.ad_performance_daily d
where d.source_name in ('meta', 'tiktok')
  and d.source_type = 'live'
on conflict (tenant_id, provider, account_id, entity_level, entity_id, source_date, source_type) do nothing;

insert into public.ad_fact_daily (
  tenant_id, connection_id, provider, account_id, entity_level, entity_id, source_date,
  source_timezone, currency, attribution_window, spend, impressions, clicks, conversions, conversion_value,
  source_type, ingested_at
)
select
  c.tenant_id, c.connection_id, c.provider, c.account_id, 'campaign', c.campaign_id, c.source_date,
  c.source_timezone, c.currency, c.attribution_window, c.spend, c.impressions, c.clicks, c.platform_conversions, c.platform_value,
  c.source_type, c.ingested_at
from public.ad_campaign_daily c
where c.provider in ('meta', 'tiktok')
  and c.source_type = 'live'
on conflict (tenant_id, provider, account_id, entity_level, entity_id, source_date, source_type) do nothing;

insert into marcom_private.applied_migrations (filename)
values ('20261208000100_v5_ads_intelligence.sql')
on conflict (filename) do nothing;

commit;
