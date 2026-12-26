-- 7812 (REQ-1424, Dec 26 2026): from the second review. The switch to the Protection Plan only goes through at the total
-- the renter saw, the e-Transfer request waits for the new signature, older e-Transfer arrangements keep their request,
-- and an Admin can record a deposit that really arrived another way, with the reason.
-- SCHEMA_MARKER 7812.

-- A deposit an Admin recorded another way does not open the rental: it is still paid by the covering card.
CREATE OR REPLACE FUNCTION app.card_pays_only(p_booking uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
  select coalesce((select b.coverage_option = 2 and b.booking_type <> 'owner' and coalesce(b.rental_pay_method, 'card') = 'card'
                          and (b.deposit_pay_method in ('card', 'none')
                               or exists (select 1 from booking_events e where e.booking_id = b.id and e.details ->> 'card_cover_override' = 'true'))
                          and b.status in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent')
                     from bookings b where b.id = p_booking), false)
$$;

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
      raise exception 'Credit card coverage counts only when that credit card pays. Paying another way changes your coverage to the Protection Plan: confirm the change on carmacars.ca (Sign and pay) or in the newest app' using errcode = '23514';
    end if;
    v_switched := app.card_coverage_to_plan(b.id, p_user);
    -- an older app sends no total: send the renter where the total is shown with the button
    if nullif(p ->> 'shown_total_cents', '') is null then
      raise exception 'Credit card coverage counts only when that credit card pays. Paying another way changes your coverage to the Protection Plan: confirm the change on carmacars.ca (Sign and pay) or in the newest app' using errcode = '23514';
    end if;
    -- the renter agreed to the total on their screen: a different one undoes the whole switch
    if (v_switched ->> 'total_after_cents')::bigint is distinct from nullif(p ->> 'shown_total_cents', '')::bigint then
      raise exception 'The price changed since this page was opened: reload it and check the new total' using errcode = '23514';
    end if;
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
  -- after a switch the request waits for the new signature: Sign and pay sends it then
  if v_method = 'e_transfer' and v_switched is null then v_req := app.etransfer_request_send(b.id, p_user, 'renter_chose'); end if;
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
  if app.card_pays_only(b.id) then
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

CREATE OR REPLACE FUNCTION app.record_offline_deposit(p_by uuid, p_booking uuid, p_method text, p_amount bigint, p_ref text, p_on date, p_note text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
declare
  r jsonb;
begin
  if not app.card_pays_only(p_booking) then return app.record_offline_deposit_pre7796(p_by, p_booking, p_method, p_amount, p_ref, p_on, p_note); end if;
  -- money that really arrived: an Admin records it with the reason, and the override is on the booking's history
  -- a note the site writes by itself (check-in, a moved deposit) is not an Admin's reason
  if not (app.user_is_admin(p_by) and length(btrim(coalesce(p_note, ''))) >= 5 and p_note !~ '^(Taken at the check-in|Moved from) ') then
    raise exception 'Credit card coverage is paid by that credit card only, the deposit too. Change the coverage to the Protection Plan first (booking page, Protection), or an Admin records this deposit with the reason in the note' using errcode = '23514';
  end if;
  perform set_config('app.card_cover_override', p_booking::text, true);
  r := app.record_offline_deposit_pre7796(p_by, p_booking, p_method, p_amount, p_ref, p_on, p_note);
  perform set_config('app.card_cover_override', '', true);
  perform app.log_booking_event(p_booking, 'adjusted', b.status::text, b.status::text, b.current_offer_version,
    'An Admin recorded the deposit another way than the covering credit card: ' || btrim(p_note), p_by, 'staff', jsonb_build_object('card_cover_override', true))
    from bookings b where b.id = p_booking;
  return r;
end $$;

CREATE OR REPLACE FUNCTION app.bookings_card_coverage_pay_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
begin
  if new.coverage_option is distinct from 2 or new.booking_type = 'owner'
     or new.status::text in ('returned', 'closed', 'cancelled', 'declined', 'expired', 'no_show')
     or coalesce(current_setting('app.card_cover_override', true), '') = new.id::text then return new; end if;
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
