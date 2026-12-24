-- 7217 (REQ-1200, Dec 15): the owner-invoices job failed every run on the billing day (88 runs from 11:10 UTC) because one
-- car (no fee terms for 2026-12) raised an error inside app.generate_owner_invoices, which rolled back every other car's
-- invoice too. No owner got a December invoice.
-- Now each car runs on its own: a car that fails gets one Admin To do (owner_invoice_skipped, on the owner's Terms tab,
-- with the reason) and the run goes on to the next car. When the car's invoice is made on a later run (Admin > Owner money >
-- Run the monthly invoices), its To do closes. No owner terms are changed.
-- Replaced from its live definition (0029 era loop); the job and the Admin action keep calling it the same way.
create or replace function app.generate_owner_invoices(p_month date, p_by uuid default null) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_month date := app.month_start(p_month);
  r record;
  n integer := 0;
  m date;
begin
  for r in select v.id, v.owner_id, concat_ws(' ', v.year, v.make, v.model) as car from vehicles v
            where v.enrollment_date is not null and v.billing_case in ('managed', 'self_managed')
            order by v.id
  loop
    foreach m in array array[(v_month - interval '1 month')::date, v_month] loop
      begin
        if app.generate_owner_invoice(r.id, m, p_by) is not null then n := n + 1; end if;
        update tasks set status = 'done', completed_at = now()
         where dedupe_key = format('owner_invoice_skipped:%s:%s', r.id, m) and status in ('open', 'in_progress', 'waiting');
      exception when others then
        perform app.raise_task('owner_invoice_skipped',
          format('Owner invoice not made for %s: %s', to_char(m, 'FMMonth YYYY'), coalesce(nullif(r.car, ''), 'a car')),
          format('%s. Fix it on the owner''s Terms tab, then Owner money > Invoices > Run the monthly invoices for %s.', sqlerrm, to_char(m, 'YYYY-MM-DD')),
          p_vehicle => r.id, p_owner => r.owner_id, p_priority => 'high', p_queue => 'admin',
          p_dedupe => format('owner_invoice_skipped:%s:%s', r.id, m));
      end;
    end loop;
  end loop;
  return n;
end $$;
revoke all on function app.generate_owner_invoices(date, uuid) from public, anon, authenticated;
grant execute on function app.generate_owner_invoices(date, uuid) to service_role;
