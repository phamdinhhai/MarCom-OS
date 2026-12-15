-- MarCom OS V9.1: Partial indexes on contact_level_events for fast date-window BI queries.
-- Additive & idempotent; eliminates 24-page Seq Scan + Sort across 101k+ contact_level_events rows.

create index if not exists idx_v91_cle_verified_occurred
  on public.contact_level_events (tenant_id, occurred_at)
  where event_kind = 'verified_source_date';

create index if not exists idx_v91_cle_observed_at
  on public.contact_level_events (tenant_id, observed_at)
  where event_kind = 'observed_snapshot_change';
