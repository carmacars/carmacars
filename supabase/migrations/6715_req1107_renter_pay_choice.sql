-- 6715 (REQ-1107): the renter chooses how they pay on Sign and pay: credit card, debit card or e-Transfer. A debit card
-- pays the card processing fee on the booking (the rental and its fees), never on the deposit.
--
-- Owner, Dec 12 2026: "Customers should be able to select their options for credit, debit, or e-transfer themselves.
-- And for debit, it should charge the processing fee to the booking and not the deposit. The deposit doesn't need to be
-- charged the fee." Then: "debit cash and etransfer is 2x deposit and for debit deposit, the payment processor fee for
-- the deposit amount at 3% gets added on as a fee to the rental amount".
--
-- Why (CC-10879, Dec 12): once a renter approved an offer, Sign and pay showed only the card form. "Pay by e-Transfer
-- instead" (5350) asked for the rental only and left the deposit a card hold, so a renter with no card was stuck, and Sales
-- cannot change how a booking waiting for payment is paid (offer_revise refuses Sales on pending_payment).
--
--   1. bookings.renter_pay_choice: credit | debit | e_transfer, set by the renter (app.renter_pay_choose). e-Transfer sets
--      the rental and the deposit to e-Transfer (the deposit at the e-Transfer multiplier, as before) and emails the
--      request (5350); a card choice sets them back to card (the deposit only when this choice moved it).
--   2. Debit: one fee line "Card processing fee (debit deposit)" on the rental, the Program settings percentage and fixed
--      part (debit_deposit_fee_bps and _cents: now 3% and $0, the owner's rate) of the debit deposit (2x, as before),
--      plus HST like every fee. Credit keeps the 1x deposit and no fee; e-Transfer and cash the 2x deposit, no fee.
--      app.booking_card_fee_sync keeps exactly one such line while nothing is paid: added on debit, voided on any other
--      choice, priced again when the total changed. It never adds a second one.
--   3. The deposit never carries a fee: app.debit_deposit_fee is 0 (the 0750 fee on a deposit charged to a debit card).
--   4. A card that does not match the choice is never refused once the bank authorized it (CC-10865, Dec 12: a good
--      debit authorization was released over the old credit-only rule and the renter saw "Payment not available"). The
--      choice follows the card: a debit or prepaid card makes the choice debit (its 2x deposit, and the fee line added to
--      the rental as an amount still owed), a credit card paid on a debit choice makes it credit, and Finance gets a To do
--      to give back the debit fee it paid. Card coverage (option 2) still needs a credit card.
--   5. Debit is offered on every booking (app.booking_card_ok takes it once chosen), except card coverage (option 2).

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

do $$ begin
  if exists (select 1 from pg_proc where proname = 'record_booking_payment_pre6715' and pronamespace = 'app'::regnamespace) then raise exception '6715 ran twice'; end if;
end $$;

-- ================================================================ 1. the choice
alter table bookings add column if not exists renter_pay_choice text check (renter_pay_choice in ('credit', 'debit', 'e_transfer'));
alter table bookings add column if not exists pay_choice_moved_deposit boolean not null default false;
comment on column bookings.renter_pay_choice is 'REQ-1107 (6715): how the renter chose to pay on Sign and pay (credit, debit, e_transfer). Debit adds the card processing fee line to the booking.';
comment on column bookings.pay_choice_moved_deposit is 'REQ-1107 (6715): the renter''s e-Transfer choice moved the deposit from card to e-Transfer (a card choice moves it back).';

insert into fee_types (code, label, family, unit, per_what, revenue_class, hst_applies, hst_as_invoiced, stage, refundable_by_tier, change_default, change_vehicle, change_booking, in_master_spec, sort_order, gl_account)
values ('card_processing_fee', 'Card processing fee (debit deposit)', 'fee', 'percent', 'charge', 'company_only', true, false, 'booking', false, false, false, false, false, 221, '4120')
on conflict (code) do nothing;

-- the owner's rate (Dec 12): 3% of the debit deposit, no fixed part
alter table program_settings alter column debit_deposit_fee_bps set default 300, alter column debit_deposit_fee_cents set default 0;
update program_settings set debit_deposit_fee_bps = 300, debit_deposit_fee_cents = 0 where debit_deposit_fee_bps = 290 and debit_deposit_fee_cents = 30;
select set_config('app.settings_gen', gen_random_uuid()::text, true);
comment on column program_settings.debit_deposit_fee_bps is 'Card processing fee for a debit deposit (REQ-1107, 6715): the percentage, in hundredths of a percent (300: 3%), of the debit deposit. Charged on the rental as a fee line, never on the deposit. Non-refundable.';
comment on column program_settings.debit_deposit_fee_cents is 'Card processing fee for a debit deposit (REQ-1107, 6715): the fixed part, in cents (0 by the owner''s rate).';

-- the processing fee of a debit deposit (the Program settings); added to the rental, the deposit never carries one
create or replace function app.debit_card_fee(p_amount bigint) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when coalesce(p_amount, 0) <= 0 then 0::bigint
              else round(p_amount * (app.settings()).debit_deposit_fee_bps / 10000.0)::bigint + (app.settings()).debit_deposit_fee_cents end
$$;
revoke all on function app.debit_card_fee(bigint) from public, anon, authenticated;
grant execute on function app.debit_card_fee(bigint) to service_role;

create or replace function app.debit_deposit_fee(p_amount bigint) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$ select 0::bigint $$;
comment on function app.debit_deposit_fee(bigint) is 'REQ-1107 (6715): a deposit never carries a card processing fee (was 0750''s fee on a deposit charged to a debit card).';

-- whether the booking is paid already (any part): then the choice and the fee stay as they are
create or replace function app.booking_any_paid(p_booking uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from payments p where p.booking_id = p_booking and p.purpose = 'booking_total' and p.status in ('authorized', 'succeeded'))
      or exists (select 1 from manual_payments m where m.booking_id = p_booking and m.voided_at is null and coalesce(m.covers, 'rental') in ('rental', 'fees', 'balance'))
$$;
revoke all on function app.booking_any_paid(uuid) from public, anon, authenticated;
grant execute on function app.booking_any_paid(uuid) to service_role;

-- ================================================================ 2. the one debit fee line
-- Keeps one fee line on a booking waiting for payment whose renter chose Debit; none otherwise. Returns the fee (before HST).
create or replace function app.booking_card_fee_sync(p_booking uuid, p_by uuid default null, p_after_paid boolean default false) returns bigint
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  li booking_line_items;
  f fee_types;
  v_want boolean;
  v_base bigint;
  v_fee bigint := 0;
begin
  select * into b from bookings where id = p_booking for update;
  if b.id is null then return 0; end if;
  select * into li from booking_line_items l where l.booking_id = b.id and l.charge_type = 'card_processing_fee' and l.stage = 'booking' and l.voided_at is null
   order by l.created_at limit 1;
  -- p_after_paid (a debit card paid on another choice): only adds the missing line, as an amount still owed
  if p_after_paid then
    if li.id is not null or b.renter_pay_choice is distinct from 'debit' then return coalesce(li.amount_cents, 0); end if;
  elsif b.status <> 'pending_payment' or app.booking_any_paid(b.id) then return coalesce(li.amount_cents, 0); end if;
  -- only when the deposit itself goes on the debit card (staff may have put it on e-Transfer or cash: then no fee)
  v_want := b.renter_pay_choice = 'debit' and coalesce(b.rental_pay_method, 'card') = 'card' and coalesce(b.deposit_pay_method, 'card') = 'card'
            and b.coverage_option is distinct from 2 and b.booking_type <> 'owner';
  -- the fee is on the debit deposit (2x), charged with the rental
  v_base := case when coalesce(b.deposit_cents, 0) > 0 then app.debit_deposit_cents(b) else 0 end;
  if v_want then v_fee := app.debit_card_fee(v_base); end if;
  -- the fee changes the total of an offer the renter already approved: the one exception of the offer's terms guard (3011)
  perform set_config('app.partly_paid_edit', b.id::text, true);
  if li.id is not null and (not v_want or li.amount_cents <> v_fee) then
    update booking_line_items set voided_at = now(), voided_by = p_by,
           void_reason = case when v_want then 'The deposit changed: the debit deposit fee is priced again' else 'The renter chose another way to pay' end
     where id = li.id;
    perform app.booking_totals_shift(b.id, -li.amount_cents, -li.hst_cents, li.charge_type);
    -- any other open one (never expected): gone too, so there is never a second
    for li in update booking_line_items set voided_at = now(), voided_by = p_by, void_reason = 'One debit card fee a booking'
     where booking_id = b.id and charge_type = 'card_processing_fee' and stage = 'booking' and voided_at is null returning * loop
      perform app.booking_totals_shift(b.id, -li.amount_cents, -li.hst_cents, li.charge_type);
    end loop;
    li := null;
  end if;
  if v_want and v_fee > 0 and li.id is null then
    select * into f from fee_types where code = 'card_processing_fee';
    insert into booking_line_items (booking_id, charge_type, description, quantity, unit_amount_cents, amount_cents, hst_applies, hst_cents, revenue_class, stage, created_by)
    values (b.id, 'card_processing_fee', format('Card processing fee for the debit deposit of %s, non-refundable', app.fmt_money(v_base)),
            1, v_fee, v_fee, f.hst_applies, case when f.hst_applies then public.calc_hst(v_fee, b.hst_bps) else 0 end, f.revenue_class, 'booking', p_by);
    perform app.booking_totals_shift(b.id, v_fee, case when f.hst_applies then public.calc_hst(v_fee, b.hst_bps) else 0 end, 'card_processing_fee');
  end if;
  perform set_config('app.partly_paid_edit', '', true);
  return case when v_want then v_fee else 0 end;
end $$;
revoke all on function app.booking_card_fee_sync(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function app.booking_card_fee_sync(uuid, uuid, boolean) to service_role;

create or replace function public.server_booking_card_fee_sync(p_booking uuid) returns bigint
language sql security definer set search_path = public, app, pg_temp as $$ select app.booking_card_fee_sync(p_booking, null) $$;
revoke all on function public.server_booking_card_fee_sync(uuid) from public, anon, authenticated;
grant execute on function public.server_booking_card_fee_sync(uuid) to service_role;

-- ================================================================ 3. what Sign and pay shows (website and app)
create or replace function app.renter_pay_choice_state(p_booking uuid, p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  li booking_line_items;
  v_card boolean := app.card_payments_on();
  v_why text;
  v_base bigint;
  v_fee bigint;
  v_open text;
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
  return jsonb_build_object(
    'choice', coalesce(b.renter_pay_choice, case when b.rental_pay_method = 'e_transfer' then 'e_transfer' when v_card then 'credit' else 'e_transfer' end),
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
revoke all on function app.renter_pay_choice_state(uuid, uuid) from public, anon, authenticated;
grant execute on function app.renter_pay_choice_state(uuid, uuid) to service_role;

create or replace function public.server_renter_pay_choice(p_booking uuid, p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.renter_pay_choice_state(p_booking, p_user) $$;
revoke all on function public.server_renter_pay_choice(uuid, uuid) from public, anon, authenticated;
grant execute on function public.server_renter_pay_choice(uuid, uuid) to service_role;

-- ================================================================ 4. the renter chooses
-- p: booking (id or number), method (credit | debit | e_transfer)
create or replace function app.renter_pay_choose(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_method text := lower(btrim(coalesce(p ->> 'method', '')));
  v_state jsonb;
  v_req jsonb;
  v_dep text;
  v_moved boolean;
  v_fee bigint;
begin
  if v_method not in ('credit', 'debit', 'e_transfer') then raise exception 'Choose credit card, debit card or e-Transfer' using errcode = '22023'; end if;
  select x.* into b from bookings x join renters r on r.id = x.renter_id
   where (x.id::text = coalesce(p ->> 'booking', '') or x.booking_number = upper(btrim(coalesce(p ->> 'booking', '')))) and r.user_id = p_user for update of x;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  v_state := app.renter_pay_choice_state(b.id, p_user);
  if not (v_state ->> 'may_choose')::boolean then raise exception '%', v_state ->> 'why' using errcode = '23514'; end if;
  if v_method = 'debit' and b.coverage_option = 2 then
    raise exception 'You chose the rental coverage on your credit card (option 2): pay with that credit card, or change how the car is covered' using errcode = '23514';
  end if;
  if v_method <> 'e_transfer' and not app.card_payments_on() then
    raise exception 'Card payments are paused for a short while: pay by e-Transfer' using errcode = '23514';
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
  return app.renter_pay_choice_state(b.id, p_user) || jsonb_build_object('ok', true, 'request', v_req);
end $$;
revoke all on function app.renter_pay_choose(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.renter_pay_choose(uuid, jsonb) to service_role;

create or replace function public.server_renter_pay_choose(p_user uuid, p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.renter_pay_choose(p_user, p) $$;
revoke all on function public.server_renter_pay_choose(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.server_renter_pay_choose(uuid, jsonb) to service_role;

-- ================================================================ 5. the cards taken: debit once chosen
create or replace function app.booking_card_ok(p_booking uuid, p_card jsonb) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(p_card ->> 'funding', '') = 'credit'
      or (not coalesce((select b.coverage_option = 2 from bookings b where b.id = p_booking), false)
          and ((app.settings()).card_types_accepted = 'any'
               or exists (select 1 from bookings b where b.id = p_booking and (b.debit_allowed_at is not null or b.renter_pay_choice = 'debit'))
               or (coalesce((select v.no_credit_card from bookings b join vehicles v on v.id = b.vehicle_id where b.id = p_booking), false)
                   and coalesce(p_card ->> 'funding', 'debit') in ('credit', 'debit', 'unknown'))))
$$;

-- ================================================================ 6. the choice follows the card (website and webhook)
alter function app.record_booking_payment(uuid, jsonb, bigint, integer, jsonb, text, uuid) rename to record_booking_payment_pre6715;
create function app.record_booking_payment(p_booking uuid, p_processor jsonb, p_amount_cents bigint, p_offer_version integer,
                                           p_card jsonb default null, p_event_id text default null, p_by uuid default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_funding text := lower(coalesce(p_card ->> 'funding', ''));
  v_fee bigint;
  v_paid_fee bigint;
  v_res jsonb;
begin
  select * into b from bookings where id = p_booking for update;
  if b.id is null or b.status <> 'pending_payment' or b.booking_type = 'owner' or coalesce(b.rental_pay_method, 'card') <> 'card'
     or b.coverage_option is not distinct from 2 or app.booking_any_paid(b.id) then
    return app.record_booking_payment_pre6715(p_booking, p_processor, p_amount_cents, p_offer_version, p_card, p_event_id, p_by);
  end if;
  -- an authorized card is never released over the choice: the choice follows the card
  if v_funding in ('debit', 'prepaid') and b.renter_pay_choice is distinct from 'debit' then
    update bookings set renter_pay_choice = 'debit', updated_at = now() where id = b.id;
  elsif v_funding = 'credit' and b.renter_pay_choice = 'debit' then
    select coalesce(sum(l.amount_cents + l.hst_cents), 0) into v_paid_fee from booking_line_items l
     where l.booking_id = b.id and l.charge_type = 'card_processing_fee' and l.stage = 'booking' and l.voided_at is null;
    update bookings set renter_pay_choice = 'credit', updated_at = now() where id = b.id;
  end if;
  v_res := app.record_booking_payment_pre6715(p_booking, p_processor, p_amount_cents, p_offer_version, p_card, p_event_id, p_by);
  if coalesce((v_res ->> 'ok')::boolean, false) then
    if v_funding in ('debit', 'prepaid') then
      -- the fee of the debit deposit, on the rental as an amount still owed (the card paid the amount it was shown)
      v_fee := app.booking_card_fee_sync(b.id, p_by, true);
    elsif coalesce(v_paid_fee, 0) > 0 then
      perform app.raise_task(p_type => 'card_fee_refund', p_title => 'Give back a debit card fee paid on a credit card',
        p_detail => format('%s chose Debit card, then paid with a credit card. The payment includes the debit card fee of %s (with HST), which a credit card does not pay. The booking is on Credit card now; give the fee back.',
                           b.booking_number, app.fmt_money(v_paid_fee)),
        p_booking => b.id, p_queue => 'finance', p_priority => 'normal', p_dedupe => 'card_fee_refund:' || b.id::text);
    end if;
  end if;
  return v_res;
end $$;
select pg_temp.copy_grants('app.record_booking_payment(uuid, jsonb, bigint, integer, jsonb, text, uuid)'::regprocedure,
                           'app.record_booking_payment_pre6715(uuid, jsonb, bigint, integer, jsonb, text, uuid)'::regprocedure);
revoke all on function app.record_booking_payment_pre6715(uuid, jsonb, bigint, integer, jsonb, text, uuid) from public, anon, authenticated;
grant execute on function app.record_booking_payment_pre6715(uuid, jsonb, bigint, integer, jsonb, text, uuid) to service_role;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description)
values ('card_fee_refund', 'finance', 'Give back a debit card fee paid on a credit card', 'normal', 'none', null,
        'The renter chose Debit card and then paid with a credit card, so the payment included the debit card fee. Give the fee back (Refunds on the Money tab).')
on conflict (task_type) do nothing;

-- ================================================================ 7. the payment facts name the choice (one card intent per choice)
alter function public.server_booking_payment_facts(uuid) rename to server_booking_payment_facts_pre6715;
alter function public.server_booking_payment_facts_pre6715(uuid) set schema app;
create function public.server_booking_payment_facts(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select f || jsonb_build_object('pay_choice', (select b.renter_pay_choice from bookings b where b.id = p_booking),
                                 'card_fee_cents', coalesce((select sum(l.amount_cents + l.hst_cents) from booking_line_items l where l.booking_id = p_booking
                                                              and l.charge_type = 'card_processing_fee' and l.stage = 'booking' and l.voided_at is null), 0))
    from (select app.server_booking_payment_facts_pre6715(p_booking) f) x
$$;
select pg_temp.copy_grants('public.server_booking_payment_facts(uuid)'::regprocedure, 'app.server_booking_payment_facts_pre6715(uuid)'::regprocedure);
revoke all on function app.server_booking_payment_facts_pre6715(uuid) from public, anon, authenticated;
grant execute on function app.server_booking_payment_facts_pre6715(uuid) to service_role;
