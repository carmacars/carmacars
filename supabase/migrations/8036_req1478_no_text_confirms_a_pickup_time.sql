-- REQ-1478 (Jan 1 2027): the renter before still had the car, and the automatic text after a missed call told the next renter
-- "Your ... pickup is Fri Jan 1 at 11:30 am", four minutes before that time. 7892 holds the pickup emails and checks the agents; the texts
-- the site writes by itself did not ask. Now they all ask one function, app.pickup_not_sure (car_still_out of 7892, to the end of tomorrow):
--   1. the missed-call reply and the answer about their own booking are told that the car is out (car_out), and their words leave the time out;
--   2. one that was written before and waits for the morning is not sent when the car is late by then (a missed call then goes to a person);
--   3. the reminder of the day before, the deposit link and the text copy of an email name the day and not the time.
-- Nothing is sent by this file.
set local check_function_bodies = off;
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '8036: the text to change is not in % exactly once: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.pickup_not_sure(p_booking uuid, p_now timestamptz default now()) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.car_still_out(p_booking, p_now, interval '36 hours') is not null
$$;
comment on function app.pickup_not_sure(uuid, timestamptz) is 'REQ-1478: the renter before still has the car, so no automatic text states the pickup time.';
-- " at 11:30 am", or nothing while the car is out: what follows the day in a text
create function app.pickup_time_said(p_booking uuid, p_now timestamptz default now()) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when app.pickup_not_sure(b.id, p_now) then '' else ' at ' || app.fmt_time(b.pickup_at) end from bookings b where b.id = p_booking
$$;
revoke all on function app.pickup_not_sure(uuid, timestamptz), app.pickup_time_said(uuid, timestamptz) from public, anon, authenticated;
grant execute on function app.pickup_not_sure(uuid, timestamptz), app.pickup_time_said(uuid, timestamptz) to service_role;

-- 1. the two answers from the record
select pg_temp.patch_fn('app.server_missed_call_due(integer)'::regprocedure, $o$'pickup_today', coalesce(v_today = 'pickup', false),$o$,
  $n$'car_out', app.pickup_not_sure(b.id), 'pickup_today', coalesce(v_today = 'pickup', false),$n$);
select pg_temp.patch_fn('app.own_booking_facts(text,text)'::regprocedure, $o$'pickup', app.phone_when(b.pickup_at),$o$,
  $n$'car_out', app.pickup_not_sure(b.id), 'pickup', app.phone_when(b.pickup_at),$n$);

-- 2. written in the night, sent in the morning
select pg_temp.patch_fn('app.text_drop_reason(phone_outbox,timestamptz)'::regprocedure, $o$  declare v text;   -- 7928$o$,
  $n$  if (o.kind = 'auto_reply' or o.sms_kind = 'pickup_tomorrow') and exists (select 1 from bookings b join renters r on r.id = b.renter_id   -- 8036
       where b.status = 'confirmed' and (b.id = o.booking_id or app.phone_e164(r.mobile) = o.to_number)
         and position(app.phone_when(b.pickup_at) in o.body) > 0 and app.pickup_not_sure(b.id, p_now)) then
    return 'not sent: it states a pickup time and the car is not back';
  end if;
  declare v text;   -- 7928$n$);

-- 3. the day, without the time
select pg_temp.patch_fn('app.phone_sms_vars(uuid,jsonb)'::regprocedure, $o$'pickup', app.phone_when(b.pickup_at),$o$,
  $n$'pickup', case when app.pickup_not_sure(b.id) then to_char(b.pickup_at at time zone 'America/Toronto', 'Dy Mon FMDD') else app.phone_when(b.pickup_at) end,$n$);
select pg_temp.patch_fn('app.essentials_sweep(timestamptz)'::regprocedure, $o$pickup tomorrow %s at %s. Before$o$, $n$pickup tomorrow %s%s. Before$n$);
select pg_temp.patch_fn('app.essentials_sweep(timestamptz)'::regprocedure, $o$your pickup is tomorrow, %s at %s. Before$o$, $n$your pickup is tomorrow, %s%s. Before$n$);
select pg_temp.patch_fn('app.essentials_sweep(timestamptz)'::regprocedure, $o$r.booking_number, app.fmt_date(r.pickup_at), app.fmt_time(r.pickup_at), array_to_string(v_renter$o$,
  $n$r.booking_number, app.fmt_date(r.pickup_at), app.pickup_time_said(r.id, p_now), array_to_string(v_renter$n$);
select pg_temp.patch_fn('app.essentials_sweep(timestamptz)'::regprocedure, $o$'there'), app.fmt_date(r.pickup_at), app.fmt_time(r.pickup_at), array_to_string(v_renter$o$,
  $n$'there'), app.fmt_date(r.pickup_at), app.pickup_time_said(r.id, p_now), array_to_string(v_renter$n$);
select pg_temp.patch_fn('public.server_deposit_link_send(uuid,text)'::regprocedure, $o$is on %s at %s. Please$o$, $n$is on %s%s. Please$n$);
select pg_temp.patch_fn('public.server_deposit_link_send(uuid,text)'::regprocedure, $o$b.booking_number, app.fmt_date(b.pickup_at), app.fmt_time(b.pickup_at)$o$,
  $n$b.booking_number, app.fmt_date(b.pickup_at), app.pickup_time_said(b.id)$n$);
select pg_temp.patch_fn('public.server_deposit_link_send_pre2970(uuid,text)'::regprocedure, $o$pickup %s at %s. Please$o$, $n$pickup %s%s. Please$n$);
select pg_temp.patch_fn('public.server_deposit_link_send_pre2970(uuid,text)'::regprocedure, $o$your pickup on %s at %s with$o$, $n$your pickup on %s%s with$n$);
select pg_temp.patch_fn('public.server_deposit_link_send_pre2970(uuid,text)'::regprocedure, $o$b.booking_number, app.fmt_date(b.pickup_at), app.fmt_time(b.pickup_at)$o$,
  $n$b.booking_number, app.fmt_date(b.pickup_at), app.pickup_time_said(b.id)$n$);
select pg_temp.patch_fn('public.server_deposit_link_send_pre2970(uuid,text)'::regprocedure, $o$app.fmt_money(q.amount_cents), app.fmt_date(b.pickup_at), app.fmt_time(b.pickup_at)$o$,
  $n$app.fmt_money(q.amount_cents), app.fmt_date(b.pickup_at), app.pickup_time_said(b.id)$n$);
