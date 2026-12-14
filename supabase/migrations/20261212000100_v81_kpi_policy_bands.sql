begin;

alter table public.kpi_targets add column if not exists warning_max numeric;

create or replace view public.v_kpi_targets with (security_invoker = true) as
select * from public.kpi_targets;

create or replace function marcom_private.validate_kpi_policy_band()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Scalar targets keep the V6 table contract; these checks apply only to bands.
  if new.warning_max is null then return new; end if;
  if new.kpi_code not in ('pl_pct', 'cost_per_c2b', 'cost_per_c3') or new.comparison_op <> 'lte'
    or (new.kpi_code = 'pl_pct' and lower(new.unit) not in ('fraction', '%', 'percent', 'percentage'))
    or (new.kpi_code <> 'pl_pct' and lower(new.unit) <> 'vnd')
    or new.target_value::text in ('NaN', 'Infinity', '-Infinity')
    or new.warning_max::text in ('NaN', 'Infinity', '-Infinity')
    or new.target_value < 0 or new.warning_max < new.target_value
    or new.effective_to < new.effective_from then
    raise exception 'Ngưỡng hoặc khoảng hiệu lực KPI không hợp lệ.' using errcode = '23514';
  end if;

  if new.is_provisional then return new; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.tenant_id::text || ':' || new.kpi_code, 0));
  if exists (
    select 1 from public.kpi_targets k
    where k.tenant_id = new.tenant_id and k.kpi_code = new.kpi_code and k.id <> new.id
      and k.warning_max is not null and not k.is_provisional
      and lower(btrim(k.platform)) = lower(btrim(new.platform))
      and lower(btrim(k.product_code)) = lower(btrim(new.product_code))
      and lower(btrim(k.market_code)) = lower(btrim(new.market_code))
      and lower(btrim(k.marketer_code)) = lower(btrim(new.marketer_code))
      and lower(btrim(k.sale_code)) = lower(btrim(new.sale_code))
      and daterange(k.effective_from, k.effective_to, '[]') && daterange(new.effective_from, new.effective_to, '[]')
  ) then
    raise exception 'Đã có ngưỡng KPI cùng phạm vi trong khoảng hiệu lực này.' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function marcom_private.validate_kpi_policy_band() from public, anon, authenticated, service_role;

drop trigger if exists kpi_policy_band_validation on public.kpi_targets;
create trigger kpi_policy_band_validation
before insert or update on public.kpi_targets
for each row execute function marcom_private.validate_kpi_policy_band();

create or replace function public.manage_v6_kpi_target(
  p_tenant_id uuid,
  p_action text,
  p_item jsonb
)
returns jsonb
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_uid uuid;
  v_id uuid;
begin
  v_uid := marcom_private.session_user_id();
  if v_uid is null or not exists (
    select 1 from public.memberships m where m.tenant_id = p_tenant_id and m.user_id = v_uid and m.status = 'active' and m.role in ('admin', 'operator')
  ) then raise exception 'Operator/admin required' using errcode = '42501'; end if;

  if p_action = 'delete' then
    delete from public.kpi_targets where tenant_id = p_tenant_id and id = (p_item->>'id')::uuid;
    if not found then
      raise exception 'KPI target not found' using errcode = 'P0002';
    end if;
    return jsonb_build_object('deleted', true, 'id', p_item->>'id');
  end if;

  if nullif(p_item->>'id', '') is null then
    insert into public.kpi_targets (
      tenant_id, kpi_code, label, target_value, comparison_op, unit,
      product_code, platform, market_code, marketer_code, sale_code,
      effective_from, effective_to, is_provisional, warning_max
    ) values (
      p_tenant_id, p_item->>'kpi_code', p_item->>'label', (p_item->>'target_value')::numeric,
      coalesce(nullif(p_item->>'comparison_op', ''), 'lte'), coalesce(nullif(p_item->>'unit', ''), 'VND'),
      coalesce(nullif(p_item->>'product_code', ''), 'all'), coalesce(nullif(p_item->>'platform', ''), 'all'),
      coalesce(nullif(p_item->>'market_code', ''), 'all'), coalesce(nullif(p_item->>'marketer_code', ''), 'all'),
      coalesce(nullif(p_item->>'sale_code', ''), 'all'),
      coalesce(nullif(p_item->>'effective_from', '')::date, current_date),
      nullif(p_item->>'effective_to', '')::date,
      coalesce((p_item->>'is_provisional')::boolean, false),
      nullif(p_item->>'warning_max', '')::numeric
    ) returning id into v_id;
  else
    update public.kpi_targets set
      kpi_code = p_item->>'kpi_code', label = p_item->>'label', target_value = (p_item->>'target_value')::numeric,
      comparison_op = coalesce(nullif(p_item->>'comparison_op', ''), comparison_op),
      unit = coalesce(nullif(p_item->>'unit', ''), unit),
      product_code = coalesce(nullif(p_item->>'product_code', ''), product_code),
      platform = coalesce(nullif(p_item->>'platform', ''), platform),
      market_code = coalesce(nullif(p_item->>'market_code', ''), market_code),
      marketer_code = coalesce(nullif(p_item->>'marketer_code', ''), marketer_code),
      sale_code = coalesce(nullif(p_item->>'sale_code', ''), sale_code),
      effective_from = coalesce(nullif(p_item->>'effective_from', '')::date, effective_from),
      effective_to = nullif(p_item->>'effective_to', '')::date,
      is_provisional = coalesce((p_item->>'is_provisional')::boolean, is_provisional),
      warning_max = case when p_item ? 'warning_max' then nullif(p_item->>'warning_max', '')::numeric else warning_max end,
      updated_at = clock_timestamp()
    where tenant_id = p_tenant_id and id = (p_item->>'id')::uuid
    returning id into v_id;
    if not found then
      raise exception 'KPI target not found' using errcode = 'P0002';
    end if;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

commit;
