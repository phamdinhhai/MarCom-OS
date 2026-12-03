begin;

alter table public.platform_connections add unique (tenant_id, id, provider);
create table marcom_private.provider_assets (
  tenant_id uuid not null,
  connection_id uuid not null,
  provider text not null check (provider in ('meta', 'google', 'tiktok', 'shopee', 'tiktok_shop', 'kiotviet')),
  asset_id text not null check (length(asset_id) between 1 and 128),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  source_timezone text not null,
  source_type text not null check (source_type in ('provider_fixture', 'live')),
  live_read_verified_at timestamptz,
  primary key (tenant_id, connection_id, asset_id),
  unique (tenant_id, provider, asset_id, source_type),
  unique (tenant_id, connection_id, provider, asset_id, source_type),
  foreign key (tenant_id, connection_id, provider) references public.platform_connections (tenant_id, id, provider),
  check ((source_type = 'live') = (live_read_verified_at is not null))
);
revoke all on marcom_private.provider_assets from public, anon, authenticated, service_role;
alter table marcom_private.provider_assets enable row level security;
create policy provider_assets_members on marcom_private.provider_assets for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
grant select (tenant_id, connection_id, provider, source_type, live_read_verified_at)
  on marcom_private.provider_assets to authenticated;

create view public.v_provider_connection_origins with (security_invoker = true) as
select tenant_id, connection_id, provider, source_type, max(live_read_verified_at) as verified_at
from marcom_private.provider_assets group by tenant_id, connection_id, provider, source_type;
revoke all on public.v_provider_connection_origins from public, anon, authenticated, service_role;
grant select on public.v_provider_connection_origins to authenticated;

alter table public.ad_performance_daily
  alter column spend drop not null,
  drop constraint ad_performance_daily_source_type_check,
  add column provider_asset_id text,
  add check (
    (source_type = 'csv' and provider_asset_id is null and spend is not null)
    or (source_type in ('provider_fixture', 'live') and provider_asset_id is not null and provider_asset_id = account_id)
  ),
  add foreign key (tenant_id, connection_id, source_name, provider_asset_id, source_type)
    references marcom_private.provider_assets (tenant_id, connection_id, provider, asset_id, source_type);

-- Retain only mapped provider evidence. Canonical CSV orders remain the only recognized sales ledger.
create table public.provider_evidence (
  tenant_id uuid not null,
  connection_id uuid not null,
  provider text not null,
  asset_id text not null,
  source_type text not null,
  kind text not null check (kind in ('account', 'campaign', 'order', 'refund')),
  external_id text not null check (length(external_id) between 1 and 128),
  external_order_id text check (length(external_order_id) between 1 and 128),
  source_label text check (length(source_label) <= 512),
  source_status text check (length(source_status) <= 128),
  currency text check (currency ~ '^[A-Z]{3}$'),
  source_timezone text not null,
  source_total numeric check (source_total between 0 and 999999999999999999.999999 and scale(source_total) <= 6),
  placed_at timestamptz check (isfinite(placed_at)),
  paid_at timestamptz check (isfinite(paid_at) and (placed_at is null or paid_at >= placed_at)),
  source_updated_at timestamptz check (isfinite(source_updated_at)),
  items jsonb,
  ingested_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, connection_id, asset_id, kind, external_id),
  foreign key (tenant_id, connection_id, provider, asset_id, source_type)
    references marcom_private.provider_assets (tenant_id, connection_id, provider, asset_id, source_type),
  check ((kind = 'refund') = (external_order_id is not null)),
  check (items is null or (kind = 'order' and jsonb_typeof(items) = 'array'))
);
alter table public.provider_evidence enable row level security;
create policy provider_evidence_members on public.provider_evidence for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.provider_evidence from public, anon, authenticated, service_role;
grant select on public.provider_evidence to authenticated;

-- Keep the legacy CSV report grain stable. Native reads use the provenance-aware view below.
create or replace view public.v_ads_daily with (security_invoker = true) as
select tenant_id, source_date as report_date, source_timezone as reporting_timezone, currency,
  sum(spend) as spend, count(*) as ad_account_rows, min(ingested_at) as oldest_ads_ingested_at,
  case when count(impressions) = count(*) then sum(impressions) end as impressions,
  case when count(clicks) = count(*) then sum(clicks) end as clicks,
  case when count(platform_conversions) = count(*) then sum(platform_conversions) end as platform_conversions,
  case when count(platform_value) = count(*) then sum(platform_value) end as platform_value
from public.ad_performance_daily where source_type = 'csv'
group by tenant_id, source_date, source_timezone, currency;

create view public.v_provider_ads_daily with (security_invoker = true) as
select tenant_id, connection_id, source_name as provider, account_id, source_type,
  source_date as report_date, source_timezone, currency, spend, impressions, clicks,
  platform_conversions, platform_value, ingested_at
from public.ad_performance_daily where source_type <> 'csv';

create view public.v_provider_ads_summary with (security_invoker = true) as
select tenant_id, provider, source_type, report_date, currency, source_timezone,
  case when count(spend) = count(*) then sum(spend) end as spend,
  count(*) as accounts, count(spend) as accounts_with_spend
from public.v_provider_ads_daily
group by tenant_id, provider, source_type, report_date, currency, source_timezone;

create view public.v_provider_commerce with (security_invoker = true) as
select tenant_id, connection_id, provider, asset_id, source_type, kind, external_id, external_order_id,
  (coalesce(placed_at, source_updated_at) at time zone source_timezone)::date as report_date,
  source_status, currency, source_total, null::numeric as settled_total,
  jsonb_array_length(items) as item_rows,
  ingested_at
from public.provider_evidence where kind in ('order', 'refund');

create view public.v_provider_sync with (security_invoker = true) as
select distinct on (j.tenant_id, j.connection_id, j.resource, j.partition_key)
  j.tenant_id, j.connection_id, j.resource, j.partition_key, j.status, j.error_category,
  max(j.updated_at) filter (where j.status = 'succeeded') over (
    partition by j.tenant_id, j.connection_id, j.resource, j.partition_key
  ) as last_success_at
from public.sync_jobs j
where j.resource in ('provider.ads', 'provider.orders', 'provider.refunds')
order by j.tenant_id, j.connection_id, j.resource, j.partition_key, j.updated_at desc, j.id desc;

revoke all on public.v_provider_ads_daily, public.v_provider_ads_summary, public.v_provider_commerce, public.v_provider_sync
  from public, anon, authenticated, service_role;
grant select on public.v_provider_ads_daily, public.v_provider_ads_summary, public.v_provider_commerce, public.v_provider_sync to authenticated;

create function marcom_private.claim_scoped_job(
  p_tenant_id uuid, p_connection_id uuid, p_resource text, p_partition_key text, p_lease_seconds integer, p_only_job_id uuid
)
returns table (job_id uuid, attempt integer, window_start date, window_end date, cursor text, watermark timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if not marcom_private.worker_connection_is_active(p_tenant_id, p_connection_id, p_resource, p_partition_key) then
    raise exception 'Worker connection unavailable' using errcode = '42501';
  end if;
  if p_lease_seconds is null or p_lease_seconds not between 30 and 3600 then
    raise exception 'Lease must be between 30 and 3600 seconds' using errcode = '22023';
  end if;

  -- Serialize claims for one partition. The partial unique index backs this invariant.
  if not pg_try_advisory_xact_lock(hashtextextended(
      jsonb_build_array(p_tenant_id, p_connection_id, p_resource, p_partition_key)::text, 0)) then
    return;
  end if;

  update public.sync_jobs j set status = 'failed', error_category = 'lease_expired',
    lease_until = null, leased_by = null, updated_at = clock_timestamp()
  where (j.tenant_id, j.connection_id, j.resource, j.partition_key) =
        (p_tenant_id, p_connection_id, p_resource, p_partition_key)
    and j.status = 'running' and j.lease_until <= clock_timestamp();

  if exists (
    select 1 from public.sync_jobs j
    where (j.tenant_id, j.connection_id, j.resource, j.partition_key) =
          (p_tenant_id, p_connection_id, p_resource, p_partition_key) and j.status = 'running'
  ) then
    return;
  end if;

  return query
  with next_job as (
    select j.id from public.sync_jobs j
    where (j.tenant_id, j.connection_id, j.resource, j.partition_key) =
          (p_tenant_id, p_connection_id, p_resource, p_partition_key) and j.status = 'queued'
      and (p_only_job_id is null or j.id = p_only_job_id)
    order by j.created_at, j.id
    limit 1
    for update skip locked
  ),
  claimed as (
    update public.sync_jobs j set status = 'running', attempt = j.attempt + 1, leased_by = session_user,
      lease_until = clock_timestamp() + make_interval(secs => p_lease_seconds), updated_at = clock_timestamp()
    from next_job n where j.id = n.id returning j.*
  )
  select j.id, j.attempt, j.window_start, j.window_end, c.cursor, c.watermark
  from claimed j left join public.sync_checkpoints c using (tenant_id, connection_id, resource, partition_key);
end
$$;

create or replace function marcom_private.claim_sync_job(
  p_tenant_id uuid, p_connection_id uuid, p_resource text, p_partition_key text, p_lease_seconds integer default 300
)
returns table (job_id uuid, attempt integer, window_start date, window_end date, cursor text, watermark timestamptz)
language sql security definer set search_path = '' as $$
  select * from marcom_private.claim_scoped_job(p_tenant_id, p_connection_id, p_resource, p_partition_key, p_lease_seconds, null)
$$;

create function marcom_private.claim_provider_job(p_job_id uuid)
returns table (job_id uuid, attempt integer, window_start date, window_end date, cursor text, watermark timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  j public.sync_jobs;
begin
  select * into j from public.sync_jobs where id = p_job_id;
  if not found or j.resource not in ('provider.ads', 'provider.orders', 'provider.refunds') then
    raise exception 'Provider job unavailable' using errcode = '42501';
  end if;
  return query select * from marcom_private.claim_scoped_job(
    j.tenant_id, j.connection_id, j.resource, j.partition_key, 300, p_job_id);
end
$$;

revoke all on function marcom_private.claim_scoped_job(uuid, uuid, text, text, integer, uuid),
  marcom_private.claim_provider_job(uuid) from public, anon, authenticated, service_role;
grant execute on function marcom_private.claim_provider_job(uuid) to marcom_job_worker;

-- The lease binds source, asset and provenance. The caller cannot choose them in a row.
alter function marcom_private.finish_sync_job(uuid, integer, text, text, text, timestamptz) rename to finish_leased_job;
revoke all on function marcom_private.finish_leased_job(uuid, integer, text, text, text, timestamptz) from marcom_job_worker;

create function marcom_private.finish_sync_job(
  p_job_id uuid, p_attempt integer, p_status text, p_error_category text default null,
  p_cursor text default null, p_watermark timestamptz default null
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status = 'succeeded' and exists (
    select 1 from public.sync_jobs
    where id = p_job_id and resource in ('provider.ads', 'provider.orders', 'provider.refunds')
  ) then
    raise exception 'Provider success requires the atomic writer' using errcode = '42501';
  end if;
  perform marcom_private.finish_leased_job(p_job_id, p_attempt, p_status, p_error_category, p_cursor, p_watermark);
end
$$;
revoke all on function marcom_private.finish_sync_job(uuid, integer, text, text, text, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function marcom_private.finish_sync_job(uuid, integer, text, text, text, timestamptz) to marcom_job_worker;

create function marcom_private.provider_job_asset(p_job_id uuid, p_attempt integer)
returns table (tenant_id uuid, connection_id uuid, provider text, asset_id text,
  currency text, source_timezone text, source_type text, resource text)
language plpgsql security definer set search_path = '' as $$
declare
  j public.sync_jobs;
begin
  select * into j from public.sync_jobs where id = p_job_id;
  if not found or j.status <> 'running' or j.attempt is distinct from p_attempt
    or j.leased_by is distinct from session_user or j.lease_until <= clock_timestamp()
    or not marcom_private.worker_connection_is_active(j.tenant_id, j.connection_id, j.resource, j.partition_key) then
    raise exception 'Active provider lease unavailable for this attempt' using errcode = '42501';
  end if;
  return query
  select a.tenant_id, a.connection_id, a.provider, a.asset_id, a.currency, a.source_timezone, a.source_type, j.resource
  from marcom_private.provider_assets a
  join public.platform_connections c on (c.tenant_id, c.id) = (a.tenant_id, a.connection_id)
  where (a.tenant_id, a.connection_id, a.asset_id) = (j.tenant_id, j.connection_id, j.partition_key)
    and (a.source_type <> 'live' or (a.live_read_verified_at <= clock_timestamp() and c.auth_ref is not null))
    and ((j.resource = 'provider.ads' and a.provider in ('meta', 'google', 'tiktok'))
      or (j.resource in ('provider.orders', 'provider.refunds') and a.provider in ('shopee', 'tiktok_shop', 'kiotviet')));
  if not found then
    raise exception 'Provider asset or resource outside job scope' using errcode = '42501';
  end if;
end
$$;

create function marcom_private.finish_provider_sync(
  p_job_id uuid, p_attempt integer, p_daily jsonb, p_records jsonb,
  p_cursor text, p_watermark timestamptz
)
returns integer language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  j public.sync_jobs;
  a marcom_private.provider_assets;
  daily_changed integer;
  records_changed integer;
  previous_watermark timestamptz;
  expected_watermark timestamptz;
begin
  perform 1 from marcom_private.provider_job_asset(p_job_id, p_attempt);
  select * into strict j from public.sync_jobs where id = p_job_id;
  select c.watermark into previous_watermark
  from public.sync_checkpoints c
  where (c.tenant_id, c.connection_id, c.resource, c.partition_key) =
    (j.tenant_id, j.connection_id, j.resource, j.partition_key);
  expected_watermark := case when p_cursor is null then greatest(coalesce(previous_watermark, '-infinity'::timestamptz),
    ((j.window_end + 1)::timestamp at time zone 'UTC') - interval '1 second') end;
  if p_watermark is distinct from expected_watermark or (p_watermark is not null and not isfinite(p_watermark)) then
    raise exception 'Provider watermark does not match the job window' using errcode = '22023';
  end if;
  -- Finish fences the attempt and holds the connection/job locks. Checkpoint and row writes are atomic.
  perform marcom_private.finish_leased_job(p_job_id, p_attempt, 'succeeded', null, p_cursor, p_watermark);
  select ap.* into a
  from marcom_private.provider_assets ap
  join public.platform_connections c on (c.tenant_id, c.id) = (ap.tenant_id, ap.connection_id)
  where (ap.tenant_id, ap.connection_id, ap.asset_id) = (j.tenant_id, j.connection_id, j.partition_key)
    and (ap.source_type <> 'live' or (ap.live_read_verified_at <= clock_timestamp() and c.auth_ref is not null))
  for share of ap;
  if not found or j.resource not in ('provider.ads', 'provider.orders', 'provider.refunds') then
    raise exception 'Provider asset or resource outside job scope' using errcode = '42501';
  end if;
  if j.window_start is null or j.window_end is null or j.window_end - j.window_start > 6
    or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = a.source_timezone)
    or j.resource <> 'provider.ads' and a.provider in ('meta', 'google', 'tiktok')
    or j.resource = 'provider.ads' and a.provider not in ('meta', 'google', 'tiktok') then
    raise exception 'Invalid provider job window or configuration' using errcode = '22023';
  end if;
  if jsonb_typeof(p_daily) is distinct from 'array' or jsonb_typeof(p_records) is distinct from 'array' then
    raise exception 'Expected provider arrays' using errcode = '22023';
  end if;
  if jsonb_array_length(p_daily) > 100 or jsonb_array_length(p_records) > 250
    or octet_length(p_records::text) + octet_length(p_daily::text) > 1048576
    or length(p_cursor) > 16384
    or (j.resource <> 'provider.ads' and jsonb_array_length(p_daily) <> 0) then
    raise exception 'Provider batch exceeds scope or size limits' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_daily) as d(asset_id text, currency text, source_timezone text, source_date date)
    where (d.asset_id, d.currency, d.source_timezone) is distinct from (a.asset_id, a.currency, a.source_timezone)
      or d.source_date is null or d.source_date not between j.window_start and j.window_end
  ) then
    raise exception 'Provider daily record outside account, date, currency or timezone scope' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_records) as r(asset_id text, kind text, currency text, items jsonb)
    where r.asset_id is distinct from a.asset_id or (r.currency is not null and r.currency <> a.currency)
      or r.kind is null or not (
        (j.resource = 'provider.ads' and r.kind in ('account', 'campaign')) or
        (j.resource = 'provider.orders' and r.kind = 'order') or
        (j.resource = 'provider.refunds' and r.kind = 'refund')
      )
      or case when r.items is null then false
        when jsonb_typeof(r.items) <> 'array' then true
        else jsonb_array_length(r.items) > 200 or exists (
          select 1 from jsonb_array_elements(r.items) as item(value)
          where jsonb_typeof(item.value) <> 'object'
            or case when jsonb_typeof(item.value) = 'object' then
              (item.value - array['itemId', 'modelId', 'quantity']) <> '{}'::jsonb
              or coalesce(jsonb_typeof(item.value->'itemId'), 'null') not in ('string', 'null')
              or coalesce(jsonb_typeof(item.value->'modelId'), 'null') not in ('string', 'null')
              or coalesce(jsonb_typeof(item.value->'quantity'), 'null') not in ('number', 'null')
              else false end
        ) end
  ) then
    raise exception 'Provider evidence outside asset, currency or resource scope' using errcode = '22023';
  end if;

  insert into public.ad_performance_daily as d (
    tenant_id, connection_id, source_name, account_id, source_date, source_timezone, currency, spend,
    impressions, clicks, platform_conversions, platform_value, source_type, provider_asset_id
  )
  select a.tenant_id, a.connection_id, a.provider, a.asset_id, x.source_date, a.source_timezone, a.currency,
    x.spend, x.impressions, x.clicks, x.platform_conversions, x.platform_value, a.source_type, a.asset_id
  from jsonb_to_recordset(p_daily) as x(asset_id text, source_timezone text, currency text, source_date date, spend numeric, impressions bigint, clicks bigint,
    platform_conversions numeric, platform_value numeric)
  on conflict (tenant_id, connection_id, source_name, account_id, source_date) do update set
    source_timezone = excluded.source_timezone, currency = excluded.currency,
    spend = excluded.spend, impressions = excluded.impressions, clicks = excluded.clicks,
    platform_conversions = excluded.platform_conversions, platform_value = excluded.platform_value,
    ingested_at = clock_timestamp()
  where (d.source_timezone, d.currency, d.spend, d.impressions, d.clicks, d.platform_conversions, d.platform_value)
    is distinct from (excluded.source_timezone, excluded.currency, excluded.spend, excluded.impressions,
      excluded.clicks, excluded.platform_conversions, excluded.platform_value);
  get diagnostics daily_changed = row_count;

  insert into public.provider_evidence as d (
    tenant_id, connection_id, provider, asset_id, source_type, kind, external_id, external_order_id,
    source_label, source_status, currency, source_timezone, source_total, placed_at, paid_at, source_updated_at, items
  )
  select a.tenant_id, a.connection_id, a.provider, a.asset_id, a.source_type, r.kind, r.external_id,
    r.external_order_id, r.source_label, r.source_status, r.currency, a.source_timezone,
    r.source_total, r.placed_at, r.paid_at, r.source_updated_at, r.items
  from jsonb_to_recordset(p_records) as r(kind text, external_id text, external_order_id text,
    source_label text, source_status text, currency text, source_total numeric, placed_at timestamptz, paid_at timestamptz,
    source_updated_at timestamptz, items jsonb)
  on conflict (tenant_id, connection_id, asset_id, kind, external_id) do update set
    external_order_id = excluded.external_order_id, source_label = excluded.source_label,
    source_status = excluded.source_status, currency = excluded.currency, source_timezone = excluded.source_timezone,
    source_total = excluded.source_total, placed_at = excluded.placed_at, paid_at = excluded.paid_at,
    source_updated_at = excluded.source_updated_at, items = excluded.items, ingested_at = clock_timestamp()
  where (d.source_updated_at is null or excluded.source_updated_at >= d.source_updated_at)
    and (d.external_order_id, d.source_label, d.source_status, d.currency, d.source_timezone, d.source_total,
      d.placed_at, d.paid_at, d.source_updated_at, d.items)
    is distinct from (excluded.external_order_id, excluded.source_label, excluded.source_status, excluded.currency,
      excluded.source_timezone, excluded.source_total, excluded.placed_at, excluded.paid_at, excluded.source_updated_at, excluded.items);
  get diagnostics records_changed = row_count;

  return daily_changed + records_changed;
end
$$;
revoke all on function marcom_private.provider_job_asset(uuid, integer),
  marcom_private.finish_provider_sync(uuid, integer, jsonb, jsonb, text, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function marcom_private.provider_job_asset(uuid, integer),
  marcom_private.finish_provider_sync(uuid, integer, jsonb, jsonb, text, timestamptz) to marcom_job_worker;

commit;
