-- REQ-1502, second part (live check of Jan 1): what a trip that nobody recorded leaves behind. Its jobs close when the car goes out
-- again, a return opened long ago waits for the day the car is really due, and a car that is out gets its detail planned even when
-- its pickup was never recorded. The booking itself stays as it is: its To do still asks for the missing record.
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7932: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

-- a booking still "confirmed" whose car was handed to somebody else after it was due back: that trip is over. Only a booking with no
-- pickup on record: a car recorded as on rent is really late until its return is recorded
create or replace function app.trip_passed(p_booking uuid) returns boolean
 language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (select 1 from bookings b join bookings n on n.vehicle_id = b.vehicle_id and n.id <> b.id
                  where b.id = p_booking and b.status = 'confirmed' and b.handed_over_at is null and b.return_at < now()
                    and n.handed_over_at is not null and n.status in ('on_rent', 'returned', 'closed') and not coalesce(n.is_placeholder, false)
                    and n.handed_over_at >= b.return_at - interval '12 hours') $$;
revoke all on function app.trip_passed(uuid) from public, anon, authenticated;
grant execute on function app.trip_passed(uuid) to service_role;

-- every reader (alerts, day lists, the watch, the sweep) asks this one
select pg_temp.patch_fn('app.leg_recorded(text,uuid)'::regprocedure,
  $o$         end from bookings b where b.id = p_booking), false)$o$,
  $n$         end from bookings b where b.id = p_booking), false)
      or (p_kind in ('handover', 'delivery', 'return_check_in', 'pickup_from_renter') and p_booking is not null and app.trip_passed(p_booking))$n$);

-- nobody recorded it, so its job is taken off, never called done
select pg_temp.patch_fn('app.field_jobs_settle(uuid,timestamptz)'::regprocedure,
  $o$    elsif app.leg_recorded(j.kind, b.id) then$o$,
  $n$    elsif b.status = 'confirmed' and j.kind <> 'detail' and app.trip_passed(b.id) then   -- 7932
      perform set_config('app.silent', 'on', true); perform set_config('app.jobs_quiet', 'on', true);
      update field_jobs set status = 'cancelled', cancel_reason = 'The car went out again: this trip is still to record on the booking' where id = j.id and status not in ('done', 'cancelled');
    elsif app.leg_recorded(j.kind, b.id) then$n$);

-- a detail from before a handover is over also when that later rental is back already
select pg_temp.patch_fn('app.field_jobs_settle(uuid,timestamptz)'::regprocedure,
  $o$or (x.kind = 'detail' and x.vehicle_id = b.vehicle_id and x.booking_id is distinct from b.id and x.status <> 'in_progress'$o$,
  $n$or (x.kind = 'detail' and x.vehicle_id = b.vehicle_id and x.booking_id is distinct from b.id and x.status <> 'in_progress'
                       and b.status in ('returned', 'closed') and x.scheduled_at < b.handed_over_at and x.created_at < b.handed_over_at)   -- 7932
                   or (x.kind = 'detail' and x.vehicle_id = b.vehicle_id and x.booking_id is distinct from b.id and x.status <> 'in_progress'$n$);

-- a car that is out with no pickup on record comes back too
select pg_temp.patch_fn('app.detail_plan(uuid)'::regprocedure,
  $o$if b.id is null or b.status not in ('on_rent', 'returned') or$o$,
  $n$if b.id is null or not (b.status in ('on_rent', 'returned') or (b.status = 'confirmed' and b.pickup_at < now())) or$n$);
select pg_temp.patch_fn('app.detail_plan(uuid)'::regprocedure,
  $o$if j.id is null and b.status = 'on_rent' and$o$, $n$if j.id is null and b.status in ('on_rent', 'confirmed') and$n$);
select pg_temp.patch_fn('app.detail_plan(uuid)'::regprocedure,
  $o$if b.status = 'on_rent' and b.return_at <= now() then return; end if;$o$, $n$if b.status in ('on_rent', 'confirmed') and b.return_at <= now() then return; end if;$n$);

select pg_temp.patch_fn('app.field_jobs_tidy(timestamptz)'::regprocedure,
  $o$where b.status = 'on_rent' and b.booking_type <> 'owner' and b.return_at > now()$o$,
  $n$where (b.status = 'on_rent' or (b.status = 'confirmed' and b.pickup_at < now())) and b.booking_type <> 'owner' and b.return_at > now()$n$);
select pg_temp.patch_fn('app.field_jobs_tidy(timestamptz)'::regprocedure,
  $o$            where j.kind = 'detail' and j.status in ('scheduled', 'acknowledged') and b.status = 'on_rent'$o$,
  $n$            where j.kind = 'detail' and j.status in ('scheduled', 'acknowledged') and b.status in ('returned', 'closed')   -- 7932
              and j.scheduled_at < b.handed_over_at and j.created_at < b.handed_over_at
            union
           select b.id from field_jobs j join bookings b on b.vehicle_id = j.vehicle_id and b.id is distinct from j.booking_id
            where j.kind = 'detail' and j.status in ('scheduled', 'acknowledged') and b.status = 'on_rent'$n$);
-- a return opened half a day ago or more, and a detail missed by as much, while the car is due back on a later day: both wait for that day
select pg_temp.patch_fn('app.field_jobs_tidy(timestamptz)'::regprocedure,
  $o$  -- photos owed for over two days stay$o$,
  $n$  update field_jobs j set status = 'scheduled', acknowledged_at = null, started_at = null, scheduled_at = b.return_at, auto_at = case when j.auto_created then b.return_at else j.auto_at end   -- 7932
    from bookings b
   where b.id = j.booking_id and b.status in ('on_rent', 'confirmed') and b.return_at > now() and j.kind in ('return_check_in', 'pickup_from_renter') and not j.catch_up
     and j.status = 'in_progress' and coalesce(j.started_at, j.scheduled_at) < now() - interval '12 hours' and app.local_date(j.scheduled_at) < app.local_date(b.return_at);
  update field_jobs j set scheduled_at = d.at, auto_at = d.at, auto_created = true, acknowledged_at = null, status = 'scheduled'
    from (select b.id, app.detail_time(b.vehicle_id, b.return_at, b.id) at from bookings b
           where b.status in ('on_rent', 'confirmed') and b.pickup_at < now() and b.return_at > now()
             and exists (select 1 from field_jobs x where x.booking_id = b.id and x.kind = 'detail' and x.status in ('scheduled', 'acknowledged') and x.scheduled_at < now() - interval '12 hours')) d
   where j.booking_id = d.id and j.kind = 'detail' and j.status in ('scheduled', 'acknowledged') and j.scheduled_at < now() - interval '12 hours';
  -- photos owed for over two days stay$n$);

-- what is open today, without a message
do $$
declare n integer;
begin
  perform set_config('app.silent', 'on', true); perform set_config('app.jobs_quiet', 'on', true);
  n := app.field_jobs_tidy(now());
  perform set_config('app.silent', '', true); perform set_config('app.jobs_quiet', '', true);
  raise notice '7932: % field jobs closed', n;
end $$;
