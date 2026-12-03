begin;

create schema marcom_private;
revoke all on schema marcom_private from public;

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  base_currency text not null check (base_currency ~ '^[A-Z]{3}$'),
  reporting_timezone text not null default 'UTC'
    check (timezone(reporting_timezone, '2000-01-01T00:00:00Z'::timestamptz) is not null)
);

create table public.memberships (
  tenant_id uuid not null references public.organizations(id),
  user_id uuid not null references auth.users(id),
  role text not null check (role in ('admin', 'operator', 'viewer', 'approver')),
  status text not null default 'active' check (status in ('active', 'invited', 'suspended')),
  primary key (tenant_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id, tenant_id);

create table public.platform_connections (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.organizations(id),
  provider text not null check (btrim(provider) <> ''),
  auth_ref text,
  scopes text[] not null default '{}',
  expires_at timestamptz,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'expired', 'revoked', 'blocked')),
  revoked_at timestamptz,
  unique (tenant_id, id),
  check (provider <> 'csv' or auth_ref is null)
);
comment on column public.platform_connections.auth_ref is 'Server-side vault reference';

create table public.sync_jobs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  connection_id uuid not null,
  resource text not null check (btrim(resource) <> ''),
  partition_key text not null default 'default',
  window_start date,
  window_end date,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'succeeded', 'partial', 'failed', 'blocked')),
  attempt integer not null default 0 check (attempt >= 0),
  lease_until timestamptz,
  error_category text,
  metrics jsonb not null default '{}',
  idempotency_key text not null check (btrim(idempotency_key) <> ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, connection_id, idempotency_key),
  foreign key (tenant_id, connection_id) references public.platform_connections (tenant_id, id),
  check (window_start <= window_end)
);
create index sync_jobs_queue_idx on public.sync_jobs (status, created_at)
  where status in ('queued', 'running');

create table public.sync_checkpoints (
  tenant_id uuid not null,
  connection_id uuid not null,
  resource text not null,
  partition_key text not null default 'default',
  cursor text,
  watermark timestamptz,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, connection_id, resource, partition_key),
  foreign key (tenant_id, connection_id) references public.platform_connections (tenant_id, id)
);

-- auth.uid() on older database images reads the scalar PostgREST GUC.
-- Current PostgREST sends verified claims in request.jwt.claims.
create function marcom_private.session_user_id()
returns uuid language sql stable set search_path = '' as $$
  select coalesce(auth.uid(), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid)
$$;

-- SECURITY INVOKER. membership RLS exposes only the caller's active membership.
create function marcom_private.is_active_member(p_tenant_id uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.memberships
    where tenant_id = p_tenant_id and user_id = (select marcom_private.session_user_id()) and status = 'active'
  )
$$;

revoke all on function marcom_private.session_user_id(), marcom_private.is_active_member(uuid)
  from public, anon, authenticated, service_role;
grant usage on schema marcom_private to authenticated;
grant execute on function marcom_private.session_user_id(), marcom_private.is_active_member(uuid) to authenticated;

alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.platform_connections enable row level security;
alter table public.sync_jobs enable row level security;
alter table public.sync_checkpoints enable row level security;

create policy memberships_own on public.memberships for select to authenticated
  using (user_id = (select marcom_private.session_user_id()) and status = 'active');
create policy organizations_members on public.organizations for select to authenticated
  using (marcom_private.is_active_member(id));
create policy connections_members on public.platform_connections for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
create policy jobs_members on public.sync_jobs for select to authenticated
  using (marcom_private.is_active_member(tenant_id));

-- Supabase can grant API roles default table privileges. Set the boundary explicitly.
revoke all on public.organizations, public.memberships, public.platform_connections,
  public.sync_jobs, public.sync_checkpoints from public, anon, authenticated, service_role;
grant select on public.organizations, public.memberships to authenticated;
grant select (id, tenant_id, provider, scopes, expires_at, status, revoked_at)
  on public.platform_connections to authenticated;
grant select (id, tenant_id, connection_id, resource, partition_key, window_start, window_end,
  status, attempt, lease_until, error_category, created_at, updated_at)
  on public.sync_jobs to authenticated;

commit;
