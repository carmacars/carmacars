-- REQ-1502: a pickup, return or detail job is planned before its time, follows the booking, and closes by itself when the event is
-- recorded (Dec 31: a return job told its person "assigned" the day after the car was back and out again).
-- Causes: "record now, details later" never closed the job, a later touch of that open job sent "Job assigned", opening the job's screen
-- stopped it following the return time, and a detail was planned only after the return.
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7908: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

-- ---------------------------------------------------------------- a job made after its event
alter table field_jobs add column if not exists catch_up boolean not null default false;
comment on column field_jobs.catch_up is 'Made after the pickup or return was recorded, to add its photos and readings: never announced as a new job, closed by itself after 48 hours (REQ-1502)';

-- is the pickup (or return) of this kind of job recorded on its booking? null-safe: a job with no booking, or a detail, is never "recorded"
create or replace function app.leg_recorded(p_kind text, p_booking uuid) returns boolean
 language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce((select case
           when p_kind in ('handover', 'delivery') then b.handed_over_at is not null or b.status in ('on_rent', 'returned', 'closed')
           when p_kind in ('return_check_in', 'pickup_from_renter') then b.checked_in_at is not null or b.status in ('returned', 'closed')
         end from bookings b where b.id = p_booking), false) $$;

create or replace function app.field_job_catch_up() returns trigger
 language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if app.leg_recorded(new.kind, new.booking_id) then new.catch_up := true; end if;
  return new;
end $$;
create trigger field_jobs_catch_up before insert on field_jobs for each row when (new.booking_id is not null) execute function app.field_job_catch_up();

-- ---------------------------------------------------------------- the detail, planned with the return
-- half an hour after the car is back, inside the opening hours, and before the car's next pickup
create or replace function app.detail_time(p_vehicle uuid, p_back timestamptz, p_booking uuid) returns timestamptz
 language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  h jsonb := (app.settings()).opening_hours;
  v_open time := coalesce((h ->> 'open')::time, time '09:00');
  v_close time := coalesce((h ->> 'close')::time, time '18:00');
  v timestamp := (p_back + interval '30 minutes') at time zone 'America/Toronto';
  v_at timestamptz;
  v_next timestamptz;
begin
  if v::time < v_open then v := v::date + v_open;
  elsif v::time > v_close - interval '1 hour' then v := v::date + 1 + v_open; end if;
  v_at := v at time zone 'America/Toronto';
  select min(b.pickup_at) into v_next from bookings b
   where b.vehicle_id = p_vehicle and b.id is distinct from p_booking and b.status = 'confirmed' and not coalesce(b.is_placeholder, false) and b.pickup_at > p_back;
  if v_next < v_at + interval '1 hour' then v_at := greatest(p_back, v_next - interval '1 hour'); end if;
  return v_at;
end $$;

create or replace function app.detail_plan(p_booking uuid) returns void
 language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  b bookings;
  j field_jobs;
  v_at timestamptz;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null or b.status not in ('on_rent', 'returned') or b.booking_type = 'owner' or coalesce(b.is_placeholder, false)
     or coalesce(b.added_mode, 'future') = 'past' or not coalesce((app.settings()).field_jobs_auto, false) then return; end if;
  select * into j from field_jobs x where x.booking_id = b.id and x.kind = 'detail' order by x.created_at desc limit 1;
  -- made ahead only: once the car is back Fleet's To do covers a car that has none
  if j.id is null and b.status = 'on_rent' and b.return_at > now() then
    v_at := app.detail_time(b.vehicle_id, b.return_at, b.id);
    insert into field_jobs (kind, booking_id, vehicle_id, assigned_to, scheduled_at, place, instructions, auto_created, auto_at)
    values ('detail', b.id, b.vehicle_id, app.field_auto_assignee(v_at), v_at, app.booking_leg_place(b.id, 'return'),
            'Clean and check the car after its return. Made from the booking: it moves with the return.', true, v_at);
  elsif j.auto_created and j.status in ('scheduled', 'acknowledged') then
    v_at := app.detail_time(b.vehicle_id, case when b.status = 'returned' then greatest(coalesce(b.checked_in_at, now()), now()) else greatest(b.return_at, now()) end, b.id);
    -- a car that is late moves its detail only when the return time changes or the car is back, not every few minutes
    if b.status = 'on_rent' and b.return_at <= now() then return; end if;
    update field_jobs set scheduled_at = case when scheduled_at = auto_at then v_at else scheduled_at end, auto_at = v_at, vehicle_id = b.vehicle_id
     where id = j.id and scheduled_at = auto_at and (abs(extract(epoch from auto_at - v_at)) >= 900 or vehicle_id <> b.vehicle_id);
  end if;
end $$;

-- a detail planned for a later day is told by the lists of the evening before and the morning, not one alert per rental
create or replace function app.field_job_quiet(j field_jobs) returns boolean
 language sql stable set search_path to 'public', 'app', 'pg_temp' as $$
  select j.kind = 'detail' and j.auto_created
     and app.local_date(j.scheduled_at) > app.local_date(now()) + case when app.local_hour(now()) >= 18 then 1 else 0 end $$;

select pg_temp.patch_fn('app.field_job_after_write()'::regprocedure,
  $o$  select * into v from vehicles where id = new.vehicle_id;$o$,
  $n$  if new.catch_up then return null; end if;   -- 7908: photos owed, not a new job
  if app.field_job_quiet(new) and (tg_op = 'INSERT' or (app.field_job_quiet(old) and new.status in ('scheduled', 'acknowledged', 'cancelled'))) then return null; end if;   -- 7908
  select * into v from vehicles where id = new.vehicle_id;$n$);
-- app.jobs_quiet: a job closed long after its event is closed without a word to anybody (app.silent still tells staff in the portal)
select pg_temp.patch_fn('app.field_job_after_write()'::regprocedure,
  $o$  if tg_op = 'INSERT' then
    if new.assigned_to is not null$o$,
  $n$  if coalesce(current_setting('app.jobs_quiet', true), '') = 'on' then null;   -- 7908
  elsif tg_op = 'INSERT' then
    if new.assigned_to is not null$n$);
-- closing a collection from the booking's record is not somebody driving the car back now
select pg_temp.patch_fn('app.field_job_after_write()'::regprocedure,
  $o$if new.status = 'done' and new.kind = 'pickup_from_renter' and new.assigned_to is not null then$o$,
  $n$if new.status = 'done' and new.kind = 'pickup_from_renter' and new.assigned_to is not null and coalesce(current_setting('app.jobs_settling', true), '') <> 'on' then$n$);
-- a perk reached while old jobs are closed is told with the person's next finished job
select pg_temp.patch_fn('app.staff_perk_after_work()'::regprocedure,
  $o$  if v_user is null then return null; end if;$o$,
  $n$  if v_user is null or coalesce(current_setting('app.jobs_quiet', true), '') = 'on' then return null; end if;   -- 7908$n$);
select pg_temp.patch_fn('app.sa_field_job()'::regprocedure,
  $o$    v_line := replace(new.kind$o$,
  $n$    if app.field_job_quiet(new) or new.catch_up or coalesce(current_setting('app.jobs_quiet', true), '') = 'on' then return null; end if;   -- 7908
    v_line := replace(new.kind$n$);

-- ---------------------------------------------------------------- a job follows its booking
-- a time Fleet chose by hand keeps its distance to the return: same day, it stays; another day, it moves with the booking
select pg_temp.patch_fn('app.field_jobs_sync_pre0283(uuid)'::regprocedure,
  $o$scheduled_at = case when scheduled_at = auto_at then v_at else scheduled_at end,$o$,
  $n$scheduled_at = case when scheduled_at = auto_at then v_at
                                 when app.local_date(auto_at) <> app.local_date(v_at) then scheduled_at + (v_at - auto_at)   /* 7908 */
                                 else scheduled_at end,$n$);

select pg_temp.patch_fn('app.bookings_field_jobs_auto()'::regprocedure,
  $o$    perform app.field_jobs_sync(new.id);$o$,
  $n$    perform set_config('app.return_was', case when tg_op = 'UPDATE' then old.return_at::text else '' end, true);   -- 7908
    perform app.field_jobs_sync(new.id);
    perform set_config('app.return_was', '', true);$n$);

create or replace function app.field_jobs_sync(p_booking uuid) returns integer
 language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  b bookings;
  n integer;
  v_was timestamptz := nullif(current_setting('app.return_was', true), '')::timestamptz;
begin
  select * into b from bookings where id = p_booking;
  if b.is_placeholder then
    update field_jobs set status = 'cancelled', cancel_reason = 'The booking is a placeholder: nobody hands it over'
     where booking_id = p_booking and status in ('scheduled', 'acknowledged');
    return 0;
  end if;
  if b.status = 'on_rent' and b.return_at > now() and coalesce((app.settings()).field_jobs_auto, false) then
    -- 7908: a return opened on a phone (in progress), and then extended, waits for its new time again; a return job made by hand
    -- follows when the booking's return moves to a later day (app.return_was: the return before this change), never on another edit
    update field_jobs j
       set status = 'scheduled', acknowledged_at = null, started_at = null, scheduled_at = b.return_at,
           auto_at = case when j.auto_created then b.return_at else j.auto_at end
     where j.booking_id = b.id and j.kind in ('return_check_in', 'pickup_from_renter') and not j.catch_up
       and ((j.status = 'in_progress' and app.local_date(b.return_at) > app.local_date(coalesce(j.auto_at, v_was)))
            or (j.status in ('scheduled', 'acknowledged') and not j.auto_created and app.local_date(v_was) < app.local_date(b.return_at))
            or (j.status in ('scheduled', 'acknowledged') and not j.auto_created and v_was is distinct from b.return_at and v_was is not null and j.scheduled_at > b.return_at));
  end if;
  n := app.field_jobs_sync_pre0283(p_booking);
  perform app.detail_plan(p_booking);
  return n;
end $$;

-- ---------------------------------------------------------------- a job closes with its event
-- what is over on one booking: its open pickup or return job once that is recorded, every open job of a booking that is off, and a
-- detail of an earlier rental once the car went out again. Older than two hours: closed without a word to anybody.
create or replace function app.field_jobs_settle(p_booking uuid, p_now timestamptz default now()) returns integer
 language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  b bookings;
  j field_jobs;
  v_at timestamptz;
  v_was text := coalesce(current_setting('app.silent', true), '');
  v_quiet text := coalesce(current_setting('app.jobs_quiet', true), '');
  n integer := 0;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null then return 0; end if;
  perform set_config('app.jobs_settling', 'on', true);
  for j in select * from field_jobs x
            where x.status not in ('done', 'cancelled')
              and ((x.booking_id = b.id and not x.catch_up)
                   -- every detail before this handover, of whichever rental: the car is gone
                   or (x.kind = 'detail' and x.vehicle_id = b.vehicle_id and x.booking_id is distinct from b.id and x.status <> 'in_progress'
                       and b.status = 'on_rent' and b.handed_over_at is not null and x.scheduled_at < b.return_at
                       -- never a clean somebody books for the middle of this rental
                       and x.created_at < b.handed_over_at and (x.auto_created or x.booking_id is not null or x.scheduled_at < b.handed_over_at)))
            order by x.scheduled_at for update loop
    if j.booking_id is distinct from b.id then
      if j.scheduled_at < now() - interval '2 hours' then perform set_config('app.silent', 'on', true); perform set_config('app.jobs_quiet', 'on', true); end if;
      update field_jobs set status = 'cancelled', cancel_reason = 'The car went out again' where id = j.id and status not in ('done', 'cancelled');
    elsif b.status in ('cancelled', 'no_show', 'declined', 'expired') then
      if j.scheduled_at < now() - interval '2 hours' then perform set_config('app.silent', 'on', true); perform set_config('app.jobs_quiet', 'on', true); end if;
      update field_jobs set status = 'cancelled', cancel_reason = 'Booking ' || b.status where id = j.id and status not in ('done', 'cancelled');
    elsif app.leg_recorded(j.kind, b.id) then
      v_at := least(case when j.kind in ('handover', 'delivery') then coalesce(b.handed_over_at, b.pickup_at) else coalesce(b.checked_in_at, b.return_at) end, now());
      if v_at < now() - interval '2 hours' then perform set_config('app.silent', 'on', true); perform set_config('app.jobs_quiet', 'on', true); end if;
      update field_jobs set status = 'done', completed_at = v_at, started_at = least(coalesce(started_at, v_at), v_at) where id = j.id and status not in ('done', 'cancelled');
    else
      continue;
    end if;
    perform set_config('app.silent', v_was, true); perform set_config('app.jobs_quiet', v_quiet, true);
    n := n + 1;
  end loop;
  perform set_config('app.jobs_settling', '', true);
  return n;
end $$;

-- runs when the whole change is in (at commit): the full report closes its own job first, with what it recorded
create or replace function app.booking_jobs_settle() returns trigger
 language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  begin
    if old.status = 'returned' and new.status = 'on_rent' and not app.leg_recorded('return_check_in', new.id) then
      -- the return was undone: its job is to do again
      update field_jobs set status = 'scheduled', completed_at = null, started_at = null, acknowledged_at = null, scheduled_at = new.return_at
       where id = (select x.id from field_jobs x where x.booking_id = new.id and x.kind in ('return_check_in', 'pickup_from_renter') and x.status = 'done'
                    order by x.completed_at desc limit 1)
         and not exists (select 1 from field_jobs y where y.booking_id = new.id and y.kind in ('return_check_in', 'pickup_from_renter') and y.status not in ('done', 'cancelled'));
    end if;
    perform app.field_jobs_settle(new.id);
    if new.status = 'returned' then perform app.detail_plan(new.id); end if;
  exception when others then
    -- never in the way of a return: the sweep of every 5 minutes closes what is left
    raise warning 'jobs of booking % not settled: %', new.id, sqlerrm;
  end;
  return null;
end $$;
create constraint trigger bookings_zz_jobs_settle after update on bookings deferrable initially deferred
  for each row when (old.status is distinct from new.status or (old.handed_over_at is null) <> (new.handed_over_at is null) or (old.checked_in_at is null) <> (new.checked_in_at is null))
  execute function app.booking_jobs_settle();

-- every 5 minutes: nothing stays open past its event, whichever way it was recorded, and every car coming back in two days has its detail
create or replace function app.field_jobs_tidy(p_now timestamptz default now()) returns integer
 language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  r record;
  n integer := 0;
  v_was text := coalesce(current_setting('app.silent', true), '');
  v_quiet text := coalesce(current_setting('app.jobs_quiet', true), '');
begin
  for r in select distinct b.id
             from field_jobs j join bookings b on b.id = j.booking_id
            where j.status not in ('done', 'cancelled') and not j.catch_up
              and (b.status in ('cancelled', 'no_show', 'declined', 'expired') or app.leg_recorded(j.kind, j.booking_id))
            union
           select b.id from field_jobs j join bookings b on b.vehicle_id = j.vehicle_id and b.id is distinct from j.booking_id
            where j.kind = 'detail' and j.status in ('scheduled', 'acknowledged') and b.status = 'on_rent' and b.handed_over_at is not null and j.scheduled_at < b.return_at
              and j.created_at < b.handed_over_at and (j.auto_created or j.booking_id is not null or j.scheduled_at < b.handed_over_at) loop
    begin n := n + app.field_jobs_settle(r.id, p_now);
    exception when others then raise warning 'jobs of booking % not settled: %', r.id, sqlerrm; end;
  end loop;
  -- photos owed for over two days stay on the booking, its To do and the "old photos" page, not as a job that is still going on
  perform set_config('app.silent', 'on', true); perform set_config('app.jobs_quiet', 'on', true);
  update field_jobs set status = 'cancelled', cancel_reason = 'The photos are still to add: they wait under Old photos'
   where catch_up and status not in ('done', 'cancelled') and created_at < now() - interval '48 hours' and updated_at < now() - interval '12 hours';
  perform set_config('app.silent', v_was, true); perform set_config('app.jobs_quiet', v_quiet, true);
  for r in select b.id from bookings b
            where b.status = 'on_rent' and b.booking_type <> 'owner' and b.return_at > now() and b.return_at < now() + interval '2 days'
              and not exists (select 1 from field_jobs j where j.booking_id = b.id and j.kind = 'detail') loop
    begin perform app.detail_plan(r.id);
    exception when others then raise warning 'detail of booking % not planned: %', r.id, sqlerrm; end;
  end loop;
  return n;
end $$;

select pg_temp.patch_fn('app.job_cover_sweep(timestamptz)'::regprocedure,
  $o$begin
  for r in$o$,
  $n$begin
  begin perform app.field_jobs_tidy(p_now);   -- 7908
  exception when others then raise warning 'field jobs not tidied: %', sqlerrm; end;
  for r in$n$);

-- ---------------------------------------------------------------- who is told, and what is chased
-- photos asked for after the trip: said as that, never as a new job
select pg_temp.patch_fn('app.handover_missing_assign(uuid,jsonb)'::regprocedure,
  $o$  perform app.log_booking_event(b.id,$o$,
  $n$  perform app.staff_alert('handover_unfinished', 'field_job', j.id, 'given:' || v_staff || ':' || app.today(),   -- 7908
    format('Photos to add: %s %s', b.booking_number, case v_kind when 'pickup' then 'check-in' else 'check-out' end),
    format('%s. The car already %s: add the photos and readings when you can.', app.vehicle_name(b.vehicle_id), case v_kind when 'pickup' then 'went out' else 'came back' end),
    jsonb_build_object('assigned_to', v_staff, 'booking_id', b.id, 'path_staff', '/staff/field/old-photos?booking=' || b.booking_number, 'path_admin', '/admin/bookings/' || b.booking_number || '/report'));
  perform app.log_booking_event(b.id,$n$);

-- the same handover counts once for a staff perk, also when its photos came later
select pg_temp.patch_fn('app.staff_perk_total_handovers(uuid)'::regprocedure,
  $o$j.status = 'done' and$o$, $n$j.status = 'done' and not j.catch_up and$n$);

select pg_temp.patch_fn('app.notify_field_lists(text,timestamptz)'::regprocedure,
  $o$j.status in ('scheduled', 'acknowledged') and$o$, $n$j.status in ('scheduled', 'acknowledged') and not j.catch_up and not app.leg_recorded(j.kind, j.booking_id) and$n$);
select pg_temp.patch_fn('app.job_staff_alerts(timestamptz)'::regprocedure,
  $o$and j.scheduled_at > p_now - interval '1 day' loop$o$,
  $n$and j.scheduled_at > p_now - interval '1 day'
              and not j.catch_up and not app.leg_recorded(j.kind, j.booking_id)   /* 7908 */
              and not (j.kind = 'detail' and exists (select 1 from bookings x where x.id = j.booking_id and x.status = 'on_rent')) loop$n$);
select pg_temp.patch_fn('app.job_ops_watch(timestamptz)'::regprocedure,
  $o$and not app.job_recorded(j.kind, j.booking_id) and$o$,
  $n$and not app.job_recorded(j.kind, j.booking_id) and not j.catch_up and not app.leg_recorded(j.kind, j.booking_id)   /* 7908 */
              and not (j.kind = 'detail' and j.auto_created and j.assigned_to is not null) and$n$);

-- the detail is there already: no To do to schedule it
select pg_temp.patch_fn('app.ops_booking_status_after()'::regprocedure,
  $o$    perform app.raise_task(p_type => 'schedule_detail', p_title => format('Booking %s returned: schedule the detail', new.booking_number),
        p_booking => new.id, p_vehicle => new.vehicle_id, p_dedupe => 'schedule_detail:' || new.id);$o$,
  $n$    if not exists (select 1 from field_jobs j where j.booking_id = new.id and j.kind = 'detail' and j.assigned_to is not null and j.status <> 'cancelled') then   -- 7908
      perform app.raise_task(p_type => 'schedule_detail', p_title => format('Booking %s returned: schedule the detail', new.booking_number),
        p_booking => new.id, p_vehicle => new.vehicle_id, p_dedupe => 'schedule_detail:' || new.id);
    end if;$n$);

-- ---------------------------------------------------------------- what is open today, closed from the booking's own record, without a message
do $$
declare n integer;
begin
  perform set_config('app.silent', 'on', true); perform set_config('app.jobs_quiet', 'on', true);
  n := app.field_jobs_tidy(now());
  perform set_config('app.silent', '', true); perform set_config('app.jobs_quiet', '', true);
  raise notice '7908: % field jobs closed', n;
end $$;

do $$
declare f text;
begin
  foreach f in array array['leg_recorded(text,uuid)', 'field_job_catch_up()', 'detail_time(uuid,timestamptz,uuid)', 'detail_plan(uuid)', 'field_job_quiet(field_jobs)',
                           'field_jobs_settle(uuid,timestamptz)', 'booking_jobs_settle()', 'field_jobs_tidy(timestamptz)'] loop
    execute format('revoke all on function app.%s from public, anon, authenticated', f);
    execute format('grant execute on function app.%s to service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------- for 7909: when each message is over (its own file fills it)
alter table notification_catalogue add column if not exists over_when text;
alter table staff_alert_rules add column if not exists over_when text;
comment on column notification_catalogue.over_when is 'When this message is no longer worth sending (app.alert_over): never, by_rule, job, pickup, pickup_time, return, return_time, offer, ... or hours:N. Every row says (REQ-1502)';
comment on column staff_alert_rules.over_when is 'The same as notification_catalogue.over_when, for one staff alert rule (REQ-1502)';
