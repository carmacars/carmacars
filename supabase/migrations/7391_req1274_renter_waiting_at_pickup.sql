-- 7391 (REQ-1274, CC-10865 Dec 22): a renter stood at the pickup place for an hour, called 10 times and wrote "there is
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
--   4. A job given out without a shift (7305) goes only to a field person whose availability (field_availability) covers
--      the job's weekday and part of the day; nobody else (CC-10865's 7:00 am handover went to a person whose
--      availability had no Tuesday morning and who had no shift). A renter's handover, delivery, return or collection
--      within 2 hours that nobody has acknowledged (nobody assigned, or still "scheduled") sends the urgent alert
--      field_job_not_covered to the person on it and every Admin, every 30 minutes until it is acknowledged.
-- No applied migration is edited: functions are patched in place from their live definitions. SCHEMA_MARKER 7391.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7391: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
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
  raise warning '7391: pickup wait alert failed for %: %', new.id, sqlerrm;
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
  raise warning '7391: pickup wait alert failed for chat message %: %', new.id, sqlerrm;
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
comment on column program_settings.notify_trip_started is 'Booking start (0430): "you''re all set" when the pickup time passed and nobody recorded the handover. Off since 7391 (REQ-1274): a renter still waiting got it; renter_rental_started goes when the handover is recorded.';

-- 3. "ends tomorrow" only when the return is on the next Toronto day; and the sweep runs with the reminders
select pg_temp.patch_fn('app.notify_reminders_pre0970(timestamptz)'::regprocedure,
  $o$              and b.return_at <= p_now + make_interval(hours => s.notify_return_reminder_hours)$o$,
  $n$              and b.return_at <= p_now + make_interval(hours => s.notify_return_reminder_hours)
              and (b.return_at at time zone 'America/Toronto')::date = (p_now at time zone 'America/Toronto')::date + 1   -- 7391: "ends tomorrow"$n$);
select pg_temp.patch_fn('app.notify_reminders(timestamptz)'::regprocedure,
  $o$  v := app.notify_reminders_pre0970(p_now);$o$,
  $n$  v := app.notify_reminders_pre0970(p_now);
  begin
    v := v + app.pickup_wait_sweep(p_now);   -- 7391 (REQ-1274)
  exception when others then
    raise warning '7391: pickup wait sweep failed: %', sqlerrm;
  end;$n$);

revoke all on function app.pickup_wait_booking(uuid, timestamptz), app.renter_says_here(text), app.pickup_wait_alert(uuid, text, timestamptz),
  app.tg_pickup_wait_phone(), app.tg_pickup_wait_chat(), app.pickup_wait_sweep(timestamptz) from public, anon, authenticated;
grant execute on function app.pickup_wait_booking(uuid, timestamptz), app.renter_says_here(text), app.pickup_wait_alert(uuid, text, timestamptz),
  app.tg_pickup_wait_phone(), app.tg_pickup_wait_chat(), app.pickup_wait_sweep(timestamptz) to service_role;

-- 4. jobs given out without a shift only go to a person available then; an unacknowledged renter job near its time alerts a person
create function app.fx_avail_key(p_at timestamptz) returns text
language sql stable as $$
  select extract(isodow from p_at at time zone 'America/Toronto')::int || ':'
      || case when extract(hour from p_at at time zone 'America/Toronto') < 12 then 'am'
              when extract(hour from p_at at time zone 'America/Toronto') < 17 then 'pm' else 'eve' end
$$;
select pg_temp.patch_fn('app.fx_direct_pick(uuid)'::regprocedure,
  $o$   where app.is_field_person(u.id) and not app.academy_locked(u.id)$o$,
  $n$   where app.is_field_person(u.id) and not app.academy_locked(u.id)
     and exists (select 1 from field_availability a join field_jobs fj on fj.id = p_job
                  where a.user_id = u.id and app.fx_avail_key(fj.scheduled_at) = any(a.slots))   -- 7391: only a person available then$n$);

insert into staff_alert_rules (rule, label, grp, who, tier, topic, wired, hint, sort)
values ('field_job_not_covered', 'A renter''s job within 2 hours is not acknowledged', 'Field work', '{admin,assigned}', 'urgent', 'handovers', true,
        'Repeats every 30 minutes until someone acknowledges the job.', 16)
on conflict (rule) do nothing;

create function app.job_cover_sweep(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; n integer := 0;
begin
  for r in select j.id, j.kind, j.scheduled_at, j.assigned_to, b.id as booking_id, b.booking_number
             from field_jobs j join bookings b on b.id = j.booking_id
            where j.status = 'scheduled' and j.kind in ('handover', 'delivery', 'return_check_in', 'pickup_from_renter')
              and j.scheduled_at between p_now - interval '2 hours' and p_now + interval '2 hours'
              and b.status in ('confirmed', 'on_rent') and b.booking_type <> 'owner' and not coalesce(b.is_placeholder, false)
              and not (j.kind in ('handover', 'delivery') and b.handed_over_at is not null) loop
    perform app.staff_alert('field_job_not_covered', 'field_job', r.id, (floor(extract(epoch from p_now) / 1800))::bigint::text,
      left(format('%s: %s at %s, %s', r.booking_number, replace(r.kind, '_', ' '), to_char(r.scheduled_at at time zone 'America/Toronto', 'HH24:MI'),
                  case when r.assigned_to is null then 'nobody is assigned' else 'not acknowledged' end), 200),
      'Acknowledge the job in the field app, or give it to someone who can go. This repeats every 30 minutes.',
      jsonb_build_object('booking_id', r.booking_id, 'booking_number', r.booking_number, 'assigned_to', r.assigned_to, 'field_job_id', r.id));
    n := n + 1;
  end loop;
  return n;
end $$;
select pg_temp.patch_fn('app.notify_reminders(timestamptz)'::regprocedure,
  $o$    v := v + app.pickup_wait_sweep(p_now);   -- 7391 (REQ-1274)$o$,
  $n$    v := v + app.pickup_wait_sweep(p_now);   -- 7391 (REQ-1274)
    v := v + app.job_cover_sweep(p_now);$n$);
revoke all on function app.fx_avail_key(timestamptz), app.job_cover_sweep(timestamptz) from public, anon, authenticated;
grant execute on function app.fx_avail_key(timestamptz), app.job_cover_sweep(timestamptz) to service_role;

-- GUIDES 7391 START (generated by supabase/seed/gen-guides.mjs from docs/guides/content; do not edit by hand)
select app.guide_release_section('admin', 'fleet-and-listings', 'chapter', 'calendar-sync-with-turo-and-other-platforms', 'Vehicles is the fleet. Listings turns a car into a page on carmacars.ca in four steps: photos, covered plates, a review, and live on the site.

## Vehicles

**Cars** > **Vehicles**

1. Filter by status; More filters has who supplies the car, retired cars and the mode. Each row shows the plate, class, owner, mode, status, listing and daily rate.
2. Search by plate, model or owner. **Cars** > **Rates for many cars** changes the rates of many cars at once.
3. Open a car for its tabs: Overview, Rates, Fees and coverage, Calendar, Listing, and Owner, documents, tracker. The Tracker card links to Fleet tracking.

![](/guides/img/admin-08-vehicles-desktop-46461f49.jpg "desktop; size: 1440 900; address: carmacars.ca/admin/vehicles; pins: 1 74.3 31.1, 2 37.5 24.3, 3 48.6 52.4")

## Set a car''s rates and kilometres

Open the car, then the **Rates** tab. Everything on it saves together, in one step.

1. Type the four rates. Only the daily rate is needed: an empty weekend rate is the daily rate, an empty weekly rate is 6 days at the daily rate, and an empty monthly rate is 22 days.
2. Kilometres: keep **Use the defaults** (the kilometres a day in Settings, Kilometre choices, and the extra kilometre rate in Fee defaults for the car''s class), or choose **Custom for this car** and type them.
3. Check the deposit (the class default is filled in), and the delivery and pickup fees: each is one way, an empty pickup fee is the delivery fee, and 0 means not offered.
4. Read What renters pay under the fields: real prices for a weekend, a few weekdays, a week and a month, worked out the way bookings are priced. Press **Save the rates**.

| Rate | What it means |
| --- | --- |
| Daily rate | A price per day, for each day that starts on a Sunday, Monday, Tuesday, Wednesday or Thursday |
| Weekend rate | A price per day, not for the whole weekend: each day that starts on a Friday or Saturday. Friday 10 am to Sunday 10 am is 2 days at this rate; Sunday to Monday is a daily day |
| Weekly rate | The price for 7 days. Rentals of 7 to 29 days cost this for each 7 days, counted by the day. A 1 to 6 day rental never costs more |
| Monthly rate | The price for 30 days. A 7 to 29 day rental never costs more |

5. Lead-time pricing for this car, below the rates: **Program settings** (the tiers there), **Off for this car**, or **Its own tiers** (a table like the one in Program settings). Press **Save**.
6. **Price limits**, beside them: the lowest and highest daily rate the owner accepts. **This car** sets the car''s own; the owner''s line sets them for every car of that owner (a car''s own come first, field by field). Empty is no limit. Press **Save price limits**. Owners set the same limits in their portal.

> Good to know: Price limits hold the rental a day (after lead-time pricing, the non-refundable discount, a discount, a promo code or a price typed by hand; never fees, add-ons or tax) between the minimum and the maximum: one line, "Minimum daily rate for this car" or "Maximum daily rate for this car", brings it back. Never on an Owner Booking or a booking billed to an insurer. To price one request outside them, open its review screen, **More options**, tick **Allow a price outside the car''s price limits (Admin only)** and say why: it is kept on the booking and in the audit log. Untick it and the limits apply again.

> Tip: A problem shows on its own field, in words, as you type. When similar cars have rates, a line suggests them with Use these; it is only a hint. The same fields are on **Add a car**, so a car can be added with its rates in one pass.

## Fleet tracking

**Cars** > **Vehicles**, the **Fleet tracking** tab. Fleet staff have the same map as **Fleet map** in their menu; customer service, Sales and Finance open it from **Find a car** (**Car map**) and field staff under **Map**, read only: every staff member sees where the cars are, and only Admins and fleet staff mark alerts as seen. Every car on the same map as the Live map, with who has it. A car''s page and a booking''s page show **Where the car is** (or **No tracker yet**). Each owner sees the location and trips of their own cars in the owner portal, never the renter or the booking.

The page has five tabs: **Cars**, **Alerts**, **Trips**, **Events** and **Setup** (Admins only).

1. **Cars**: three numbers (on rent, moving, open alerts), the map, and the list. The map shows each car as its photo in a ring: green moving (the arrow is its heading), yellow engine on, blue parked, orange not reporting. The list shows each car''s name and state, with **Late** in red or a low tracker battery.
2. Press a car on the map or in the list for its card: the booking, the renter, when it is due back, last report, odometer, fuel, tracker battery, whether the tracker has the car''s power, and the trip under way.
3. **Alerts**: speeding, left Ontario, left your zone, still driving after the return time, low tracker battery, unplugged and not reporting. Each also comes to the bell and, with phone alerts on, under Urgent alerts. Press **Show** to see the car on the map, **Seen** when it is handled, or **Mark all as seen**. Seen alerts are folded under **Seen**.
4. **Trips**: each booking''s kilometres and top speed (red at the speeding level). Press the last trip to draw its route on the Cars map.

## Pair a tracker with a car

1. On the **Setup** tab, a new tracker that reports shows under **Trackers**, "Reporting, not on a car yet". Press **Pair**, choose the car and the install date.
2. Or press **Pair a tracker** and type its device ID (the IMEI or serial number on the tracker).
3. The install date starts the Tracker Fee on the owner''s invoice when the car has none yet. A replacement tracker keeps the car''s first date; the old tracker is taken off by itself.
4. **Remove** takes a tracker off a car (tick "faulty" for a broken one). The Tracker Fee is not changed.

## Tracking settings

On the **Setup** tab, open **Tracking settings**: the speeding level (140 km/h), the minutes of grace after the return time (15), the low battery level (20%), the hours before "not reporting" (6), the Ontario alert, and one optional zone (a name, its centre and a radius in km). History keeps a moving car''s position once a minute for 90 days, trips and alerts for 365 days (at most 365: the privacy policy keeps tracker data 12 months).

1. Demo mode (off): simulated cars drive the GTA''s highways here and on the Live map, for a demonstration. Nothing is saved. Turn it off before the trackers go live.
2. **Make the ingest key** (at the bottom of Tracking settings): the relay or tracker service signs every batch of positions with it. It is shown once; making a new one stops the old one at once.

> Tip: The Live map shows the same cars with its Fleet layer (tick Fleet).

## Tracker events, evidence and pound flags (release 48)

The **Events** tab of **Fleet tracking** (pound flags show there too when a car is at a pound). It is off until the trackers are installed: an Admin turns on **Tracker events** under **Setup** > **Tracker event settings and charges**.

On, each event makes one alert per car, kind and 30 minutes (never a flood), an evidence record, and a notice to the renter and to the car''s owner:

- **Speeding over 180, 220 or 300 km/h**: one record per event, at the highest limit reached, with that limit''s speeding charge of Settings > Program ($500, $1,000 and $2,500 plus HST by default). One event is one charge: 226 km/h is $1,000, not $500 plus $1,000. The renter is told what the Tracker recorded, the charge and the clause (rental agreement 10.5).
- **Over the speeding alert level** (140 km/h) and **harsh driving**: a friendly heads-up to the renter, no charge.
- **Left Ontario**, **driving after the return time**, a tracker unplugged or tampered with: a notice with the clause. No set charge.
- **Left Canada**: urgent, once per crossing. Admins and on-duty Fleet get an alert, an email and a text at once (always on), Fleet gets an urgent To do, and the renter is told that leaving Canada needs written approval (rental agreement 10.1). Leaving Ontario for another province or a state reaches the same people the same way.
- **Driving at night** (off unless you turn it on): staff and the owner only. The agreement sets no curfew.
- **At a pound**: see Pound flags below.

The **Tracker events** table shows each record: when, the car and booking, the speed and the map point, where it came from, how many readings it keeps, its seal (a SHA-256), the charge and the clause, and who was told.

1. To bill a speeding record, press **Charge** on its row (an Admin or Finance). The charge is added to the booking with the evidence record attached, and it is taken from the deposit first.
2. The record goes into the dispute pack by itself, with the notice the renter got.

**Pound flags**: a car whose tracker parks inside a pound lot''s radius for 20 minutes is flagged. Fleet gets an urgent To do and alert, Fleet and Admins an email, and the renter is told to call.

1. Call the lot (its phone and hours are on the flag), then the renter. Keep the receipts.
2. Press **Record the path**: the non-return charge ($1,000) or the theft recovery charge ($1,500) with the tow, impound and storage costs, **Recovered, nothing to charge**, or **Not a pound**. Write what happened.
3. A charge still waits for its other evidence (the final late notice, the receipt) like every fee.

**Pound lots**: the known Ontario lots, with name, address, phone and hours. It starts with the lots the Toronto and Peel police publish.

1. Press **Find the pins from the addresses** once; a lot with no pin cannot flag a car.
2. **Edit** a lot to add its hours, fix its details or type its pin, and tick **I checked these details with the lot**.
3. **Add a lot** for any other pound you know of.

> Note: The renter''s notice about a charge is always sent. The renter can mute the heads-up, and the owner can mute their alerts, in their own notification settings.

## The listing pipeline

Open **Cars** > **Listings**. A draft waiting for review shows Needs review.

1. Each row shows the car, plate, state, photos and the work done on it so far.
2. Press **Start a listing** to begin one for a car that has none.
3. Open a car to review it.

![](/guides/img/admin-09-listings-desktop-970819b6.jpg "desktop; size: 1440 560; address: carmacars.ca/admin/listings; pins: 1 53.5 37.0, 2 87.2 21.1, 3 32.6 37.0")

## Review a listing

1. Steps to go live shows four numbered steps: **1 Photos** (how many of the required photos are in, 14 for most cars, 13 for a two-seater with no rear seats), **2 Cover plates**, **3 Review** and **4 Live on the site**. Each says what it needs and has one button to where it is done; the step to do now is in red. A step that stopped (a photo edit or the copy) shows under them with **Retry**.
2. Similar cars on file lists possible duplicates. Press **Not a duplicate** or **Same car**. An open flag does not keep the car off the site; only Same car does.
3. The copy is written by itself from the car''s facts and published when it passes the checks: nothing to type. To change a line, press Change; that field is then locked and kept by every new version.
4. Under Photos, each public photo shows its plate state: Plate not checked, Plate covered or No plate visible.

![](/guides/img/admin-10-listing-review-desktop-352745fd.jpg "desktop; size: 1440 1100; address: carmacars.ca/admin/listings/704abf3d-8905-443d-a157-d52769cf7449; pins: 1 20.6 16.6, 2 86.1 47.5, 3 19.9 106.8, 4 74.9 106.8")

## Cover the licence plate

The plates are checked by themselves. Every photo is looked at by the vision model within the day''s free AI share: a plate it finds is blurred so no character can be read (the photo shows Covered automatically, with how sure it was), a photo with no plate is marked No plate visible (No plate seen automatically), and a photo it is not sure of stays Plate not checked for you. While photos wait, the Photos card says how many. A wrong decision: press **Undo** on the photo (the photo as it was comes back, Plate not checked), or **Not a plate: no plate visible** on a cover put where there is no plate.

To cover a plate yourself, press **Cover the plate** on the photo. The editor opens right under it.

1. Check the box over the plate, or press **Suggest the plate**.
2. Drag over a plate to draw a box. Drag a box to move it, or its corner to resize it.
3. The plate is blurred so no character can be read, only over the plate itself, with rounded corners and a soft edge. Nothing is drawn on a plate. A car with no front plate gets no box there. The studio photos Gemini makes have no plate at all: it is taken off cleanly, and a bumper without a plate is left as it is.
4. Press **Save the covered photo**. **Clear the boxes** starts over.
5. No plate in the shot? Press **No plate visible on this photo**.

![](/guides/img/admin-11-plate-editor-desktop-4219ad93.jpg "desktop; size: 690 703; address: carmacars.ca/admin/listings/704abf3d-8905-443d-a157-d52769cf7449; pins: 1 42.5 83.8, 2 49.6 29.9, 3 4.3 77.4, 4 15.5 83.8, 5 18.1 91.2")

> Tip: The covered photo replaces the public one; the original is kept privately. Keyboard: N adds a box, the arrows move it, Shift and the arrows resize it, Delete removes it.

## Publish

1. A real car that is not on the site is a line on To do: press **Set rates and publish**. The daily rate is filled in (the car''s own, or the suggested rate from similar cars or the class); change it if you like and press **Publish now**.
2. On the car itself, the Listing tab has **Publish now**; each open item of its checklist has a button to where it is done.
3. From a listing review: press **Approve and publish**, **Approve, publish later**, or **Send back** with what to fix.

> Watch out: The plate check never holds a car back: a real photo whose plate is not checked stays private (the other photos, or the sample photos, show instead) and goes public by itself once its plate is covered or marked not visible. Listings already live show "Plate not checked" on such photos.

## Photos filed under the wrong shot, and interior windows

1. On the Photos card, each shot lists its photos. A photo filed under the wrong shot: press **Remove** under it, then **Remove it**. The shot is free again: take or pick the right photo. The removed photo is kept privately and the removal is in the history. A live listing''s photos change in the review instead (Reject).
2. Dashboard and seat photos: what shows through the windows is replaced by the studio background when the cut is clean (a quality check: some but not most of the frame seen through, high in the frame, a few clean regions, sharp edges). Otherwise the windows are blurred, and the photo is marked windows blurred. Nothing to do.
3. A car with 2 seats or fewer needs no Rear seats photo.

## A listing without photos yet: sample photos

A car can be listed before its photos are taken. Until then the site shows a sample photo.

1. Submit the listing without photos. The listing copy is still written for you from the car''s details.
2. The car page and the car''s card show a sample photo, captioned "Sample photo", so renters know it is not this car. Staff see "Using sample photos" on the car and in Listings.
3. Publishing does not wait for a plate check: a sample photo has no plate.
4. Add the real photos when they are taken. Once real photos are approved they replace the sample at once; nothing else to do.

## Sample photos

**Settings** > **Sample photos**. The pictures a car shows until its real photos are in.

1. Every body type has a built-in picture (sedan, SUV, truck, van, coupe, hatchback, electric car).
2. Add your own: choose the Body type, and a Make and Model if the photo is of that exact model, pick the Photo, and press **Add the photo**.
3. The most specific photo wins: make and model, then make and body type, then body type. **Turn off** or **Delete** a photo you no longer want.
4. Cars using sample photos lists the cars still waiting for real photos. Each real car showing sample photos is also a line on To do, with **Add photos**.

![](/guides/img/admin-36-sample-photos-desktop-55c64070.jpg "desktop; size: 1440 812; address: carmacars.ca/admin/settings/sample-photos; pins: 4 26.8 28.9")

## Publish now, and new cars published by themselves

Nothing between a new car and the site has to be finished first: the car goes on the site, and what is still open shows on its checklist.

1. **Settings** > **Program**, **Publish new cars automatically** (on by default): a new real car goes on the site by itself as soon as it has its year, make and model and its rates, when it is added with rates, when its rates are saved, when it is added for an owner, or when an owner''s application is approved.
2. Otherwise open the car: its Listing tab says why it is not on the site and has **Publish now**. A car with no rates yet is published with the suggested rates (similar cars, else the class defaults in Program settings); change them later on the Rates tab.
3. Every real car has its listing from the moment it is added, as a draft. It shows in Listings and in Not on the site yet until it is published.
4. An owner''s own application waits for your decision before its car is published by itself; Publish now still works.
5. A car taken off the site by staff, or scheduled for a later date, is never published by itself: press **Publish now**.

## The checklist: what is still open on a listed car

Open items never stop publishing. They show as warnings on the car''s Listing tab and after Publish now.

| Item | What it means |
| --- | --- |
| Paperwork | Ownership permit, registry forms, agreements signed, Forms C and D, upfront payment, registry visit, tracker, safety certificate |
| Insurance | Not on the fleet insurance policy yet: the car can be booked, but not handed over |
| Details | Colour, body, seats, gearbox: the car page leaves out what is missing |
| Photos | No real photos: sample photos stand in. A photo whose plate is not checked stays private until it is |
| No VIN yet | A car added by its plate alone: add the VIN when you have it |
| Possible duplicate | An open flag in Similar cars. Only Same car keeps the car off the site |
| Owner terms | The management fee (Revenue Share) and fees not set: a request uses the owner''s terms or the standard grid |

## The fleet policy rule at handover

A program owner''s car is listed and can be requested, offered and paid for while its paperwork is open. It is never handed over until the insurer confirms in writing that it is on the fleet insurance policy.

- Staff see a warning on a request and an offer for a car not on the policy yet.
- The handover refuses the car until the insurer''s confirmation is recorded (Owners and onboarding). The field app says so on the job.
- Only real states keep a car off the site: retired, left the program, out of service, Turo only, bookings turned off, a self-managed owner in arrears, or a paused listing.

## Cars on sample photos

**Cars**, **Listings** ends with **Cars on sample photos**: each real car whose page still shows sample photos, with its newest handover photos (the check-in and check-out photos field staff take).

1. Where a handover photographed the car, press **Use the handover photos**. They go into the car''s listing as if taken on the capture screen.
2. When every required shot is there, the listing is submitted: Gemini makes each photo from the original, then the listing waits for your review like any other.
3. A car with no handover photos yet gets them at its next handover, or press **Start a listing** and take them.

> Good to know: The listing photos use no Cloudflare image processing: Gemini makes every photo and the site makes the sizes.

## A car''s registration and documents

Open the car, then **Owner & documents**. The **Registration** card:

1. Correct the **VIN** (it is checked: 17 characters, the check digit, not on another car; decoded again for the body style and trim), the **Year** and the **Body style**.
2. Type the **Ontario permit number** and the date the **Plate sticker expires**. Fleet gets a task 30 days and 7 days before; save the new date after the renewal and the task closes.
3. Under **Documents**, choose the kind (**Ownership permit**, Safety Standards Certificate, owner''s insurance, other), pick the photo or PDF and press **Upload**. The ownership permit clears that item of the owner''s checklist.
4. For the **Safety Standards Certificate**, also type its number, the date it was issued and the date it expires. Fleet gets a task 30 days and 7 days before it expires; upload the new certificate with its dates and the task closes. It is a document on the car, not a service record, and nothing is billed to the owner.
5. **Add a car** requires the ownership permit (the registration) under **Documents**; the Safety Standards Certificate is optional. The permit is emailed to the insurer from the Blind Spot address and fills in a missing plate or VIN. Cars without one are listed on **Ownership documents** (the Fleet To do opens it): choose all the permits at once and each is filed on its car. Set the insurer''s email for new cars on **Incident cards**, in the policy form.

## A car added under the wrong owner

Open the car, Overview, **Who supplies the car**, **Move to another owner**. Choose the owner, or **CarmaCars (owner not known yet)**: the car becomes a company car, with no owner schedule or terms.

- The car''s unsigned owner application and vehicle schedule are withdrawn (kept in the history), and its draft owner invoices are deleted. Nobody is notified.
- It is refused once anything for the car is signed, issued, paid or on a statement.

### The VIN from the car, not typed

Every VIN field (Add a car, Add a car for an owner, the car''s **Registration**, **Start a listing**) has **Scan the barcode** and **Photo of the VIN**. Scan the barcode in the driver''s door frame or at the bottom of the windshield: the phone''s camera reads it by itself. Or take a photo of the VIN plate or sticker: the barcode in it is read first, else the photo is read for the printed VIN. The VIN is checked (17 characters, the check digit; I, O and Q become 1 and 0) and decoded as when you type it. Check it against the car before saving.

### Photos in any order

**Add photos** on the listing takes any number of photos at once from the camera roll. Each is sorted to its shot by itself (front three-quarter, sides, rear, dashboard, seats and the rest); a shot that already has its photo sends the new one to the extra photos, so nothing is replaced by accident. The shots are a guide, not a rule: a listing is complete with 10 photos that can go on the site and one outside photo for the cover. Outside photos get the studio background: the car is cropped to its edges and placed big in the frame with its wheels on the floor and a soft shadow under the tyres, and any corner watermark or caption beside the car is left out. Inside and detail photos are kept as taken; when one has a watermark, a logo or caption text on it, the edge with the mark is cut off by itself, and a photo whose mark cannot be cut off (one in the middle) stays off the site until you replace it. **Cover the plate** opens on every outside photo with the plate box suggested; check it and save.

Outside photos made before the newest framing (the car small in the frame, or without the model''s name behind it) are made again with **Frame the outside photos again** above the photos of the listing, then **Yes, frame again**. The cover and the main outside views get the model''s name lettered behind the car, as on the sample photos (for example CLA, C CLASS, AMG GT). The photos leave the site until their plates are checked again: the plate box is suggested on the new photos; check each and cover it. On a published listing each goes back on the site once its plate is checked.

## Showroom photos

Outside photos go in the CarmaCars showroom by themselves. When a real photographed room is stored (dealership or studio photos licensed for commercial use, fetched once from Wikimedia Commons with their author and licence kept), the car stands in it: about 70% of the width, its wheels on the room''s floor, a soft shadow and a faint reflection under it, its light matched to the room, and no sign or lettering on the real wall. Program settings > Listings has the switch (Photographed showroom rooms, on), the car''s width and the cut-out quality floor: a cut-out that is not clean enough (pieces, a blurry or ragged edge) is never placed in a room, the real photo is used instead (its plate covered as usual) and the photo says so. Without a stored room it is the drawn dark showroom: a simple dark dealership with linear lights in the ceiling, a slatted wood wall between two light strips with a big lit CarmaCars sign, and a polished dark floor with the car''s reflection and a shadow under each tyre. Every angle of a car is in the same room, and the cover has the model''s name in metal letters on the wall under the sign. The image model may relight the car or turn it slightly; a photo that shows another car, model or colour is not used. **Settings** > **Program settings** > **Listings** has the switch (Showroom photos, on), the image model that makes the photos look photographed, and its daily limit. Past the limit, or when the image model is not available, the site makes the showroom itself for free, and the photo says why under it.

- A car whose photos were made on the black studio: press **Apply showroom to this car** above its photos, then **Yes, apply**.
- Every car at once: **Listings** > **Showroom photos** > **Apply showroom to every car**, then **Yes, every car**.
- Under a photo in the showroom: **Redo** makes it again, **Back to the original** puts back the version before the showroom.

A car that stays where it was keeps its plate check. When the image model made the photo, check the plate again: the photo is off the site until you do. Photos made in the first showroom are made again in the new one with **Apply showroom to this car** or **Apply showroom to every car**.

## Failed photos

The site makes the photo sizes itself: the image service is asked only to cut the car out (**Settings** > **Program settings** > **Listings**: the switch to let the image service make every photo step is off). When the image service is busy or over its allowance, the photo still goes on the site from the original and is made again later. A listing marked Failed has **Retry failed photos** in its note; **Retry failed photos** at the top does every listing. They are made again a few at a time, and the listing leaves Failed when they are done.

## The primary photo is always the front exterior (release 43)

The first photo of every car on the site, in the cards, the feeds and the Marketplace kit is its exterior at the standard angle (front three-quarter, in the dark showroom). An inside photo is never ahead of an outside one, and the cover mark follows by itself whenever photos are added, made again or reordered.

- **Primary photo is not exterior** is a flag and a filter in **Cars** > **Vehicles**: it marks a car whose first photo is an inside one because its best outside photo is not on the site yet, or it has none. Add or approve an outside photo and the flag clears by itself.
- **Make the photos in the Gemini studio** on the car page makes every photo of the car again from its original with Gemini, and generates its missing angles. A photo Gemini cannot make well stays off the site, flagged. It needs the image model switched on in Program settings, Listings.
- The same press checks the car''s **Other detail** photos again: an outside view filed there is moved to the outside photos (the front three-quarter becomes the first photo) and made in the showroom. This is what clears the flag on a car that showed nothing to redo.
- Every outside photo has the same room behind it: Gemini replaces the whole background from the original photo.
- Every plate is blurred; nothing is drawn on it and there is no text anywhere else. Inside photos stay sharp from front to back.
- **Redo every car with Gemini** (Listings, Showroom photos; Admin and Fleet) is the same as **Redo every car** on the Photo standard card.

## The photo standard: every photo made by Gemini (release 45)

Every listing photo is made by Gemini from the original photo, never from a cut-out. Outside photos get their whole background replaced by the CarmaCars showroom, with nothing of the place they were taken in left. Inside photos are cleaned up (no clutter) and sharp from front to back. Every plate is blurred so no character can be read; no plate is drawn and there is no text anywhere else on the photo.

- **The check.** A second Gemini look compares each new photo with the original and refuses it when the old background shows, the car is warped, another colour or model, has parts added or missing, a plate can be read, or there is text anywhere. The site also checks the edges are the dark showroom. A refused photo is made again, twice; then it stays off the site and is counted as flagged.
- **Missing angles.** Every car shows the standard set: front three-quarter, front, side profile, rear three-quarter, rear, dashboard, front seats, rear seats and trunk. An angle the car has no photo of is generated by Gemini from the car''s own photos, in the same showroom, and marked **AI generated** on the listing (staff only). A real photo of that angle replaces it by itself.
- **The order.** The front three-quarter is always first, then the other outside photos, then the inside ones. A car whose first photo would be an inside one shows no photos and cannot be published until it has an outside one; its front three-quarter is generated first.
- **By itself.** Every 5 minutes the job brings the next cars to the standard, newest listed cars first, until every car is done (about a day for the whole fleet). A photo already at the standard is never made again unless you ask. **Program settings** > **Listings**: the daily Gemini limit (2000 calls), the calls kept for new uploads (50) and the switch.
- **Listings** > **Photo standard** (Admin and Fleet) shows each car: photos at the standard out of all, AI angles, flagged photos and the last run. **Redo this car now** makes all of its photos again at once; **Redo every car** makes every photo of every car again. **Make the photos in the Gemini studio** on a car page does the same as Redo this car now.

## The first photo: plain, with a model, or a flyer

On a listing, under **First photo**, choose what shows first on the site and in the Marketplace kit. Switch any time; the other photos stay as they are.

- **Plain car**: the cover photo as it is (the default).
- **With a model**: a car-show photo made by the image model, with a fully clothed adult model beside the car. It needs the image model; until it is made (or when the image model is not there) the plain cover shows, and the listing says why.
- **Flyer**: the cover photo with a band like a printed flyer: the car, the price a day from its live rates, the call to action, a badge and the logo. When the price, the words or the cover photo change, it is made again by itself within 10 minutes; the plain cover shows meanwhile.

**Make it again** makes the chosen one again. The words of the flyer and the description of the model are in **Settings** > **Program settings** > **Listings** (First photo "flyer" and First photo "with a model"); {car}, {price}, {weekly} and {monthly} are filled for each car.

## Marketing photos in other scenes

For Marketplace and social posts, a car''s outside photos can be made again in other scenes. The website keeps its own photos in the dark showroom: a marketing set never replaces them.

1. On a listing, under **Marketing photos**, choose a scene, or **Mix: a different scene on each photo**, and press **Make the marketing set**.
2. The copies show as they are made. The dark showroom and the plain white studio are made by the site when the image model is not there; the photographic scenes (a bright showroom, a city street at night, the Toronto waterfront, a parking garage, Highway, a scenic road, Brick building) need the image model, and say so on the copy when it is not there.
3. **Download (ZIP)** takes the set; the Marketplace kit''s **With scenes (ZIP)** takes the same set.

**Settings** > **Program settings** > **Marketing scenes** lists the scenes. A scene made in a real place has a photo of that place: Brick building picks its photo by itself: the widest outside photo, as taken, of the shareholders'' own cars. To use another, press **Change the reference photo** and pick one (the shareholders'' cars'' photos come first), or upload one. The scenes'' names and words are in the **Marketing scenes** setting.

## Extra photos

A photo that fits no shot is an extra photo. Under the shots, **Extra outside photos** (put on the studio background) and **Extra inside and detail photos** (touched up) each take any number at once. They count toward the 10 photos, get the same plate check, and come after the standard shots on the car''s page.

1. In the review, **Extra photos, in their order on the car page** lists them.
2. Drag a photo by its handle (⋮⋮), or press **Earlier** or **Later**.
3. Press **Save the order**.

## Fix a cut-out

When the background removal cuts badly (a mirror or a wheel missing, background left beside the car), press **Edit the cut-out** under the outside photo.

1. **Cut-out** shows the car over the photo as taken, shown faintly. Choose **Erase** and brush over what should go, or **Restore** and brush over what the cut-out took off. Set **Brush size** and **Zoom**; when zoomed, **Move the view** pans. **Undo** takes back the last stroke.
2. **On the studio** shows the car on the studio background. Drag the car to move it and use **Size** to make it larger or smaller. **Centre and full size** puts it back.
3. Press **Save as a new version**. The photo is made again in about a minute; the version before and the photo as taken are kept. **Reset to the automatic cut-out** starts again from the automatic one.

> Good to know: If the car did not move, the plate check carries over: a photo marked no plate visible stays so, and a covered plate is covered again on the new photo when the review is open. If the car moved, check the plate again. A photo made before cut-outs were kept shows **Make the cut-out** first; the editor opens by itself when it is ready.

Every photo also gets a light touch-up by itself (exposure, levels, a little contrast and colour, mild sharpening), never enough to change the paint colour or hide a scratch. Turn it off for one photo with **Use original colours** under it (the photo is made again; approve it again), or for every photo in Admin > Settings > **Program settings** (Listings) with **Auto-enhance listing photos**. The photo as uploaded is always kept.
## Import photos from a Google Drive link

The owner often hands over a car''s photos as a public Google Drive folder, or one big folder with a folder per make and then per car. You do not download them: paste the link.

**One car.** On the car''s listing, under the capture, **Import photos from a Google Drive link**. Paste the folder link (shared with Anyone with the link) and press **Import the photos**. Every photo in the folder, and in the folders inside it, is added to this car as if you had pressed Add photos: each is sorted to its shot (else filed as an extra photo, in file-name order), put on the studio background and checked for its plate. The box under the link, **Submit the listing for processing when its photos are in**, is on by default.

**Many cars.** **Cars** > **Import photos from Drive** (a button on Vehicles). Paste the top folder''s link and press **Read the folder**. The page walks every folder and proposes a car for each folder that holds photos, from the year, make, model, colour and plate in the folder names (the make folder above counts; 01 Motors partner cars come first). Check the table: tick or untick **Import**, change the car in the list (the likely cars come first), leave out a folder with **Do not import this folder**. A line marked **Check this one** matched two alike cars. Then press **Import N photos from M folders**.

1. The page follows the import by itself. You can leave it and come back: it runs in the background.
2. The end shows the summary: imported, skipped and failed, and why for each (a file over 15 MB, a file that is not a photo, the same photo already on the car, a folder not shared).
3. **Try the failed photos again** takes only the ones that failed. Pressing Import on the same link again never adds a photo twice: a Drive file already on the car is skipped, and so is the same picture under another name. A photo you took off the car can be imported again.

> Good to know: JPG, PNG, HEIC and WebP only (HEIC and WebP are made JPEG first). At most 15 MB a photo, 600 photos, 400 folders and 4 GB in one import. Drive is asked politely, one photo at a time; a big import takes a while.

> Good to know: Without a key, Drive shows only the first 50 files of a folder on its public page; a folder with more is read in full when Drive allows it. In **Settings**, the **Photo import from Google Drive** box takes a Google API key with the Drive API on (after it is saved only its last 4 characters are shown, and it is never written to the change log): with it, folders of any size are read and photos download without Drive''s warning pages.

## Test bookings and deleting a car

1. On a booking made only to try the site, press **Mark as a test booking** (Admins only; the reason is optional). **Make it a real booking again** undoes it.
2. A car whose bookings are all test bookings can be deleted: the test bookings and their test payments go with it, and a copy is kept in the archive of deleted requests.
3. A car with a real booking cannot be deleted.

## Pickup from owner and return to owner (release 28)

On a car''s page, **Pickup from owner and return to owner** records the car''s condition when CarmaCars picks it up from its owner or gives it back: the date and time, km, fuel, many photos at once with the suggested angles, and notes. **Add photos** adds more to a record later. The owner sees these records read only on the car''s page in their portal. They are the baseline condition for any dispute.

## Incident cards (release 34)
**Cars** > **Vehicles** > **Incident cards** prints the card for each car: what to do in an accident or a breakdown, the support number from Settings, a roadside number when there is one, a QR code to report it in the app, and the fleet insurance slip. Open a car and press **Incident card** to print only that car; on the list, **Print all cars** prints them all, two cards to a Letter page with crop marks, ready to laminate. Under Fleet insurance policy press **Add the policy** (the insurer, the policy number, the dates, the named insured, the roadside number on the slip) and choose the uploaded slip if you have one: it is printed as it is, otherwise the fields are. The card never shows a premium. Fleet staff print the same cards from their portal.

## Field jobs, shifts and who gets a job

**Cars**, then **Field jobs**, is the board Fleet uses, with every action Fleet has. Shifts are paused (release 50): none is published by itself (Program settings, Shifts published by themselves, off), the open shifts nobody claimed were cancelled, and the claimed ones stay with their jobs. **Publish shifts** still adds one by hand. A job goes on a shift somebody works first (a person on it who has passed the academy basics), else on an open shift; a job on a shift nobody works moves within the hour once a worked shift is near. A job with no shift near that starts within two days goes straight to the least busy field person who may work, without a shift, and they get the job notice; a later one stays unassigned, and those with nobody to work them give Fleet one To do, **field job(s) have no shift anybody works**. Every job still goes on a shift and to its person (Who gets an automatic job: the least busy): a shift of its own day first; on a day without one, a pickup goes on the shift before it and a return on the shift after it; work not done when a shift ends moves to the next shift every hour. Switched back on, shifts are published by themselves from the shift template (one shift of 10:00 to 17:00 every second day by default, 14 days ahead, only forward from the latest shift), with a shift of its own for any handover or return no shift covers, and a shift you cancel is not published again. Field staff take them. **Missing check-in and check-out**, on the same page, lists every past rental without its photos and readings, with **Give to field staff**. Jobs go on shifts, not on people: each job is put on the shift covering its time (or that day''s), whoever holds the shift does it (several people share the jobs, least busy first), a shift nobody holds keeps its jobs for whoever claims it, and work lands only on days with shifts (work due on a day without shifts moves to the day before, or to the next day with shifts when it comes in on the day; the booking''s own times never change). A booking whose handover or return falls on a day with no shifts shows a warning on the board and on the booking. **To a shift** moves a job to another shift. You can give a job to a field person on a shift that day or to an Admin, take it off with **Unassign** (tick **Tell them** to let them know), and an Admin who holds a job opens it on the field portal. A person who has not passed the academy cannot be given a job or take a shift. A shift with jobs and nobody on it within 24 hours alerts Fleet and the Admins once.


### Shifts in your Google Calendar (release 50)

In Settings > **My profile** (and at the bottom of **Field jobs**), **Add shifts, townhalls, interviews and Admin calls to my calendar** gives you a private calendar link with every field shift, 14 days back to 60 days ahead: the day, the start and end (Toronto time), who claimed it or Open, the tasks on it and a link back to it. It also has the weekly townhall and the weekly Admin call (the next 8 of each) and every booked interview call with its time, the applicant''s first name, the role and the call link. Each booked interview call also comes to every Admin once as a calendar invite by email, and again only if its time changes.

1. Press **Add to my calendar**.
2. Press **Google Calendar**, then **Add** in Google. Or **Apple Calendar** or **Outlook**, or **Copy link** and add it in another calendar app by URL.
3. Google and Outlook refresh a subscribed calendar on its own schedule, every few hours, so a change can take that long to show.
4. Keep the link to yourself. **Regenerate link** makes a new one and stops the old one; **Turn off** stops it.

## Every view generated from the car''s photos (release 47)

Every car shows nine generated views in the order of the sample photos: front three-quarter (always first, the cover), side profile, rear three-quarter, front, rear, dashboard, front seats, rear seats and trunk. Gemini makes each car from references; the site puts it on the same dealership background, so every car stands in the same room.

- **What Gemini is sent.** The car''s listing photos (its exact colour, trim and wheels); when it has none of that side (outside or inside), its newest check-in and check-out photos instead (only as references: they are never shown on the site). Then the sample view of that angle (for the camera position only) and the stock photo of the model. Gemini makes the car alone on a flat key colour; it never draws the room. Plates taken off, no text, no logos added.
- **The check.** A second Gemini look compares the result with the real photos (same car, colour, wheels and trim, nothing warped, not a render) and with the angle. A refused view is made again, twice, told what was wrong; still refused, it is flagged (release 50: only views that passed are on the site).
- **The real photos.** They stay in the car''s record and on the Admin car page, marked as they were; the site shows the generated view of an angle in place of the real one only once it has passed. Generated views are marked **AI generated** for staff only.
- **By itself.** Every 5 minutes the job takes the front three-quarter of every car first (newest listed first), then the other angles, within the daily Gemini limit (about a day for the whole fleet). **Program settings** > **Listings**: the switch for the generated views.
- **Listings** > **Photo standard** shows each car''s **Generated set** (views made out of nine, being made, flagged, and "from check-in photos" when those were used). **Redo this car now** and **Redo every car** make the generated views again too; the views on the site stay until the new ones pass.
- **Showroom background plates** (**Program settings**, Admin): the room for front, side and rear views. Gemini made them once and a second look confirmed each looks like a real photo. Upload a real photo of a showroom (empty floor in the middle, no people, cars, signs or logos) to replace one or all three; **Make a new one** has Gemini make it again.

## The studio set: every car photographed the same way (release 48)

Every car gets the same nine views, as if all were photographed in one studio on one day: the same angle, camera height, lens and framing for each view, the car facing the same way as the sample covers (the front three-quarter and the side with the nose to the left), plates taken off cleanly, the car itself unchanged.

- The scene: every car stands in the same scene so the covers line up as you scroll: the dark dealership with the CarmaCars sign on the wall by default, with the model''s name on the wall behind the car on the first photo. **Program settings** > **Listings**: the scene for every car. On a car, **Studio photos** > **Scene** picks another for that car only (highway, brick building and the other marketing scenes).
- No photo of an angle? Gemini makes it from the car''s other photos. A car with no photo at all gets its outside views from the stock photo of its model, in its own colour.
- One set everywhere: once a car''s front three-quarter is made, the site shows only its made views, in the standard order, the front three-quarter first: the same photo on the home page, the search cards, the car page, the partner feeds and in the sitemap. The real photos stay in the car''s record.
- The check: Gemini checks each view against the car''s own photos: the same car (model, colour, wheels), the right angle, the nose the right way, the old background gone (the site also measures it), no readable plate. Smaller doubts (framing, a part the photos do not show) stop only the first two tries.
- On a car, **Studio photos** shows each view beside the car''s own photos of that angle, marked **AI**. **Make again** makes one view again; **Take off the site** and **Put on the site**.
- **Listings** > **Photo standard** shows the fleet''s progress: views made out of all, cars with their studio cover, and about how many days are left at Gemini''s daily limit.
- Marketing set: **Make the marketing set** uses the studio views (the same angle and cover as the site) in the scene you choose, plus up to three lifestyle shots: an adult model with the car, styled like a luxury car advert, always fully dressed and tasteful. Each is marked **AI**; tick **In the ZIP** for the photos you want in a post. A lifestyle shot Gemini declines is skipped.
- Background plates (**Program settings**, Admin): one set per scene. Choose the scene, then upload a real photo of the place to replace one or all three.

## Studio renders first (release 48)

- Every car gets the full studio set made from its own photos: same colour, wheels and trim, the same framing for every car.
- On the site the views come first, in the sample photos'' order: front three-quarter (the cover), side profile, rear three-quarter, front, rear, dashboard, front seats, rear seats, trunk. Up to six of the car''s real outside photos follow, each cut out on the same dealership background. The real photos themselves stay in the car''s record.
- A render goes live as soon as it passes the photo check. There is no approval step. To change one, open the car, **Studio photos**, then **Make again** or **Take off the site**. Taking the side profile off makes the next render the cover.
- The car page says **Rendered photos** above the gallery, with **See its real photos**.
- New cars get their renders by themselves. To do every published car now: **Listings**, **Photo standard**, **Render every published car**. The line beside it shows how many cars are done. It works within the image model''s daily limit.
- When a car''s set is live, the owner gets an email and an alert ("Your car has new studio photos"), and Fleet gets "Studio photos live" in the next digest. Look the photos over.
- The Cars filter lists one model per family (for example CLA-Class or 3 Series). The trim shows on the car. A car whose model family is not recognised is listed in **Data health**: fix the typo, or ask for the family to be added.

## One look: studio renders only (release 50)

- Once a car has a studio view that passed, the site shows its studio views: the car page, the cards, the landing and area pages, the partner feeds, the social preview image and the car picture in emails. The car''s own photos are shown only cut out on the studio background.
- The studio (R50 hotfix 2): the site checks that the background is one flat key colour and the whole car is in the frame, before anything else is paid. Then Gemini checks the car, the view, the way the nose points and the plates against the real photos. Then the site cuts the car out and puts it on the dealership background with the CarmaCars sign, at its view''s size and place. The background is one image, exactly the same for every view of every car (no car name on the wall).
- The views are exactly the sample photos'' angles, in the same order: front three-quarter (the cover), side, rear three-quarter, front, rear, dashboard, seats, wheel. A view the car has no photo of is made by Gemini from the car''s other photos (its listing photos, else its check-in and check-out photos), the same paint, rims and trim. Then up to six of the car''s real outside photos follow, each cut out on the same background. A refused view is made again, told why, after 20 minutes, then an hour; after three tries it is flagged with the reasons on **Photo standard**.
- Home, heroes and sample cards: where a section or a card shows a sample car, a real car takes its place only as a cutout (the car alone on the section''s own picture, or on the studio background on a card), never its full photo with its background.
- The cost guard: Each Gemini image counts in the daily photo budget (Program settings). One view gets at most 3 image calls a day. When the last 24 hours took more than 8 image calls for each view that passed, the studio pauses for a day and the Admins get an alert. **Photo standard** shows the calls, the spend and the pause; clear **Listing photo r48 paused at** in Program settings to start again sooner. A Gemini check that gives no verdict is recorded with its cause (the error Google sent, an answer cut off, or no answer in time).
- No view passed yet: the car shows its photos as before (its own photos, or the sample photos with their caption), never the empty studio. Its own photos stay in the car''s record, for the views and for staff.
- **Studio grid.** **Listings** > **Photo standard** > **Studio grid** shows every published car''s views side by side, with **Live**, **Being made**, **Gate refused** or **Flagged** and the reasons, so a view that drifts from the others is easy to spot. Use **Make again** on the car''s **Studio photos** to redo one..

## Add old photos
**Cars** > **Check-in visits** > **Add old photos** is the same screen field staff, Fleet and customer service use: photos of an earlier check-in or check-out onto its booking, for every booking picked up or returned in the last `old_photos_days` (60), whoever handled it. One booking at a time, or **A pile of photos** sorted by the time each was taken and the plate read from it. Each photo shows on the photo report as "added later by" the person with its capture time; nobody outside the team is told. The windows are in Settings > Program settings > Field jobs and handovers: `old_photos_days`, `old_photos_match_hours`, `old_photos_group_minutes`.
', 'Fleet and listings', 'Vehicles, the listing pipeline, similar cars and covering licence plates.',
  'Vehicles is the fleet. Listings turns a car into a page on carmacars.ca in four steps: photos, covered plates, a review, and live on the site.

## Vehicles

**Cars** > **Vehicles**

1. Filter by status; More filters has who supplies the car, retired cars and the mode. Each row shows the plate, class, owner, mode, status, listing and daily rate.
2. Search by plate, model or owner. **Cars** > **Rates for many cars** changes the rates of many cars at once.
3. Open a car for its tabs: Overview, Rates, Fees and coverage, Calendar, Listing, and Owner, documents, tracker. The Tracker card links to Fleet tracking.

![](/guides/img/admin-08-vehicles-desktop-46461f49.jpg "desktop; size: 1440 900; address: carmacars.ca/admin/vehicles; pins: 1 74.3 31.1, 2 37.5 24.3, 3 48.6 52.4")

## Set a car''s rates and kilometres

Open the car, then the **Rates** tab. Everything on it saves together, in one step.

1. Type the four rates. Only the daily rate is needed: an empty weekend rate is the daily rate, an empty weekly rate is 6 days at the daily rate, and an empty monthly rate is 22 days.
2. Kilometres: keep **Use the defaults** (the kilometres a day in Settings, Kilometre choices, and the extra kilometre rate in Fee defaults for the car''s class), or choose **Custom for this car** and type them.
3. Check the deposit (the class default is filled in), and the delivery and pickup fees: each is one way, an empty pickup fee is the delivery fee, and 0 means not offered.
4. Read What renters pay under the fields: real prices for a weekend, a few weekdays, a week and a month, worked out the way bookings are priced. Press **Save the rates**.

| Rate | What it means |
| --- | --- |
| Daily rate | A price per day, for each day that starts on a Sunday, Monday, Tuesday, Wednesday or Thursday |
| Weekend rate | A price per day, not for the whole weekend: each day that starts on a Friday or Saturday. Friday 10 am to Sunday 10 am is 2 days at this rate; Sunday to Monday is a daily day |
| Weekly rate | The price for 7 days. Rentals of 7 to 29 days cost this for each 7 days, counted by the day. A 1 to 6 day rental never costs more |
| Monthly rate | The price for 30 days. A 7 to 29 day rental never costs more |

5. Lead-time pricing for this car, below the rates: **Program settings** (the tiers there), **Off for this car**, or **Its own tiers** (a table like the one in Program settings). Press **Save**.
6. **Price limits**, beside them: the lowest and highest daily rate the owner accepts. **This car** sets the car''s own; the owner''s line sets them for every car of that owner (a car''s own come first, field by field). Empty is no limit. Press **Save price limits**. Owners set the same limits in their portal.

> Good to know: Price limits hold the rental a day (after lead-time pricing, the non-refundable discount, a discount, a promo code or a price typed by hand; never fees, add-ons or tax) between the minimum and the maximum: one line, "Minimum daily rate for this car" or "Maximum daily rate for this car", brings it back. Never on an Owner Booking or a booking billed to an insurer. To price one request outside them, open its review screen, **More options**, tick **Allow a price outside the car''s price limits (Admin only)** and say why: it is kept on the booking and in the audit log. Untick it and the limits apply again.

> Tip: A problem shows on its own field, in words, as you type. When similar cars have rates, a line suggests them with Use these; it is only a hint. The same fields are on **Add a car**, so a car can be added with its rates in one pass.

## Fleet tracking

**Cars** > **Vehicles**, the **Fleet tracking** tab. Fleet staff have the same map as **Fleet map** in their menu; customer service, Sales and Finance open it from **Find a car** (**Car map**) and field staff under **Map**, read only: every staff member sees where the cars are, and only Admins and fleet staff mark alerts as seen. Every car on the same map as the Live map, with who has it. A car''s page and a booking''s page show **Where the car is** (or **No tracker yet**). Each owner sees the location and trips of their own cars in the owner portal, never the renter or the booking.

The page has five tabs: **Cars**, **Alerts**, **Trips**, **Events** and **Setup** (Admins only).

1. **Cars**: three numbers (on rent, moving, open alerts), the map, and the list. The map shows each car as its photo in a ring: green moving (the arrow is its heading), yellow engine on, blue parked, orange not reporting. The list shows each car''s name and state, with **Late** in red or a low tracker battery.
2. Press a car on the map or in the list for its card: the booking, the renter, when it is due back, last report, odometer, fuel, tracker battery, whether the tracker has the car''s power, and the trip under way.
3. **Alerts**: speeding, left Ontario, left your zone, still driving after the return time, low tracker battery, unplugged and not reporting. Each also comes to the bell and, with phone alerts on, under Urgent alerts. Press **Show** to see the car on the map, **Seen** when it is handled, or **Mark all as seen**. Seen alerts are folded under **Seen**.
4. **Trips**: each booking''s kilometres and top speed (red at the speeding level). Press the last trip to draw its route on the Cars map.

## Pair a tracker with a car

1. On the **Setup** tab, a new tracker that reports shows under **Trackers**, "Reporting, not on a car yet". Press **Pair**, choose the car and the install date.
2. Or press **Pair a tracker** and type its device ID (the IMEI or serial number on the tracker).
3. The install date starts the Tracker Fee on the owner''s invoice when the car has none yet. A replacement tracker keeps the car''s first date; the old tracker is taken off by itself.
4. **Remove** takes a tracker off a car (tick "faulty" for a broken one). The Tracker Fee is not changed.

## Tracking settings

On the **Setup** tab, open **Tracking settings**: the speeding level (140 km/h), the minutes of grace after the return time (15), the low battery level (20%), the hours before "not reporting" (6), the Ontario alert, and one optional zone (a name, its centre and a radius in km). History keeps a moving car''s position once a minute for 90 days, trips and alerts for 365 days (at most 365: the privacy policy keeps tracker data 12 months).

1. Demo mode (off): simulated cars drive the GTA''s highways here and on the Live map, for a demonstration. Nothing is saved. Turn it off before the trackers go live.
2. **Make the ingest key** (at the bottom of Tracking settings): the relay or tracker service signs every batch of positions with it. It is shown once; making a new one stops the old one at once.

> Tip: The Live map shows the same cars with its Fleet layer (tick Fleet).

## Tracker events, evidence and pound flags (release 48)

The **Events** tab of **Fleet tracking** (pound flags show there too when a car is at a pound). It is off until the trackers are installed: an Admin turns on **Tracker events** under **Setup** > **Tracker event settings and charges**.

On, each event makes one alert per car, kind and 30 minutes (never a flood), an evidence record, and a notice to the renter and to the car''s owner:

- **Speeding over 180, 220 or 300 km/h**: one record per event, at the highest limit reached, with that limit''s speeding charge of Settings > Program ($500, $1,000 and $2,500 plus HST by default). One event is one charge: 226 km/h is $1,000, not $500 plus $1,000. The renter is told what the Tracker recorded, the charge and the clause (rental agreement 10.5).
- **Over the speeding alert level** (140 km/h) and **harsh driving**: a friendly heads-up to the renter, no charge.
- **Left Ontario**, **driving after the return time**, a tracker unplugged or tampered with: a notice with the clause. No set charge.
- **Left Canada**: urgent, once per crossing. Admins and on-duty Fleet get an alert, an email and a text at once (always on), Fleet gets an urgent To do, and the renter is told that leaving Canada needs written approval (rental agreement 10.1). Leaving Ontario for another province or a state reaches the same people the same way.
- **Driving at night** (off unless you turn it on): staff and the owner only. The agreement sets no curfew.
- **At a pound**: see Pound flags below.

The **Tracker events** table shows each record: when, the car and booking, the speed and the map point, where it came from, how many readings it keeps, its seal (a SHA-256), the charge and the clause, and who was told.

1. To bill a speeding record, press **Charge** on its row (an Admin or Finance). The charge is added to the booking with the evidence record attached, and it is taken from the deposit first.
2. The record goes into the dispute pack by itself, with the notice the renter got.

**Pound flags**: a car whose tracker parks inside a pound lot''s radius for 20 minutes is flagged. Fleet gets an urgent To do and alert, Fleet and Admins an email, and the renter is told to call.

1. Call the lot (its phone and hours are on the flag), then the renter. Keep the receipts.
2. Press **Record the path**: the non-return charge ($1,000) or the theft recovery charge ($1,500) with the tow, impound and storage costs, **Recovered, nothing to charge**, or **Not a pound**. Write what happened.
3. A charge still waits for its other evidence (the final late notice, the receipt) like every fee.

**Pound lots**: the known Ontario lots, with name, address, phone and hours. It starts with the lots the Toronto and Peel police publish.

1. Press **Find the pins from the addresses** once; a lot with no pin cannot flag a car.
2. **Edit** a lot to add its hours, fix its details or type its pin, and tick **I checked these details with the lot**.
3. **Add a lot** for any other pound you know of.

> Note: The renter''s notice about a charge is always sent. The renter can mute the heads-up, and the owner can mute their alerts, in their own notification settings.

## The listing pipeline

Open **Cars** > **Listings**. A draft waiting for review shows Needs review.

1. Each row shows the car, plate, state, photos and the work done on it so far.
2. Press **Start a listing** to begin one for a car that has none.
3. Open a car to review it.

![](/guides/img/admin-09-listings-desktop-970819b6.jpg "desktop; size: 1440 560; address: carmacars.ca/admin/listings; pins: 1 53.5 37.0, 2 87.2 21.1, 3 32.6 37.0")

## Review a listing

1. Steps to go live shows four numbered steps: **1 Photos** (how many of the required photos are in, 14 for most cars, 13 for a two-seater with no rear seats), **2 Cover plates**, **3 Review** and **4 Live on the site**. Each says what it needs and has one button to where it is done; the step to do now is in red. A step that stopped (a photo edit or the copy) shows under them with **Retry**.
2. Similar cars on file lists possible duplicates. Press **Not a duplicate** or **Same car**. An open flag does not keep the car off the site; only Same car does.
3. The copy is written by itself from the car''s facts and published when it passes the checks: nothing to type. To change a line, press Change; that field is then locked and kept by every new version.
4. Under Photos, each public photo shows its plate state: Plate not checked, Plate covered or No plate visible.

![](/guides/img/admin-10-listing-review-desktop-352745fd.jpg "desktop; size: 1440 1100; address: carmacars.ca/admin/listings/704abf3d-8905-443d-a157-d52769cf7449; pins: 1 20.6 16.6, 2 86.1 47.5, 3 19.9 106.8, 4 74.9 106.8")

## Cover the licence plate

The plates are checked by themselves. Every photo is looked at by the vision model within the day''s free AI share: a plate it finds is blurred so no character can be read (the photo shows Covered automatically, with how sure it was), a photo with no plate is marked No plate visible (No plate seen automatically), and a photo it is not sure of stays Plate not checked for you. While photos wait, the Photos card says how many. A wrong decision: press **Undo** on the photo (the photo as it was comes back, Plate not checked), or **Not a plate: no plate visible** on a cover put where there is no plate.

To cover a plate yourself, press **Cover the plate** on the photo. The editor opens right under it.

1. Check the box over the plate, or press **Suggest the plate**.
2. Drag over a plate to draw a box. Drag a box to move it, or its corner to resize it.
3. The plate is blurred so no character can be read, only over the plate itself, with rounded corners and a soft edge. Nothing is drawn on a plate. A car with no front plate gets no box there. The studio photos Gemini makes have no plate at all: it is taken off cleanly, and a bumper without a plate is left as it is.
4. Press **Save the covered photo**. **Clear the boxes** starts over.
5. No plate in the shot? Press **No plate visible on this photo**.

![](/guides/img/admin-11-plate-editor-desktop-4219ad93.jpg "desktop; size: 690 703; address: carmacars.ca/admin/listings/704abf3d-8905-443d-a157-d52769cf7449; pins: 1 42.5 83.8, 2 49.6 29.9, 3 4.3 77.4, 4 15.5 83.8, 5 18.1 91.2")

> Tip: The covered photo replaces the public one; the original is kept privately. Keyboard: N adds a box, the arrows move it, Shift and the arrows resize it, Delete removes it.

## Publish

1. A real car that is not on the site is a line on To do: press **Set rates and publish**. The daily rate is filled in (the car''s own, or the suggested rate from similar cars or the class); change it if you like and press **Publish now**.
2. On the car itself, the Listing tab has **Publish now**; each open item of its checklist has a button to where it is done.
3. From a listing review: press **Approve and publish**, **Approve, publish later**, or **Send back** with what to fix.

> Watch out: The plate check never holds a car back: a real photo whose plate is not checked stays private (the other photos, or the sample photos, show instead) and goes public by itself once its plate is covered or marked not visible. Listings already live show "Plate not checked" on such photos.

## Photos filed under the wrong shot, and interior windows

1. On the Photos card, each shot lists its photos. A photo filed under the wrong shot: press **Remove** under it, then **Remove it**. The shot is free again: take or pick the right photo. The removed photo is kept privately and the removal is in the history. A live listing''s photos change in the review instead (Reject).
2. Dashboard and seat photos: what shows through the windows is replaced by the studio background when the cut is clean (a quality check: some but not most of the frame seen through, high in the frame, a few clean regions, sharp edges). Otherwise the windows are blurred, and the photo is marked windows blurred. Nothing to do.
3. A car with 2 seats or fewer needs no Rear seats photo.

## A listing without photos yet: sample photos

A car can be listed before its photos are taken. Until then the site shows a sample photo.

1. Submit the listing without photos. The listing copy is still written for you from the car''s details.
2. The car page and the car''s card show a sample photo, captioned "Sample photo", so renters know it is not this car. Staff see "Using sample photos" on the car and in Listings.
3. Publishing does not wait for a plate check: a sample photo has no plate.
4. Add the real photos when they are taken. Once real photos are approved they replace the sample at once; nothing else to do.

## Sample photos

**Settings** > **Sample photos**. The pictures a car shows until its real photos are in.

1. Every body type has a built-in picture (sedan, SUV, truck, van, coupe, hatchback, electric car).
2. Add your own: choose the Body type, and a Make and Model if the photo is of that exact model, pick the Photo, and press **Add the photo**.
3. The most specific photo wins: make and model, then make and body type, then body type. **Turn off** or **Delete** a photo you no longer want.
4. Cars using sample photos lists the cars still waiting for real photos. Each real car showing sample photos is also a line on To do, with **Add photos**.

![](/guides/img/admin-36-sample-photos-desktop-55c64070.jpg "desktop; size: 1440 812; address: carmacars.ca/admin/settings/sample-photos; pins: 4 26.8 28.9")

## Publish now, and new cars published by themselves

Nothing between a new car and the site has to be finished first: the car goes on the site, and what is still open shows on its checklist.

1. **Settings** > **Program**, **Publish new cars automatically** (on by default): a new real car goes on the site by itself as soon as it has its year, make and model and its rates, when it is added with rates, when its rates are saved, when it is added for an owner, or when an owner''s application is approved.
2. Otherwise open the car: its Listing tab says why it is not on the site and has **Publish now**. A car with no rates yet is published with the suggested rates (similar cars, else the class defaults in Program settings); change them later on the Rates tab.
3. Every real car has its listing from the moment it is added, as a draft. It shows in Listings and in Not on the site yet until it is published.
4. An owner''s own application waits for your decision before its car is published by itself; Publish now still works.
5. A car taken off the site by staff, or scheduled for a later date, is never published by itself: press **Publish now**.

## The checklist: what is still open on a listed car

Open items never stop publishing. They show as warnings on the car''s Listing tab and after Publish now.

| Item | What it means |
| --- | --- |
| Paperwork | Ownership permit, registry forms, agreements signed, Forms C and D, upfront payment, registry visit, tracker, safety certificate |
| Insurance | Not on the fleet insurance policy yet: the car can be booked, but not handed over |
| Details | Colour, body, seats, gearbox: the car page leaves out what is missing |
| Photos | No real photos: sample photos stand in. A photo whose plate is not checked stays private until it is |
| No VIN yet | A car added by its plate alone: add the VIN when you have it |
| Possible duplicate | An open flag in Similar cars. Only Same car keeps the car off the site |
| Owner terms | The management fee (Revenue Share) and fees not set: a request uses the owner''s terms or the standard grid |

## The fleet policy rule at handover

A program owner''s car is listed and can be requested, offered and paid for while its paperwork is open. It is never handed over until the insurer confirms in writing that it is on the fleet insurance policy.

- Staff see a warning on a request and an offer for a car not on the policy yet.
- The handover refuses the car until the insurer''s confirmation is recorded (Owners and onboarding). The field app says so on the job.
- Only real states keep a car off the site: retired, left the program, out of service, Turo only, bookings turned off, a self-managed owner in arrears, or a paused listing.

## Cars on sample photos

**Cars**, **Listings** ends with **Cars on sample photos**: each real car whose page still shows sample photos, with its newest handover photos (the check-in and check-out photos field staff take).

1. Where a handover photographed the car, press **Use the handover photos**. They go into the car''s listing as if taken on the capture screen.
2. When every required shot is there, the listing is submitted: Gemini makes each photo from the original, then the listing waits for your review like any other.
3. A car with no handover photos yet gets them at its next handover, or press **Start a listing** and take them.

> Good to know: The listing photos use no Cloudflare image processing: Gemini makes every photo and the site makes the sizes.

## A car''s registration and documents

Open the car, then **Owner & documents**. The **Registration** card:

1. Correct the **VIN** (it is checked: 17 characters, the check digit, not on another car; decoded again for the body style and trim), the **Year** and the **Body style**.
2. Type the **Ontario permit number** and the date the **Plate sticker expires**. Fleet gets a task 30 days and 7 days before; save the new date after the renewal and the task closes.
3. Under **Documents**, choose the kind (**Ownership permit**, Safety Standards Certificate, owner''s insurance, other), pick the photo or PDF and press **Upload**. The ownership permit clears that item of the owner''s checklist.
4. For the **Safety Standards Certificate**, also type its number, the date it was issued and the date it expires. Fleet gets a task 30 days and 7 days before it expires; upload the new certificate with its dates and the task closes. It is a document on the car, not a service record, and nothing is billed to the owner.
5. **Add a car** requires the ownership permit (the registration) under **Documents**; the Safety Standards Certificate is optional. The permit is emailed to the insurer from the Blind Spot address and fills in a missing plate or VIN. Cars without one are listed on **Ownership documents** (the Fleet To do opens it): choose all the permits at once and each is filed on its car. Set the insurer''s email for new cars on **Incident cards**, in the policy form.

## A car added under the wrong owner

Open the car, Overview, **Who supplies the car**, **Move to another owner**. Choose the owner, or **CarmaCars (owner not known yet)**: the car becomes a company car, with no owner schedule or terms.

- The car''s unsigned owner application and vehicle schedule are withdrawn (kept in the history), and its draft owner invoices are deleted. Nobody is notified.
- It is refused once anything for the car is signed, issued, paid or on a statement.

### The VIN from the car, not typed

Every VIN field (Add a car, Add a car for an owner, the car''s **Registration**, **Start a listing**) has **Scan the barcode** and **Photo of the VIN**. Scan the barcode in the driver''s door frame or at the bottom of the windshield: the phone''s camera reads it by itself. Or take a photo of the VIN plate or sticker: the barcode in it is read first, else the photo is read for the printed VIN. The VIN is checked (17 characters, the check digit; I, O and Q become 1 and 0) and decoded as when you type it. Check it against the car before saving.

### Photos in any order

**Add photos** on the listing takes any number of photos at once from the camera roll. Each is sorted to its shot by itself (front three-quarter, sides, rear, dashboard, seats and the rest); a shot that already has its photo sends the new one to the extra photos, so nothing is replaced by accident. The shots are a guide, not a rule: a listing is complete with 10 photos that can go on the site and one outside photo for the cover. Outside photos get the studio background: the car is cropped to its edges and placed big in the frame with its wheels on the floor and a soft shadow under the tyres, and any corner watermark or caption beside the car is left out. Inside and detail photos are kept as taken; when one has a watermark, a logo or caption text on it, the edge with the mark is cut off by itself, and a photo whose mark cannot be cut off (one in the middle) stays off the site until you replace it. **Cover the plate** opens on every outside photo with the plate box suggested; check it and save.

Outside photos made before the newest framing (the car small in the frame, or without the model''s name behind it) are made again with **Frame the outside photos again** above the photos of the listing, then **Yes, frame again**. The cover and the main outside views get the model''s name lettered behind the car, as on the sample photos (for example CLA, C CLASS, AMG GT). The photos leave the site until their plates are checked again: the plate box is suggested on the new photos; check each and cover it. On a published listing each goes back on the site once its plate is checked.

## Showroom photos

Outside photos go in the CarmaCars showroom by themselves. When a real photographed room is stored (dealership or studio photos licensed for commercial use, fetched once from Wikimedia Commons with their author and licence kept), the car stands in it: about 70% of the width, its wheels on the room''s floor, a soft shadow and a faint reflection under it, its light matched to the room, and no sign or lettering on the real wall. Program settings > Listings has the switch (Photographed showroom rooms, on), the car''s width and the cut-out quality floor: a cut-out that is not clean enough (pieces, a blurry or ragged edge) is never placed in a room, the real photo is used instead (its plate covered as usual) and the photo says so. Without a stored room it is the drawn dark showroom: a simple dark dealership with linear lights in the ceiling, a slatted wood wall between two light strips with a big lit CarmaCars sign, and a polished dark floor with the car''s reflection and a shadow under each tyre. Every angle of a car is in the same room, and the cover has the model''s name in metal letters on the wall under the sign. The image model may relight the car or turn it slightly; a photo that shows another car, model or colour is not used. **Settings** > **Program settings** > **Listings** has the switch (Showroom photos, on), the image model that makes the photos look photographed, and its daily limit. Past the limit, or when the image model is not available, the site makes the showroom itself for free, and the photo says why under it.

- A car whose photos were made on the black studio: press **Apply showroom to this car** above its photos, then **Yes, apply**.
- Every car at once: **Listings** > **Showroom photos** > **Apply showroom to every car**, then **Yes, every car**.
- Under a photo in the showroom: **Redo** makes it again, **Back to the original** puts back the version before the showroom.

A car that stays where it was keeps its plate check. When the image model made the photo, check the plate again: the photo is off the site until you do. Photos made in the first showroom are made again in the new one with **Apply showroom to this car** or **Apply showroom to every car**.

## Failed photos

The site makes the photo sizes itself: the image service is asked only to cut the car out (**Settings** > **Program settings** > **Listings**: the switch to let the image service make every photo step is off). When the image service is busy or over its allowance, the photo still goes on the site from the original and is made again later. A listing marked Failed has **Retry failed photos** in its note; **Retry failed photos** at the top does every listing. They are made again a few at a time, and the listing leaves Failed when they are done.

## The primary photo is always the front exterior (release 43)

The first photo of every car on the site, in the cards, the feeds and the Marketplace kit is its exterior at the standard angle (front three-quarter, in the dark showroom). An inside photo is never ahead of an outside one, and the cover mark follows by itself whenever photos are added, made again or reordered.

- **Primary photo is not exterior** is a flag and a filter in **Cars** > **Vehicles**: it marks a car whose first photo is an inside one because its best outside photo is not on the site yet, or it has none. Add or approve an outside photo and the flag clears by itself.
- **Make the photos in the Gemini studio** on the car page makes every photo of the car again from its original with Gemini, and generates its missing angles. A photo Gemini cannot make well stays off the site, flagged. It needs the image model switched on in Program settings, Listings.
- The same press checks the car''s **Other detail** photos again: an outside view filed there is moved to the outside photos (the front three-quarter becomes the first photo) and made in the showroom. This is what clears the flag on a car that showed nothing to redo.
- Every outside photo has the same room behind it: Gemini replaces the whole background from the original photo.
- Every plate is blurred; nothing is drawn on it and there is no text anywhere else. Inside photos stay sharp from front to back.
- **Redo every car with Gemini** (Listings, Showroom photos; Admin and Fleet) is the same as **Redo every car** on the Photo standard card.

## The photo standard: every photo made by Gemini (release 45)

Every listing photo is made by Gemini from the original photo, never from a cut-out. Outside photos get their whole background replaced by the CarmaCars showroom, with nothing of the place they were taken in left. Inside photos are cleaned up (no clutter) and sharp from front to back. Every plate is blurred so no character can be read; no plate is drawn and there is no text anywhere else on the photo.

- **The check.** A second Gemini look compares each new photo with the original and refuses it when the old background shows, the car is warped, another colour or model, has parts added or missing, a plate can be read, or there is text anywhere. The site also checks the edges are the dark showroom. A refused photo is made again, twice; then it stays off the site and is counted as flagged.
- **Missing angles.** Every car shows the standard set: front three-quarter, front, side profile, rear three-quarter, rear, dashboard, front seats, rear seats and trunk. An angle the car has no photo of is generated by Gemini from the car''s own photos, in the same showroom, and marked **AI generated** on the listing (staff only). A real photo of that angle replaces it by itself.
- **The order.** The front three-quarter is always first, then the other outside photos, then the inside ones. A car whose first photo would be an inside one shows no photos and cannot be published until it has an outside one; its front three-quarter is generated first.
- **By itself.** Every 5 minutes the job brings the next cars to the standard, newest listed cars first, until every car is done (about a day for the whole fleet). A photo already at the standard is never made again unless you ask. **Program settings** > **Listings**: the daily Gemini limit (2000 calls), the calls kept for new uploads (50) and the switch.
- **Listings** > **Photo standard** (Admin and Fleet) shows each car: photos at the standard out of all, AI angles, flagged photos and the last run. **Redo this car now** makes all of its photos again at once; **Redo every car** makes every photo of every car again. **Make the photos in the Gemini studio** on a car page does the same as Redo this car now.

## The first photo: plain, with a model, or a flyer

On a listing, under **First photo**, choose what shows first on the site and in the Marketplace kit. Switch any time; the other photos stay as they are.

- **Plain car**: the cover photo as it is (the default).
- **With a model**: a car-show photo made by the image model, with a fully clothed adult model beside the car. It needs the image model; until it is made (or when the image model is not there) the plain cover shows, and the listing says why.
- **Flyer**: the cover photo with a band like a printed flyer: the car, the price a day from its live rates, the call to action, a badge and the logo. When the price, the words or the cover photo change, it is made again by itself within 10 minutes; the plain cover shows meanwhile.

**Make it again** makes the chosen one again. The words of the flyer and the description of the model are in **Settings** > **Program settings** > **Listings** (First photo "flyer" and First photo "with a model"); {car}, {price}, {weekly} and {monthly} are filled for each car.

## Marketing photos in other scenes

For Marketplace and social posts, a car''s outside photos can be made again in other scenes. The website keeps its own photos in the dark showroom: a marketing set never replaces them.

1. On a listing, under **Marketing photos**, choose a scene, or **Mix: a different scene on each photo**, and press **Make the marketing set**.
2. The copies show as they are made. The dark showroom and the plain white studio are made by the site when the image model is not there; the photographic scenes (a bright showroom, a city street at night, the Toronto waterfront, a parking garage, Highway, a scenic road, Brick building) need the image model, and say so on the copy when it is not there.
3. **Download (ZIP)** takes the set; the Marketplace kit''s **With scenes (ZIP)** takes the same set.

**Settings** > **Program settings** > **Marketing scenes** lists the scenes. A scene made in a real place has a photo of that place: Brick building picks its photo by itself: the widest outside photo, as taken, of the shareholders'' own cars. To use another, press **Change the reference photo** and pick one (the shareholders'' cars'' photos come first), or upload one. The scenes'' names and words are in the **Marketing scenes** setting.

## Extra photos

A photo that fits no shot is an extra photo. Under the shots, **Extra outside photos** (put on the studio background) and **Extra inside and detail photos** (touched up) each take any number at once. They count toward the 10 photos, get the same plate check, and come after the standard shots on the car''s page.

1. In the review, **Extra photos, in their order on the car page** lists them.
2. Drag a photo by its handle (⋮⋮), or press **Earlier** or **Later**.
3. Press **Save the order**.

## Fix a cut-out

When the background removal cuts badly (a mirror or a wheel missing, background left beside the car), press **Edit the cut-out** under the outside photo.

1. **Cut-out** shows the car over the photo as taken, shown faintly. Choose **Erase** and brush over what should go, or **Restore** and brush over what the cut-out took off. Set **Brush size** and **Zoom**; when zoomed, **Move the view** pans. **Undo** takes back the last stroke.
2. **On the studio** shows the car on the studio background. Drag the car to move it and use **Size** to make it larger or smaller. **Centre and full size** puts it back.
3. Press **Save as a new version**. The photo is made again in about a minute; the version before and the photo as taken are kept. **Reset to the automatic cut-out** starts again from the automatic one.

> Good to know: If the car did not move, the plate check carries over: a photo marked no plate visible stays so, and a covered plate is covered again on the new photo when the review is open. If the car moved, check the plate again. A photo made before cut-outs were kept shows **Make the cut-out** first; the editor opens by itself when it is ready.

Every photo also gets a light touch-up by itself (exposure, levels, a little contrast and colour, mild sharpening), never enough to change the paint colour or hide a scratch. Turn it off for one photo with **Use original colours** under it (the photo is made again; approve it again), or for every photo in Admin > Settings > **Program settings** (Listings) with **Auto-enhance listing photos**. The photo as uploaded is always kept.
## Import photos from a Google Drive link

The owner often hands over a car''s photos as a public Google Drive folder, or one big folder with a folder per make and then per car. You do not download them: paste the link.

**One car.** On the car''s listing, under the capture, **Import photos from a Google Drive link**. Paste the folder link (shared with Anyone with the link) and press **Import the photos**. Every photo in the folder, and in the folders inside it, is added to this car as if you had pressed Add photos: each is sorted to its shot (else filed as an extra photo, in file-name order), put on the studio background and checked for its plate. The box under the link, **Submit the listing for processing when its photos are in**, is on by default.

**Many cars.** **Cars** > **Import photos from Drive** (a button on Vehicles). Paste the top folder''s link and press **Read the folder**. The page walks every folder and proposes a car for each folder that holds photos, from the year, make, model, colour and plate in the folder names (the make folder above counts; 01 Motors partner cars come first). Check the table: tick or untick **Import**, change the car in the list (the likely cars come first), leave out a folder with **Do not import this folder**. A line marked **Check this one** matched two alike cars. Then press **Import N photos from M folders**.

1. The page follows the import by itself. You can leave it and come back: it runs in the background.
2. The end shows the summary: imported, skipped and failed, and why for each (a file over 15 MB, a file that is not a photo, the same photo already on the car, a folder not shared).
3. **Try the failed photos again** takes only the ones that failed. Pressing Import on the same link again never adds a photo twice: a Drive file already on the car is skipped, and so is the same picture under another name. A photo you took off the car can be imported again.

> Good to know: JPG, PNG, HEIC and WebP only (HEIC and WebP are made JPEG first). At most 15 MB a photo, 600 photos, 400 folders and 4 GB in one import. Drive is asked politely, one photo at a time; a big import takes a while.

> Good to know: Without a key, Drive shows only the first 50 files of a folder on its public page; a folder with more is read in full when Drive allows it. In **Settings**, the **Photo import from Google Drive** box takes a Google API key with the Drive API on (after it is saved only its last 4 characters are shown, and it is never written to the change log): with it, folders of any size are read and photos download without Drive''s warning pages.

## Test bookings and deleting a car

1. On a booking made only to try the site, press **Mark as a test booking** (Admins only; the reason is optional). **Make it a real booking again** undoes it.
2. A car whose bookings are all test bookings can be deleted: the test bookings and their test payments go with it, and a copy is kept in the archive of deleted requests.
3. A car with a real booking cannot be deleted.

## Pickup from owner and return to owner (release 28)

On a car''s page, **Pickup from owner and return to owner** records the car''s condition when CarmaCars picks it up from its owner or gives it back: the date and time, km, fuel, many photos at once with the suggested angles, and notes. **Add photos** adds more to a record later. The owner sees these records read only on the car''s page in their portal. They are the baseline condition for any dispute.

## Incident cards (release 34)
**Cars** > **Vehicles** > **Incident cards** prints the card for each car: what to do in an accident or a breakdown, the support number from Settings, a roadside number when there is one, a QR code to report it in the app, and the fleet insurance slip. Open a car and press **Incident card** to print only that car; on the list, **Print all cars** prints them all, two cards to a Letter page with crop marks, ready to laminate. Under Fleet insurance policy press **Add the policy** (the insurer, the policy number, the dates, the named insured, the roadside number on the slip) and choose the uploaded slip if you have one: it is printed as it is, otherwise the fields are. The card never shows a premium. Fleet staff print the same cards from their portal.

## Field jobs, shifts and who gets a job

**Cars**, then **Field jobs**, is the board Fleet uses, with every action Fleet has. Shifts are paused (release 50): none is published by itself (Program settings, Shifts published by themselves, off), the open shifts nobody claimed were cancelled, and the claimed ones stay with their jobs. **Publish shifts** still adds one by hand. A job goes on a shift somebody works first (a person on it who has passed the academy basics), else on an open shift; a job on a shift nobody works moves within the hour once a worked shift is near. A job with no shift near that starts within two days goes straight to the least busy field person who may work and whose availability covers that day and time, without a shift, and they get the job notice (with nobody available it stays unassigned); a renter''s job 2 hours out that nobody acknowledged alerts the person on it and every Admin every 30 minutes; a later one stays unassigned, and those with nobody to work them give Fleet one To do, **field job(s) have no shift anybody works**. Every job still goes on a shift and to its person (Who gets an automatic job: the least busy): a shift of its own day first; on a day without one, a pickup goes on the shift before it and a return on the shift after it; work not done when a shift ends moves to the next shift every hour. Switched back on, shifts are published by themselves from the shift template (one shift of 10:00 to 17:00 every second day by default, 14 days ahead, only forward from the latest shift), with a shift of its own for any handover or return no shift covers, and a shift you cancel is not published again. Field staff take them. **Missing check-in and check-out**, on the same page, lists every past rental without its photos and readings, with **Give to field staff**. Jobs go on shifts, not on people: each job is put on the shift covering its time (or that day''s), whoever holds the shift does it (several people share the jobs, least busy first), a shift nobody holds keeps its jobs for whoever claims it, and work lands only on days with shifts (work due on a day without shifts moves to the day before, or to the next day with shifts when it comes in on the day; the booking''s own times never change). A booking whose handover or return falls on a day with no shifts shows a warning on the board and on the booking. **To a shift** moves a job to another shift. You can give a job to a field person on a shift that day or to an Admin, take it off with **Unassign** (tick **Tell them** to let them know), and an Admin who holds a job opens it on the field portal. A person who has not passed the academy cannot be given a job or take a shift. A shift with jobs and nobody on it within 24 hours alerts Fleet and the Admins once.


### Shifts in your Google Calendar (release 50)

In Settings > **My profile** (and at the bottom of **Field jobs**), **Add shifts, townhalls, interviews and Admin calls to my calendar** gives you a private calendar link with every field shift, 14 days back to 60 days ahead: the day, the start and end (Toronto time), who claimed it or Open, the tasks on it and a link back to it. It also has the weekly townhall and the weekly Admin call (the next 8 of each) and every booked interview call with its time, the applicant''s first name, the role and the call link. Each booked interview call also comes to every Admin once as a calendar invite by email, and again only if its time changes.

1. Press **Add to my calendar**.
2. Press **Google Calendar**, then **Add** in Google. Or **Apple Calendar** or **Outlook**, or **Copy link** and add it in another calendar app by URL.
3. Google and Outlook refresh a subscribed calendar on its own schedule, every few hours, so a change can take that long to show.
4. Keep the link to yourself. **Regenerate link** makes a new one and stops the old one; **Turn off** stops it.

## Every view generated from the car''s photos (release 47)

Every car shows nine generated views in the order of the sample photos: front three-quarter (always first, the cover), side profile, rear three-quarter, front, rear, dashboard, front seats, rear seats and trunk. Gemini makes each car from references; the site puts it on the same dealership background, so every car stands in the same room.

- **What Gemini is sent.** The car''s listing photos (its exact colour, trim and wheels); when it has none of that side (outside or inside), its newest check-in and check-out photos instead (only as references: they are never shown on the site). Then the sample view of that angle (for the camera position only) and the stock photo of the model. Gemini makes the car alone on a flat key colour; it never draws the room. Plates taken off, no text, no logos added.
- **The check.** A second Gemini look compares the result with the real photos (same car, colour, wheels and trim, nothing warped, not a render) and with the angle. A refused view is made again, twice, told what was wrong; still refused, it is flagged (release 50: only views that passed are on the site).
- **The real photos.** They stay in the car''s record and on the Admin car page, marked as they were; the site shows the generated view of an angle in place of the real one only once it has passed. Generated views are marked **AI generated** for staff only.
- **By itself.** Every 5 minutes the job takes the front three-quarter of every car first (newest listed first), then the other angles, within the daily Gemini limit (about a day for the whole fleet). **Program settings** > **Listings**: the switch for the generated views.
- **Listings** > **Photo standard** shows each car''s **Generated set** (views made out of nine, being made, flagged, and "from check-in photos" when those were used). **Redo this car now** and **Redo every car** make the generated views again too; the views on the site stay until the new ones pass.
- **Showroom background plates** (**Program settings**, Admin): the room for front, side and rear views. Gemini made them once and a second look confirmed each looks like a real photo. Upload a real photo of a showroom (empty floor in the middle, no people, cars, signs or logos) to replace one or all three; **Make a new one** has Gemini make it again.

## The studio set: every car photographed the same way (release 48)

Every car gets the same nine views, as if all were photographed in one studio on one day: the same angle, camera height, lens and framing for each view, the car facing the same way as the sample covers (the front three-quarter and the side with the nose to the left), plates taken off cleanly, the car itself unchanged.

- The scene: every car stands in the same scene so the covers line up as you scroll: the dark dealership with the CarmaCars sign on the wall by default, with the model''s name on the wall behind the car on the first photo. **Program settings** > **Listings**: the scene for every car. On a car, **Studio photos** > **Scene** picks another for that car only (highway, brick building and the other marketing scenes).
- No photo of an angle? Gemini makes it from the car''s other photos. A car with no photo at all gets its outside views from the stock photo of its model, in its own colour.
- One set everywhere: once a car''s front three-quarter is made, the site shows only its made views, in the standard order, the front three-quarter first: the same photo on the home page, the search cards, the car page, the partner feeds and in the sitemap. The real photos stay in the car''s record.
- The check: Gemini checks each view against the car''s own photos: the same car (model, colour, wheels), the right angle, the nose the right way, the old background gone (the site also measures it), no readable plate. Smaller doubts (framing, a part the photos do not show) stop only the first two tries.
- On a car, **Studio photos** shows each view beside the car''s own photos of that angle, marked **AI**. **Make again** makes one view again; **Take off the site** and **Put on the site**.
- **Listings** > **Photo standard** shows the fleet''s progress: views made out of all, cars with their studio cover, and about how many days are left at Gemini''s daily limit.
- Marketing set: **Make the marketing set** uses the studio views (the same angle and cover as the site) in the scene you choose, plus up to three lifestyle shots: an adult model with the car, styled like a luxury car advert, always fully dressed and tasteful. Each is marked **AI**; tick **In the ZIP** for the photos you want in a post. A lifestyle shot Gemini declines is skipped.
- Background plates (**Program settings**, Admin): one set per scene. Choose the scene, then upload a real photo of the place to replace one or all three.

## Studio renders first (release 48)

- Every car gets the full studio set made from its own photos: same colour, wheels and trim, the same framing for every car.
- On the site the views come first, in the sample photos'' order: front three-quarter (the cover), side profile, rear three-quarter, front, rear, dashboard, front seats, rear seats, trunk. Up to six of the car''s real outside photos follow, each cut out on the same dealership background. The real photos themselves stay in the car''s record.
- A render goes live as soon as it passes the photo check. There is no approval step. To change one, open the car, **Studio photos**, then **Make again** or **Take off the site**. Taking the side profile off makes the next render the cover.
- The car page says **Rendered photos** above the gallery, with **See its real photos**.
- New cars get their renders by themselves. To do every published car now: **Listings**, **Photo standard**, **Render every published car**. The line beside it shows how many cars are done. It works within the image model''s daily limit.
- When a car''s set is live, the owner gets an email and an alert ("Your car has new studio photos"), and Fleet gets "Studio photos live" in the next digest. Look the photos over.
- The Cars filter lists one model per family (for example CLA-Class or 3 Series). The trim shows on the car. A car whose model family is not recognised is listed in **Data health**: fix the typo, or ask for the family to be added.

## One look: studio renders only (release 50)

- Once a car has a studio view that passed, the site shows its studio views: the car page, the cards, the landing and area pages, the partner feeds, the social preview image and the car picture in emails. The car''s own photos are shown only cut out on the studio background.
- The studio (R50 hotfix 2): the site checks that the background is one flat key colour and the whole car is in the frame, before anything else is paid. Then Gemini checks the car, the view, the way the nose points and the plates against the real photos. Then the site cuts the car out and puts it on the dealership background with the CarmaCars sign, at its view''s size and place. The background is one image, exactly the same for every view of every car (no car name on the wall).
- The views are exactly the sample photos'' angles, in the same order: front three-quarter (the cover), side, rear three-quarter, front, rear, dashboard, seats, wheel. A view the car has no photo of is made by Gemini from the car''s other photos (its listing photos, else its check-in and check-out photos), the same paint, rims and trim. Then up to six of the car''s real outside photos follow, each cut out on the same background. A refused view is made again, told why, after 20 minutes, then an hour; after three tries it is flagged with the reasons on **Photo standard**.
- Home, heroes and sample cards: where a section or a card shows a sample car, a real car takes its place only as a cutout (the car alone on the section''s own picture, or on the studio background on a card), never its full photo with its background.
- The cost guard: Each Gemini image counts in the daily photo budget (Program settings). One view gets at most 3 image calls a day. When the last 24 hours took more than 8 image calls for each view that passed, the studio pauses for a day and the Admins get an alert. **Photo standard** shows the calls, the spend and the pause; clear **Listing photo r48 paused at** in Program settings to start again sooner. A Gemini check that gives no verdict is recorded with its cause (the error Google sent, an answer cut off, or no answer in time).
- No view passed yet: the car shows its photos as before (its own photos, or the sample photos with their caption), never the empty studio. Its own photos stay in the car''s record, for the views and for staff.
- **Studio grid.** **Listings** > **Photo standard** > **Studio grid** shows every published car''s views side by side, with **Live**, **Being made**, **Gate refused** or **Flagged** and the reasons, so a view that drifts from the others is easy to spot. Use **Make again** on the car''s **Studio photos** to redo one..

## Add old photos
**Cars** > **Check-in visits** > **Add old photos** is the same screen field staff, Fleet and customer service use: photos of an earlier check-in or check-out onto its booking, for every booking picked up or returned in the last `old_photos_days` (60), whoever handled it. One booking at a time, or **A pile of photos** sorted by the time each was taken and the plate read from it. Each photo shows on the photo report as "added later by" the person with its capture time; nobody outside the team is told. The windows are in Settings > Program settings > Field jobs and handovers: `old_photos_days`, `old_photos_match_hours`, `old_photos_group_minutes`.
',
  '<p class="gd-p">Vehicles is the fleet. Listings turns a car into a page on carmacars.ca in four steps: photos, covered plates, a review, and live on the site.</p><section class="gd-task" id="fleet-and-listings-vehicles" data-gd-task><h2 class="gd-h2">Vehicles</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Vehicles</b></p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Filter by status; More filters has who supplies the car, retired cars and the mode. Each row shows the plate, class, owner, mode, status, listing and daily rate.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Search by plate, model or owner. <b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Rates for many cars</b> changes the rates of many cars at once.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Open a car for its tabs: Overview, Rates, Fees and coverage, Calendar, Listing, and Owner, documents, tracker. The Tracker card links to Fleet tracking.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/vehicles</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/900"><img src="/guides/img/admin-08-vehicles-desktop-46461f49.jpg" alt="" loading="lazy" decoding="async" width="1440" height="900"><span class="gd-pin" style="left:74.3%;top:31.1%" aria-hidden="true">1</span><span class="gd-pin" style="left:37.5%;top:24.3%" aria-hidden="true">2</span><span class="gd-pin" style="left:48.6%;top:52.4%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="fleet-and-listings-set-a-car-s-rates-and-kilometres" data-gd-task><h2 class="gd-h2">Set a car&#39;s rates and kilometres</h2><p class="gd-p">Open the car, then the <b class="gd-ui">Rates</b> tab. Everything on it saves together, in one step.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Type the four rates. Only the daily rate is needed: an empty weekend rate is the daily rate, an empty weekly rate is 6 days at the daily rate, and an empty monthly rate is 22 days.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Kilometres: keep <b class="gd-ui">Use the defaults</b> (the kilometres a day in Settings, Kilometre choices, and the extra kilometre rate in Fee defaults for the car&#39;s class), or choose <b class="gd-ui">Custom for this car</b> and type them.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Check the deposit (the class default is filled in), and the delivery and pickup fees: each is one way, an empty pickup fee is the delivery fee, and 0 means not offered.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Read What renters pay under the fields: real prices for a weekend, a few weekdays, a week and a month, worked out the way bookings are priced. Press <b class="gd-ui">Save the rates</b>.</div></li></ol></div><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col">Rate</th><th scope="col">What it means</th></tr></thead><tbody><tr><td>Daily rate</td><td>A price per day, for each day that starts on a Sunday, Monday, Tuesday, Wednesday or Thursday</td></tr><tr><td>Weekend rate</td><td>A price per day, not for the whole weekend: each day that starts on a Friday or Saturday. Friday 10 am to Sunday 10 am is 2 days at this rate; Sunday to Monday is a daily day</td></tr><tr><td>Weekly rate</td><td>The price for 7 days. Rentals of 7 to 29 days cost this for each 7 days, counted by the day. A 1 to 6 day rental never costs more</td></tr><tr><td>Monthly rate</td><td>The price for 30 days. A 7 to 29 day rental never costs more</td></tr></tbody></table></div><div class="gd-stepblock"><ol class="gd-ol" start="5"><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Lead-time pricing for this car, below the rates: <b class="gd-ui">Program settings</b> (the tiers there), <b class="gd-ui">Off for this car</b>, or <b class="gd-ui">Its own tiers</b> (a table like the one in Program settings). Press <b class="gd-ui">Save</b>.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Price limits</b>, beside them: the lowest and highest daily rate the owner accepts. <b class="gd-ui">This car</b> sets the car&#39;s own; the owner&#39;s line sets them for every car of that owner (a car&#39;s own come first, field by field). Empty is no limit. Press <b class="gd-ui">Save price limits</b>. Owners set the same limits in their portal.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Price limits hold the rental a day (after lead-time pricing, the non-refundable discount, a discount, a promo code or a price typed by hand; never fees, add-ons or tax) between the minimum and the maximum: one line, &quot;Minimum daily rate for this car&quot; or &quot;Maximum daily rate for this car&quot;, brings it back. Never on an Owner Booking or a booking billed to an insurer. To price one request outside them, open its review screen, <b class="gd-ui">More options</b>, tick <b class="gd-ui">Allow a price outside the car&#39;s price limits (Admin only)</b> and say why: it is kept on the booking and in the audit log. Untick it and the limits apply again.</div></aside><aside class="gd-box"><span class="gd-lbl">Tip</span><div>A problem shows on its own field, in words, as you type. When similar cars have rates, a line suggests them with Use these; it is only a hint. The same fields are on <b class="gd-ui">Add a car</b>, so a car can be added with its rates in one pass.</div></aside></section><section class="gd-task" id="fleet-and-listings-fleet-tracking" data-gd-task><h2 class="gd-h2">Fleet tracking</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Vehicles</b>, the <b class="gd-ui">Fleet tracking</b> tab. Fleet staff have the same map as <b class="gd-ui">Fleet map</b> in their menu; customer service, Sales and Finance open it from <b class="gd-ui">Find a car</b> (<b class="gd-ui">Car map</b>) and field staff under <b class="gd-ui">Map</b>, read only: every staff member sees where the cars are, and only Admins and fleet staff mark alerts as seen. Every car on the same map as the Live map, with who has it. A car&#39;s page and a booking&#39;s page show <b class="gd-ui">Where the car is</b> (or <b class="gd-ui">No tracker yet</b>). Each owner sees the location and trips of their own cars in the owner portal, never the renter or the booking.</p><p class="gd-p">The page has five tabs: <b class="gd-ui">Cars</b>, <b class="gd-ui">Alerts</b>, <b class="gd-ui">Trips</b>, <b class="gd-ui">Events</b> and <b class="gd-ui">Setup</b> (Admins only).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Cars</b>: three numbers (on rent, moving, open alerts), the map, and the list. The map shows each car as its photo in a ring: green moving (the arrow is its heading), yellow engine on, blue parked, orange not reporting. The list shows each car&#39;s name and state, with <b class="gd-ui">Late</b> in red or a low tracker battery.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press a car on the map or in the list for its card: the booking, the renter, when it is due back, last report, odometer, fuel, tracker battery, whether the tracker has the car&#39;s power, and the trip under way.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Alerts</b>: speeding, left Ontario, left your zone, still driving after the return time, low tracker battery, unplugged and not reporting. Each also comes to the bell and, with phone alerts on, under Urgent alerts. Press <b class="gd-ui">Show</b> to see the car on the map, <b class="gd-ui">Seen</b> when it is handled, or <b class="gd-ui">Mark all as seen</b>. Seen alerts are folded under <b class="gd-ui">Seen</b>.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Trips</b>: each booking&#39;s kilometres and top speed (red at the speeding level). Press the last trip to draw its route on the Cars map.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-pair-a-tracker-with-a-car" data-gd-task><h2 class="gd-h2">Pair a tracker with a car</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On the <b class="gd-ui">Setup</b> tab, a new tracker that reports shows under <b class="gd-ui">Trackers</b>, &quot;Reporting, not on a car yet&quot;. Press <b class="gd-ui">Pair</b>, choose the car and the install date.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Or press <b class="gd-ui">Pair a tracker</b> and type its device ID (the IMEI or serial number on the tracker).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The install date starts the Tracker Fee on the owner&#39;s invoice when the car has none yet. A replacement tracker keeps the car&#39;s first date; the old tracker is taken off by itself.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Remove</b> takes a tracker off a car (tick &quot;faulty&quot; for a broken one). The Tracker Fee is not changed.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-tracking-settings" data-gd-task><h2 class="gd-h2">Tracking settings</h2><p class="gd-p">On the <b class="gd-ui">Setup</b> tab, open <b class="gd-ui">Tracking settings</b>: the speeding level (140 km/h), the minutes of grace after the return time (15), the low battery level (20%), the hours before &quot;not reporting&quot; (6), the Ontario alert, and one optional zone (a name, its centre and a radius in km). History keeps a moving car&#39;s position once a minute for 90 days, trips and alerts for 365 days (at most 365: the privacy policy keeps tracker data 12 months).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Demo mode (off): simulated cars drive the GTA&#39;s highways here and on the Live map, for a demonstration. Nothing is saved. Turn it off before the trackers go live.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Make the ingest key</b> (at the bottom of Tracking settings): the relay or tracker service signs every batch of positions with it. It is shown once; making a new one stops the old one at once.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>The Live map shows the same cars with its Fleet layer (tick Fleet).</div></aside></section><section class="gd-task" id="fleet-and-listings-tracker-events-evidence-and-pound-flags-release-48" data-gd-task><h2 class="gd-h2">Tracker events, evidence and pound flags (release 48)</h2><p class="gd-p">The <b class="gd-ui">Events</b> tab of <b class="gd-ui">Fleet tracking</b> (pound flags show there too when a car is at a pound). It is off until the trackers are installed: an Admin turns on <b class="gd-ui">Tracker events</b> under <b class="gd-ui">Setup</b> &gt; <b class="gd-ui">Tracker event settings and charges</b>.</p><p class="gd-p">On, each event makes one alert per car, kind and 30 minutes (never a flood), an evidence record, and a notice to the renter and to the car&#39;s owner:</p><ul class="gd-ul"><li><b class="gd-ui">Speeding over 180, 220 or 300 km/h</b>: one record per event, at the highest limit reached, with that limit&#39;s speeding charge of Settings &gt; Program ($500, $1,000 and $2,500 plus HST by default). One event is one charge: 226 km/h is $1,000, not $500 plus $1,000. The renter is told what the Tracker recorded, the charge and the clause (rental agreement 10.5).</li><li><b class="gd-ui">Over the speeding alert level</b> (140 km/h) and <b class="gd-ui">harsh driving</b>: a friendly heads-up to the renter, no charge.</li><li><b class="gd-ui">Left Ontario</b>, <b class="gd-ui">driving after the return time</b>, a tracker unplugged or tampered with: a notice with the clause. No set charge.</li><li><b class="gd-ui">Left Canada</b>: urgent, once per crossing. Admins and on-duty Fleet get an alert, an email and a text at once (always on), Fleet gets an urgent To do, and the renter is told that leaving Canada needs written approval (rental agreement 10.1). Leaving Ontario for another province or a state reaches the same people the same way.</li><li><b class="gd-ui">Driving at night</b> (off unless you turn it on): staff and the owner only. The agreement sets no curfew.</li><li><b class="gd-ui">At a pound</b>: see Pound flags below.</li></ul><p class="gd-p">The <b class="gd-ui">Tracker events</b> table shows each record: when, the car and booking, the speed and the map point, where it came from, how many readings it keeps, its seal (a SHA-256), the charge and the clause, and who was told.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">To bill a speeding record, press <b class="gd-ui">Charge</b> on its row (an Admin or Finance). The charge is added to the booking with the evidence record attached, and it is taken from the deposit first.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The record goes into the dispute pack by itself, with the notice the renter got.</div></li></ol></div><p class="gd-p"><b class="gd-ui">Pound flags</b>: a car whose tracker parks inside a pound lot&#39;s radius for 20 minutes is flagged. Fleet gets an urgent To do and alert, Fleet and Admins an email, and the renter is told to call.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Call the lot (its phone and hours are on the flag), then the renter. Keep the receipts.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Record the path</b>: the non-return charge ($1,000) or the theft recovery charge ($1,500) with the tow, impound and storage costs, <b class="gd-ui">Recovered, nothing to charge</b>, or <b class="gd-ui">Not a pound</b>. Write what happened.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A charge still waits for its other evidence (the final late notice, the receipt) like every fee.</div></li></ol></div><p class="gd-p"><b class="gd-ui">Pound lots</b>: the known Ontario lots, with name, address, phone and hours. It starts with the lots the Toronto and Peel police publish.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Find the pins from the addresses</b> once; a lot with no pin cannot flag a car.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Edit</b> a lot to add its hours, fix its details or type its pin, and tick <b class="gd-ui">I checked these details with the lot</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Add a lot</b> for any other pound you know of.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Note</span><div>The renter&#39;s notice about a charge is always sent. The renter can mute the heads-up, and the owner can mute their alerts, in their own notification settings.</div></aside></section><section class="gd-task" id="fleet-and-listings-the-listing-pipeline" data-gd-task><h2 class="gd-h2">The listing pipeline</h2><p class="gd-p">Open <b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Listings</b>. A draft waiting for review shows Needs review.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Each row shows the car, plate, state, photos and the work done on it so far.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Start a listing</b> to begin one for a car that has none.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Open a car to review it.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/listings</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/560"><img src="/guides/img/admin-09-listings-desktop-970819b6.jpg" alt="" loading="lazy" decoding="async" width="1440" height="560"><span class="gd-pin" style="left:53.5%;top:37%" aria-hidden="true">1</span><span class="gd-pin" style="left:87.2%;top:21.1%" aria-hidden="true">2</span><span class="gd-pin" style="left:32.6%;top:37%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="fleet-and-listings-review-a-listing" data-gd-task><h2 class="gd-h2">Review a listing</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Steps to go live shows four numbered steps: <b class="gd-ui">1 Photos</b> (how many of the required photos are in, 14 for most cars, 13 for a two-seater with no rear seats), <b class="gd-ui">2 Cover plates</b>, <b class="gd-ui">3 Review</b> and <b class="gd-ui">4 Live on the site</b>. Each says what it needs and has one button to where it is done; the step to do now is in red. A step that stopped (a photo edit or the copy) shows under them with <b class="gd-ui">Retry</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Similar cars on file lists possible duplicates. Press <b class="gd-ui">Not a duplicate</b> or <b class="gd-ui">Same car</b>. An open flag does not keep the car off the site; only Same car does.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The copy is written by itself from the car&#39;s facts and published when it passes the checks: nothing to type. To change a line, press Change; that field is then locked and kept by every new version.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Under Photos, each public photo shows its plate state: Plate not checked, Plate covered or No plate visible.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/listings/704abf3d-8905-443d-a157-d52769cf7449</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/1100"><img src="/guides/img/admin-10-listing-review-desktop-352745fd.jpg" alt="" loading="lazy" decoding="async" width="1440" height="1100"><span class="gd-pin" style="left:20.6%;top:16.6%" aria-hidden="true">1</span><span class="gd-pin" style="left:86.1%;top:47.5%" aria-hidden="true">2</span><span class="gd-pin" style="left:19.9%;top:100%" aria-hidden="true">3</span><span class="gd-pin" style="left:74.9%;top:100%" aria-hidden="true">4</span></div></div></figure></div></section><section class="gd-task" id="fleet-and-listings-cover-the-licence-plate" data-gd-task><h2 class="gd-h2">Cover the licence plate</h2><p class="gd-p">The plates are checked by themselves. Every photo is looked at by the vision model within the day&#39;s free AI share: a plate it finds is blurred so no character can be read (the photo shows Covered automatically, with how sure it was), a photo with no plate is marked No plate visible (No plate seen automatically), and a photo it is not sure of stays Plate not checked for you. While photos wait, the Photos card says how many. A wrong decision: press <b class="gd-ui">Undo</b> on the photo (the photo as it was comes back, Plate not checked), or <b class="gd-ui">Not a plate: no plate visible</b> on a cover put where there is no plate.</p><p class="gd-p">To cover a plate yourself, press <b class="gd-ui">Cover the plate</b> on the photo. The editor opens right under it.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Check the box over the plate, or press <b class="gd-ui">Suggest the plate</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Drag over a plate to draw a box. Drag a box to move it, or its corner to resize it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The plate is blurred so no character can be read, only over the plate itself, with rounded corners and a soft edge. Nothing is drawn on a plate. A car with no front plate gets no box there. The studio photos Gemini makes have no plate at all: it is taken off cleanly, and a bumper without a plate is left as it is.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Save the covered photo</b>. <b class="gd-ui">Clear the boxes</b> starts over.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">No plate in the shot? Press <b class="gd-ui">No plate visible on this photo</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/listings/704abf3d-8905-443d-a157-d52769cf7449</span></div><div class="gd-imgwrap" style="aspect-ratio:690/703"><img src="/guides/img/admin-11-plate-editor-desktop-4219ad93.jpg" alt="" loading="lazy" decoding="async" width="690" height="703"><span class="gd-pin" style="left:42.5%;top:83.8%" aria-hidden="true">1</span><span class="gd-pin" style="left:49.6%;top:29.9%" aria-hidden="true">2</span><span class="gd-pin" style="left:4.3%;top:77.4%" aria-hidden="true">3</span><span class="gd-pin" style="left:15.5%;top:83.8%" aria-hidden="true">4</span><span class="gd-pin" style="left:18.1%;top:91.2%" aria-hidden="true">5</span></div></div></figure></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>The covered photo replaces the public one; the original is kept privately. Keyboard: N adds a box, the arrows move it, Shift and the arrows resize it, Delete removes it.</div></aside></section><section class="gd-task" id="fleet-and-listings-publish" data-gd-task><h2 class="gd-h2">Publish</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A real car that is not on the site is a line on To do: press <b class="gd-ui">Set rates and publish</b>. The daily rate is filled in (the car&#39;s own, or the suggested rate from similar cars or the class); change it if you like and press <b class="gd-ui">Publish now</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">On the car itself, the Listing tab has <b class="gd-ui">Publish now</b>; each open item of its checklist has a button to where it is done.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">From a listing review: press <b class="gd-ui">Approve and publish</b>, <b class="gd-ui">Approve, publish later</b>, or <b class="gd-ui">Send back</b> with what to fix.</div></li></ol></div><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>The plate check never holds a car back: a real photo whose plate is not checked stays private (the other photos, or the sample photos, show instead) and goes public by itself once its plate is covered or marked not visible. Listings already live show &quot;Plate not checked&quot; on such photos.</div></aside></section><section class="gd-task" id="fleet-and-listings-photos-filed-under-the-wrong-shot-and-interior-windows" data-gd-task><h2 class="gd-h2">Photos filed under the wrong shot, and interior windows</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On the Photos card, each shot lists its photos. A photo filed under the wrong shot: press <b class="gd-ui">Remove</b> under it, then <b class="gd-ui">Remove it</b>. The shot is free again: take or pick the right photo. The removed photo is kept privately and the removal is in the history. A live listing&#39;s photos change in the review instead (Reject).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Dashboard and seat photos: what shows through the windows is replaced by the studio background when the cut is clean (a quality check: some but not most of the frame seen through, high in the frame, a few clean regions, sharp edges). Otherwise the windows are blurred, and the photo is marked windows blurred. Nothing to do.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A car with 2 seats or fewer needs no Rear seats photo.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-a-listing-without-photos-yet-sample-photos" data-gd-task><h2 class="gd-h2">A listing without photos yet: sample photos</h2><p class="gd-p">A car can be listed before its photos are taken. Until then the site shows a sample photo.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Submit the listing without photos. The listing copy is still written for you from the car&#39;s details.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The car page and the car&#39;s card show a sample photo, captioned &quot;Sample photo&quot;, so renters know it is not this car. Staff see &quot;Using sample photos&quot; on the car and in Listings.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Publishing does not wait for a plate check: a sample photo has no plate.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Add the real photos when they are taken. Once real photos are approved they replace the sample at once; nothing else to do.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-sample-photos" data-gd-task><h2 class="gd-h2">Sample photos</h2><p class="gd-p"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Sample photos</b>. The pictures a car shows until its real photos are in.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Every body type has a built-in picture (sedan, SUV, truck, van, coupe, hatchback, electric car).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Add your own: choose the Body type, and a Make and Model if the photo is of that exact model, pick the Photo, and press <b class="gd-ui">Add the photo</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The most specific photo wins: make and model, then make and body type, then body type. <b class="gd-ui">Turn off</b> or <b class="gd-ui">Delete</b> a photo you no longer want.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Cars using sample photos lists the cars still waiting for real photos. Each real car showing sample photos is also a line on To do, with <b class="gd-ui">Add photos</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/settings/sample-photos</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/812"><img src="/guides/img/admin-36-sample-photos-desktop-55c64070.jpg" alt="" loading="lazy" decoding="async" width="1440" height="812"><span class="gd-pin" style="left:26.8%;top:28.9%" aria-hidden="true">4</span></div></div></figure></div></section><section class="gd-task" id="fleet-and-listings-publish-now-and-new-cars-published-by-themselves" data-gd-task><h2 class="gd-h2">Publish now, and new cars published by themselves</h2><p class="gd-p">Nothing between a new car and the site has to be finished first: the car goes on the site, and what is still open shows on its checklist.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b>, <b class="gd-ui">Publish new cars automatically</b> (on by default): a new real car goes on the site by itself as soon as it has its year, make and model and its rates, when it is added with rates, when its rates are saved, when it is added for an owner, or when an owner&#39;s application is approved.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Otherwise open the car: its Listing tab says why it is not on the site and has <b class="gd-ui">Publish now</b>. A car with no rates yet is published with the suggested rates (similar cars, else the class defaults in Program settings); change them later on the Rates tab.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Every real car has its listing from the moment it is added, as a draft. It shows in Listings and in Not on the site yet until it is published.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An owner&#39;s own application waits for your decision before its car is published by itself; Publish now still works.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">A car taken off the site by staff, or scheduled for a later date, is never published by itself: press <b class="gd-ui">Publish now</b>.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-the-checklist-what-is-still-open-on-a-listed-car" data-gd-task><h2 class="gd-h2">The checklist: what is still open on a listed car</h2><p class="gd-p">Open items never stop publishing. They show as warnings on the car&#39;s Listing tab and after Publish now.</p><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col">Item</th><th scope="col">What it means</th></tr></thead><tbody><tr><td>Paperwork</td><td>Ownership permit, registry forms, agreements signed, Forms C and D, upfront payment, registry visit, tracker, safety certificate</td></tr><tr><td>Insurance</td><td>Not on the fleet insurance policy yet: the car can be booked, but not handed over</td></tr><tr><td>Details</td><td>Colour, body, seats, gearbox: the car page leaves out what is missing</td></tr><tr><td>Photos</td><td>No real photos: sample photos stand in. A photo whose plate is not checked stays private until it is</td></tr><tr><td>No VIN yet</td><td>A car added by its plate alone: add the VIN when you have it</td></tr><tr><td>Possible duplicate</td><td>An open flag in Similar cars. Only Same car keeps the car off the site</td></tr><tr><td>Owner terms</td><td>The management fee (Revenue Share) and fees not set: a request uses the owner&#39;s terms or the standard grid</td></tr></tbody></table></div></section><section class="gd-task" id="fleet-and-listings-the-fleet-policy-rule-at-handover" data-gd-task><h2 class="gd-h2">The fleet policy rule at handover</h2><p class="gd-p">A program owner&#39;s car is listed and can be requested, offered and paid for while its paperwork is open. It is never handed over until the insurer confirms in writing that it is on the fleet insurance policy.</p><ul class="gd-ul"><li>Staff see a warning on a request and an offer for a car not on the policy yet.</li><li>The handover refuses the car until the insurer&#39;s confirmation is recorded (Owners and onboarding). The field app says so on the job.</li><li>Only real states keep a car off the site: retired, left the program, out of service, Turo only, bookings turned off, a self-managed owner in arrears, or a paused listing.</li></ul></section><section class="gd-task" id="fleet-and-listings-cars-on-sample-photos" data-gd-task><h2 class="gd-h2">Cars on sample photos</h2><p class="gd-p"><b class="gd-ui">Cars</b>, <b class="gd-ui">Listings</b> ends with <b class="gd-ui">Cars on sample photos</b>: each real car whose page still shows sample photos, with its newest handover photos (the check-in and check-out photos field staff take).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Where a handover photographed the car, press <b class="gd-ui">Use the handover photos</b>. They go into the car&#39;s listing as if taken on the capture screen.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">When every required shot is there, the listing is submitted: Gemini makes each photo from the original, then the listing waits for your review like any other.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A car with no handover photos yet gets them at its next handover, or press <b class="gd-ui">Start a listing</b> and take them.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The listing photos use no Cloudflare image processing: Gemini makes every photo and the site makes the sizes.</div></aside></section><section class="gd-task" id="fleet-and-listings-a-car-s-registration-and-documents" data-gd-task><h2 class="gd-h2">A car&#39;s registration and documents</h2><p class="gd-p">Open the car, then <b class="gd-ui">Owner &amp; documents</b>. The <b class="gd-ui">Registration</b> card:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Correct the <b class="gd-ui">VIN</b> (it is checked: 17 characters, the check digit, not on another car; decoded again for the body style and trim), the <b class="gd-ui">Year</b> and the <b class="gd-ui">Body style</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Type the <b class="gd-ui">Ontario permit number</b> and the date the <b class="gd-ui">Plate sticker expires</b>. Fleet gets a task 30 days and 7 days before; save the new date after the renewal and the task closes.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Under <b class="gd-ui">Documents</b>, choose the kind (<b class="gd-ui">Ownership permit</b>, Safety Standards Certificate, owner&#39;s insurance, other), pick the photo or PDF and press <b class="gd-ui">Upload</b>. The ownership permit clears that item of the owner&#39;s checklist.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">For the <b class="gd-ui">Safety Standards Certificate</b>, also type its number, the date it was issued and the date it expires. Fleet gets a task 30 days and 7 days before it expires; upload the new certificate with its dates and the task closes. It is a document on the car, not a service record, and nothing is billed to the owner.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Add a car</b> requires the ownership permit (the registration) under <b class="gd-ui">Documents</b>; the Safety Standards Certificate is optional. The permit is emailed to the insurer from the Blind Spot address and fills in a missing plate or VIN. Cars without one are listed on <b class="gd-ui">Ownership documents</b> (the Fleet To do opens it): choose all the permits at once and each is filed on its car. Set the insurer&#39;s email for new cars on <b class="gd-ui">Incident cards</b>, in the policy form.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-a-car-added-under-the-wrong-owner" data-gd-task><h2 class="gd-h2">A car added under the wrong owner</h2><p class="gd-p">Open the car, Overview, <b class="gd-ui">Who supplies the car</b>, <b class="gd-ui">Move to another owner</b>. Choose the owner, or <b class="gd-ui">CarmaCars (owner not known yet)</b>: the car becomes a company car, with no owner schedule or terms.</p><ul class="gd-ul"><li>The car&#39;s unsigned owner application and vehicle schedule are withdrawn (kept in the history), and its draft owner invoices are deleted. Nobody is notified.</li><li>It is refused once anything for the car is signed, issued, paid or on a statement.</li></ul><h3 class="gd-h3">The VIN from the car, not typed</h3><p class="gd-p">Every VIN field (Add a car, Add a car for an owner, the car&#39;s <b class="gd-ui">Registration</b>, <b class="gd-ui">Start a listing</b>) has <b class="gd-ui">Scan the barcode</b> and <b class="gd-ui">Photo of the VIN</b>. Scan the barcode in the driver&#39;s door frame or at the bottom of the windshield: the phone&#39;s camera reads it by itself. Or take a photo of the VIN plate or sticker: the barcode in it is read first, else the photo is read for the printed VIN. The VIN is checked (17 characters, the check digit; I, O and Q become 1 and 0) and decoded as when you type it. Check it against the car before saving.</p><h3 class="gd-h3">Photos in any order</h3><p class="gd-p"><b class="gd-ui">Add photos</b> on the listing takes any number of photos at once from the camera roll. Each is sorted to its shot by itself (front three-quarter, sides, rear, dashboard, seats and the rest); a shot that already has its photo sends the new one to the extra photos, so nothing is replaced by accident. The shots are a guide, not a rule: a listing is complete with 10 photos that can go on the site and one outside photo for the cover. Outside photos get the studio background: the car is cropped to its edges and placed big in the frame with its wheels on the floor and a soft shadow under the tyres, and any corner watermark or caption beside the car is left out. Inside and detail photos are kept as taken; when one has a watermark, a logo or caption text on it, the edge with the mark is cut off by itself, and a photo whose mark cannot be cut off (one in the middle) stays off the site until you replace it. <b class="gd-ui">Cover the plate</b> opens on every outside photo with the plate box suggested; check it and save.</p><p class="gd-p">Outside photos made before the newest framing (the car small in the frame, or without the model&#39;s name behind it) are made again with <b class="gd-ui">Frame the outside photos again</b> above the photos of the listing, then <b class="gd-ui">Yes, frame again</b>. The cover and the main outside views get the model&#39;s name lettered behind the car, as on the sample photos (for example CLA, C CLASS, AMG GT). The photos leave the site until their plates are checked again: the plate box is suggested on the new photos; check each and cover it. On a published listing each goes back on the site once its plate is checked.</p></section><section class="gd-task" id="fleet-and-listings-showroom-photos" data-gd-task><h2 class="gd-h2">Showroom photos</h2><p class="gd-p">Outside photos go in the CarmaCars showroom by themselves. When a real photographed room is stored (dealership or studio photos licensed for commercial use, fetched once from Wikimedia Commons with their author and licence kept), the car stands in it: about 70% of the width, its wheels on the room&#39;s floor, a soft shadow and a faint reflection under it, its light matched to the room, and no sign or lettering on the real wall. Program settings &gt; Listings has the switch (Photographed showroom rooms, on), the car&#39;s width and the cut-out quality floor: a cut-out that is not clean enough (pieces, a blurry or ragged edge) is never placed in a room, the real photo is used instead (its plate covered as usual) and the photo says so. Without a stored room it is the drawn dark showroom: a simple dark dealership with linear lights in the ceiling, a slatted wood wall between two light strips with a big lit CarmaCars sign, and a polished dark floor with the car&#39;s reflection and a shadow under each tyre. Every angle of a car is in the same room, and the cover has the model&#39;s name in metal letters on the wall under the sign. The image model may relight the car or turn it slightly; a photo that shows another car, model or colour is not used. <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Listings</b> has the switch (Showroom photos, on), the image model that makes the photos look photographed, and its daily limit. Past the limit, or when the image model is not available, the site makes the showroom itself for free, and the photo says why under it.</p><ul class="gd-ul"><li>A car whose photos were made on the black studio: press <b class="gd-ui">Apply showroom to this car</b> above its photos, then <b class="gd-ui">Yes, apply</b>.</li><li>Every car at once: <b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Showroom photos</b> &gt; <b class="gd-ui">Apply showroom to every car</b>, then <b class="gd-ui">Yes, every car</b>.</li><li>Under a photo in the showroom: <b class="gd-ui">Redo</b> makes it again, <b class="gd-ui">Back to the original</b> puts back the version before the showroom.</li></ul><p class="gd-p">A car that stays where it was keeps its plate check. When the image model made the photo, check the plate again: the photo is off the site until you do. Photos made in the first showroom are made again in the new one with <b class="gd-ui">Apply showroom to this car</b> or <b class="gd-ui">Apply showroom to every car</b>.</p></section><section class="gd-task" id="fleet-and-listings-failed-photos" data-gd-task><h2 class="gd-h2">Failed photos</h2><p class="gd-p">The site makes the photo sizes itself: the image service is asked only to cut the car out (<b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Listings</b>: the switch to let the image service make every photo step is off). When the image service is busy or over its allowance, the photo still goes on the site from the original and is made again later. A listing marked Failed has <b class="gd-ui">Retry failed photos</b> in its note; <b class="gd-ui">Retry failed photos</b> at the top does every listing. They are made again a few at a time, and the listing leaves Failed when they are done.</p></section><section class="gd-task" id="fleet-and-listings-the-primary-photo-is-always-the-front-exterior-release-43" data-gd-task><h2 class="gd-h2">The primary photo is always the front exterior (release 43)</h2><p class="gd-p">The first photo of every car on the site, in the cards, the feeds and the Marketplace kit is its exterior at the standard angle (front three-quarter, in the dark showroom). An inside photo is never ahead of an outside one, and the cover mark follows by itself whenever photos are added, made again or reordered.</p><ul class="gd-ul"><li><b class="gd-ui">Primary photo is not exterior</b> is a flag and a filter in <b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Vehicles</b>: it marks a car whose first photo is an inside one because its best outside photo is not on the site yet, or it has none. Add or approve an outside photo and the flag clears by itself.</li><li><b class="gd-ui">Make the photos in the Gemini studio</b> on the car page makes every photo of the car again from its original with Gemini, and generates its missing angles. A photo Gemini cannot make well stays off the site, flagged. It needs the image model switched on in Program settings, Listings.</li><li>The same press checks the car&#39;s <b class="gd-ui">Other detail</b> photos again: an outside view filed there is moved to the outside photos (the front three-quarter becomes the first photo) and made in the showroom. This is what clears the flag on a car that showed nothing to redo.</li><li>Every outside photo has the same room behind it: Gemini replaces the whole background from the original photo.</li><li>Every plate is blurred; nothing is drawn on it and there is no text anywhere else. Inside photos stay sharp from front to back.</li><li><b class="gd-ui">Redo every car with Gemini</b> (Listings, Showroom photos; Admin and Fleet) is the same as <b class="gd-ui">Redo every car</b> on the Photo standard card.</li></ul></section><section class="gd-task" id="fleet-and-listings-the-photo-standard-every-photo-made-by-gemini-release-45" data-gd-task><h2 class="gd-h2">The photo standard: every photo made by Gemini (release 45)</h2><p class="gd-p">Every listing photo is made by Gemini from the original photo, never from a cut-out. Outside photos get their whole background replaced by the CarmaCars showroom, with nothing of the place they were taken in left. Inside photos are cleaned up (no clutter) and sharp from front to back. Every plate is blurred so no character can be read; no plate is drawn and there is no text anywhere else on the photo.</p><ul class="gd-ul"><li><b class="gd-ui">The check.</b> A second Gemini look compares each new photo with the original and refuses it when the old background shows, the car is warped, another colour or model, has parts added or missing, a plate can be read, or there is text anywhere. The site also checks the edges are the dark showroom. A refused photo is made again, twice; then it stays off the site and is counted as flagged.</li><li><b class="gd-ui">Missing angles.</b> Every car shows the standard set: front three-quarter, front, side profile, rear three-quarter, rear, dashboard, front seats, rear seats and trunk. An angle the car has no photo of is generated by Gemini from the car&#39;s own photos, in the same showroom, and marked <b class="gd-ui">AI generated</b> on the listing (staff only). A real photo of that angle replaces it by itself.</li><li><b class="gd-ui">The order.</b> The front three-quarter is always first, then the other outside photos, then the inside ones. A car whose first photo would be an inside one shows no photos and cannot be published until it has an outside one; its front three-quarter is generated first.</li><li><b class="gd-ui">By itself.</b> Every 5 minutes the job brings the next cars to the standard, newest listed cars first, until every car is done (about a day for the whole fleet). A photo already at the standard is never made again unless you ask. <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Listings</b>: the daily Gemini limit (2000 calls), the calls kept for new uploads (50) and the switch.</li><li><b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Photo standard</b> (Admin and Fleet) shows each car: photos at the standard out of all, AI angles, flagged photos and the last run. <b class="gd-ui">Redo this car now</b> makes all of its photos again at once; <b class="gd-ui">Redo every car</b> makes every photo of every car again. <b class="gd-ui">Make the photos in the Gemini studio</b> on a car page does the same as Redo this car now.</li></ul></section><section class="gd-task" id="fleet-and-listings-the-first-photo-plain-with-a-model-or-a-flyer" data-gd-task><h2 class="gd-h2">The first photo: plain, with a model, or a flyer</h2><p class="gd-p">On a listing, under <b class="gd-ui">First photo</b>, choose what shows first on the site and in the Marketplace kit. Switch any time; the other photos stay as they are.</p><ul class="gd-ul"><li><b class="gd-ui">Plain car</b>: the cover photo as it is (the default).</li><li><b class="gd-ui">With a model</b>: a car-show photo made by the image model, with a fully clothed adult model beside the car. It needs the image model; until it is made (or when the image model is not there) the plain cover shows, and the listing says why.</li><li><b class="gd-ui">Flyer</b>: the cover photo with a band like a printed flyer: the car, the price a day from its live rates, the call to action, a badge and the logo. When the price, the words or the cover photo change, it is made again by itself within 10 minutes; the plain cover shows meanwhile.</li></ul><p class="gd-p"><b class="gd-ui">Make it again</b> makes the chosen one again. The words of the flyer and the description of the model are in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Listings</b> (First photo &quot;flyer&quot; and First photo &quot;with a model&quot;); {car}, {price}, {weekly} and {monthly} are filled for each car.</p></section><section class="gd-task" id="fleet-and-listings-marketing-photos-in-other-scenes" data-gd-task><h2 class="gd-h2">Marketing photos in other scenes</h2><p class="gd-p">For Marketplace and social posts, a car&#39;s outside photos can be made again in other scenes. The website keeps its own photos in the dark showroom: a marketing set never replaces them.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a listing, under <b class="gd-ui">Marketing photos</b>, choose a scene, or <b class="gd-ui">Mix: a different scene on each photo</b>, and press <b class="gd-ui">Make the marketing set</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The copies show as they are made. The dark showroom and the plain white studio are made by the site when the image model is not there; the photographic scenes (a bright showroom, a city street at night, the Toronto waterfront, a parking garage, Highway, a scenic road, Brick building) need the image model, and say so on the copy when it is not there.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Download (ZIP)</b> takes the set; the Marketplace kit&#39;s <b class="gd-ui">With scenes (ZIP)</b> takes the same set.</div></li></ol></div><p class="gd-p"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Marketing scenes</b> lists the scenes. A scene made in a real place has a photo of that place: Brick building picks its photo by itself: the widest outside photo, as taken, of the shareholders&#39; own cars. To use another, press <b class="gd-ui">Change the reference photo</b> and pick one (the shareholders&#39; cars&#39; photos come first), or upload one. The scenes&#39; names and words are in the <b class="gd-ui">Marketing scenes</b> setting.</p></section><section class="gd-task" id="fleet-and-listings-extra-photos" data-gd-task><h2 class="gd-h2">Extra photos</h2><p class="gd-p">A photo that fits no shot is an extra photo. Under the shots, <b class="gd-ui">Extra outside photos</b> (put on the studio background) and <b class="gd-ui">Extra inside and detail photos</b> (touched up) each take any number at once. They count toward the 10 photos, get the same plate check, and come after the standard shots on the car&#39;s page.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">In the review, <b class="gd-ui">Extra photos, in their order on the car page</b> lists them.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Drag a photo by its handle (⋮⋮), or press <b class="gd-ui">Earlier</b> or <b class="gd-ui">Later</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Save the order</b>.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-fix-a-cut-out" data-gd-task><h2 class="gd-h2">Fix a cut-out</h2><p class="gd-p">When the background removal cuts badly (a mirror or a wheel missing, background left beside the car), press <b class="gd-ui">Edit the cut-out</b> under the outside photo.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Cut-out</b> shows the car over the photo as taken, shown faintly. Choose <b class="gd-ui">Erase</b> and brush over what should go, or <b class="gd-ui">Restore</b> and brush over what the cut-out took off. Set <b class="gd-ui">Brush size</b> and <b class="gd-ui">Zoom</b>; when zoomed, <b class="gd-ui">Move the view</b> pans. <b class="gd-ui">Undo</b> takes back the last stroke.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">On the studio</b> shows the car on the studio background. Drag the car to move it and use <b class="gd-ui">Size</b> to make it larger or smaller. <b class="gd-ui">Centre and full size</b> puts it back.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Save as a new version</b>. The photo is made again in about a minute; the version before and the photo as taken are kept. <b class="gd-ui">Reset to the automatic cut-out</b> starts again from the automatic one.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>If the car did not move, the plate check carries over: a photo marked no plate visible stays so, and a covered plate is covered again on the new photo when the review is open. If the car moved, check the plate again. A photo made before cut-outs were kept shows <b class="gd-ui">Make the cut-out</b> first; the editor opens by itself when it is ready.</div></aside><p class="gd-p">Every photo also gets a light touch-up by itself (exposure, levels, a little contrast and colour, mild sharpening), never enough to change the paint colour or hide a scratch. Turn it off for one photo with <b class="gd-ui">Use original colours</b> under it (the photo is made again; approve it again), or for every photo in Admin &gt; Settings &gt; <b class="gd-ui">Program settings</b> (Listings) with <b class="gd-ui">Auto-enhance listing photos</b>. The photo as uploaded is always kept.</p></section><section class="gd-task" id="fleet-and-listings-import-photos-from-a-google-drive-link" data-gd-task><h2 class="gd-h2">Import photos from a Google Drive link</h2><p class="gd-p">The owner often hands over a car&#39;s photos as a public Google Drive folder, or one big folder with a folder per make and then per car. You do not download them: paste the link.</p><p class="gd-p"><b class="gd-ui">One car.</b> On the car&#39;s listing, under the capture, <b class="gd-ui">Import photos from a Google Drive link</b>. Paste the folder link (shared with Anyone with the link) and press <b class="gd-ui">Import the photos</b>. Every photo in the folder, and in the folders inside it, is added to this car as if you had pressed Add photos: each is sorted to its shot (else filed as an extra photo, in file-name order), put on the studio background and checked for its plate. The box under the link, <b class="gd-ui">Submit the listing for processing when its photos are in</b>, is on by default.</p><p class="gd-p"><b class="gd-ui">Many cars.</b> <b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Import photos from Drive</b> (a button on Vehicles). Paste the top folder&#39;s link and press <b class="gd-ui">Read the folder</b>. The page walks every folder and proposes a car for each folder that holds photos, from the year, make, model, colour and plate in the folder names (the make folder above counts; 01 Motors partner cars come first). Check the table: tick or untick <b class="gd-ui">Import</b>, change the car in the list (the likely cars come first), leave out a folder with <b class="gd-ui">Do not import this folder</b>. A line marked <b class="gd-ui">Check this one</b> matched two alike cars. Then press <b class="gd-ui">Import N photos from M folders</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The page follows the import by itself. You can leave it and come back: it runs in the background.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The end shows the summary: imported, skipped and failed, and why for each (a file over 15 MB, a file that is not a photo, the same photo already on the car, a folder not shared).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Try the failed photos again</b> takes only the ones that failed. Pressing Import on the same link again never adds a photo twice: a Drive file already on the car is skipped, and so is the same picture under another name. A photo you took off the car can be imported again.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>JPG, PNG, HEIC and WebP only (HEIC and WebP are made JPEG first). At most 15 MB a photo, 600 photos, 400 folders and 4 GB in one import. Drive is asked politely, one photo at a time; a big import takes a while.</div></aside><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Without a key, Drive shows only the first 50 files of a folder on its public page; a folder with more is read in full when Drive allows it. In <b class="gd-ui">Settings</b>, the <b class="gd-ui">Photo import from Google Drive</b> box takes a Google API key with the Drive API on (after it is saved only its last 4 characters are shown, and it is never written to the change log): with it, folders of any size are read and photos download without Drive&#39;s warning pages.</div></aside></section><section class="gd-task" id="fleet-and-listings-test-bookings-and-deleting-a-car" data-gd-task><h2 class="gd-h2">Test bookings and deleting a car</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a booking made only to try the site, press <b class="gd-ui">Mark as a test booking</b> (Admins only; the reason is optional). <b class="gd-ui">Make it a real booking again</b> undoes it.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A car whose bookings are all test bookings can be deleted: the test bookings and their test payments go with it, and a copy is kept in the archive of deleted requests.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A car with a real booking cannot be deleted.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-pickup-from-owner-and-return-to-owner-release-28" data-gd-task><h2 class="gd-h2">Pickup from owner and return to owner (release 28)</h2><p class="gd-p">On a car&#39;s page, <b class="gd-ui">Pickup from owner and return to owner</b> records the car&#39;s condition when CarmaCars picks it up from its owner or gives it back: the date and time, km, fuel, many photos at once with the suggested angles, and notes. <b class="gd-ui">Add photos</b> adds more to a record later. The owner sees these records read only on the car&#39;s page in their portal. They are the baseline condition for any dispute.</p></section><section class="gd-task" id="fleet-and-listings-incident-cards-release-34" data-gd-task><h2 class="gd-h2">Incident cards (release 34)</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Vehicles</b> &gt; <b class="gd-ui">Incident cards</b> prints the card for each car: what to do in an accident or a breakdown, the support number from Settings, a roadside number when there is one, a QR code to report it in the app, and the fleet insurance slip. Open a car and press <b class="gd-ui">Incident card</b> to print only that car; on the list, <b class="gd-ui">Print all cars</b> prints them all, two cards to a Letter page with crop marks, ready to laminate. Under Fleet insurance policy press <b class="gd-ui">Add the policy</b> (the insurer, the policy number, the dates, the named insured, the roadside number on the slip) and choose the uploaded slip if you have one: it is printed as it is, otherwise the fields are. The card never shows a premium. Fleet staff print the same cards from their portal.</p></section><section class="gd-task" id="fleet-and-listings-field-jobs-shifts-and-who-gets-a-job" data-gd-task><h2 class="gd-h2">Field jobs, shifts and who gets a job</h2><p class="gd-p"><b class="gd-ui">Cars</b>, then <b class="gd-ui">Field jobs</b>, is the board Fleet uses, with every action Fleet has. Shifts are paused (release 50): none is published by itself (Program settings, Shifts published by themselves, off), the open shifts nobody claimed were cancelled, and the claimed ones stay with their jobs. <b class="gd-ui">Publish shifts</b> still adds one by hand. A job goes on a shift somebody works first (a person on it who has passed the academy basics), else on an open shift; a job on a shift nobody works moves within the hour once a worked shift is near. A job with no shift near that starts within two days goes straight to the least busy field person who may work and whose availability covers that day and time, without a shift, and they get the job notice (with nobody available it stays unassigned); a renter&#39;s job 2 hours out that nobody acknowledged alerts the person on it and every Admin every 30 minutes; a later one stays unassigned, and those with nobody to work them give Fleet one To do, <b class="gd-ui">field job(s) have no shift anybody works</b>. Every job still goes on a shift and to its person (Who gets an automatic job: the least busy): a shift of its own day first; on a day without one, a pickup goes on the shift before it and a return on the shift after it; work not done when a shift ends moves to the next shift every hour. Switched back on, shifts are published by themselves from the shift template (one shift of 10:00 to 17:00 every second day by default, 14 days ahead, only forward from the latest shift), with a shift of its own for any handover or return no shift covers, and a shift you cancel is not published again. Field staff take them. <b class="gd-ui">Missing check-in and check-out</b>, on the same page, lists every past rental without its photos and readings, with <b class="gd-ui">Give to field staff</b>. Jobs go on shifts, not on people: each job is put on the shift covering its time (or that day&#39;s), whoever holds the shift does it (several people share the jobs, least busy first), a shift nobody holds keeps its jobs for whoever claims it, and work lands only on days with shifts (work due on a day without shifts moves to the day before, or to the next day with shifts when it comes in on the day; the booking&#39;s own times never change). A booking whose handover or return falls on a day with no shifts shows a warning on the board and on the booking. <b class="gd-ui">To a shift</b> moves a job to another shift. You can give a job to a field person on a shift that day or to an Admin, take it off with <b class="gd-ui">Unassign</b> (tick <b class="gd-ui">Tell them</b> to let them know), and an Admin who holds a job opens it on the field portal. A person who has not passed the academy cannot be given a job or take a shift. A shift with jobs and nobody on it within 24 hours alerts Fleet and the Admins once.</p><h3 class="gd-h3">Shifts in your Google Calendar (release 50)</h3><p class="gd-p">In Settings &gt; <b class="gd-ui">My profile</b> (and at the bottom of <b class="gd-ui">Field jobs</b>), <b class="gd-ui">Add shifts, townhalls, interviews and Admin calls to my calendar</b> gives you a private calendar link with every field shift, 14 days back to 60 days ahead: the day, the start and end (Toronto time), who claimed it or Open, the tasks on it and a link back to it. It also has the weekly townhall and the weekly Admin call (the next 8 of each) and every booked interview call with its time, the applicant&#39;s first name, the role and the call link. Each booked interview call also comes to every Admin once as a calendar invite by email, and again only if its time changes.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Add to my calendar</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Google Calendar</b>, then <b class="gd-ui">Add</b> in Google. Or <b class="gd-ui">Apple Calendar</b> or <b class="gd-ui">Outlook</b>, or <b class="gd-ui">Copy link</b> and add it in another calendar app by URL.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Google and Outlook refresh a subscribed calendar on its own schedule, every few hours, so a change can take that long to show.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Keep the link to yourself. <b class="gd-ui">Regenerate link</b> makes a new one and stops the old one; <b class="gd-ui">Turn off</b> stops it.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-every-view-generated-from-the-car-s-photos-release-47" data-gd-task><h2 class="gd-h2">Every view generated from the car&#39;s photos (release 47)</h2><p class="gd-p">Every car shows nine generated views in the order of the sample photos: front three-quarter (always first, the cover), side profile, rear three-quarter, front, rear, dashboard, front seats, rear seats and trunk. Gemini makes each car from references; the site puts it on the same dealership background, so every car stands in the same room.</p><ul class="gd-ul"><li><b class="gd-ui">What Gemini is sent.</b> The car&#39;s listing photos (its exact colour, trim and wheels); when it has none of that side (outside or inside), its newest check-in and check-out photos instead (only as references: they are never shown on the site). Then the sample view of that angle (for the camera position only) and the stock photo of the model. Gemini makes the car alone on a flat key colour; it never draws the room. Plates taken off, no text, no logos added.</li><li><b class="gd-ui">The check.</b> A second Gemini look compares the result with the real photos (same car, colour, wheels and trim, nothing warped, not a render) and with the angle. A refused view is made again, twice, told what was wrong; still refused, it is flagged (release 50: only views that passed are on the site).</li><li><b class="gd-ui">The real photos.</b> They stay in the car&#39;s record and on the Admin car page, marked as they were; the site shows the generated view of an angle in place of the real one only once it has passed. Generated views are marked <b class="gd-ui">AI generated</b> for staff only.</li><li><b class="gd-ui">By itself.</b> Every 5 minutes the job takes the front three-quarter of every car first (newest listed first), then the other angles, within the daily Gemini limit (about a day for the whole fleet). <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Listings</b>: the switch for the generated views.</li><li><b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Photo standard</b> shows each car&#39;s <b class="gd-ui">Generated set</b> (views made out of nine, being made, flagged, and &quot;from check-in photos&quot; when those were used). <b class="gd-ui">Redo this car now</b> and <b class="gd-ui">Redo every car</b> make the generated views again too; the views on the site stay until the new ones pass.</li><li><b class="gd-ui">Showroom background plates</b> (<b class="gd-ui">Program settings</b>, Admin): the room for front, side and rear views. Gemini made them once and a second look confirmed each looks like a real photo. Upload a real photo of a showroom (empty floor in the middle, no people, cars, signs or logos) to replace one or all three; <b class="gd-ui">Make a new one</b> has Gemini make it again.</li></ul></section><section class="gd-task" id="fleet-and-listings-the-studio-set-every-car-photographed-the-same-way-release-4" data-gd-task><h2 class="gd-h2">The studio set: every car photographed the same way (release 48)</h2><p class="gd-p">Every car gets the same nine views, as if all were photographed in one studio on one day: the same angle, camera height, lens and framing for each view, the car facing the same way as the sample covers (the front three-quarter and the side with the nose to the left), plates taken off cleanly, the car itself unchanged.</p><ul class="gd-ul"><li>The scene: every car stands in the same scene so the covers line up as you scroll: the dark dealership with the CarmaCars sign on the wall by default, with the model&#39;s name on the wall behind the car on the first photo. <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Listings</b>: the scene for every car. On a car, <b class="gd-ui">Studio photos</b> &gt; <b class="gd-ui">Scene</b> picks another for that car only (highway, brick building and the other marketing scenes).</li><li>No photo of an angle? Gemini makes it from the car&#39;s other photos. A car with no photo at all gets its outside views from the stock photo of its model, in its own colour.</li><li>One set everywhere: once a car&#39;s front three-quarter is made, the site shows only its made views, in the standard order, the front three-quarter first: the same photo on the home page, the search cards, the car page, the partner feeds and in the sitemap. The real photos stay in the car&#39;s record.</li><li>The check: Gemini checks each view against the car&#39;s own photos: the same car (model, colour, wheels), the right angle, the nose the right way, the old background gone (the site also measures it), no readable plate. Smaller doubts (framing, a part the photos do not show) stop only the first two tries.</li><li>On a car, <b class="gd-ui">Studio photos</b> shows each view beside the car&#39;s own photos of that angle, marked <b class="gd-ui">AI</b>. <b class="gd-ui">Make again</b> makes one view again; <b class="gd-ui">Take off the site</b> and <b class="gd-ui">Put on the site</b>.</li><li><b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Photo standard</b> shows the fleet&#39;s progress: views made out of all, cars with their studio cover, and about how many days are left at Gemini&#39;s daily limit.</li><li>Marketing set: <b class="gd-ui">Make the marketing set</b> uses the studio views (the same angle and cover as the site) in the scene you choose, plus up to three lifestyle shots: an adult model with the car, styled like a luxury car advert, always fully dressed and tasteful. Each is marked <b class="gd-ui">AI</b>; tick <b class="gd-ui">In the ZIP</b> for the photos you want in a post. A lifestyle shot Gemini declines is skipped.</li><li>Background plates (<b class="gd-ui">Program settings</b>, Admin): one set per scene. Choose the scene, then upload a real photo of the place to replace one or all three.</li></ul></section><section class="gd-task" id="fleet-and-listings-studio-renders-first-release-48" data-gd-task><h2 class="gd-h2">Studio renders first (release 48)</h2><ul class="gd-ul"><li>Every car gets the full studio set made from its own photos: same colour, wheels and trim, the same framing for every car.</li><li>On the site the views come first, in the sample photos&#39; order: front three-quarter (the cover), side profile, rear three-quarter, front, rear, dashboard, front seats, rear seats, trunk. Up to six of the car&#39;s real outside photos follow, each cut out on the same dealership background. The real photos themselves stay in the car&#39;s record.</li><li>A render goes live as soon as it passes the photo check. There is no approval step. To change one, open the car, <b class="gd-ui">Studio photos</b>, then <b class="gd-ui">Make again</b> or <b class="gd-ui">Take off the site</b>. Taking the side profile off makes the next render the cover.</li><li>The car page says <b class="gd-ui">Rendered photos</b> above the gallery, with <b class="gd-ui">See its real photos</b>.</li><li>New cars get their renders by themselves. To do every published car now: <b class="gd-ui">Listings</b>, <b class="gd-ui">Photo standard</b>, <b class="gd-ui">Render every published car</b>. The line beside it shows how many cars are done. It works within the image model&#39;s daily limit.</li><li>When a car&#39;s set is live, the owner gets an email and an alert (&quot;Your car has new studio photos&quot;), and Fleet gets &quot;Studio photos live&quot; in the next digest. Look the photos over.</li><li>The Cars filter lists one model per family (for example CLA-Class or 3 Series). The trim shows on the car. A car whose model family is not recognised is listed in <b class="gd-ui">Data health</b>: fix the typo, or ask for the family to be added.</li></ul></section><section class="gd-task" id="fleet-and-listings-one-look-studio-renders-only-release-50" data-gd-task><h2 class="gd-h2">One look: studio renders only (release 50)</h2><ul class="gd-ul"><li>Once a car has a studio view that passed, the site shows its studio views: the car page, the cards, the landing and area pages, the partner feeds, the social preview image and the car picture in emails. The car&#39;s own photos are shown only cut out on the studio background.</li><li>The studio (R50 hotfix 2): the site checks that the background is one flat key colour and the whole car is in the frame, before anything else is paid. Then Gemini checks the car, the view, the way the nose points and the plates against the real photos. Then the site cuts the car out and puts it on the dealership background with the CarmaCars sign, at its view&#39;s size and place. The background is one image, exactly the same for every view of every car (no car name on the wall).</li><li>The views are exactly the sample photos&#39; angles, in the same order: front three-quarter (the cover), side, rear three-quarter, front, rear, dashboard, seats, wheel. A view the car has no photo of is made by Gemini from the car&#39;s other photos (its listing photos, else its check-in and check-out photos), the same paint, rims and trim. Then up to six of the car&#39;s real outside photos follow, each cut out on the same background. A refused view is made again, told why, after 20 minutes, then an hour; after three tries it is flagged with the reasons on <b class="gd-ui">Photo standard</b>.</li><li>Home, heroes and sample cards: where a section or a card shows a sample car, a real car takes its place only as a cutout (the car alone on the section&#39;s own picture, or on the studio background on a card), never its full photo with its background.</li><li>The cost guard: Each Gemini image counts in the daily photo budget (Program settings). One view gets at most 3 image calls a day. When the last 24 hours took more than 8 image calls for each view that passed, the studio pauses for a day and the Admins get an alert. <b class="gd-ui">Photo standard</b> shows the calls, the spend and the pause; clear <b class="gd-ui">Listing photo r48 paused at</b> in Program settings to start again sooner. A Gemini check that gives no verdict is recorded with its cause (the error Google sent, an answer cut off, or no answer in time).</li><li>No view passed yet: the car shows its photos as before (its own photos, or the sample photos with their caption), never the empty studio. Its own photos stay in the car&#39;s record, for the views and for staff.</li><li><b class="gd-ui">Studio grid.</b> <b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Photo standard</b> &gt; <b class="gd-ui">Studio grid</b> shows every published car&#39;s views side by side, with <b class="gd-ui">Live</b>, <b class="gd-ui">Being made</b>, <b class="gd-ui">Gate refused</b> or <b class="gd-ui">Flagged</b> and the reasons, so a view that drifts from the others is easy to spot. Use <b class="gd-ui">Make again</b> on the car&#39;s <b class="gd-ui">Studio photos</b> to redo one..</li></ul></section><section class="gd-task" id="fleet-and-listings-add-old-photos" data-gd-task><h2 class="gd-h2">Add old photos</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Check-in visits</b> &gt; <b class="gd-ui">Add old photos</b> is the same screen field staff, Fleet and customer service use: photos of an earlier check-in or check-out onto its booking, for every booking picked up or returned in the last <span class="gd-url">old_photos_days</span> (60), whoever handled it. One booking at a time, or <b class="gd-ui">A pile of photos</b> sorted by the time each was taken and the plate read from it. Each photo shows on the photo report as &quot;added later by&quot; the person with its capture time; nobody outside the team is told. The windows are in Settings &gt; Program settings &gt; Field jobs and handovers: <span class="gd-url">old_photos_days</span>, <span class="gd-url">old_photos_match_hours</span>, <span class="gd-url">old_photos_group_minutes</span>.</p></section>');
-- GUIDES 7391 END
