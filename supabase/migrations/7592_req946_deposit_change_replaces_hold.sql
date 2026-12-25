-- 7592 (REQ-946): a changed deposit amount with a card hold in place. The new amount is held on the saved card first; only when
-- the bank authorized it are the booking's deposit and the hold on record changed, and only then is the old hold released.
-- It is the re-authorization of 0541 and 0750 (hold_reauth_begin, hold_reauth_finish_sys, the deposit job) with an amount and a
-- reason, not a second path. Every new hold is now a row in deposit_hold_tries: one hold being placed per deposit (a second press is
-- refused), and a try whose answer was lost is asked again by the job under the same key. A hold still to be released at the bank
-- is on its own: it stops no change and no renewal, the job asks for it until the bank says so, and Finance gets one To do when
-- it keeps failing. booking_staff_edit no longer changes the deposit under a hold in place. A deposit that was collected is never
-- touched here (REQ-1050).
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7592: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

create table deposit_hold_tries (
  id uuid primary key default gen_random_uuid(),
  deposit_id uuid not null,
  booking_id uuid not null,
  old_payment_id uuid,
  old_intent text,
  hold_cents bigint not null check (hold_cents > 0),
  deposit_cents bigint check (deposit_cents > 0),
  reason text,
  state text not null default 'placing' check (state in ('placing', 'releasing', 'done', 'failed')),
  release_intent text,
  error text,
  created_by uuid,
  created_at timestamptz not null default now(),
  asked_at timestamptz not null default now(),
  asks integer not null default 0,
  told_at timestamptz
);
comment on table deposit_hold_tries is '7592 (REQ-946): each new hold that replaces a deposit hold. deposit_cents: the new deposit of the booking (empty: the same amount, renewed). release_intent: the hold to release at the bank. asks: times the job asked the bank again (part of the release key: a refused request id stays used). told_at: Finance has the To do.';
create unique index deposit_hold_tries_open on deposit_hold_tries (deposit_id) where state = 'placing';
create index deposit_hold_tries_releasing on deposit_hold_tries (asked_at) where state = 'releasing';
create index deposit_hold_tries_booking on deposit_hold_tries (booking_id);
alter table deposit_hold_tries enable row level security;
create policy admin_all on deposit_hold_tries for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on deposit_hold_tries from public, anon;
create trigger audit_deposit_hold_tries after insert or update or delete on deposit_hold_tries for each row execute function app.audit_row();

-- a capture or release of this hold that is with the bank now
create or replace function app.hold_money_pending(p_payment uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from payments x where (x.id = p_payment or x.parent_payment_id = p_payment) and x.status = 'pending' and x.server_action is not null)
$$;

-- the try both ways of starting share (a person, the job). The caller holds the deposit's row lock.
create or replace function app.hold_try_open(p_by uuid, d deposits, p_cents bigint, p_deposit_cents bigint, p_reason text, p_card jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  t deposit_hold_tries;
  v_intent text := (select processor_payment_id from payment_processor_details where payment_id = d.hold_payment_id);
begin
  select * into b from bookings where id = d.booking_id;
  insert into deposit_hold_tries (deposit_id, booking_id, old_payment_id, old_intent, hold_cents, deposit_cents, reason, created_by)
  values (d.id, b.id, d.hold_payment_id, v_intent, p_cents, p_deposit_cents, p_reason, p_by) returning * into t;
  return app.hold_try_facts(t, p_card);
end $$;

create or replace function app.hold_try_facts(t deposit_hold_tries, p_card jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('ok', true, 'try', t.id, 'deposit_id', t.deposit_id, 'booking_id', b.id, 'booking_number', b.booking_number, 'amount_cents', t.hold_cents,
    'customer_id', p_card ->> 'customer_id', 'method_id', p_card ->> 'method_id', 'payment_method_id', p_card ->> 'payment_method_id', 'old_intent', t.old_intent,
    'extended', coalesce((app.settings()).deposit_extended_holds, false), 'idempotency_key', 'hold-reauth:' || t.id, 'asks', t.asks)
    from bookings b where b.id = t.booking_id
$$;

-- the bank is asked again after 5 minutes, from the fourth time on once an hour
create or replace function app.hold_try_due(t deposit_hold_tries) returns boolean
language sql stable set search_path = public, app, pg_temp as $$
  select t.asked_at <= now() - make_interval(mins => case when t.asks > 3 then 60 else 5 end)
$$;

-- the job asks the bank again: counted, and Finance gets one To do when three times did not help
create or replace function app.hold_try_ask(p_try uuid) returns deposit_hold_tries
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  t deposit_hold_tries;
  b bookings;
  v_cents bigint;
begin
  update deposit_hold_tries set asked_at = now(), asks = asks + 1 where id = p_try returning * into t;
  if t.asks > 3 and t.told_at is null then
    select * into b from bookings where id = t.booking_id;
    v_cents := case when t.release_intent = t.old_intent then (select amount_cents from payments where id = t.old_payment_id) end;
    perform app.raise_task(p_type => 'deposit_hold_stuck', p_queue => 'finance', p_priority => 'high', p_booking => b.id, p_renter => b.renter_id, p_dedupe => 'deposit_hold_stuck:' || t.id,
      p_title => format(case t.state when 'placing' then 'Booking %s: the bank does not say if the new deposit hold of %s was placed' else 'Booking %s: the bank does not release the replaced deposit hold of %s' end,
                        b.booking_number, app.fmt_money(coalesce(v_cents, t.hold_cents))),
      p_detail => case t.state when 'placing' then 'The current hold stands. Look the booking up at the card processor. It is asked again every hour.'
                               else format('Release payment %s at the card processor. It is asked again every hour.', t.release_intent) end);
    update deposit_hold_tries set told_at = now() where id = t.id returning * into t;
  end if;
  return t;
end $$;

create or replace function app.hold_try_untell(p_try uuid, p_note text) returns void
language sql security definer set search_path = public, app, pg_temp as $$
  update tasks set status = 'done', completed_at = now(), completion_note = p_note
   where dedupe_key = 'deposit_hold_stuck:' || p_try and status in ('open', 'in_progress', 'waiting');
  update deposit_hold_tries set told_at = null where id = p_try and told_at is not null;
$$;

create or replace function app.hold_reauth_begin(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  d deposits;
  v_card jsonb;
  v_amount bigint;
  v_change boolean := p ? 'deposit_cents';
  v_new bigint := nullif(p ->> 'deposit_cents', '')::bigint;
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  v_refuse text;
begin
  if not app.user_runs_finance(p_by) then raise exception 'Finance or an Admin re-authorizes a deposit hold' using errcode = '42501'; end if;
  if v_change and not app.user_is_admin(p_by) then raise exception 'Only an Admin changes the deposit' using errcode = '42501'; end if;
  select * into b from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) for update;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  select * into d from deposits where booking_id = b.id for update;
  if v_change and d.status in ('held', 'captured', 'settled') and not (d.method = 'card_hold' and d.status = 'held') then
    raise exception 'This deposit was collected, not held on a card: no hold is replaced. Money given back is a refund, an Admin To do' using errcode = '23514';
  end if;
  if d.id is null or d.method <> 'card_hold' or d.status <> 'held' then raise exception 'There is no deposit hold to re-authorize on this booking' using errcode = '23514'; end if;
  if exists (select 1 from deposit_hold_tries where deposit_id = d.id and state = 'placing') then
    raise exception 'A new hold is already being placed and the bank has not answered yet. Wait a few minutes, then reload the booking' using errcode = '23514';
  end if;
  if v_change then
    if v_new is null or v_new < 0 then raise exception 'Enter the new deposit' using errcode = '22023'; end if;
    if v_new = 0 then raise exception 'A hold of $0 cannot be placed: use Release, or waive the deposit' using errcode = '22023'; end if;
    if v_reason is null or length(v_reason) < 3 then raise exception 'Give the reason' using errcode = '22023'; end if;
    if b.status not in ('pending_payment', 'confirmed', 'on_rent') then
      raise exception 'The rental is over: settle the deposit, or charge the card on file. The hold is not replaced' using errcode = '23514';
    end if;
    v_refuse := case when b.status <> 'pending_payment' then app.booking_edit_refusal(p_by, b) end;
    if v_refuse is not null then raise exception '%', v_refuse using errcode = '42501'; end if;
    if d.hold_lapsed_at is not null or app.deposit_hold_expired(d) then
      raise exception 'The card hold has expired: nothing is held now, so there is no hold to replace. Charge the card on file instead' using errcode = '23514';
    end if;
    if d.captured_cents + d.applied_cents + d.released_cents + d.held_back_cents > 0 then
      raise exception 'Part of this hold was already kept or released: its amount is not changed any more. Settle it, or charge the card on file' using errcode = '23514';
    end if;
    if app.hold_money_pending(d.hold_payment_id) or not exists (select 1 from payments x where x.id = d.hold_payment_id and x.status = 'authorized') then
      raise exception 'This hold is being kept or released at the bank now. Reload the booking in a few minutes' using errcode = '23514';
    end if;
  end if;
  v_card := app.booking_saved_card(b.id);
  if v_card is null or v_card ->> 'customer_id' is null then
    if v_change then
      raise exception 'The renter has no saved card, so no new hold can be placed. Nothing changed. Release this hold, change the amount, then send a deposit link' using errcode = '23514';
    end if;
    raise exception 'The renter has no saved card: send a deposit link (Collect a card, The deposit hold) instead' using errcode = '23514';
  end if;
  v_amount := d.amount_cents - d.applied_cents - d.released_cents - d.held_back_cents;
  if v_amount <= 0 then raise exception 'Nothing is left on the hold to re-authorize' using errcode = '23514'; end if;
  if v_change then
    -- a debit or prepaid card holds its own amount (0262), worked out from the new deposit
    declare n bookings := b;
      v_held bigint := v_amount;
    begin
      n.deposit_cents := v_new;
      v_amount := app.deposit_hold_amount(n, (select pm.funding from payment_methods pm where pm.id = (v_card ->> 'payment_method_id')::uuid));
      if v_amount = v_held and v_new = b.deposit_cents then raise exception 'That is the deposit held now' using errcode = '22023'; end if;
    end;
    -- the person confirmed an amount: no other amount is ever held
    if (p ->> 'hold_cents')::bigint is distinct from v_amount then
      raise exception 'The new hold on the saved card would be %, not the amount you confirmed. Reload the booking and confirm again', app.fmt_money(v_amount) using errcode = '23514';
    end if;
  end if;
  return app.hold_try_open(p_by, d, v_amount, case when v_change then v_new end, case when v_change then v_reason end, v_card);
end $$;

-- the bank's answer, for a person and for the job. "release": the hold to release at the bank next (the old one once the new one is
-- on record; the new one when it is not needed any more), kept on the try until server_deposit_hold_released.
create or replace function app.hold_reauth_finish_sys(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  d deposits;
  t deposit_hold_tries;
  v_old uuid;
  v_old_cents bigint;
  v_pay uuid;
  v_by uuid;
  v_card jsonb;
  v_why text;
begin
  select * into b from bookings where id = (select booking_id from deposits where id = (p ->> 'deposit')::uuid) for update;
  select * into d from deposits where id = (p ->> 'deposit')::uuid for update;
  select * into t from deposit_hold_tries where deposit_id = d.id and state = 'placing' and (not p ? 'try' or id = (p ->> 'try')::uuid);
  if t.id is null then
    -- the same answer recorded twice (the person and the job): said as it stands, nothing is released again
    if exists (select 1 from payment_processor_details x where x.payment_id = d.hold_payment_id and x.processor_payment_id = p ->> 'intent_id') then
      return jsonb_build_object('ok', true, 'hold_expires_at', d.hold_expires_at, 'extended', d.hold_extended);
    end if;
    -- authorized after the try was recorded as refused: that hold is on the renter's card and on no record, so it is released
    if coalesce((p ->> 'ok')::boolean, false) and not exists (select 1 from payment_processor_details x where x.processor_payment_id = p ->> 'intent_id') then
      update deposit_hold_tries set state = 'releasing', release_intent = p ->> 'intent_id', asked_at = now(), error = 'Authorized after it was recorded as refused'
       where id = (p ->> 'try')::uuid and deposit_id = d.id and state = 'failed' and p ->> 'intent_id' is not null returning * into t;
      if t.id is not null then
        perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, null, format('The bank authorized a new deposit hold of %s too late: it is released', app.fmt_money(t.hold_cents)),
          coalesce(p_by, t.created_by), 'staff', jsonb_build_object('deposit_id', d.id));
      end if;
    end if;
    return jsonb_build_object('ok', false, 'change', t.deposit_cents is not null, 'message', 'The deposit hold changed meanwhile: reload the booking', 'try', t.id, 'release', t.release_intent);
  end if;
  perform app.hold_try_untell(t.id, 'The bank answered');
  v_by := coalesce(p_by, t.created_by);
  if not coalesce((p ->> 'ok')::boolean, false) then
    update deposit_hold_tries set state = 'failed', error = left(p ->> 'error', 300) where id = t.id;
    perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, null,
      case when t.deposit_cents is not null
           then format('The deposit was not changed to %s: %s. The deposit stays %s and the current hold stands until %s (%s)', app.fmt_money(t.deposit_cents), rtrim(coalesce(p ->> 'error', 'the card was declined'), '.'),
                       app.fmt_money(b.deposit_cents), app.fmt_at(d.hold_expires_at), t.reason)
           else format('Re-authorizing the deposit hold failed: %s. The current hold stands until %s', coalesce(p ->> 'error', 'the card was declined'), app.fmt_at(d.hold_expires_at)) end,
      v_by, 'staff', jsonb_build_object('deposit_id', d.id, 'error', p ->> 'error'));
    return jsonb_build_object('ok', false, 'change', t.deposit_cents is not null, 'message', coalesce(p ->> 'error', 'The card was declined.'));
  end if;
  begin
    if d.method <> 'card_hold' or d.status <> 'held' or d.hold_payment_id is distinct from t.old_payment_id or app.hold_money_pending(d.hold_payment_id)
       or (t.deposit_cents is not null and b.status not in ('pending_payment', 'confirmed', 'on_rent')) then
      raise exception 'The deposit hold changed meanwhile: reload the booking' using errcode = '23514';
    end if;
    v_card := app.booking_saved_card(b.id);
    v_old := d.hold_payment_id;
    v_old_cents := d.amount_cents;
    insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, payment_method_id, card_brand, card_last4, processed_at, created_by)
    values (b.id, b.renter_id, 'deposit', 'hold', 'card', t.hold_cents, 'authorized', (v_card ->> 'payment_method_id')::uuid, v_card ->> 'brand', v_card ->> 'last4', now(), v_by)
    returning id into v_pay;
    insert into payment_processor_details (payment_id, processor, processor_payment_id, processor_charge_id) values (v_pay, 'stripe', p ->> 'intent_id', p ->> 'charge_id');
    update payments set status = 'cancelled' where id = v_old and status = 'authorized';
    update deposits set hold_payment_id = v_pay, amount_cents = d.applied_cents + d.released_cents + d.held_back_cents + t.hold_cents, hold_lapsed_at = null,
           hold_expires_at = coalesce(to_timestamp(nullif(p ->> 'capture_before', '')::bigint), now() + make_interval(days => (app.settings()).deposit_hold_max_days)),
           hold_expiry_from_bank = (p ->> 'capture_before') is not null, hold_extended = coalesce((p ->> 'extended')::boolean, false)
     where id = d.id returning * into d;
    insert into deposit_events (deposit_id, kind, amount_cents, payment_id, note, created_by)
    values (d.id, 'hold_renewed', t.hold_cents, v_pay, format('%s on the saved card; held until %s%s', case when t.deposit_cents is not null then format('Hold changed from %s to %s', app.fmt_money(v_old_cents), app.fmt_money(d.amount_cents)) else 'Re-authorized' end,
            app.fmt_at(d.hold_expires_at), case when d.hold_extended then ' (extended)' else '' end), v_by);
    -- the amount on the booking: the same edit, permission, reason and history as any deposit change
    if t.deposit_cents is not null then
      perform set_config('app.hold_change', b.id::text, true);
      perform app.booking_staff_edit(t.created_by, jsonb_build_object('booking', b.id, 'changes', jsonb_build_object('deposit_cents', t.deposit_cents), 'lines', '{}'::jsonb, 'reason', t.reason, 'tell_renter', false));
      perform set_config('app.hold_change', '', true);
    end if;
    perform app.resolve_tasks(array['deposit_hold_expiring', 'renew_deposit_hold'], b.id, v_by, 'Re-authorized until ' || app.fmt_at(d.hold_expires_at));
    perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, null,
      case when t.deposit_cents is not null
           then format('Deposit hold changed from %s to %s on the saved card, held until %s; the old hold is released (%s)', app.fmt_money(v_old_cents), app.fmt_money(d.amount_cents), app.fmt_at(d.hold_expires_at), t.reason)
           else format('Deposit hold of %s re-authorized on the saved card, held until %s; the old hold is released', app.fmt_money(t.hold_cents), app.fmt_at(d.hold_expires_at)) end, v_by, 'staff',
      jsonb_build_object('deposit_id', d.id, 'payment_id', v_pay, 'replaced_payment_id', v_old, 'extended', d.hold_extended));
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (v_by, 'deposit_hold_reauthorized', 'deposits', d.id::text, jsonb_build_object('hold_payment_id', v_old, 'amount_cents', v_old_cents),
            jsonb_strip_nulls(jsonb_build_object('hold_payment_id', v_pay, 'hold_expires_at', d.hold_expires_at, 'amount_cents', t.hold_cents, 'deposit_cents', t.deposit_cents, 'reason', t.reason)));
  exception when others then
    -- not recorded, whatever the reason: the old hold and the old amount stand, and the new hold goes back to the renter
    get stacked diagnostics v_why = message_text;
    update deposit_hold_tries set state = 'releasing', release_intent = p ->> 'intent_id', error = left(v_why, 300) where id = t.id;
    perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, null, 'A new deposit hold was not kept and is released: ' || left(v_why, 200), v_by, 'staff', jsonb_build_object('deposit_id', t.deposit_id));
    return jsonb_build_object('ok', false, 'change', t.deposit_cents is not null, 'message', v_why, 'try', t.id, 'release', p ->> 'intent_id');
  end;
  update deposit_hold_tries set state = case when old_intent is null then 'done' else 'releasing' end, release_intent = old_intent where id = t.id;
  return jsonb_build_object('ok', true, 'change', t.deposit_cents is not null, 'hold_expires_at', d.hold_expires_at, 'extended', d.hold_extended, 'try', t.id, 'release', t.old_intent);
end $$;

create or replace function app.hold_reauth_finish(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if not app.user_runs_finance(p_by) then raise exception 'Finance or an Admin re-authorizes a deposit hold' using errcode = '42501'; end if;
  return app.hold_reauth_finish_sys(p_by, p);
end $$;

-- nothing is left to release: the bank released the hold (canceled), does not know it any more (gone), or it was captured there
-- (succeeded: the renter paid it, so Finance decides about the money)
create or replace function public.server_deposit_hold_released(p_try uuid, p_status text default 'canceled') returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  t deposit_hold_tries;
  b bookings;
begin
  update deposit_hold_tries set state = 'done', error = case p_status when 'gone' then 'Not found at the bank' when 'succeeded' then 'Captured at the bank' else error end
   where id = p_try and state = 'releasing' returning * into t;
  if t.id is null then return; end if;
  perform app.hold_try_untell(t.id, 'The bank has no hold left to release');
  if p_status = 'succeeded' then
    select * into b from bookings where id = t.booking_id;
    perform app.raise_task(p_type => 'deposit_hold_stuck', p_queue => 'finance', p_priority => 'high', p_booking => b.id, p_renter => b.renter_id, p_dedupe => 'deposit_hold_charged:' || t.id,
      p_title => format('Booking %s: a replaced deposit hold was charged, not released', b.booking_number),
      p_detail => format('Payment %s was captured at the card processor while a new hold took its place. Check it and give the money back.', t.release_intent));
  end if;
end $$;

-- the holds still to release that are due. A hold lapses by itself within 30 days, so after that nothing is asked any more
create or replace function app.deposit_releases_due(p_limit integer default 10) returns setof deposit_hold_tries
language sql stable security definer set search_path = public, app, pg_temp as $$
  select t.* from deposit_hold_tries t where t.state = 'releasing' and app.hold_try_due(t) and t.created_at > now() - interval '31 days'
   order by t.asked_at limit greatest(coalesce(p_limit, 10), 1)
$$;

create or replace function public.server_deposit_releases_claim(p_limit integer default 10) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid;
  t deposit_hold_tries;
  v jsonb := '[]'::jsonb;
begin
  for v_id in select x.id from deposit_hold_tries x where x.id in (select y.id from app.deposit_releases_due(p_limit) y) for update skip locked loop
    -- read again under the lock: another run may have taken it
    if not exists (select 1 from deposit_hold_tries x where x.id = v_id and x.state = 'releasing' and app.hold_try_due(x)) then continue; end if;
    t := app.hold_try_ask(v_id);
    v := v || jsonb_build_object('try', t.id, 'release', t.release_intent, 'asks', t.asks, 'booking_number', (select booking_number from bookings where id = t.booking_id));
  end loop;
  return v;
end $$;

-- the job: a hold being placed with no answer is due again (whatever became of the deposit)
create or replace function app.deposit_reauth_due(p_limit integer default 10)
returns table (deposit_id uuid, booking_id uuid, booking_number text, hold_expires_at timestamptz)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select d.id, b.id, b.booking_number, d.hold_expires_at
    from deposits d join bookings b on b.id = d.booking_id
    left join deposit_hold_tries t on t.deposit_id = d.id and t.state = 'placing'
   where case when t.id is not null then app.hold_try_due(t)
         else d.method = 'card_hold' and d.status = 'held' and d.hold_lapsed_at is null
          and d.hold_expires_at > now() and d.hold_expires_at <= now() + interval '24 hours'
          and (d.reauth_tried_at is null or d.reauth_tried_at < now() - interval '6 hours')
          and b.status in ('confirmed', 'on_rent', 'returned', 'closed')
          and d.amount_cents - d.applied_cents - d.released_cents - d.held_back_cents > 0 end
   order by (t.id is null), d.hold_expires_at
   limit greatest(coalesce(p_limit, 10), 1)
$$;

create or replace function public.server_deposit_reauth_begin(p_deposit uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  d deposits;
  t deposit_hold_tries;
  v_card jsonb;
  v_amount bigint;
begin
  select * into d from deposits where id = p_deposit for update;
  select * into t from deposit_hold_tries where deposit_id = d.id and state = 'placing';
  if t.id is not null then
    if not app.hold_try_due(t) then return jsonb_build_object('ok', false, 'skip', true); end if;
    t := app.hold_try_ask(t.id);
    return app.hold_try_facts(t, app.booking_saved_card(t.booking_id)) || jsonb_build_object('again', true);
  end if;
  if d.id is null or d.method <> 'card_hold' or d.status <> 'held' or d.hold_lapsed_at is not null then return jsonb_build_object('ok', false, 'skip', true); end if;
  if d.reauth_tried_at is not null and d.reauth_tried_at > now() - interval '6 hours' then return jsonb_build_object('ok', false, 'skip', true); end if;
  update deposits set reauth_tried_at = now() where id = d.id;
  v_amount := d.amount_cents - d.applied_cents - d.released_cents - d.held_back_cents;
  if v_amount <= 0 then return jsonb_build_object('ok', false, 'skip', true); end if;
  v_card := app.booking_saved_card(d.booking_id);
  if v_card is null or v_card ->> 'customer_id' is null or v_card ->> 'method_id' is null then
    perform app.deposit_reauth_alert(d.id, 'The renter has no saved card');
    return jsonb_build_object('ok', false, 'message', 'The renter has no saved card');
  end if;
  return app.hold_try_open(null, d, v_amount, null, null, v_card);
end $$;

-- the deposit job also wakes for a release that is due
select pg_temp.patch_fn('app.server_jobs_due_pre0760()'::regprocedure, $o$exists (select 1 from app.deposit_reauth_due(1))$o$,
  $n$exists (select 1 from app.deposit_reauth_due(1)) or exists (select 1 from app.deposit_releases_due(1))$n$);

-- Edit the booking (and change_booking of the connector) never changes the deposit under a card hold in place: the hold would stay
-- at the old amount (7525 wrapped the function: the text is in the inner one). The way is the deposit panel, which replaces the hold (hold_reauth_finish_sys sets app.hold_change for its own edit)
select pg_temp.patch_fn('app.booking_staff_edit_pre7525(uuid, jsonb)'::regprocedure, $o$begin
  if jsonb_typeof(c) <> 'object'$o$, $n$begin
  if c ? 'deposit_cents' and exists (
       select 1 from bookings x join deposits d on d.booking_id = x.id
        where (x.id::text = p ->> 'booking' or x.booking_number = upper(btrim(coalesce(p ->> 'booking', ''))))
          and d.method = 'card_hold' and d.status = 'held' and d.hold_lapsed_at is null and not app.deposit_hold_expired(d)
          and x.deposit_cents is distinct from nullif(c ->> 'deposit_cents', '')::bigint
          and coalesce(current_setting('app.hold_change', true), '') <> x.id::text) then
    raise exception 'A card hold is in place for this deposit. Change it on the Money tab with "Change the deposit amount": it places the new hold first, then releases the old one' using errcode = '23514';
  end if;
  if jsonb_typeof(c) <> 'object'$n$);

-- a deposit change the card refused leaves the hold as it was: no "not re-authorized" alert for it
select pg_temp.patch_fn('public.server_deposit_reauth_finish(jsonb)'::regprocedure,
  $o$if not coalesce((v_out ->> 'ok')::boolean, false) then$o$, $n$if not coalesce((v_out ->> 'ok')::boolean, false) and not coalesce((v_out ->> 'change')::boolean, false) then$n$);

-- while a new hold is with the bank, the old one is neither kept nor released by hand
select pg_temp.patch_fn('app.hold_action_begin(uuid, jsonb)'::regprocedure, $o$begin
  if p ->> 'action' = 'capture' then$o$, $n$begin
  if exists (select 1 from deposit_hold_tries t join bookings b on b.id = t.booking_id
              where t.state = 'placing' and (b.id::text = p ->> 'booking' or b.booking_number = upper(btrim(coalesce(p ->> 'booking', ''))))) then
    raise exception 'A new hold is being placed on this deposit. Wait a few minutes, then reload the booking' using errcode = '23514';
  end if;
  if p ->> 'action' = 'capture' then$n$);

-- the Money tab: the saved card a new hold goes on, and whether it holds the debit amount (so the page can say the exact new hold)
create or replace function app.hold_card(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('brand', c.v ->> 'brand', 'last4', c.v ->> 'last4',
           'debit', coalesce(pm.funding in ('debit', 'prepaid') and app.booking_card_ok(p_booking, jsonb_build_object('funding', pm.funding)), false))
    from (select app.booking_saved_card(p_booking) as v) c join payment_methods pm on pm.id = (c.v ->> 'payment_method_id')::uuid
   where c.v ->> 'customer_id' is not null
$$;
select pg_temp.patch_fn('app.booking_money_pre0680(uuid, jsonb)'::regprocedure, $o$return v || jsonb_build_object('debit_deposit'$o$, $n$return v || jsonb_build_object('hold_card', app.hold_card(b.id), 'debit_deposit'$n$);

revoke all on function app.hold_card(uuid), app.hold_money_pending(uuid), app.hold_try_open(uuid, deposits, bigint, bigint, text, jsonb), app.hold_try_facts(deposit_hold_tries, jsonb),
  app.hold_try_due(deposit_hold_tries), app.hold_try_ask(uuid), app.hold_try_untell(uuid, text), app.deposit_releases_due(integer),
  public.server_deposit_hold_released(uuid, text), public.server_deposit_releases_claim(integer) from public, anon, authenticated;
grant execute on function app.hold_card(uuid), app.hold_money_pending(uuid), app.hold_try_open(uuid, deposits, bigint, bigint, text, jsonb), app.hold_try_facts(deposit_hold_tries, jsonb),
  app.hold_try_due(deposit_hold_tries), app.hold_try_ask(uuid), app.hold_try_untell(uuid, text), app.deposit_releases_due(integer),
  public.server_deposit_hold_released(uuid, text), public.server_deposit_releases_claim(integer) to service_role;

-- the links to the tables in use, last: each takes a short lock
alter table deposit_hold_tries add foreign key (deposit_id) references deposits (id) on delete cascade, add foreign key (booking_id) references bookings (id) on delete cascade,
  add foreign key (old_payment_id) references payments (id) on delete set null, add foreign key (created_by) references users (id);
