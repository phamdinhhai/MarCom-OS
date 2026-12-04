begin;

-- Expose normalized line-item evidence to the read-only Commerce page. The
-- underlying provider_evidence row remains tenant-scoped by RLS.
create or replace view public.v_provider_commerce_detail with (security_invoker = true) as
select tenant_id, connection_id, provider, asset_id, source_type, kind, external_id, external_order_id,
  (coalesce(placed_at, source_updated_at) at time zone source_timezone)::date as report_date,
  source_status, currency, source_total, null::numeric as settled_total, jsonb_array_length(items) as item_rows,
  ingested_at, paid_at, items
from public.provider_evidence where kind in ('order', 'refund');
revoke all on public.v_provider_commerce_detail from public, anon, authenticated, service_role;
grant select on public.v_provider_commerce_detail to authenticated;

commit;
