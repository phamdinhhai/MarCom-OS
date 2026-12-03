"""Generate one transactional SQL test from the same CSV parser used by the CLI."""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from csv_import import read_csv

root = Path(__file__).resolve().parent / "fixtures" / "csv"
ads, ads_rejected = read_csv("ads", root / "ads.csv")
sales, sales_rejected = read_csv("sales", root / "sales.csv")
assert len(ads) == 3 and [row["line"] for row in ads_rejected] == [4, 5]
assert len(sales) == 5 and [row["line"] for row in sales_rejected] == [4]
assert ads[1]["platform_conversions"] is None
assert sales[-2]["refund_amount"] is None


def sql_json(records):
    return "'" + json.dumps(records).replace("'", "''") + "'::jsonb"


print(f"""
begin;
insert into auth.users (id) values
  ('22222222-2222-4222-8222-222222222222'), ('33333333-3333-4333-8333-333333333333'),
  ('44444444-4444-4444-8444-444444444444');
insert into public.organizations (id, name, base_currency, reporting_timezone) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Tenant A', 'VND', 'Asia/Ho_Chi_Minh'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Tenant B', 'VND', 'Asia/Ho_Chi_Minh');
insert into public.memberships (tenant_id, user_id, role) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '22222222-2222-4222-8222-222222222222', 'operator'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '33333333-3333-4333-8333-333333333333', 'viewer'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '44444444-4444-4444-8444-444444444444', 'operator');
insert into public.platform_connections (id, tenant_id, provider, status) values
  ('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'csv', 'active'),
  ('bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'csv', 'active');
insert into marcom_private.csv_sales_sources values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', 'synthetic-pos', 'store-1');

set local role authenticated;
set local request.jwt.claims = '{{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}}';

do $test$
declare
  a uuid := 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  b uuid := 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb';
  ads jsonb := {sql_json(ads)};
  sales jsonb := {sql_json(sales)};
begin
  if public.import_csv_rows(a, 'ads', ads) <> 3 then raise exception 'ads import count'; end if;
  if public.import_csv_rows(a, 'sales', sales) <> 5 then raise exception 'sales import count'; end if;
  if public.import_csv_rows(a, 'ads', ads) <> 0 or public.import_csv_rows(a, 'sales', sales) <> 0 then
    raise exception 'existing rows changed on replay';
  end if;
  begin
    perform public.import_csv_rows(b, 'ads', ads);
    raise exception 'cross-tenant import allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.import_csv_rows(a, 'sales', jsonb_set(sales, '{{0,store_id}}', '"mirrored-pos"'));
    raise exception 'mirrored source import allowed';
  exception when insufficient_privilege then null;
  end;
  if (select count(*) from public.orders where source_type = 'csv') <> 5 then
    raise exception 'label or count incorrect';
  end if;
end
$test$;

do $test$
declare
  overview public.v_marketing_overview%rowtype;
begin
  select * into strict overview from public.v_marketing_overview where report_date = '2026-12-01' and currency = 'VND';
  if overview.net_revenue is distinct from 470000000::numeric
    or overview.spend is distinct from 100000000::numeric
    or overview.mer is distinct from 4.7::numeric
    or overview.contribution_profit is distinct from 80000000::numeric
    or overview.paid_orders is distinct from 1::bigint then
    raise exception 'reconciliation failed';
  end if;
  select * into strict overview from public.v_marketing_overview where report_date = '2026-12-02' and currency = 'VND';
  if overview.spend is distinct from 0::numeric or overview.mer is not null
    or overview.contribution_profit is not null or overview.orders_with_known_costs <> 0 then
    raise exception 'zero spend or missing costs treated incorrectly';
  end if;
  select * into strict overview from public.v_marketing_overview where report_date = '2026-12-03' and currency = 'USD';
  if overview.spend is not null or overview.mer is not null or overview.ads_rows_unaligned is distinct from 1::numeric then
    raise exception 'unaligned timezone or currency included in MER';
  end if;
  select * into strict overview from public.v_marketing_overview where report_date = '2026-12-04' and currency = 'VND';
  if overview.net_revenue is not null or overview.spend is not null or overview.mer is not null then
    raise exception 'missing refund or ad cover treated as zero';
  end if;
end
$test$;

select source_type, report_date, currency, spend, net_revenue, round(mer, 2) as mer,
  contribution_profit, paid_orders, orders_with_known_refunds, orders_with_known_costs
from public.v_marketing_overview
order by report_date, currency;

set local request.jwt.claims = '{{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}}';
do $test$
begin
  begin
    perform public.import_csv_rows('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', 'ads', '[]');
    raise exception 'viewer imported data';
  exception when insufficient_privilege then null;
  end;
end
$test$;

set local request.jwt.claims = '{{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}}';
do $test$
begin
  if exists (select 1 from public.v_marketing_overview) then
    raise exception 'report leaked to another tenant';
  end if;
end
$test$;
rollback;
\echo CSV-01 and DATA-01 fixture assertions passed
""")
