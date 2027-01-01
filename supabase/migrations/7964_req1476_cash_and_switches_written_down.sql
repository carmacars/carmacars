-- 7964 (REQ-1476, the owner, Dec 28 2026: "mark it as paid in cash ... they have switched cars a bunch of times and not all of it has been
-- properly documented.") Cash taken by staff and a car switched during a rental left no trace, so the renter looked like a debtor.
--   manual_payments.taken_by     who took the money. Cash recorded by a tool or an agent must say it; on a screen it is the person who records it.
--   app.switch_on_record         no change of the car during a rental is saved without its row in booking_vehicle_swaps.
--   app.unrecorded_watch         every hour: a text, call, email or note says that cash was paid or the car was switched, and nothing is recorded:
--                                one To do (Finance for cash, Fleet for a switch), which closes by itself when it is recorded.
--   app.collect_owed             nobody is asked for the money while that To do is open.

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text, p_times integer default 1) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> p_times then raise exception '7964: % does not hold the text % times: %', p_fn, p_times, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;
create or replace function pg_temp.layer(p_like text, p_text text) returns regprocedure language plpgsql as $$
declare v regprocedure[];
begin
  select array_agg(p.oid::regprocedure) into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname like p_like and position(p_text in p.prosrc) > 0;
  if coalesce(cardinality(v), 0) <> 1 then raise exception '7964: % functions like % hold: %', coalesce(cardinality(v), 0), p_like, left(p_text, 80); end if;
  return v[1];
end $$;

-- 1. who took the money ------------------------------------------------------------------------------------------------------------------------
alter table manual_payments add column taken_by uuid references users (id);
create index manual_payments_taken_by_fk on manual_payments (taken_by) where taken_by is not null;
comment on column manual_payments.taken_by is 'REQ-1476: the member of staff who took the cash (cash only; the recorder when nobody else was named)';

-- a member of staff by id, email or name ("Sam" when there is one Sam). Empty: nobody named.
create function app.staff_named(p_who text) returns uuid language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_who text := lower(btrim(coalesce(p_who, ''))); v uuid[];
begin
  if v_who = '' then return null; end if;
  select array_agg(u.id) into v from users u where u.id::text = v_who and app.is_staff(u.id);   -- an id we keep already: also of somebody who left
  if v is not null then return v[1]; end if;
  select array_agg(u.id) into v from users u where u.status = 'active' and app.is_staff(u.id) and (lower(u.email::text) = v_who or lower(btrim(u.full_name)) = v_who);
  if v is null then
    select array_agg(u.id) into v from users u where u.status = 'active' and app.is_staff(u.id) and split_part(lower(btrim(u.full_name)), ' ', 1) = v_who;
  end if;
  if coalesce(cardinality(v), 0) <> 1 then
    raise exception 'Who took the cash: %', case when v is null then 'no member of staff has that name' else 'more than one member of staff has that name, write the full name' end using errcode = '22023';
  end if;
  return v[1];
end $$;

create function app.manual_payment_taken_by() returns trigger language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.method = 'cash' and new.taken_by is null then
    new.taken_by := coalesce(nullif(current_setting('app.cash_taken_by', true), '')::uuid, new.recorded_by);
  end if;
  return new;
end $$;
create trigger manual_payments_a_taken_by before insert on manual_payments for each row execute function app.manual_payment_taken_by();

select pg_temp.patch_fn('app.record_booking_payment(uuid,jsonb)'::regprocedure, $o$  return app.record_booking_payment_pre7796(p_by, p);$o$,
  $n$  perform set_config('app.cash_taken_by', case when p ->> 'method' = 'cash' then coalesce(app.staff_named(p ->> 'taken_by')::text, '') else '' end, true);   -- 7964
  return app.record_booking_payment_pre7796(p_by, p);$n$);
select pg_temp.patch_fn('app.record_manual_payment(uuid,jsonb)'::regprocedure, $o$  if p_by is null then raise exception 'Sign in first' using errcode = '42501'; end if;$o$,
  $n$  if p_by is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform set_config('app.cash_taken_by', case when p ->> 'method' = 'cash' then coalesce(app.staff_named(p ->> 'taken_by')::text, '') else '' end, true);   -- 7964$n$);
-- "Record a payment" on the Finance screen asks who received it already: it reaches the payment now
select pg_temp.patch_fn('app.money_in_apply(uuid,money_received,jsonb)'::regprocedure, $o$jsonb_build_object('booking', b.id, 'covers', x.covers, 'method', r.method,$o$,
  $n$jsonb_build_object('booking', b.id, 'taken_by', case when r.method = 'cash' then r.received_by end, 'covers', x.covers, 'method', r.method,$n$);
-- a tool or an agent never holds cash: it says who did
select pg_temp.patch_fn(pg_temp.layer('api_call%', $o$  if p_tool <> 'find_promo_code' then return$o$), $o$  if p_tool <> 'find_promo_code' then return$o$,
  $n$  if p_tool = 'record_payment' and lower(btrim(coalesce(a ->> 'method', ''))) = 'cash' and btrim(coalesce(a ->> 'taken_by', '')) = '' then   -- 7964
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Cash: say who took it (taken_by: the name of the member of staff). Ask them first when you do not know');
  end if;
  if p_tool <> 'find_promo_code' then return$n$);
select pg_temp.patch_fn('app.manual_payments_json(uuid,uuid,boolean)'::regprocedure, $o$'recorded_by_name', case when p_staff then$o$,
  $n$'taken_by_name', case when p_staff and m.taken_by is distinct from m.recorded_by then (select u.full_name from users u where u.id = m.taken_by) end,
           'recorded_by_name', case when p_staff then$n$);

-- 2. the car does not change during a rental without a record ------------------------------------------------------------------------------------
-- It looks at commit, because every step that records a switch writes its row before or after it moves the car.
create function app.switch_on_record() returns trigger language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings; v_last uuid;
begin
  if current_setting('app.switch_no_row', true) = new.id::text then return null; end if;   -- a switch taken back, or the car put right from the pickup on: no row on purpose
  select * into b from bookings where id = new.id;
  if b.id is null or b.vehicle_id is distinct from new.vehicle_id then return null; end if;   -- moved again in the same step: the last move answers
  select s.to_vehicle_id into v_last from booking_vehicle_swaps s where s.booking_id = b.id order by s.swapped_at desc, s.id desc limit 1;
  if v_last is distinct from b.vehicle_id then
    insert into booking_vehicle_swaps (booking_id, from_vehicle_id, to_vehicle_id, swapped_at, reason)
    values (b.id, old.vehicle_id, b.vehicle_id, greatest(now(), b.pickup_at + interval '1 second', (select max(s.swapped_at) + interval '1 second' from booking_vehicle_swaps s where s.booking_id = b.id)),
            'Written down by the site: the car of this booking changed during the rental');
  end if;
  return null;
end $$;
create constraint trigger bookings_zz_switch_on_record after update of vehicle_id on bookings deferrable initially deferred for each row
  when (old.vehicle_id is distinct from new.vehicle_id and old.status = 'on_rent' and new.status = 'on_rent') execute function app.switch_on_record();
select pg_temp.patch_fn('app.insurer_car_change_undo(uuid,uuid,uuid,text)'::regprocedure, $o$  delete from booking_vehicle_swaps where id = s.id;$o$,
  $n$  perform set_config('app.switch_no_row', b.id::text, true);   -- 7964
  delete from booking_vehicle_swaps where id = s.id;$n$);
-- the car they drove from the pickup on was another one: a correction, so no day goes to the first car's owner
select pg_temp.patch_fn('app.insurer_car_driven_set(uuid,uuid,jsonb)'::regprocedure, $o$  update bookings set vehicle_id = v_new.id, car_since = null,$o$,
  $n$  perform set_config('app.switch_no_row', b.id::text, true);   -- 7964
  update bookings set vehicle_id = v_new.id, car_since = null,$n$);

-- 3. somebody says it and nothing is recorded ---------------------------------------------------------------------------------------------------
-- a part of a sentence that tells that it happened. A question, and a wish, a condition or a "not" before the verb, tell nothing; cash for fuel, a ticket or a tip is not ours
create function app.says_it_happened(p_body text, p_what text) returns text language sql immutable set search_path = public, app, pg_temp as $$
  select btrim(s) from regexp_split_to_table(regexp_replace(left(coalesce(p_body, ''), 6000), '([.!?])(\s|$)', E'\\1\n', 'g'), '\n+') l cross join lateral regexp_split_to_table(l, '[,;]\s|\mbut\M') s
   where s ~* case p_what
           when 'cash' then '\m(paid|gave|given|handed|took|taken|received|collected|got)\M.{0,60}\mcash\M|\m(pay|donn|remis)\S* .{0,60}(comptant|en esp.ces)|\mcash\M.{0,40}\m(paid|given|received|collected|taken|handed)\M'
           else '\m(switched|swapped|exchanged)\M.{0,40}\m(cars?|vehicles?)\M|chang\S* .{0,30}\mvoitures?\M|\m(car|vehicle)\M.{0,20}\m(was|were|got|been) (switched|swapped|exchanged)\M' end
     and l !~ '\?\s*$'
     and s !~* '(\m(no|not|never|nobody|pas|can|could|cannot|will|would|should|might|if|whether|want|wants|wanted|asked|prefer|unless|until)|n[''’]t|[''’](ll|d))\M(\W+\w+){0,4}?\W+(paid|gave|given|handed|took|taken|received|receive|collected|got|cash|comptant|switched|swapped|exchanged)\M'
     and (p_what <> 'cash' or s !~* '\m(gas|fuel|parking|tickets?|tolls?|tow\w*|tips?|food|uber|taxi)\M')
   limit 1
$$;

create function app.unrecorded_said(p_now timestamptz default now())
returns table (booking_id uuid, booking_number text, vehicle_id uuid, renter_id uuid, what text, said_at timestamptz, words text, in_note boolean)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with said as materialized (
    -- a person's words: what a renter writes, what staff type, what was said in a call. Never our automatic texts and the agents' own
    select coalesce(a.booking_id, t.booking_id) as bid, a.renter_id as rid, a.started_at as at,
           case when a.kind = 'call' then concat_ws('. ', app.call_summary_text(a), a.voicemail_text) else a.body end as body, false as note
      from phone_activity a left join phone_threads t on t.id = a.thread_id
     where a.started_at between p_now - interval '3 days' and p_now
       and (a.kind = 'call' or a.direction = 'in' or app.text_by_person(a) or (a.sent_by is not null and not exists (select 1 from agent_roles r where r.user_id = a.sent_by)))
    union all
    select m.booking_id, m.renter_id, m.occurred_at, m.body, false from messages m
     where m.direction = 'inbound' and m.occurred_at between p_now - interval '3 days' and p_now
    union all
    select e.booking_id, e.renter_id, e.received_at, app.email_new_words(e.body), false from inbound_emails e
     where not e.automated and e.insurer_id is null and e.renter_id is not null and e.received_at between p_now - interval '3 days' and p_now
    union all
    select b.id, b.renter_id, b.updated_at, b.notes, true from bookings b where b.updated_at between p_now - interval '3 days' and p_now and b.notes ~* '\m(cash|switched|swapped|exchanged)\M'
  ), told as materialized (
    select s.*, w.what, app.says_it_happened(s.body, w.what) as words from said s cross join (values ('cash'), ('switch')) w(what)
     where s.body ~* '\m(cash|switched|swapped|exchanged|voitures?)\M|comptant|en esp.ces'
  )
  select distinct on (b.id, t.what) b.id, b.booking_number, b.vehicle_id, b.renter_id, t.what, t.at, left(t.words, 300), t.note
    from told t
    cross join lateral (   -- the booking it names, else the one it hangs on, else the rental the renter has or had last
      select x.* from bookings x
       where x.booking_type::text <> 'owner' and x.status::text in ('pending_payment', 'confirmed', 'on_rent', 'returned', 'closed') and not app.booking_is_test(x.id)
         and case when t.body ~* '\mCC-\d{4,6}\M' then x.booking_number = upper(substring(t.body from '(?i)(CC-\d{4,6})')) and (t.rid is null or x.renter_id = t.rid)
                  when t.bid is not null then x.id = t.bid
                  else x.renter_id = t.rid and x.pickup_at <= t.at + interval '2 hours' end
       order by x.pickup_at desc limit 1) b
   where t.words is not null
     and case when t.what = 'cash' then
                not exists (select 1 from manual_payments m where m.booking_id = b.id and m.method = 'cash' and m.voided_at is null and m.covers is distinct from 'tip' and m.recorded_at > t.at - interval '3 days')
                and ((case when b.status::text = 'closed' then 0 else app.payreq_part_max(b.id, 'balance') end) + app.booking_later_payable(b.id) >= 500
                     or (t.words ~* '\mdeposit\M' and b.deposit_cents > 0 and b.deposit_waived_at is null and not exists (select 1 from deposits d where d.booking_id = b.id)))
              else b.status::text in ('on_rent', 'returned') and t.at > b.pickup_at and coalesce(b.car_since, '-infinity') < t.at - interval '7 days'
                and not exists (select 1 from booking_vehicle_swaps s where s.booking_id = b.id and s.swapped_at > t.at - interval '7 days') end
   order by b.id, t.what, t.note, t.at desc   -- words somebody said or wrote win over a note
$$;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note) values
  ('cash_not_recorded', 'finance', 'Cash was paid and is not recorded', 'high', 'minutes', 240, 'REQ-1476: somebody says that cash was paid, and the booking has no cash payment.', 'person', 'Closes by itself when the cash is recorded or nothing is owed'),
  ('switch_not_recorded', 'fleet', 'A car was switched and is not recorded', 'high', 'minutes', 240, 'REQ-1476: somebody says that the car was switched, and the booking has one car.', 'person', 'Closes by itself when the switch is recorded')
on conflict (task_type) do nothing;

create function app.unrecorded_watch(p_now timestamptz default now()) returns integer language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; n integer := 0; v_type text;
begin
  for r in select * from app.unrecorded_said(p_now) loop
    v_type := case r.what when 'cash' then 'cash_not_recorded' else 'switch_not_recorded' end;
    -- open already, or a person closed it after these words. A note has no time of its own (any edit moves the booking's): asked about once
    continue when exists (select 1 from tasks t where t.booking_id = r.booking_id and t.task_type = v_type and (t.status in ('open', 'in_progress', 'waiting') or t.completed_at >= r.said_at or r.in_note));
    if r.what = 'cash' then
      perform app.raise_task(v_type, format('%s: cash was paid and is not recorded', r.booking_number),
        format(E'Said on %s: "%s"\nAsk the member of staff who took it for the amount and the day, then record it: the booking, Money, Cash, with who took it. No cash was paid: close this and say so. Nobody asks the renter for money until then.', app.fmt_at(r.said_at), r.words),
        p_booking => r.booking_id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_dedupe => v_type || ':' || r.booking_id);
    else
      perform app.raise_task(v_type, format('%s: the car was switched and is not recorded', r.booking_number),
        format(E'Said on %s: "%s"\nThe booking still has the %s. Ask who handed over the other car and when, then switch the car on the booking. No switch: close this and say so.', app.fmt_at(r.said_at), r.words, app.vehicle_name(r.vehicle_id)),
        p_booking => r.booking_id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_dedupe => v_type || ':' || r.booking_id);
    end if;
    n := n + 1;
  end loop;
  -- recorded since, or nothing is owed any more
  update tasks t set status = 'done', completed_at = now(), completion_note = 'Recorded, or nothing is owed any more'
    from bookings b
   where b.id = t.booking_id and t.status in ('open', 'in_progress', 'waiting')
     and case t.task_type
           when 'cash_not_recorded' then exists (select 1 from manual_payments m where m.booking_id = b.id and m.method = 'cash' and m.voided_at is null and m.covers is distinct from 'tip' and m.recorded_at > t.created_at)
             or ((t.detail !~* '\mdeposit\M' or exists (select 1 from deposits d where d.booking_id = b.id)) and (case when b.status::text = 'closed' then 0 else app.payreq_part_max(b.id, 'balance') end) + app.booking_later_payable(b.id) < 500)
           when 'switch_not_recorded' then b.vehicle_id is distinct from t.vehicle_id or exists (select 1 from booking_vehicle_swaps s where s.booking_id = b.id and s.swapped_at > t.created_at - interval '10 days')
           else false end;
  return n;
end $$;

-- 4. nobody is asked for money that may be in our hands -------------------------------------------------------------------------------------------
select pg_temp.patch_fn('app.collect_owed(timestamptz,uuid)'::regprocedure, $o$              when app.insurer_request_open(b.id)$o$,
  $n$              when exists (select 1 from bookings y join tasks t on t.booking_id = y.id where y.renter_id = b.renter_id and t.task_type = 'cash_not_recorded' and t.status in ('open', 'in_progress', 'waiting')) then 'they say they paid cash: being checked'   -- 7964
              when app.insurer_request_open(b.id)$n$);
select pg_temp.patch_fn('app.unpaid_pickup_sweep(timestamptz)'::regprocedure, $o$    continue when exists (select 1 from etransfer_reports e where e.booking_id = r.id and e.status = 'open')$o$,
  $n$    continue when exists (select 1 from tasks t where t.booking_id = r.id and t.task_type = 'cash_not_recorded' and t.status in ('open', 'in_progress', 'waiting'))   -- 7964
               or exists (select 1 from etransfer_reports e where e.booking_id = r.id and e.status = 'open')$n$);

revoke all on function app.staff_named(text), app.manual_payment_taken_by(), app.switch_on_record(), app.says_it_happened(text, text), app.unrecorded_said(timestamptz), app.unrecorded_watch(timestamptz) from public, anon, authenticated;
grant execute on function app.staff_named(text), app.manual_payment_taken_by(), app.switch_on_record(), app.says_it_happened(text, text), app.unrecorded_said(timestamptz), app.unrecorded_watch(timestamptz) to service_role;

do $$ begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-unrecorded-watch', '12 * * * *', $q$select app.unrecorded_watch()$q$);
  end if;
end $$;
