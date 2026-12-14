begin;

insert into auth.users (id) values ('10000000-0000-0000-0000-000000008103');
insert into public.organizations (id, name, base_currency) values
  ('10000000-0000-0000-0000-000000008100', 'Disposable KPI test', 'VND'),
  ('10000000-0000-0000-0000-000000008101', 'Other KPI test tenant', 'VND');
insert into public.memberships (tenant_id, user_id, role, status) values
  ('10000000-0000-0000-0000-000000008100', '10000000-0000-0000-0000-000000008103', 'operator', 'active');

insert into public.kpi_targets (id, tenant_id, kpi_code, label, unit, platform, target_value, warning_max, effective_from)
values ('10000000-0000-0000-0000-000000008102', '10000000-0000-0000-0000-000000008101', 'pl_pct', 'Other tenant policy', '%', 'meta', 27, 30, '2026-12-01');

insert into public.kpi_targets (tenant_id, kpi_code, label, unit, platform, target_value, warning_max, effective_from, effective_to)
values
  ('10000000-0000-0000-0000-000000008100', 'pl_pct', 'Old scalar', '%', 'meta', 27, null, '2026-12-01', null),
  ('10000000-0000-0000-0000-000000008100', 'pl_pct', 'Meta', '%', 'meta', 27, 30, '2026-12-01', '2026-12-05'),
  ('10000000-0000-0000-0000-000000008100', 'pl_pct', 'Meta later', '%', 'meta', 26, 29, '2026-12-06', null),
  ('10000000-0000-0000-0000-000000008100', 'pl_pct', 'Global', '%', 'all', 28, 30, '2026-12-01', null);

do $$
begin
  begin
    insert into public.kpi_targets (tenant_id, kpi_code, label, unit, platform, target_value, warning_max, effective_from, effective_to)
    values ('10000000-0000-0000-0000-000000008100', 'pl_pct', 'Overlap on inclusive final day', '%', ' META ', 26, 31, '2026-12-05', '2026-12-05');
    raise exception 'Expected an overlap rejection';
  exception when check_violation then null;
  end;
  begin
    insert into public.kpi_targets (tenant_id, kpi_code, label, unit, target_value, warning_max, effective_from)
    values ('10000000-0000-0000-0000-000000008100', 'pl_pct', 'Invalid units', 'VND', 28, 30, '2026-12-01');
    raise exception 'Expected invalid PL unit rejection';
  exception when check_violation then null;
  end;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000008103', true);

do $$
declare
  tenant constant uuid := '10000000-0000-0000-0000-000000008100';
  other_tenant constant uuid := '10000000-0000-0000-0000-000000008101';
  legacy_item constant jsonb := '{"kpi_code":"custom_roas","label":"Legacy ROAS","comparison_op":"gte","unit":"ratio","target_value":2}';
  action text;
  target_id uuid;
  result jsonb;
  legacy_id uuid;
begin
  foreach action in array array['delete', 'upsert'] loop
    foreach target_id in array array['10000000-0000-0000-0000-000000008104'::uuid, '10000000-0000-0000-0000-000000008102'::uuid] loop
      begin
        perform public.manage_v6_kpi_target(tenant, action, legacy_item || jsonb_build_object('id', target_id));
        raise exception 'Expected not-found for % of absent or out-of-tenant KPI target %', action, target_id;
      exception when no_data_found then
        if sqlerrm <> 'KPI target not found' then raise; end if;
      end;
    end loop;

    begin
      perform public.manage_v6_kpi_target(other_tenant, action, legacy_item || '{"id":"10000000-0000-0000-0000-000000008102"}'::jsonb);
      raise exception 'Expected authorization failure on direct % request for other tenant', action;
    exception when insufficient_privilege then null;
    end;

    begin
      perform public.manage_v6_kpi_target(tenant, action, legacy_item || '{"id":"not-a-uuid"}'::jsonb);
      raise exception 'Expected UUID error on % with malformed ID', action;
    exception when invalid_text_representation then null;
    end;
  end loop;

  begin
    perform public.manage_v6_kpi_target(tenant, 'delete', '{}'::jsonb);
    raise exception 'Expected not-found for delete with omitted ID';
  exception when no_data_found then
    if sqlerrm <> 'KPI target not found' then raise; end if;
  end;

  begin
    perform public.manage_v6_kpi_target(tenant, 'upsert', legacy_item || '{"comparison_op":"lte","unit":"VND","warning_max":3}'::jsonb);
    raise exception 'Expected policy constraint to reject a band on an unsupported KPI';
  exception when check_violation then null;
  end;

  result := public.manage_v6_kpi_target(tenant, 'upsert', legacy_item);
  legacy_id := (result->>'id')::uuid;
  if result->'ok' is distinct from 'true'::jsonb or legacy_id is null then
    raise exception 'Expected a successful no-band legacy KPI insert, got %', result;
  end if;

  result := public.manage_v6_kpi_target(tenant, 'upsert', legacy_item || jsonb_build_object('id', legacy_id, 'target_value', 3));
  if result is distinct from jsonb_build_object('ok', true, 'id', legacy_id) or not exists (
    select 1 from public.v_kpi_targets
    where id = legacy_id and tenant_id = tenant and kpi_code = 'custom_roas'
      and comparison_op = 'gte' and unit = 'ratio' and target_value = 3 and warning_max is null
  ) then
    raise exception 'Expected a successful no-band legacy KPI update, got %', result;
  end if;

  result := public.manage_v6_kpi_target(tenant, 'delete', jsonb_build_object('id', legacy_id));
  if result is distinct from jsonb_build_object('deleted', true, 'id', legacy_id)
    or exists (select 1 from public.kpi_targets where id = legacy_id) then
    raise exception 'Expected a successful local KPI delete, got %', result;
  end if;
end;
$$;

reset role;
do $$
begin
  if not exists (
    select 1 from public.kpi_targets where id = '10000000-0000-0000-0000-000000008102'
      and tenant_id = '10000000-0000-0000-0000-000000008101' and kpi_code = 'pl_pct'
      and target_value = 27 and warning_max = 30
  ) then
    raise exception 'Other tenant KPI target was changed or deleted';
  end if;
end;
$$;

rollback;
\echo V8.1 KPI policy band assertions passed
