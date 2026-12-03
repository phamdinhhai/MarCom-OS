begin;

-- The existing atomic writer still requires live_read_verified_at for live output.
alter table marcom_private.provider_assets drop constraint provider_assets_check,
  add constraint provider_assets_verification_origin check (
    live_read_verified_at is null or (source_type = 'live' and isfinite(live_read_verified_at))
  );

grant select (asset_id, currency, source_timezone) on marcom_private.provider_assets to authenticated;
create view public.v_integration_assets with (security_invoker = true) as
select tenant_id, connection_id, provider, asset_id, currency, source_timezone, source_type, live_read_verified_at
from marcom_private.provider_assets;
revoke all on public.v_integration_assets from public, anon, authenticated, service_role;
grant select on public.v_integration_assets to authenticated;

create function public.set_integration_connection(
  p_tenant_id uuid, p_connection_id uuid, p_asset_id text, p_connect boolean
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.memberships
  where tenant_id = p_tenant_id and user_id = marcom_private.session_user_id()
    and role = 'admin' and status = 'active'
  for share;
  if not found or p_connect is null then
    raise exception 'Integration administrator required' using errcode = '42501';
  end if;

  update public.platform_connections c
  set status = case when p_connect then 'active' else 'revoked' end,
      revoked_at = case when p_connect then null else clock_timestamp() end
  where (c.tenant_id, c.id) = (p_tenant_id, p_connection_id)
    and c.revoked_at is null
    and exists (
      select 1 from marcom_private.provider_assets a
      where (a.tenant_id, a.connection_id, a.asset_id) = (p_tenant_id, p_connection_id, p_asset_id)
        and (not p_connect or a.source_type = 'live')
    )
    and (
      (p_connect and c.status = 'pending' and nullif(btrim(c.auth_ref), '') is not null
        and (c.expires_at is null or c.expires_at > clock_timestamp()))
      or (not p_connect and c.status in ('active', 'pending', 'expired', 'blocked'))
    );
  if not found then
    raise exception 'Integration transition unavailable' using errcode = '42501';
  end if;
  return true;
end
$$;
revoke all on function public.set_integration_connection(uuid, uuid, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.set_integration_connection(uuid, uuid, text, boolean) to authenticated;

create view public.v_provider_commerce_detail with (security_invoker = true) as
select tenant_id, connection_id, provider, asset_id, source_type, kind, external_id, external_order_id,
  (coalesce(placed_at, source_updated_at) at time zone source_timezone)::date as report_date,
  source_status, currency, source_total, null::numeric as settled_total, jsonb_array_length(items) as item_rows,
  ingested_at, paid_at
from public.provider_evidence where kind in ('order', 'refund');
revoke all on public.v_provider_commerce_detail from public, anon, authenticated, service_role;
grant select on public.v_provider_commerce_detail to authenticated;

-- Keep item quantities at the order source and day grain. Evidence can include
-- unpaid or cancelled orders, so this view reports activity and completeness.
create view public.v_provider_product_activity with (security_invoker = true) as
select e.tenant_id, e.connection_id, e.provider, e.asset_id, e.source_type,
  (e.placed_at at time zone e.source_timezone)::date as report_date,
  item.value->>'itemId' as item_id, item.value->>'modelId' as model_id,
  count(distinct e.external_id) as order_rows,
  count(*) filter (where jsonb_typeof(item.value->'quantity') = 'number') as rows_with_quantity,
  count(*) as item_rows,
  case when bool_and(coalesce(jsonb_typeof(item.value->'quantity') = 'number', false))
    then sum((item.value->>'quantity')::numeric)
      filter (where jsonb_typeof(item.value->'quantity') = 'number') end as reported_units
from public.provider_evidence e
cross join lateral jsonb_array_elements(e.items) item(value)
where e.kind = 'order' and e.placed_at is not null and item.value->>'itemId' is not null
group by e.tenant_id, e.connection_id, e.provider, e.asset_id, e.source_type,
  (e.placed_at at time zone e.source_timezone)::date, item.value->>'itemId', item.value->>'modelId';
revoke all on public.v_provider_product_activity from public, anon, authenticated, service_role;
grant select on public.v_provider_product_activity to authenticated;

commit;
