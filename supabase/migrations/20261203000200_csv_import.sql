begin;

create unique index platform_connections_one_csv_per_tenant
  on public.platform_connections (tenant_id) where provider = 'csv';

-- The fallback uses a single explicit sales ledger per tenant to exclude mirrors.
create table marcom_private.csv_sales_sources (
  tenant_id uuid primary key,
  connection_id uuid not null,
  source_name text not null check (length(btrim(source_name)) between 1 and 128),
  store_id text not null check (length(btrim(store_id)) between 1 and 128),
  unique (tenant_id, connection_id, source_name, store_id),
  foreign key (tenant_id, connection_id) references public.platform_connections (tenant_id, id)
);
revoke all on marcom_private.csv_sales_sources from public, anon, authenticated, service_role;

create table public.ad_performance_daily (
  tenant_id uuid not null,
  connection_id uuid not null,
  source_name text not null check (length(btrim(source_name)) between 1 and 128),
  account_id text not null check (length(btrim(account_id)) between 1 and 128),
  source_date date not null check (isfinite(source_date)),
  source_timezone text not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  spend numeric not null check (spend between 0 and 999999999999999999.999999 and scale(spend) <= 6),
  impressions bigint check (impressions >= 0),
  clicks bigint check (clicks >= 0),
  platform_conversions numeric check (platform_conversions between 0 and 999999999999999999.999999 and scale(platform_conversions) <= 6),
  platform_value numeric check (platform_value between 0 and 999999999999999999.999999 and scale(platform_value) <= 6),
  source_type text not null default 'csv' check (source_type = 'csv'),
  ingested_at timestamptz not null default now(),
  primary key (tenant_id, connection_id, source_name, account_id, source_date),
  foreign key (tenant_id, connection_id) references public.platform_connections (tenant_id, id)
);

create table public.orders (
  tenant_id uuid not null,
  connection_id uuid not null,
  source_name text not null check (length(btrim(source_name)) between 1 and 128),
  store_id text not null check (length(btrim(store_id)) between 1 and 128),
  external_order_id text not null check (length(btrim(external_order_id)) between 1 and 128),
  status text not null check (status in ('pending', 'unpaid', 'paid', 'fulfilled', 'partially_refunded', 'refunded', 'cancelled')),
  placed_at timestamptz not null check (isfinite(placed_at)),
  paid_at timestamptz check (isfinite(paid_at) and paid_at >= placed_at),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  gross numeric not null check (gross between 0 and 999999999999999999.999999 and scale(gross) <= 6),
  refund_amount numeric check (refund_amount between 0 and gross and scale(refund_amount) <= 6),
  net_cogs numeric check (net_cogs between 0 and 999999999999999999.999999 and scale(net_cogs) <= 6),
  fees numeric check (fees between 0 and 999999999999999999.999999 and scale(fees) <= 6),
  other_variable_cost numeric check (other_variable_cost between 0 and 999999999999999999.999999 and scale(other_variable_cost) <= 6),
  source_type text not null default 'csv' check (source_type = 'csv'),
  ingested_at timestamptz not null default now(),
  primary key (tenant_id, connection_id, source_name, store_id, external_order_id),
  foreign key (tenant_id, connection_id, source_name, store_id)
    references marcom_private.csv_sales_sources (tenant_id, connection_id, source_name, store_id),
  check (status in ('pending', 'unpaid', 'cancelled') or paid_at is not null),
  check (status <> 'refunded' or refund_amount = gross),
  check (status <> 'partially_refunded' or (refund_amount > 0 and refund_amount < gross))
);

alter table public.ad_performance_daily enable row level security;
alter table public.orders enable row level security;
create policy ads_members on public.ad_performance_daily for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
create policy orders_members on public.orders for select to authenticated
  using (marcom_private.is_active_member(tenant_id));

revoke all on public.ad_performance_daily, public.orders from public, anon, authenticated, service_role;
grant select on public.ad_performance_daily, public.orders to authenticated;

-- Connection ownership and active membership provide the tenant scope.
create function public.import_csv_rows(p_connection_id uuid, p_kind text, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
set timezone = 'UTC'
as $$
declare
  connection_tenant uuid;
  changed_rows integer;
begin
  select c.tenant_id into connection_tenant
  from public.platform_connections c
  join public.memberships m on m.tenant_id = c.tenant_id
  where c.id = p_connection_id and c.provider = 'csv' and c.status = 'active'
    and c.revoked_at is null and (c.expires_at is null or c.expires_at > now())
    and m.user_id = marcom_private.session_user_id() and m.status = 'active' and m.role in ('admin', 'operator')
  for share of c, m;

  if not found then
    raise exception 'CSV connection unavailable' using errcode = '42501';
  end if;

  if p_kind is null or p_kind not in ('ads', 'sales')
    or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'Invalid CSV import payload' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 1000 or octet_length(p_rows::text) > 2097152 then
    raise exception 'CSV import payload exceeds row or byte limits' using errcode = '22023';
  end if;

  if p_kind = 'ads' then
    if exists (
      select 1
      from jsonb_to_recordset(p_rows) as r(source_timezone text)
      where not exists (select 1 from pg_catalog.pg_timezone_names tz where tz.name = r.source_timezone)
    ) then
      raise exception 'Unknown source timezone' using errcode = '22023';
    end if;
    insert into public.ad_performance_daily as d (
      tenant_id, connection_id, source_name, account_id, source_date, source_timezone,
      currency, spend, impressions, clicks, platform_conversions, platform_value
    )
    select connection_tenant, p_connection_id, r.source_name, r.account_id, r.source_date,
      r.source_timezone, r.currency, r.spend, r.impressions, r.clicks, r.platform_conversions, r.platform_value
    from jsonb_to_recordset(p_rows) as r(
      source_name text, account_id text, source_date date, source_timezone text, currency text,
      spend numeric, impressions bigint, clicks bigint, platform_conversions numeric, platform_value numeric
    )
    on conflict (tenant_id, connection_id, source_name, account_id, source_date) do update
      set source_timezone = excluded.source_timezone, currency = excluded.currency, spend = excluded.spend,
        impressions = excluded.impressions, clicks = excluded.clicks,
        platform_conversions = excluded.platform_conversions, platform_value = excluded.platform_value,
        ingested_at = now()
      where (d.source_timezone, d.currency, d.spend, d.impressions, d.clicks, d.platform_conversions, d.platform_value)
        is distinct from (excluded.source_timezone, excluded.currency, excluded.spend, excluded.impressions,
          excluded.clicks, excluded.platform_conversions, excluded.platform_value);
  else
    -- Prevent two simultaneous configuration changes from racing an import.
    perform 1 from marcom_private.csv_sales_sources s
    where s.tenant_id = connection_tenant and s.connection_id = p_connection_id
      and not exists (
        select 1 from jsonb_to_recordset(p_rows) as r(source_name text, store_id text)
        where (r.source_name, r.store_id) is distinct from (s.source_name, s.store_id)
      )
    for share of s;
    if not found then
      raise exception 'Rows must match the configured CSV sales source and store' using errcode = '42501';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(p_rows) as r(placed_at text, paid_at text)
      where r.placed_at is null or r.placed_at !~ 'T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$'
        or r.paid_at !~ 'T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$'
    ) then
      raise exception 'Order timestamps require an explicit offset' using errcode = '22023';
    end if;
    insert into public.orders as o (
      tenant_id, connection_id, source_name, store_id, external_order_id, status,
      placed_at, paid_at, currency, gross, refund_amount, net_cogs, fees, other_variable_cost
    )
    select connection_tenant, p_connection_id, r.source_name, r.store_id, r.external_order_id,
      r.status, r.placed_at, r.paid_at, r.currency, r.gross, r.refund_amount, r.net_cogs, r.fees, r.other_variable_cost
    from jsonb_to_recordset(p_rows) as r(
      source_name text, store_id text, external_order_id text, status text, placed_at timestamptz, paid_at timestamptz,
      currency text, gross numeric, refund_amount numeric, net_cogs numeric, fees numeric, other_variable_cost numeric
    )
    on conflict (tenant_id, connection_id, source_name, store_id, external_order_id) do update
      set status = excluded.status, placed_at = excluded.placed_at, paid_at = excluded.paid_at,
        currency = excluded.currency, gross = excluded.gross, refund_amount = excluded.refund_amount,
        net_cogs = excluded.net_cogs, fees = excluded.fees, other_variable_cost = excluded.other_variable_cost,
        ingested_at = now()
      where (o.status, o.placed_at, o.paid_at, o.currency, o.gross, o.refund_amount, o.net_cogs, o.fees, o.other_variable_cost)
        is distinct from (excluded.status, excluded.placed_at, excluded.paid_at, excluded.currency, excluded.gross,
          excluded.refund_amount, excluded.net_cogs, excluded.fees, excluded.other_variable_cost);
  end if;

  get diagnostics changed_rows = row_count;
  return changed_rows;
end
$$;

revoke all on function public.import_csv_rows(uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.import_csv_rows(uuid, text, jsonb) to authenticated;

commit;
