begin;

insert into auth.users (id) values ('11111111-1111-4111-8111-111111111111');
insert into public.organizations (id, name, base_currency) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Tenant A', 'VND'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Tenant B', 'VND');
insert into public.memberships (tenant_id, user_id, role, status) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', 'viewer', 'active'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '11111111-1111-4111-8111-111111111111', 'admin', 'suspended');
insert into public.platform_connections (id, tenant_id, provider, auth_ref) values
  ('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'meta', 'synthetic-vault-ref'),
  ('bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'meta', 'synthetic-vault-ref');
insert into public.sync_jobs (tenant_id, connection_id, resource, idempotency_key) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', 'ads', 'a'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb', 'ads', 'b');

do $$
begin
  begin
    insert into public.sync_jobs (tenant_id, connection_id, resource, idempotency_key)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb', 'ads', 'bad');
    raise exception 'cross-tenant FK accepted';
  exception when foreign_key_violation then null;
  end;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

do $$
begin
  if (select array_agg(name) from public.organizations) is distinct from array['Tenant A'] then
    raise exception 'organization scope incorrect';
  end if;
  if (select count(*) from public.memberships) <> 1
    or (select count(id) from public.platform_connections) <> 1
    or (select count(id) from public.sync_jobs) <> 1 then
    raise exception 'membership, connection or job scope incorrect';
  end if;
  begin
    perform auth_ref from public.platform_connections;
    raise exception 'authenticated role saw vault reference';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.memberships set role = 'admin';
    raise exception 'viewer escalated their privileges';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.sync_jobs (tenant_id, connection_id, resource, idempotency_key)
    values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb', 'ads', 'bad');
    raise exception 'authenticated role queued a job directly';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
set local role anon;
do $$
begin
  begin
    perform id from public.organizations;
    raise exception 'anonymous role accessed tenant data';
  exception when insufficient_privilege then null;
  end;
end $$;

rollback;
\echo DB-01 tenant isolation passed
