-- REQ-1497 (the owner, Dec 30): "It seems like the agents keep forgetting about the cars that are returning soon and the gaps in their
-- schedules, so make sure that doesn't happen again."
-- Cause: only the once-a-day To do for a car (7896) and the follow-ups named the cars. An agent that answered a customer had no list, and it
-- had to think of looking: a renter who asked for the Tucson was told it is not free, and no other car was named.
-- From here every run of Sales, Customer service and Fleet starts with the site's own list of that minute, and a car's To do comes back
-- when its free days change or an offer on it ends, not only the next day.

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7902: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

-- 1. The list of 7896, for any number of days ahead. bookable: the first day can be booked now. keeping: the renter wants it longer.
create function app.cars_free(p_now timestamptz, p_ahead interval)
returns table (vehicle_id uuid, state text, sell boolean, bookable boolean, keeping boolean, booking_id uuid, booking_number text, free_from timestamptz, free_until timestamptz)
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
     where c.state <> 'due_back' or greatest(c.return_at, c.agreed) <= p_now + p_ahead
  )
  select f.id, f.state,
         f.state not in ('late', 'unrecorded') and av.yes   -- 7902: "it is back" is not enough (Dec 29: a Palisade that was out again was offered)
           and (f.state <> 'due_back' or coalesce(a.answer = 'RETURNING', app.keeping_until(f.b_id, p_now) is null and greatest(f.return_at, f.agreed) <= p_now + interval '24 hours')),
         f.state <> 'late' and av.yes, coalesce(a.answer = 'EXTENDING', false) or app.keeping_until(f.b_id, p_now) is not null,
         f.b_id, f.b_number, f.f_from, f.f_until
    from free f
    left join lateral (   -- the last answer about this return. An extension that was not paid in 12 hours is asked about again.
      select upper(substring(btrim(t.completion_note) from '^[A-Za-z]+')) as answer from tasks t
       where t.dedupe_key like 'extend_ask:' || f.b_id || ':' || floor(extract(epoch from f.return_at))::bigint || ':%' and t.status = 'done'
         and btrim(t.completion_note) ~* '^(returning|extending)' order by t.completed_at desc limit 1) a on true
    cross join lateral (select app.vehicle_is_available(f.id, f.f_from, f.f_from + interval '1 day') as yes offset 0) av
   where f.f_until is null or f.f_until >= f.f_from + interval '1 day' or f.state in ('late', 'unrecorded')   -- 7902: a car nobody can place is never dropped
$$;

create or replace function app.cars_to_fill(p_now timestamptz default now())
returns table (vehicle_id uuid, state text, sell boolean, booking_id uuid, booking_number text, free_from timestamptz, free_until timestamptz)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select c.vehicle_id, c.state, c.sell, c.booking_id, c.booking_number, c.free_from, c.free_until from app.cars_free(p_now, interval '72 hours') c
   where c.free_until is null or c.free_until >= c.free_from + interval '1 day'
$$;

-- 2. What an agent reads at the start of a run. No renter is named; booking numbers (p_numbers) only for Fleet, which settles where a car is.
create function app.cars_now_words(p_now timestamptz default now(), p_numbers boolean default false) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  with first as materialized (select * from app.cars_free(p_now, interval '14 days')),
  ours as materialized (
    select v.id, app.vehicle_name(v.id) as name, (v.exit_date::timestamp at time zone 'America/Toronto') as leaves,
           exists (select 1 from bookings b where b.vehicle_id = v.id and b.status = 'on_rent' and (b.booking_type = 'owner'
             or exists (select 1 from rolling_rentals r where r.booking_id = b.id and r.stopped_at is null and r.end_at is null))) as kept   -- the owner's use, or no end yet
      from vehicles v
     where v.supply_type <> 'partner' and not v.is_sample and v.status in ('available', 'on_rent', 'cleaning') and app.vehicle_bookable(v.id) and not app.offer_held(v.id)
       and (v.exit_date is null or v.exit_date > app.local_date(p_now) + 3)
       and exists (select 1 from vehicle_listings l where l.vehicle_id = v.id and l.status = 'published')),
  starts as (   -- where a gap can begin: after a paid booking and its cleaning, or after a closed calendar
    select b.vehicle_id, greatest(b.return_at, app.agreed_return(b.id)) + make_interval(mins => app.turnaround_minutes(b.vehicle_id)) as at
      from bookings b join ours o on o.id = b.vehicle_id where b.status = 'confirmed' and b.blocks_calendar and not coalesce(b.is_placeholder, false) and b.pickup_at > p_now
    union select k.vehicle_id, k.ends_at from vehicle_calendar_blocks k join ours o on o.id = k.vehicle_id where k.removed_at is null and k.source is distinct from 'turnaround' and k.ends_at > p_now),
  later as materialized (
    select distinct on (s.vehicle_id, w.til) s.vehicle_id, s.at as f_from, w.til as f_until
      from starts s join ours o on o.id = s.vehicle_id and not o.kept
      cross join lateral (select min(x.at) as til from (
             select n.pickup_at from bookings n where n.vehicle_id = s.vehicle_id and n.status in ('confirmed', 'on_rent') and n.blocks_calendar and greatest(n.return_at, app.agreed_return(n.id)) > s.at
             union all select k.starts_at from vehicle_calendar_blocks k where k.vehicle_id = s.vehicle_id and k.removed_at is null and (k.ends_at is null or k.ends_at > s.at)
             union all select o.leaves) x(at)) w
     where s.at <= p_now + interval '14 days' and (w.til is null or w.til >= s.at + interval '1 day')
       and not exists (select 1 from first f where f.vehicle_id = s.vehicle_id and f.bookable and least(f.free_until, o.leaves) is not distinct from w.til)
       and app.vehicle_is_available(s.vehicle_id, s.at, s.at + interval '1 day')
     order by s.vehicle_id, w.til, s.at desc),
  -- paid, ended in the last 14 days, and nobody recorded the pickup or the return: the record cannot say that the car is here today
  unsure as materialized (
    select distinct on (b.vehicle_id) b.vehicle_id, b.booking_number from bookings b join ours o on o.id = b.vehicle_id
     where b.status = 'confirmed' and b.return_at between p_now - interval '14 days' and p_now and app.booking_is_out(b, p_now) order by b.vehicle_id, b.return_at desc),
  open_l as (
    select case when f.state = 'due_back' then 2 when f.free_from > p_now + interval '1 day' then 3 else 1 end as part, f.vehicle_id, o.leaves,
           case when u.vehicle_id is null then f.free_from else greatest(f.free_from, (app.local_date(p_now) + 1 + time '10:00') at time zone 'America/Toronto') end as at, f.free_until as til,
           case when u.vehicle_id is not null then format(' [its last booking%s was never recorded as picked up or returned: no pickup today, Fleet checks that it is here]', case when p_numbers then ' ' || u.booking_number else '' end)
                when f.keeping then format(' [its renter%s may keep it longer: name it only when no other car fits]', case when p_numbers then ' (' || f.booking_number || ')' else '' end)
                when f.state = 'due_back' and p_numbers then format(' [%s]', f.booking_number) else '' end as note
      from first f join ours o on o.id = f.vehicle_id left join unsure u on u.vehicle_id = f.vehicle_id where f.bookable
    union all select 3, l.vehicle_id, o.leaves, l.f_from, l.f_until, '' from later l join ours o on o.id = l.vehicle_id),
  lines as (
    select l.part, l.at, l.vehicle_id, coalesce(app.car_to_fill_words(l.vehicle_id, l.at, least(l.til, l.leaves), p_now), app.vehicle_name(l.vehicle_id) || ' (no price on record: do not offer it)') || l.note
           || coalesce((select format(', %s, %s seats%s', p.class, p.seats, case when p.allows_18_to_20 then '' else ', 21 and over only' end) from public_vehicle_listings p where p.vehicle_id = l.vehicle_id limit 1), '') as words
      from open_l l
    union all
    select 4, f.free_from, f.vehicle_id, o.name || case when f.state = 'late' then ' (past its return' else ' (its renter says it is back, nobody recorded it' end || case when p_numbers then ', ' || f.booking_number else '' end || ')'
      from first f join ours o on o.id = f.vehicle_id where f.state in ('late', 'unrecorded')),
  full_l as (
    select o.name || coalesce(' (until ' || app.fmt_at((select max(b.return_at) from bookings b where b.vehicle_id = o.id and b.status in ('confirmed', 'on_rent') and b.pickup_at <= p_now + interval '14 days' and b.return_at > p_now)) || ')', '') as words
      from ours o where not exists (select 1 from lines l where l.vehicle_id = o.id)),
  told as (select l.part, string_agg('- ' || l.words, E'\n' order by l.at, l.words) as words from lines l group by l.part)
  select concat_ws(E'\n', format('OUR CARS, from the site''s records of %s, for the next 14 days. An unpaid offer holds nothing: the first to pay gets the car.', app.fmt_at(p_now)),
    'FREE NOW:', coalesce((select words from told where part = 1), '- none'),
    'COMING BACK (offer them for after that time; the renter who has the car may still extend it):', coalesce((select words from told where part = 2), '- none'),
    'GAPS AND LATER DAYS (free between or after paid bookings and closed days):', coalesce((select words from told where part = 3), '- none'),
    'NOT SURE (do not offer before the return is recorded; Fleet asks the renter where the car is and has the return recorded):', coalesce((select words from told where part = 4), '- none'),
    'NOT FREE in these 14 days: ' || coalesce((select string_agg(words, '; ' order by words) from full_l), 'none') || '.')
$$;

-- 3. Handed out with each item. A fault in the list never stops the agent.
select pg_temp.patch_fn('app.agent_op(text,text,jsonb,text)'::regprocedure, $o$v_role text;$o$, $n$v_role text; v_out jsonb;$n$);
select pg_temp.patch_fn('app.agent_op(text,text,jsonb,text)'::regprocedure, $o$  return app.agent_op_pre7393(p_hash, p_op, p_args, p_client);$o$, $n$  v_out := app.agent_op_pre7393(p_hash, p_op, p_args, p_client);
  if p_op = 'next' and jsonb_typeof(v_out -> 'item') = 'object' then   -- 7902
    begin
      if exists (select 1 from api_keys k join agent_roles r on r.user_id = k.user_id where k.key_hash = p_hash and k.revoked_at is null and r.role in ('cs', 'sales', 'fleet')) then
        v_out := v_out || jsonb_build_object('cars', app.cars_now_words(now(), exists (select 1 from api_keys k join agent_roles r on r.user_id = k.user_id where k.key_hash = p_hash and r.role = 'fleet')));
      end if;
    exception when query_canceled or others then raise warning 'the list of cars for an agent: %', sqlerrm;   -- others alone lets the statement timeout through
    end;
  end if;
  return v_out;$n$);

-- 4. A car's To do comes back when its days or its price change, or an offer on it ended unpaid: at the next look (every 15 minutes), 3 hours
-- apart at least, and the next day as before. Cars without a To do today come first; 16 a day at most (12 before).
select pg_temp.patch_fn('app.job_next_rental(timestamptz)'::regprocedure, $o$and t.created_at > p_now - interval '23 hours'))$o$,
  $n$and t.created_at > p_now - interval '23 hours'
                      and (t.created_at > p_now - interval '3 hours'   -- 7902
                        or position(coalesce(app.car_to_fill_words(c.vehicle_id, c.free_from, c.free_until, p_now), app.vehicle_name(c.vehicle_id), '') in coalesce(t.detail, '')) > 0
                           and not exists (select 1 from bookings x where x.vehicle_id = c.vehicle_id and x.status = 'expired' and x.offer_expires_at > t.created_at and x.offer_expires_at <= p_now))))$n$);
-- 4b. A car's To do stays with Sales, and one that ended with the car still open is tried again after 3 hours, not the next day (Dec 30: Sales
-- passed one to Fleet after 4 tool calls, Fleet handed it back, and nobody tried that car again until the evening).
select pg_temp.patch_fn('app.agent_op_pre7293(text,text,jsonb,text)'::regprocedure, $o$and e.title not like 'Passed on: %' then$o$,
  $n$and e.title not like 'Passed on: %'
     and not (e.source = 'todo' and exists (select 1 from tasks t where t.id::text = e.source_ref and t.task_type = 'next_rental'))   -- 7902
  then$n$);
select pg_temp.patch_fn('app.job_next_rental(timestamptz)'::regprocedure, $o$and e.finished_at < p_now - interval '6 hours');$o$,
  $n$and e.finished_at < p_now - case when t.task_type = 'next_rental' then interval '3 hours' else interval '6 hours' end);   -- 7902$n$);
-- a run that failed already told a person: that car waits for the next day, so nobody gets the same alert several times a day
select pg_temp.patch_fn('app.job_next_rental(timestamptz)'::regprocedure, $o$completion_note = 'The agent run ended without an answer (7761).',$o$,
  $n$completion_note = case when exists (select 1 from agent_escalations e where e.source = 'todo' and e.source_ref = t.id::text and e.status = 'failed')
                                               then 'The agent run failed (7902).' else 'The agent run ended without an answer (7761).' end,$n$);
select pg_temp.patch_fn('app.job_next_rental(timestamptz)'::regprocedure, $o$                        or position(coalesce(app.car_to_fill_words($o$,
  $n$                        or coalesce(t.completion_note, '') not like 'The agent run ended without%' and position(coalesce(app.car_to_fill_words($n$);
select pg_temp.patch_fn('app.job_next_rental(timestamptz)'::regprocedure, $o$        from due d order by d.free_from$o$,
  $n$        from due d order by exists (select 1 from tasks t where t.dedupe_key = 'next_rental:' || d.vehicle_id and t.created_at > p_now - interval '23 hours'), d.free_from$n$);
select pg_temp.patch_fn('app.job_next_rental(timestamptz)'::regprocedure, $o$limit greatest(0, 12 - ($o$, $n$limit greatest(0, 16 - ($n$);

revoke all on function app.cars_free(timestamptz, interval), app.cars_now_words(timestamptz, boolean) from public, anon, authenticated;
grant execute on function app.cars_free(timestamptz, interval), app.cars_now_words(timestamptz, boolean) to service_role;
