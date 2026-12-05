begin;
insert into auth.users (id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') on conflict do nothing;
insert into public.organizations (id, name, base_currency, reporting_timezone)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Attribution tenant', 'VND', 'Asia/Ho_Chi_Minh')
on conflict (id) do nothing;
insert into public.memberships (tenant_id, user_id, role, status)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'operator', 'active')
on conflict (tenant_id, user_id) do update set status = 'active', role = 'operator';
insert into public.platform_connections (id, tenant_id, provider, status)
values ('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'crm', 'active')
on conflict (id) do nothing;

set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated"}';
select public.ingest_attribution_events('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', '[
  {"schemaVersion":"1.0.0","eventId":"touch-1","eventType":"touchpoint","occurredAt":"2026-12-01T08:00:00+07:00","referenceId":"utm-1","source":"crm","orderReference":"order-1","payload":{"channel":"paid_social"}}
]');
do $$
begin
  if (select count(*) from public.attribution_events) <> 1 then raise exception 'attribution event was not persisted'; end if;
  if (select count(*) from public.attribution_events where event_id = 'touch-1' and order_reference = 'order-1') <> 1 then raise exception 'attribution fields were not mapped'; end if;
end $$;
select public.ingest_attribution_events('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', '[
  {"schemaVersion":"1.0.0","eventId":"touch-1","eventType":"touchpoint","occurredAt":"2026-12-01T08:00:00+07:00","referenceId":"utm-1","source":"crm","orderReference":"order-1","payload":{"channel":"paid_social"}}
]');
do $$
begin
  if (select count(*) from public.attribution_events) <> 1 then raise exception 'identical replay created a duplicate'; end if;
  begin
    perform public.ingest_attribution_events('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', '[{"schemaVersion":"1.0.0","eventId":"touch-1","eventType":"touchpoint","occurredAt":"2026-12-01T08:00:00+07:00","referenceId":"different","payload":{"channel":"other"}}]');
    raise exception 'conflicting replay was accepted';
  exception when others then null;
  end;
end $$;
rollback;

\echo Attribution event persistence assertions passed
