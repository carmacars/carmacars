-- 7896 (REQ-1483, the owner, Dec 29 2026): "The agents should just know on their own that cars are coming back, they have to get booked in.
-- Cars are sitting, they have to get booked in."
--   7761 looked only at a car due back within 72 hours: never at a car that sits, never at one that came back late, and one unpaid offer was
--   enough to stop it. From here one list, app.cars_to_fill, has every car of ours with a day or more that nobody has paid for. The Sales
--   agent gets a To do for each, every day, until it is paid for, with people to write to. Its follow-ups name the same cars.
--   Also: a car whose pickup was never recorded counts as out when it is late; an offer on a car that is not back goes to Sales for another
--   car; the next renter of such a car is offered one; an offer that expires is followed up once, not every half hour.
-- The agents write and offer as they already may. Nothing here messages, accepts or charges anyone by itself.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7896: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- ---------------------------------------------------------------- 1. which cars are with us
-- late, and the pickup was never recorded: out all the same (seen Dec 29: such a car was offered to three people)
select pg_temp.patch_fn('app.car_out_blocker(uuid,uuid)'::regprocedure,
  $o$where b.vehicle_id = p_vehicle and b.status = 'on_rent' and b.return_at < now() and not coalesce(b.is_placeholder, false)$o$,
  $n$where b.vehicle_id = p_vehicle and b.status in ('on_rent', 'confirmed') and b.return_at < now() and not coalesce(b.is_placeholder, false)
        -- 7896: a pickup never recorded and long over is a no-show
        and (b.status = 'on_rent' or app.booking_is_out(b) and greatest(b.return_at, app.agreed_return(b.id)) > now() - interval '1 day')$n$);

-- The renter wrote about a fault or damage on this rental. It never keeps the car off the list (the owner, Dec 29: "Stop marking cars
-- unavailable based off of customers' complaints"): staff get one job to look at it, app.complaint_checks below.
create function app.renter_says_fault(p_booking uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from bookings b join renters r on r.id = b.renter_id
           cross join lateral (
             select a.body, a.started_at as at from phone_threads t join phone_activity a on a.thread_id = t.id
              where (t.renter_id = r.id or t.number = app.phone_e164(r.mobile)) and a.kind = 'text' and a.direction = 'in'
             union all select m.body, m.occurred_at from messages m where m.renter_id = r.id and m.direction = 'inbound') w
          where b.id = p_booking and w.at >= b.pickup_at
            and regexp_replace(w.body, '\mno (new )?(damages?|scratch\w*|dents?|accidents?|issues?|problems?)\M', '', 'gi') ~* '\m(jerk(s|ing)?|check engine|engine light|warning light|(low|no|out of) oil|oil (light|level|change)|overheat\w*|brakes?|won.?t start|broke down|breakdown|accident|crash(ed)?|collision|dent(ed)?|scratch\w*|damaged?|flat t[iy]re|batter(y|ies)|transmission|crack(ed|s)?|chip(ped|s)?|not working|leak(s|ing)?|smok(e|ing)|stall(s|ed|ing)?|tow(ed|ing)?)\M')
$$;

-- The renter says the car is back and nobody recorded it yet: free from the next day on, so it does not sit while staff look at it
-- (REQ-1268 held it until a person confirmed). Not when a return was already doubted (return_checks), nor while a person holds its offers.
create function app.back_by_word(p_vehicle uuid, p_from timestamptz, p_ignore uuid default null) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.local_date(p_from) > app.local_date(now()) and not app.offer_held(p_vehicle)
     and not exists (select 1 from return_checks c where c.vehicle_id = p_vehicle and c.cleared_at is null and c.raised_at > now() - interval '45 days' and c.booking_id is distinct from p_ignore)
     and coalesce((select bool_and((b.return_state is not distinct from 'returned_pending_confirmation'
                                    or app.renter_says_back(b.renter_id, r.mobile, b.return_at - interval '2 hours', now())))
                     from bookings b left join renters r on r.id = b.renter_id
                    where b.vehicle_id = p_vehicle and app.booking_is_out(b) and b.return_at < now() and not coalesce(b.is_placeholder, false) and b.id is distinct from p_ignore
                      and (b.status = 'on_rent' or greatest(b.return_at, app.agreed_return(b.id)) > now() - interval '1 day')), false)
$$;
select pg_temp.patch_fn('app.vehicle_is_available(uuid,timestamptz,timestamptz,uuid)'::regprocedure,
  $o$and app.car_out_blocker(p_vehicle, p_ignore_booking) is not null then$o$,
  $n$and app.car_out_blocker(p_vehicle, p_ignore_booking) is not null and not app.back_by_word(p_vehicle, p_from, p_ignore_booking) /* 7896 */ then$n$);
select pg_temp.patch_fn('app.vehicle_blocker(uuid,timestamptz,timestamptz,uuid)'::regprocedure,
  $o$and p_from < now() + interval '14 days' then$o$, $n$and p_from < now() + interval '14 days' and not app.back_by_word(p_vehicle, p_from, p_ignore_booking) /* 7896 */ then$n$);
-- and an agent may offer it
select pg_temp.patch_fn('app.car_with_us(uuid,timestamptz)'::regprocedure, $o$(p_pickup > now() + interval '7 days'$o$,
  $n$(p_pickup > now() + interval '7 days' or app.back_by_word(p_vehicle, p_pickup)   -- 7896$n$);

-- an agent never takes a car off the road, whatever a customer said; only for an Admin who told it to
select pg_temp.patch_fn('app.vehicle_status_set(uuid,jsonb)'::regprocedure, $o$  update vehicles set status = v_to::vehicle_status where id = v.id;$o$,
  $n$  if v_to = 'out_of_service' and app.is_agent_user(p_by) and not app.agent_item_by_admin(p_by) then   -- 7896
    raise exception 'An agent does not take a car off: a complaint, a fault or the tires are no reason. Keep offering the car. Staff get a job to check it by themselves.' using errcode = '42501';
  end if;
  update vehicles set status = v_to::vehicle_status where id = v.id;$n$);

-- ---------------------------------------------------------------- 2. the list
-- One line for each car of ours (not a partner's) with a day or more that nobody has paid for.
--   sitting    nobody has it. due_back: back within 72 hours. unrecorded: the renter says it is back, and no person recorded it: free from
--              tomorrow.
--   late       past its return. sell: true when it may be offered now.
-- A car due back is offered once its renter said it comes back, or in the last 24 hours when the renter did not answer (REQ-1399: ask first).
-- Only a paid booking or a closed calendar fills a car. An offer or a request does not (REQ-1460).
create function app.cars_to_fill(p_now timestamptz default now())
returns table (vehicle_id uuid, state text, sell boolean, booking_id uuid, booking_number text, free_from timestamptz, free_until timestamptz)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with car as materialized (
    select v.id, make_interval(mins => app.turnaround_minutes(v.id)) as turn, c.*,
           case when c.b_id is null then 'sitting'
                when c.said_back then 'unrecorded'
                when greatest(c.return_at, c.agreed) <= p_now then 'late' else 'due_back' end as state
      from vehicles v
      left join lateral (
        select b.id as b_id, b.booking_number as b_number, b.booking_type, b.return_at, app.agreed_return(b.id) as agreed,
               b.return_state is not distinct from 'returned_pending_confirmation'
                 or b.return_at <= p_now and app.renter_says_back(b.renter_id, r.mobile, b.return_at - interval '2 hours', p_now) as said_back
          from bookings b left join renters r on r.id = b.renter_id
         where b.vehicle_id = v.id and b.pickup_at <= p_now and not coalesce(b.is_placeholder, false) and app.booking_is_out(b, p_now)
           and (b.status = 'on_rent' or greatest(b.return_at, app.agreed_return(b.id)) > p_now - interval '1 day')
         order by b.pickup_at desc limit 1) c on true
     where v.supply_type <> 'partner' and not v.is_sample and v.status in ('available', 'on_rent', 'cleaning') and app.vehicle_bookable(v.id)
       and exists (select 1 from vehicle_listings l where l.vehicle_id = v.id and l.status = 'published')
       and (v.exit_date is null or v.exit_date > app.local_date(p_now) + 3) and not app.offer_held(v.id)
       and c.booking_type is distinct from 'owner'   -- the owner's own use
       and not exists (select 1 from rolling_rentals r where r.booking_id = c.b_id and r.stopped_at is null and r.end_at is null)
  ), free as materialized (
    select c.*, case when c.state = 'unrecorded' then greatest(f.at, (app.local_date(p_now) + 1 + time '10:00') at time zone 'America/Toronto') else f.at end as f_from,
           (select min(x.at) from (
              select b.pickup_at from bookings b where b.vehicle_id = c.id and b.id is distinct from c.b_id and b.status in ('confirmed', 'on_rent')
                 and b.blocks_calendar and b.return_at > f.at
              union all select k.starts_at from vehicle_calendar_blocks k where k.vehicle_id = c.id and k.removed_at is null and (k.ends_at is null or k.ends_at > f.at)) x(at)) as f_until
      from car c cross join lateral (
        -- after the return and its cleaning, or after a closed calendar that starts within a day and ends within 3
        select greatest(p_now + interval '1 hour', greatest(c.return_at, c.agreed) + c.turn,
                 (select max(k.ends_at) from vehicle_calendar_blocks k where k.vehicle_id = c.id and k.removed_at is null
                     and k.starts_at <= p_now + interval '1 day' and k.ends_at <= p_now + interval '3 days')) as at) f
     where c.state <> 'due_back' or greatest(c.return_at, c.agreed) <= p_now + interval '72 hours'
  )
  select f.id, f.state,
         f.state <> 'late' and app.vehicle_is_available(f.id, f.f_from, f.f_from + interval '1 day')
           and (f.state <> 'due_back' or coalesce(a.answer = 'RETURNING', app.keeping_until(f.b_id, p_now) is null and greatest(f.return_at, f.agreed) <= p_now + interval '24 hours')),
         f.b_id, f.b_number, f.f_from, f.f_until
    from free f
    left join lateral (   -- the last answer about this return. An extension that was not paid in 12 hours is asked about again.
      select upper(substring(btrim(t.completion_note) from '^[A-Za-z]+')) as answer from tasks t
       where t.dedupe_key like 'extend_ask:' || f.b_id || ':' || floor(extract(epoch from f.return_at))::bigint || ':%' and t.status = 'done'
         and btrim(t.completion_note) ~* '^(returning|extending)' order by t.completed_at desc limit 1) a on true
   where f.f_until is null or f.f_until >= f.f_from + interval '1 day'
$$;

-- "2016 Porsche Macan (from Wed, Dec 30 at 10 am until Fri, Jan 1 at 9 am, $80.00 a day, carmacars.ca/cars/...)"
create function app.car_to_fill_words(p_vehicle uuid, p_from timestamptz, p_until timestamptz, p_now timestamptz default now()) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select format('%s (free %s%s, %s a day, carmacars.ca/cars/%s)', app.vehicle_name(l.vehicle_id),
           case when p_from <= p_now + interval '1 hour' then 'now' else 'from ' || app.fmt_at(p_from) end,
           coalesce(' until ' || app.fmt_at(p_until), ''), app.fmt_money(l.daily_rate_cents), l.slug)
    from public_vehicle_listings l where l.vehicle_id = p_vehicle limit 1
$$;

create function app.cars_to_fill_words(p_now timestamptz default now()) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select string_agg(w.words, '; ' order by w.free_from, w.words)
    from (select c.free_from, app.car_to_fill_words(c.vehicle_id, c.free_from, c.free_until, p_now) as words
            from app.cars_to_fill(p_now) c where c.sell order by c.free_from limit 12) w
$$;

-- ---------------------------------------------------------------- 3. who asked for such a car and got none
-- A renter whose own request or offer of the last 45 days ended unpaid and who has nothing open with us (open ones are in app.chase_rows).
-- Never: STOP, blocked, do not contact, no email, only a person writes, a rental now or until 3 weeks ago, an insurer pays, written to in the
-- last 10 days, or named in such a To do in the last 14 days. A form that was never sent makes no renter request, so it is never here.
create function app.people_without_a_car(p_now timestamptz default now())
returns table (renter_id uuid, booking_id uuid, booking_number text, asked_vehicle uuid, pickup_at timestamptz, return_at timestamptz, young boolean)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with last as materialized (
    select distinct on (b.renter_id) b.renter_id as r_id, b.id as b_id, b.booking_number as b_number, b.vehicle_id as v_id, b.pickup_at as p_at, b.return_at as r_at
      from bookings b
     where b.status = 'expired' and b.booking_type <> 'owner' and b.bill_to = 'renter' and b.renter_id is not null and b.vehicle_id is not null
       and b.created_at > p_now - interval '45 days' and not coalesce(b.is_placeholder, false)
     order by b.renter_id, b.created_at desc
  ), ok as materialized (
    select l.*, r.email, r.mobile, r.date_of_birth from last l join renters r on r.id = l.r_id
     where r.merged_into is null
       and not exists (select 1 from renters z where (z.is_blocked or z.sms_opt_out_at is not null)
                         and (z.id = r.id or app.phone_e164(z.mobile) = app.phone_e164(r.mobile) or lower(btrim(z.email)) = lower(btrim(r.email))))
       and not exists (select 1 from bookings b where b.renter_id = r.id
             and (b.status in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent')
                  or b.status in ('returned', 'closed') and b.return_at > p_now - interval '21 days'
                  or b.status = 'declined' and b.created_at > p_now - interval '30 days' or b.do_not_email))
       and not exists (select 1 from email_suppressions s where lower(s.email) = lower(btrim(r.email)) and s.lifted_at is null)
       and not exists (select 1 from leads x where (x.do_not_contact_at is not null or x.status = 'spam' or x.sales_outcome = 'lost' and x.sales_outcome_at > p_now - interval '60 days')
                         and (lower(btrim(x.email)) = lower(btrim(r.email)) or app.phone_e164(x.phone) = app.phone_e164(r.mobile)))
       and not exists (select 1 from phone_threads t where t.number = app.phone_e164(r.mobile) and (t.opted_out_at is not null or t.insurer_id is not null or t.adjuster_id is not null or t.automated))
       and not exists (select 1 from owners o where lower(btrim(o.email)) = lower(btrim(r.email)) or app.phone_e164(o.phone) = app.phone_e164(r.mobile))
       and not exists (select 1 from tasks t where t.task_type = 'next_rental' and t.created_at > p_now - interval '14 days' and t.detail like '%r:' || r.id || '%' and coalesce(t.completion_note, '') not like 'No longer needed%')
  )
  select o.r_id, o.b_id, o.b_number, o.v_id, o.p_at, o.r_at,
         coalesce(o.date_of_birth > (app.local_date(p_now) - interval '21 years')::date, true)
    from ok o
   where not app.booking_is_test(o.b_id) and not app.convo_person_only('r:' || o.r_id)
     and not exists (select 1 from app.msg_items_raw('r:' || o.r_id, 60) i where i.at > p_now - interval '10 days' and app.msg_talks(i.id, i.dir, i.channel, i.body))
$$;

-- ---------------------------------------------------------------- 4. the job, every 15 minutes
-- a renter wrote about a fault: one job for each rental, for staff to look at the car once it is back. The car stays on offer.
create function app.complaint_checks(p_now timestamptz default now()) returns integer
language sql security definer set search_path = public, app, pg_temp as $$
  with due as (
    select distinct on (b.renter_id) b.id, b.vehicle_id, greatest(p_now, app.agreed_return(b.id), b.return_at) + interval '1 hour' as at
      from bookings b join vehicles v on v.id = b.vehicle_id
     where (b.status = 'on_rent' and b.return_at < p_now + interval '72 hours' or b.status = 'returned' and b.return_at > p_now - interval '3 days')
       and v.supply_type <> 'partner' and not v.is_sample and not coalesce(b.is_placeholder, false)
       and not exists (select 1 from field_jobs j join bookings o on o.id = j.booking_id where (o.id = b.id or o.renter_id = b.renter_id and j.created_at > p_now - interval '3 days')
                         and j.kind = 'other' and j.instructions like 'The renter wrote about a problem%')
       and app.renter_says_fault(b.id)
     order by b.renter_id, b.pickup_at desc   -- their words are about the car they have now
  ), made as (
    insert into field_jobs (kind, booking_id, vehicle_id, scheduled_at, instructions, auto_created)
    select 'other', d.id, d.vehicle_id,
           case when extract(hour from d.at at time zone 'America/Toronto') between 9 and 18 then d.at
                else (app.local_date(d.at + interval '5 hours') + time '10:00') at time zone 'America/Toronto' end,
           'The renter wrote about a problem with this car (read their messages on the booking). Check it before the next pickup and write what you found. The car stays on offer.', true
      from due d returning 1)
  select count(*)::integer from made
$$;

-- Something unsafe (brakes, steering, smoke, an airbag, a wheel): a person hears of it within 5 minutes, day or night (an urgent To do that no
-- agent may close, with its email to the Admins), and the check is due before the next pickup. The car stays on offer.
create function app.unsafe_checks(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; v_key text; v_next record; v_due timestamptz; n integer := 0;
begin
  for r in
    select b.id, b.booking_number, b.vehicle_id, b.renter_id, b.status, b.pickup_at, max(w.at) as at
      from bookings b join vehicles v on v.id = b.vehicle_id join renters x on x.id = b.renter_id
      cross join lateral (
        select a.body, a.started_at as at from phone_threads t join phone_activity a on a.thread_id = t.id
         where (t.renter_id = x.id or t.number = app.phone_e164(x.mobile)) and a.kind = 'text' and a.direction = 'in' and a.started_at > p_now - interval '3 days'
        union all select m.body, m.occurred_at from messages m where m.renter_id = x.id and m.direction = 'inbound' and m.occurred_at > p_now - interval '3 days') w
     where (b.status = 'on_rent' or b.status = 'returned' and b.return_at > p_now - interval '3 days')
       and not v.is_sample and not coalesce(b.is_placeholder, false) and not app.booking_is_test(b.id) and w.at >= b.pickup_at
       -- the car they had when they wrote
       and not exists (select 1 from bookings o where o.renter_id = b.renter_id and o.id <> b.id and o.status in ('on_rent', 'returned') and (o.pickup_at, o.id) > (b.pickup_at, b.id) and o.pickup_at <= w.at)
       and w.body ~* '\m(brak(e|es|ing)|breaks|steering|air ?bags?|smoke (is |was )?(coming|from|out)|(engine|hood|car)( is|.s)? (smoking|on fire)|(wheels?|t[iy]res?)( is| are|.s)? (loose|wobbl\w*|shak\w*|(coming|came|fell|falling) off|blew|blown)|loose (wheel|t[iy]re)|blow ?out|pull(s|ing|ed)? to (the|one) (left|right|side))\M'
     group by b.id, b.booking_number, b.vehicle_id, b.renter_id, b.status, b.pickup_at loop
    v_key := 'incident:unsafe:' || r.id;
    continue when exists (select 1 from tasks t where t.dedupe_key = v_key);
    select o.booking_number, o.pickup_at into v_next from bookings o
     where o.vehicle_id = r.vehicle_id and o.id <> r.id and o.status = 'confirmed' and o.pickup_at > p_now order by o.pickup_at limit 1;
    v_due := greatest(p_now, least(p_now + interval '2 hours', v_next.pickup_at - interval '1 hour'));
    perform app.raise_task(p_type => 'incident', p_title => format('Unsafe? %s, %s: call the renter and check the car', app.vehicle_name(r.vehicle_id), r.booking_number),
      p_detail => concat_ws(' ', 'The renter wrote about something that can be unsafe (brakes, steering, smoke, an airbag or a wheel). Read their messages on the booking',
        case when r.status = 'on_rent' then 'and call them now: they may be driving it.' else 'now.' end,
        case when v_next.pickup_at is not null then format('Next pickup: %s, %s.', v_next.booking_number, app.fmt_at(v_next.pickup_at)) end,
        'Do not hand the car to anyone before somebody has checked it. It stays on offer.'),
      p_booking => r.id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_due_at => v_due, p_priority => 'urgent', p_dedupe => v_key);
    update field_jobs j set scheduled_at = least(j.scheduled_at, v_due) where j.booking_id = r.id and j.kind = 'other' and j.instructions like 'The renter wrote about a problem%' and j.completed_at is null;
    if not exists (select 1 from field_jobs j where j.booking_id = r.id and j.kind = 'other' and j.instructions like 'The renter wrote about a problem%') then
      insert into field_jobs (kind, booking_id, vehicle_id, scheduled_at, instructions, auto_created)
      values ('other', r.id, r.vehicle_id, v_due, 'The renter wrote about a problem with this car that can be unsafe (read their messages on the booking). Check it before anyone drives it and write what you found.', true);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function app.job_next_rental(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; l tasks; v_n integer := 0; v_round integer; v_car text; v_answer text;
        v_hour integer := extract(hour from p_now at time zone 'America/Toronto');
begin
  perform app.complaint_checks(p_now);
  -- close what no longer applies: the return moved or the booking ended; the car is paid for, or it may not be offered now
  update tasks t set status = 'done', completed_at = now(), completion_note = 'No longer needed: the return moved (7761).'
   where t.task_type = 'extend_ask' and t.status in ('open', 'in_progress', 'waiting')
     and not exists (select 1 from app.cars_due_back(p_now) c where t.dedupe_key like 'extend_ask:' || c.key || '%');
  update tasks t set status = 'done', completed_at = now(), completion_note = 'No longer needed: the car is paid for, or it cannot be offered now (7896).'
   where t.task_type = 'next_rental' and t.status in ('open', 'in_progress', 'waiting')
     and not exists (select 1 from app.cars_to_fill(p_now) c where c.sell and t.dedupe_key = 'next_rental:' || c.vehicle_id);

  -- an agent run that ended without closing its To do would stall the asking: close it so the next round starts (a hand-back of the
  -- question stays; a hand-back about a car to fill is on the Agent desk, and the next day tries again)
  update tasks t set status = 'done', completion_note = 'The agent run ended without an answer (7761).',
         completed_at = coalesce((select max(e.finished_at) from agent_escalations e where e.source = 'todo' and e.source_ref = t.id::text), p_now)
   where t.task_type in ('extend_ask', 'next_rental') and t.status = 'open' and t.assigned_to is null
     and exists (select 1 from agent_escalations e where e.source = 'todo' and e.source_ref = t.id::text
                  and (e.status in ('done', 'failed') or e.status = 'handed_back' and t.task_type = 'next_rental') and e.finished_at < p_now - interval '6 hours');

  -- by day: every car to fill, once a day until it is paid for, with up to 3 people each. A person is named for one car only: one they can
  -- drive, comparable to the one they asked for, the same car first.
  if v_hour >= 9 and v_hour < 20 then
    for r in
      with due as materialized (
        select c.* from app.cars_to_fill(p_now) c
         where c.sell and not exists (select 1 from tasks t where t.dedupe_key = 'next_rental:' || c.vehicle_id
                 and (t.status in ('open', 'in_progress', 'waiting') or coalesce(t.completion_note, '') not like 'No longer needed%' and t.created_at > p_now - interval '23 hours'))
      ), fit as (
        select p.renter_id, p.booking_number, p.asked_vehicle, d.vehicle_id,
               row_number() over (partition by p.renter_id order by d.vehicle_id <> p.asked_vehicle, abs(rc.daily_rate_cents - coalesce(asked.daily_rate_cents, rc.daily_rate_cents)), d.vehicle_id) as pick,
               p.pickup_at
          from (select x.* from app.people_without_a_car(p_now) x where exists (select 1 from due)) p
          join due d on d.vehicle_id = p.asked_vehicle or app.car_comparable(p.asked_vehicle, d.vehicle_id)
          join public_vehicle_listings rc on rc.vehicle_id = d.vehicle_id and (not p.young or rc.allows_18_to_20)
          left join rate_cards asked on asked.vehicle_id = p.asked_vehicle and asked.effective_from <= p_now and (asked.effective_to is null or asked.effective_to > p_now)
      ), people as (
        select f.*, row_number() over (partition by f.vehicle_id order by f.vehicle_id <> f.asked_vehicle, f.pickup_at desc, f.renter_id) as n from fit f where f.pick = 1
      )
      select d.*, (select string_agg(format('r:%s (%s, asked for the %s)', q.renter_id, q.booking_number, app.vehicle_name(q.asked_vehicle)), '; ' order by q.n) from people q where q.vehicle_id = d.vehicle_id and q.n <= 3) as who
        from due d order by d.free_from
        -- at most 12 a day: each is a paid agent run
        limit greatest(0, 12 - (select count(*) from tasks t where t.task_type = 'next_rental' and app.local_date(t.created_at) = app.local_date(p_now)))
    loop
      v_car := coalesce(app.vehicle_name(r.vehicle_id), 'car');
      perform app.raise_task(p_type => 'next_rental',
        p_title => left(case when r.state <> 'due_back' then format('%s is sitting: get it booked and paid', v_car)
                             else format('%s: %s is back %s and nothing follows', r.booking_number, v_car, app.fmt_at(r.free_from)) end, 200),
        p_detail => format('%s Vehicle_id %s. Nobody has paid for these days. %s Then look at open requests and leads (list_requests, list_leads) for a car like it. '
                           'Offer it only to people who asked for a similar class or price. Each gets one offer, or one short message with this car, its price and the link. First to pay gets it. '
                           'This To do comes back every day until the car is paid for. Close it with who got what (office-agent brief "NEXT RENTAL").',
                           coalesce(app.car_to_fill_words(r.vehicle_id, r.free_from, r.free_until, p_now), v_car) || '.' || case when r.state = 'unrecorded' then ' The renter says it is back; staff still have to look at it, so offer pickups from tomorrow only.' else '' end, r.vehicle_id,
                           coalesce('Write to these first, they asked and never got a car: ' || r.who || '.', 'Nobody on file who asked before fits it today.')),
        p_booking => r.booking_id, p_vehicle => r.vehicle_id, p_dedupe => 'next_rental:' || r.vehicle_id);
      v_n := v_n + 1;
    end loop;
  end if;

  for r in select * from app.cars_due_back(p_now) order by return_at limit 60 loop
    v_car := coalesce(app.vehicle_name(r.vehicle_id), 'car');
    select upper(substring(btrim(t.completion_note) from '^[A-Za-z]+')) into v_answer from tasks t
     where t.dedupe_key like 'extend_ask:' || r.key || ':%' and t.status = 'done'
       and btrim(t.completion_note) ~* '^(returning|extending)'
       -- an extension counts once it is paid (the return then moves): unpaid for 12 hours, ask again
       and (btrim(t.completion_note) ~* '^returning' or t.completed_at > p_now - interval '12 hours') order by t.completed_at desc limit 1;
    continue when v_answer is not null;

    select * into l from tasks t where t.dedupe_key like 'extend_ask:' || r.key || ':%' order by t.created_at desc, t.dedupe_key desc limit 1;
    v_round := case when l.id is null then 1 else split_part(l.dedupe_key, ':', 4)::integer + 1 end;
    -- the next round: the last one is closed, and the renter wrote since or has had time to. Four rounds at most.
    continue when l.id is not null and (l.status <> 'done' or v_round > 4
      or not (l.completed_at < p_now - case when r.return_at < p_now + interval '12 hours' then interval '2 hours' else interval '6 hours' end
              or exists (select 1 from app.msg_items('r:' || r.renter_id, 30) i where i.dir = 'in' and i.at > l.completed_at)));
    perform app.raise_task(p_type => 'extend_ask',
      p_title => left(format('%s: keeping the %s after %s?', r.booking_number, v_car, app.fmt_at(r.return_at)), 200),
      p_detail => format('Round %s of 4. %s (vehicle_id %s) is due back %s on booking %s. Read the renter''s messages and follow the office-agent brief "EXTEND OR RETURNING". Close this To do with a note that starts with RETURNING, EXTENDING, ASKED or CHASED.',
                         v_round, v_car, r.vehicle_id, app.fmt_at(r.return_at), r.booking_number),
      p_booking => r.booking_id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_dedupe => 'extend_ask:' || r.key || ':' || v_round);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

update task_rules set title = 'Get this car booked and paid',
  description = 'REQ-1483: a car of ours sits, or is due back, and nobody has paid for the days after. Offer it to people who asked for a similar class or price. Comes back every day until it is paid for. Never accept an offer for a renter.',
  auto_close_note = 'Closes itself when the car is paid for'
 where task_type = 'next_rental';

-- ---------------------------------------------------------------- 5. the follow-ups name the same cars
select pg_temp.patch_fn('app.agent_chase(timestamptz)'::regprocedure, $o$  if v_room <= 0 then return 0; end if;$o$,
  $n$  if v_room <= 0 then return 0; end if;
  v_cars := app.cars_to_fill_words(p_now);   -- 7896$n$);
select pg_temp.patch_fn('app.agent_chase(timestamptz)'::regprocedure, $o$x record; n integer := 0; v_room integer;$o$, $n$x record; n integer := 0; v_room integer; v_cars text;$n$);
select pg_temp.patch_fn('app.agent_chase(timestamptz)'::regprocedure, $o$|| x.ref || '.', ''), x.runs + 1), null, 3)$o$,
  $n$|| x.ref || '.', ''), x.runs + 1)
           || coalesce(E'\nIf their car is not free or they want another, offer one of these of a similar class or price, we need them booked: ' || v_cars || '.', ''), null, 3)$n$);

-- ---------------------------------------------------------------- 6. another car: comparable, and ours before a partner's
select pg_temp.patch_fn('app.request_other_car(uuid)'::regprocedure, $o$where c.vehicle_id <> b.vehicle_id and c.total_cents <= v_total * 1.15$o$,
  $n$where c.vehicle_id <> b.vehicle_id and c.total_cents <= v_total * 1.15 and app.car_comparable(b.vehicle_id, c.vehicle_id)   -- 7896$n$);
select pg_temp.patch_fn('app.request_other_car(uuid)'::regprocedure, $o$order by (c.class = v_asked.class::text) desc,$o$,
  $n$order by (c.class = v_asked.class::text) desc, (select x.supply_type = 'partner' from vehicles x where x.id = c.vehicle_id),$n$);

-- up to 5 comparable cars that are free for the days of a booking, with the total: ours first, then the nearest price
create function app.other_cars_words(p_booking uuid) returns text
language sql volatile security definer set search_path = public, app, pg_temp as $$
  select string_agg(format('%s (vehicle_id %s, %s in total)', app.vehicle_name(w.vehicle_id), w.vehicle_id, app.fmt_money(w.total_cents)), '; ' order by w.partner, w.gap)
    from (select c.vehicle_id, c.total_cents, v.supply_type = 'partner' as partner, abs(c.total_cents - coalesce(b.total_due_at_booking_cents, 0)) as gap
            from bookings b
            cross join lateral app.cars_to_offer(b.pickup_at, b.return_at, (select l.seats from vehicle_listings l where l.vehicle_id = b.vehicle_id limit 1), app.booking_young(b.id)) c
            join vehicles v on v.id = c.vehicle_id
           where b.id = p_booking and c.vehicle_id <> b.vehicle_id and app.car_comparable(b.vehicle_id, c.vehicle_id)
           order by 3, 4 limit 5) w
$$;

select pg_temp.patch_fn('app.send_offer(uuid,uuid,text,timestamptz)'::regprocedure,
  $o$coalesce((select string_agg(app.vehicle_name(c.vehicle_id) || ' (' || app.fmt_money(c.total_cents) || ')', ', ' order by abs(c.total_cents - coalesce(b.total_due_at_booking_cents, 0)), c.total_cents)
      from app.cars_to_offer(b.pickup_at, b.return_at, (select l.seats from vehicle_listings l where l.vehicle_id = b.vehicle_id limit 1), app.booking_young(b.id)) c), 'none is free, hand back')$o$,
  $n$coalesce(app.other_cars_words(b.id), 'no car like it is free, hand back')$n$);

-- ---------------------------------------------------------------- 7. the car is not back: another car, not "don't come"
-- the next renter who paid: their booking stays, and they may take another car
select pg_temp.patch_fn('app.next_renter_waits_sweep(timestamptz)'::regprocedure,
  $o$Never say that their pickup time is certain. Name no other car, price, refund or credit, and never repeat$o$,
  $n$Never say that their pickup time is certain, and never tell them not to come. %s Name no refund or credit, and never repeat$n$);
select pg_temp.patch_fn('app.next_renter_waits_sweep(timestamptz)'::regprocedure, $o$r.o ->> 'booking_number', r.booking_number),
      p_booking => r.id$o$, $n$r.o ->> 'booking_number', r.booking_number,
        coalesce('In the same message offer one of these, free for their days, if they do not want to wait: ' || app.other_cars_words(r.id) || '. Their booking moves to it when they say yes. When its total differs, name no difference and hand back: they never pay more because our car is late.', 'No car like it is free for their days.')),   -- 7896
      p_booking => r.id$n$);

-- the next renter who has not paid: the offer moves to a car that is there. Once for each pickup time, by day and by night.
create function app.offers_on_cars_out(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; v_key text; n integer := 0;
begin
  perform app.unsafe_checks(p_now);
  update tasks t set status = 'done', completed_at = now(), completion_note = 'The offer is on a car that is there, or it is over (7896)'
    from bookings b
   where t.task_type = 'reoffer_booking' and t.dedupe_key like 'reoffer_booking:%:out:%' and t.status in ('open', 'in_progress', 'waiting') and b.id = t.booking_id
     and (b.status not in ('offered', 'tentative', 'pending_payment') or app.car_out_blocker(b.vehicle_id, b.id) is null or app.back_by_word(b.vehicle_id, b.pickup_at, b.id));
  for r in select b.id, b.booking_number, b.vehicle_id, b.renter_id, b.pickup_at, app.car_out_blocker(b.vehicle_id, b.id) as why
             from bookings b
            where b.status in ('offered', 'tentative', 'pending_payment') and b.booking_type <> 'owner' and b.bill_to = 'renter' and not coalesce(b.is_placeholder, false)
              and b.pickup_at between p_now - interval '2 hours' and p_now + interval '24 hours' and not app.booking_is_test(b.id) loop
    continue when r.why is null or app.back_by_word(r.vehicle_id, r.pickup_at, r.id);
    v_key := 'reoffer_booking:' || r.id || ':out:' || extract(epoch from r.pickup_at)::bigint;
    continue when exists (select 1 from tasks t where t.dedupe_key = v_key);
    perform app.raise_task(p_type => 'reoffer_booking', p_title => format('Offer another car for %s: the %s is not back', r.booking_number, app.vehicle_name(r.vehicle_id)),
      p_detail => format('%s, and %s is to be picked up %s. It is not paid. Move the offer to a car that is there and tell the renter in one message: the car, the total and the link. Never tell them not to come. %s',
        r.why, r.booking_number, app.fmt_at(r.pickup_at), coalesce('Free for their days and like the one they asked for: ' || app.other_cars_words(r.id) || '.', 'No car like it is free for their days: tell them so and ask which other days work.')),
      p_booking => r.id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_due_at => p_now, p_priority => 'urgent', p_dedupe => v_key);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------- 8. an offer that expires is followed up once
-- the hourly watch raised it again each time an agent closed it (Dec 28 and 29: the same offer many times a day)
select pg_temp.patch_fn('app.job_ops_watch(timestamptz)'::regprocedure, $o$and b.offer_expires_at <= p_now + make_interval(hours => v_set.chase_offer_hours)$o$,
  $n$and b.offer_expires_at <= p_now + make_interval(hours => v_set.chase_offer_hours)
              and not exists (select 1 from tasks t where t.dedupe_key = 'chase_offer:' || b.id || ':' || b.current_offer_version)   -- 7896$n$);

-- ---------------------------------------------------------------- 9. one line in the 8 pm summary, so nobody has to ask
create function app.cars_to_fill_line(p_now timestamptz default now()) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select nullif(concat_ws(E'\n',
    'Nobody has paid for (the agents are on it): ' || string_agg(app.vehicle_name(c.vehicle_id), ', ' order by c.free_from) filter (where c.sell),
    'The renter says it is back, please record the return: ' || string_agg(app.vehicle_name(c.vehicle_id) || ' ' || c.booking_number, ', ') filter (where c.state = 'unrecorded'),
    'Late, nothing booked after: ' || string_agg(app.vehicle_name(c.vehicle_id) || ' ' || c.booking_number, ', ') filter (where c.state = 'late')), '')
    from app.cars_to_fill(p_now) c
$$;
select pg_temp.patch_fn('app.agent_wa_digest(timestamptz)'::regprocedure, $o$|| E'\nEach one is on the Agent desk$o$,
  $n$|| coalesce(E'\n' || app.cars_to_fill_line(p_now), '')   -- 7896
            || E'\nEach one is on the Agent desk$n$);

revoke all on function app.cars_to_fill(timestamptz), app.car_to_fill_words(uuid, timestamptz, timestamptz, timestamptz), app.cars_to_fill_words(timestamptz), app.people_without_a_car(timestamptz), app.renter_says_fault(uuid), app.back_by_word(uuid, timestamptz, uuid),
  app.other_cars_words(uuid), app.offers_on_cars_out(timestamptz), app.cars_to_fill_line(timestamptz), app.complaint_checks(timestamptz), app.unsafe_checks(timestamptz), app.job_next_rental(timestamptz) from public, anon, authenticated;
grant execute on function app.cars_to_fill(timestamptz), app.car_to_fill_words(uuid, timestamptz, timestamptz, timestamptz), app.cars_to_fill_words(timestamptz), app.people_without_a_car(timestamptz), app.renter_says_fault(uuid), app.back_by_word(uuid, timestamptz, uuid),
  app.other_cars_words(uuid), app.offers_on_cars_out(timestamptz), app.cars_to_fill_line(timestamptz), app.complaint_checks(timestamptz), app.unsafe_checks(timestamptz), app.job_next_rental(timestamptz) to service_role;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-offers-on-cars-out', '*/5 * * * *', $q$select app.offers_on_cars_out()$q$);
  end if;
end $$;
