begin;

select gen_random_uuid()::text as worker_password \gset
create role marcom_test_worker login in role marcom_job_worker password :'worker_password';
insert into public.organizations (id, name, base_currency) values
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'Worker Tenant', 'VND'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'Other Tenant', 'VND');
insert into public.platform_connections (id, tenant_id, provider, status) values
  ('cccccccc-1111-4111-8111-cccccccccccc', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'meta', 'active'),
  ('dddddddd-1111-4111-8111-dddddddddddd', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'meta', 'active');
insert into marcom_private.worker_scopes values
  ('marcom_test_worker', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'cccccccc-1111-4111-8111-cccccccccccc', 'ads', 'default');

commit;
\setenv PGPASSWORD :worker_password
\connect - marcom_test_worker 127.0.0.1
do $test$
declare
  tenant_a uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  conn_a uuid := 'cccccccc-1111-4111-8111-cccccccccccc';
  first_id uuid;
  claimed record;
begin
  begin
    perform marcom_private.enqueue_sync_job(
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'dddddddd-1111-4111-8111-dddddddddddd', 'ads', 'default', 'bad'
    );
    raise exception 'worker queued job for another tenant';
  exception when insufficient_privilege then null;
  end;
  begin
    perform auth_ref from public.platform_connections;
    raise exception 'worker login read vault references directly';
  exception when insufficient_privilege then null;
  end;

  first_id := marcom_private.enqueue_sync_job(tenant_a, conn_a, 'ads', 'default', 'job-1');
  if marcom_private.enqueue_sync_job(tenant_a, conn_a, 'ads', 'default', 'job-1') <> first_id then
    raise exception 'duplicate enqueue created a new job';
  end if;
  begin
    perform marcom_private.enqueue_sync_job(tenant_a, conn_a, 'ads', 'default', 'job-1', '2026-12-01');
    raise exception 'different payload reused idempotency key';
  exception when invalid_parameter_value then null;
  end;

  select * into strict claimed from marcom_private.claim_sync_job(tenant_a, conn_a, 'ads', 'default', 60);
  if claimed.job_id <> first_id or claimed.attempt <> 1 or claimed.cursor is not null then
    raise exception 'first claim invalid';
  end if;
  perform marcom_private.enqueue_sync_job(tenant_a, conn_a, 'ads', 'default', 'job-2');
  if exists (select 1 from marcom_private.claim_sync_job(tenant_a, conn_a, 'ads', 'default')) then
    raise exception 'partition leased twice';
  end if;
  begin
    perform marcom_private.finish_sync_job(first_id, 1, 'failed', 'rate_limit', 'bad-cursor');
    raise exception 'failed attempt updated checkpoint';
  exception when invalid_parameter_value then null;
  end;
  perform marcom_private.finish_sync_job(first_id, 1, 'failed', 'rate_limit');
  perform marcom_private.replay_sync_job(first_id);
  select * into strict claimed from marcom_private.claim_sync_job(tenant_a, conn_a, 'ads', 'default');
  if claimed.job_id <> first_id or claimed.attempt <> 2 or claimed.cursor is not null then
    raise exception 'retry changed identity or advanced checkpoint';
  end if;
  begin
    perform marcom_private.finish_sync_job(first_id, 1, 'succeeded', null, 'old-cursor');
    raise exception 'stale retry completed another attempt';
  exception when insufficient_privilege then null;
  end;
  perform marcom_private.finish_sync_job(first_id, 2, 'succeeded', null, 'new-cursor', '2026-12-01T00:00:00Z');
  select * into strict claimed from marcom_private.claim_sync_job(tenant_a, conn_a, 'ads', 'default');
  if claimed.cursor is distinct from 'new-cursor' or claimed.watermark is distinct from '2026-12-01T00:00:00Z'::timestamptz then
    raise exception 'successful attempt did not commit checkpoint';
  end if;
  perform marcom_private.finish_sync_job(claimed.job_id, claimed.attempt, 'failed', 'permission');
  begin
    perform marcom_private.replay_sync_job(claimed.job_id);
    raise exception 'permission failure replayed';
  exception when insufficient_privilege then null;
  end;
end
$test$;
\connect - postgres /run/postgresql

update public.platform_connections set status = 'revoked' where id = 'cccccccc-1111-4111-8111-cccccccccccc';
\connect - marcom_test_worker 127.0.0.1
do $test$
begin
  begin
    perform marcom_private.claim_sync_job('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'cccccccc-1111-4111-8111-cccccccccccc', 'ads', 'default');
    raise exception 'revoked connection was accessible';
  exception when insufficient_privilege then null;
  end;
end
$test$;
\connect - postgres /run/postgresql
\setenv PGPASSWORD

\echo JOB-01 ledger assertions passed
