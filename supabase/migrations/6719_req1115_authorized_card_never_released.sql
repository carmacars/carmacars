-- REQ-1115 (Dec 12 2026, CC-10865): an authorized card payment is never released because of its card type.
-- [person 30] paid $222.16 with a debit card twice (18:18 and 18:22 UTC). The bank authorized both; the database refused them
-- ("The Card on File must be a credit card in the renter's name", card_types_accepted = credit) and the site released
-- each hold ("Released by CarmaCars"), so the renter saw "Payment not available" while his bank showed the charge.
-- The owner's rule (REQ-1107, Dec 12): renters choose credit, debit or e-Transfer themselves; debit takes a 2x deposit.
-- So a renter's debit or prepaid card that the bank authorized is taken: the booking allows debit (as the Admin's
-- "Allow debit and prepaid cards" does, 0230), which also makes the deposit the 2x debit deposit, and the choice is debit
-- where 6715 is in. Card coverage (option 2) still needs a credit card: that refusal stays.

set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

alter function app.record_booking_payment(uuid, jsonb, bigint, integer, jsonb, text, uuid) rename to record_booking_payment_pre6719;
create function app.record_booking_payment(p_booking uuid, p_processor jsonb, p_amount_cents bigint, p_offer_version integer,
                                           p_card jsonb default null, p_event_id text default null, p_by uuid default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
begin
  select * into b from bookings where id = p_booking for update;
  if b.id is not null and b.status = 'pending_payment' and b.booking_type <> 'owner' and b.coverage_option is distinct from 2
     and p_card is not null and (p_card ->> 'is_credit') = 'false' and not app.booking_card_ok(b.id, p_card) then
    update bookings set debit_allowed_at = now(), debit_allowed_by = null,
           debit_allowed_reason = 'The renter paid with a debit or prepaid card the bank authorized (REQ-1115)', updated_at = now()
     where id = b.id;
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and column_name = 'renter_pay_choice') then
      execute 'update bookings set renter_pay_choice = ''debit'' where id = $1' using b.id;
    end if;
  end if;
  return app.record_booking_payment_pre6719(p_booking, p_processor, p_amount_cents, p_offer_version, p_card, p_event_id, p_by);
end $$;
select pg_temp.copy_grants('app.record_booking_payment(uuid, jsonb, bigint, integer, jsonb, text, uuid)'::regprocedure,
                           'app.record_booking_payment_pre6719(uuid, jsonb, bigint, integer, jsonb, text, uuid)'::regprocedure);
revoke all on function app.record_booking_payment_pre6719(uuid, jsonb, bigint, integer, jsonb, text, uuid) from public, anon, authenticated;
grant execute on function app.record_booking_payment_pre6719(uuid, jsonb, bigint, integer, jsonb, text, uuid) to service_role;

-- Staff pay links (0213) released an authorized debit card the same way: the link's booking now takes debit instead
-- (card coverage still needs a credit card).
alter function public.server_payreq_card_ok(uuid, jsonb) rename to server_payreq_card_ok_pre6719;
alter function public.server_payreq_card_ok_pre6719(uuid, jsonb) set schema app;
create function public.server_payreq_card_ok(p_id uuid, p_card jsonb) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  q payment_requests;
begin
  select * into q from payment_requests where id = p_id;
  if q.id is not null and q.booking_id is not null and q.kind <> 'setup' and coalesce(p_card ->> 'funding', '') <> 'credit'
     and not app.booking_card_ok(q.booking_id, p_card)
     and exists (select 1 from bookings b where b.id = q.booking_id and b.booking_type <> 'owner' and b.coverage_option is distinct from 2) then
    update bookings set debit_allowed_at = now(), debit_allowed_by = null,
           debit_allowed_reason = 'The renter paid a pay link with a debit or prepaid card the bank authorized (REQ-1115)', updated_at = now()
     where id = q.booking_id;
  end if;
  return app.server_payreq_card_ok_pre6719(p_id, p_card);
end $$;
select pg_temp.copy_grants('public.server_payreq_card_ok(uuid, jsonb)'::regprocedure, 'app.server_payreq_card_ok_pre6719(uuid, jsonb)'::regprocedure);
revoke all on function app.server_payreq_card_ok_pre6719(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.server_payreq_card_ok_pre6719(uuid, jsonb) to service_role;
