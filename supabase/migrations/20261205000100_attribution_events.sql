begin;

create table public.attribution_events (
  tenant_id uuid not null,
  connection_id uuid not null,
  event_id text not null check (length(btrim(event_id)) between 1 and 128),
  schema_version text not null check (schema_version = '1.0.0'),
  event_type text not null check (event_type in ('lead', 'conversation', 'touchpoint', 'order', 'payment')),
  occurred_at timestamptz not null check (isfinite(occurred_at)),
  reference_id text not null check (length(btrim(reference_id)) between 1 and 256),
  source text check (source is null or length(source) <= 128),
  order_reference text check (order_reference is null or length(order_reference) <= 256),
  payment_status text check (payment_status is null or length(payment_status) <= 64),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  amount numeric check (amount is null or (amount >= 0 and scale(amount) <= 6)),
  payload jsonb not null,
  ingested_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, connection_id, event_id),
  foreign key (tenant_id, connection_id) references public.platform_connections (tenant_id, id)
);
alter table public.attribution_events enable row level security;
create policy attribution_events_operators on public.attribution_events for select to authenticated
  using (exists (select 1 from public.memberships m where m.tenant_id = attribution_events.tenant_id
    and m.user_id = marcom_private.session_user_id() and m.status = 'active'
    and m.role in ('admin', 'operator', 'approver')));
revoke all on public.attribution_events from public, anon, authenticated, service_role;
grant select on public.attribution_events to authenticated;

create table public.attribution_results (
  tenant_id uuid not null,
  canonical_order_id text not null,
  model_version text not null,
  touchpoint_event_id text,
  allocated_revenue numeric not null check (allocated_revenue >= 0 and scale(allocated_revenue) <= 6),
  unattributed_revenue numeric not null check (unattributed_revenue >= 0 and scale(unattributed_revenue) <= 6),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  evidence text not null check (evidence in ('exact_source_order_reference', 'unmatched')),
  run_id text not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, canonical_order_id, model_version, run_id),
  foreign key (tenant_id) references public.organizations(id)
);
alter table public.attribution_results enable row level security;
create policy attribution_results_members on public.attribution_results for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.attribution_results from public, anon, authenticated, service_role;
grant select on public.attribution_results to authenticated;

create view public.v_attribution_summary with (security_invoker = true) as
select tenant_id, model_version, run_id, currency,
  sum(allocated_revenue) as allocated_revenue,
  sum(unattributed_revenue) as unattributed_revenue,
  count(*) as order_rows,
  max(created_at) as last_run_at
from public.attribution_results
group by tenant_id, model_version, run_id, currency;
revoke all on public.v_attribution_summary from public, anon, authenticated, service_role;
grant select on public.v_attribution_summary to authenticated;

create function public.ingest_attribution_events(p_connection_id uuid, p_events jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  connection_tenant uuid;
  changed integer;
begin
  if jsonb_typeof(p_events) is distinct from 'array' or jsonb_array_length(p_events) not between 1 and 500 then
    raise exception 'Invalid attribution event batch' using errcode = '22023';
  end if;
  select c.tenant_id into connection_tenant
  from public.platform_connections c join public.memberships m on m.tenant_id = c.tenant_id
  where c.id = p_connection_id and c.status = 'active' and c.revoked_at is null
    and m.user_id = marcom_private.session_user_id() and m.status = 'active' and m.role in ('admin', 'operator')
  for share of c, m;
  if not found then raise exception 'Attribution connection unavailable' using errcode = '42501'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_events) as r(schemaVersion text, eventId text, eventType text, occurredAt text, referenceId text)
    where r.schemaVersion <> '1.0.0' or r.eventId is null or r.eventType not in ('lead','conversation','touchpoint','order','payment')
      or r.occurredAt is null or r.referenceId is null
  ) then raise exception 'Invalid attribution event envelope' using errcode = '22023'; end if;
  insert into public.attribution_events (tenant_id, connection_id, event_id, schema_version, event_type, occurred_at,
    reference_id, source, order_reference, payment_status, currency, amount, payload)
  select connection_tenant, p_connection_id, r.eventId, r.schemaVersion, r.eventType, r.occurredAt::timestamptz,
    r.referenceId, r.source, r.orderReference, r.paymentStatus, r.currency, r.amount::numeric, r.payload
  from jsonb_to_recordset(p_events) as r(schemaVersion text, eventId text, eventType text, occurredAt text,
    referenceId text, source text, orderReference text, paymentStatus text, currency text, amount text, payload jsonb)
  on conflict (tenant_id, connection_id, event_id) do update set payload = excluded.payload
    where public.attribution_events.payload = excluded.payload;
  get diagnostics changed = row_count;
  if exists (
    select 1 from jsonb_to_recordset(p_events) as r(eventId text, payload jsonb)
    join public.attribution_events e on (e.tenant_id, e.connection_id, e.event_id) = (connection_tenant, p_connection_id, r.eventId)
    where e.payload is distinct from r.payload
  ) then raise exception 'Conflicting attribution event replay' using errcode = '22023'; end if;
  return changed;
end
$$;
revoke all on function public.ingest_attribution_events(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.ingest_attribution_events(uuid, jsonb) to authenticated;

commit;
