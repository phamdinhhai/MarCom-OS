begin;

create view public.v_ads_daily with (security_invoker = true) as
select tenant_id, source_date as report_date, source_timezone as reporting_timezone, currency,
  sum(spend) as spend, count(*) as ad_account_rows, min(ingested_at) as oldest_ads_ingested_at,
  case when count(impressions) = count(*) then sum(impressions) end as impressions,
  case when count(clicks) = count(*) then sum(clicks) end as clicks,
  case when count(platform_conversions) = count(*) then sum(platform_conversions) end as platform_conversions,
  case when count(platform_value) = count(*) then sum(platform_value) end as platform_value
from public.ad_performance_daily
group by tenant_id, source_date, source_timezone, currency;

create view public.v_revenue_daily with (security_invoker = true) as
select o.tenant_id, (o.paid_at at time zone org.reporting_timezone)::date as report_date,
  org.reporting_timezone, o.currency,
  count(*) as paid_orders, count(o.refund_amount) as orders_with_known_refunds,
  sum(o.gross) as gross_sales,
  case when count(o.refund_amount) = count(*) then sum(o.gross - o.refund_amount) end as net_revenue,
  count(*) filter (where o.net_cogs is not null and o.fees is not null and o.other_variable_cost is not null) as orders_with_known_costs,
  case when count(o.net_cogs) = count(*) and count(o.fees) = count(*) and count(o.other_variable_cost) = count(*)
    then sum(o.net_cogs + o.fees + o.other_variable_cost) end as non_ad_costs,
  min(o.ingested_at) as oldest_sales_ingested_at
from public.orders o
join public.organizations org on org.id = o.tenant_id
where o.status in ('paid', 'fulfilled', 'partially_refunded', 'refunded')
group by o.tenant_id, (o.paid_at at time zone org.reporting_timezone)::date, org.reporting_timezone, o.currency;

create view public.v_marketing_overview with (security_invoker = true) as
with ads_by_scope as (
  select a.tenant_id, a.report_date, a.currency, org.reporting_timezone,
    sum(a.ad_account_rows) filter (where a.reporting_timezone = org.reporting_timezone) as ad_account_rows,
    sum(a.ad_account_rows) filter (where a.reporting_timezone <> org.reporting_timezone) as ads_rows_unaligned,
    sum(a.spend) filter (where a.reporting_timezone = org.reporting_timezone) as spend,
    min(a.oldest_ads_ingested_at) filter (where a.reporting_timezone = org.reporting_timezone) as oldest_ads_ingested_at
  from public.v_ads_daily a
  join public.organizations org on org.id = a.tenant_id
  group by a.tenant_id, a.report_date, a.currency, org.reporting_timezone
)
select tenant_id, report_date, currency, reporting_timezone, 'csv'::text as source_type,
  a.spend, r.gross_sales, r.net_revenue,
  case when a.ads_rows_unaligned is null then r.net_revenue / nullif(a.spend, 0) end as mer,
  case when a.ads_rows_unaligned is null then r.net_revenue - r.non_ad_costs - a.spend end as contribution_profit,
  a.ad_account_rows, a.ads_rows_unaligned, r.paid_orders, r.orders_with_known_refunds,
  r.orders_with_known_costs, a.oldest_ads_ingested_at, r.oldest_sales_ingested_at
from ads_by_scope a
full join public.v_revenue_daily r using (tenant_id, report_date, currency, reporting_timezone);

revoke all on public.v_ads_daily, public.v_revenue_daily, public.v_marketing_overview
  from public, anon, authenticated, service_role;
grant select on public.v_ads_daily, public.v_revenue_daily, public.v_marketing_overview to authenticated;

commit;
