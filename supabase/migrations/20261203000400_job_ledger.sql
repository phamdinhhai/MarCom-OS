begin;

create role marcom_job_worker nologin;
grant usage on schema marcom_private to marcom_job_worker;

create table marcom_private.worker_scopes (
  database_login name not null,
  tenant_id uuid not null,
  connection_id uuid not null,
  resource text not null,
  partition_key text not null default 'default',
  primary key (database_login, tenant_id, connection_id, resource, partition_key),
  foreign key (tenant_id, connection_id) references public.platform_connections (tenant_id, id)
);
revoke all on marcom_private.worker_scopes from public, anon, authenticated, service_role;

-- A leased attempt is fenced by (job ID, attempt, login). A retry keeps the same job ID.
alter table public.sync_jobs add column leased_by name;
create index sync_jobs_partition_idx on public.sync_jobs
  (tenant_id, connection_id, resource, partition_key, created_at)
  where status in ('queued', 'running');
create unique index sync_jobs_one_running_per_partition on public.sync_jobs
  (tenant_id, connection_id, resource, partition_key) where status = 'running';

create function marcom_private.worker_connection_is_active(
  p_tenant_id uuid, p_connection_id uuid, p_resource text, p_partition_key text
)
returns boolean language sql volatile set search_path = '' as $$
  select exists (
    select 1
    from marcom_private.worker_scopes s
    join public.platform_connections c on (c.tenant_id, c.id) = (s.tenant_id, s.connection_id)
    where s.database_login = session_user
      and (s.tenant_id, s.connection_id, s.resource, s.partition_key) =
          (p_tenant_id, p_connection_id, p_resource, p_partition_key)
      and c.status = 'active' and c.revoked_at is null and (c.expires_at is null or c.expires_at > clock_timestamp())
    for share of s, c
  )
$$;

create function marcom_private.enqueue_sync_job(
  p_tenant_id uuid, p_connection_id uuid, p_resource text, p_partition_key text,
  p_idempotency_key text, p_window_start date default null, p_window_end date default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  job public.sync_jobs;
begin
  if not marcom_private.worker_connection_is_active(p_tenant_id, p_connection_id, p_resource, p_partition_key) then
    raise exception 'Worker connection unavailable' using errcode = '42501';
  end if;

  insert into public.sync_jobs (tenant_id, connection_id, resource, partition_key, idempotency_key, window_start, window_end, created_at)
  values (p_tenant_id, p_connection_id, p_resource, p_partition_key, p_idempotency_key, p_window_start, p_window_end, clock_timestamp())
  on conflict (tenant_id, connection_id, idempotency_key) do nothing
  returning * into job;

  if not found then
    select * into strict job from public.sync_jobs
    where (tenant_id, connection_id, idempotency_key) = (p_tenant_id, p_connection_id, p_idempotency_key);
    if (job.resource, job.partition_key, job.window_start, job.window_end)
        is distinct from (p_resource, p_partition_key, p_window_start, p_window_end) then
      raise exception 'Idempotency key already used for another payload' using errcode = '22023';
    end if;
  end if;
  return job.id;
end
$$;

create function marcom_private.claim_sync_job(
  p_tenant_id uuid, p_connection_id uuid, p_resource text, p_partition_key text, p_lease_seconds integer default 300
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

create function marcom_private.finish_sync_job(
  p_job_id uuid, p_attempt integer, p_status text, p_error_category text default null,
  p_cursor text default null, p_watermark timestamptz default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  job public.sync_jobs;
begin
  if p_status is null or p_status not in ('succeeded', 'partial', 'failed', 'blocked')
    or (p_status <> 'succeeded' and (p_cursor is not null or p_watermark is not null)) then
    raise exception 'Invalid completion status or checkpoint' using errcode = '22023';
  end if;

  select * into job from public.sync_jobs where id = p_job_id;
  if not found or not marcom_private.worker_connection_is_active(job.tenant_id, job.connection_id, job.resource, job.partition_key) then
    raise exception 'Active lease unavailable for this attempt' using errcode = '42501';
  end if;
  select * into job from public.sync_jobs where id = p_job_id for update;
  if not found or job.status <> 'running' or job.attempt is distinct from p_attempt
    or job.leased_by is distinct from session_user or job.lease_until <= clock_timestamp() then
    raise exception 'Active lease unavailable for this attempt' using errcode = '42501';
  end if;

  if p_status = 'succeeded' and (p_cursor is not null or p_watermark is not null) then
    insert into public.sync_checkpoints as c (tenant_id, connection_id, resource, partition_key, cursor, watermark)
    values (job.tenant_id, job.connection_id, job.resource, job.partition_key, p_cursor, p_watermark)
    on conflict (tenant_id, connection_id, resource, partition_key) do update
      set cursor = excluded.cursor, watermark = coalesce(excluded.watermark, c.watermark),
        updated_at = clock_timestamp()
      where c.watermark is null or excluded.watermark is null or excluded.watermark >= c.watermark;
    if not found then
      raise exception 'Checkpoint watermark cannot move backward' using errcode = '22023';
    end if;
  end if;

  update public.sync_jobs set status = p_status, error_category = p_error_category,
    lease_until = null, leased_by = null, updated_at = clock_timestamp() where id = p_job_id;
end
$$;

create function marcom_private.replay_sync_job(p_job_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.sync_jobs j set status = 'queued', error_category = null, updated_at = clock_timestamp()
  where j.id = p_job_id and j.status in ('failed', 'partial') and j.attempt < 5
    and j.error_category in ('rate_limit', 'transient', 'lease_expired')
    and marcom_private.worker_connection_is_active(j.tenant_id, j.connection_id, j.resource, j.partition_key);
  if not found then
    raise exception 'Job is outside scope or ineligible for replay' using errcode = '42501';
  end if;
end
$$;

revoke all on function marcom_private.worker_connection_is_active(uuid, uuid, text, text),
  marcom_private.enqueue_sync_job(uuid, uuid, text, text, text, date, date),
  marcom_private.claim_sync_job(uuid, uuid, text, text, integer),
  marcom_private.finish_sync_job(uuid, integer, text, text, text, timestamptz),
  marcom_private.replay_sync_job(uuid)
  from public, anon, authenticated, service_role;
grant execute on function marcom_private.enqueue_sync_job(uuid, uuid, text, text, text, date, date),
  marcom_private.claim_sync_job(uuid, uuid, text, text, integer),
  marcom_private.finish_sync_job(uuid, integer, text, text, text, timestamptz),
  marcom_private.replay_sync_job(uuid) to marcom_job_worker;

commit;
