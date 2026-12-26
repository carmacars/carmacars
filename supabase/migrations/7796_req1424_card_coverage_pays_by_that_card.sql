-- 7796 (REQ-1424, Dec 26 2026): a booking covered by the renter's credit card is paid by that credit card only: no
-- e-Transfer, cash or debit. A renter who wants to pay another way moves to the Protection Plan and is told the new total.
-- SCHEMA_MARKER 7796.

-- True while a live booking's coverage is the renter's card and nothing on it was arranged another way before this rule.
CREATE OR REPLACE FUNCTION app.card_pays_only(p_booking uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
  select coalesce((select b.coverage_option = 2 and b.booking_type <> 'owner' and coalesce(b.rental_pay_method, 'card') = 'card'
                          and b.deposit_pay_method in ('card', 'none')
                          and b.status in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent')
                     from bookings b where b.id = p_booking), false)
$$;
revoke all on function app.card_pays_only(uuid) from public, anon, authenticated;
grant execute on function app.card_pays_only(uuid) to service_role;
CREATE OR REPLACE FUNCTION public.server_booking_card_pays_only(p_booking uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$ select app.card_pays_only(p_booking) $$;
revoke all on function public.server_booking_card_pays_only(uuid) from public, anon, authenticated;
grant execute on function public.server_booking_card_pays_only(uuid) to service_role;
-- no page shows the e-Transfer box for it
CREATE OR REPLACE FUNCTION public.server_renter_etransfer_state(p_booking uuid, p_user uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$ select case when app.card_pays_only(p_booking) then null else app.renter_etransfer_state(p_booking, p_user) end $$;

-- nothing is owed by e-Transfer on it (with cards paused too), so no bank email is matched to it by its amount
alter function app.etransfer_owed(uuid) rename to etransfer_owed_pre7796;
CREATE OR REPLACE FUNCTION app.etransfer_owed(p_booking uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
declare
  r jsonb := app.etransfer_owed_pre7796(p_booking);
begin
  if r is not null and app.card_pays_only(p_booking) then
    r := r || jsonb_build_object('rental_cents', 0, 'deposit_cents', 0, 'total_cents', 0);
  end if;
  return r;
end $$;
revoke all on function app.etransfer_owed(uuid) from public, anon, authenticated;
grant execute on function app.etransfer_owed(uuid) to service_role;

-- money received another way is not recorded against the card's rental or deposit until the coverage is changed: the
-- e-Transfer stays on file, and the person recording it is told what to do first
alter function app.record_booking_payment(uuid, jsonb) rename to record_booking_payment_pre7796;
CREATE OR REPLACE FUNCTION app.record_booking_payment(p_by uuid, p jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
declare
  v_b uuid := (select id from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) limit 1);
begin
  -- a known card, or an Admin's override with a reason (0203), is answered by the rule underneath
  if coalesce(nullif(p ->> 'method', ''), 'e_transfer') in ('e_transfer', 'cash', 'cheque', 'bank_transfer')
     and coalesce(nullif(p ->> 'covers', ''), 'rental') in ('rental', 'both') and app.card_pays_only(v_b)
     and (app.card_coverage_ref(v_b) ->> 'last4') is null
     and not coalesce((app.card_coverage_ref(v_b) ->> 'overridden')::boolean, false) then
    raise exception 'Credit card coverage is paid by that credit card only. Change the coverage to the Protection Plan first (booking page, Protection), then record this payment' using errcode = '23514';
  end if;
  return app.record_booking_payment_pre7796(p_by, p);
end $$;
revoke all on function app.record_booking_payment(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.record_booking_payment(uuid, jsonb) to service_role;

alter function app.record_offline_deposit(uuid, uuid, text, bigint, text, date, text) rename to record_offline_deposit_pre7796;
CREATE OR REPLACE FUNCTION app.record_offline_deposit(p_by uuid, p_booking uuid, p_method text, p_amount bigint, p_ref text, p_on date, p_note text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
begin
  if app.card_pays_only(p_booking) then
    raise exception 'Credit card coverage is paid by that credit card only, the deposit too. Change the coverage to the Protection Plan first (booking page, Protection), then record this deposit' using errcode = '23514';
  end if;
  return app.record_offline_deposit_pre7796(p_by, p_booking, p_method, p_amount, p_ref, p_on, p_note);
end $$;
revoke all on function app.record_offline_deposit(uuid, uuid, text, bigint, text, date, text) from public, anon, authenticated;
grant execute on function app.record_offline_deposit(uuid, uuid, text, bigint, text, date, text) to service_role;

-- The renter's own move from card coverage to the Protection Plan, before payment: the same switch staff make
-- (app.protection_change, a new offer version with the new total), approved for the renter who just agreed to it.
CREATE OR REPLACE FUNCTION app.card_coverage_to_plan(p_booking uuid, p_by uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
declare
  b bookings;
  r jsonb;
  v_sender uuid;
begin
  perform app.assert_booking_renter(p_booking, p_by);
  select * into b from bookings where id = p_booking;
  -- only staff send an offer: the new version goes out in the name of whoever sent the one the renter approved
  select o.sent_by into v_sender from booking_offers o
   where o.booking_id = b.id and o.version = b.offer_approved_version and app.user_is_staff(o.sent_by);
  if v_sender is null then
    select u.id into v_sender from users u where app.user_is_admin(u.id) order by u.created_at limit 1;
  end if;
  perform set_config('app.protection_side', 'renter', true);
  perform set_config('app.protection_renter', v_sender::text, true);
  r := app.protection_change(v_sender, jsonb_build_object('booking', p_booking::text, 'to', 3, 'notify', false,
         'reason', 'You chose to pay another way than the credit card that covers the car.'));
  perform set_config('app.protection_side', '', true);
  perform set_config('app.protection_renter', '', true);
  if r ->> 'status' = 'offered' then
    perform app.approve_offer(p_booking, (r ->> 'offer_version')::integer, p_by);
  end if;
  perform app.log_booking_event(p_booking, 'adjusted', b.status::text, (select x.status::text from bookings x where x.id = p_booking), (r ->> 'offer_version')::integer,
    'The renter chose to pay another way than the covering credit card and agreed to the Protection Plan', p_by, 'renter',
    jsonb_build_object('card_coverage_to_plan', true));
  return jsonb_build_object('total_before_cents', b.total_due_at_booking_cents,
    'total_after_cents', (select x.total_due_at_booking_cents from bookings x where x.id = p_booking));
end $$;
revoke all on function app.card_coverage_to_plan(uuid, uuid) from public, anon, authenticated;
grant execute on function app.card_coverage_to_plan(uuid, uuid) to service_role;

CREATE OR REPLACE FUNCTION app.renter_pay_choice_state(p_booking uuid, p_user uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
declare
  b bookings;
  li booking_line_items;
  v_card boolean := app.card_payments_on();
  v_why text;
  v_base bigint;
  v_fee bigint;
  v_open text;
  v_switch jsonb;
  v_line jsonb;
  v_add bigint;
  v_block text;
begin
  select x.* into b from bookings x join renters r on r.id = x.renter_id where x.id = p_booking and r.user_id = p_user;
  if b.id is null then return null; end if;
  select * into li from booking_line_items l where l.booking_id = b.id and l.charge_type = 'card_processing_fee' and l.stage = 'booking' and l.voided_at is null limit 1;
  select report_number into v_open from etransfer_reports where booking_id = b.id and status = 'open' limit 1;
  v_why := case when b.status <> 'pending_payment' then 'Nothing to pay now'
                when coalesce(b.rental_pay_method, 'card') not in ('card', 'e_transfer') then 'Paid the way agreed with our team'
                when v_open is not null then format('Your e-Transfer (%s) is already with our team', v_open)
                when app.booking_any_paid(b.id) then 'A payment is already recorded: call us to change how you pay' end;
  v_base := case when coalesce(b.deposit_cents, 0) > 0 then app.debit_deposit_cents(b) else 0 end;
  -- a debit choice puts the deposit on the card unless staff set it to e-Transfer or cash: then debit adds no fee
  v_fee := case when li.id is not null then li.amount_cents
                when coalesce(b.deposit_pay_method, 'card') = 'card' or b.pay_choice_moved_deposit then app.debit_card_fee(v_base) else 0 end;
  -- 7796: card coverage counts only on the credit card that includes it, so paying any other way means the Protection Plan
  if b.coverage_option = 2 and v_why is null then
    -- the switch sends a new offer, so what would stop that is said here instead of after the renter agreed
    v_block := coalesce(app.protection_block(b, 3, 'renter'),
      case when b.pickup_at <= now() then 'The pickup time has passed: message us to change it first'
           when not coalesce(app.vehicle_bookable(b.vehicle_id), false) or not app.vehicle_is_available(b.vehicle_id, b.pickup_at, b.return_at, b.id)
             then 'The Protection Plan cannot be added to this booking online right now: message us' end);
    if v_block is null then
      v_line := app.coverage_plan_line(b.id);
      v_add := (v_line ->> 'amount_cents')::bigint + coalesce((v_line ->> 'hst_cents')::bigint, 0);
    end if;
    v_switch := jsonb_build_object('add_cents', v_add, 'new_total_cents', b.total_due_at_booking_cents + v_add,
      'problem', case when v_add is null then coalesce(v_block, 'The Protection Plan has no price for this car yet') end);
  end if;
  return jsonb_build_object(
    'plan_switch', v_switch,
    'choice', coalesce(b.renter_pay_choice, case when b.coverage_option = 2 then 'credit' when b.rental_pay_method = 'e_transfer' then 'e_transfer' when v_card then 'credit' else 'e_transfer' end),
    'chosen', b.renter_pay_choice is not null,
    'may_choose', v_why is null, 'why', v_why, 'card_on', v_card,
    'credit_only', coalesce(b.coverage_option = 2, false),
    'debit_fee_cents', v_fee,
    'debit_fee_hst_cents', case when li.id is not null then li.hst_cents else public.calc_hst(v_fee, b.hst_bps) end,
    'debit_fee_bps', (app.settings()).debit_deposit_fee_bps, 'debit_fee_fixed_cents', (app.settings()).debit_deposit_fee_cents,
    'deposit_cents', coalesce(b.deposit_cents, 0),
    'deposit_debit_cents', case when coalesce(b.deposit_cents, 0) > 0 then app.debit_deposit_cents(b) else 0 end,
    'deposit_etransfer_cents', case when coalesce(b.deposit_cents, 0) > 0 then app.deposit_for_method(b, 'e_transfer') else 0 end);
end $$;

CREATE OR REPLACE FUNCTION app.renter_pay_choose(p_user uuid, p jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
declare
  b bookings;
  v_method text := lower(btrim(coalesce(p ->> 'method', '')));
  v_state jsonb;
  v_req jsonb;
  v_dep text;
  v_moved boolean;
  v_fee bigint;
  v_switched jsonb;
begin
  if v_method not in ('credit', 'debit', 'e_transfer') then raise exception 'Choose credit card, debit card or e-Transfer' using errcode = '22023'; end if;
  select x.* into b from bookings x join renters r on r.id = x.renter_id
   where (x.id::text = coalesce(p ->> 'booking', '') or x.booking_number = upper(btrim(coalesce(p ->> 'booking', '')))) and r.user_id = p_user for update of x;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  v_state := app.renter_pay_choice_state(b.id, p_user);
  if not (v_state ->> 'may_choose')::boolean then raise exception '%', v_state ->> 'why' using errcode = '23514'; end if;
  if v_method <> 'e_transfer' and not app.card_payments_on() then
    raise exception 'Card payments are paused for a short while: pay by e-Transfer' using errcode = '23514';
  end if;
  -- 7796: card coverage is paid by that credit card only. Another way moves the booking to the Protection Plan, once the
  -- renter agreed to it: the offer is priced again, approved for them, and they sign the new agreement before paying.
  if v_method <> 'credit' and b.coverage_option = 2 then
    if not coalesce((p ->> 'to_plan')::boolean, false) then
      raise exception 'Credit card coverage counts only when that credit card pays. Paying another way changes your coverage to the Protection Plan: confirm the change first' using errcode = '23514';
    end if;
    v_switched := app.card_coverage_to_plan(b.id, p_user);
    select * into b from bookings where id = b.id;
  end if;
  v_dep := case when v_method = 'e_transfer' and b.deposit_pay_method = 'card' then 'e_transfer'
                when v_method <> 'e_transfer' and b.pay_choice_moved_deposit and b.deposit_pay_method = 'e_transfer' then 'card'
                else b.deposit_pay_method end;
  v_moved := case when v_method = 'e_transfer' then b.pay_choice_moved_deposit or (b.deposit_pay_method = 'card' and v_dep = 'e_transfer') else false end;
  update bookings set renter_pay_choice = v_method, rental_pay_method = case when v_method = 'e_transfer' then 'e_transfer' else 'card' end,
         deposit_pay_method = v_dep, pay_choice_moved_deposit = v_moved
   where id = b.id;
  if v_method <> 'e_transfer' then
    update etransfer_requests set status = 'replaced', closed_at = now() where booking_id = b.id and status = 'open';
  end if;
  v_fee := app.booking_card_fee_sync(b.id, p_user);
  if v_method = 'e_transfer' then v_req := app.etransfer_request_send(b.id, p_user, 'renter_chose'); end if;
  if b.renter_pay_choice is distinct from v_method then
    perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, b.current_offer_version,
      format('The renter chose to pay by %s%s', case v_method when 'credit' then 'credit card' when 'debit' then 'debit card' else 'e-Transfer' end,
             case when v_method = 'debit' and v_fee > 0 then format(' (the debit deposit''s processing fee %s plus HST goes on the rental, never the deposit)', app.fmt_money(v_fee))
                  when v_method = 'e_transfer' and v_dep = 'e_transfer' then ' (the rental and the deposit)' else '' end),
      p_user, 'renter', jsonb_build_object('pay_choice', jsonb_build_object('from', b.renter_pay_choice, 'to', v_method), 'fee_cents', v_fee));
  end if;
  return app.renter_pay_choice_state(b.id, p_user) || jsonb_build_object('ok', true, 'request', v_req, 'switched', v_switched);
end $$;

CREATE OR REPLACE FUNCTION app.etransfer_request_send(p_booking uuid, p_by uuid, p_source text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
declare
  b bookings;
  o jsonb;
  q etransfer_requests;
  n etransfer_requests;
  v_rent bigint;
  v_dep bigint;
  v_email text;
begin
  if p_source not in ('renter_chose', 'card_off', 'staff') then raise exception 'Unknown request source' using errcode = '22023'; end if;
  select * into b from bookings where id = p_booking for update;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if b.status not in ('pending_payment', 'confirmed', 'on_rent') then
    raise exception 'Booking % is %: nothing waits for an e-Transfer', b.booking_number, replace(b.status::text, '_', ' ') using errcode = '23514';
  end if;
  if b.coverage_option = 2 and b.booking_type <> 'owner' then
    return jsonb_build_object('ok', true, 'sent', false, 'why', 'Credit card coverage is paid by that credit card: change the coverage to the Protection Plan first');
  end if;
  if exists (select 1 from etransfer_reports r where r.booking_id = b.id and r.status = 'open') then
    return jsonb_build_object('ok', true, 'sent', false, 'why', 'An e-Transfer is already with Finance on this booking');
  end if;
  o := app.etransfer_owed(b.id);
  v_rent := (o ->> 'rental_cents')::bigint;
  v_dep := (o ->> 'deposit_cents')::bigint;
  v_email := nullif(btrim(coalesce(o ->> 'e_transfer_email', '')), '');
  if v_rent + v_dep <= 0 then raise exception 'Nothing is owed by e-Transfer on booking %', b.booking_number using errcode = '23514'; end if;
  if v_email is null then raise exception 'The company e-Transfer email is not set: an Admin sets it in Admin > Settings > Program' using errcode = '23514'; end if;
  select * into q from etransfer_requests where booking_id = b.id and status = 'open' for update;
  if q.id is not null and q.rental_cents = v_rent and q.deposit_cents = v_dep and q.e_transfer_email = v_email then
    return jsonb_build_object('ok', true, 'sent', false, 'why', 'Already sent with these amounts', 'id', q.id, 'total_cents', q.total_cents, 'sent_at', q.sent_at);
  end if;
  if q.id is not null then update etransfer_requests set status = 'replaced', closed_at = now() where id = q.id; end if;
  insert into etransfer_requests (booking_id, rental_cents, deposit_cents, total_cents, e_transfer_email, message, source, created_by)
  values (b.id, v_rent, v_dep, v_rent + v_dep, v_email, b.booking_number, p_source, p_by) returning * into n;
  perform app.ntf_emit('renter_etransfer_request', 'booking', b.id, n.id::text,
    jsonb_build_object('booking_id', b.id, 'etransfer_amount', app.fmt_money(n.total_cents), 'etransfer_rental', app.fmt_money(n.rental_cents),
      'etransfer_deposit', app.fmt_money(n.deposit_cents), 'has_rental', n.rental_cents > 0, 'has_deposit', n.deposit_cents > 0,
      'e_transfer_email', v_email, 'etransfer_message', b.booking_number));
  perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, b.current_offer_version,
    format('e-Transfer request emailed to the renter: %s to %s with %s as the message%s', app.fmt_money(n.total_cents), v_email, b.booking_number,
           case when q.id is not null then ' (the amounts changed: it replaces the earlier request)' else '' end),
    p_by, case when p_by is null then 'system' when app.user_is_staff(p_by) or app.user_is_admin(p_by) then 'staff' else 'renter' end,
    jsonb_build_object('etransfer_request_id', n.id, 'total_cents', n.total_cents, 'source', p_source));
  return jsonb_build_object('ok', true, 'sent', true, 'id', n.id, 'total_cents', n.total_cents, 'rental_cents', n.rental_cents, 'deposit_cents', n.deposit_cents,
    'sent_at', n.sent_at, 'replaced', q.id is not null);
end $$;

CREATE OR REPLACE FUNCTION app.card_off_prepare(p_booking uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
declare
  b bookings;
begin
  if app.card_payments_on() then return false; end if;
  select * into b from bookings where id = p_booking for update;
  if b.id is null or b.booking_type = 'owner' or b.coverage_option = 2 or b.deposit_pay_method <> 'card' or coalesce(b.deposit_cents, 0) <= 0
     or b.status not in ('pending_payment', 'confirmed', 'on_rent') then return false; end if;
  if exists (select 1 from deposits d where d.booking_id = b.id and d.status in ('held', 'captured', 'settled', 'carried_forward')) then return false; end if;
  update bookings set deposit_pay_method = 'e_transfer' where id = b.id;
  perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, b.current_offer_version,
    format('Card payments are paused: the deposit is taken by e-Transfer (%s) and given back the same way', app.fmt_money(app.deposit_for_method(b, 'e_transfer'))),
    null, 'system', jsonb_build_object('deposit_pay_method', jsonb_build_object('from', 'card', 'to', 'e_transfer'), 'reason', 'card_payments_off'));
  return true;
end $$;

-- The rule held for every door (renter, staff, connector). Only a change is judged, so bookings made before it stay as
-- they are.
CREATE OR REPLACE FUNCTION app.bookings_card_coverage_pay_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
begin
  if new.coverage_option is distinct from 2 or new.booking_type = 'owner'
     or new.status::text in ('returned', 'closed', 'cancelled', 'declined', 'expired', 'no_show') then return new; end if;
  if tg_op = 'UPDATE' and old.coverage_option is distinct from 2 then
    -- card coverage chosen now: the card pays. Money already taken another way cannot become card coverage.
    if (new.rental_pay_method in ('e_transfer', 'cash', 'cheque', 'bank_transfer') or new.renter_pay_choice in ('debit', 'e_transfer')) and app.booking_any_paid(new.id) then
      raise exception 'This rental was paid without the credit card that would cover it: card coverage counts only on the card that paid' using errcode = '23514';
    end if;
    if new.rental_pay_method in ('e_transfer', 'cash', 'cheque', 'bank_transfer') then new.rental_pay_method := 'card'; end if;
    -- a deposit already taken by hand keeps saying how it was taken
    if new.deposit_pay_method in ('e_transfer', 'cash')
       and not exists (select 1 from deposits d where d.booking_id = new.id and d.method = 'offline' and d.status not in ('pending', 'failed')) then
      new.deposit_pay_method := 'card';
    end if;
    if new.renter_pay_choice in ('debit', 'e_transfer') then new.renter_pay_choice := null; new.pay_choice_moved_deposit := false; end if;
    new.debit_allowed_at := null; new.debit_allowed_by := null; new.debit_allowed_reason := null;
    update etransfer_requests set status = 'replaced', closed_at = now() where booking_id = new.id and status = 'open';
    return new;
  end if;
  if (new.rental_pay_method in ('e_transfer', 'cash', 'cheque', 'bank_transfer') and (tg_op = 'INSERT' or new.rental_pay_method is distinct from old.rental_pay_method))
     or (new.deposit_pay_method in ('e_transfer', 'cash') and (tg_op = 'INSERT' or new.deposit_pay_method is distinct from old.deposit_pay_method))
     or (new.renter_pay_choice in ('debit', 'e_transfer') and (tg_op = 'INSERT' or new.renter_pay_choice is distinct from old.renter_pay_choice))
     or (new.debit_allowed_at is not null and (tg_op = 'INSERT' or old.debit_allowed_at is null)) then
    raise exception 'Credit card coverage is paid by that credit card only: no e-Transfer, cash or debit. Change the coverage to the Protection Plan first' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function app.bookings_card_coverage_pay_guard() from public, anon, authenticated;
grant execute on function app.bookings_card_coverage_pay_guard() to service_role;
drop trigger if exists bookings_card_coverage_pay_guard on public.bookings;
create trigger bookings_card_coverage_pay_guard before insert or update of coverage_option, rental_pay_method, deposit_pay_method, renter_pay_choice, debit_allowed_at
  on public.bookings for each row execute function app.bookings_card_coverage_pay_guard();
