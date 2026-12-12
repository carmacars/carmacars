-- 6620 (REQ-1009 follow-up, Dec 12 2026): commissions on a rental an insurer pays become due when the insurer's invoice is paid.
-- booking_paid_in_full only counted the renter's payments, and recording an insurer payment never ran the commission syncs,
-- so the partner-sourced and sales commissions of every insurer-billed rental stayed accruing (Darren's four CAA rentals:
-- CC-10140, CC-10141, CC-10661, CC-10665, all paid by CAA). SCHEMA_MARKER 6620.
-- 1. An insurer-billed booking is paid in full when it has an insurer invoice, every one of its invoices is paid, and no
--    statement to the renter is still open (the renter's own extras are on the statements).
-- 2. An insurer invoice payment (status or paid_cents change) runs the same syncs a renter payment runs.
-- 3. Backfill: every insurer-billed booking with an invoice is synced once.
set local check_function_bodies = off;

alter function app.booking_paid_in_full(uuid) rename to booking_paid_in_full_pre6620;
create function app.booking_paid_in_full(p_booking uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when exists (select 1 from bookings b where b.id = p_booking and b.bill_to = 'insurer')
      then exists (select 1 from insurer_invoices i where i.booking_id = p_booking)
           and not exists (select 1 from insurer_invoices i where i.booking_id = p_booking and i.status <> 'paid')
           and app.ntf_booking_balance(p_booking) = 0
    else app.booking_paid_in_full_pre6620(p_booking)
  end
$$;
do $$
declare g text;
begin
  execute 'revoke all on function app.booking_paid_in_full(uuid) from public, anon, authenticated';
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.booking_paid_in_full_pre6620(uuid)', 'execute') then
      execute format('grant execute on function app.booking_paid_in_full(uuid) to %I', g);
    end if;
  end loop;
end $$;

create trigger insurer_invoices_commission_sync after insert or update of status, paid_cents on insurer_invoices
  for each row execute function app.commission_sync_trigger();
create trigger insurer_invoices_referral_partner_sync after insert or update of status, paid_cents on insurer_invoices
  for each row execute function app.referral_partner_sync_trigger();

do $$
declare b record;
begin
  for b in select distinct i.booking_id from insurer_invoices i join bookings x on x.id = i.booking_id where x.bill_to = 'insurer' loop
    perform app.commission_sync(b.booking_id);
    if exists (select 1 from bookings x where x.id = b.booking_id and x.referral_partner_id is not null)
       or exists (select 1 from referral_partner_earnings e where e.booking_id = b.booking_id) then
      perform app.referral_partner_sync(b.booking_id);
    end if;
  end loop;
end $$;
