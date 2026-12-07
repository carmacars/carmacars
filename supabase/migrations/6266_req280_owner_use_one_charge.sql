-- 6266 (REQ-280, Dec 7 2026): the charges of an owner's own booking after Stripe closed (REQ-689) and the owner bank debit
-- moved to Airwallex (REQ-792, 6260).
--
-- 1. app.owner_use_bill (3270) still took the first active card in owner_payment_methods. Every such card is a Stripe card
--    (an Airwallex owner card payment is never saved, web/src/server/owner/payment.ts), so the owner got "charged to your
--    card" and, within the hour, "we could not take it" (app.owner_debit_fallback, 6260). Now the invoice is collected at once
--    only by the Airwallex bank debit (a cst_ consent, app.owner_debit_awx); otherwise it is due now with the pay link, then
--    the statement takes it at the earlier of 7 days and the cut-off, as before.
-- 2. One charge per owner-use charge. A line billed to the owner (owner_invoice_id set) is never billed again (3270), and an
--    invoice has one immediate attempt (unique owner_invoice_id, attempt_no). What stayed open was the driver's card: staff
--    could still charge the card on file or send a pay link for the fees of an owner-use booking, and the owner was then
--    billed the same fees. app.card_charge_begin and app.payreq_create now refuse a charge on an owner-use booking while
--    owner_use_bill is on (a deposit hold or saving a card stays as it was).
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
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6266: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. collected at once only by the Airwallex bank debit
select pg_temp.patch_fn('app.owner_use_bill(uuid, uuid, timestamptz)'::regprocedure,
  $o$   where mth.owner_id = i.owner_id and mth.kind = 'card' and mth.status = 'active'$o$,
  $n$   where false -- 6266: no owner card is saved since Stripe closed (REQ-689); a card pays from the invoice's pay link
     and mth.owner_id = i.owner_id and mth.kind = 'card' and mth.status = 'active'$n$);
select pg_temp.patch_fn('app.owner_use_bill(uuid, uuid, timestamptz)'::regprocedure,
  $o$and m is not null and s.owner_debit_enabled then$o$,
  $n$and m is not null and s.owner_debit_enabled and app.owner_debit_awx(i.owner_id) then$n$);

-- the first notice of an invoice due now claims no attempt that was never made (with no debit on file, pay_now is the first state)
select pg_temp.patch_fn('app.owner_use_notify(uuid, text, text)'::regprocedure,
  $o$format('We could not take it from a payment method on file. Please pay invoice %s now from the link.$o$,
  $n$format(case when p_key like 'failed:%' then 'The automatic bank debit did not go through. ' else '' end || 'Please pay invoice %s now from the link: by card, or by e-Transfer with the invoice number.$n$);

update notification_catalogue
   set trigger_text = 'Owner-use charges (3270, 6266): the charges of a booking the owner made for themselves or for someone else were billed to the owner (a bank debit started on Airwallex, or due now with the pay link); a reminder while unpaid; and when the unpaid invoice moves to the next statement.'
 where code = 'owner_use_charges';

-- ================================================================ 2. never the driver's card as well
create function app.owner_use_card_guard(p jsonb) returns void
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare b bookings;
begin
  if not app.owner_use_bill_on() then return; end if;
  select * into b from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
  if b.id is null or b.booking_type::text <> 'owner' then return; end if;
  raise exception 'Booking % is the owner''s own booking: its charges are billed to the owner on an owner invoice, never to a card here', b.booking_number
    using errcode = '23514';
end $$;
revoke all on function app.owner_use_card_guard(jsonb) from public, anon, authenticated;
grant execute on function app.owner_use_card_guard(jsonb) to service_role;

alter function app.card_charge_begin(uuid, jsonb) rename to card_charge_begin_pre6266;
create function app.card_charge_begin(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if coalesce(nullif(p ->> 'covers', ''), 'later') <> 'deposit' then perform app.owner_use_card_guard(p); end if;
  return app.card_charge_begin_pre6266(p_by, p);
end $$;
select pg_temp.copy_grants('app.card_charge_begin(uuid, jsonb)'::regprocedure, 'app.card_charge_begin_pre6266(uuid, jsonb)'::regprocedure);

alter function app.payreq_create(uuid, jsonb) rename to payreq_create_pre6266;
create function app.payreq_create(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if coalesce(nullif(p ->> 'kind', ''), 'charge') = 'charge' then perform app.owner_use_card_guard(p); end if;
  return app.payreq_create_pre6266(p_by, p);
end $$;
select pg_temp.copy_grants('app.payreq_create(uuid, jsonb)'::regprocedure, 'app.payreq_create_pre6266(uuid, jsonb)'::regprocedure);
