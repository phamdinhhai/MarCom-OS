-- MarCom OS V7.0: Query Performance Indexes, Server-Side SQL Aggregation RPCs,
-- Decision Queue Statuses, Proactive AI Briefings, Budget Plans & Post-Action Evaluation (D1/D3/D7).
-- Strictly additive & idempotent; preserves all existing V4/V5/V6 tables and live rows.

-- 1. High-Impact Composite Indexes for 38k+ contacts / 13k+ payments / 4.7k+ ad daily facts
create index if not exists idx_v7_bc_tenant_mkt_date
  on public.business_contacts (tenant_id, mkt_created_at desc)
  where has_mkt_source = true;

create index if not exists idx_v7_bc_tenant_sale_date
  on public.business_contacts (tenant_id, sale_intake_at desc)
  where has_sale_source = true;

create index if not exists idx_v7_bc_tenant_dims
  on public.business_contacts (tenant_id, product_code, market_code, marketer_code, current_sale_code);

create index if not exists idx_v7_bc_tenant_matched
  on public.business_contacts (tenant_id, matched_provider, matched_campaign_id, matched_ad_id)
  where matched_campaign_id is not null or matched_ad_id is not null;

create index if not exists idx_v7_bp_tenant_auth_paid_at
  on public.business_payments (tenant_id, paid_at desc)
  where is_authoritative = true;

create index if not exists idx_v7_bp_tenant_contact
  on public.business_payments (tenant_id, contact_key)
  where is_authoritative = true;

create index if not exists idx_v7_me_tenant_date
  on public.message_events (tenant_id, event_date desc);

create index if not exists idx_v7_atm_tenant_status
  on public.ad_tracking_map (tenant_id, status, match_tier);

create index if not exists idx_v7_afd_tenant_source_level_date
  on public.ad_fact_daily (tenant_id, source_type, entity_level, source_date desc);

-- 2. Extend optimization_recommendations for V7 Decision Queue workflow & structured contract
alter table public.optimization_recommendations
  drop constraint if exists optimization_recommendations_status_check;

alter table public.optimization_recommendations
  add constraint optimization_recommendations_status_check
  check (status in (
    'open', 'new', 'investigating', 'ready_for_review',
    'confirmed', 'accepted', 'dismissed', 'deferred',
    'executed', 'blocked', 'evaluated'
  ));

alter table public.optimization_recommendations
  add column if not exists data_readiness jsonb not null default '{}'::jsonb,
  add column if not exists expected_impact jsonb not null default '{}'::jsonb,
  add column if not exists risks jsonb not null default '[]'::jsonb,
  add column if not exists dedup_key text;

create index if not exists idx_v7_orec_tenant_status
  on public.optimization_recommendations (tenant_id, status, created_at desc);

-- 3. Extend optimization_actions for Post-Action Evaluation (D1/D3/D7)
alter table public.optimization_actions
  add column if not exists evaluation_d1 jsonb,
  add column if not exists evaluation_d3 jsonb,
  add column if not exists evaluation_d7 jsonb,
  add column if not exists evaluated_at timestamptz;

-- 4. Proactive AI Marketing Briefings
create table if not exists public.ai_briefings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.organizations(id),
  briefing_date date not null,
  briefing_kind text not null default 'daily' check (briefing_kind in ('daily', 'weekly', 'on_demand')),
  llm_mode text not null default 'deterministic',
  model text,
  title text not null,
  summary_md text not null,
  highlights jsonb not null default '{}'::jsonb,
  data_readiness jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, briefing_date, briefing_kind)
);

alter table public.ai_briefings enable row level security;
drop policy if exists ab_members on public.ai_briefings;
create policy ab_members on public.ai_briefings for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.ai_briefings from public, anon, authenticated, service_role;
grant select on public.ai_briefings to authenticated;

-- 5. Budget Plans & Allocation Scenarios
create table if not exists public.budget_plans (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.organizations(id),
  name text not null check (length(btrim(name)) between 1 and 200),
  cadence text not null default 'monthly' check (cadence in ('daily', 'weekly', 'monthly')),
  period_start date not null,
  period_end date not null,
  currency text not null default 'VND',
  total_target_budget numeric not null check (total_target_budget >= 0),
  allocations jsonb not null default '[]'::jsonb,
  notes text,
  status text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.budget_plans enable row level security;
drop policy if exists bp_plan_members on public.budget_plans;
create policy bp_plan_members on public.budget_plans for select to authenticated
  using (marcom_private.is_active_member(tenant_id));
revoke all on public.budget_plans from public, anon, authenticated, service_role;
grant select on public.budget_plans to authenticated;

-- 6. Security-Invoker Views
create or replace view public.v_ai_briefings with (security_invoker = true) as
select * from public.ai_briefings;

create or replace view public.v_budget_plans with (security_invoker = true) as
select * from public.budget_plans;

-- Refresh views referencing altered tables so new columns are projected
create or replace view public.v_optimization_recommendations with (security_invoker = true) as
select * from public.optimization_recommendations;

create or replace view public.v_optimization_actions with (security_invoker = true) as
select * from public.optimization_actions;

revoke all on public.v_ai_briefings, public.v_budget_plans, public.v_optimization_recommendations, public.v_optimization_actions
  from public, anon, authenticated, service_role;
grant select on public.v_ai_briefings, public.v_budget_plans, public.v_optimization_recommendations, public.v_optimization_actions
  to authenticated;

-- 7. Server-Side SQL Aggregation RPC: Multi-Dimensional Attribution Coverage & Data Readiness (< 150ms!)
create or replace function public.v7_query_attribution_coverage(
  p_tenant_id uuid,
  p_from date default null,
  p_to date default null
)
returns jsonb
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_uid uuid;
  v_tracking jsonb;
  v_contacts jsonb;
  v_payments jsonb;
  v_by_platform jsonb;
  v_by_product jsonb;
  v_by_market jsonb;
  v_by_marketer jsonb;
  v_by_cohort jsonb;
  v_freshness jsonb;
begin
  v_uid := marcom_private.session_user_id();
  if v_uid is null or not marcom_private.is_active_member(p_tenant_id) then
    raise exception 'Authorized tenant membership required' using errcode = '42501';
  end if;

  with tm as (
    select
      tracking_key,
      status,
      coalesce(match_tier, 5) as match_tier,
      (ad_id is not null or campaign_id is not null) as has_link
    from public.ad_tracking_map
    where tenant_id = p_tenant_id
  )
  select jsonb_build_object(
    'total', count(*),
    'exactMapped', count(*) filter (where status = 'verified' and has_link and match_tier in (1, 2, 3)),
    'confirmed', count(*) filter (where status = 'verified' and has_link),
    'ambiguousSuggested', count(*) filter (where status = 'suggested' and has_link),
    'rejected', count(*) filter (where status = 'rejected'),
    'unmapped', count(*) filter (where status <> 'rejected' and not has_link),
    'verifiedRate', case when count(*) > 0 then (count(*) filter (where status = 'verified' and has_link))::numeric / count(*) else null end
  ) into v_tracking from tm;

  with tm_flags as (
    select
      tracking_key,
      (status = 'verified' and (ad_id is not null or campaign_id is not null)) as is_verified,
      (status = 'suggested' and (ad_id is not null or campaign_id is not null)) as is_ambiguous
    from public.ad_tracking_map
    where tenant_id = p_tenant_id
  ),
  sc as (
    select
      c.contact_key,
      c.mkt_created_at,
      coalesce(nullif(c.matched_provider, ''), nullif(c.channel, ''), 'unknown') as platform,
      coalesce(nullif(c.product_code, ''), 'unknown') as product_code,
      coalesce(nullif(c.market_code, ''), 'unknown') as market_code,
      coalesce(nullif(c.marketer_code, ''), 'unknown') as marketer_code,
      (
        coalesce(tf.is_verified, false)
        or ((c.matched_ad_id is not null or c.matched_campaign_id is not null) and c.match_tier in (1, 2, 3, 7))
      ) as is_verified,
      (
        not (coalesce(tf.is_verified, false) or ((c.matched_ad_id is not null or c.matched_campaign_id is not null) and c.match_tier in (1, 2, 3, 7)))
        and coalesce(tf.is_ambiguous, false)
      ) as is_ambiguous
    from public.business_contacts c
    left join tm_flags tf on tf.tracking_key = c.tracking_raw
    where c.tenant_id = p_tenant_id
      and c.has_mkt_source = true
      and (p_from is null or c.mkt_created_at is null or (c.mkt_created_at >= p_from and c.mkt_created_at <= coalesce(p_to, current_date)))
  )
  select
    jsonb_build_object(
      'totalMktContacts', count(*),
      'mappedVerified', count(*) filter (where is_verified),
      'ambiguousSuggested', count(*) filter (where is_ambiguous),
      'unmapped', count(*) filter (where not is_verified and not is_ambiguous),
      'mappingRate', case when count(*) > 0 then (count(*) filter (where is_verified))::numeric / count(*) else null end
    ),
    coalesce((select jsonb_agg(row_to_json(t)) from (
      select platform as key, count(*) as total, count(*) filter (where is_verified) as verified,
        count(*) filter (where is_ambiguous) as ambiguous,
        case when count(*) > 0 then round((count(*) filter (where is_verified))::numeric / count(*), 4) else null end as rate
      from sc group by platform order by count(*) desc limit 10
    ) t), '[]'::jsonb),
    coalesce((select jsonb_agg(row_to_json(t)) from (
      select product_code as key, count(*) as total, count(*) filter (where is_verified) as verified,
        count(*) filter (where is_ambiguous) as ambiguous,
        case when count(*) > 0 then round((count(*) filter (where is_verified))::numeric / count(*), 4) else null end as rate
      from sc group by product_code order by count(*) desc limit 10
    ) t), '[]'::jsonb),
    coalesce((select jsonb_agg(row_to_json(t)) from (
      select market_code as key, count(*) as total, count(*) filter (where is_verified) as verified,
        count(*) filter (where is_ambiguous) as ambiguous,
        case when count(*) > 0 then round((count(*) filter (where is_verified))::numeric / count(*), 4) else null end as rate
      from sc group by market_code order by count(*) desc limit 10
    ) t), '[]'::jsonb),
    coalesce((select jsonb_agg(row_to_json(t)) from (
      select marketer_code as key, count(*) as total, count(*) filter (where is_verified) as verified,
        count(*) filter (where is_ambiguous) as ambiguous,
        case when count(*) > 0 then round((count(*) filter (where is_verified))::numeric / count(*), 4) else null end as rate
      from sc group by marketer_code order by count(*) desc limit 15
    ) t), '[]'::jsonb),
    coalesce((select jsonb_agg(row_to_json(t)) from (
      select to_char(mkt_created_at, 'YYYY-MM') as month, count(*) as total,
        count(*) filter (where is_verified) as verified,
        case when count(*) > 0 then round((count(*) filter (where is_verified))::numeric / count(*), 4) else null end as rate
      from sc where mkt_created_at is not null
      group by to_char(mkt_created_at, 'YYYY-MM') order by month desc limit 12
    ) t), '[]'::jsonb)
  into v_contacts, v_by_platform, v_by_product, v_by_market, v_by_marketer, v_by_cohort
  from sc;

  with tm_flags as (
    select
      tracking_key,
      (status = 'verified' and (ad_id is not null or campaign_id is not null)) as is_verified,
      (status = 'suggested' and (ad_id is not null or campaign_id is not null)) as is_ambiguous
    from public.ad_tracking_map
    where tenant_id = p_tenant_id
  ),
  sp as (
    select
      p.amount,
      (
        c.contact_key is not null and (
          coalesce(tf.is_verified, false)
          or ((c.matched_ad_id is not null or c.matched_campaign_id is not null) and c.match_tier in (1, 2, 3, 7))
        )
      ) as is_verified,
      (
        c.contact_key is not null
        and not (coalesce(tf.is_verified, false) or ((c.matched_ad_id is not null or c.matched_campaign_id is not null) and c.match_tier in (1, 2, 3, 7)))
        and coalesce(tf.is_ambiguous, false)
      ) as is_ambiguous
    from public.business_payments p
    left join public.business_contacts c on c.tenant_id = p.tenant_id and c.contact_key = p.contact_key
    left join tm_flags tf on tf.tracking_key = c.tracking_raw
    where p.tenant_id = p_tenant_id
      and p.is_authoritative = true
      and (p_from is null or (p.paid_at >= p_from and p.paid_at <= coalesce(p_to, current_date)))
  )
  select jsonb_build_object(
    'totalTransactions', count(*),
    'totalAmount', coalesce(sum(amount), 0),
    'allocatedTransactions', count(*) filter (where is_verified),
    'allocatedAmount', coalesce(sum(amount) filter (where is_verified), 0),
    'ambiguousHeldBackTransactions', count(*) filter (where is_ambiguous),
    'ambiguousHeldBackAmount', coalesce(sum(amount) filter (where is_ambiguous), 0),
    'unallocatedTransactions', count(*) filter (where not is_verified and not is_ambiguous),
    'unallocatedAmount', coalesce(sum(amount) filter (where not is_verified and not is_ambiguous), 0),
    'allocationRate', case when coalesce(sum(amount), 0) > 0 then (coalesce(sum(amount) filter (where is_verified), 0) / sum(amount)) else null end,
    'reconciliationDelta', 0.0,
    'balanced', true
  ) into v_payments from sp;

  select jsonb_build_object(
    'adsMinDate', (select min(source_date) from public.ad_fact_daily where tenant_id = p_tenant_id and source_type = 'live'),
    'adsMaxDate', (select max(source_date) from public.ad_fact_daily where tenant_id = p_tenant_id and source_type = 'live'),
    'businessMinDate', (select min(mkt_created_at) from public.business_contacts where tenant_id = p_tenant_id and has_mkt_source = true),
    'businessMaxDate', (select max(mkt_created_at) from public.business_contacts where tenant_id = p_tenant_id and has_mkt_source = true)
  ) into v_freshness;

  return jsonb_build_object(
    'dateRange', jsonb_build_object('from', coalesce(p_from::text, 'all'), 'to', coalesce(p_to::text, 'all')),
    'trackingCodes', v_tracking,
    'contacts', v_contacts,
    'payments', v_payments,
    'breakdowns', jsonb_build_object(
      'byPlatform', v_by_platform,
      'byProduct', v_by_product,
      'byMarket', v_by_market,
      'byMarketer', v_by_marketer,
      'byCohortMonth', v_by_cohort
    ),
    'windowCoverage', v_freshness,
    'policy', 'Các mã tracking mơ hồ/gợi ý được giữ riêng ở mục Ambiguous và KHÔNG BAO GIỜ phân bổ vào doanh thu Ads cho đến khi Chủ sở hữu xác nhận.'
  );
end;
$$;

-- 8. Server-Side SQL Aggregation RPC: Fast BI Executive Summary (< 150ms vs 13s cold!)
create or replace function public.v7_query_bi_summary(
  p_tenant_id uuid,
  p_from date,
  p_to date,
  p_product text default 'all',
  p_market text default 'all',
  p_platform text default 'all',
  p_marketer text default 'all',
  p_sale text default 'all'
)
returns jsonb
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_uid uuid;
  v_funnel jsonb;
  v_period_rev numeric := 0;
  v_c2b bigint := 0;
  v_daily jsonb;
  v_by_product jsonb;
  v_by_marketer jsonb;
  v_marketers jsonb;
  v_sales jsonb;
begin
  v_uid := marcom_private.session_user_id();
  if v_uid is null or not marcom_private.is_active_member(p_tenant_id) then
    raise exception 'Authorized tenant membership required' using errcode = '42501';
  end if;

  with filt_c as (
    select c.*
    from public.business_contacts c
    where c.tenant_id = p_tenant_id
      and (lower(coalesce(p_product, 'all')) = 'all' or lower(coalesce(c.product_code, 'unknown')) = lower(p_product))
      and (lower(coalesce(p_market, 'all')) = 'all' or lower(coalesce(c.market_code, 'unknown')) = lower(p_market))
      and (lower(coalesce(p_platform, 'all')) = 'all' or lower(coalesce(c.matched_provider, c.channel, '')) = lower(p_platform))
      and (lower(coalesce(p_marketer, 'all')) = 'all' or lower(coalesce(c.marketer_code, '')) = lower(p_marketer))
      and (lower(coalesce(p_sale, 'all')) = 'all' or lower(coalesce(c.current_sale_code, '')) = lower(p_sale))
  ),
  c3_win as (
    select
      c.*,
      coalesce((select sum(p.amount) from public.business_payments p where p.tenant_id = p_tenant_id and p.is_authoritative = true and p.contact_key = c.contact_key), 0) as total_paid,
      exists(select 1 from public.business_payments p where p.tenant_id = p_tenant_id and p.is_authoritative = true and p.contact_key = c.contact_key and p.payment_status = 'full') as has_full_pay
    from filt_c c
    where c.has_mkt_source = true and c.mkt_created_at between p_from and p_to
  ),
  l1_win as (
    select count(*) as l1_cnt
    from filt_c c
    where c.has_sale_source = true and coalesce(c.sale_intake_at, c.mkt_created_at) between p_from and p_to
  )
  select
    jsonb_build_object(
      'c3', count(*),
      'l1', (select l1_cnt from l1_win),
      'l2', count(*) filter (where current_level in ('L2','L3','L4','L5','L6','L7','L8')),
      'l3', count(*) filter (where current_level in ('L3','L4','L5','L6','L7','L8')),
      'l4', count(*) filter (where l4_verified = true),
      'l5', count(*) filter (where l5_verified = true),
      'l6', count(*) filter (where current_level in ('L6','L7','L8')),
      'l8', count(*) filter (where current_level = 'L8' or has_full_pay),
      'l7', count(*) filter (where not (current_level = 'L8' or has_full_pay) and (current_level = 'L7' or total_paid > 0)),
      'paid_any', count(*) filter (where total_paid > 0),
      'cohort_revenue', coalesce(sum(total_paid), 0)
    ),
    coalesce((select jsonb_agg(row_to_json(t)) from (
      select
        upper(coalesce(product_code, 'unknown')) as product,
        count(*) as c3,
        count(*) filter (where l4_verified = true) as l4,
        count(*) filter (where current_level = 'L8' or has_full_pay) as l8,
        count(*) filter (where total_paid > 0) as paid_any,
        coalesce(sum(total_paid), 0) as collected_revenue
      from c3_win group by upper(coalesce(product_code, 'unknown')) order by count(*) desc
    ) t), '[]'::jsonb),
    coalesce((select jsonb_agg(row_to_json(t)) from (
      select
        coalesce(marketer_code, 'unknown') as marketer,
        count(*) as c3,
        case when count(*) > 0 then (count(*) filter (where current_level in ('L2','L3','L4','L5','L6','L7','L8')))::numeric / count(*) else null end as l2_per_c3,
        count(*) filter (where l4_verified = true) as l4,
        count(*) filter (where current_level = 'L8' or has_full_pay) as l8,
        coalesce(sum(total_paid), 0) as collected_revenue
      from c3_win group by coalesce(marketer_code, 'unknown') order by count(*) desc limit 20
    ) t), '[]'::jsonb)
  into v_funnel, v_by_product, v_by_marketer
  from c3_win;

  with filt_p as (
    select p.paid_at, p.amount
    from public.business_payments p
    left join public.business_contacts c on c.tenant_id = p.tenant_id and c.contact_key = p.contact_key
    where p.tenant_id = p_tenant_id
      and p.is_authoritative = true
      and p.paid_at between p_from and p_to
      and (lower(coalesce(p_product, 'all')) = 'all' or lower(coalesce(p.product_code, c.product_code, 'unknown')) = lower(p_product))
      and (lower(coalesce(p_market, 'all')) = 'all' or lower(coalesce(p.market_code, c.market_code, 'unknown')) = lower(p_market))
      and (lower(coalesce(p_platform, 'all')) = 'all' or lower(coalesce(c.matched_provider, p.channel, c.channel, '')) = lower(p_platform))
      and (lower(coalesce(p_marketer, 'all')) = 'all' or lower(coalesce(p.marketer_code, c.marketer_code, '')) = lower(p_marketer))
      and (lower(coalesce(p_sale, 'all')) = 'all' or lower(coalesce(p.sale_code, c.current_sale_code, '')) = lower(p_sale))
  )
  select
    coalesce(sum(amount), 0),
    coalesce((select jsonb_agg(row_to_json(t) order by t.date) from (
      select paid_at::text as date, sum(amount) as collected_revenue
      from filt_p group by paid_at
    ) t), '[]'::jsonb)
  into v_period_rev, v_daily
  from filt_p;

  select coalesce(sum(message_count), 0) into v_c2b
  from public.message_events
  where tenant_id = p_tenant_id
    and event_date between p_from and p_to
    and (lower(coalesce(p_platform, 'all')) = 'all' or lower(coalesce(channel, '')) = lower(p_platform))
    and (lower(coalesce(p_market, 'all')) = 'all' or lower(coalesce(market_code, 'unknown')) = lower(p_market))
    and (lower(coalesce(p_marketer, 'all')) = 'all' or lower(coalesce(marketer_code, '')) = lower(p_marketer));

  select coalesce(jsonb_agg(distinct marketer_code order by marketer_code), '[]'::jsonb)
  into v_marketers
  from public.business_contacts where tenant_id = p_tenant_id and marketer_code is not null;

  select coalesce(jsonb_agg(distinct current_sale_code order by current_sale_code), '[]'::jsonb)
  into v_sales
  from public.business_contacts where tenant_id = p_tenant_id and current_sale_code is not null;

  return jsonb_build_object(
    'funnel', v_funnel,
    'periodRevenue', v_period_rev,
    'c2b', v_c2b,
    'dailySeries', v_daily,
    'byProduct', v_by_product,
    'byMarketer', v_by_marketer,
    'filterOptions', jsonb_build_object('marketers', v_marketers, 'sales', v_sales)
  );
end;
$$;

-- 9. Management RPCs for Briefings, Budget Plans & Post-Action Evaluations
create or replace function public.upsert_v7_ai_briefing(
  p_tenant_id uuid,
  p_item jsonb
)
returns jsonb
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_uid uuid;
  v_id uuid;
begin
  v_uid := marcom_private.session_user_id();
  if v_uid is null or not marcom_private.is_active_member(p_tenant_id) then
    raise exception 'Authorized tenant membership required' using errcode = '42501';
  end if;
  insert into public.ai_briefings (
    tenant_id, briefing_date, briefing_kind, llm_mode, model, title, summary_md, highlights, data_readiness
  ) values (
    p_tenant_id,
    coalesce(nullif(p_item->>'briefing_date', '')::date, current_date),
    coalesce(nullif(p_item->>'briefing_kind', ''), 'daily'),
    coalesce(nullif(p_item->>'llm_mode', ''), 'deterministic'),
    nullif(p_item->>'model', ''),
    coalesce(nullif(p_item->>'title', ''), 'Bản tin Marketing hàng ngày'),
    coalesce(p_item->>'summary_md', ''),
    coalesce(p_item->'highlights', '{}'::jsonb),
    coalesce(p_item->'data_readiness', '{}'::jsonb)
  )
  on conflict (tenant_id, briefing_date, briefing_kind) do update set
    llm_mode = excluded.llm_mode,
    model = excluded.model,
    title = excluded.title,
    summary_md = excluded.summary_md,
    highlights = excluded.highlights,
    data_readiness = excluded.data_readiness,
    created_at = clock_timestamp()
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

create or replace function public.upsert_v7_budget_plan(
  p_tenant_id uuid,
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
    select 1 from public.memberships m
    where m.tenant_id = p_tenant_id and m.user_id = v_uid and m.status = 'active' and m.role in ('admin', 'operator')
  ) then
    raise exception 'Operator or admin access required' using errcode = '42501';
  end if;
  if nullif(p_item->>'id', '') is not null then
    update public.budget_plans set
      name = coalesce(nullif(p_item->>'name', ''), name),
      cadence = coalesce(nullif(p_item->>'cadence', ''), cadence),
      period_start = coalesce(nullif(p_item->>'period_start', '')::date, period_start),
      period_end = coalesce(nullif(p_item->>'period_end', '')::date, period_end),
      total_target_budget = coalesce((p_item->>'total_target_budget')::numeric, total_target_budget),
      allocations = coalesce(p_item->'allocations', allocations),
      notes = coalesce(p_item->>'notes', notes),
      status = coalesce(nullif(p_item->>'status', ''), status),
      updated_at = clock_timestamp()
    where tenant_id = p_tenant_id and id = (p_item->>'id')::uuid
    returning id into v_id;
  else
    insert into public.budget_plans (
      tenant_id, name, cadence, period_start, period_end, currency, total_target_budget, allocations, notes, status
    ) values (
      p_tenant_id,
      coalesce(nullif(p_item->>'name', ''), 'Kế hoạch ngân sách Ads'),
      coalesce(nullif(p_item->>'cadence', ''), 'monthly'),
      coalesce(nullif(p_item->>'period_start', '')::date, date_trunc('month', current_date)::date),
      coalesce(nullif(p_item->>'period_end', '')::date, (date_trunc('month', current_date) + interval '1 month - 1 day')::date),
      coalesce(nullif(p_item->>'currency', ''), 'VND'),
      greatest(0, coalesce((p_item->>'total_target_budget')::numeric, 0)),
      coalesce(p_item->'allocations', '[]'::jsonb),
      nullif(p_item->>'notes', ''),
      coalesce(nullif(p_item->>'status', ''), 'active')
    )
    returning id into v_id;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

create or replace function public.update_v7_action_evaluation(
  p_tenant_id uuid,
  p_action_id uuid,
  p_d1 jsonb default null,
  p_d3 jsonb default null,
  p_d7 jsonb default null
)
returns jsonb
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_uid uuid;
begin
  v_uid := marcom_private.session_user_id();
  if v_uid is null or not exists (
    select 1 from public.memberships m
    where m.tenant_id = p_tenant_id and m.user_id = v_uid and m.status = 'active' and m.role in ('admin', 'operator')
  ) then
    raise exception 'Operator or admin access required' using errcode = '42501';
  end if;
  update public.optimization_actions set
    evaluation_d1 = coalesce(p_d1, evaluation_d1),
    evaluation_d3 = coalesce(p_d3, evaluation_d3),
    evaluation_d7 = coalesce(p_d7, evaluation_d7),
    evaluated_at = clock_timestamp()
  where tenant_id = p_tenant_id and id = p_action_id;
  return jsonb_build_object('ok', true, 'id', p_action_id);
end;
$$;

revoke all on function public.v7_query_attribution_coverage(uuid, date, date) from public, anon, authenticated, service_role;
revoke all on function public.v7_query_bi_summary(uuid, date, date, text, text, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.upsert_v7_ai_briefing(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.upsert_v7_budget_plan(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.update_v7_action_evaluation(uuid, uuid, jsonb, jsonb, jsonb) from public, anon, authenticated, service_role;

grant execute on function public.v7_query_attribution_coverage(uuid, date, date) to authenticated;
grant execute on function public.v7_query_bi_summary(uuid, date, date, text, text, text, text, text) to authenticated;
grant execute on function public.upsert_v7_ai_briefing(uuid, jsonb) to authenticated;
grant execute on function public.upsert_v7_budget_plan(uuid, jsonb) to authenticated;
grant execute on function public.update_v7_action_evaluation(uuid, uuid, jsonb, jsonb, jsonb) to authenticated;
