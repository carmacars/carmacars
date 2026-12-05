-- 5255 (R50 hotfix 2, REQ-163 and REQ-161; docs/changes/2026-11-28-tips-without-card.md). The owner, Nov 28 13:12: "The
-- tips seem to not be showing up as a final step when making a booking". The tip step showed only while card payments
-- were on (3053); they are off since the processor closed. Now the tip step is the last step of every booking whatever
-- the method:
-- 1. Card payments on: by card as before (3053, unchanged).
-- 2. Card payments off: the renter chooses the tip and it is pledged (tips status pending, method e_transfer, or cash when
--    the booking's rental is paid in cash). An e-Transfer tip is added to the e-Transfer the renter sends: the report
--    keeps the tip part (etransfer_reports.tip_cents: what was sent beyond what it covers, up to the pledged tip), the
--    plan leaves it out of the rental and the deposit, and Finance's Confirm received records it as the tip. A tip sent on
--    its own (after the trip) or paid in cash at handover is recorded by staff (Record payment, covers Tip): that settles
--    the pledge. A Finance To do says what to record.
-- 3. REQ-161: the split is already 50/50 between the salesperson and the handover staff member, CarmaCars keeping the
--    half with no salesperson (3053 app.tip_split, unchanged); 99_r50h2_tips_without_card proves it.
-- No applied migration is edited: app.tip_options, app.renter_etransfer_state, app.etransfer_report_renter,
-- app.etransfer_decide and app.record_tip are wrapped (_pre5255); app.etransfer_plan is replaced.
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

alter table etransfer_reports add column if not exists tip_cents bigint not null default 0 check (tip_cents >= 0);
comment on column etransfer_reports.tip_cents is 'Tips (5255, REQ-163): the part of the e-Transfer that is the renter''s pledged tip; recorded as the tip when Finance confirms it.';
comment on column tips.method is 'Tips (3053, 5255): card; or, while card payments are off, e_transfer or cash (pledged by the renter as pending, recorded when the money is).';

-- the renter's pledged tip (cards off): pending, not by card
create function app.tip_pledged(p_booking uuid) returns tips
language sql stable security definer set search_path = public, app, pg_temp as $$
  select t.* from tips t where t.booking_id = p_booking and t.status = 'pending' and t.method in ('e_transfer', 'cash') and t.payment_id is null
   order by t.created_at desc limit 1
$$;

-- ================================================================ the tip step: the way to pay it
alter function app.tip_options(uuid) rename to tip_options_pre5255;
create function app.tip_options(p_booking uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.tip_options_pre5255(p_booking);
  t tips := app.tip_pledged(p_booking);
  v_card boolean := app.card_payments_on();
begin
  if v is null then return v; end if;
  return v || jsonb_build_object('card', v_card,
    'method', case when v_card then 'card' when (select b.rental_pay_method from bookings b where b.id = p_booking) = 'cash' then 'cash' else 'e_transfer' end,
    'e_transfer_email', app.card_payments_state() ->> 'e_transfer_email',
    'pledged', case when t.id is not null then jsonb_build_object('id', t.id, 'amount_cents', t.amount_cents, 'method', t.method, 'created_at', t.created_at) end);
end $$;
select pg_temp.copy_grants('app.tip_options(uuid)'::regprocedure, 'app.tip_options_pre5255(uuid)'::regprocedure);

-- the renter pledges a tip while card payments are off (the card path is public.renter_tip_payreq)
create function public.renter_tip_pledge(p_booking uuid, p_by uuid, p_amount bigint, p_percent_bps integer, p_source text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  o jsonb := app.tip_options(p_booking);
  v_tip tips;
  v_method text;
begin
  perform app.assert_booking_renter(p_booking, p_by);
  select * into b from bookings where id = p_booking for update;
  if not coalesce((o ->> 'on')::boolean, false) then raise exception 'A tip cannot be added to this booking.' using errcode = '23514'; end if;
  if app.card_payments_on() then raise exception 'Card payments are on: add the tip by card.' using errcode = '23514'; end if;
  if p_source not in ('checkout', 'receipt', 'link') then raise exception 'Where the tip is added is missing' using errcode = '22023'; end if;
  if p_amount is null or p_amount < 100 then raise exception 'A tip is $1 or more.' using errcode = '22023'; end if;
  if p_amount > greatest(100000, coalesce((o ->> 'base_cents')::bigint, 0)) then raise exception 'That tip is more than the booking itself: check the amount.' using errcode = '22023'; end if;
  v_method := o ->> 'method';
  -- one pledge at a time: a new choice replaces the last one (and a card tip left open)
  update tasks set status = 'cancelled', completed_at = now(), completion_note = 'The renter changed the tip', wake_at = null
   where related_table = 'tips' and related_id in (select id from tips where booking_id = b.id and status = 'pending') and status in ('open', 'in_progress', 'waiting');
  update tips set status = 'cancelled' where booking_id = b.id and status = 'pending';
  insert into tips (booking_id, amount_cents, percent_bps, method, source)
  values (b.id, p_amount, nullif(p_percent_bps, 0), v_method, p_source) returning * into v_tip;
  perform app.raise_task(p_type => 'tip_pledged',
    p_title => format('Tip of %s to record on %s (%s)', app.fmt_money(p_amount), b.booking_number, case v_method when 'cash' then 'cash at handover' else 'e-Transfer' end),
    p_detail => case v_method when 'cash'
      then format('The renter will pay a tip of %s in cash at handover. When it is received, open the booking''s Money tab and Record payment, covers Tip, cash. It is split between the salesperson and the handover.', app.fmt_money(p_amount))
      else format('The renter adds a tip of %s to their e-Transfer. Sent with the rental, Confirm received records it. Sent on its own, Record payment on the Money tab, covers Tip, e-Transfer.', app.fmt_money(p_amount)) end,
    p_booking => b.id, p_related_table => 'tips', p_related_id => v_tip.id, p_dedupe => 'tip_pledged:' || v_tip.id, p_queue => 'finance');
  perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, b.current_offer_version,
    format('The renter chose a tip of %s, paid %s. Recorded once it is received', app.fmt_money(p_amount), case v_method when 'cash' then 'in cash at handover' else 'by e-Transfer' end),
    p_by, 'renter', jsonb_build_object('tip_id', v_tip.id));
  return jsonb_build_object('ok', true, 'tip_id', v_tip.id, 'amount_cents', p_amount, 'method', v_method, 'booking_number', b.booking_number);
end $$;
revoke all on function public.renter_tip_pledge(uuid, uuid, bigint, integer, text) from public, anon, authenticated;
grant execute on function public.renter_tip_pledge(uuid, uuid, bigint, integer, text) to service_role;

-- a pledged tip received: its payment, the tip paid and split (3053 app.tip_paid), its To do done
create function app.tip_pledge_settle(p_tip uuid, p_by uuid, p_method text, p_amount bigint, p_reference text, p_on date) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  t tips;
  v_pay uuid;
begin
  select * into t from tips where id = p_tip and status = 'pending' and payment_id is null for update;
  if t.id is null or p_amount is null or p_amount <= 0 then return null; end if;
  insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at, created_by)
  select t.booking_id, b.renter_id, 'tip', 'charge', p_method, p_amount, 'succeeded', app.local_midnight(coalesce(p_on, app.today())) + interval '12 hours', p_by from bookings b where b.id = t.booking_id
  returning id into v_pay;
  insert into payment_processor_details (payment_id, processor, processor_payment_id, raw)
  values (v_pay, 'offline', p_method || ':' || coalesce(p_reference, v_pay::text), jsonb_strip_nulls(jsonb_build_object('reference', p_reference, 'received_on', p_on, 'recorded_by', p_by, 'covers', 'tip')));
  insert into manual_payments (payment_id, target, booking_id, renter_id, method, amount_cents, received_on, reference, note, recorded_by, covers)
  select v_pay, 'booking', t.booking_id, b.renter_id, p_method, p_amount, coalesce(p_on, app.today()), p_reference, 'The renter''s tip, sent with the e-Transfer', p_by, 'tip' from bookings b where b.id = t.booking_id;
  update tips set amount_cents = p_amount, method = p_method, reference = p_reference, received_on = coalesce(p_on, app.today()), recorded_by = p_by where id = t.id;
  perform app.tip_paid(t.id, v_pay, p_by);
  update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = 'The tip is recorded', wake_at = null
   where related_table = 'tips' and related_id = t.id and status in ('open', 'in_progress', 'waiting');
  return v_pay;
end $$;

-- ================================================================ an e-Transfer with the tip in it
create or replace function app.etransfer_plan(p_report uuid, p_deposit bigint default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  r etransfer_reports;
  b bookings;
  d deposits;
  v_open bigint;
  v_owed bigint := 0;
  v_dep bigint := 0;
  v_rent bigint := 0;
  v_problem text;
  v_amount bigint;
begin
  select * into r from etransfer_reports where id = p_report;
  if r.id is null then return null; end if;
  select * into b from bookings where id = r.booking_id;
  -- 5255 (REQ-163): the tip added to the e-Transfer is no part of the rental or the deposit
  v_amount := r.amount_cents - coalesce(r.tip_cents, 0);
  v_open := app.booking_part_open(b.id, 'rental') + app.booking_part_open(b.id, 'fees');
  if coalesce(b.deposit_cents, 0) > 0 and b.booking_type <> 'owner' then
    select * into d from deposits where booking_id = b.id;
    v_owed := case when d.id is null or d.status in ('pending', 'failed') then app.deposit_for_method(b, 'e_transfer')
                   when d.method = 'offline' and d.status = 'captured' then greatest(app.deposit_for_method(b, 'e_transfer') - d.amount_cents, 0)
                   else 0 end;
  end if;
  if r.covers = 'rental' then v_rent := v_amount;
  elsif r.covers = 'deposit' then v_dep := v_amount;
  else
    v_dep := coalesce(p_deposit, least(v_owed, v_amount));
    v_rent := v_amount - v_dep;
  end if;
  v_problem := case
    when r.covers = 'both' and (v_dep <= 0 or v_rent <= 0) then
      format('It covers the rental and the deposit, but %s cannot be split into both (deposit owed %s, rental and fees open %s): send it back, or give the deposit part',
             app.fmt_money(v_amount), app.fmt_money(v_owed), app.fmt_money(v_open))
    when v_rent > 0 and v_open <= 0 then 'Nothing is open for the rental and fees on this booking any more: it was paid another way. Send it back with that reason'
    when v_dep > 0 and v_owed <= 0 and r.covers = 'both' then 'No deposit is owed by e-Transfer on this booking: send it back with that reason'
    when v_dep > 0 and (coalesce(b.deposit_cents, 0) <= 0 or b.booking_type = 'owner') then 'This booking has no deposit to take: send it back with that reason' end;
  return jsonb_build_object('report_id', r.id, 'amount_cents', r.amount_cents, 'covers', r.covers,
    'rental_cents', v_rent, 'deposit_cents', v_dep, 'tip_cents', coalesce(r.tip_cents, 0), 'rental_open_cents', v_open, 'deposit_owed_cents', v_owed,
    'over_cents', greatest(v_rent - v_open, 0) + case when r.covers = 'deposit' then greatest(v_dep - v_owed, 0) else 0 end,
    'problem', v_problem);
end $$;
-- what the renter sends: the pledged e-Transfer tip goes with it (the box adds it to the amount)
alter function app.renter_etransfer_state(uuid, uuid) rename to renter_etransfer_state_pre5255;
create function app.renter_etransfer_state(p_booking uuid, p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.renter_etransfer_state_pre5255(p_booking, p_user);
  t tips;
begin
  if v is null then return v; end if;
  t := app.tip_pledged(p_booking);
  return v || jsonb_build_object('tip_cents', case when t.method = 'e_transfer' then t.amount_cents else 0 end);
end $$;
select pg_temp.copy_grants('app.renter_etransfer_state(uuid, uuid)'::regprocedure, 'app.renter_etransfer_state_pre5255(uuid, uuid)'::regprocedure);

-- the renter's report: what was sent beyond what it covers, up to the pledged tip, is the tip
alter function app.etransfer_report_renter(uuid, jsonb) rename to etransfer_report_renter_pre5255;
create function app.etransfer_report_renter(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_b uuid;
  v_state jsonb;
  v_due bigint;
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
  v_covers text := nullif(btrim(coalesce(p ->> 'covers', '')), '');
  t tips;
  v jsonb;
begin
  select x.id into v_b from bookings x join renters rr on rr.id = x.renter_id
   where (x.id::text = coalesce(p ->> 'booking', '') or x.booking_number = upper(btrim(coalesce(p ->> 'booking', '')))) and rr.user_id = p_user;
  if v_b is not null then v_state := app.renter_etransfer_state_pre5255(v_b, p_user); end if;
  v := app.etransfer_report_renter_pre5255(p_user, p);
  t := app.tip_pledged(v_b);
  if t.id is null or t.method <> 'e_transfer' or v_state is null then return v; end if;
  v_due := case v_covers when 'rental' then (v_state ->> 'rental_cents')::bigint when 'deposit' then (v_state ->> 'deposit_cents')::bigint
                         else (v_state ->> 'rental_cents')::bigint + (v_state ->> 'deposit_cents')::bigint end;
  if coalesce(v_amount, 0) - coalesce(v_due, 0) > 0 then
    update etransfer_reports set tip_cents = least(t.amount_cents, v_amount - v_due) where id = (v ->> 'id')::uuid;
    v := v || jsonb_build_object('tip_cents', least(t.amount_cents, v_amount - v_due));
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.etransfer_report_renter(uuid, jsonb)'::regprocedure, 'app.etransfer_report_renter_pre5255(uuid, jsonb)'::regprocedure);

-- Finance confirms it: the rental and the deposit as before (the plan leaves the tip out), then the tip
alter function app.etransfer_decide(uuid, jsonb, text) rename to etransfer_decide_pre5255;
create function app.etransfer_decide(p_by uuid, p jsonb, p_aal text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.etransfer_decide_pre5255(p_by, p, p_aal);
  r etransfer_reports;
  t tips;
  v_pay uuid;
begin
  select * into r from etransfer_reports where id = nullif(v ->> 'id', '')::uuid;
  if r.id is null or r.status <> 'confirmed' or coalesce(r.tip_cents, 0) <= 0 then return v; end if;
  t := app.tip_pledged(r.booking_id);
  if t.id is null then return v; end if;
  v_pay := app.tip_pledge_settle(t.id, p_by, 'e_transfer', r.tip_cents, left(coalesce(r.reference, r.report_number), 90) || ' (tip)', nullif(p ->> 'received_on', '')::date);
  if v_pay is not null then
    update etransfer_reports set payment_ids = payment_ids || v_pay where id = r.id;
    v := v || jsonb_build_object('tip_cents', r.tip_cents, 'tip_payment_id', v_pay);
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.etransfer_decide(uuid, jsonb, text)'::regprocedure, 'app.etransfer_decide_pre5255(uuid, jsonb, text)'::regprocedure);

-- staff record a tip (cash at handover, an e-Transfer on its own): it settles the renter's pledge, never twice
alter function app.record_tip(uuid, jsonb) rename to record_tip_pre5255;
create function app.record_tip(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.record_tip_pre5255(p_by, p);
  v_b uuid;
begin
  if coalesce((v ->> 'repeat')::boolean, false) or nullif(v ->> 'tip_id', '') is null then return v; end if;
  select t.booking_id into v_b from tips t where t.id = (v ->> 'tip_id')::uuid;
  update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = 'The tip is recorded', wake_at = null
   where related_table = 'tips' and status in ('open', 'in_progress', 'waiting')
     and related_id in (select id from tips where booking_id = v_b and status = 'pending' and method in ('e_transfer', 'cash') and payment_id is null);
  update tips set status = 'cancelled', note = left(coalesce(note || ' ', '') || 'Recorded by staff as tip ' || (v ->> 'tip_id'), 500)
   where booking_id = v_b and status = 'pending' and method in ('e_transfer', 'cash') and payment_id is null;
  return v;
end $$;
select pg_temp.copy_grants('app.record_tip(uuid, jsonb)'::regprocedure, 'app.record_tip_pre5255(uuid, jsonb)'::regprocedure);

-- the Money tab: the tip the renter chose and how it comes
alter function app.booking_money(uuid, jsonb) rename to booking_money_pre5255;
create function app.booking_money(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.booking_money_pre5255(p_by, p);
  t tips;
begin
  if v is null or nullif(v ->> 'booking_id', '') is null then return v; end if;
  t := app.tip_pledged((v ->> 'booking_id')::uuid);
  return v || jsonb_build_object('tip_pledged', case when t.id is not null then jsonb_build_object('id', t.id, 'amount_cents', t.amount_cents, 'method', t.method, 'created_at', t.created_at) end);
end $$;
select pg_temp.copy_grants('app.booking_money(uuid, jsonb)'::regprocedure, 'app.booking_money_pre5255(uuid, jsonb)'::regprocedure);

create or replace function public.server_tip_pledge(p_booking uuid, p_by uuid, p_amount bigint, p_percent_bps integer, p_source text) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select public.renter_tip_pledge(p_booking, p_by, p_amount, p_percent_bps, p_source) $$;
revoke all on function public.server_tip_pledge(uuid, uuid, bigint, integer, text) from public, anon, authenticated;
grant execute on function public.server_tip_pledge(uuid, uuid, bigint, integer, text) to service_role;

revoke all on function app.tip_pledged(uuid), app.tip_pledge_settle(uuid, uuid, text, bigint, text, date), app.tip_options_pre5255(uuid), app.renter_etransfer_state_pre5255(uuid, uuid),
  app.etransfer_report_renter_pre5255(uuid, jsonb), app.etransfer_decide_pre5255(uuid, jsonb, text), app.record_tip_pre5255(uuid, jsonb), app.booking_money_pre5255(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.tip_pledged(uuid), app.tip_pledge_settle(uuid, uuid, text, bigint, text, date), app.tip_options_pre5255(uuid), app.renter_etransfer_state_pre5255(uuid, uuid),
  app.etransfer_report_renter_pre5255(uuid, jsonb), app.etransfer_decide_pre5255(uuid, jsonb, text), app.record_tip_pre5255(uuid, jsonb), app.booking_money_pre5255(uuid, jsonb) to service_role;

-- the stored guides say the same (docs/guides/content/renter.json)
create function pg_temp.tip_words(p text) returns text language sql immutable as $f$
  select replace(replace(p,
    'Under the payment you can add a tip for the team: 10, 15 or 20%, or an amount you type, paid by card.', 'Under the payment you can add a tip for the team: 10, 15 or 20%, or an amount you type. It is paid by card or, while card payments are paused, added to your e-Transfer (or paid in cash at handover when you pay in cash).'),
    '10, 15 or 20% or any amount, by card. It goes to the people', '10, 15 or 20% or any amount, by card or, while card payments are paused, by e-Transfer or in cash. It goes to the people')
$f$;
update guide_sections set
  body_md = pg_temp.tip_words(body_md),
  published_md = pg_temp.tip_words(published_md),
  published_html = pg_temp.tip_words(published_html),
  suggestion_md = pg_temp.tip_words(suggestion_md)
 where coalesce(body_md, '') || coalesce(published_md, '') || coalesce(published_html, '') || coalesce(suggestion_md, '')
       ~ '(an amount you type, paid by card\.|or any amount, by card\. It goes)';
