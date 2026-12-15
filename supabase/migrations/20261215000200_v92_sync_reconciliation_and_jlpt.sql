begin;

-- Migration 20261215000200: V9.2 Live Sync Reconciliation, Product-Scoped C2B Messages,
-- and JLPT Business Data Sources (EDURA_JLPT_MARKETING_V1, EDURA_JLPT_SALE_V1).
-- Strictly additive & non-destructive: preserves all existing data, RLS policies, and live connections.

-- 1. Expand allowed template_code values on business_data_sources to include JLPT workbooks
alter table public.business_data_sources
  drop constraint if exists business_data_sources_template_code_check;

alter table public.business_data_sources
  add constraint business_data_sources_template_code_check
  check (template_code in (
    'EDURA_MARKETING_V1',
    'EDURA_SALE_V1',
    'EDURA_JLPT_MARKETING_V1',
    'EDURA_JLPT_SALE_V1'
  ));

-- 2. Add product_code to message_events so Kaiwa C2B and JLPT C2B are cleanly isolated and filterable
alter table public.message_events
  add column if not exists product_code text not null default 'kaiwa';

alter table public.message_events
  drop constraint if exists message_events_pkey;

alter table public.message_events
  add constraint message_events_pkey
  primary key (tenant_id, event_date, product_code, marketer_code, channel, tracking_key, market_code);

create index if not exists message_events_product_date_idx
  on public.message_events (tenant_id, product_code, event_date desc);

-- Refresh security-invoker view so PostgREST exposes product_code immediately
create or replace view public.v_message_events with (security_invoker = true) as
select * from public.message_events;

revoke all on public.v_message_events from public, anon, authenticated, service_role;
grant select on public.v_message_events to authenticated;

-- 3. Upgrade ingest_v6_business_sync with backward-compatible optional reconciliation parameters:
--    - Resets stale SALE:L8new receipt-only payment_status back to 'unknown' on replay.
--    - Stores product_code on message_events.
--    - Optionally prunes stale/deleted message_events buckets and shifted business_payments rows
--      ONLY when p_prune_stale = true (final chunk of a non-empty sync) and synced_at < p_sync_started_at.
--    - When EDURA_JLPT_MARKETING_V1 syncs authoritative JLPT_MKT:L8 payments, demotes duplicate
--      IMPORTRANGE MKT:L8_JLPT rows to is_authoritative = false to prevent double-counting.
drop function if exists public.ingest_v6_business_sync(
  uuid, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb
);

create or replace function public.ingest_v6_business_sync(
  p_tenant_id uuid,
  p_source jsonb,
  p_contacts jsonb default '[]'::jsonb,
  p_level_events jsonb default '[]'::jsonb,
  p_payments jsonb default '[]'::jsonb,
  p_messages jsonb default '[]'::jsonb,
  p_tracking_map jsonb default '[]'::jsonb,
  p_quality_checks jsonb default '[]'::jsonb,
  p_prune_stale boolean default false,
  p_sync_started_at timestamptz default null,
  p_min_date date default null,
  p_prune_message_product text default null,
  p_prune_payment_sheets text[] default null
)
returns jsonb
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_uid uuid;
  v_now timestamptz := clock_timestamp();
  v_source_id uuid;
  v_contacts_changed integer := 0;
  v_events_changed integer := 0;
  v_payments_changed integer := 0;
  v_messages_changed integer := 0;
  v_tracking_changed integer := 0;
  v_checks_changed integer := 0;
  v_messages_pruned integer := 0;
  v_payments_pruned integer := 0;
begin
  v_uid := marcom_private.session_user_id();
  if v_uid is null or not exists (
    select 1 from public.memberships m
    where m.tenant_id = p_tenant_id and m.user_id = v_uid
      and m.status = 'active' and m.role in ('admin', 'operator')
  ) then
    raise exception 'Operator or admin access required for V6 business ingestion' using errcode = '42501';
  end if;

  insert into public.business_data_sources (
    tenant_id, source_kind, template_code, name, spreadsheet_url, spreadsheet_id,
    auth_mode, sync_interval_minutes, status, last_synced_at, source_max_date,
    last_error, row_counts, metadata, updated_at
  ) values (
    p_tenant_id,
    coalesce(nullif(p_source->>'source_kind', ''), 'google_sheets'),
    p_source->>'template_code',
    left(coalesce(nullif(p_source->>'name', ''), p_source->>'template_code'), 200),
    nullif(p_source->>'spreadsheet_url', ''),
    nullif(p_source->>'spreadsheet_id', ''),
    coalesce(nullif(p_source->>'auth_mode', ''), 'service_account'),
    coalesce((p_source->>'sync_interval_minutes')::integer, 5),
    'connected',
    v_now,
    nullif(p_source->>'source_max_date', '')::date,
    null,
    coalesce(p_source->'row_counts', '{}'::jsonb),
    coalesce(p_source->'metadata', '{}'::jsonb),
    v_now
  )
  on conflict (tenant_id, template_code) do update set
    source_kind = excluded.source_kind,
    name = excluded.name,
    spreadsheet_url = coalesce(excluded.spreadsheet_url, public.business_data_sources.spreadsheet_url),
    spreadsheet_id = coalesce(excluded.spreadsheet_id, public.business_data_sources.spreadsheet_id),
    auth_mode = excluded.auth_mode,
    sync_interval_minutes = excluded.sync_interval_minutes,
    status = 'connected',
    last_synced_at = v_now,
    source_max_date = coalesce(excluded.source_max_date, public.business_data_sources.source_max_date),
    last_error = null,
    row_counts = public.business_data_sources.row_counts || excluded.row_counts,
    metadata = public.business_data_sources.metadata || excluded.metadata,
    updated_at = v_now
  returning id into v_source_id;

  -- Upsert deduplicated contacts (merging MKT + SALE fields cleanly without overwriting known values with null)
  insert into public.business_contacts as c (
    tenant_id, contact_key, source_id, source_group, mkt_created_at, sale_intake_at,
    marketer_code, current_sale_code, product_code, market_code, channel, tracking_raw,
    matched_provider, matched_ad_id, matched_campaign_id, match_tier,
    current_level, current_level_raw, l4_verified, l4_date, l5_verified, l5_date,
    test_status_raw, time_in_japan_group, time_in_japan_raw, occupation, reject_reason,
    has_mkt_source, has_sale_source, provisional_flags, row_hash, synced_at
  )
  select
    p_tenant_id, btrim(x.contact_key), left(nullif(btrim(x.source_id), ''), 160),
    coalesce(nullif(x.source_group, ''), 'unknown'),
    x.mkt_created_at, x.sale_intake_at,
    left(nullif(btrim(x.marketer_code), ''), 128),
    left(nullif(btrim(x.current_sale_code), ''), 128),
    coalesce(nullif(btrim(x.product_code), ''), 'unknown'),
    coalesce(nullif(btrim(x.market_code), ''), 'unknown'),
    left(nullif(btrim(x.channel), ''), 64),
    left(nullif(btrim(x.tracking_raw), ''), 512),
    case when x.matched_provider in ('meta', 'tiktok') then x.matched_provider else null end,
    left(nullif(btrim(x.matched_ad_id), ''), 160),
    left(nullif(btrim(x.matched_campaign_id), ''), 160),
    x.match_tier,
    left(nullif(btrim(x.current_level), ''), 16),
    left(nullif(btrim(x.current_level_raw), ''), 128),
    coalesce(x.l4_verified, false), x.l4_date,
    coalesce(x.l5_verified, false), x.l5_date,
    left(nullif(btrim(x.test_status_raw), ''), 64),
    coalesce(nullif(btrim(x.time_in_japan_group), ''), 'unknown'),
    left(nullif(btrim(x.time_in_japan_raw), ''), 128),
    left(nullif(btrim(x.occupation), ''), 160),
    left(nullif(btrim(x.reject_reason), ''), 256),
    coalesce(x.has_mkt_source, false),
    coalesce(x.has_sale_source, false),
    coalesce(x.provisional_flags, '{}'::jsonb),
    left(nullif(btrim(x.row_hash), ''), 64),
    v_now
  from jsonb_to_recordset(coalesce(p_contacts, '[]'::jsonb)) as x(
    contact_key text, source_id text, source_group text, mkt_created_at date, sale_intake_at date,
    marketer_code text, current_sale_code text, product_code text, market_code text, channel text,
    tracking_raw text, matched_provider text, matched_ad_id text, matched_campaign_id text, match_tier smallint,
    current_level text, current_level_raw text, l4_verified boolean, l4_date date, l5_verified boolean, l5_date date,
    test_status_raw text, time_in_japan_group text, time_in_japan_raw text, occupation text, reject_reason text,
    has_mkt_source boolean, has_sale_source boolean, provisional_flags jsonb, row_hash text
  )
  where nullif(btrim(x.contact_key), '') is not null
  on conflict (tenant_id, contact_key) do update set
    source_id = coalesce(excluded.source_id, c.source_id),
    source_group = case when c.source_group = 'mkt' or excluded.source_group = 'mkt' then 'mkt'
                        when excluded.source_group <> 'unknown' then excluded.source_group
                        else c.source_group end,
    mkt_created_at = coalesce(excluded.mkt_created_at, c.mkt_created_at),
    sale_intake_at = coalesce(excluded.sale_intake_at, c.sale_intake_at),
    marketer_code = coalesce(excluded.marketer_code, c.marketer_code),
    current_sale_code = coalesce(excluded.current_sale_code, c.current_sale_code),
    product_code = case when excluded.product_code <> 'unknown' then excluded.product_code else c.product_code end,
    market_code = case when excluded.market_code <> 'unknown' then excluded.market_code else c.market_code end,
    channel = coalesce(excluded.channel, c.channel),
    tracking_raw = coalesce(excluded.tracking_raw, c.tracking_raw),
    matched_provider = coalesce(excluded.matched_provider, c.matched_provider),
    matched_ad_id = coalesce(excluded.matched_ad_id, c.matched_ad_id),
    matched_campaign_id = coalesce(excluded.matched_campaign_id, c.matched_campaign_id),
    match_tier = coalesce(excluded.match_tier, c.match_tier),
    current_level = coalesce(excluded.current_level, c.current_level),
    current_level_raw = coalesce(excluded.current_level_raw, c.current_level_raw),
    l4_verified = c.l4_verified or excluded.l4_verified,
    l4_date = coalesce(excluded.l4_date, c.l4_date),
    l5_verified = c.l5_verified or excluded.l5_verified,
    l5_date = coalesce(excluded.l5_date, c.l5_date),
    test_status_raw = coalesce(excluded.test_status_raw, c.test_status_raw),
    time_in_japan_group = case when excluded.time_in_japan_group <> 'unknown' then excluded.time_in_japan_group else c.time_in_japan_group end,
    time_in_japan_raw = coalesce(excluded.time_in_japan_raw, c.time_in_japan_raw),
    occupation = coalesce(excluded.occupation, c.occupation),
    reject_reason = coalesce(excluded.reject_reason, c.reject_reason),
    has_mkt_source = c.has_mkt_source or excluded.has_mkt_source,
    has_sale_source = c.has_sale_source or excluded.has_sale_source,
    provisional_flags = c.provisional_flags || excluded.provisional_flags,
    row_hash = coalesce(excluded.row_hash, c.row_hash),
    synced_at = v_now;
  get diagnostics v_contacts_changed = row_count;

  -- Upsert level events
  insert into public.contact_level_events (
    tenant_id, contact_key, level_code, event_kind, occurred_at, observed_at, evidence
  )
  select
    p_tenant_id, btrim(x.contact_key), x.level_code, x.event_kind, x.occurred_at, v_now, left(x.evidence, 256)
  from jsonb_to_recordset(coalesce(p_level_events, '[]'::jsonb)) as x(
    contact_key text, level_code text, event_kind text, occurred_at date, evidence text
  )
  where nullif(btrim(x.contact_key), '') is not null
    and x.level_code in ('C3', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8')
    and x.event_kind in ('verified_source_date', 'observed_snapshot_change')
  on conflict (tenant_id, contact_key, level_code, event_kind) do update set
    occurred_at = coalesce(excluded.occurred_at, public.contact_level_events.occurred_at),
    evidence = coalesce(excluded.evidence, public.contact_level_events.evidence);
  get diagnostics v_events_changed = row_count;

  -- Upsert payment transactions (1 row per tx_key)
  insert into public.business_payments as bp (
    tenant_id, tx_key, contact_key, product_code, paid_at, amount, tuition_due,
    currency, payment_status, payment_status_raw, marketer_code, sale_code,
    market_code, channel, tracking_raw, source_sheet, is_authoritative, synced_at
  )
  select
    p_tenant_id, btrim(x.tx_key), btrim(x.contact_key),
    coalesce(nullif(btrim(x.product_code), ''), 'kaiwa'),
    x.paid_at, x.amount, x.tuition_due,
    case when x.currency ~ '^[A-Z]{3}$' then x.currency else 'VND' end,
    case when x.payment_status in ('partial', 'full', 'refund', 'unknown') then x.payment_status else 'unknown' end,
    left(nullif(btrim(x.payment_status_raw), ''), 128),
    left(nullif(btrim(x.marketer_code), ''), 128),
    left(nullif(btrim(x.sale_code), ''), 128),
    coalesce(nullif(btrim(x.market_code), ''), 'unknown'),
    left(nullif(btrim(x.channel), ''), 64),
    left(nullif(btrim(x.tracking_raw), ''), 512),
    left(coalesce(nullif(btrim(x.source_sheet), ''), 'unknown'), 128),
    coalesce(x.is_authoritative, true),
    v_now
  from jsonb_to_recordset(coalesce(p_payments, '[]'::jsonb)) as x(
    tx_key text, contact_key text, product_code text, paid_at date, amount numeric, tuition_due numeric,
    currency text, payment_status text, payment_status_raw text, marketer_code text, sale_code text,
    market_code text, channel text, tracking_raw text, source_sheet text, is_authoritative boolean
  )
  where nullif(btrim(x.tx_key), '') is not null
    and nullif(btrim(x.contact_key), '') is not null
    and x.paid_at is not null and x.amount is not null and x.amount >= 0
  on conflict (tenant_id, tx_key) do update set
    amount = excluded.amount,
    tuition_due = coalesce(excluded.tuition_due, bp.tuition_due),
    payment_status = case
      when excluded.source_sheet = 'SALE:L8new' and excluded.payment_status_raw = 'l8new:receipt_only' then 'unknown'
      when excluded.payment_status <> 'unknown' then excluded.payment_status
      else bp.payment_status
    end,
    payment_status_raw = coalesce(excluded.payment_status_raw, bp.payment_status_raw),
    marketer_code = coalesce(excluded.marketer_code, bp.marketer_code),
    sale_code = coalesce(excluded.sale_code, bp.sale_code),
    market_code = case when excluded.market_code <> 'unknown' then excluded.market_code else bp.market_code end,
    channel = coalesce(excluded.channel, bp.channel),
    tracking_raw = coalesce(excluded.tracking_raw, bp.tracking_raw),
    is_authoritative = excluded.is_authoritative,
    synced_at = v_now;
  get diagnostics v_payments_changed = row_count;

  -- Upsert C2B daily message rollups (isolated by product_code)
  insert into public.message_events (
    tenant_id, event_date, product_code, marketer_code, channel, tracking_key, market_code, message_count, synced_at
  )
  select
    p_tenant_id, x.event_date,
    coalesce(nullif(btrim(x.product_code), ''), 'kaiwa'),
    coalesce(nullif(btrim(x.marketer_code), ''), 'unknown'),
    coalesce(nullif(btrim(x.channel), ''), 'unknown'),
    left(coalesce(nullif(btrim(x.tracking_key), ''), 'unknown'), 512),
    coalesce(nullif(btrim(x.market_code), ''), 'unknown'),
    greatest(0, coalesce(x.message_count, 0)),
    v_now
  from jsonb_to_recordset(coalesce(p_messages, '[]'::jsonb)) as x(
    event_date date, product_code text, marketer_code text, channel text, tracking_key text, market_code text, message_count integer
  )
  where x.event_date is not null
  on conflict (tenant_id, event_date, product_code, marketer_code, channel, tracking_key, market_code) do update set
    message_count = excluded.message_count,
    synced_at = v_now;
  get diagnostics v_messages_changed = row_count;

  -- Upsert Ad Tracking Map (preserve owner-verified mappings over automated suggestions!)
  insert into public.ad_tracking_map as m (
    tenant_id, tracking_key, provider, account_id, campaign_id, adset_id, ad_id, ad_name,
    match_tier, confidence, status, product_code, market_code, marketer_code,
    creative_format, creative_concept, audience_segment, funnel_stage, campaign_purpose, custom_tags, updated_at
  )
  select
    p_tenant_id, left(btrim(x.tracking_key), 512),
    case when x.provider in ('meta', 'tiktok') then x.provider else null end,
    left(nullif(btrim(x.account_id), ''), 128),
    left(nullif(btrim(x.campaign_id), ''), 160),
    left(nullif(btrim(x.adset_id), ''), 160),
    left(nullif(btrim(x.ad_id), ''), 160),
    left(nullif(btrim(x.ad_name), ''), 1024),
    coalesce(x.match_tier, 5),
    coalesce(x.confidence, 0.5),
    case when x.status in ('verified', 'suggested', 'rejected') then x.status else 'suggested' end,
    coalesce(nullif(btrim(x.product_code), ''), 'unknown'),
    coalesce(nullif(btrim(x.market_code), ''), 'unknown'),
    left(nullif(btrim(x.marketer_code), ''), 128),
    left(nullif(btrim(x.creative_format), ''), 64),
    left(nullif(btrim(x.creative_concept), ''), 128),
    left(nullif(btrim(x.audience_segment), ''), 128),
    left(nullif(btrim(x.funnel_stage), ''), 64),
    left(nullif(btrim(x.campaign_purpose), ''), 64),
    coalesce(x.custom_tags, '[]'::jsonb),
    v_now
  from jsonb_to_recordset(coalesce(p_tracking_map, '[]'::jsonb)) as x(
    tracking_key text, provider text, account_id text, campaign_id text, adset_id text, ad_id text, ad_name text,
    match_tier smallint, confidence numeric, status text, product_code text, market_code text, marketer_code text,
    creative_format text, creative_concept text, audience_segment text, funnel_stage text, campaign_purpose text, custom_tags jsonb
  )
  where nullif(btrim(x.tracking_key), '') is not null
  on conflict (tenant_id, tracking_key) do update set
    provider = case when m.status = 'verified' then m.provider else coalesce(excluded.provider, m.provider) end,
    account_id = case when m.status = 'verified' then m.account_id else coalesce(excluded.account_id, m.account_id) end,
    campaign_id = case when m.status = 'verified' then m.campaign_id else coalesce(excluded.campaign_id, m.campaign_id) end,
    adset_id = case when m.status = 'verified' then m.adset_id else coalesce(excluded.adset_id, m.adset_id) end,
    ad_id = case when m.status = 'verified' then m.ad_id else coalesce(excluded.ad_id, m.ad_id) end,
    ad_name = case when m.status = 'verified' then m.ad_name else coalesce(excluded.ad_name, m.ad_name) end,
    match_tier = case when m.status = 'verified' then m.match_tier else excluded.match_tier end,
    confidence = case when m.status = 'verified' then m.confidence else excluded.confidence end,
    status = case when m.status in ('verified', 'rejected') then m.status else excluded.status end,
    product_code = case when excluded.product_code <> 'unknown' then excluded.product_code else m.product_code end,
    market_code = case when excluded.market_code <> 'unknown' then excluded.market_code else m.market_code end,
    marketer_code = coalesce(excluded.marketer_code, m.marketer_code),
    campaign_purpose = coalesce(excluded.campaign_purpose, m.campaign_purpose),
    updated_at = v_now;
  get diagnostics v_tracking_changed = row_count;

  -- Upsert Data Quality Checks
  insert into public.data_quality_checks (
    tenant_id, check_key, source_code, category, severity, title, detail, affected_count, sample_keys, status, detected_at
  )
  select
    p_tenant_id, left(btrim(x.check_key), 200),
    left(coalesce(nullif(btrim(x.source_code), ''), p_source->>'template_code', 'sheets'), 128),
    x.category, x.severity, left(x.title, 256), left(coalesce(x.detail, ''), 1000),
    greatest(0, coalesce(x.affected_count, 0)),
    coalesce(x.sample_keys, '[]'::jsonb),
    'open', v_now
  from jsonb_to_recordset(coalesce(p_quality_checks, '[]'::jsonb)) as x(
    check_key text, source_code text, category text, severity text, title text, detail text, affected_count integer, sample_keys jsonb
  )
  where nullif(btrim(x.check_key), '') is not null
  on conflict (tenant_id, check_key) do update set
    severity = excluded.severity,
    title = excluded.title,
    detail = excluded.detail,
    affected_count = excluded.affected_count,
    sample_keys = excluded.sample_keys,
    status = 'open',
    detected_at = v_now;
  get diagnostics v_checks_changed = row_count;

  -- Final-chunk reconciliation: prune stale buckets/rows that disappeared or shifted in the live source
  if coalesce(p_prune_stale, false) and p_sync_started_at is not null then
    if nullif(btrim(coalesce(p_prune_message_product, '')), '') is not null then
      delete from public.message_events
      where tenant_id = p_tenant_id
        and product_code = btrim(p_prune_message_product)
        and synced_at < p_sync_started_at
        and (p_min_date is null or event_date >= p_min_date);
      get diagnostics v_messages_pruned = row_count;
    end if;

    if p_prune_payment_sheets is not null and cardinality(p_prune_payment_sheets) > 0 then
      delete from public.business_payments
      where tenant_id = p_tenant_id
        and source_sheet = any(p_prune_payment_sheets)
        and synced_at < p_sync_started_at
        and (p_min_date is null or paid_at >= p_min_date);
      get diagnostics v_payments_pruned = row_count;
    end if;

    -- When live JLPT Marketing workbook syncs authoritative JLPT_MKT:L8, demote IMPORTRANGE MKT:L8_JLPT
    -- within the covered window to avoid any double-counting of JLPT tuition revenue.
    if (p_source->>'template_code') = 'EDURA_JLPT_MARKETING_V1'
       and p_prune_payment_sheets is not null
       and 'JLPT_MKT:L8' = any(p_prune_payment_sheets) then
      update public.business_payments
      set is_authoritative = false, synced_at = v_now
      where tenant_id = p_tenant_id
        and source_sheet = 'MKT:L8_JLPT'
        and is_authoritative = true
        and (p_min_date is null or paid_at >= p_min_date);
    end if;
  end if;

  return jsonb_build_object(
    'source_id', v_source_id,
    'contacts_changed', v_contacts_changed,
    'events_changed', v_events_changed,
    'payments_changed', v_payments_changed,
    'messages_changed', v_messages_changed,
    'tracking_changed', v_tracking_changed,
    'checks_changed', v_checks_changed,
    'messages_pruned', v_messages_pruned,
    'payments_pruned', v_payments_pruned,
    'synced_at', v_now
  );
end;
$$;

revoke all on function public.ingest_v6_business_sync(
  uuid, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb,
  boolean, timestamptz, date, text, text[]
) from public, anon, authenticated, service_role;

grant execute on function public.ingest_v6_business_sync(
  uuid, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb,
  boolean, timestamptz, date, text, text[]
) to authenticated;

commit;
