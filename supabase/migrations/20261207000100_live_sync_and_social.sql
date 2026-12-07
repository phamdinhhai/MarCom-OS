begin;

-- Migration 20261207000100: Durable live MCP campaign/day, adgroup/ad, and organic social persistence.
-- Preserves all existing CSV, provider_fixture, attribution, and RLS contracts.

-- Track applied migrations for persistent single-user Postgres restarts.
create table if not exists marcom_private.applied_migrations (
  filename text primary key,
  applied_at timestamptz not null default clock_timestamp()
);
revoke all on marcom_private.applied_migrations from public, anon, authenticated, service_role;

-- Campaign-level daily performance (separate from advertiser-level ad_performance_daily).
create table if not exists public.ad_campaign_daily (
  tenant_id uuid not null,
  connection_id uuid not null,
  provider text not null check (provider in ('meta', 'google', 'tiktok')),
  account_id text not null check (length(account_id) between 1 and 128),
  campaign_id text not null check (length(campaign_id) between 1 and 128),
  campaign_name text check (length(campaign_name) <= 512),
  source_date date not null,
  source_timezone text not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  attribution_window text check (length(attribution_window) <= 64),
  spend numeric check (spend is null or (spend >= 0 and spend <= 999999999999999999.999999)),
  impressions bigint check (impressions is null or impressions >= 0),
  clicks bigint check (clicks is null or clicks >= 0),
  platform_conversions numeric check (platform_conversions is null or platform_conversions >= 0),
  platform_value numeric check (platform_value is null or platform_value >= 0),
  source_type text not null check (source_type in ('provider_fixture', 'live')),
  ingested_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, connection_id, provider, account_id, campaign_id, source_date),
  foreign key (tenant_id, connection_id, provider, account_id, source_type)
    references marcom_private.provider_assets (tenant_id, connection_id, provider, asset_id, source_type)
);
create index if not exists ad_campaign_daily_lookup_idx
  on public.ad_campaign_daily (tenant_id, source_type, source_date desc, provider, account_id);

alter table public.ad_campaign_daily enable row level security;
create policy ad_campaign_daily_members on public.ad_campaign_daily for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.ad_campaign_daily from public, anon, authenticated, service_role;
grant select on public.ad_campaign_daily to authenticated;

-- Ad-group and ad/creative entity performance snapshots (bounded window rollups).
create table if not exists public.ad_entity_performance (
  tenant_id uuid not null,
  connection_id uuid not null,
  provider text not null check (provider in ('meta', 'google', 'tiktok')),
  account_id text not null check (length(account_id) between 1 and 128),
  entity_level text not null check (entity_level in ('adgroup', 'ad')),
  entity_id text not null check (length(entity_id) between 1 and 128),
  entity_name text check (length(entity_name) <= 1024),
  parent_campaign_id text check (length(parent_campaign_id) <= 128),
  parent_campaign_name text check (length(parent_campaign_name) <= 512),
  parent_adgroup_name text check (length(parent_adgroup_name) <= 512),
  window_start date not null,
  window_end date not null,
  source_timezone text not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  spend numeric check (spend is null or spend >= 0),
  impressions bigint check (impressions is null or impressions >= 0),
  clicks bigint check (clicks is null or clicks >= 0),
  platform_conversions numeric check (platform_conversions is null or platform_conversions >= 0),
  platform_value numeric check (platform_value is null or platform_value >= 0),
  source_type text not null check (source_type in ('provider_fixture', 'live')),
  ingested_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, connection_id, provider, account_id, entity_level, entity_id, window_start, window_end),
  foreign key (tenant_id, connection_id, provider, account_id, source_type)
    references marcom_private.provider_assets (tenant_id, connection_id, provider, asset_id, source_type),
  check (window_start <= window_end)
);
create index if not exists ad_entity_perf_lookup_idx
  on public.ad_entity_performance (tenant_id, source_type, entity_level, window_end desc, spend desc nulls last);

alter table public.ad_entity_performance enable row level security;
create policy ad_entity_perf_members on public.ad_entity_performance for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.ad_entity_performance from public, anon, authenticated, service_role;
grant select on public.ad_entity_performance to authenticated;

-- Organic Social profiles and posts (strictly separated from paid advertising spend).
create table if not exists public.social_profiles (
  tenant_id uuid not null references public.organizations(id),
  connection_id uuid not null,
  platform text not null check (platform in ('tiktok_social', 'facebook_pages', 'instagram_business')),
  account_id text not null check (length(account_id) between 1 and 128),
  display_name text check (length(display_name) <= 256),
  username text check (length(username) <= 256),
  followers_count bigint check (followers_count is null or followers_count >= 0),
  following_count bigint check (following_count is null or following_count >= 0),
  total_likes bigint check (total_likes is null or total_likes >= 0),
  videos_count bigint check (videos_count is null or videos_count >= 0),
  source_type text not null check (source_type in ('provider_fixture', 'live')),
  synced_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, connection_id, platform, account_id),
  foreign key (tenant_id, connection_id) references public.platform_connections (tenant_id, id)
);
alter table public.social_profiles enable row level security;
create policy social_profiles_members on public.social_profiles for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.social_profiles from public, anon, authenticated, service_role;
grant select on public.social_profiles to authenticated;

create table if not exists public.social_posts (
  tenant_id uuid not null references public.organizations(id),
  connection_id uuid not null,
  platform text not null check (platform in ('tiktok_social', 'facebook_pages', 'instagram_business')),
  account_id text not null check (length(account_id) between 1 and 128),
  post_id text not null check (length(post_id) between 1 and 128),
  caption text check (length(caption) <= 2000),
  published_at timestamptz,
  video_views bigint check (video_views is null or video_views >= 0),
  reach bigint check (reach is null or reach >= 0),
  likes bigint check (likes is null or likes >= 0),
  comments bigint check (comments is null or comments >= 0),
  shares bigint check (shares is null or shares >= 0),
  favorites bigint check (favorites is null or favorites >= 0),
  average_time_watched numeric check (average_time_watched is null or average_time_watched >= 0),
  full_video_watched_rate numeric check (full_video_watched_rate is null or full_video_watched_rate >= 0),
  source_type text not null check (source_type in ('provider_fixture', 'live')),
  synced_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, connection_id, platform, post_id),
  foreign key (tenant_id, connection_id, platform, account_id)
    references public.social_profiles (tenant_id, connection_id, platform, account_id)
);
create index if not exists social_posts_lookup_idx
  on public.social_posts (tenant_id, platform, source_type, published_at desc nulls last, synced_at desc);

alter table public.social_posts enable row level security;
create policy social_posts_members on public.social_posts for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.social_posts from public, anon, authenticated, service_role;
grant select on public.social_posts to authenticated;

-- Reporting views (security_invoker = true, RLS-enforced).
create or replace view public.v_provider_campaign_daily with (security_invoker = true) as
select tenant_id, connection_id, provider, account_id, campaign_id, campaign_name,
  source_date as report_date, source_timezone, currency, attribution_window,
  spend, impressions, clicks, platform_conversions, platform_value, source_type, ingested_at
from public.ad_campaign_daily;

create or replace view public.v_provider_entity_performance with (security_invoker = true) as
select tenant_id, connection_id, provider, account_id, entity_level, entity_id, entity_name,
  parent_campaign_id, parent_campaign_name, parent_adgroup_name,
  window_start, window_end, source_timezone, currency,
  spend, impressions, clicks, platform_conversions, platform_value, source_type, ingested_at
from public.ad_entity_performance;

create or replace view public.v_social_profiles with (security_invoker = true) as
select tenant_id, connection_id, platform, account_id, display_name, username,
  followers_count, following_count, total_likes, videos_count, source_type, synced_at
from public.social_profiles;

create or replace view public.v_social_posts with (security_invoker = true) as
select tenant_id, connection_id, platform, account_id, post_id, caption, published_at,
  video_views, reach, likes, comments, shares, favorites,
  average_time_watched, full_video_watched_rate, source_type, synced_at
from public.social_posts;

create or replace view public.v_live_sync_ledger with (security_invoker = true) as
select j.id, j.tenant_id, j.connection_id, c.provider, j.resource, j.partition_key,
  j.window_start, j.window_end, j.status, j.attempt, j.error_category, j.metrics,
  j.idempotency_key, j.created_at, j.updated_at,
  cp.cursor, cp.watermark
from public.sync_jobs j
join public.platform_connections c on (c.tenant_id, c.id) = (j.tenant_id, j.connection_id)
left join public.sync_checkpoints cp
  on (cp.tenant_id, cp.connection_id, cp.resource, cp.partition_key) =
     (j.tenant_id, j.connection_id, j.resource, j.partition_key);

revoke all on public.v_provider_campaign_daily, public.v_provider_entity_performance,
  public.v_social_profiles, public.v_social_posts, public.v_live_sync_ledger
  from public, anon, authenticated, service_role;
grant select on public.v_provider_campaign_daily, public.v_provider_entity_performance,
  public.v_social_profiles, public.v_social_posts, public.v_live_sync_ledger to authenticated;

-- Allow tenant members to read their own sync checkpoints via RLS for v_live_sync_ledger.
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'sync_checkpoints' and policyname = 'checkpoints_members'
  ) then
    create policy checkpoints_members on public.sync_checkpoints for select to authenticated
      using (marcom_private.is_active_member(tenant_id));
  end if;
end $$;
grant select (tenant_id, connection_id, resource, partition_key, cursor, watermark, updated_at)
  on public.sync_checkpoints to authenticated;
grant select (metrics, idempotency_key) on public.sync_jobs to authenticated;

-- Atomic, tenant-scoped, idempotent live MCP ingestion RPC (operator/admin only).
-- Enforces one authoritative live ingestion source per (tenant_id, provider, asset_id, 'live').
create or replace function public.ingest_live_mcp_sync(
  p_tenant_id uuid,
  p_connection_id uuid,
  p_provider text,
  p_auth_ref text,
  p_resource text,
  p_window_start date,
  p_window_end date,
  p_idempotency_key text,
  p_accounts jsonb default '[]'::jsonb,
  p_daily jsonb default '[]'::jsonb,
  p_campaigns jsonb default '[]'::jsonb,
  p_campaign_daily jsonb default '[]'::jsonb,
  p_entities jsonb default '[]'::jsonb,
  p_social_profiles jsonb default '[]'::jsonb,
  p_social_posts jsonb default '[]'::jsonb,
  p_metrics jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_uid uuid;
  v_now timestamptz := clock_timestamp();
  v_job_id uuid;
  v_daily_changed integer := 0;
  v_campaigns_changed integer := 0;
  v_campaign_daily_changed integer := 0;
  v_entities_changed integer := 0;
  v_social_profiles_changed integer := 0;
  v_social_posts_changed integer := 0;
  v_watermark timestamptz;
  v_acc record;
  v_effective_conn uuid;
begin
  v_uid := marcom_private.session_user_id();
  if v_uid is null or not exists (
    select 1 from public.memberships m
    where m.tenant_id = p_tenant_id and m.user_id = v_uid
      and m.status = 'active' and m.role in ('admin', 'operator')
  ) then
    raise exception 'Operator or admin access required for live sync ingestion' using errcode = '42501';
  end if;

  if p_provider not in ('meta', 'google', 'tiktok', 'tiktok_social', 'facebook_pages', 'instagram_business') then
    raise exception 'Unsupported live sync provider: %', p_provider using errcode = '22023';
  end if;
  if p_resource not in ('provider.ads', 'provider.social') then
    raise exception 'Unsupported live sync resource: %', p_resource using errcode = '22023';
  end if;
  if p_window_start is null or p_window_end is null or p_window_start > p_window_end then
    raise exception 'Invalid live sync window' using errcode = '22023';
  end if;

  -- Upsert authoritative platform_connection row (server-side auth_ref only, never raw tokens).
  insert into public.platform_connections (id, tenant_id, provider, auth_ref, status, revoked_at)
  values (p_connection_id, p_tenant_id, p_provider, left(coalesce(nullif(btrim(p_auth_ref), ''), 'vault:mcp:' || p_connection_id::text), 256), 'active', null)
  on conflict (id) do update set
    status = 'active',
    revoked_at = null,
    auth_ref = excluded.auth_ref
  where public.platform_connections.tenant_id = p_tenant_id
    and public.platform_connections.provider = p_provider;

  -- Register/verify live provider_assets for advertising providers, enforcing single authoritative live source per asset.
  if p_resource = 'provider.ads' and p_provider in ('meta', 'google', 'tiktok') then
    for v_acc in
      select
        btrim(x.asset_id) as asset_id,
        coalesce(nullif(btrim(x.name), ''), 'Account ' || btrim(x.asset_id)) as name,
        case when x.currency ~ '^[A-Z]{3}$' then x.currency else 'VND' end as currency,
        case when exists (select 1 from pg_catalog.pg_timezone_names z where z.name = x.source_timezone)
          then x.source_timezone else 'Asia/Ho_Chi_Minh' end as source_timezone,
        left(coalesce(x.status, 'ACTIVE'), 128) as status
      from jsonb_to_recordset(coalesce(p_accounts, '[]'::jsonb)) as x(
        asset_id text, name text, currency text, source_timezone text, status text
      )
      where nullif(btrim(x.asset_id), '') is not null
    loop
      -- Check if another connection already owns this (tenant, provider, asset_id, 'live'); reuse or update authoritatively.
      select pa.connection_id into v_effective_conn
      from marcom_private.provider_assets pa
      where pa.tenant_id = p_tenant_id and pa.provider = p_provider
        and pa.asset_id = v_acc.asset_id and pa.source_type = 'live'
      limit 1;

      if v_effective_conn is null then
        insert into marcom_private.provider_assets (
          tenant_id, connection_id, provider, asset_id, currency, source_timezone, source_type, live_read_verified_at
        ) values (
          p_tenant_id, p_connection_id, p_provider, v_acc.asset_id, v_acc.currency, v_acc.source_timezone, 'live', v_now
        )
        on conflict (tenant_id, connection_id, asset_id) do update set
          currency = excluded.currency,
          source_timezone = excluded.source_timezone,
          source_type = 'live',
          live_read_verified_at = v_now;
        v_effective_conn := p_connection_id;
      elsif v_effective_conn = p_connection_id then
        update marcom_private.provider_assets
        set currency = v_acc.currency,
            source_timezone = v_acc.source_timezone,
            live_read_verified_at = v_now
        where tenant_id = p_tenant_id and connection_id = p_connection_id and asset_id = v_acc.asset_id;
      end if;

      -- Upsert account metadata into provider_evidence.
      if v_effective_conn = p_connection_id then
        insert into public.provider_evidence (
          tenant_id, connection_id, provider, asset_id, source_type, kind, external_id,
          source_label, source_status, currency, source_timezone, ingested_at
        ) values (
          p_tenant_id, p_connection_id, p_provider, v_acc.asset_id, 'live', 'account', v_acc.asset_id,
          left(v_acc.name, 512), v_acc.status, v_acc.currency, v_acc.source_timezone, v_now
        )
        on conflict (tenant_id, connection_id, asset_id, kind, external_id) do update set
          source_label = excluded.source_label,
          source_status = excluded.source_status,
          currency = excluded.currency,
          source_timezone = excluded.source_timezone,
          ingested_at = v_now;
      end if;
    end loop;

    -- Idempotent advertiser/day upsert into canonical public.ad_performance_daily.
    insert into public.ad_performance_daily as d (
      tenant_id, connection_id, source_name, account_id, source_date, source_timezone, currency,
      spend, impressions, clicks, platform_conversions, platform_value, source_type, provider_asset_id, ingested_at
    )
    select
      p_tenant_id, p_connection_id, p_provider, pa.asset_id, x.source_date, pa.source_timezone, pa.currency,
      x.spend, x.impressions, x.clicks, x.platform_conversions, x.platform_value, 'live', pa.asset_id, v_now
    from jsonb_to_recordset(coalesce(p_daily, '[]'::jsonb)) as x(
      asset_id text, source_date date, spend numeric, impressions bigint, clicks bigint,
      platform_conversions numeric, platform_value numeric
    )
    join marcom_private.provider_assets pa
      on pa.tenant_id = p_tenant_id and pa.connection_id = p_connection_id
     and pa.provider = p_provider and pa.asset_id = btrim(x.asset_id) and pa.source_type = 'live'
    where x.source_date is not null
    on conflict (tenant_id, connection_id, source_name, account_id, source_date) do update set
      source_timezone = excluded.source_timezone,
      currency = excluded.currency,
      spend = excluded.spend,
      impressions = excluded.impressions,
      clicks = excluded.clicks,
      platform_conversions = excluded.platform_conversions,
      platform_value = excluded.platform_value,
      ingested_at = v_now
    where (d.source_timezone, d.currency, d.spend, d.impressions, d.clicks, d.platform_conversions, d.platform_value)
      is distinct from (excluded.source_timezone, excluded.currency, excluded.spend, excluded.impressions,
        excluded.clicks, excluded.platform_conversions, excluded.platform_value);
    get diagnostics v_daily_changed = row_count;

    -- Idempotent campaign metadata upsert into public.provider_evidence.
    insert into public.provider_evidence as d (
      tenant_id, connection_id, provider, asset_id, source_type, kind, external_id,
      source_label, source_status, currency, source_timezone, source_total, ingested_at
    )
    select
      p_tenant_id, p_connection_id, p_provider, pa.asset_id, 'live', 'campaign', btrim(x.campaign_id),
      left(coalesce(nullif(btrim(x.campaign_name), ''), 'Campaign ' || btrim(x.campaign_id)), 512),
      left(coalesce(x.status, 'ACTIVE'), 128),
      pa.currency, pa.source_timezone, x.spend, v_now
    from jsonb_to_recordset(coalesce(p_campaigns, '[]'::jsonb)) as x(
      asset_id text, campaign_id text, campaign_name text, status text, spend numeric
    )
    join marcom_private.provider_assets pa
      on pa.tenant_id = p_tenant_id and pa.connection_id = p_connection_id
     and pa.provider = p_provider and pa.asset_id = btrim(x.asset_id) and pa.source_type = 'live'
    where nullif(btrim(x.campaign_id), '') is not null
    on conflict (tenant_id, connection_id, asset_id, kind, external_id) do update set
      source_label = excluded.source_label,
      source_status = excluded.source_status,
      source_total = excluded.source_total,
      ingested_at = v_now;
    get diagnostics v_campaigns_changed = row_count;

    -- Idempotent campaign/day upsert into public.ad_campaign_daily.
    insert into public.ad_campaign_daily as d (
      tenant_id, connection_id, provider, account_id, campaign_id, campaign_name,
      source_date, source_timezone, currency, attribution_window,
      spend, impressions, clicks, platform_conversions, platform_value, source_type, ingested_at
    )
    select
      p_tenant_id, p_connection_id, p_provider, pa.asset_id, btrim(x.campaign_id),
      left(coalesce(nullif(btrim(x.campaign_name), ''), 'Campaign ' || btrim(x.campaign_id)), 512),
      x.source_date, pa.source_timezone, pa.currency, left(x.attribution_window, 64),
      x.spend, x.impressions, x.clicks, x.platform_conversions, x.platform_value, 'live', v_now
    from jsonb_to_recordset(coalesce(p_campaign_daily, '[]'::jsonb)) as x(
      asset_id text, campaign_id text, campaign_name text, source_date date, attribution_window text,
      spend numeric, impressions bigint, clicks bigint, platform_conversions numeric, platform_value numeric
    )
    join marcom_private.provider_assets pa
      on pa.tenant_id = p_tenant_id and pa.connection_id = p_connection_id
     and pa.provider = p_provider and pa.asset_id = btrim(x.asset_id) and pa.source_type = 'live'
    where nullif(btrim(x.campaign_id), '') is not null and x.source_date is not null
    on conflict (tenant_id, connection_id, provider, account_id, campaign_id, source_date) do update set
      campaign_name = excluded.campaign_name,
      source_timezone = excluded.source_timezone,
      currency = excluded.currency,
      attribution_window = excluded.attribution_window,
      spend = excluded.spend,
      impressions = excluded.impressions,
      clicks = excluded.clicks,
      platform_conversions = excluded.platform_conversions,
      platform_value = excluded.platform_value,
      ingested_at = v_now
    where (d.campaign_name, d.spend, d.impressions, d.clicks, d.platform_conversions, d.platform_value)
      is distinct from (excluded.campaign_name, excluded.spend, excluded.impressions,
        excluded.clicks, excluded.platform_conversions, excluded.platform_value);
    get diagnostics v_campaign_daily_changed = row_count;

    -- Idempotent adgroup/ad entity snapshot upsert.
    insert into public.ad_entity_performance as d (
      tenant_id, connection_id, provider, account_id, entity_level, entity_id, entity_name,
      parent_campaign_id, parent_campaign_name, parent_adgroup_name,
      window_start, window_end, source_timezone, currency,
      spend, impressions, clicks, platform_conversions, platform_value, source_type, ingested_at
    )
    select
      p_tenant_id, p_connection_id, p_provider, pa.asset_id, x.entity_level, btrim(x.entity_id),
      left(coalesce(nullif(btrim(x.entity_name), ''), x.entity_level || ' ' || btrim(x.entity_id)), 1024),
      left(nullif(btrim(x.parent_campaign_id), ''), 128),
      left(nullif(btrim(x.parent_campaign_name), ''), 512),
      left(nullif(btrim(x.parent_adgroup_name), ''), 512),
      p_window_start, p_window_end, pa.source_timezone, pa.currency,
      x.spend, x.impressions, x.clicks, x.platform_conversions, x.platform_value, 'live', v_now
    from jsonb_to_recordset(coalesce(p_entities, '[]'::jsonb)) as x(
      asset_id text, entity_level text, entity_id text, entity_name text,
      parent_campaign_id text, parent_campaign_name text, parent_adgroup_name text,
      spend numeric, impressions bigint, clicks bigint, platform_conversions numeric, platform_value numeric
    )
    join marcom_private.provider_assets pa
      on pa.tenant_id = p_tenant_id and pa.connection_id = p_connection_id
     and pa.provider = p_provider and pa.asset_id = btrim(x.asset_id) and pa.source_type = 'live'
    where x.entity_level in ('adgroup', 'ad') and nullif(btrim(x.entity_id), '') is not null
    on conflict (tenant_id, connection_id, provider, account_id, entity_level, entity_id, window_start, window_end) do update set
      entity_name = excluded.entity_name,
      parent_campaign_id = excluded.parent_campaign_id,
      parent_campaign_name = excluded.parent_campaign_name,
      parent_adgroup_name = excluded.parent_adgroup_name,
      spend = excluded.spend,
      impressions = excluded.impressions,
      clicks = excluded.clicks,
      platform_conversions = excluded.platform_conversions,
      platform_value = excluded.platform_value,
      ingested_at = v_now;
    get diagnostics v_entities_changed = row_count;
  end if;

  -- Organic Social profile & post persistence (strictly separate from paid ad tables).
  if p_resource = 'provider.social' and p_provider in ('tiktok_social', 'facebook_pages', 'instagram_business') then
    insert into public.social_profiles as sp (
      tenant_id, connection_id, platform, account_id, display_name, username,
      followers_count, following_count, total_likes, videos_count, source_type, synced_at
    )
    select
      p_tenant_id, p_connection_id, p_provider, btrim(x.account_id),
      left(x.display_name, 256), left(x.username, 256),
      x.followers_count, x.following_count, x.total_likes, x.videos_count, 'live', v_now
    from jsonb_to_recordset(coalesce(p_social_profiles, '[]'::jsonb)) as x(
      account_id text, display_name text, username text,
      followers_count bigint, following_count bigint, total_likes bigint, videos_count bigint
    )
    where nullif(btrim(x.account_id), '') is not null
    on conflict (tenant_id, connection_id, platform, account_id) do update set
      display_name = coalesce(excluded.display_name, sp.display_name),
      username = coalesce(excluded.username, sp.username),
      followers_count = coalesce(excluded.followers_count, sp.followers_count),
      following_count = coalesce(excluded.following_count, sp.following_count),
      total_likes = coalesce(excluded.total_likes, sp.total_likes),
      videos_count = coalesce(excluded.videos_count, sp.videos_count),
      synced_at = v_now;
    get diagnostics v_social_profiles_changed = row_count;

    insert into public.social_posts as p (
      tenant_id, connection_id, platform, account_id, post_id, caption, published_at,
      video_views, reach, likes, comments, shares, favorites,
      average_time_watched, full_video_watched_rate, source_type, synced_at
    )
    select
      p_tenant_id, p_connection_id, p_provider, btrim(x.account_id), btrim(x.post_id),
      left(x.caption, 2000), x.published_at,
      x.video_views, x.reach, x.likes, x.comments, x.shares, x.favorites,
      x.average_time_watched, x.full_video_watched_rate, 'live', v_now
    from jsonb_to_recordset(coalesce(p_social_posts, '[]'::jsonb)) as x(
      account_id text, post_id text, caption text, published_at timestamptz,
      video_views bigint, reach bigint, likes bigint, comments bigint, shares bigint, favorites bigint,
      average_time_watched numeric, full_video_watched_rate numeric
    )
    where nullif(btrim(x.account_id), '') is not null and nullif(btrim(x.post_id), '') is not null
    on conflict (tenant_id, connection_id, platform, post_id) do update set
      caption = coalesce(excluded.caption, p.caption),
      published_at = coalesce(excluded.published_at, p.published_at),
      video_views = coalesce(excluded.video_views, p.video_views),
      reach = coalesce(excluded.reach, p.reach),
      likes = coalesce(excluded.likes, p.likes),
      comments = coalesce(excluded.comments, p.comments),
      shares = coalesce(excluded.shares, p.shares),
      favorites = coalesce(excluded.favorites, p.favorites),
      average_time_watched = coalesce(excluded.average_time_watched, p.average_time_watched),
      full_video_watched_rate = coalesce(excluded.full_video_watched_rate, p.full_video_watched_rate),
      synced_at = v_now;
    get diagnostics v_social_posts_changed = row_count;
  end if;

  -- Record durable sync_jobs entry & advance sync_checkpoints watermark atomically.
  v_watermark := ((p_window_end + 1)::timestamp at time zone 'UTC') - interval '1 second';
  insert into public.sync_jobs (
    tenant_id, connection_id, resource, partition_key, window_start, window_end,
    status, attempt, metrics, idempotency_key, created_at, updated_at
  ) values (
    p_tenant_id, p_connection_id, p_resource, 'live_mcp_all', p_window_start, p_window_end,
    'succeeded', 1,
    coalesce(p_metrics, '{}'::jsonb) || jsonb_build_object(
      'daily_changed', v_daily_changed,
      'campaigns_changed', v_campaigns_changed,
      'campaign_daily_changed', v_campaign_daily_changed,
      'entities_changed', v_entities_changed,
      'social_profiles_changed', v_social_profiles_changed,
      'social_posts_changed', v_social_posts_changed
    ),
    left(p_idempotency_key, 200), v_now, v_now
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
    p_tenant_id, p_connection_id, p_resource, 'live_mcp_all', null, v_watermark, v_now
  )
  on conflict (tenant_id, connection_id, resource, partition_key) do update set
    watermark = greatest(coalesce(public.sync_checkpoints.watermark, '-infinity'::timestamptz), excluded.watermark),
    updated_at = v_now;

  return jsonb_build_object(
    'ok', true,
    'job_id', v_job_id,
    'watermark', v_watermark,
    'daily_changed', v_daily_changed,
    'campaigns_changed', v_campaigns_changed,
    'campaign_daily_changed', v_campaign_daily_changed,
    'entities_changed', v_entities_changed,
    'social_profiles_changed', v_social_profiles_changed,
    'social_posts_changed', v_social_posts_changed
  );
end
$$;

revoke all on function public.ingest_live_mcp_sync(
  uuid, uuid, text, text, text, date, date, text, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb
) from public, anon, authenticated, service_role;
grant execute on function public.ingest_live_mcp_sync(
  uuid, uuid, text, text, text, date, date, text, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb
) to authenticated;

commit;
