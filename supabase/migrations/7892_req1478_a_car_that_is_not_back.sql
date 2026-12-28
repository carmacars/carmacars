-- 7892 (REQ-1478, the owner, Dec 28 2026: "they didn't update the timing on their booking so the availability didn't change ... make sure
-- the agents don't make the mistakes again"): a renter was told that they may bring the car back later, but only a note said so. The
-- site then emailed them "late, $25 an hour" and a final notice, and the next renter was told by two agents and two emails that their
-- pickup was on, while the car was still out.
--   1. A return time that staff agreed is saved on the booking (the mark of REQ-1466, with agreed): no late email goes to that renter, and
--      staff hear about it only once the agreed time has passed. Dates and money do not change.
--   2. car_still_out says whether the car of a confirmed booking is still with the renter before. The pickup emails wait for it, customer
--      service gets a To do to tell the next renter, and the agents and the message check read it.
--   3. The pickup emails say what we have: a deposit that is in is not asked for again, and a card is named only when there is one.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7892: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- ---------------------------------------------------------------- 1. an agreed return time
-- the time staff agreed for this return, also once it has passed; null when nothing was agreed, or an extension moved the return since
create function app.agreed_return(p_booking uuid) returns timestamptz
language sql stable security definer set search_path = public, app, pg_temp as $$
  select k.pay_by from booking_keeping k join bookings b on b.id = k.booking_id and b.return_at = k.return_at where k.booking_id = p_booking and k.agreed
$$;

select pg_temp.patch_fn('app.keeping_set(uuid,jsonb)'::regprocedure,
  $o$insert into booking_keeping (booking_id, return_at, pay_by, note, set_by)
  values (b.id, b.return_at, coalesce(v_until, now()), v_note, p_by)$o$,
  $n$if v_agreed and v_until <= b.return_at then raise exception 'The agreed time is after the return time of the booking' using errcode = '22023'; end if;
  insert into booking_keeping (booking_id, return_at, pay_by, note, set_by, agreed)
  values (b.id, b.return_at, coalesce(v_until, now()), v_note, p_by, v_agreed)$n$);
select pg_temp.patch_fn('app.keeping_set(uuid,jsonb)'::regprocedure, $o$note = excluded.note,$o$, $n$note = excluded.note, agreed = excluded.agreed,$n$);
select pg_temp.patch_fn('app.keeping_set(uuid,jsonb)'::regprocedure,
  $o$v_note text := left(nullif(btrim(p ->> 'note'), ''), 500);$o$,
  $n$v_note text := left(nullif(btrim(p ->> 'note'), ''), 500);
  v_agreed boolean := coalesce((p ->> 'agreed')::boolean, false) and v_until is not null;$n$);
-- the next renter of the car, when the agreed time runs into their pickup: said at once, to the person who saves it
select pg_temp.patch_fn('app.keeping_set(uuid,jsonb)'::regprocedure,
  $o$return jsonb_build_object('until', app.keeping_until(b.id));$o$,
  $n$return jsonb_build_object('until', app.keeping_until(b.id), 'agreed', v_agreed,
    'next_renter_waits', (select jsonb_build_object('booking_number', n.booking_number, 'pickup_at', n.pickup_at) from bookings n
                           where v_agreed and n.vehicle_id = b.vehicle_id and n.id <> b.id and n.status in ('confirmed', 'pending_payment') and n.handed_over_at is null
                             and n.pickup_at >= b.return_at - interval '1 hour' and n.pickup_at < v_until order by n.pickup_at limit 1));$n$);
select pg_temp.patch_fn('app.keeping_state(uuid,uuid)'::regprocedure,
  $o$'until', app.keeping_until(p_booking),$o$, $n$'until', app.keeping_until(p_booking), 'agreed', app.agreed_return(p_booking) is not null,$n$);

-- no late email to a renter who was told a later time; staff hear once that time has passed
select pg_temp.patch_fn('app.renter_chase_paused(uuid,timestamptz)'::regprocedure,
  $o$if b.id is null then return false; end if;$o$,
  $n$if b.id is null then return false; end if;
  -- 7892: these emails name the old return time and count a fee from it, so for half a day after the agreed time only staff hear about it
  if app.agreed_return(b.id) > p_now - interval '12 hours' then return true; end if;$n$);
select pg_temp.patch_fn('app.ntf_emit_pre2898(text,text,uuid,text,jsonb)'::regprocedure,
  $o$  if p_entity = 'booking' and p_code = any (app.overdue_codes())$o$,
  $n$  if p_entity = 'booking' and p_code = 'staff_late_return_alert'   -- 7892
     and app.agreed_return(p_id) > coalesce(nullif(current_setting('app.chase_now', true), '')::timestamptz, now()) then
    return null;
  end if;
  if p_entity = 'booking' and p_code = any (app.overdue_codes())$n$);
select pg_temp.patch_fn('app.not_back_alerts(timestamptz)'::regprocedure,
  $o$continue when app.email_is_test(r.email);$o$,
  $n$continue when app.email_is_test(r.email);
    continue when app.agreed_return(r.id) > p_now - make_interval(mins => s.notify_not_back_minutes);   -- 7892$n$);
select pg_temp.patch_fn('app.not_back_alerts(timestamptz)'::regprocedure,
  $o$and b.return_at > p_now - interval '24 hours' loop$o$, $n$and greatest(b.return_at, app.agreed_return(b.id)) > p_now - interval '24 hours' loop$n$);
select pg_temp.patch_fn('app.not_back_alerts(timestamptz)'::regprocedure,
  $o$v_epoch := extract(epoch from r.return_at)::bigint;$o$, $n$v_epoch := extract(epoch from greatest(r.return_at, app.agreed_return(r.id)))::bigint;$n$);
select pg_temp.patch_fn('app.late_action(uuid,uuid,text,jsonb)'::regprocedure,
  $o$    if p_action = 't14' and b.return_at$o$,
  $n$    if app.agreed_return(b.id) > now() then   -- 7892
      raise exception 'We agreed a later return time (%) with this renter: call them, or take that time off first', app.fmt_at(app.agreed_return(b.id)) using errcode = '23514';
    end if;
    if p_action = 't14' and b.return_at$n$);

-- ---------------------------------------------------------------- 2. the car of the next renter is still out
-- The rental before this one that still has the car, when it is late or comes back after this pickup; null when the car is back, is due
-- back in time, or its renter wrote or reported that they left it with us. Only for a pickup within p_within: a car that is late today says
-- nothing about next week.
create function app.car_still_out(p_booking uuid, p_now timestamptz default now(), p_within interval default '6 hours') returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('booking_number', o.booking_number, 'due_at', o.return_at, 'agreed_at', a.at)
    from bookings b
    join bookings o on o.vehicle_id = b.vehicle_id and o.id <> b.id and o.pickup_at < b.pickup_at
    cross join lateral (select app.agreed_return(o.id) as at offset 0) a
    left join renters r on r.id = o.renter_id
   where b.id = p_booking and b.status = 'confirmed' and b.handed_over_at is null and not coalesce(b.is_placeholder, false)
     and b.pickup_at > p_now - interval '1 day' and b.pickup_at <= p_now + p_within
     and o.return_state is distinct from 'returned_pending_confirmation'
     -- a pickup that was never recorded and is long over is a no-show, not a car that is out
     and (o.status = 'on_rent' or (o.status = 'confirmed' and greatest(o.return_at, a.at) > p_now - interval '1 day')) and o.checked_in_at is null and o.pickup_at <= p_now and not coalesce(o.is_placeholder, false)
     and (greatest(o.return_at, a.at) <= p_now or greatest(o.return_at, a.at) > b.pickup_at)
     -- a rental that was never closed: the car went out again after it
     and not exists (select 1 from bookings n where n.vehicle_id = b.vehicle_id and n.id not in (b.id, o.id) and not coalesce(n.is_placeholder, false)
                       and n.pickup_at > o.pickup_at and n.pickup_at <= p_now and n.status in ('on_rent', 'returned', 'closed'))
     and not app.renter_says_back(o.renter_id, r.mobile, o.return_at - interval '2 hours', p_now)
   order by o.pickup_at desc limit 1
$$;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note, admin_only) values
  ('next_renter_waits', 'cs', 'The car is not back: tell the next renter', 'urgent', 'none', null,
   'REQ-1478: the renter before still has the car when the next pickup is near.', 'person', 'Closes by itself when the car is back or the pickup moves', null);

-- once for each pickup time and each time the car is expected: customer service tells the next renter before they set off
create function app.next_renter_waits_sweep(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings(app.local_date(p_now));
  r record;
  v_key text;
  v_n integer := 0;
begin
  update tasks t set status = 'done', completed_at = p_now, completion_note = 'The car is back, or the pickup moved (7892)'
    from bookings b
   where t.task_type = 'next_renter_waits' and t.status in ('open', 'in_progress', 'waiting') and b.id = t.booking_id
     and (app.car_still_out(b.id, p_now) is null or t.dedupe_key not like 'next_renter_waits:' || b.id || ':' || extract(epoch from b.pickup_at)::bigint || ':%');
  if not app.renter_notice_hours(p_now) then return 0; end if;
  for r in select b.id, b.booking_number, b.pickup_at, b.vehicle_id, b.renter_id, app.car_still_out(b.id, p_now) as o
             from bookings b
            where b.status = 'confirmed' and b.booking_type <> 'owner' and b.handed_over_at is null and b.pickup_at > p_now
              and b.pickup_at <= p_now + make_interval(hours => 3) loop
    continue when r.o is null;
    v_key := 'next_renter_waits:' || r.id || ':' || extract(epoch from r.pickup_at)::bigint || ':' || extract(epoch from greatest((r.o ->> 'due_at')::timestamptz, (r.o ->> 'agreed_at')::timestamptz))::bigint;
    continue when exists (select 1 from tasks t where t.dedupe_key = v_key);
    perform app.raise_task('next_renter_waits', format('%s: the car is not back for the %s pickup', r.booking_number, app.fmt_time(r.pickup_at)),
      format('%s is recorded as still out on %s (due back %s%s). First ask the renter of %s when it comes back. Then tell the renter of %s, before they set off: the car is not back yet, we are confirming the time, and their booking stays. Never say that their pickup time is certain. Name no other car, price, refund or credit, and never repeat what we agreed with the other renter. If the car is here, record its return: this closes by itself.',
        app.vehicle_name(r.vehicle_id), r.o ->> 'booking_number', app.fmt_at((r.o ->> 'due_at')::timestamptz),
        coalesce(', agreed ' || app.fmt_at((r.o ->> 'agreed_at')::timestamptz), ''), r.o ->> 'booking_number', r.booking_number),
      p_booking => r.id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_due_at => p_now, p_dedupe => v_key);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function app.agreed_return(uuid), app.car_still_out(uuid, timestamptz, interval), app.next_renter_waits_sweep(timestamptz) from public, anon, authenticated;
grant execute on function app.agreed_return(uuid), app.car_still_out(uuid, timestamptz, interval), app.next_renter_waits_sweep(timestamptz) to service_role;

select pg_temp.patch_fn('app.notify_reminders(timestamptz)'::regprocedure,
  $o$  perform set_config('app.chase_now', '', true);$o$,
  $n$  begin
    v := v + app.next_renter_waits_sweep(p_now);   -- 7892 (REQ-1478)
  exception when others then
    raise warning '7892: next renter sweep failed: %', sqlerrm;
  end;
  perform set_config('app.chase_now', '', true);$n$);

-- the two pickup emails wait until the car is back: the same job sends them then
select pg_temp.patch_fn('app.notify_reminders_pre0970(timestamptz)'::regprocedure,
  $o$and b.pickup_at > p_now and b.pickup_at <= p_now + make_interval(hours => s.notify_pickup_soon_hours) loop$o$,
  $n$and b.pickup_at > p_now and b.pickup_at <= p_now + make_interval(hours => s.notify_pickup_soon_hours)
                and app.car_still_out(b.id, p_now) is null loop   -- 7892$n$);
-- the day before: "clean, fuelled and ready" waits too
select pg_temp.patch_fn('app.notify_reminders_pre0970(timestamptz)'::regprocedure,
  $o$              and not app.ntf_confirmation_covers(b.id, b.pickup_at - make_interval(hours => s.notify_booking_reminder_hours)) loop$o$,
  $n$              and app.car_still_out(b.id, p_now, make_interval(hours => s.notify_booking_reminder_hours)) is null   -- 7892
              and not app.ntf_confirmation_covers(b.id, b.pickup_at - make_interval(hours => s.notify_booking_reminder_hours)) loop$n$);
-- "you're all set" after the pickup time is not for somebody whose car never came
select pg_temp.patch_fn('app.notify_reminders_pre0970(timestamptz)'::regprocedure,
  $o$and b.pickup_at > p_now - interval '24 hours' and b.return_at > p_now
$o$,
  $n$and b.pickup_at > p_now - interval '24 hours' and b.return_at > p_now
                and app.car_still_out(b.id, p_now) is null   -- 7892
$n$);
select pg_temp.patch_fn('app.ntf_field_job_details(field_jobs,timestamptz)'::regprocedure,
  $o$and b.pickup_at > p_now and b.pickup_at <= p_now + make_interval(hours => s.notify_pickup_details_hours) then$o$,
  $n$and b.pickup_at > p_now and b.pickup_at <= p_now + make_interval(hours => s.notify_pickup_details_hours) then
    if app.car_still_out(b.id, p_now) is not null then return; end if;   -- 7892$n$);

-- the agents read it on the booking, and the check of every message to a customer knows it
select pg_temp.patch_fn('app.api_booking_row(uuid)'::regprocedure,
  $o$'main_driver_needed', app.primary_ontario_needed(p_id),$o$,
  $n$'main_driver_needed', app.primary_ontario_needed(p_id), 'car_still_out', app.car_still_out(p_id),
           'agreed_return_at', (select a from app.agreed_return(p_id) a where a > now()),$n$);
select pg_temp.patch_fn('public.server_message_facts(jsonb)'::regprocedure,
  $o$    'by', case when v_key is not null$o$,
  $n$    'cars_out', coalesce((select jsonb_agg(b.booking_number) from bookings b join renters r on r.id = b.renter_id
                where b.status = 'confirmed' and b.handed_over_at is null and b.pickup_at > now() - interval '1 day' and v_key like 'r:%'
                  and (v_key = 'r:' || r.id or 'e:' || app.person_email(r.email) = any (k) or 't:' || app.person_phone(r.mobile) = any (k))
                  and app.car_still_out(b.id) is not null), '[]'::jsonb),
    'by', case when v_key is not null$n$);

-- ---------------------------------------------------------------- 3. what the pickup emails ask for
select pg_temp.patch_fn('app.ntf_payload_pre0460(text,app_events,jsonb)'::regprocedure,
  $o$  return x;$o$,
  $n$  if p_code in ('renter_pickup_soon', 'renter_pickup_details', 'renter_booking_reminder') and x ? 'booking_number' then   -- 7892
    x := x || (select jsonb_build_object('bring_card', k.card,
          'bring_line', case when k.card then 'Bring your original licence and the physical card ending ' || (x ->> 'card_last4') || '.' else 'Bring your original licence.' end,
          'deposit_step', case when d.paid then k.line || '. We have it, thank you.'
                               when k.line in ('Waived', 'None', 'Not taken') then 'There is no deposit to pay.'
                               else k.line || '. We need it before the keys change hands.' end)
        from bookings b
        cross join lateral (select exists (select 1 from deposits dd where dd.booking_id = b.id and dd.status not in ('pending', 'failed')) as paid) d
        cross join lateral (select coalesce(x ->> 'card_last4', '----') !~ '^-*$' as card, app.deposit_line(b.id, app.fmt_money(coalesce(app.deposit_amount_said(b), 0))) as line) k
       where b.booking_number = x ->> 'booking_number');
  end if;
  return x;$n$);
update notification_catalogue
   set variables = variables || '[{"name": "bring_card", "type": "boolean"}]'::jsonb, preheader = 'Bring your original driver''s licence.'
 where code = 'renter_pickup_soon' and not variables @> '[{"name": "bring_card"}]'::jsonb;
update notification_catalogue
   set variables = variables || '[{"name": "bring_line", "type": "string"}, {"name": "deposit_step", "type": "string"}]'::jsonb
 where code = 'renter_pickup_details' and not variables @> '[{"name": "bring_line"}]'::jsonb;
update notification_catalogue
   set variables = variables || '[{"name": "bring_card", "type": "boolean"}, {"name": "deposit_step", "type": "string"}]'::jsonb, preheader = 'Bring your original driver''s licence.'
 where code = 'renter_booking_reminder' and not variables @> '[{"name": "bring_card"}]'::jsonb;

-- ---------------------------------------------------------------- 4. an agent may write when the car of the next renter is at stake
-- Dec 28: the agent's question to the renter with the car was refused (one text in 24 hours), and so was the correction to the next renter.
-- The renter who has the car while the next one waits: { booking_number, pickup_at } of the next pickup, within a day.
create function app.next_renter_of(p_booking uuid, p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('booking_number', n.booking_number, 'pickup_at', n.pickup_at)
    from bookings o join bookings n on n.vehicle_id = o.vehicle_id and n.id <> o.id and n.pickup_at > o.pickup_at
   where o.id = p_booking and o.checked_in_at is null and n.status = 'confirmed' and n.pickup_at <= p_now + interval '1 day'
     and app.car_still_out(n.id, p_now, interval '1 day') ->> 'booking_number' = o.booking_number
   order by n.pickup_at limit 1
$$;
revoke all on function app.next_renter_of(uuid, timestamptz) from public, anon, authenticated;
grant execute on function app.next_renter_of(uuid, timestamptz) to service_role;

select pg_temp.patch_fn('app.api_booking_row(uuid)'::regprocedure,
  $o$where a > now()),$o$, $n$where a > now()), 'next_renter_waits', app.next_renter_of(p_id),$n$);
select pg_temp.patch_fn('public.server_message_facts(jsonb)'::regprocedure,
  $o$    'by', case when v_key is not null$o$,
  $n$    'holds_next', v_key like 'r:%' and exists (select 1 from bookings b where 'r:' || b.renter_id = v_key and b.status in ('on_rent', 'confirmed') and b.checked_in_at is null
                                                   and app.next_renter_of(b.id) is not null),
    'by', case when v_key is not null$n$);
-- at most three texts of agents in 24 hours without an answer, and the message check (plain-words.mjs, urgentNow) lets each one go once
select pg_temp.patch_fn('app.api_text_send(uuid,jsonb)'::regprocedure,
  $o$    if v_number is not null and not app.staff_number(v_number) and exists ($o$,
  $n$    if v_number is not null and not app.staff_number(v_number)
       and not ((select count(*) from phone_outbox o where o.to_number = v_number and o.created_at > now() - interval '24 hours' and o.status <> 'skipped'
                    and exists (select 1 from agent_roles r where r.user_id = o.sent_by)) < 3
                and exists (select 1 from bookings b join renters r on r.id = b.renter_id where app.phone_e164(r.mobile) = v_number and b.status in ('on_rent', 'confirmed')
                               and (app.next_renter_of(b.id) is not null or app.car_still_out(b.id) is not null
                                    or exists (select 1 from tasks t where t.booking_id = b.id and t.task_type = 'next_renter_waits' and t.created_at > now() - interval '1 day'))))   -- 7892
       and exists ($n$);

-- the column goes last: it locks the table until the file ends
alter table public.booking_keeping add column agreed boolean not null default false;
comment on column public.booking_keeping.agreed is 'REQ-1478: true: staff agreed with the renter that the car comes back at pay_by. false: the renter is extending and pays by pay_by (REQ-1466).';
