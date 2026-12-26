-- REQ-1446 (the owner, Dec 26): a deposit release, a refund or a payout goes by itself when every item on its checklist
-- passes. Anything that fails an item goes to a person with the item named. Plain code: nothing here reads an agent's
-- judgment, and a refund is sent only when the site itself worked the amount out. Ships in "report": it writes down what
-- it would have sent and sends nothing. An Admin with two-step sign-in turns it on; "off" stops it.

create table public.money_auto (
  id boolean primary key default true check (id),
  mode text not null default 'report' check (mode in ('off', 'report', 'on')),
  on_since timestamptz,
  set_by uuid references public.users(id),
  set_at timestamptz,
  renter_item_cap_cents bigint not null default 200000 check (renter_item_cap_cents between 0 and 1000000),
  renter_day_cap_cents bigint not null default 500000 check (renter_day_cap_cents between 0 and 5000000),
  payout_item_cap_cents bigint not null default 1000000 check (payout_item_cap_cents between 0 and 5000000),
  payout_day_cap_cents bigint not null default 2500000 check (payout_day_cap_cents between 0 and 10000000)
);
insert into public.money_auto default values;

-- every checklist run, one row when anything about it changed; never edited
create table public.money_auto_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  mode text not null,
  kind text not null check (kind in ('deposit', 'refund', 'payout')),
  item_id uuid not null,
  booking_id uuid references public.bookings(id) on delete cascade,
  amount_cents bigint not null,
  rail text not null,
  passed boolean not null,
  checks jsonb not null,
  outcome text not null
);
create index money_auto_log_item_idx on public.money_auto_log (kind, item_id, id desc);
create index money_auto_log_booking_id_idx on public.money_auto_log (booking_id);

-- one row for each thing ever sent: the unique key is what stops a second send
create table public.money_auto_sends (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('deposit', 'refund')),
  item_id uuid not null,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  amount_cents bigint not null check (amount_cents > 0),
  rail text not null check (rail in ('card_hold', 'card_refund', 'interac')),
  status text not null default 'claimed' check (status in ('claimed', 'sent', 'done', 'failed')),
  request_id text unique,
  transfer_id text,
  payment_id uuid references public.payments(id) on delete cascade,
  destination text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, item_id)
);
create index money_auto_sends_booking_id_idx on public.money_auto_sends (booking_id);
create index money_auto_sends_payment_id_idx on public.money_auto_sends (payment_id);

-- an Admin lets one item pass the two amount limits (every other item still has to pass)
create table public.money_auto_allow (
  id uuid not null default gen_random_uuid(),
  kind text not null check (kind in ('deposit', 'refund', 'payout')),
  item_id uuid not null,
  -- the amount that was allowed: a changed amount needs a new allowance
  amount_cents bigint not null,
  allowed_by uuid not null references public.users(id),
  reason text not null check (length(btrim(reason)) >= 10),
  at timestamptz not null default now(),
  primary key (kind, item_id)
);

alter table public.money_auto enable row level security;
alter table public.money_auto_log enable row level security;
alter table public.money_auto_sends enable row level security;
alter table public.money_auto_allow enable row level security;
revoke all on public.money_auto, public.money_auto_log, public.money_auto_sends, public.money_auto_allow from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['money_auto', 'money_auto_log', 'money_auto_sends', 'money_auto_allow'] loop
    execute format('create policy admin_all on public.%I for select to authenticated using (app.is_admin())', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create trigger audit_%s after insert or update or delete on public.%I for each row execute function app.audit_row()', t, t);
  end loop;
end $$;

create function app.money_auto_log_kept() returns trigger language plpgsql set search_path = public, app, pg_temp as $$
begin
  -- the booking's own deletion (a test record removed) takes its rows with it
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'The money checklist log is never changed' using errcode = '23514';
end $$;
create trigger money_auto_log_kept before update or delete on public.money_auto_log for each row execute function app.money_auto_log_kept();

insert into task_rules (task_type, queue, title, priority, auto_close, auto_close_note, admin_only)
values ('money_auto_held', 'admin', 'Money the checklist would not send', 'high', 'person', 'Closes itself when it passes or is no longer owed', 'money goes out');

-- ------------------------------------------------------------------ the parts of a checklist
create function app.mc(p_key text, p_label text, p_ok boolean, p_wait boolean default false) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select jsonb_build_object('k', p_key, 'label', p_label, 'ok', coalesce(p_ok, false), 'wait', p_wait) $$;

create function app.money_auto_failed(p_checks jsonb, p_waits boolean default true) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select string_agg(x ->> 'label', '; ' order by o) from jsonb_array_elements(p_checks) with ordinality t(x, o)
   where not (x ->> 'ok')::boolean and (p_waits or not (x ->> 'wait')::boolean) $$;

-- the same person: the first and the last word of the legal name are both in the name on the e-Transfer
create function app.money_auto_same_name(p_sender text, p_legal text) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$
  with s as (select regexp_split_to_array(btrim(regexp_replace(lower(coalesce(p_sender, '')), '[^[:alpha:]]+', ' ', 'g')), ' ') w),
       l as (select regexp_split_to_array(btrim(regexp_replace(lower(coalesce(p_legal, '')), '[^[:alpha:]]+', ' ', 'g')), ' ') w)
  select cardinality(l.w) >= 2 and l.w[1] = any (s.w) and l.w[cardinality(l.w)] = any (s.w) from s, l $$;

-- the money of this e-Transfer payment was seen in the bank, from a person of the renter's name
create function app.money_auto_bank_seen(p_payment uuid, p_legal text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from etransfer_receipts r
    where r.verified and app.money_auto_same_name(r.sender_name, p_legal)
      and (p_payment = any (r.recorded_payment_ids)
           or exists (select 1 from etransfer_reports x where x.id = r.report_id and x.status = 'confirmed' and p_payment = any (x.payment_ids)))) $$;

-- where an e-Transfer goes back: the renter's email, only if nobody changed it since the money came in
create function app.money_auto_interac_checks(p_renter uuid, p_booking uuid, p_since timestamptz) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_array(
    app.mc('email', 'The renter has an email address to receive the e-Transfer', coalesce(r.email, '') ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(r.email) <= 50),
    app.mc('email_same', 'The renter''s email has not changed since they paid', not exists (
      select 1 from audit_log a where a.entity_table = 'renters' and a.entity_id = r.id::text and a.at > p_since
        and a.before ? 'email' and nullif(lower(btrim(a.before ->> 'email')), '') is distinct from nullif(lower(btrim(a.after ->> 'email')), ''))),
    app.mc('phone', 'The renter has a phone number (its last 4 digits answer the security question)', length(regexp_replace(coalesce(r.mobile, ''), '\D', '', 'g')) >= 10))
    from renters r where r.id = p_renter $$;

-- Money already waiting when the switch goes on may have been sent by hand and never marked: it stays with a person, on
-- every rail that can pay twice (a card hold cannot: the processor releases it once). It has its own To do already, so this
-- raises none. In the trial nothing is sent, so it passes and says what will happen.
create function app.money_auto_new(p_asked timestamptz) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.mc('new_since_on', case when m.mode = 'on' then 'This came up after the checklist was switched on (older ones may already be sent by hand)'
      else 'Trial: what is already waiting when the checklist is switched on stays with a person' end,
    m.mode <> 'on' or coalesce(p_asked >= m.on_since, false), true)
    from money_auto m $$;

-- nothing was changed on this booking's money by an agent
create function app.money_auto_no_agent(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.mc('no_agent', 'No agent changed this booking''s price, dates, car or deposit', not exists (
    select 1 from booking_events e where e.booking_id = p_booking and e.actor_user_id is not null and app.api_key_is_agent(e.actor_user_id)
       and e.kind in ('adjusted', 'custom_price', 'promo_applied', 'promo_removed', 'extension', 'car_changed', 'booking_change', 'pushed_back',
                      'handover_time_corrected', 'deposit_waived'))) $$;

create function app.money_auto_nothing_owed(p_renter uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.mc('nothing_owed', 'The renter owes nothing on any booking', not exists (
    select 1 from bookings b where b.renter_id = p_renter and b.status::text <> 'cancelled' and app.booking_balance_open(b.id) > 0)) $$;

-- and this rental itself: what is owed for the booking stage is not in the balance above
create function app.money_auto_rental_paid(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  -- a cancelled booking owes what the cancellation terms say, which the refund's own amount check covers
  select app.mc('rental_paid', 'This rental is paid in full', b.status::text = 'cancelled' or app.booking_owed_cents(b.id) = 0) from bookings b where b.id = p_booking $$;

-- the amount limits (an Admin's allowance lifts the one-item limit and nothing else)
create function app.money_auto_limits(p_kind text, p_item uuid, p_amount bigint) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  m money_auto;
  v_item bigint; v_day bigint; v_used bigint;
  v_allowed boolean := exists (select 1 from money_auto_allow a where a.kind = p_kind and a.item_id = p_item and a.amount_cents >= p_amount);
begin
  select * into m from money_auto;
  if p_kind = 'payout' then
    v_item := m.payout_item_cap_cents; v_day := m.payout_day_cap_cents;
    -- a lost answer clears awx_claimed_at so it can be asked again: the log keeps the day the checklist asked
    select coalesce(sum(p.amount_cents), 0) into v_used from payouts p
     where p.id <> p_item and p.status not in ('failed', 'cancelled')
       and (app.local_date(p.awx_claimed_at) = app.today()
            or exists (select 1 from money_auto_log l where l.kind = 'payout' and l.item_id = p.id and l.outcome = 'claimed' and app.local_date(l.at) = app.today()));
  else
    v_item := m.renter_item_cap_cents; v_day := m.renter_day_cap_cents;
    select coalesce(sum(amount_cents), 0) into v_used from money_auto_sends
     where not (kind = p_kind and item_id = p_item) and status <> 'failed' and app.local_date(created_at) = app.today();
  end if;
  return jsonb_build_array(
    app.mc('item_limit', format('The amount is within the limit of %s for one', app.fmt_money(v_item)), v_allowed or p_amount <= v_item),
    app.mc('day_limit', format('The day stays within %s (%s sent so far)', app.fmt_money(v_day), app.fmt_money(v_used)), v_used + p_amount <= v_day, p_amount <= v_day));
end $$;

-- app.tolls_checked_until() (7830) is the last day 407 trips are known for. Until it exists, nothing passes.
create function app.money_auto_tolls_known(p_returned timestamptz) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_until date;
begin
  if p_returned is null or to_regprocedure('app.tolls_checked_until()') is null then return false; end if;
  execute 'select app.tolls_checked_until()' into v_until;
  return coalesce((p_returned at time zone 'America/Toronto')::date <= v_until, false);
end $$;

-- A city that can be searched (Toronto by RIN, and any place with a plate search) needs a recorded check after the
-- return. The others only mail a notice: they are clear when five business days have passed and none is on file for the
-- car and the rental dates. A "number_only" row (7842: the place can only be searched with a ticket number) is not a
-- search: that place is judged by the notice rule, like one with no row.
create function app.tickets_clear(p_booking uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((
    select b.checked_in_at is not null
       and jsonb_array_length(coalesce((app.settings()).deposit_review_ticket_places, '[]'::jsonb)) > 0
       and not exists (
         select 1 from jsonb_array_elements((app.settings()).deposit_review_ticket_places) pl
          where not exists (select 1 from deposit_review_ticket_checks c where c.booking_id = b.id and c.place_key = pl ->> 'key' and c.checked_at >= b.checked_in_at
                              and c.result <> 'number_only')
            and (pl ->> 'key' = 'toronto' or pl ->> 'lookup' = 'plate'
                 or case when b.checked_in_at is not null then app.today() < app.add_business_days((b.checked_in_at at time zone 'America/Toronto')::date, 5) else true end))
       and not exists (
         select 1 from toll_tickets t where t.kind <> 'toll_invoice' and t.status in ('logged', 'matched', 'disputed')
            and (t.booking_id = b.id or (t.vehicle_id = b.vehicle_id
                 and t.occurred_at between coalesce(b.handed_over_at, b.pickup_at) and b.checked_in_at)))
      from bookings b where b.id = p_booking), false) $$;

-- ------------------------------------------------------------------ deposit releases
create function app.money_auto_deposit_checks(p_booking uuid) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare
  b bookings; d deposits; r renters; 
  v jsonb := '[]'::jsonb;
  v_left bigint := 0;
  v_rail text := 'person';
  v_blockers jsonb;
  v_returned date;
  v_since timestamptz;
  v_pay uuid;
begin
  select * into b from bookings where id = p_booking;
  select * into d from deposits where booking_id = p_booking;
  if b.id is null or d.id is null then return null; end if;
  select * into r from renters where id = b.renter_id;
  v_left := d.amount_cents - d.applied_cents - d.released_cents;
  v_returned := app.local_date(b.checked_in_at);

  if d.method = 'card_hold' or d.method = 'charged' then
    -- a hold still waiting is released; money already taken (captured, or a hold kept as a charge) is refunded
    v_rail := case when d.method = 'card_hold' and d.status = 'held' and not d.held_as_charge then 'card_hold' else 'card_refund' end;
    v_pay := case when v_rail = 'card_hold' then d.hold_payment_id
      else (select p.id from payments p where p.booking_id = b.id and p.purpose = 'deposit' and p.kind in ('charge', 'capture') and p.status = 'succeeded' order by p.created_at desc limit 1) end;
  elsif d.method = 'offline' and d.paid_method = 'e_transfer' then
    v_rail := 'interac';
  end if;
  select min(p.processed_at) into v_since from payments p where p.booking_id = b.id and p.purpose = 'deposit' and p.method = 'e_transfer' and p.status = 'succeeded';

  -- what staff wrote by hand is read by a person: a part agreed to be kept, or money already sent and not recorded
  v := v || app.mc('no_note', 'Nothing is written on the booking about the deposit', coalesce(b.notes, '') !~* 'deposit')
    || app.mc('held', 'The deposit is held, whole, with nothing kept back', d.status in ('held', 'captured') and v_left > 0 and d.released_cents = 0 and d.held_back_cents = 0 and b.booking_type <> 'owner')
    || app.mc('not_test', 'Not a test booking', not (b.is_test or app.booking_is_test(b.id)))
    || app.mc('returned', 'The car is back', b.checked_in_at is not null and b.status::text not in ('on_rent', 'cancelled'), true)
    || app.mc('return_record', 'Staff recorded the return with the odometer, the fuel and photos', exists (
         select 1 from condition_reports c where c.booking_id = b.id and c.kind = 'return' and c.performed_by_role in ('field', 'staff', 'owner')
            and not c.details_pending and c.odometer_km is not null and c.fuel_pct is not null
            and exists (select 1 from condition_report_photos ph where ph.condition_report_id = c.id)), true)
    || app.mc('statement', 'The Check-out statement is issued', exists (select 1 from booking_statements s where s.booking_id = b.id and s.kind = 'check_in'), true)
    || app.mc('no_issue', 'No item of the deposit review is marked as a problem', not exists (
         select 1 from deposit_review_items i where i.booking_id = b.id and 'issue' in (i.fleet_result, i.finance_result)));

  -- open claims, incidents, new damage, damage words in messages, unbilled tolls and charges, card disputes, an
  -- e-Transfer not confirmed: the site's own list. The review's two signatures are replaced by the items below.
  v_blockers := coalesce((select jsonb_agg(x) from jsonb_array_elements(app.deposit_blockers(b.id)) x where x ->> 'kind' <> 'review'), '[]'::jsonb);
  v := v || app.mc('clear', coalesce('Nothing is open: ' || (select string_agg(x ->> 'label', '; ') from jsonb_array_elements(v_blockers) x), 'No claim, damage, unbilled charge or dispute is open'), jsonb_array_length(v_blockers) = 0)
    -- the owner, Dec 26: tickets are checked before any deposit goes back (app.tickets_clear)
    || app.mc('tickets', 'Toronto and every city with a plate search were checked after the return; for the others, no notice received by five business days', app.tickets_clear(b.id), true)
    || app.mc('not_moved', 'The deposit was not moved here from another rental', not exists (
         select 1 from audit_log al where al.action = 'deposit_move' and al.after ->> 'to' = b.id::text))
    || app.mc('damage', 'Damage was checked and marked fine on the deposit review', exists (
         select 1 from deposit_review_items i where i.booking_id = b.id and i.item = 'damage' and i.fleet_result = 'ok'), true)
    -- the owner, Dec 26: no deposit goes back until tickets and tolls have been checked
    || app.mc('tolls', 'The 407 trips are known up to the day the car came back', app.money_auto_tolls_known(b.checked_in_at), true)
    -- the owner, Dec 26: at least 4 or 5 business days so damage can be checked. Agreement 5.2 allows 7.
    || app.mc('five_days', format('Five business days have passed since the return (%s)', coalesce(to_char(case when v_returned is not null then app.add_business_days(v_returned, 5) end, 'Mon FMDD'), 'not back yet')),
         case when v_returned is not null then app.today() >= app.add_business_days(v_returned, 5) else false end, true)
    || app.money_auto_nothing_owed(b.renter_id)
    || app.money_auto_rental_paid(b.id)
    || app.money_auto_no_agent(b.id);

  -- money goes back the way it came: to the card that paid, never to another card or by e-Transfer instead
  v := v || app.mc('way_back', 'It goes back the way it was paid: to the card that paid, or by e-Transfer only if it came by e-Transfer', case
    when v_rail in ('card_hold', 'card_refund') then exists (select 1 from payments p where p.id = v_pay and p.method = 'card')
    when v_rail = 'interac' then v_since is not null and not exists (
      select 1 from payments p where p.booking_id = b.id and p.purpose = 'deposit' and p.method = 'card' and p.status = 'succeeded')
    else false end);
  if v_rail = 'interac' then
    v := v || app.mc('bank', 'The bank shows the e-Transfer came from the renter', v_since is not null and not exists (
           select 1 from payments p where p.booking_id = b.id and p.purpose = 'deposit' and p.method = 'e_transfer' and p.kind in ('charge', 'capture') and p.status = 'succeeded'
              and not app.money_auto_bank_seen(p.id, r.legal_name))
           and coalesce((select sum(p.amount_cents) from payments p where p.booking_id = b.id and p.purpose = 'deposit' and p.method = 'e_transfer' and p.kind in ('charge', 'capture') and p.status = 'succeeded'), 0) >= v_left)
      || app.money_auto_interac_checks(b.renter_id, b.id, coalesce(v_since, now()));
  else
    v := v || app.mc('processor', 'The money is on the card at Airwallex', v_rail <> 'person' and exists (
         select 1 from payments p join payment_processor_details pd on pd.payment_id = p.id
          where p.id = v_pay and pd.processor = 'airwallex' and pd.processor_payment_id is not null and p.status = case when v_rail = 'card_hold' then 'authorized' else 'succeeded' end));
  end if;
  if v_rail <> 'card_hold' then v := v || app.money_auto_new(b.checked_in_at); end if;
  v := v || app.money_auto_limits('deposit', b.id, greatest(v_left, 0))
    || app.mc('once', 'Never sent by the checklist before', not exists (select 1 from money_auto_sends s where s.kind = 'deposit' and s.item_id = b.id));
  return jsonb_build_object('kind', 'deposit', 'id', b.id, 'booking_id', b.id, 'amount_cents', greatest(v_left, 0), 'rail', v_rail, 'checks', v,
    'passed', app.money_auto_failed(v) is null);
end $$;

-- ------------------------------------------------------------------ refunds
create function app.money_auto_refund_checks(p_refund uuid) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare
  rf refunds; b bookings; r renters; pay payments; pd payment_processor_details;
  v jsonb := '[]'::jsonb;
  v_rail text := 'person';
  v_group bigint;
  v_cancel boolean;
  v_over bigint := 0;
  v_in bigint;
  v_out bigint;
begin
  select * into rf from refunds where id = p_refund;
  if rf.id is null then return null; end if;
  select * into b from bookings where id = rf.booking_id;
  select * into r from renters where id = b.renter_id;
  select * into pay from payments where id = rf.payment_id;
  -- no single payment named: a booking paid only by e-Transfer goes back by e-Transfer
  if pay.id is null and not exists (select 1 from payments p where p.booking_id = b.id and p.purpose <> 'deposit' and p.kind in ('charge', 'capture') and p.status = 'succeeded' and p.method <> 'e_transfer') then
    select * into pay from payments p where p.booking_id = b.id and p.purpose <> 'deposit' and p.kind in ('charge', 'capture') and p.status = 'succeeded' and p.method = 'e_transfer'
     order by p.amount_cents desc limit 1;
  end if;
  select * into pd from payment_processor_details where payment_id = pay.id;
  v_rail := case when pay.method = 'card' then 'card_refund' when pay.method = 'e_transfer' then 'interac' else 'person' end;

  -- the site's own amount: the cancellation table, or what the renter paid over the booking's price
  select rf.amount_cents + coalesce(sum(x.amount_cents), 0) into v_group from refunds x
   where x.id <> rf.id and x.status <> 'rejected' and (x.gift_split_of = rf.id or x.id = rf.gift_split_of or (rf.gift_split_of is not null and x.gift_split_of = rf.gift_split_of));
  v_cancel := rf.reason in ('cancellation', 'carmacars_cancelled', 'driver_not_verifiable')
    and exists (select 1 from booking_cancellations c where c.booking_id = b.id and c.refund_cents in (rf.amount_cents, v_group));
  if not v_cancel and b.status::text <> 'cancelled' then
    begin
      update refunds set status = 'rejected' where id = rf.id;   -- counted without this refund, then undone
      v_over := app.booking_paid_over(b.id);
      raise exception 'undo' using errcode = 'RB446';
    exception when sqlstate 'RB446' then null;
    end;
  end if;

  select coalesce(sum(amount_cents), 0) into v_in from payments where booking_id = b.id and purpose <> 'deposit' and kind in ('charge', 'capture') and status = 'succeeded';
  select coalesce(sum(amount_cents), 0) into v_out from refunds where booking_id = b.id and status <> 'rejected';

  v := v || app.mc('no_note', 'Nothing is written on the booking about a refund', coalesce(b.notes, '') !~* 'refund')
    || app.mc('waiting', 'The refund is still waiting to be sent', rf.status in ('pending_approval', 'approved') and rf.amount_cents > 0)
    || app.mc('not_test', 'Not a test booking', not (b.is_test or app.booking_is_test(b.id)))
    || app.mc('site_amount', 'The site worked the amount out itself (cancellation terms, or paid over the price)', v_cancel or v_over >= rf.amount_cents)
    || app.mc('once_asked', 'No other refund of the same amount is on the booking', not exists (
         select 1 from refunds x where x.booking_id = b.id and x.id <> rf.id and x.status <> 'rejected' and x.amount_cents = rf.amount_cents
            and x.gift_split_of is distinct from rf.id and rf.gift_split_of is distinct from x.id))
    || app.mc('within_paid', format('All refunds together (%s) are no more than what was paid (%s)', app.fmt_money(v_out), app.fmt_money(v_in)), v_out <= v_in)
    || app.mc('payment', 'The payment is on record as received', pay.id is not null and pay.status = 'succeeded' and pay.purpose <> 'deposit' and pay.dispute_status <> 'open'
         and rf.amount_cents <= pay.amount_cents - coalesce((select sum(x.amount_cents) from payments x where x.parent_payment_id = pay.id and x.kind = 'refund' and x.status in ('succeeded', 'pending')), 0))
    || app.mc('no_dispute', 'No card dispute, claim or incident is open on the booking',
         not exists (select 1 from disputes x where x.booking_id = b.id and x.status in ('open', 'evidence_submitted'))
         and not exists (select 1 from incidents i where i.booking_id = b.id and i.status in ('open', 'assessing', 'claim_open')))
    || app.money_auto_nothing_owed(b.renter_id)
    || app.money_auto_rental_paid(b.id)
    || app.money_auto_no_agent(b.id)
    || app.mc('settled', 'Asked for at least an hour ago', rf.created_at <= now() - interval '1 hour', true);

  if v_rail = 'interac' then
    v := v || app.mc('bank', 'The bank shows the e-Transfer came from the renter', app.money_auto_bank_seen(pay.id, r.legal_name))
      || app.money_auto_interac_checks(b.renter_id, b.id, coalesce(pay.processed_at, pay.created_at));
  else
    v := v || app.mc('processor', 'The payment was taken by card at Airwallex', v_rail = 'card_refund' and pd.processor = 'airwallex' and pd.processor_payment_id is not null);
  end if;
  v := v || app.money_auto_new(rf.created_at)
    || app.money_auto_limits('refund', rf.id, rf.amount_cents)
    || app.mc('once', 'Never sent by the checklist before', not exists (select 1 from money_auto_sends s where s.kind = 'refund' and s.item_id = rf.id));
  return jsonb_build_object('kind', 'refund', 'id', rf.id, 'booking_id', b.id, 'amount_cents', rf.amount_cents, 'rail', v_rail, 'payment_id', pay.id, 'checks', v,
    'passed', app.money_auto_failed(v) is null);
end $$;

-- ------------------------------------------------------------------ payouts
create function app.money_auto_payout_checks(p_payout uuid) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare
  r payouts; st owner_statements;
  v jsonb;
  v_why text;
  v_bank jsonb;
  v_verified uuid;
  v_made timestamptz;
begin
  select * into r from payouts where id = p_payout;
  if r.id is null then return null; end if;
  select * into st from owner_statements where id = r.owner_statement_id;
  v := jsonb_build_array(
    app.mc('waiting', 'The payout is waiting to be sent', r.status in ('draft', 'pending_approval', 'approved') and r.awx_transfer_id is null and r.currency = 'CAD' and r.amount_cents > 0),
    app.mc('one_admin', 'One approval is enough for it', not r.requires_both_principals),
    -- an old one may already have been paid from the bank and never marked: a person looks at it
    app.mc('recent', 'Made in the last 45 days', r.created_at >= now() - interval '45 days'),
    app.mc('sources', 'It says what it pays for, and the amounts add up', exists (select 1 from payout_sources s where s.payout_id = r.id and s.released_at is null)
      and r.amount_cents = (select sum(s.amount_cents) from payout_sources s where s.payout_id = r.id and s.released_at is null)),
    app.mc('not_twice', 'No other payout pays for the same thing', not exists (select 1 from app.payout_same_source(r))),
    app.mc('payee', 'The payee is the one the statement, pay line or commission names', not app.payout_payee_differs(r)),
    app.mc('not_test', 'Not a test account', case r.payee_type when 'owner' then not coalesce((select o.is_test from owners o where o.id = r.owner_id), false)
      when 'field_staff' then not app.staff_is_test(r.staff_user_id) else true end),
    app.mc('bank', 'A bank account that can be paid is on file', app.payout_bank(r) is not null));
  -- an account changed from a login must not be paid by itself: a person has verified it, and it is not newer than the payout
  v_bank := app.payout_bank(r);
  -- verified_at alone is not enough: an owner's own entry sets it with nobody named (REQ-1061)
  select case when a.verified_at is not null then a.verified_by end, a.created_at into v_verified, v_made from (
      select id, verified_at, verified_by, created_at from owner_payout_accounts union all
      select id, verified_at, verified_by, created_at from staff_payout_accounts union all
      select id, verified_at, verified_by, created_at from referral_partner_payout_accounts) a
   where a.id = (v_bank ->> 'id')::uuid;
  v := v || app.mc('bank_verified', 'A person verified the bank account', v_verified is not null)
    || app.mc('bank_older', 'The bank account was on file when the payout was made', coalesce(v_made <= r.created_at, false))
    || app.money_auto_new(r.created_at);
  if r.owner_statement_id is not null then
    v_why := coalesce(case when st.status not in ('approved', 'paid') then format('statement %s is %s', st.statement_number, st.status) end,
                      app.statement_paid_twice(st.id), app.owner_statement_problem(st.id));
    v := v || app.mc('statement', coalesce('The statement checks out: ' || v_why, 'The statement checks out'), v_why is null);
  end if;
  if r.payee_type = 'owner' then
    v := v || app.mc('owner_ready', 'The owner has nothing left to do before being paid', cardinality(app.owner_payout_blockers(r.owner_id)) = 0);
  elsif r.payee_type = 'field_staff' then
    v_why := coalesce((select app.pay_line_problem(l) from field_pay_lines l where l.id = r.field_pay_line_id), app.academy_hours_held(r.staff_user_id));
    v := v || app.mc('pay_line', coalesce('The pay line checks out: ' || v_why, 'The pay line checks out'), v_why is null);
  end if;
  v := v || app.money_auto_limits('payout', r.id, r.amount_cents)
    || app.mc('due', 'It is due', r.scheduled_for <= app.today(), true);
  return jsonb_build_object('kind', 'payout', 'id', r.id, 'booking_id', null, 'amount_cents', r.amount_cents, 'rail', 'payout', 'checks', v,
    'passed', app.money_auto_failed(v) is null);
end $$;

-- ------------------------------------------------------------------ the log and the To do of a held item
create function app.money_auto_record(p_eval jsonb, p_outcome text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare last money_auto_log;
begin
  select * into last from money_auto_log where kind = p_eval ->> 'kind' and item_id = (p_eval ->> 'id')::uuid order by id desc limit 1;
  if last.id is not null and last.outcome = p_outcome and last.passed = (p_eval ->> 'passed')::boolean
     -- the running day total in a label is not a change
     and (select jsonb_agg(x - 'label') from jsonb_array_elements(last.checks) x) = (select jsonb_agg(x - 'label') from jsonb_array_elements(p_eval -> 'checks') x) then
    return;
  end if;
  insert into money_auto_log (mode, kind, item_id, booking_id, amount_cents, rail, passed, checks, outcome)
  select m.mode, p_eval ->> 'kind', (p_eval ->> 'id')::uuid, (p_eval ->> 'booking_id')::uuid, (p_eval ->> 'amount_cents')::bigint, p_eval ->> 'rail',
         (p_eval ->> 'passed')::boolean, p_eval -> 'checks', p_outcome from money_auto m;
end $$;

create function app.money_auto_todo(p_eval jsonb, p_why text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_key text := format('money_auto_held:%s:%s', p_eval ->> 'kind', p_eval ->> 'id');
  v_what text := case p_eval ->> 'kind' when 'deposit' then 'Deposit release' when 'refund' then 'Refund' else 'Payout' end;
  v_b bookings;
begin
  if p_why is null then
    update tasks set status = 'done', completed_at = now(), completion_note = 'No longer held by the checklist' where dedupe_key = v_key and status in ('open', 'in_progress', 'waiting');
    return;
  end if;
  select * into v_b from bookings where id = (p_eval ->> 'booking_id')::uuid;
  update tasks set detail = p_why where dedupe_key = v_key and status in ('open', 'in_progress', 'waiting');
  if found then return; end if;
  perform app.raise_task(p_type => 'money_auto_held',
    p_title => format('%s of %s%s was not sent by itself', v_what, app.fmt_money((p_eval ->> 'amount_cents')::bigint), coalesce(' for ' || v_b.booking_number, '')),
    p_detail => p_why, p_booking => v_b.id, p_renter => v_b.renter_id, p_dedupe => v_key);
end $$;

create function app.money_auto_eval(p_kind text, p_item uuid) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
begin
  return case p_kind when 'deposit' then app.money_auto_deposit_checks(p_item) when 'refund' then app.money_auto_refund_checks(p_item) when 'payout' then app.money_auto_payout_checks(p_item) end;
end $$;

create function app.money_auto_candidates() returns table (kind text, item_id uuid)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select 'refund', r.id from refunds r
   where r.status in ('pending_approval', 'approved') and r.amount_cents > 0
     and not exists (select 1 from payments p where p.id = r.payment_id and p.method = 'gift_card')
     and not exists (select 1 from money_auto_sends s where s.kind = 'refund' and s.item_id = r.id)
  union all
  select 'deposit', d.booking_id from deposits d join bookings b on b.id = d.booking_id
   where d.status in ('held', 'captured') and b.checked_in_at is not null and d.amount_cents - d.applied_cents - d.released_cents > 0
     and not exists (select 1 from money_auto_sends s where s.kind = 'deposit' and s.item_id = d.booking_id)
  union all
  select 'payout', p.id from payouts p where p.status in ('draft', 'pending_approval', 'approved') and p.call_approved_at is null and p.awx_request_id is null
$$;

-- A payout the checklist approved and never asked Airwallex for does not go when the switch is off, or was turned on again
-- since: it may have been paid from the bank in between.
create function app.money_auto_approval_lapsed(p_payout uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select p.awx_request_id is null and a.at is not null and (m.mode <> 'on' or a.at < m.on_since)
    from payouts p, money_auto m,
         lateral (select max(l.at) at from money_auto_log l where l.kind = 'payout' and l.item_id = p.id and l.outcome = 'approved') a
   where p.id = p_payout), false) $$;

-- ------------------------------------------------------------------ the job
-- every candidate checked and written down; what passed is returned for the server to confirm at the processor
create function public.server_money_auto_plan() returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare
  m money_auto; c record; e jsonb;
  v_pass jsonb := '[]'::jsonb;
  v_why text;
begin
  -- a send with no answer after three days goes to a person, whatever the switch says
  for c in select s.kind, s.item_id, s.booking_id, s.amount_cents, s.rail from money_auto_sends s
            where s.status in ('claimed', 'sent') and s.created_at < now() - interval '3 days' loop
    perform app.money_auto_todo(jsonb_build_object('kind', c.kind, 'id', c.item_id, 'booking_id', c.booking_id, 'amount_cents', c.amount_cents),
      'Failed: sent three days ago with no answer. Check Airwallex before sending it another way.');
  end loop;
  -- a card release is finished by the payment itself: the deposits job tries it up to five times, and only the end of that
  -- hands it to a person (sending it another way in between would pay twice)
  for c in select s.id, s.booking_id, s.created_at from money_auto_sends s where s.kind = 'deposit' and s.rail <> 'interac' and s.status = 'claimed' loop
    if exists (select 1 from payments p where p.booking_id = c.booking_id and p.server_action in ('release_hold', 'refund_deposit') and p.status = 'pending' and p.server_attempts < 5) then
      continue;
    end if;
    perform public.server_money_auto_result(c.id, case when exists (select 1 from payments p where p.booking_id = c.booking_id
          and p.server_action in ('release_hold', 'refund_deposit') and p.status in ('failed', 'cancelled') and p.created_at >= c.created_at)
        then jsonb_build_object('status', 'failed', 'error', 'the card refused it') else jsonb_build_object('status', 'done') end);
  end loop;
  select * into m from money_auto;
  if m.mode = 'on' then
    for c in select p.id, p.amount_cents from payouts p where p.status = 'approved' and p.awx_request_id is null and p.amount_cents > m.payout_item_cap_cents
        and not exists (select 1 from money_auto_allow a where a.kind = 'payout' and a.item_id = p.id and a.amount_cents >= p.amount_cents) loop
      e := jsonb_build_object('kind', 'payout', 'id', c.id, 'booking_id', null, 'amount_cents', c.amount_cents, 'rail', 'payout', 'passed', false,
        'checks', app.money_auto_limits('payout', c.id, c.amount_cents));
      perform app.money_auto_record(e, 'held');
      perform app.money_auto_todo(e, 'Failed: over the one-payout limit. Allow it under Automatic releases, or pay it by hand.');
    end loop;
  end if;
  if m.mode = 'off' then return jsonb_build_object('mode', 'off', 'items', v_pass); end if;
  -- at most 100 a run, so the job stays inside its time limit; the order changes each quarter hour, so all get their turn
  for c in select * from app.money_auto_candidates() x
            order by hashtext(x.item_id::text || (floor(extract(epoch from now()) / 900))::text) limit 100 loop
    begin
      e := app.money_auto_eval(c.kind, c.item_id);
      if e is null then continue; end if;
      if (e ->> 'passed')::boolean then
        -- recorded after the outside check, by server_money_auto_report or the claim
        v_pass := v_pass || jsonb_build_array(e - 'checks' || jsonb_build_object('destination', case when e ->> 'rail' <> 'interac' then null else
            (select r.email from renters r join bookings b on b.renter_id = r.id where b.id = (e ->> 'booking_id')::uuid) end,
          'intent_id', (select pd.processor_payment_id from payment_processor_details pd where pd.payment_id = coalesce((e ->> 'payment_id')::uuid,
            (select d.hold_payment_id from deposits d where d.booking_id = (e ->> 'booking_id')::uuid and e ->> 'kind' = 'deposit'))),
          -- what the site knows was already refunded on that card payment: Airwallex must not show more
          'refunded_cents', (select coalesce(sum(x.amount_cents), 0) from payments x where x.kind = 'refund' and x.status in ('succeeded', 'pending')
             and x.parent_payment_id = (e ->> 'payment_id')::uuid), 'on_record', true));
      else
        perform app.money_auto_record(e, 'held');
        -- a To do only when something will not fix itself by waiting
        v_why := app.money_auto_failed(e -> 'checks', false);
        if m.mode = 'on' then perform app.money_auto_todo(e, case when v_why is not null then 'Failed: ' || v_why end); end if;
      end if;
    exception when others then
      raise warning 'money checklist % %: %', c.kind, c.item_id, sqlerrm;
    end;
  end loop;
  return jsonb_build_object('mode', m.mode, 'items', v_pass);
end $$;

-- the outside check (the processor, the wallet) of a passed item: written down in "report"
create function public.server_money_auto_report(p_kind text, p_item uuid, p_ok boolean, p_detail text) returns void
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare e jsonb := app.money_auto_eval(p_kind, p_item);
begin
  if e is null then return; end if;
  e := jsonb_set(e, '{checks}', (e -> 'checks') || app.mc('outside', coalesce(p_detail, 'Confirmed with Airwallex'), p_ok));
  e := jsonb_set(e, '{passed}', to_jsonb(app.money_auto_failed(e -> 'checks') is null));
  perform app.money_auto_record(e, case when (e ->> 'passed')::boolean then 'would_send' else 'held' end);
  if not p_ok and (select mode from money_auto) = 'on' then perform app.money_auto_todo(e, 'Failed: ' || app.money_auto_failed(e -> 'checks')); end if;
end $$;

-- the send: checked again under one lock, written down, then the database step is made
create function public.server_money_auto_claim(p_kind text, p_item uuid) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare
  m money_auto; e jsonb; s money_auto_sends; rf refunds; b bookings; r renters;
  v_amount bigint; v_rail text; v_out jsonb; v_pay uuid;
begin
  perform pg_advisory_xact_lock(hashtext('money_auto'));
  select * into m from money_auto for update;
  if m.mode <> 'on' then return jsonb_build_object('ok', false, 'reason', 'The checklist is not switched on'); end if;
  if not app.user_is_admin(m.set_by) then return jsonb_build_object('ok', false, 'reason', 'The Admin who switched it on is not an Admin any more: switch it on again'); end if;

  if p_kind = 'payout' then
    perform 1 from payouts where id = p_item for update;
  elsif p_kind = 'refund' then
    perform 1 from refunds where id = p_item for update;
  else
    perform 1 from deposits where booking_id = p_item for update;
  end if;
  e := app.money_auto_eval(p_kind, p_item);
  if e is null then return jsonb_build_object('ok', false, 'reason', 'Not found'); end if;
  if not (e ->> 'passed')::boolean then
    perform app.money_auto_record(e, 'held');
    return jsonb_build_object('ok', false, 'reason', app.money_auto_failed(e -> 'checks'));
  end if;
  v_amount := (e ->> 'amount_cents')::bigint;
  v_rail := e ->> 'rail';
  select * into b from bookings where id = (e ->> 'booking_id')::uuid;
  select * into r from renters where id = b.renter_id;

  -- one booking's money at a time: a failure inside undoes the whole step and holds the item
  begin
    if p_kind = 'payout' then
      -- approved in the switching Admin's name; the payouts job sends it (its own checks run again there)
      perform set_config('app.payout_any_day', 'on', true);
      perform app.payout_approve_in_call(m.set_by, p_item, app.payout_call_deck(now()));
      perform set_config('app.payout_any_day', '', true);
      perform app.money_auto_record(e, 'approved');
      perform app.money_auto_todo(e, null);
      return jsonb_build_object('ok', true, 'rail', 'payout');
    end if;

    insert into money_auto_sends (kind, item_id, booking_id, amount_cents, rail, destination)
    values (p_kind, p_item, b.id, v_amount, v_rail, case when v_rail = 'interac' then r.email end) returning * into s;
    if v_rail = 'interac' then
      update money_auto_sends set request_id = 'cc_mauto_' || replace(s.id::text, '-', '') where id = s.id returning * into s;
    end if;

    if p_kind = 'refund' then
      select * into rf from refunds where id = p_item;
      if rf.status = 'pending_approval' then
        update refunds set status = 'approved', approved_by = m.set_by, approved_at = now() where id = rf.id;
      end if;
      update refunds set status = 'processing', note = concat_ws(' | ', note, 'Sent by the checklist') where id = rf.id and v_rail = 'interac';
      update money_auto_sends set payment_id = (e ->> 'payment_id')::uuid where id = s.id;
      if v_rail = 'interac' then
        update tasks set status = 'in_progress', title = title || ' (being sent by itself: do not send it by hand)'
         where related_table = 'refunds' and related_id = rf.id and status = 'open';
      end if;
      v_out := '{}'::jsonb;
    else
      perform set_config('app.money_auto_deposit', b.id::text, true);
      v_out := app.settle_deposit(b.id, m.set_by, jsonb_build_object('hold_back_cents', 0), now());
      perform set_config('app.money_auto_deposit', '', true);
      if coalesce((v_out ->> 'released_cents')::bigint, 0) <> v_amount then
        raise exception 'The settlement would release %, not %', app.fmt_money(coalesce((v_out ->> 'released_cents')::bigint, 0)), app.fmt_money(v_amount) using errcode = '23514';
      end if;
      if v_rail = 'interac' then
        select id into v_pay from payments where booking_id = b.id and purpose = 'deposit' and kind = 'refund' and method = 'e_transfer' and status = 'pending' and amount_cents = v_amount
         order by created_at desc limit 1;
        if v_pay is null then raise exception 'The settlement made no e-Transfer to send back' using errcode = '23514'; end if;
        update money_auto_sends set payment_id = v_pay where id = s.id;
        update tasks set status = 'in_progress', title = title || ' (being sent by itself: do not send it by hand)'
         where related_table = 'payments' and related_id = v_pay and status = 'open';
      elsif jsonb_array_length(coalesce(v_out -> 'server_actions', '[]'::jsonb)) = 0 then
        raise exception 'The settlement made no card step' using errcode = '23514';
      end if;
    end if;
  exception when others then
    perform set_config('app.payout_any_day', '', true);
    perform set_config('app.money_auto_deposit', '', true);
    e := jsonb_set(jsonb_set(e, '{checks}', (e -> 'checks') || app.mc('site', 'The site accepts it: ' || sqlerrm, false)), '{passed}', 'false');
    perform app.money_auto_record(e, 'held');
    perform app.money_auto_todo(e, 'Failed: ' || app.money_auto_failed(e -> 'checks'));
    return jsonb_build_object('ok', false, 'reason', sqlerrm);
  end;

  perform app.money_auto_record(e, 'claimed');
  perform app.money_auto_todo(e, null);
  if b.id is not null then
    perform app.log_booking_event(b.id, 'adjusted', null, null, null,
      format('%s of %s passed every checklist item and is being sent', case when p_kind = 'refund' then 'A refund' else 'The deposit' end, app.fmt_money(v_amount)),
      m.set_by, 'system', jsonb_build_object('money_auto_send', s.id));
  end if;
  return jsonb_build_object('ok', true, 'send_id', s.id, 'rail', v_rail, 'kind', p_kind, 'item_id', p_item, 'booking_id', b.id, 'booking_number', b.booking_number,
    'amount_cents', v_amount, 'request_id', s.request_id, 'destination', s.destination, 'name', r.legal_name,
    'answer', regexp_replace(b.booking_number, '[^A-Za-z0-9]', '', 'g') || right(regexp_replace(coalesce(r.mobile, ''), '\D', '', 'g'), 4),
    'address', jsonb_build_object('street', r.address_line1, 'city', r.city, 'province', r.province, 'postal_code', r.postal_code),
    'actor', m.set_by, 'server_actions', coalesce(v_out -> 'server_actions', '[]'::jsonb));
end $$;

-- the card refund's two halves, in the switching Admin's name (the same functions as the button)
create function public.server_money_auto_refund_step(p_send uuid, p_step text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare s money_auto_sends; m money_auto;
begin
  select * into m from money_auto;
  select * into s from money_auto_sends where id = p_send and kind = 'refund' and rail = 'card_refund' and status = 'claimed';
  if s.id is null then raise exception 'No card refund is waiting under this send' using errcode = 'P0002'; end if;
  if p_step = 'begin' then return app.refund_issue_begin(m.set_by, s.item_id); end if;
  return app.refund_issue_finish(m.set_by, s.item_id, p);
end $$;

-- what happened: sent (on its way), done (the money arrived) or failed (a person takes it from here)
create function public.server_money_auto_result(p_send uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare
  s money_auto_sends; m money_auto; pay payments; rf refunds; v_new uuid;
  v_status text := p ->> 'status';
  e jsonb;
begin
  select * into m from money_auto;
  select * into s from money_auto_sends where id = p_send for update;
  -- an e-Transfer can come back after it arrived: that one change is still heard
  if s.id is null or s.status = 'failed' or (s.status = 'done' and v_status <> 'failed') then return jsonb_build_object('ok', false); end if;
  if s.status = 'done' then
    update money_auto_sends set status = 'failed', error = left(p ->> 'error', 500), updated_at = now() where id = s.id;
    e := jsonb_build_object('kind', s.kind, 'id', s.item_id, 'booking_id', s.booking_id, 'amount_cents', s.amount_cents, 'rail', s.rail, 'passed', false,
      'checks', jsonb_build_array(app.mc('send', 'The e-Transfer came back after it was recorded', false)));
    perform app.money_auto_record(e, 'failed');
    perform app.money_auto_todo(e, 'Failed: the e-Transfer came back after it was recorded as sent. The renter does not have the money: check Airwallex and send it again by hand.');
    return jsonb_build_object('ok', true);
  end if;
  if v_status not in ('claimed', 'sent', 'done', 'failed') then raise exception 'Unknown result' using errcode = '22023'; end if;
  update money_auto_sends set status = v_status, transfer_id = coalesce(transfer_id, p ->> 'transfer_id'), error = left(p ->> 'error', 500), updated_at = now() where id = s.id;
  e := jsonb_build_object('kind', s.kind, 'id', s.item_id, 'booking_id', s.booking_id, 'amount_cents', s.amount_cents, 'rail', s.rail, 'passed', v_status <> 'failed',
    'checks', jsonb_build_array(app.mc('send', coalesce('Sent: ' || nullif(p ->> 'error', ''), 'Sent'), v_status <> 'failed')));

  if v_status = 'done' and s.rail = 'interac' then
    if s.kind = 'deposit' then
      select * into pay from payments where id = s.payment_id for update;
      if pay.status = 'succeeded' then
        perform app.money_auto_record(e, 'done');
        perform app.money_auto_todo(e || '{"passed": false}'::jsonb, 'Failed: this deposit was recorded as sent by hand while the checklist was sending it. It may have been paid twice: check Airwallex and the bank.');
        return jsonb_build_object('ok', true);
      end if;
      perform app.deposit_return_offline(m.set_by, jsonb_build_object('payment', s.payment_id, 'reference', coalesce(s.transfer_id, p ->> 'transfer_id'), 'note', 'Sent by the checklist through Airwallex'));
    else
      select * into rf from refunds where id = s.item_id for update;
      select * into pay from payments where id = s.payment_id;
      if rf.status = 'paid' then
        perform app.money_auto_record(e, 'done');
        perform app.money_auto_todo(e || '{"passed": false}'::jsonb, 'Failed: this refund was recorded as paid by hand while the checklist was sending it. It may have been paid twice: check Airwallex and the bank.');
        return jsonb_build_object('ok', true);
      end if;
      insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, parent_payment_id, processed_at, created_by)
      values (rf.booking_id, pay.renter_id, pay.purpose, 'refund', 'e_transfer', rf.amount_cents, 'succeeded', pay.id, now(), m.set_by) returning id into v_new;
      insert into payment_processor_details (payment_id, processor, processor_payment_id, raw)
      values (v_new, 'offline', 'e_transfer:' || coalesce(s.transfer_id, p ->> 'transfer_id'), jsonb_build_object('sent_by', 'checklist', 'airwallex_transfer', coalesce(s.transfer_id, p ->> 'transfer_id')));
      update refunds set status = 'paid', paid_at = now(), refund_payment_id = v_new where id = rf.id;
    end if;
  elsif v_status = 'failed' then
    if s.kind = 'refund' then
      update refunds set status = 'failed', note = concat_ws(' | ', note, 'Not sent: ' || coalesce(p ->> 'error', 'refused')) where id = s.item_id and status = 'processing';
      update tasks set status = 'open', title = replace(title, ' (being sent by itself: do not send it by hand)', '')
       where related_table = 'refunds' and related_id = s.item_id and status = 'in_progress';
    else
      update tasks set status = 'open', title = replace(title, ' (being sent by itself: do not send it by hand)', '')
       where related_table = 'payments' and related_id = s.payment_id and status = 'in_progress';
    end if;
    perform app.money_auto_todo(e, 'Failed: ' || coalesce(p ->> 'error', 'the send was refused') || '. Check Airwallex before sending it another way.');
  end if;
  if v_status in ('done', 'failed') then perform app.money_auto_record(e, v_status); end if;
  return jsonb_build_object('ok', true);
end $$;

-- transfers still on their way (or claimed and never answered: the request id finds them), and card steps claimed
-- half an hour ago that never answered: a person checks those
create function public.server_money_auto_open() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('send_id', id, 'rail', rail, 'request_id', request_id, 'transfer_id', transfer_id, 'status', status,
           'stale', created_at < now() - interval '30 minutes') order by created_at), '[]'::jsonb)
    from money_auto_sends where (rail = 'interac' and (status in ('claimed', 'sent') or (status = 'done' and updated_at > now() - interval '10 days')))
      or (kind = 'refund' and rail = 'card_refund' and status = 'claimed' and created_at < now() - interval '30 minutes') $$;

-- ------------------------------------------------------------------ the Admin's screen
create function public.server_money_auto_view(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare m money_auto;
begin
  perform app.assert_admin(p_by);
  select * into m from money_auto;
  return jsonb_build_object('mode', m.mode, 'on_since', m.on_since, 'set_by', (select full_name from users where id = m.set_by), 'set_at', m.set_at,
    'renter_item_cap_cents', m.renter_item_cap_cents, 'renter_day_cap_cents', m.renter_day_cap_cents,
    'payout_item_cap_cents', m.payout_item_cap_cents, 'payout_day_cap_cents', m.payout_day_cap_cents,
    'items', coalesce((select jsonb_agg(jsonb_build_object('kind', l.kind, 'id', l.item_id, 'at', l.at, 'amount_cents', l.amount_cents, 'rail', l.rail,
        'passed', l.passed, 'outcome', l.outcome, 'checks', l.checks,
        'booking_number', (select booking_number from bookings b where b.id = l.booking_id),
        'payee', (select app.payout_payee(p) ->> 'name' from payouts p where p.id = l.item_id and l.kind = 'payout'))
        order by l.passed desc, l.kind, l.at desc)
      from (select distinct on (kind, item_id) * from money_auto_log order by kind, item_id, id desc) l
     -- what is still open, and what went in the last week
     where exists (select 1 from app.money_auto_candidates() c where c.kind = l.kind and c.item_id = l.item_id) or l.at > now() - interval '7 days'), '[]'::jsonb));
end $$;

create function public.server_money_auto_set(p_by uuid, p_aal text, p_mode text) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare m money_auto;
begin
  perform app.assert_admin(p_by);
  perform app.door_begin(p_by, p_aal);
  if app.api_key_is_agent(p_by) then raise exception 'An agent never changes this switch' using errcode = '42501'; end if;
  if p_mode not in ('off', 'report', 'on') then raise exception 'Off, report or on' using errcode = '22023'; end if;
  -- stopping it needs no second step; starting it does
  if p_mode = 'on' and p_aal is distinct from 'aal2' then raise exception 'Sign in with two-step sign-in first' using errcode = '42501'; end if;
  select * into m from money_auto for update;
  update money_auto set mode = p_mode, set_by = p_by, set_at = now(),
         on_since = case when p_mode <> 'on' then null when m.mode = 'on' then m.on_since else now() end
   where id;
  -- what was approved before an off goes to a person, by name
  if p_mode = 'on' then
    perform app.money_auto_todo(jsonb_build_object('kind', 'payout', 'id', p.id, 'booking_id', null, 'amount_cents', p.amount_cents),
        'Failed: the checklist approved this payout before it was switched off. Check the bank, then pay it by hand.')
      from payouts p where p.status = 'approved' and app.money_auto_approval_lapsed(p.id);
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'money_auto_switch', 'money_auto', null, jsonb_build_object('mode', m.mode), jsonb_build_object('mode', p_mode, 'req', 'REQ-1446'));
  return jsonb_build_object('mode', p_mode);
end $$;

create function public.server_money_auto_allow(p_by uuid, p_aal text, p_kind text, p_item uuid, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_by);
  perform app.door_begin(p_by, p_aal);
  if app.api_key_is_agent(p_by) then raise exception 'An agent never lifts a limit' using errcode = '42501'; end if;
  if p_aal is distinct from 'aal2' then raise exception 'Sign in with two-step sign-in first' using errcode = '42501'; end if;
  insert into money_auto_allow (kind, item_id, amount_cents, allowed_by, reason)
  values (p_kind, p_item, (app.money_auto_eval(p_kind, p_item) ->> 'amount_cents')::bigint, p_by, btrim(p_reason))
  on conflict (kind, item_id) do update set amount_cents = excluded.amount_cents, allowed_by = excluded.allowed_by, reason = excluded.reason, at = now();
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'money_auto_allow', 'money_auto_allow', p_item::text, jsonb_build_object('kind', p_kind, 'reason', btrim(p_reason)));
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------------ nobody records by hand what is on its way
create function app.money_auto_on_its_way() returns trigger language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if exists (select 1 from money_auto_sends s where s.status in ('claimed', 'sent') and s.rail = 'interac'
       and case tg_table_name when 'refunds' then s.kind = 'refund' and s.item_id = new.id else s.kind = 'deposit' and s.payment_id = new.id end) then
    raise exception 'The checklist is sending this e-Transfer now: do not send or record it by hand' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger money_auto_refund_on_its_way before update of status on public.refunds
  for each row when (new.status = 'paid' and old.status is distinct from new.status) execute function app.money_auto_on_its_way();
create trigger money_auto_deposit_on_its_way before update of status on public.payments
  for each row when (new.status = 'succeeded' and old.status is distinct from new.status and new.purpose = 'deposit' and new.kind = 'refund')
  execute function app.money_auto_on_its_way();

-- ------------------------------------------------------------------ the settlement takes the checklist's word for the review
alter function app.deposit_blockers(uuid) rename to deposit_blockers_pre7846;
create function app.deposit_blockers(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when coalesce(current_setting('app.money_auto_deposit', true), '') = p_booking::text
    then coalesce((select jsonb_agg(x) from jsonb_array_elements(app.deposit_blockers_pre7846(p_booking)) x where x ->> 'kind' <> 'review'), '[]'::jsonb)
    else app.deposit_blockers_pre7846(p_booking) end $$;

-- ------------------------------------------------------------------ every automatic payout keeps the two limits
alter function app.server_payout_claim(uuid) rename to server_payout_claim_pre7846;
create function app.server_payout_claim(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r payouts; v jsonb; e jsonb; v_why text;
begin
  if app.money_auto_approval_lapsed(p_id) then
    return jsonb_build_object('ok', false, 'reason', 'The checklist approved it and was switched off since: pay it by hand');
  end if;
  if (select mode from money_auto) = 'on' then
    perform pg_advisory_xact_lock(hashtext('money_auto'));
    select * into r from payouts where id = p_id;
    -- a retry of a transfer already asked for is only looked up: never stopped here
    if r.id is not null and r.awx_request_id is null then
      v := app.money_auto_limits('payout', r.id, r.amount_cents);
      v_why := app.money_auto_failed(v);
      if v_why is not null then
        e := jsonb_build_object('kind', 'payout', 'id', r.id, 'booking_id', null, 'amount_cents', r.amount_cents, 'rail', 'payout', 'passed', false, 'checks', v);
        perform app.money_auto_record(e, 'held');
        -- the day limit waits for tomorrow by itself; the one-payout limit needs an Admin
        v_why := app.money_auto_failed(v, false);
        if v_why is not null then perform app.money_auto_todo(e, 'Failed: ' || v_why); end if;
        return jsonb_build_object('ok', false, 'reason', 'Over a checklist limit: ' || app.money_auto_failed(v));
      end if;
    end if;
  end if;
  v := app.server_payout_claim_pre7846(p_id);
  if (select mode from money_auto) = 'on' and coalesce((v ->> 'ok')::boolean, false) then
    insert into money_auto_log (mode, kind, item_id, amount_cents, rail, passed, checks, outcome)
    select 'on', 'payout', p.id, p.amount_cents, 'payout', true, jsonb_build_array(app.mc('send', 'Asked of Airwallex', true)), 'claimed' from payouts p where p.id = p_id;
    perform app.money_auto_todo(jsonb_build_object('kind', 'payout', 'id', p_id), null);
  end if;
  return v;
end $$;

-- what the payouts job would be refused is not offered to it: it would only hold up the wallet for the others
alter function app.server_payouts_due() rename to server_payouts_due_pre7846;
create function app.server_payouts_due() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select d || jsonb_build_object('send', coalesce((
      select jsonb_agg(x.id order by x.n) from jsonb_array_elements_text(d -> 'send') with ordinality x(id, n)
        join payouts p on p.id = x.id::uuid, money_auto m
       where p.awx_request_id is not null
          or not (app.money_auto_approval_lapsed(p.id)
               or (m.mode = 'on' and p.amount_cents > m.payout_item_cap_cents
                   and not exists (select 1 from money_auto_allow a where a.kind = 'payout' and a.item_id = p.id and a.amount_cents >= p.amount_cents)))), '[]'::jsonb))
    from app.server_payouts_due_pre7846() d $$;
revoke all on function app.server_payouts_due(), app.server_payouts_due_pre7846() from public, anon, authenticated;
grant execute on function app.server_payouts_due(), app.server_payouts_due_pre7846() to service_role;

-- ------------------------------------------------------------------ when the job runs: every 15 minutes while not off
alter function app.server_jobs_due() rename to server_jobs_due_pre7846;
create function app.server_jobs_due() returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  -- a send already on its way is followed up whatever the switch says
  return app.server_jobs_due_pre7846() || case when extract(minute from now())::int % 15 < 5
      and (((select mode from money_auto) <> 'off' and exists (select 1 from app.money_auto_candidates()))
        or exists (select 1 from money_auto_sends where status in ('claimed', 'sent')
          or (status = 'done' and rail = 'interac' and updated_at > now() - interval '10 days')))
    then '{"money": true}'::jsonb else '{}'::jsonb end;
end $$;

revoke all on function app.money_auto_log_kept(), app.mc(text, text, boolean, boolean), app.money_auto_failed(jsonb, boolean), app.money_auto_same_name(text, text),
  app.money_auto_bank_seen(uuid, text), app.money_auto_interac_checks(uuid, uuid, timestamptz), app.money_auto_new(timestamptz), app.money_auto_approval_lapsed(uuid), app.money_auto_on_its_way(), app.money_auto_no_agent(uuid), app.money_auto_nothing_owed(uuid), app.money_auto_rental_paid(uuid),
  app.money_auto_limits(text, uuid, bigint), app.money_auto_deposit_checks(uuid), app.money_auto_refund_checks(uuid), app.money_auto_payout_checks(uuid),
  app.money_auto_record(jsonb, text), app.money_auto_todo(jsonb, text), app.money_auto_eval(text, uuid), app.money_auto_candidates(),
  app.deposit_blockers(uuid), app.deposit_blockers_pre7846(uuid), app.server_payout_claim(uuid), app.server_payout_claim_pre7846(uuid),
  app.server_jobs_due(), app.server_jobs_due_pre7846(),
  app.tickets_clear(uuid), app.money_auto_tolls_known(timestamptz) from public, anon, authenticated;
grant execute on function app.money_auto_log_kept(), app.mc(text, text, boolean, boolean), app.money_auto_failed(jsonb, boolean), app.money_auto_same_name(text, text),
  app.money_auto_bank_seen(uuid, text), app.money_auto_interac_checks(uuid, uuid, timestamptz), app.money_auto_new(timestamptz), app.money_auto_approval_lapsed(uuid), app.money_auto_on_its_way(), app.money_auto_no_agent(uuid), app.money_auto_nothing_owed(uuid), app.money_auto_rental_paid(uuid),
  app.money_auto_limits(text, uuid, bigint), app.money_auto_deposit_checks(uuid), app.money_auto_refund_checks(uuid), app.money_auto_payout_checks(uuid),
  app.money_auto_record(jsonb, text), app.money_auto_todo(jsonb, text), app.money_auto_eval(text, uuid), app.money_auto_candidates(),
  app.deposit_blockers(uuid), app.deposit_blockers_pre7846(uuid), app.server_payout_claim(uuid), app.server_payout_claim_pre7846(uuid),
  app.server_jobs_due(), app.server_jobs_due_pre7846(),
  app.tickets_clear(uuid), app.money_auto_tolls_known(timestamptz) to service_role;
revoke all on function public.server_money_auto_plan(), public.server_money_auto_report(text, uuid, boolean, text), public.server_money_auto_claim(text, uuid),
  public.server_money_auto_refund_step(uuid, text, jsonb), public.server_money_auto_result(uuid, jsonb), public.server_money_auto_open(),
  public.server_money_auto_view(uuid), public.server_money_auto_set(uuid, text, text), public.server_money_auto_allow(uuid, text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.server_money_auto_plan(), public.server_money_auto_report(text, uuid, boolean, text), public.server_money_auto_claim(text, uuid),
  public.server_money_auto_refund_step(uuid, text, jsonb), public.server_money_auto_result(uuid, jsonb), public.server_money_auto_open(),
  public.server_money_auto_view(uuid), public.server_money_auto_set(uuid, text, text), public.server_money_auto_allow(uuid, text, text, uuid, text) to service_role;
