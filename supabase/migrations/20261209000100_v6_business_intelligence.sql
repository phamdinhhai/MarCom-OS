begin;

-- Migration 20261209000100: MarCom OS V6.0 — Google Sheets Business Data Sources,
-- Marketing-Sale Funnel (C2B/C3/L1-L8/Test/Payment), 7-Tier Ad Attribution,
-- KPI Management, Data Quality Checks, Alert/Rule Engine & Guardrailed Optimization.
-- Strictly additive: preserves all V4/V5 tables, RLS policies, and live Meta/TikTok data.

-- 1. Business Data Sources (Google Sheets URLs & Local XLSX Imports)
create table if not exists public.business_data_sources (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.organizations(id),
  source_kind text not null check (source_kind in ('google_sheets', 'xlsx_local')),
  template_code text not null check (template_code in ('EDURA_MARKETING_V1', 'EDURA_SALE_V1')),
  name text not null check (length(btrim(name)) between 1 and 200),
  spreadsheet_url text check (length(spreadsheet_url) <= 2048),
  spreadsheet_id text check (length(spreadsheet_id) <= 256),
  auth_mode text not null default 'service_account' check (auth_mode in ('service_account', 'oauth', 'local_file')),
  sync_interval_minutes integer not null default 5 check (sync_interval_minutes >= 0),
  status text not null default 'connected' check (status in ('connected', 'syncing', 'error', 'paused')),
  last_synced_at timestamptz,
  source_max_date date,
  last_error text check (length(last_error) <= 1000),
  row_counts jsonb not null default '{}'::jsonb,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, template_code)
);

alter table public.business_data_sources enable row level security;
drop policy if exists bds_members on public.business_data_sources;
create policy bds_members on public.business_data_sources for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.business_data_sources from public, anon, authenticated, service_role;
grant select on public.business_data_sources to authenticated;

-- 2. Normalized Business Contacts (PII-minimized: NO raw phone/email/name/FB-link stored)
create table if not exists public.business_contacts (
  tenant_id uuid not null references public.organizations(id),
  contact_key text not null check (length(btrim(contact_key)) between 1 and 160),
  source_id text check (length(source_id) <= 160),
  source_group text not null default 'unknown' check (source_group in ('mkt', 'hotline', 'network', 'referral', 'other', 'unknown')),
  mkt_created_at date,
  sale_intake_at date,
  marketer_code text check (length(marketer_code) <= 128),
  current_sale_code text check (length(current_sale_code) <= 128),
  product_code text not null default 'unknown' check (length(product_code) <= 64),
  market_code text not null default 'unknown' check (length(market_code) <= 64),
  channel text check (length(channel) <= 64),
  tracking_raw text check (length(tracking_raw) <= 512),
  matched_provider text check (matched_provider is null or matched_provider in ('meta', 'tiktok')),
  matched_ad_id text check (length(matched_ad_id) <= 160),
  matched_campaign_id text check (length(matched_campaign_id) <= 160),
  match_tier smallint check (match_tier is null or match_tier between 1 and 7),
  current_level text check (length(current_level) <= 16),
  current_level_raw text check (length(current_level_raw) <= 128),
  l4_verified boolean not null default false,
  l4_date date,
  l5_verified boolean not null default false,
  l5_date date,
  test_status_raw text check (length(test_status_raw) <= 64),
  time_in_japan_group text not null default 'unknown' check (length(time_in_japan_group) <= 64),
  time_in_japan_raw text check (length(time_in_japan_raw) <= 128),
  occupation text check (length(occupation) <= 160),
  reject_reason text check (length(reject_reason) <= 256),
  has_mkt_source boolean not null default false,
  has_sale_source boolean not null default false,
  provisional_flags jsonb not null default '{}'::jsonb,
  row_hash text check (length(row_hash) <= 64),
  synced_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, contact_key)
);

create index if not exists business_contacts_mkt_date_idx
  on public.business_contacts (tenant_id, mkt_created_at desc, product_code, marketer_code);
create index if not exists business_contacts_sale_date_idx
  on public.business_contacts (tenant_id, sale_intake_at desc, current_sale_code, current_level);
create index if not exists business_contacts_tracking_idx
  on public.business_contacts (tenant_id, tracking_raw, matched_ad_id);

alter table public.business_contacts enable row level security;
drop policy if exists bc_members on public.business_contacts;
create policy bc_members on public.business_contacts for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.business_contacts from public, anon, authenticated, service_role;
grant select on public.business_contacts to authenticated;

-- 3. Contact Level Events (strictly distinguishes verified source dates vs observed snapshot changes)
create table if not exists public.contact_level_events (
  tenant_id uuid not null references public.organizations(id),
  contact_key text not null,
  level_code text not null check (level_code in ('C3', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8')),
  event_kind text not null check (event_kind in ('verified_source_date', 'observed_snapshot_change')),
  occurred_at date,
  observed_at timestamptz not null default clock_timestamp(),
  evidence text check (length(evidence) <= 256),
  primary key (tenant_id, contact_key, level_code, event_kind)
);

alter table public.contact_level_events enable row level security;
drop policy if exists cle_members on public.contact_level_events;
create policy cle_members on public.contact_level_events for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.contact_level_events from public, anon, authenticated, service_role;
grant select on public.contact_level_events to authenticated;

-- 4. Business Payments (1 row per transaction — NEVER deduplicated solely by contact_key!)
create table if not exists public.business_payments (
  tenant_id uuid not null references public.organizations(id),
  tx_key text not null check (length(btrim(tx_key)) between 1 and 200),
  contact_key text not null check (length(btrim(contact_key)) between 1 and 160),
  product_code text not null default 'kaiwa' check (length(product_code) <= 64),
  paid_at date not null,
  amount numeric not null check (amount >= 0),
  tuition_due numeric check (tuition_due is null or tuition_due >= 0),
  currency text not null default 'VND' check (currency ~ '^[A-Z]{3}$'),
  payment_status text not null default 'unknown' check (payment_status in ('partial', 'full', 'refund', 'unknown')),
  payment_status_raw text check (length(payment_status_raw) <= 128),
  marketer_code text check (length(marketer_code) <= 128),
  sale_code text check (length(sale_code) <= 128),
  market_code text not null default 'unknown' check (length(market_code) <= 64),
  channel text check (length(channel) <= 64),
  tracking_raw text check (length(tracking_raw) <= 512),
  source_sheet text not null check (length(source_sheet) <= 128),
  is_authoritative boolean not null default true,
  synced_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, tx_key)
);

create index if not exists business_payments_date_idx
  on public.business_payments (tenant_id, is_authoritative, paid_at desc, product_code);
create index if not exists business_payments_contact_idx
  on public.business_payments (tenant_id, contact_key, paid_at);

alter table public.business_payments enable row level security;
drop policy if exists bp_members on public.business_payments;
create policy bp_members on public.business_payments for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.business_payments from public, anon, authenticated, service_role;
grant select on public.business_payments to authenticated;

-- 5. Daily C2B Message Events (aggregated by date/marketer/channel/tracking/market)
create table if not exists public.message_events (
  tenant_id uuid not null references public.organizations(id),
  event_date date not null,
  marketer_code text not null default 'unknown',
  channel text not null default 'unknown',
  tracking_key text not null default 'unknown',
  market_code text not null default 'unknown',
  message_count integer not null default 0 check (message_count >= 0),
  synced_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, event_date, marketer_code, channel, tracking_key, market_code)
);

alter table public.message_events enable row level security;
drop policy if exists me_members on public.message_events;
create policy me_members on public.message_events for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.message_events from public, anon, authenticated, service_role;
grant select on public.message_events to authenticated;

-- 6. Ad Tracking & Classification Map (7-Tier Attribution + Business Dimensions)
create table if not exists public.ad_tracking_map (
  tenant_id uuid not null references public.organizations(id),
  tracking_key text not null check (length(btrim(tracking_key)) between 1 and 512),
  provider text check (provider is null or provider in ('meta', 'tiktok')),
  account_id text check (length(account_id) <= 128),
  campaign_id text check (length(campaign_id) <= 160),
  adset_id text check (length(adset_id) <= 160),
  ad_id text check (length(ad_id) <= 160),
  ad_name text check (length(ad_name) <= 1024),
  match_tier smallint not null default 5 check (match_tier between 1 and 7),
  confidence numeric not null default 0.5 check (confidence >= 0 and confidence <= 1),
  status text not null default 'suggested' check (status in ('verified', 'suggested', 'rejected')),
  product_code text not null default 'unknown',
  market_code text not null default 'unknown',
  marketer_code text,
  creative_format text,
  creative_concept text,
  audience_segment text,
  funnel_stage text,
  campaign_purpose text,
  custom_tags jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, tracking_key)
);

alter table public.ad_tracking_map enable row level security;
drop policy if exists atm_members on public.ad_tracking_map;
create policy atm_members on public.ad_tracking_map for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.ad_tracking_map from public, anon, authenticated, service_role;
grant select on public.ad_tracking_map to authenticated;

-- 7. Versioned KPI Targets
create table if not exists public.kpi_targets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.organizations(id),
  kpi_code text not null check (length(btrim(kpi_code)) between 1 and 64),
  label text not null check (length(btrim(label)) between 1 and 200),
  target_value numeric not null,
  comparison_op text not null default 'lte' check (comparison_op in ('lte', 'gte')),
  unit text not null default 'VND',
  product_code text not null default 'all',
  platform text not null default 'all',
  market_code text not null default 'all',
  marketer_code text not null default 'all',
  sale_code text not null default 'all',
  effective_from date not null default current_date,
  effective_to date,
  is_provisional boolean not null default false,
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.kpi_targets enable row level security;
drop policy if exists kt_members on public.kpi_targets;
create policy kt_members on public.kpi_targets for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.kpi_targets from public, anon, authenticated, service_role;
grant select on public.kpi_targets to authenticated;

-- 8. Data Quality & Reconciliation Checks
create table if not exists public.data_quality_checks (
  tenant_id uuid not null references public.organizations(id),
  check_key text not null check (length(btrim(check_key)) between 1 and 200),
  source_code text not null,
  category text not null check (category in ('duplicate_id', 'missing_id', 'formula_error', 'unmapped_tracking', 'stale_source', 'reconciliation_diff', 'schema_drift')),
  severity text not null check (severity in ('info', 'warning', 'critical')),
  title text not null,
  detail text not null,
  affected_count integer not null default 0,
  sample_keys jsonb not null default '[]'::jsonb,
  status text not null default 'open' check (status in ('open', 'acknowledged', 'resolved')),
  detected_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, check_key)
);

alter table public.data_quality_checks enable row level security;
drop policy if exists dqc_members on public.data_quality_checks;
create policy dqc_members on public.data_quality_checks for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.data_quality_checks from public, anon, authenticated, service_role;
grant select on public.data_quality_checks to authenticated;

-- 9. Optimization Rules, Recommendations & Guardrailed Action Ledger
create table if not exists public.optimization_rules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.organizations(id),
  name text not null check (length(btrim(name)) between 1 and 200),
  rule_type text not null default 'custom',
  scope jsonb not null default '{}'::jsonb,
  entity_level text not null default 'campaign' check (entity_level in ('account', 'campaign', 'adset', 'ad')),
  conditions jsonb not null default '[]'::jsonb,
  observation_days integer not null default 7 check (observation_days between 1 and 90),
  min_evidence jsonb not null default '{"min_spend": 300000, "min_contacts": 0}'::jsonb,
  action_type text not null default 'alert' check (action_type in ('alert', 'recommend_pause', 'recommend_scale', 'recommend_creative', 'pause_ad', 'adjust_budget')),
  execution_mode text not null default 'monitor' check (execution_mode in ('monitor', 'recommend', 'semi_auto', 'auto')),
  cooldown_minutes integer not null default 360 check (cooldown_minutes >= 5),
  limits jsonb not null default '{"max_budget_change_pct": 20, "max_daily_actions": 5}'::jsonb,
  enabled boolean not null default true,
  last_evaluated_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.optimization_rules enable row level security;
drop policy if exists or_members on public.optimization_rules;
create policy or_members on public.optimization_rules for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.optimization_rules from public, anon, authenticated, service_role;
grant select on public.optimization_rules to authenticated;

create table if not exists public.optimization_recommendations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.organizations(id),
  source text not null check (source in ('rule', 'ai', 'data_quality')),
  category text not null default 'ads_performance',
  severity text not null default 'warning' check (severity in ('info', 'warning', 'critical', 'opportunity')),
  rule_id uuid references public.optimization_rules(id) on delete set null,
  entity_ref jsonb not null default '{}'::jsonb,
  title text not null,
  summary text not null,
  evidence jsonb not null default '{}'::jsonb,
  proposed_action jsonb not null default '{}'::jsonb,
  preconditions jsonb not null default '[]'::jsonb,
  status text not null default 'open' check (status in ('open', 'confirmed', 'dismissed', 'executed')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.optimization_recommendations enable row level security;
drop policy if exists orec_members on public.optimization_recommendations;
create policy orec_members on public.optimization_recommendations for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.optimization_recommendations from public, anon, authenticated, service_role;
grant select on public.optimization_recommendations to authenticated;

create table if not exists public.optimization_actions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.organizations(id),
  recommendation_id uuid references public.optimization_recommendations(id) on delete set null,
  rule_id uuid references public.optimization_rules(id) on delete set null,
  provider text not null check (provider in ('meta', 'tiktok', 'system')),
  entity_id text not null,
  action_type text not null,
  idempotency_key text not null,
  status text not null default 'previewed' check (status in ('previewed', 'blocked_read_only', 'executed', 'failed', 'rolled_back')),
  before_state jsonb not null default '{}'::jsonb,
  after_state jsonb not null default '{}'::jsonb,
  note text,
  created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, idempotency_key)
);

alter table public.optimization_actions enable row level security;
drop policy if exists oa_members on public.optimization_actions;
create policy oa_members on public.optimization_actions for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.optimization_actions from public, anon, authenticated, service_role;
grant select on public.optimization_actions to authenticated;

-- 10. Security-Invoker Views for PostgREST
create or replace view public.v_business_data_sources with (security_invoker = true) as
select * from public.business_data_sources;

create or replace view public.v_business_contacts with (security_invoker = true) as
select * from public.business_contacts;

create or replace view public.v_contact_level_events with (security_invoker = true) as
select * from public.contact_level_events;

create or replace view public.v_business_payments with (security_invoker = true) as
select * from public.business_payments;

create or replace view public.v_message_events with (security_invoker = true) as
select * from public.message_events;

create or replace view public.v_ad_tracking_map with (security_invoker = true) as
select * from public.ad_tracking_map;

create or replace view public.v_kpi_targets with (security_invoker = true) as
select * from public.kpi_targets;

create or replace view public.v_data_quality_checks with (security_invoker = true) as
select * from public.data_quality_checks;

create or replace view public.v_optimization_rules with (security_invoker = true) as
select * from public.optimization_rules;

create or replace view public.v_optimization_recommendations with (security_invoker = true) as
select * from public.optimization_recommendations;

create or replace view public.v_optimization_actions with (security_invoker = true) as
select * from public.optimization_actions;

revoke all on
  public.v_business_data_sources, public.v_business_contacts, public.v_contact_level_events,
  public.v_business_payments, public.v_message_events, public.v_ad_tracking_map,
  public.v_kpi_targets, public.v_data_quality_checks, public.v_optimization_rules,
  public.v_optimization_recommendations, public.v_optimization_actions
from public, anon, authenticated, service_role;

grant select on
  public.v_business_data_sources, public.v_business_contacts, public.v_contact_level_events,
  public.v_business_payments, public.v_message_events, public.v_ad_tracking_map,
  public.v_kpi_targets, public.v_data_quality_checks, public.v_optimization_rules,
  public.v_optimization_recommendations, public.v_optimization_actions
to authenticated;

-- 11. Atomic V6 Business Data Ingestion RPC (operator/admin only, idempotent upserts)
create or replace function public.ingest_v6_business_sync(
  p_tenant_id uuid,
  p_source jsonb,
  p_contacts jsonb default '[]'::jsonb,
  p_level_events jsonb default '[]'::jsonb,
  p_payments jsonb default '[]'::jsonb,
  p_messages jsonb default '[]'::jsonb,
  p_tracking_map jsonb default '[]'::jsonb,
  p_quality_checks jsonb default '[]'::jsonb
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
    payment_status = case when excluded.payment_status <> 'unknown' then excluded.payment_status else bp.payment_status end,
    payment_status_raw = coalesce(excluded.payment_status_raw, bp.payment_status_raw),
    marketer_code = coalesce(excluded.marketer_code, bp.marketer_code),
    sale_code = coalesce(excluded.sale_code, bp.sale_code),
    market_code = case when excluded.market_code <> 'unknown' then excluded.market_code else bp.market_code end,
    channel = coalesce(excluded.channel, bp.channel),
    tracking_raw = coalesce(excluded.tracking_raw, bp.tracking_raw),
    is_authoritative = excluded.is_authoritative,
    synced_at = v_now;
  get diagnostics v_payments_changed = row_count;

  -- Upsert C2B daily message rollups
  insert into public.message_events (
    tenant_id, event_date, marketer_code, channel, tracking_key, market_code, message_count, synced_at
  )
  select
    p_tenant_id, x.event_date,
    coalesce(nullif(btrim(x.marketer_code), ''), 'unknown'),
    coalesce(nullif(btrim(x.channel), ''), 'unknown'),
    left(coalesce(nullif(btrim(x.tracking_key), ''), 'unknown'), 512),
    coalesce(nullif(btrim(x.market_code), ''), 'unknown'),
    greatest(0, coalesce(x.message_count, 0)),
    v_now
  from jsonb_to_recordset(coalesce(p_messages, '[]'::jsonb)) as x(
    event_date date, marketer_code text, channel text, tracking_key text, market_code text, message_count integer
  )
  where x.event_date is not null
  on conflict (tenant_id, event_date, marketer_code, channel, tracking_key, market_code) do update set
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
    match_tier = case when m.status = 'verified' then m.match_tier else least(m.match_tier, excluded.match_tier) end,
    confidence = case when m.status = 'verified' then m.confidence else greatest(m.confidence, excluded.confidence) end,
    status = case when m.status = 'verified' then 'verified' else excluded.status end,
    product_code = case when excluded.product_code <> 'unknown' then excluded.product_code else m.product_code end,
    market_code = case when excluded.market_code <> 'unknown' then excluded.market_code else m.market_code end,
    marketer_code = coalesce(excluded.marketer_code, m.marketer_code),
    updated_at = v_now;
  get diagnostics v_tracking_changed = row_count;

  -- Upsert Data Quality Checks
  insert into public.data_quality_checks (
    tenant_id, check_key, source_code, category, severity, title, detail, affected_count, sample_keys, status, detected_at
  )
  select
    p_tenant_id, left(btrim(x.check_key), 200),
    left(coalesce(nullif(btrim(x.source_code), ''), 'sheets'), 128),
    x.category, x.severity, left(x.title, 256), left(x.detail, 1000),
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

  return jsonb_build_object(
    'source_id', v_source_id,
    'contacts_changed', v_contacts_changed,
    'events_changed', v_events_changed,
    'payments_changed', v_payments_changed,
    'messages_changed', v_messages_changed,
    'tracking_changed', v_tracking_changed,
    'checks_changed', v_checks_changed,
    'synced_at', v_now
  );
end;
$$;

-- 12. Management RPCs for Tracking Mapping, KPI Targets, Rules, Recommendations & Actions
create or replace function public.upsert_v6_tracking_map(
  p_tenant_id uuid,
  p_item jsonb
)
returns jsonb
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_uid uuid;
  v_now timestamptz := clock_timestamp();
begin
  v_uid := marcom_private.session_user_id();
  if v_uid is null or not exists (
    select 1 from public.memberships m where m.tenant_id = p_tenant_id and m.user_id = v_uid and m.status = 'active' and m.role in ('admin', 'operator')
  ) then raise exception 'Operator/admin required' using errcode = '42501'; end if;

  insert into public.ad_tracking_map (
    tenant_id, tracking_key, provider, account_id, campaign_id, adset_id, ad_id, ad_name,
    match_tier, confidence, status, product_code, market_code, marketer_code,
    creative_format, creative_concept, audience_segment, funnel_stage, campaign_purpose, custom_tags, updated_at
  ) values (
    p_tenant_id, left(btrim(p_item->>'tracking_key'), 512),
    nullif(p_item->>'provider', ''), nullif(p_item->>'account_id', ''), nullif(p_item->>'campaign_id', ''),
    nullif(p_item->>'adset_id', ''), nullif(p_item->>'ad_id', ''), nullif(p_item->>'ad_name', ''),
    coalesce((p_item->>'match_tier')::smallint, 7), coalesce((p_item->>'confidence')::numeric, 1.0),
    coalesce(nullif(p_item->>'status', ''), 'verified'),
    coalesce(nullif(p_item->>'product_code', ''), 'unknown'),
    coalesce(nullif(p_item->>'market_code', ''), 'unknown'),
    nullif(p_item->>'marketer_code', ''), nullif(p_item->>'creative_format', ''),
    nullif(p_item->>'creative_concept', ''), nullif(p_item->>'audience_segment', ''),
    nullif(p_item->>'funnel_stage', ''), nullif(p_item->>'campaign_purpose', ''),
    coalesce(p_item->'custom_tags', '[]'::jsonb), v_now
  )
  on conflict (tenant_id, tracking_key) do update set
    provider = excluded.provider, account_id = excluded.account_id, campaign_id = excluded.campaign_id,
    adset_id = excluded.adset_id, ad_id = excluded.ad_id, ad_name = excluded.ad_name,
    match_tier = excluded.match_tier, confidence = excluded.confidence, status = excluded.status,
    product_code = excluded.product_code, market_code = excluded.market_code, marketer_code = excluded.marketer_code,
    creative_format = excluded.creative_format, creative_concept = excluded.creative_concept,
    audience_segment = excluded.audience_segment, funnel_stage = excluded.funnel_stage,
    campaign_purpose = excluded.campaign_purpose, custom_tags = excluded.custom_tags, updated_at = v_now;

  -- Propagate verified mapping onto matching contacts immediately
  if coalesce(p_item->>'status', 'verified') = 'verified' then
    update public.business_contacts
    set matched_provider = nullif(p_item->>'provider', ''),
        matched_campaign_id = nullif(p_item->>'campaign_id', ''),
        matched_ad_id = nullif(p_item->>'ad_id', ''),
        match_tier = coalesce((p_item->>'match_tier')::smallint, 7),
        product_code = case when coalesce(p_item->>'product_code', 'unknown') <> 'unknown' then p_item->>'product_code' else product_code end,
        market_code = case when coalesce(p_item->>'market_code', 'unknown') <> 'unknown' then p_item->>'market_code' else market_code end
    where tenant_id = p_tenant_id and tracking_raw = btrim(p_item->>'tracking_key');
  end if;

  return jsonb_build_object('ok', true, 'tracking_key', btrim(p_item->>'tracking_key'));
end;
$$;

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
    return jsonb_build_object('deleted', true, 'id', p_item->>'id');
  end if;

  if nullif(p_item->>'id', '') is null then
    insert into public.kpi_targets (
      tenant_id, kpi_code, label, target_value, comparison_op, unit,
      product_code, platform, market_code, marketer_code, sale_code,
      effective_from, effective_to, is_provisional
    ) values (
      p_tenant_id, p_item->>'kpi_code', p_item->>'label', (p_item->>'target_value')::numeric,
      coalesce(nullif(p_item->>'comparison_op', ''), 'lte'), coalesce(nullif(p_item->>'unit', ''), 'VND'),
      coalesce(nullif(p_item->>'product_code', ''), 'all'), coalesce(nullif(p_item->>'platform', ''), 'all'),
      coalesce(nullif(p_item->>'market_code', ''), 'all'), coalesce(nullif(p_item->>'marketer_code', ''), 'all'),
      coalesce(nullif(p_item->>'sale_code', ''), 'all'),
      coalesce(nullif(p_item->>'effective_from', '')::date, current_date),
      nullif(p_item->>'effective_to', '')::date,
      coalesce((p_item->>'is_provisional')::boolean, false)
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
      updated_at = clock_timestamp()
    where tenant_id = p_tenant_id and id = (p_item->>'id')::uuid
    returning id into v_id;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

create or replace function public.manage_v6_optimization(
  p_tenant_id uuid,
  p_kind text,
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

  if p_kind = 'rule' then
    if p_action = 'delete' then
      delete from public.optimization_rules where tenant_id = p_tenant_id and id = (p_item->>'id')::uuid;
      return jsonb_build_object('deleted', true);
    elsif p_action = 'disable_all' then
      update public.optimization_rules set enabled = false, updated_at = clock_timestamp() where tenant_id = p_tenant_id;
      return jsonb_build_object('disabled_all', true);
    elsif nullif(p_item->>'id', '') is null then
      insert into public.optimization_rules (
        tenant_id, name, rule_type, scope, entity_level, conditions, observation_days,
        min_evidence, action_type, execution_mode, cooldown_minutes, limits, enabled
      ) values (
        p_tenant_id, p_item->>'name', coalesce(nullif(p_item->>'rule_type', ''), 'custom'),
        coalesce(p_item->'scope', '{}'::jsonb), coalesce(nullif(p_item->>'entity_level', ''), 'campaign'),
        coalesce(p_item->'conditions', '[]'::jsonb), coalesce((p_item->>'observation_days')::integer, 7),
        coalesce(p_item->'min_evidence', '{"min_spend": 300000}'::jsonb),
        coalesce(nullif(p_item->>'action_type', ''), 'alert'),
        coalesce(nullif(p_item->>'execution_mode', ''), 'monitor'),
        coalesce((p_item->>'cooldown_minutes')::integer, 360),
        coalesce(p_item->'limits', '{"max_budget_change_pct": 20, "max_daily_actions": 5}'::jsonb),
        coalesce((p_item->>'enabled')::boolean, true)
      ) returning id into v_id;
      return jsonb_build_object('ok', true, 'id', v_id);
    else
      update public.optimization_rules set
        name = coalesce(nullif(p_item->>'name', ''), name),
        scope = coalesce(p_item->'scope', scope),
        conditions = coalesce(p_item->'conditions', conditions),
        observation_days = coalesce((p_item->>'observation_days')::integer, observation_days),
        min_evidence = coalesce(p_item->'min_evidence', min_evidence),
        action_type = coalesce(nullif(p_item->>'action_type', ''), action_type),
        execution_mode = coalesce(nullif(p_item->>'execution_mode', ''), execution_mode),
        enabled = coalesce((p_item->>'enabled')::boolean, enabled),
        updated_at = clock_timestamp()
      where tenant_id = p_tenant_id and id = (p_item->>'id')::uuid
      returning id into v_id;
      return jsonb_build_object('ok', true, 'id', v_id);
    end if;
  elsif p_kind = 'recommendation' then
    if p_action = 'status' then
      update public.optimization_recommendations set
        status = p_item->>'status', updated_at = clock_timestamp()
      where tenant_id = p_tenant_id and id = (p_item->>'id')::uuid
      returning id into v_id;
      return jsonb_build_object('ok', true, 'id', v_id);
    else
      insert into public.optimization_recommendations (
        tenant_id, source, category, severity, rule_id, entity_ref, title, summary, evidence, proposed_action, preconditions, status
      ) values (
        p_tenant_id, coalesce(nullif(p_item->>'source', ''), 'rule'),
        coalesce(nullif(p_item->>'category', ''), 'ads_performance'),
        coalesce(nullif(p_item->>'severity', ''), 'warning'),
        nullif(p_item->>'rule_id', '')::uuid,
        coalesce(p_item->'entity_ref', '{}'::jsonb),
        p_item->>'title', p_item->>'summary',
        coalesce(p_item->'evidence', '{}'::jsonb),
        coalesce(p_item->'proposed_action', '{}'::jsonb),
        coalesce(p_item->'preconditions', '[]'::jsonb),
        coalesce(nullif(p_item->>'status', ''), 'open')
      ) returning id into v_id;
      return jsonb_build_object('ok', true, 'id', v_id);
    end if;
  elsif p_kind = 'action' then
    insert into public.optimization_actions (
      tenant_id, recommendation_id, rule_id, provider, entity_id, action_type, idempotency_key,
      status, before_state, after_state, note
    ) values (
      p_tenant_id, nullif(p_item->>'recommendation_id', '')::uuid, nullif(p_item->>'rule_id', '')::uuid,
      coalesce(nullif(p_item->>'provider', ''), 'system'),
      coalesce(nullif(p_item->>'entity_id', ''), 'unknown'),
      coalesce(nullif(p_item->>'action_type', ''), 'preview'),
      coalesce(nullif(p_item->>'idempotency_key', ''), 'act:' || gen_random_uuid()::text),
      coalesce(nullif(p_item->>'status', ''), 'previewed'),
      coalesce(p_item->'before_state', '{}'::jsonb),
      coalesce(p_item->'after_state', '{}'::jsonb),
      nullif(p_item->>'note', '')
    )
    on conflict (tenant_id, idempotency_key) do update set
      status = excluded.status, after_state = excluded.after_state, note = excluded.note
    returning id into v_id;
    return jsonb_build_object('ok', true, 'id', v_id);
  end if;
  raise exception 'Unsupported optimization kind' using errcode = '22023';
end;
$$;

revoke all on function public.ingest_v6_business_sync(uuid, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.ingest_v6_business_sync(uuid, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) to authenticated;

revoke all on function public.upsert_v6_tracking_map(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.upsert_v6_tracking_map(uuid, jsonb) to authenticated;

revoke all on function public.manage_v6_kpi_target(uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.manage_v6_kpi_target(uuid, text, jsonb) to authenticated;

revoke all on function public.manage_v6_optimization(uuid, text, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.manage_v6_optimization(uuid, text, text, jsonb) to authenticated;

insert into marcom_private.applied_migrations (filename)
values ('20261209000100_v6_business_intelligence.sql')
on conflict (filename) do nothing;

commit;
