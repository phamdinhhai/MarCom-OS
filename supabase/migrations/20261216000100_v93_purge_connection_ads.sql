-- V9.3: Tenant-scoped atomic purge of stale/disconnected Ads connection data
-- Removes rows belonging to a deleted connection_id, deselected account_ids,
-- or orphaned previous connections of the same provider without touching other providers or business data.

create or replace function public.purge_v5_connection_ads(
  p_tenant_id uuid,
  p_connection_id uuid default null,
  p_provider text default null,
  p_keep_account_ids text[] default null,
  p_purge_other_connections boolean default false
)
returns jsonb
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_uid uuid;
  v_entities_deleted integer := 0;
  v_facts_deleted integer := 0;
  v_breakdowns_deleted integer := 0;
  v_perf_deleted integer := 0;
  v_camp_daily_deleted integer := 0;
  v_ent_perf_deleted integer := 0;
  v_assets_deleted integer := 0;
  v_rows integer := 0;
begin
  v_uid := marcom_private.session_user_id();
  if v_uid is null or not exists (
    select 1 from public.memberships m
    where m.tenant_id = p_tenant_id and m.user_id = v_uid
      and m.status = 'active' and m.role in ('admin', 'operator')
  ) then
    raise exception 'Operator or admin access required to purge connection ads data' using errcode = '42501';
  end if;

  if p_provider is not null and p_provider not in ('meta', 'tiktok', 'google') then
    raise exception 'Invalid provider %', p_provider using errcode = '22023';
  end if;

  if p_connection_id is null and not p_purge_other_connections then
    raise exception 'p_connection_id is required when p_purge_other_connections is false' using errcode = '22023';
  end if;

  -- Mode A: Purge all rows for other (stale/deleted) connections of this provider
  if p_purge_other_connections then
    if p_provider is null then
      raise exception 'p_provider is required when p_purge_other_connections is true' using errcode = '22023';
    end if;

    delete from public.ad_breakdown_daily
    where tenant_id = p_tenant_id
      and provider = p_provider
      and (p_connection_id is null or connection_id <> p_connection_id);
    get diagnostics v_rows = row_count; v_breakdowns_deleted := v_breakdowns_deleted + v_rows;

    delete from public.ad_fact_daily
    where tenant_id = p_tenant_id
      and provider = p_provider
      and (p_connection_id is null or connection_id <> p_connection_id);
    get diagnostics v_rows = row_count; v_facts_deleted := v_facts_deleted + v_rows;

    delete from public.ad_entities
    where tenant_id = p_tenant_id
      and provider = p_provider
      and (p_connection_id is null or connection_id <> p_connection_id);
    get diagnostics v_rows = row_count; v_entities_deleted := v_entities_deleted + v_rows;

    delete from public.ad_entity_performance
    where tenant_id = p_tenant_id
      and provider = p_provider
      and (p_connection_id is null or connection_id <> p_connection_id);
    get diagnostics v_rows = row_count; v_ent_perf_deleted := v_ent_perf_deleted + v_rows;

    delete from public.ad_campaign_daily
    where tenant_id = p_tenant_id
      and provider = p_provider
      and (p_connection_id is null or connection_id <> p_connection_id);
    get diagnostics v_rows = row_count; v_camp_daily_deleted := v_camp_daily_deleted + v_rows;

    delete from public.ad_performance_daily
    where tenant_id = p_tenant_id
      and source_name = p_provider
      and (p_connection_id is null or connection_id <> p_connection_id);
    get diagnostics v_rows = row_count; v_perf_deleted := v_perf_deleted + v_rows;

    delete from public.provider_evidence
    where tenant_id = p_tenant_id
      and provider = p_provider
      and (p_connection_id is null or connection_id <> p_connection_id);

    delete from marcom_private.provider_assets
    where tenant_id = p_tenant_id
      and provider = p_provider
      and (p_connection_id is null or connection_id <> p_connection_id);
    get diagnostics v_rows = row_count; v_assets_deleted := v_assets_deleted + v_rows;
  end if;

  -- Mode B: Purge rows of p_connection_id (entire connection if p_keep_account_ids is null, else deselected accounts only)
  if p_connection_id is not null and (not p_purge_other_connections or p_keep_account_ids is not null) then
    delete from public.ad_breakdown_daily
    where tenant_id = p_tenant_id
      and connection_id = p_connection_id
      and (p_provider is null or provider = p_provider)
      and (p_keep_account_ids is null or not (account_id = any(p_keep_account_ids)));
    get diagnostics v_rows = row_count; v_breakdowns_deleted := v_breakdowns_deleted + v_rows;

    delete from public.ad_fact_daily
    where tenant_id = p_tenant_id
      and connection_id = p_connection_id
      and (p_provider is null or provider = p_provider)
      and (p_keep_account_ids is null or not (account_id = any(p_keep_account_ids)));
    get diagnostics v_rows = row_count; v_facts_deleted := v_facts_deleted + v_rows;

    delete from public.ad_entities
    where tenant_id = p_tenant_id
      and connection_id = p_connection_id
      and (p_provider is null or provider = p_provider)
      and (p_keep_account_ids is null or not (account_id = any(p_keep_account_ids)));
    get diagnostics v_rows = row_count; v_entities_deleted := v_entities_deleted + v_rows;

    delete from public.ad_entity_performance
    where tenant_id = p_tenant_id
      and connection_id = p_connection_id
      and (p_provider is null or provider = p_provider)
      and (p_keep_account_ids is null or not (account_id = any(p_keep_account_ids)));
    get diagnostics v_rows = row_count; v_ent_perf_deleted := v_ent_perf_deleted + v_rows;

    delete from public.ad_campaign_daily
    where tenant_id = p_tenant_id
      and connection_id = p_connection_id
      and (p_provider is null or provider = p_provider)
      and (p_keep_account_ids is null or not (account_id = any(p_keep_account_ids)));
    get diagnostics v_rows = row_count; v_camp_daily_deleted := v_camp_daily_deleted + v_rows;

    delete from public.ad_performance_daily
    where tenant_id = p_tenant_id
      and connection_id = p_connection_id
      and (p_provider is null or source_name = p_provider)
      and (p_keep_account_ids is null or not (account_id = any(p_keep_account_ids)));
    get diagnostics v_rows = row_count; v_perf_deleted := v_perf_deleted + v_rows;

    delete from public.provider_evidence
    where tenant_id = p_tenant_id
      and connection_id = p_connection_id
      and (p_provider is null or provider = p_provider)
      and (p_keep_account_ids is null or not (asset_id = any(p_keep_account_ids)));

    delete from marcom_private.provider_assets
    where tenant_id = p_tenant_id
      and connection_id = p_connection_id
      and (p_provider is null or provider = p_provider)
      and (p_keep_account_ids is null or not (asset_id = any(p_keep_account_ids)));
    get diagnostics v_rows = row_count; v_assets_deleted := v_assets_deleted + v_rows;
  end if;

  return jsonb_build_object(
    'purged', true,
    'entities_deleted', v_entities_deleted,
    'facts_deleted', v_facts_deleted,
    'breakdowns_deleted', v_breakdowns_deleted,
    'performance_daily_deleted', v_perf_deleted,
    'campaign_daily_deleted', v_camp_daily_deleted,
    'entity_performance_deleted', v_ent_perf_deleted,
    'assets_deleted', v_assets_deleted
  );
end;
$$;

revoke all on function public.purge_v5_connection_ads(uuid, uuid, text, text[], boolean) from public;
grant execute on function public.purge_v5_connection_ads(uuid, uuid, text, text[], boolean) to authenticated;
