begin;

select gen_random_uuid()::text as provider_password \gset
create role marcom_provider_worker login in role marcom_job_worker password :'provider_password';
insert into public.organizations(id, name, base_currency) values
 ('ffffffff-eeee-4eee-8eee-ffffffffeeee', 'Provider fixture tenant', 'VND');
insert into public.platform_connections(id, tenant_id, provider, status) values
 ('ffffffff-1111-4111-8111-ffffffffeeee', 'ffffffff-eeee-4eee-8eee-ffffffffeeee', 'meta', 'active'),
 ('ffffffff-2222-4222-8222-ffffffffeeee', 'ffffffff-eeee-4eee-8eee-ffffffffeeee', 'shopee', 'active');
insert into marcom_private.provider_assets(tenant_id, connection_id, provider, asset_id, currency, source_timezone, source_type) values
 ('ffffffff-eeee-4eee-8eee-ffffffffeeee', 'ffffffff-1111-4111-8111-ffffffffeeee', 'meta', '123', 'VND', 'Asia/Ho_Chi_Minh', 'provider_fixture'),
 ('ffffffff-eeee-4eee-8eee-ffffffffeeee', 'ffffffff-2222-4222-8222-ffffffffeeee', 'shopee', 'shop-1', 'VND', 'Asia/Ho_Chi_Minh', 'provider_fixture');
insert into marcom_private.worker_scopes(database_login, tenant_id, connection_id, resource, partition_key) values
 ('marcom_provider_worker', 'ffffffff-eeee-4eee-8eee-ffffffffeeee', 'ffffffff-1111-4111-8111-ffffffffeeee', 'provider.ads', '123'),
 ('marcom_provider_worker', 'ffffffff-eeee-4eee-8eee-ffffffffeeee', 'ffffffff-2222-4222-8222-ffffffffeeee', 'provider.orders', 'shop-1'),
 ('marcom_provider_worker', 'ffffffff-eeee-4eee-8eee-ffffffffeeee', 'ffffffff-2222-4222-8222-ffffffffeeee', 'provider.refunds', 'shop-1');

commit;
\setenv PGPASSWORD :provider_password
\connect - marcom_provider_worker 127.0.0.1

do $test$
declare
  ads_job uuid;
  order_job uuid;
  refund_job uuid;
  claimed record;
  changed integer;
  daily jsonb := '[{"asset_id":"123","source_timezone":"Asia/Ho_Chi_Minh","currency":"VND","source_date":"2026-12-01","spend":"321000","impressions":1000,"clicks":80,"platform_conversions":null,"platform_value":"654000"}]';
begin
  begin
    perform marcom_private.enqueue_sync_job(
      'ffffffff-eeee-4eee-8eee-ffffffffeeee', 'ffffffff-1111-4111-8111-ffffffffeeee',
      'provider.ads', 'another-account', 'wrong-asset', '2026-12-01', '2026-12-01');
    raise exception 'Unscoped provider asset was allowed';
  exception when insufficient_privilege then null;
  end;
  ads_job := marcom_private.enqueue_sync_job(
    'ffffffff-eeee-4eee-8eee-ffffffffeeee', 'ffffffff-1111-4111-8111-ffffffffeeee',
    'provider.ads', '123', 'meta-fixture-1', '2026-12-01', '2026-12-01');
  select * into strict claimed from marcom_private.claim_sync_job(
    'ffffffff-eeee-4eee-8eee-ffffffffeeee', 'ffffffff-1111-4111-8111-ffffffffeeee', 'provider.ads', '123');
  begin
    perform marcom_private.finish_sync_job(ads_job, claimed.attempt, 'succeeded', null, null, '2026-12-01T23:59:59Z');
    raise exception 'Ledger-only provider completion was allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform marcom_private.finish_provider_sync(ads_job, claimed.attempt, daily,
      '[{"asset_id":"123","kind":"campaign"}]', null, '2026-12-01T23:59:59Z');
    raise exception 'Invalid provider evidence unexpectedly persisted';
  exception when not_null_violation then null;
  end;
  changed := marcom_private.finish_provider_sync(ads_job, claimed.attempt,
    daily,
    '[{"asset_id":"123","kind":"campaign","external_id":"campaign-1","currency":"VND","source_label":"Fixture campaign","source_status":"PAUSED","source_updated_at":"2026-12-01T05:00:00Z"}]'::jsonb,
    null, '2026-12-01T23:59:59Z');
  if changed <> 2 then raise exception 'Meta fixture first write count'; end if;
  begin
    perform marcom_private.finish_provider_sync(ads_job, claimed.attempt, '[]', '[]', null, '2026-12-01T23:59:59Z');
    raise exception 'Stale provider completion was allowed';
  exception when insufficient_privilege then null;
  end;

  order_job := marcom_private.enqueue_sync_job(
    'ffffffff-eeee-4eee-8eee-ffffffffeeee', 'ffffffff-2222-4222-8222-ffffffffeeee',
    'provider.orders', 'shop-1', 'shopee-fixture-1', '2026-12-01', '2026-12-01');
  select * into strict claimed from marcom_private.claim_sync_job(
    'ffffffff-eeee-4eee-8eee-ffffffffeeee', 'ffffffff-2222-4222-8222-ffffffffeeee', 'provider.orders', 'shop-1');
  changed := marcom_private.finish_provider_sync(order_job, claimed.attempt, '[]'::jsonb,
    '[{"asset_id":"shop-1","kind":"order","external_id":"order-1","source_label":"Shopee order","source_status":"COMPLETED","currency":"VND","source_total":"500000","placed_at":"2026-12-01T03:00:00Z","paid_at":"2026-12-01T03:01:00Z","source_updated_at":"2026-12-01T04:00:00Z","items":[{"itemId":"3","modelId":"SKU-3","quantity":1}]}]'::jsonb,
    null, '2026-12-01T23:59:59Z');
  if changed <> 1 then raise exception 'Shopee order fixture write count'; end if;

  refund_job := marcom_private.enqueue_sync_job(
    'ffffffff-eeee-4eee-8eee-ffffffffeeee', 'ffffffff-2222-4222-8222-ffffffffeeee',
    'provider.refunds', 'shop-1', 'shopee-refund-1', '2026-12-01', '2026-12-01');
  select * into strict claimed from marcom_private.claim_sync_job(
    'ffffffff-eeee-4eee-8eee-ffffffffeeee', 'ffffffff-2222-4222-8222-ffffffffeeee', 'provider.refunds', 'shop-1');
  changed := marcom_private.finish_provider_sync(refund_job, claimed.attempt, '[]'::jsonb,
    '[{"asset_id":"shop-1","kind":"refund","external_id":"return-1","external_order_id":"order-1","source_label":"Shopee return request","source_status":"COMPLETED","currency":"VND","source_updated_at":"2026-12-01T05:00:00Z","items":null}]'::jsonb,
    null, '2026-12-01T23:59:59Z');
  if changed <> 1 then raise exception 'Shopee refund fixture write count'; end if;
end
$test$;

\set asset_tenant 'ffffffff-eeee-4eee-8eee-ffffffffeeee'
\set asset_conn 'ffffffff-1111-4111-8111-ffffffffeeee'
select marcom_private.enqueue_sync_job(:'asset_tenant', :'asset_conn',
  'provider.ads', '123', 'revoke-fixture', '2026-12-02', '2026-12-02') as revoke_job \gset
select attempt as revoke_attempt from marcom_private.claim_provider_job(:'revoke_job') \gset

\connect - postgres /run/postgresql
update public.platform_connections set status = 'revoked', revoked_at = clock_timestamp() where id = :'asset_conn';
\connect - marcom_provider_worker 127.0.0.1
select set_config('marcom.test_job_id', :'revoke_job', false);
select set_config('marcom.test_attempt', :'revoke_attempt', false);
do $test$
begin
  begin
    perform marcom_private.finish_provider_sync(current_setting('marcom.test_job_id')::uuid,
      current_setting('marcom.test_attempt')::integer, '[]', '[]', null, '2026-12-02T23:59:59Z');
    raise exception 'Revoked provider connection completion was allowed';
  exception when insufficient_privilege then null;
  end;
end
$test$;

\connect - postgres /run/postgresql
do $test$
begin
  if (select count(*) from public.ad_performance_daily where source_type = 'provider_fixture' and account_id = '123') <> 1
    or (select count(*) from public.provider_evidence where provider = 'shopee' and source_type = 'provider_fixture') <> 2 then
    raise exception 'Unexpected durable provider rows';
  end if;
  if exists (select 1 from public.v_marketing_overview where tenant_id = 'ffffffff-eeee-4eee-8eee-ffffffffeeee')
    or exists (select 1 from public.v_provider_commerce where settled_total is not null) then
    raise exception 'Unsettled evidence entered revenue reporting';
  end if;
  if (select watermark from public.sync_checkpoints where connection_id = 'ffffffff-1111-4111-8111-ffffffffeeee')
      is distinct from '2026-12-01T23:59:59Z'::timestamptz then
    raise exception 'Revoked sync altered provider checkpoint';
  end if;
end
$test$;
select source_type, spend, platform_value from public.v_provider_ads_daily
 where tenant_id = 'ffffffff-eeee-4eee-8eee-ffffffffeeee' and account_id = '123';
select kind, source_total, settled_total from public.v_provider_commerce
 where tenant_id = 'ffffffff-eeee-4eee-8eee-ffffffffeeee' and provider = 'shopee'
 order by kind, external_id;

\setenv PGPASSWORD
\echo Provider persistence assertions passed
