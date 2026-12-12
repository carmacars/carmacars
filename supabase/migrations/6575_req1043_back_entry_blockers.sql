-- 6575 (REQ-1043, coordinator for "Record every rental", Dec 12 2026): three things stopped the back-entries.
--   1. CC-10036 (01 Motors car) could not be returned: "booking_splits violates check constraint booking_splits_owner_revenue".
--      6434 (REQ-997, partner cars we buy) set kickback_cents to 0 and kept partner_markup_cents without putting either back
--      into owner_revenue_cents, so a purchase-basis booking with a kickback or a partner markup broke the rule
--      owner_revenue = rental + km + shareholder extra - kickback - partner markup - owner expense. CarmaCars keeps all of such
--      a booking: the split now zeroes the kickback, the markup and the expense and puts the whole of rental, km and extra in
--      owner_revenue_cents and in the company share, which keeps the rule.
--   2. CC-10850 ($500 Airwallex link payment): Airwallex shows no card on some link payments, and linking refused them, while
--      Record a payment refuses a card. A verified Airwallex payment (int_...) is now linked with no card digits: as the rental,
--      as the deposit or as both. The receipt says "Card" (6398). A typed card payment still needs its last 4 digits.
--   3. The connector had no way to void a payment, move a deposit or move an overpayment. New Admin tools:
--      void_payment  {booking, payment_id, reason}: a payment recorded by hand or linked (the manual record's id or the
--                    payment's id). The money is not touched (a refund is a To do, as before).
--      move_deposit  {booking, to, reason}: a deposit taken in cash or by e-Transfer on booking goes to the booking "to" with its
--                    method, amount, reference and date; the first booking's deposit is no longer taken.
--      apply_credit  {booking, to, amount_cents, reason, payment_id?}: part of an overpaid rental (more paid than the booking's
--                    total at booking) goes to another booking as a payment by the same method, same reference and date.
--      A move or a credit tells no renter, owner or insurer (it is bookkeeping, nothing new was paid).
--   4. CC-10867 (Abbas, Dec 12): the renter's e-Transfer screenshot (ET-1002, $1,000 deposit) stayed "we confirm it as soon as
--      it is in the bank" after the same e-Transfer was recorded with Record a payment, and Check e-Transfer then refused it
--      ("already recorded"). Now an e-Transfer recorded on a booking closes the open screenshot report of the same booking and
--      amount, and Check e-Transfer with the bank reference of a payment already recorded ties the report to that payment.
--   5. The renter's pay page said "held on your card on the day of pickup" for a deposit paid or to be paid by e-Transfer.
--      public.server_deposit_line gives the page the deposit's own words (app.deposit_line, 6398) once the deposit is taken,
--      waived, or set to e-Transfer or cash.
-- SCHEMA_MARKER 6575. No applied migration is edited: functions are wrapped or patched (pg_temp.patch_fn) from the live text.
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
  if position(p_old in d) = 0 then raise exception '6575: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. a partner car we buy keeps the owner revenue rule
select pg_temp.patch_fn('app.compute_booking_split(uuid)'::regprocedure,
  $o$       set owner_revenue_cents = owner_revenue_cents + owner_expense_cents, owner_expense_cents = 0, booking_share_override = true,
           company_share_bps = 10000, company_share_cents = owner_revenue_cents + owner_expense_cents, owner_payout_cents = 0,
           partner_rate_basis = false, partner_sheet_cents = null, partner_kickback_cents = 0, kickback_cents = 0,$o$,
  $n$       set owner_revenue_cents = rental_charge_cents + mileage_overage_cents + shareholder_extra_cents, owner_expense_cents = 0, booking_share_override = true,
           company_share_bps = 10000, company_share_cents = rental_charge_cents + mileage_overage_cents + shareholder_extra_cents, owner_payout_cents = 0,
           partner_rate_basis = false, partner_sheet_cents = null, partner_kickback_cents = 0, kickback_cents = 0, partner_markup_cents = 0,$n$);

-- ================================================================ 2. an Airwallex payment with no card
-- the words for a card: "Visa ending 4242", or "a card (Airwallex shows no card number)"
create function app.card_words(p_brand text, p_last4 text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case when p_last4 is null then 'a card (Airwallex shows no card number)'
              else format('%s ending %s', initcap(coalesce(p_brand, 'card')), p_last4) end
$$;
revoke all on function app.card_words(text, text) from public, anon, authenticated;
grant execute on function app.card_words(text, text) to service_role;

-- linking: an Airwallex payment (int_) read at Airwallex may have no card
select pg_temp.patch_fn('app.link_stripe_payment(uuid,jsonb)'::regprocedure,
  $o$  if v_last4 is null or v_last4 !~ '^[0-9]{4}$' then
    raise exception 'Airwallex shows no card on this payment: record it with Record a payment instead' using errcode = '23514';$o$,
  $n$  if (v_last4 is null and v_intent !~ '^int_') or v_last4 !~ '^[0-9]{4}$' then
    raise exception 'Airwallex shows no card on this payment: record it with Record a payment instead' using errcode = '23514';$n$);
select pg_temp.patch_fn('app.link_stripe_payment(uuid,jsonb)'::regprocedure,
  $o$format('Deposit of %s charged in Stripe (%s ending %s), linked', app.fmt_money(v_amount), initcap(coalesce(v_brand, 'card')), v_last4)$o$,
  $n$format('Deposit of %s charged on %s, linked', app.fmt_money(v_amount), app.card_words(v_brand, v_last4))$n$);
select pg_temp.patch_fn('public.server_stripe_link_untied(uuid,uuid,jsonb)'::regprocedure,
  $o$if v_last4 is null or v_last4 !~ '^[0-9]{4}$' then raise exception 'Airwallex shows no card on this payment$o$,
  $n$if (v_last4 is null and v_intent !~ '^int_') or v_last4 !~ '^[0-9]{4}$' then raise exception 'Airwallex shows no card on this payment$n$);
select pg_temp.patch_fn('public.server_stripe_link_untied(uuid,uuid,jsonb)'::regprocedure,
  $o$format('Deposit of %s charged in Stripe with the rental (%s ending %s), linked', app.fmt_money(v_dep), initcap(coalesce(v_brand, 'card')), v_last4)$o$,
  $n$format('Deposit of %s charged with the rental on %s, linked', app.fmt_money(v_dep), app.card_words(v_brand, v_last4))$n$);

-- recording the card part: the last 4 digits stay required, except for an Airwallex payment read at Airwallex that has none
select pg_temp.patch_fn('app.record_card_payment_pre0203(uuid,jsonb)'::regprocedure,
  $o$  if v_last4 is null or v_last4 !~ '^[0-9]{4}$' then raise exception 'Enter the last 4 digits of the card' using errcode = '22023'; end if;$o$,
  $n$  if (v_last4 is null and not (coalesce(v_sid, '') ~ '^int_' and v is not null and nullif(v ->> 'last4', '') is null)) or v_last4 !~ '^[0-9]{4}$' then
    raise exception 'Enter the last 4 digits of the card' using errcode = '22023';
  end if;$n$);
select pg_temp.patch_fn('app.record_card_payment_pre0203(uuid,jsonb)'::regprocedure,
  $o$format('Deposit hold of %s recorded (%s ending %s, %s)', app.fmt_money(v_amount), initcap(coalesce(v_brand, 'card')), v_last4,$o$,
  $n$format('Deposit hold of %s recorded (%s, %s)', app.fmt_money(v_amount), app.card_words(v_brand, v_last4),$n$);
select pg_temp.patch_fn('app.record_card_payment_pre0203(uuid,jsonb)'::regprocedure,
  $o$v_label := format('card ending %s (%s)', v_last4, case v_source when 'reader' then 'card reader' else 'Stripe Dashboard' end);$o$,
  $n$v_label := format('%s (%s)', coalesce('card ending ' || v_last4, 'a card with no number shown'), case v_source when 'reader' then 'card reader' else 'Stripe Dashboard' end);$n$);

-- ================================================================ 3. void, move a deposit, move a credit
-- the manual record of a payment on a booking, by its own id or its payment's id
create function app.booking_manual_payment(p_booking uuid, p_id text) returns manual_payments
language sql stable security definer set search_path = public, app, pg_temp as $$
  select m.* from manual_payments m
   where m.booking_id = p_booking and p_id ~* '^[0-9a-f-]{36}$' and (m.id = p_id::uuid or m.payment_id = p_id::uuid)
   limit 1
$$;

create function app.booking_by_ref(p_ref text) returns bookings
language sql stable security definer set search_path = public, app, pg_temp as $$
  select b.* from bookings b where b.id::text = p_ref or b.booking_number = upper(btrim(coalesce(p_ref, ''))) limit 1
$$;

create function app.payment_void_any(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings := app.booking_by_ref(p ->> 'booking');
  m manual_payments;
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  r jsonb;
begin
  perform app.assert_admin(p_by);
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if v_reason is null or length(v_reason) < 5 then raise exception 'Say why the payment is voided (5 characters or more)' using errcode = '22023'; end if;
  m := app.booking_manual_payment(b.id, p ->> 'payment_id');
  if m.id is null then
    if exists (select 1 from payments x where x.booking_id = b.id and x.id::text = p ->> 'payment_id') then
      raise exception 'This payment was taken on the website, not recorded by hand: it cannot be voided. A refund is prepared as a To do' using errcode = '23514';
    end if;
    raise exception 'No payment % recorded on %', coalesce(p ->> 'payment_id', ''), b.booking_number using errcode = 'P0002';
  end if;
  r := app.void_manual_payment(p_by, m.id, v_reason);
  return r || jsonb_build_object('booking_number', b.booking_number, 'voided', jsonb_build_object('id', m.id, 'payment_id', m.payment_id,
    'amount_cents', m.amount_cents, 'method', m.method, 'covers', m.covers, 'reference', m.reference, 'received_on', m.received_on));
end $$;

create function app.deposit_move(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a bookings := app.booking_by_ref(p ->> 'booking');
  t bookings := app.booking_by_ref(p ->> 'to');
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  m manual_payments;
  v_moved jsonb := '[]'::jsonb;
  v_total bigint := 0;
  r jsonb;
begin
  perform app.assert_admin(p_by);
  if a.id is null or t.id is null then raise exception 'Give both bookings: booking (where the deposit is) and to' using errcode = 'P0002'; end if;
  if a.id = t.id then raise exception 'The two bookings are the same' using errcode = '22023'; end if;
  if v_reason is null or length(v_reason) < 5 then raise exception 'Say why the deposit moves (5 characters or more)' using errcode = '22023'; end if;
  if a.renter_id is distinct from t.renter_id then
    raise exception 'The deposit on % was paid by another renter than %''s: it moves only between one renter''s bookings', a.booking_number, t.booking_number using errcode = '23514';
  end if;
  if not exists (select 1 from manual_payments x where x.booking_id = a.id and x.covers = 'deposit' and x.voided_at is null) then
    raise exception 'No deposit recorded by hand on %', a.booking_number using errcode = 'P0002';
  end if;
  if exists (select 1 from manual_payments x where x.booking_id = a.id and x.covers = 'deposit' and x.voided_at is null and x.method not in ('cash', 'e_transfer')) then
    raise exception 'The deposit on % was taken by card: void it there and link the card payment on % instead', a.booking_number, t.booking_number using errcode = '23514';
  end if;
  if exists (select 1 from deposits d where d.booking_id = a.id and (d.released_cents > 0 or d.applied_cents > 0 or d.held_back_cents > 0)) then
    raise exception 'Part of the deposit on % was already given back or used: settle it there first', a.booking_number using errcode = '23514';
  end if;
  -- bookkeeping: nothing new was paid, so no receipt
  perform set_config('app.silent', 'on', true);
  for m in select * from manual_payments x where x.booking_id = a.id and x.covers = 'deposit' and x.voided_at is null order by x.recorded_at loop
    perform app.void_manual_payment(p_by, m.id, format('Moved to %s: %s', t.booking_number, v_reason));
    r := app.record_offline_deposit(p_by, t.id, m.method, m.amount_cents, m.reference, m.received_on,
           left(format('Moved from %s: %s', a.booking_number, v_reason) || coalesce('. ' || m.note, ''), 500));
    v_total := v_total + m.amount_cents;
    v_moved := v_moved || jsonb_build_array(jsonb_build_object('amount_cents', m.amount_cents, 'method', m.method, 'reference', m.reference,
                 'received_on', m.received_on, 'repeat', coalesce((r ->> 'repeat')::boolean, false)));
  end loop;
  perform app.log_booking_event(a.id, 'adjusted', a.status::text, a.status::text, a.current_offer_version,
    format('Deposit of %s moved to %s: %s', app.fmt_money(v_total), t.booking_number, v_reason), p_by, 'staff', jsonb_build_object('covers', 'deposit', 'moved_to', t.id));
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'deposit_move', 'bookings', a.id::text, jsonb_build_object('to', t.id, 'amount_cents', v_total, 'payments', v_moved, 'reason', v_reason));
  return jsonb_build_object('ok', true, 'from', a.booking_number, 'to', t.booking_number, 'amount_cents', v_total, 'moved', v_moved,
    'deposit_from', app.deposit_state(a.id), 'deposit_to', app.deposit_state(t.id));
end $$;

-- more paid for the rental and fees than the booking's total at booking
create function app.booking_overpaid(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select greatest(
      coalesce((select sum(m.amount_cents) from manual_payments m where m.booking_id = b.id and m.voided_at is null and (m.covers in ('rental', 'fees') or m.covers is null)), 0)
    + app.card_part_paid(b.id, 'rental') + app.card_part_paid(b.id, 'fees')
    - coalesce(b.renter_due_at_booking_cents, b.total_due_at_booking_cents, 0), 0)
    from bookings b where b.id = p_booking
$$;

create function app.credit_apply(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a bookings := app.booking_by_ref(p ->> 'booking');
  t bookings := app.booking_by_ref(p ->> 'to');
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  v_over bigint;
  m manual_payments;
  r_keep jsonb;
  r_to jsonb;
begin
  perform app.assert_admin(p_by);
  if a.id is null or t.id is null then raise exception 'Give both bookings: booking (overpaid) and to' using errcode = 'P0002'; end if;
  if a.id = t.id then raise exception 'The two bookings are the same' using errcode = '22023'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'Give the amount to move (amount_cents)' using errcode = '22023'; end if;
  if v_reason is null or length(v_reason) < 5 then raise exception 'Say why the credit moves (5 characters or more)' using errcode = '22023'; end if;
  if a.renter_id is distinct from t.renter_id then
    raise exception '% and % have different renters: a credit moves only between one renter''s bookings', a.booking_number, t.booking_number using errcode = '23514';
  end if;
  v_over := app.booking_overpaid(a.id);
  if v_amount > v_over then
    raise exception '% has % paid over its total, less than %', a.booking_number, app.fmt_money(v_over), app.fmt_money(v_amount) using errcode = '23514';
  end if;
  if nullif(p ->> 'payment_id', '') is not null then
    m := app.booking_manual_payment(a.id, p ->> 'payment_id');
    if m.id is null then raise exception 'No payment % recorded by hand on %', p ->> 'payment_id', a.booking_number using errcode = 'P0002'; end if;
  else
    select * into m from manual_payments x where x.booking_id = a.id and x.voided_at is null and x.covers in ('rental', 'fees')
       and x.method <> 'card' and x.amount_cents >= v_amount order by x.recorded_at desc limit 1;
    if m.id is null then raise exception 'No payment of % or more recorded by hand on % to take the credit from: give payment_id', app.fmt_money(v_amount), a.booking_number using errcode = 'P0002'; end if;
  end if;
  if m.voided_at is not null then raise exception 'That payment was voided' using errcode = '23514'; end if;
  if m.method = 'card' then raise exception 'A card payment is not split: give a payment made another way' using errcode = '23514'; end if;
  if m.covers not in ('rental', 'fees') then raise exception 'That payment was for the %, not the rental or fees', coalesce(m.covers, 'booking') using errcode = '23514'; end if;
  if m.amount_cents < v_amount then raise exception 'That payment is %, less than %', app.fmt_money(m.amount_cents), app.fmt_money(v_amount) using errcode = '23514'; end if;
  -- bookkeeping: nothing new was paid, so no receipt
  perform set_config('app.silent', 'on', true);
  perform app.void_manual_payment(p_by, m.id, format('Split: %s moved to %s as a credit: %s', app.fmt_money(v_amount), t.booking_number, v_reason));
  if m.amount_cents > v_amount then
    r_keep := app.record_booking_payment(p_by, jsonb_build_object('booking', a.id, 'covers', m.covers, 'method', m.method, 'amount_cents', m.amount_cents - v_amount,
      'reference', m.reference, 'received_on', m.received_on,
      'note', left(format('The rest of %s after %s moved to %s', app.fmt_money(m.amount_cents), app.fmt_money(v_amount), t.booking_number) || coalesce('. ' || m.note, ''), 500)));
  end if;
  r_to := app.record_booking_payment(p_by, jsonb_build_object('booking', t.id, 'covers', 'both', 'method', m.method, 'amount_cents', v_amount,
    'reference', case when m.reference is not null then m.reference || ' (credit from ' || a.booking_number || ')' end, 'received_on', m.received_on,
    'note', left(format('Credit from %s: %s', a.booking_number, v_reason), 500)));
  perform app.log_booking_event(a.id, 'adjusted', a.status::text, a.status::text, a.current_offer_version,
    format('%s paid over the total moved to %s as a credit: %s', app.fmt_money(v_amount), t.booking_number, v_reason), p_by, 'staff',
    jsonb_build_object('credit_to', t.id, 'amount_cents', v_amount));
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'credit_apply', 'bookings', a.id::text, jsonb_build_object('to', t.id, 'amount_cents', v_amount, 'from_payment', m.id, 'reason', v_reason));
  return jsonb_build_object('ok', true, 'from', a.booking_number, 'to', t.booking_number, 'amount_cents', v_amount, 'from_payment', m.id,
    'kept', r_keep, 'credit', r_to, 'overpaid_left_cents', app.booking_overpaid(a.id),
    'open_to_cents', app.booking_part_open(t.id, 'rental') + app.booking_part_open(t.id, 'fees'));
end $$;

revoke all on function app.booking_manual_payment(uuid, text), app.booking_by_ref(text), app.payment_void_any(uuid, jsonb), app.deposit_move(uuid, jsonb),
  app.booking_overpaid(uuid), app.credit_apply(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.booking_manual_payment(uuid, text), app.booking_by_ref(text), app.payment_void_any(uuid, jsonb), app.deposit_move(uuid, jsonb),
  app.booking_overpaid(uuid), app.credit_apply(uuid, jsonb) to service_role;

-- the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6575;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call in ('ops_do', 'admin_do') and p_name in ('payment_void_any', 'deposit_move', 'credit_apply') then
    perform app.door_begin(p_user, p_aal);
    return case p_name
      when 'payment_void_any' then app.payment_void_any(p_user, coalesce(p, '{}'::jsonb) - '_va')
      when 'deposit_move' then app.deposit_move(p_user, coalesce(p, '{}'::jsonb) - '_va')
      else app.credit_apply(p_user, coalesce(p, '{}'::jsonb) - '_va') end;
  end if;
  return app.door_pre6575(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6575(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre6575(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre6575(uuid, text, text, text, jsonb) to service_role;

-- the connector's names for the actions (the booking shown before and after is the first booking)
alter function app.api_action(text) rename to api_action_pre6575;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'void_payment' then '{"call":"admin_do","name":"payment_void_any","target":"booking"}'::jsonb
    when 'move_deposit' then '{"call":"admin_do","name":"deposit_move","target":"booking"}'::jsonb
    when 'apply_credit' then '{"call":"admin_do","name":"credit_apply","target":"booking"}'::jsonb
    else app.api_action_pre6575(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre6575(text)'::regprocedure);

-- ================================================================ 4. an e-Transfer recorded closes the renter's screenshot report
create function app.etransfer_report_autoclose() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r etransfer_reports;
begin
  -- Check e-Transfer itself (etransfer_decide) closes its own report
  if new.method <> 'e_transfer' or new.booking_id is null or new.voided_at is not null
     or coalesce(current_setting('app.etransfer_deciding', true), '') = 'on' then return null; end if;
  for r in select * from etransfer_reports x where x.booking_id = new.booking_id and x.status = 'open' and x.amount_cents = new.amount_cents
              and (x.covers = 'both' or (x.covers = 'deposit') = (new.covers = 'deposit')) order by x.reported_at limit 1 loop
    update etransfer_reports set status = 'confirmed', decided_by = new.recorded_by, decided_at = now(),
           reference = case when length(coalesce(new.reference, '')) between 3 and 120 then new.reference else r.report_number end,
           payment_ids = array[new.payment_id], updated_at = now()
     where id = r.id returning * into r;
    update manual_payments set proof_document_id = r.proof_document_id where id = new.id and proof_document_id is null;
    perform app.etransfer_close_todos(r, new.recorded_by, 'Recorded as an e-Transfer on the booking');
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (new.recorded_by, 'etransfer_confirm', 'etransfer_reports', r.id::text, jsonb_build_object('status', 'open'),
            jsonb_build_object('status', 'confirmed', 'how', 'the same e-Transfer was recorded on the booking', 'payment_ids', to_jsonb(r.payment_ids)));
  end loop;
  return null;
end $$;
create trigger manual_payments_etransfer_report after insert on manual_payments for each row execute function app.etransfer_report_autoclose();
revoke all on function app.etransfer_report_autoclose() from public, anon, authenticated;
grant execute on function app.etransfer_report_autoclose() to service_role;

-- Check e-Transfer with the bank reference of a payment already recorded: the report is tied to that payment
select pg_temp.patch_fn('app.etransfer_decide_pre3650(uuid,jsonb,text)'::regprocedure,
  $o$  if (v_plan ->> 'rental_cents')::bigint > 0 then$o$,
  $n$  perform set_config('app.etransfer_deciding', 'on', true);
  if (v_plan ->> 'rental_cents')::bigint > 0 then$n$);
select pg_temp.patch_fn('app.etransfer_decide_pre3650(uuid,jsonb,text)'::regprocedure,
  $o$  update manual_payments set proof_document_id = r.proof_document_id where payment_id = any (v_ids) and proof_document_id is null;$o$,
  $n$  perform set_config('app.etransfer_deciding', '', true);
  update manual_payments set proof_document_id = r.proof_document_id where payment_id = any (v_ids) and proof_document_id is null;$n$);
select pg_temp.patch_fn('app.etransfer_decide_pre3650(uuid,jsonb,text)'::regprocedure,
  $o$    if coalesce((v_res ->> 'repeat')::boolean, false) then
      raise exception 'An e-Transfer with the reference % is already recorded on %: enter the bank''s reference', v_ref, b.booking_number using errcode = '23505';
    end if;$o$,
  $n$    if coalesce((v_res ->> 'repeat')::boolean, false) and nullif(btrim(coalesce(p ->> 'reference', '')), '') is null then
      raise exception 'An e-Transfer with the reference % is already recorded on %: enter the bank''s reference', v_ref, b.booking_number using errcode = '23505';
    end if;
    if coalesce((v_res ->> 'repeat')::boolean, false) then
      v_ids := v_ids || coalesce((select array_agg(m.payment_id) from manual_payments m where m.booking_id = b.id and m.method = 'e_transfer' and m.voided_at is null
                                    and m.covers in ('rental', 'fees') and lower(m.reference) in (lower(v_ref), lower(v_ref || ' (part 2)'))), '{}');
    end if;$n$);
select pg_temp.patch_fn('app.etransfer_decide_pre3650(uuid,jsonb,text)'::regprocedure,
  $o$    if coalesce((v_res ->> 'repeat')::boolean, false) then
      raise exception 'A deposit e-Transfer with this reference is already recorded on %: enter the bank''s reference', b.booking_number using errcode = '23505';
    end if;$o$,
  $n$    if coalesce((v_res ->> 'repeat')::boolean, false) and nullif(btrim(coalesce(p ->> 'reference', '')), '') is null then
      raise exception 'A deposit e-Transfer with this reference is already recorded on %: enter the bank''s reference', b.booking_number using errcode = '23505';
    end if;
    if coalesce((v_res ->> 'repeat')::boolean, false) then
      v_ids := v_ids || coalesce((select array_agg(m.payment_id) from manual_payments m where m.booking_id = b.id and m.method = 'e_transfer' and m.voided_at is null
                                    and m.covers = 'deposit' and lower(m.reference) = lower(case when r.covers = 'both' then left(v_ref, 90) || ' (deposit)' else v_ref end)), '{}');
    end if;$n$);

-- ================================================================ 5. the deposit in the renter's own words on the pay page
create function public.server_deposit_line(p_booking uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when exists (select 1 from deposits d where d.booking_id = b.id and d.status not in ('pending', 'failed'))
                or b.deposit_waived_at is not null or b.deposit_pay_method in ('e_transfer', 'cash')
              then app.deposit_line(b.id, app.fmt_money(app.deposit_for_method(b, coalesce(b.deposit_pay_method, 'card')))) end
    from bookings b where b.id = p_booking and b.booking_type::text <> 'owner'
$$;
revoke all on function public.server_deposit_line(uuid) from public, anon, authenticated;
grant execute on function public.server_deposit_line(uuid) to service_role;
