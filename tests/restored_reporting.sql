begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
do $test$
begin
  if not exists (
    select 1 from public.v_marketing_overview
    where report_date = '2026-12-01' and currency = 'VND'
      and spend = 100000000 and net_revenue = 470000000
      and round(mer, 2) = 4.70 and contribution_profit = 80000000
  ) then
    raise exception 'restored CSV reconciliation failed';
  end if;
end
$test$;

set local request.jwt.claims = '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';
do $test$
begin
  if exists (select 1 from public.v_marketing_overview) then
    raise exception 'restored report leaked to another tenant';
  end if;
end
$test$;
rollback;
