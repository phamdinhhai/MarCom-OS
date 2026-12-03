begin;

alter table public.organizations alter column base_currency set default 'VND',
  alter column reporting_timezone set default 'Asia/Ho_Chi_Minh';

alter table public.platform_connections add column csv_is_fixture boolean not null default false
  check (provider = 'csv' or not csv_is_fixture);
grant select (csv_is_fixture) on public.platform_connections to authenticated;

create view public.v_dashboard_orders with (security_invoker = true) as
select o.tenant_id, o.connection_id, o.source_name, o.store_id, o.external_order_id,
  (coalesce(o.paid_at, o.placed_at) at time zone org.reporting_timezone)::date as report_date,
  o.status, o.currency, o.gross, o.refund_amount, o.ingested_at,
  case when o.status in ('paid', 'fulfilled', 'partially_refunded', 'refunded')
    then o.gross - o.refund_amount end as net_revenue
from public.orders o join public.organizations org on org.id = o.tenant_id;

revoke all on public.v_dashboard_orders from public, anon, authenticated, service_role;
grant select on public.v_dashboard_orders to authenticated;

commit;
