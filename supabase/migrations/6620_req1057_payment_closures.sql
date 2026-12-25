-- 6620 (REQ-1057, coordinator for "Finish payment fixes with new tools", Dec 12 2026): what still blocked the payment
-- back-entries after 6575.
--   1. CC-10036 return: 4t's 6434 left splits of a partner car we buy with partner_rate_basis off but the old partner markup
--      kept (its update did not zero partner_markup_cents). The next split (0093's upsert) writes owner revenue without the
--      markup, so the owner revenue rule refused every return. A split not on the partner rate keeps no markup; the rows left
--      that way are put right here.
--   2. void_payment voids a website card row that has no money behind it (a reversal at Stripe, a row Stripe never had),
--      with no_money: true and a reason; a refund recorded against it goes with it, a deposit it took is open again.
--   3. A deposit received after the return is recorded (an Admin), and a card deposit taken outside the site (the Stripe or
--      Airwallex dashboard, a terminal) is recorded by hand as a charged deposit (record_payment covers deposit, method card).
--   4. A payment voided on the platform no longer counts as "already recorded": it can be linked to the right booking.
--   5. change_booking_fees adds an extension (or another charge) to a closed booking, dated when it happened, without billing
--      the deposit or the card when it was paid outside the site (bill: false).
-- SCHEMA_MARKER 6620. No applied migration is edited: functions are wrapped or patched (pg_temp.patch_fn) from the live text.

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
  if position(p_old in d) = 0 then raise exception '6620: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. no partner markup off the partner rate
alter function app.compute_booking_split(uuid) rename to compute_booking_split_pre6620;
create function app.compute_booking_split(p_booking uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  -- the markup belongs to the partner rate (0156 writes it there); a split off it gives the markup back to owner revenue first,
  -- so every later step keeps the owner revenue rule
  update booking_splits set owner_revenue_cents = owner_revenue_cents + partner_markup_cents, partner_markup_cents = 0
   where booking_id = p_booking and owner_statement_id is null and not partner_rate_basis and partner_markup_cents <> 0;
  perform app.compute_booking_split_pre6620(p_booking);
end $$;
select pg_temp.copy_grants('app.compute_booking_split(uuid)'::regprocedure, 'app.compute_booking_split_pre6620(uuid)'::regprocedure);
revoke all on function app.compute_booking_split_pre6620(uuid) from public, anon, authenticated;

-- the rows 6434 left that way: a partner car we buy, so CarmaCars keeps the markup too (owner revenue = what was charged)
update booking_splits set owner_revenue_cents = owner_revenue_cents + partner_markup_cents,
       company_share_cents = company_share_cents + partner_markup_cents, partner_markup_cents = 0
 where owner_statement_id is null and not partner_rate_basis and partner_markup_cents <> 0 and app.partner_purchase(vehicle_id);

-- ================================================================ 2. void a website card row with no money behind it
select pg_temp.patch_fn('app.payment_void_any(uuid,jsonb)'::regprocedure,
  $o$    if exists (select 1 from payments x where x.booking_id = b.id and x.id::text = p ->> 'payment_id') then
      raise exception 'This payment was taken on the website, not recorded by hand: it cannot be voided. A refund is prepared as a To do' using errcode = '23514';
    end if;$o$,
  $n$    if exists (select 1 from payments x where x.booking_id = b.id and x.id::text = p ->> 'payment_id') then
      if coalesce((p ->> 'no_money')::boolean, false) then
        return app.payment_void_website(p_by, b, (p ->> 'payment_id')::uuid, v_reason);
      end if;
      raise exception 'This payment was taken on the website, not recorded by hand. If money was kept, a refund is prepared as a To do. If no money is behind it (reversed at Stripe or Airwallex, or a row the processor never had), send no_money: true' using errcode = '23514';
    end if;$n$);

create function app.payment_void_website(p_by uuid, b bookings, p_payment uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  x payments;
  d deposits;
  v_refunds bigint;
begin
  perform app.assert_admin(p_by);
  if p_reason is null or length(p_reason) < 10 then
    raise exception 'Say why no money is behind this payment (10 characters or more, for example "Reversed at Stripe on Nov 3")' using errcode = '22023';
  end if;
  select * into x from payments where id = p_payment and booking_id = b.id for update;
  if x.id is null then raise exception 'No payment % on %', p_payment, b.booking_number using errcode = 'P0002'; end if;
  if x.status = 'cancelled' then raise exception 'This payment was already voided' using errcode = '23514'; end if;
  if exists (select 1 from manual_payments m where m.payment_id = x.id) then
    raise exception 'This payment was recorded by hand: void it without no_money' using errcode = '22023';
  end if;
  select * into d from deposits where booking_id = b.id and hold_payment_id = x.id for update;
  if d.id is not null and (d.released_cents > 0 or d.applied_cents > 0 or d.held_back_cents > 0) then
    raise exception 'The deposit this payment took was already used or given back: settle the deposit first' using errcode = '23514';
  end if;
  -- the payment and any refund recorded against it: no money moved either way
  select coalesce(sum(amount_cents), 0) into v_refunds from payments where parent_payment_id = x.id and kind = 'refund' and status = 'succeeded';
  update payments set status = 'cancelled', last_decline_code = left('voided: ' || p_reason, 200)
   where id = x.id or (parent_payment_id = x.id and kind = 'refund' and status = 'succeeded');
  update booking_line_items set payment_id = null where booking_id = b.id and payment_id = x.id;
  if d.id is not null then
    update deposits set status = 'pending', method = 'card_hold', paid_method = null, amount_cents = greatest(b.deposit_cents, 0), captured_cents = 0,
           hold_payment_id = null, taken_at = null, hold_expires_at = null where id = d.id;
    insert into deposit_events (deposit_id, kind, amount_cents, payment_id, note, created_by)
    values (d.id, 'voided', x.amount_cents, x.id, left('Voided, no money behind it: ' || p_reason, 500), p_by);
  end if;
  perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, b.current_offer_version,
    format('%s card payment of %s voided, no money behind it: %s%s', case x.purpose when 'deposit' then 'Deposit' when 'tip' then 'Tip' else 'Website' end,
           app.fmt_money(x.amount_cents), p_reason, case when v_refunds > 0 then format(' (its refund of %s goes with it)', app.fmt_money(v_refunds)) else '' end),
    p_by, 'staff', jsonb_build_object('payment_id', x.id, 'voided', true, 'no_money', true));
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'payment_void_website', 'payments', x.id::text,
          jsonb_build_object('status', x.status, 'amount_cents', x.amount_cents, 'purpose', x.purpose, 'card_last4', x.card_last4, 'refunds_cents', v_refunds),
          jsonb_build_object('status', 'cancelled', 'reason', p_reason, 'booking', b.booking_number));
  begin perform app.compute_booking_split(b.id); exception when others then null; end;
  return jsonb_build_object('ok', true, 'booking_number', b.booking_number,
    'voided', jsonb_build_object('payment_id', x.id, 'amount_cents', x.amount_cents, 'purpose', x.purpose, 'card_last4', x.card_last4, 'refunds_voided_cents', v_refunds),
    'deposit_open_again', d.id is not null);
end $$;
revoke all on function app.payment_void_website(uuid, bookings, uuid, text) from public, anon, authenticated;
grant execute on function app.payment_void_website(uuid, bookings, uuid, text) to service_role;

-- ================================================================ 3. a deposit after the return, a card deposit by hand
select pg_temp.patch_fn('app.record_offline_deposit(uuid,uuid,text,bigint,text,date,text)'::regprocedure,
  $o$  if b.status not in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent') then$o$,
  $n$  if b.status not in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent')
     and not (b.status in ('returned', 'closed') and app.user_is_admin(p_by)) then$n$);

create function app.deposit_card_record(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings := app.booking_by_ref(p ->> 'booking');
  d deposits;
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
  v_on date := coalesce(nullif(p ->> 'received_on', '')::date, app.today());
  v_ref text := nullif(btrim(coalesce(p ->> 'reference', '')), '');
  v_last4 text := nullif(btrim(coalesce(p ->> 'card_last4', '')), '');
  v_note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
  v_provider text;
  v_pay uuid;
begin
  perform app.assert_admin(p_by);
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if b.status in ('cancelled', 'declined', 'expired') then raise exception 'Booking % is %: nothing is owed on it', b.booking_number, b.status using errcode = '23514'; end if;
  if b.booking_type = 'owner' then raise exception 'Booking % has no deposit to take', b.booking_number using errcode = '23514'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'Enter the amount the card was charged for the deposit' using errcode = '22023'; end if;
  if v_on > app.today() then raise exception 'The date received cannot be in the future' using errcode = '22023'; end if;
  if v_last4 is not null and v_last4 !~ '^[0-9]{4}$' then raise exception 'card_last4 is the last 4 digits of the card' using errcode = '22023'; end if;
  if v_ref is null and v_note is null then raise exception 'Give the Stripe or Airwallex payment id as reference, or a note saying where the card was charged' using errcode = '22023'; end if;
  v_provider := case when v_ref ~ '^(pi|ch|py)_' then 'stripe' when v_ref ~ '^int_' then 'airwallex' end;
  if v_ref is not null and app.stripe_known(v_ref, case when v_ref ~ '^ch_' then v_ref end) then
    raise exception 'This card payment is already recorded on the platform: nothing is recorded twice' using errcode = '23505';
  end if;
  select * into d from deposits where booking_id = b.id for update;
  if d.id is not null and d.status not in ('pending', 'failed') then raise exception 'The deposit on % has already been taken', b.booking_number using errcode = '23514'; end if;
  insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, card_last4, processed_at, created_by, provider)
  values (b.id, b.renter_id, 'deposit', 'charge', 'card', v_amount, 'succeeded', v_last4, app.local_midnight(v_on) + interval '12 hours', p_by, v_provider)
  returning id into v_pay;
  insert into payment_processor_details (payment_id, processor, processor_payment_id, processor_charge_id, raw)
  values (v_pay, coalesce(v_provider, 'offline'), coalesce(v_ref, 'card:' || v_pay::text), case when v_ref ~ '^ch_' then v_ref end,
          jsonb_strip_nulls(jsonb_build_object('recorded_by', p_by, 'source', 'dashboard', 'covers', 'deposit', 'note', v_note, 'outside_site', true, 'received_on', v_on)));
  insert into manual_payments (payment_id, target, booking_id, renter_id, method, amount_cents, received_on, reference, note, recorded_by, covers, card_last4, card_source, stripe_verified)
  values (v_pay, 'booking', b.id, b.renter_id, 'card', v_amount, v_on, v_ref, coalesce(v_note, 'Card deposit charged outside the site, recorded by hand'), p_by, 'deposit', v_last4, 'dashboard', false);
  insert into deposits as x (booking_id, amount_cents, method, status, hold_payment_id, taken_at, captured_cents)
  values (b.id, v_amount, 'charged', 'captured', v_pay, app.local_midnight(v_on) + interval '12 hours', v_amount)
  on conflict (booking_id) do update set amount_cents = excluded.amount_cents, method = 'charged', paid_method = null, status = 'captured', hold_payment_id = excluded.hold_payment_id,
         taken_at = excluded.taken_at, hold_expires_at = null, captured_cents = excluded.captured_cents
  returning * into d;
  insert into deposit_events (deposit_id, kind, amount_cents, payment_id, note, created_by)
  values (d.id, 'taken', v_amount, v_pay, 'charged to ' || app.card_words(null, v_last4) || ' outside the site, recorded by hand', p_by);
  update bookings set deposit_pay_method = 'card' where id = b.id and deposit_pay_method is distinct from 'card';
  perform app.resolve_tasks(array['take_deposit', 'deposit_declined'], b.id, p_by, 'Card deposit recorded by hand');
  perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, b.current_offer_version,
    format('Deposit of %s charged to %s on %s, recorded by hand%s', app.fmt_money(v_amount), app.card_words(null, v_last4), app.fmt_day(v_on), coalesce(' (' || v_ref || ')', '')),
    p_by, 'staff', jsonb_build_object('payment_id', v_pay, 'covers', 'deposit', 'method', 'card', 'reference', v_ref));
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'deposit_card_record', 'bookings', b.id::text, null,
          jsonb_build_object('payment_id', v_pay, 'amount_cents', v_amount, 'received_on', v_on, 'reference', v_ref, 'card_last4', v_last4));
  return jsonb_build_object('ok', true, 'payment_id', v_pay, 'deposit_id', d.id, 'amount_cents', v_amount, 'taken_cents', v_amount, 'method', 'card');
end $$;
revoke all on function app.deposit_card_record(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.deposit_card_record(uuid, jsonb) to service_role;

-- Record a payment, deposit by card (or card terminal): the card deposit above, for an Admin
alter function app.record_booking_payment(uuid, jsonb) rename to record_booking_payment_pre6620;
create function app.record_booking_payment(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p ->> 'covers' = 'deposit' and p ->> 'method' in ('card', 'card_terminal') then return app.deposit_card_record(p_by, p); end if;
  return app.record_booking_payment_pre6620(p_by, p);
end $$;
select pg_temp.copy_grants('app.record_booking_payment(uuid,jsonb)'::regprocedure, 'app.record_booking_payment_pre6620(uuid,jsonb)'::regprocedure);
revoke all on function app.record_booking_payment_pre6620(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.record_booking_payment_pre6620(uuid, jsonb) to service_role;

-- ================================================================ 4. a voided payment is not "already recorded"
select pg_temp.patch_fn('app.stripe_known(text,text)'::regprocedure,
  $o$  select exists (select 1 from payment_processor_details x where p_intent is not null and x.processor_payment_id = p_intent)
      or exists (select 1 from payment_processor_details x where p_charge is not null and x.processor_charge_id = p_charge)$o$,
  $n$  select exists (select 1 from payment_processor_details x join payments y on y.id = x.payment_id
                   where p_intent is not null and x.processor_payment_id = p_intent and y.status <> 'cancelled')
      or exists (select 1 from payment_processor_details x join payments y on y.id = x.payment_id
                  where p_charge is not null and x.processor_charge_id = p_charge and y.status <> 'cancelled')$n$);

select pg_temp.patch_fn('app.record_card_payment_pre0203(uuid,jsonb)'::regprocedure,
  $o$    if exists (select 1 from payment_processor_details x where x.processor in ('stripe', 'airwallex') and (x.processor_payment_id = v_intent or (v_charge is not null and x.processor_charge_id = v_charge))) then$o$,
  $n$    if exists (select 1 from payment_processor_details x join payments y on y.id = x.payment_id where y.status <> 'cancelled'
                and x.processor in ('stripe', 'airwallex') and (x.processor_payment_id = v_intent or (v_charge is not null and x.processor_charge_id = v_charge))) then$n$);

-- ================================================================ 5. an extension (or another charge) on a closed booking, dated
create or replace function app.named_fee_code(p_name text) returns text
language sql immutable as $$
  select case lower(btrim(coalesce(p_name, '')))
    when 'smoking' then 'smoking' when 'smoke' then 'smoking'
    when 'cleaning' then 'cleaning' when 'cleaning_heavy' then 'cleaning_heavy' when 'heavy_cleaning' then 'cleaning_heavy' when 'pet_cleaning' then 'pet_cleaning'
    when 'late' then 'late_return_fee' when 'late_return' then 'late_return_fee' when 'late_return_fee' then 'late_return_fee'
    when 'km' then 'mileage_overage' when 'mileage' then 'mileage_overage' when 'mileage_overage' then 'mileage_overage'
    when 'fuel' then 'fuel' when 'ticket' then 'ticket_amount' when 'ticket_amount' then 'ticket_amount' when 'toll' then 'toll_amount' when 'toll_amount' then 'toll_amount'
    when 'damage' then 'damage_at_cost' when 'damage_at_cost' then 'damage_at_cost'
    -- 6620: extra days kept the car (an extension agreed after the trip), and any other charge with its note
    when 'extension' then 'late_return_extra_days' when 'extra_days' then 'late_return_extra_days' when 'late_return_extra_days' then 'late_return_extra_days'
    when 'other' then 'custom_fee' when 'custom_fee' then 'custom_fee' end
$$;

select pg_temp.patch_fn('app.booking_named_fee_add(uuid,bookings,jsonb,text)'::regprocedure,
  $o$    raise exception 'Unknown fee "%": use smoking, cleaning, cleaning_heavy, pet_cleaning, late, km, fuel, ticket, toll or damage', coalesce(v_name, '') using errcode = '22023';$o$,
  $n$    raise exception 'Unknown fee "%": use smoking, cleaning, cleaning_heavy, pet_cleaning, late, km, fuel, ticket, toll, damage, extension or other', coalesce(v_name, '') using errcode = '22023';$n$);
select pg_temp.patch_fn('app.booking_named_fee_add(uuid,bookings,jsonb,text)'::regprocedure,
  $o$  return jsonb_build_object('line_item_id', v_line, 'fee', v_code, 'label', f.label, 'amount_cents', v_amount);$o$,
  $n$  -- 6620: a charge entered after the fact carries the day it happened (on: a date, not in the future)
  if nullif(x ->> 'on', '') is not null then
    if (x ->> 'on')::date > app.today() then raise exception 'The day of the charge cannot be in the future' using errcode = '22023'; end if;
    update booking_line_items set created_at = app.local_midnight((x ->> 'on')::date) + interval '12 hours' where id = v_line;
  end if;
  return jsonb_build_object('line_item_id', v_line, 'fee', v_code, 'label', f.label, 'amount_cents', v_amount);$n$);

-- bill: false (a charge already paid outside the site): no billing from the deposit or the card, no notice; an Admin only
select pg_temp.patch_fn('app.booking_fees_change_pre6170(uuid,jsonb)'::regprocedure,
  $o$  if b.status::text in ('returned', 'closed') then
    if exists (select 1 from booking_statements s where s.booking_id = b.id and s.kind = 'check_in') then$o$,
  $n$  if coalesce((p ->> 'bill')::boolean, true) = false and not app.user_is_admin(p_by) then
    raise exception 'Only an Admin adds a charge without billing it (bill: false)' using errcode = '42501';
  end if;
  if b.status::text in ('returned', 'closed') then
    if coalesce((p ->> 'bill')::boolean, true) and exists (select 1 from booking_statements s where s.booking_id = b.id and s.kind = 'check_in') then$n$);
select pg_temp.patch_fn('app.booking_fees_change_pre6170(uuid,jsonb)'::regprocedure,
  $o$    'billed', case when v_res is not null then$o$,
  $n$    'billed', case when coalesce((p ->> 'bill')::boolean, true) = false then 'not billed: paid outside the site'
                   when v_res is not null then$n$);

-- ================================================================ 6. airwallex_record_paid: a voided record, a deposit, another currency
-- A payment whose only record was voided is linked again (stripe_known skips cancelled rows); as: "deposit" records it as the
-- deposit whatever is open (a deposit after the return, a part of the deposit); cad_amount_cents is the Admin's CAD amount for a
-- payment taken in another currency ([person 18] CC-10833: US$1,000 recorded as CA$1,000, Abbas Dec 12).
select pg_temp.patch_fn('app.api_call_pre5830(text,text,jsonb,text)'::regprocedure,
  $o$        if (app.stripe_payment_of(v_args ->> 'payment_intent', null)).id is not null then$o$,
  $n$        if app.stripe_known(v_args ->> 'payment_intent', null) then$n$);
select pg_temp.patch_fn('app.api_call_pre5830(text,text,jsonb,text)'::regprocedure,
  $o$                                  'same_card', coalesce((v_args ->> 'same_card')::boolean, false));$o$,
  $n$                                  'same_card', coalesce((v_args ->> 'same_card')::boolean, false));
        if coalesce(v_args ->> 'as', 'deposit') <> 'deposit' then raise exception 'as: only "deposit" (record it as the deposit)' using errcode = '22023'; end if;
        if nullif(v_args ->> 'cad_amount_cents', '') is not null and not ((v_args ->> 'cad_amount_cents') ~ '^[0-9]{1,7}$' and (v_args ->> 'cad_amount_cents')::bigint between 1 and 5000000) then
          raise exception 'cad_amount_cents: the amount in Canadian cents to record (up to 50,000 dollars)' using errcode = '22023';
        end if;
        v_params := v_params || jsonb_strip_nulls(jsonb_build_object('as', nullif(v_args ->> 'as', ''), 'cad_amount_cents', nullif(v_args ->> 'cad_amount_cents', '')::bigint));$n$);

create function public.server_airwallex_record_deposit(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r jsonb;
begin
  -- the connector read the payment at Airwallex first (succeeded, its card, its currency): a card deposit recorded by hand, verified
  r := app.deposit_card_record(p_by, p);
  update manual_payments set stripe_verified = true where payment_id = (r ->> 'payment_id')::uuid;
  update payment_processor_details set raw = raw || jsonb_strip_nulls(jsonb_build_object('verified', true, 'linked', true,
         'paid_currency', p ->> 'paid_currency', 'paid_amount_cents', (p ->> 'paid_amount_cents')::bigint))
   where payment_id = (r ->> 'payment_id')::uuid;
  update payments set card_brand = nullif(lower(p ->> 'card_brand'), '') where id = (r ->> 'payment_id')::uuid and nullif(p ->> 'card_brand', '') is not null;
  return r;
end $$;
revoke all on function public.server_airwallex_record_deposit(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.server_airwallex_record_deposit(uuid, jsonb) to service_role;
