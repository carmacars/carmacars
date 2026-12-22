-- 7382 (REQ-1274, CC-10865 Dec 22): a renter stood at the pickup place for an hour, called 10 times and wrote "there is
-- no one here"; nobody was alerted (the agents' hand-backs were plain To dos), the renter got "you're all set, trip
-- started" while still waiting, and a same-day rental's return reminder said "ends tomorrow". Now:
--   1. A renter with a pickup from 1 hour ahead to 3 hours past, not handed over, who writes that they are here (text or
--      live chat) or calls in and is missed twice within an hour, raises an urgent Fleet To do and an urgent staff alert
--      to the person on the handover job and every Admin (rule renter_waiting_at_pickup), plus a WhatsApp to the owners'
--      agent contacts. The reminders job (every 5 minutes) repeats the alert every 10 minutes while the To do is open
--      and nobody took it, and raises it itself 20 minutes after the pickup time when the renter contacted us and
--      nothing is recorded. Taking the To do (assigned or no longer open), or recording the handover, stops it.
--   2. "You're all set" (renter_trip_started) no longer goes before the handover is recorded: notify_trip_started is
--      switched off (renter_rental_started goes when the handover is recorded).
--   3. The return reminder ("ends tomorrow") goes only when the return is on the next Toronto day; a same-day return
--      gets the "return soon" reminder.
-- No applied migration is edited: functions are patched in place from their live definitions. SCHEMA_MARKER 7382.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7382: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into staff_alert_rules (rule, label, grp, who, tier, topic, wired, hint, sort)
values ('renter_waiting_at_pickup', 'A renter is waiting at pickup and nobody is there', 'Field work', '{admin,assigned}', 'urgent', 'handovers', true,
        'Repeats every 10 minutes until someone takes the To do or records the handover.', 15)
on conflict (rule) do nothing;
insert into task_rules (task_type, queue, title, priority, auto_close, auto_close_note)
values ('renter_waiting_pickup', 'fleet', 'A renter is waiting at pickup', 'urgent', 'person', 'A person must go to the renter or call them; the handover is recorded on the booking.')
on conflict (task_type) do nothing;

-- the booking a renter is waiting for: confirmed, not handed over, pickup from 1 hour ahead to 3 hours past
create function app.pickup_wait_booking(p_renter uuid, p_now timestamptz default now()) returns bookings
language sql stable security definer set search_path = public, app, pg_temp as $$
  select b.* from bookings b
   where b.renter_id = p_renter and b.status = 'confirmed' and b.handed_over_at is null and not coalesce(b.is_placeholder, false)
     and b.booking_type <> 'owner' and b.pickup_at between p_now - interval '3 hours' and p_now + interval '1 hour'
   order by abs(extract(epoch from b.pickup_at - p_now)) limit 1
$$;

-- words that say the renter is at the place and nobody is there
create function app.renter_says_here(p text) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(p, '') ~* ('\m(i''?m|i am|we''?re|we are)( already| now)? (here|outside|downstairs|at the (location|lot|office|address|place|door))\M'
                           || '|\m(i''?ve|i have|we''?ve|we have|just) arrived\M|\marrived\M'
                           || '|\m(no ?one|nobody|noone) (is )?(here|there|around|answering|at the)\M'
                           || '|\mwaiting (here|outside|for (you|someone|anyone|\d+ ?min))')
$$;

create function app.pickup_wait_alert(p_booking uuid, p_reason text, p_now timestamptz default now()) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  t tasks;
  v_job field_jobs;
  v_task uuid;
  v_what text := case p_reason when 'missed_calls' then 'keeps calling and nobody answers'
                               when 'here' then 'says they are at the pickup place and nobody is there'
                               else 'contacted us and no handover is recorded' end;
  v_title text;
  v_bucket text := (floor(extract(epoch from p_now) / 600))::bigint::text;
  c record;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null or b.status <> 'confirmed' or b.handed_over_at is not null then return null; end if;
  select * into v_job from field_jobs j where j.booking_id = b.id and j.kind in ('handover', 'delivery') and j.status not in ('cancelled', 'done')
   order by j.scheduled_at limit 1;
  v_title := left(format('%s: the renter %s', b.booking_number, v_what), 200);
  v_task := app.raise_task(p_type => 'renter_waiting_pickup', p_title => v_title,
    p_detail => left(format('Pickup %s at %s for the %s. Handover job: %s. Go now or call the renter, then take this To do so the alerts stop, and record the handover.',
                  app.fmt_at(b.pickup_at), app.booking_leg_place(b.id, 'pickup'), coalesce(app.vehicle_name(b.vehicle_id), 'car'),
                  coalesce((select u.full_name from users u where u.id = v_job.assigned_to), 'nobody assigned') || coalesce(' (' || v_job.status || ')', '')), 1000),
    p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id, p_priority => 'urgent', p_queue => 'fleet',
    p_dedupe => 'renter_waiting_pickup:' || b.id || ':' || extract(epoch from b.pickup_at)::bigint);
  select * into t from tasks where id = v_task;
  if t.id is not null and (t.assigned_to is not null or t.status <> 'open') then return v_task; end if;   -- a person took it
  perform app.staff_alert('renter_waiting_at_pickup', 'booking', b.id, v_bucket, v_title,
    format('Pickup %s at %s. Nobody has recorded the handover.', app.fmt_at(b.pickup_at), app.booking_leg_place(b.id, 'pickup')),
    jsonb_build_object('booking_id', b.id, 'booking_number', b.booking_number, 'assigned_to', v_job.assigned_to, 'task_id', v_task));
  for c in select phone from agent_wa_contacts where active loop
    perform app.agent_wa_put(c.phone, format('URGENT %s: the renter %s. Pickup %s at %s. Someone must go or call now, then take To do %s.',
      b.booking_number, v_what, app.fmt_at(b.pickup_at), app.booking_leg_place(b.id, 'pickup'), left(v_task::text, 8)),
      'pickup_wait:' || b.id || ':' || v_bucket);
  end loop;
  return v_task;
end $$;

-- calls and texts: two missed calls within an hour, or "I'm here"
create function app.tg_pickup_wait_phone() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_renter uuid;
  b bookings;
begin
  if new.direction <> 'in' then return new; end if;
  v_renter := coalesce(new.renter_id, (select t.renter_id from phone_threads t where t.id = new.thread_id));
  if v_renter is null then return new; end if;
  b := app.pickup_wait_booking(v_renter);
  if b.id is null then return new; end if;
  if new.kind = 'call' and new.missed
     and (select count(*) from phone_activity a where a.thread_id = new.thread_id and a.kind = 'call' and a.direction = 'in' and a.missed
             and a.started_at > now() - interval '1 hour') >= 2 then
    perform app.pickup_wait_alert(b.id, 'missed_calls');
  elsif new.kind = 'text' and app.renter_says_here(new.body) then
    perform app.pickup_wait_alert(b.id, 'here');
  end if;
  return new;
exception when others then
  raise warning '7382: pickup wait alert failed for %: %', new.id, sqlerrm;
  return new;
end $$;
create trigger phone_activity_pickup_wait after insert or update of missed on phone_activity
  for each row execute function app.tg_pickup_wait_phone();

-- the live chat: "there is no one here"
create function app.tg_pickup_wait_chat() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  cv chat_conversations;
  v_renter uuid;
  b bookings;
begin
  if new.sender not in ('visitor', 'renter') or not app.renter_says_here(new.body) then return new; end if;
  select * into cv from chat_conversations where id = new.conversation_id;
  v_renter := coalesce(cv.renter_id,
    (select r.id from renters r where (cv.user_id is not null and r.user_id = cv.user_id)
        or (nullif(cv.email, '') is not null and lower(r.email) = lower(cv.email))
        or (nullif(cv.phone, '') is not null and app.phone_e164(r.mobile) = app.phone_e164(cv.phone)) limit 1));
  if v_renter is null then return new; end if;
  b := app.pickup_wait_booking(v_renter);
  if b.id is not null then perform app.pickup_wait_alert(b.id, 'here'); end if;
  return new;
exception when others then
  raise warning '7382: pickup wait alert failed for chat message %: %', new.id, sqlerrm;
  return new;
end $$;
create trigger chat_messages_pickup_wait after insert on chat_messages
  for each row execute function app.tg_pickup_wait_chat();

-- every 5 minutes: repeat while nobody took it; raise it 20 minutes after the pickup when the renter contacted us
create function app.pickup_wait_sweep(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; n integer := 0;
begin
  for r in select b.id, case when t.id is not null then 'repeat' else 'no_handover' end as why
             from bookings b
             left join tasks t on t.task_type = 'renter_waiting_pickup' and t.booking_id = b.id and t.status = 'open' and t.assigned_to is null
            where b.status = 'confirmed' and b.handed_over_at is null and b.booking_type <> 'owner' and not coalesce(b.is_placeholder, false)
              and b.pickup_at between p_now - interval '3 hours' and p_now - interval '20 minutes'
              and (t.id is not null
                   or exists (select 1 from phone_activity a left join phone_threads th on th.id = a.thread_id
                               where coalesce(a.renter_id, th.renter_id) = b.renter_id and a.direction = 'in' and a.started_at > b.pickup_at - interval '30 minutes')
                   or exists (select 1 from chat_messages m join chat_conversations cv on cv.id = m.conversation_id
                               where m.sender in ('visitor', 'renter') and m.at > b.pickup_at - interval '30 minutes'
                                 and (cv.renter_id = b.renter_id or cv.user_id = (select r2.user_id from renters r2 where r2.id = b.renter_id))))
              and not exists (select 1 from tasks t2 where t2.task_type = 'renter_waiting_pickup' and t2.booking_id = b.id
                                and (t2.assigned_to is not null or t2.status <> 'open')) loop
    if app.pickup_wait_alert(r.id, case when r.why = 'repeat' then 'repeat' else 'no_handover' end, p_now) is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- 2. no "you're all set" before the handover is recorded
update program_settings set notify_trip_started = false where notify_trip_started;
alter table program_settings alter column notify_trip_started set default false;
comment on column program_settings.notify_trip_started is 'Booking start (0430): "you''re all set" when the pickup time passed and nobody recorded the handover. Off since 7382 (REQ-1274): a renter still waiting got it; renter_rental_started goes when the handover is recorded.';

-- 3. "ends tomorrow" only when the return is on the next Toronto day; and the sweep runs with the reminders
select pg_temp.patch_fn('app.notify_reminders_pre0970(timestamptz)'::regprocedure,
  $o$              and b.return_at <= p_now + make_interval(hours => s.notify_return_reminder_hours)$o$,
  $n$              and b.return_at <= p_now + make_interval(hours => s.notify_return_reminder_hours)
              and (b.return_at at time zone 'America/Toronto')::date = (p_now at time zone 'America/Toronto')::date + 1   -- 7382: "ends tomorrow"$n$);
select pg_temp.patch_fn('app.notify_reminders(timestamptz)'::regprocedure,
  $o$  v := app.notify_reminders_pre0970(p_now);$o$,
  $n$  v := app.notify_reminders_pre0970(p_now);
  begin
    v := v + app.pickup_wait_sweep(p_now);   -- 7382 (REQ-1274)
  exception when others then
    raise warning '7382: pickup wait sweep failed: %', sqlerrm;
  end;$n$);

revoke all on function app.pickup_wait_booking(uuid, timestamptz), app.renter_says_here(text), app.pickup_wait_alert(uuid, text, timestamptz),
  app.tg_pickup_wait_phone(), app.tg_pickup_wait_chat(), app.pickup_wait_sweep(timestamptz) from public, anon, authenticated;
grant execute on function app.pickup_wait_booking(uuid, timestamptz), app.renter_says_here(text), app.pickup_wait_alert(uuid, text, timestamptz),
  app.tg_pickup_wait_phone(), app.tg_pickup_wait_chat(), app.pickup_wait_sweep(timestamptz) to service_role;
