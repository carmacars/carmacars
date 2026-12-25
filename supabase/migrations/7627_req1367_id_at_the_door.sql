-- 7627 (REQ-1367, Dec 24: "everything like that should be done by field staff. There's no need for admin to be doing that").
-- When a field staff member has the handover, the renter's ID is theirs: they compare it at the door and mark it.
--   1. No routine ID To do or "Licence to review" alert for the office then. An Admin still gets the exceptions of 7428
--      (not a match, G1, expired, under age, main driver without an Ontario licence), and a coverage proof is still the office's.
--   2. Every "match" and "not a match" is written on the booking with who and when.
--   3. "Not a match" stops the handover until an Admin closes its To do.
-- No applied migration is edited: functions are patched from their live text. SCHEMA_MARKER 7627.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7627: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.id_at_door(p_booking uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from field_jobs j join bookings b on b.id = j.booking_id
                  where j.booking_id = p_booking and j.kind in ('handover', 'delivery') and j.status not in ('cancelled', 'done')
                    and j.assigned_to is not null and app.user_is_field(j.assigned_to) and b.handed_over_at is null and not b.unattended_handover)
$$;

-- ================================================================ 1. the office is not asked
create function app.verify_task_at_door() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.task_type = 'verify_renter' and new.status = 'open' and new.booking_id is not null and app.id_at_door(new.booking_id)
     and not exists (select 1 from coverage_proofs c where c.booking_id = new.booking_id and c.status = 'submitted') then
    new.status := 'done';
    new.completed_at := now();
    new.completion_note := 'The ID is checked at the door by the field staff member on the handover.';
  end if;
  return new;
end $$;
create trigger tasks_verify_at_door before insert on tasks for each row execute function app.verify_task_at_door();

-- a job given to a field person after the To do was made takes it with it
create function app.field_job_takes_id() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if app.id_at_door(new.booking_id)
     and not exists (select 1 from coverage_proofs c where c.booking_id = new.booking_id and c.status = 'submitted') then
    update tasks set status = 'done', completed_at = now(), completion_note = 'The ID is checked at the door by the field staff member on the handover.'
     where booking_id = new.booking_id and task_type = 'verify_renter' and status in ('open', 'in_progress', 'waiting');
  end if;
  return null;
end $$;
create trigger field_jobs_zz_takes_id after insert or update of assigned_to on field_jobs
  for each row when (new.booking_id is not null and new.assigned_to is not null) execute function app.field_job_takes_id();

select pg_temp.patch_fn('app.sa_licence_upload()'::regprocedure,
  $o$    if not app.sa_booking_ok(b) then return null; end if;$o$,
  $n$    if not app.sa_booking_ok(b) or app.id_at_door(b.id) then return null; end if;   -- 7627$n$);

-- the alert of 7401 before the pickup: a person with the job has it
select pg_temp.patch_fn('app.id_pickup_sweep(timestamptz)'::regprocedure,
  $o$app.licence_clear(b.id) and exists (select 1 from field_jobs j$o$,
  $n$(app.licence_clear(b.id) or app.id_at_door(b.id)) and exists (select 1 from field_jobs j$n$);

-- ================================================================ 2. who matched, and when
create function app.log_door_id(p_booking uuid, p_by uuid, p_face text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings;
begin
  select * into b from bookings where id = p_booking;
  perform app.log_booking_event(b.id, 'verification', b.status::text, b.status::text, null,
    case when p_face = 'match' then 'ID matched in person at the handover' else 'ID not a match at the handover' end,
    p_by, 'staff', jsonb_build_object('face', p_face));
end $$;

select pg_temp.patch_fn('app.field_licence_approve_all(uuid,jsonb)'::regprocedure,
  $o$  if p ->> 'face' = 'unsure' then   -- 7428
    select * into b from bookings where id = j.booking_id;$o$,
  $n$  if p ->> 'face' = 'unsure' then   -- 7428
    select * into b from bookings where id = j.booking_id;
    perform app.log_door_id(j.booking_id, p_user, 'no');   -- 7627$n$);
select pg_temp.patch_fn('app.field_licence_approve_all(uuid,jsonb)'::regprocedure,
  $o$  return jsonb_build_object('approved', v_ok, 'refused', v_refused,$o$,
  $n$  if p ->> 'face' = 'match' then perform app.log_door_id(j.booking_id, p_user, 'match'); end if;   -- 7627
  return jsonb_build_object('approved', v_ok, 'refused', v_refused,$n$);
select pg_temp.patch_fn('app.field_licence_approve_all(uuid,jsonb)'::regprocedure,
  $o$Allow it: open the booking, Documents, and press Approve all. Do nothing and the car is not released.$o$,
  $n$Allow it: check it, then mark this To do done. Until then the car cannot be handed over.$n$);

-- the job screen reads the last answer at the door, and whether the handover is stopped
create function app.id_at_door_last(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('match', e.details ->> 'face' = 'match', 'at', e.created_at, 'by', coalesce(u.full_name, u.email))
    from booking_events e left join users u on u.id = e.actor_user_id
   where e.booking_id = p_booking and e.kind = 'verification' and e.details ? 'face' order by e.id desc limit 1
$$;
create function app.id_stopped(p_booking uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from tasks t where t.dedupe_key = 'licence_exception:' || p_booking || ':face' and t.status in ('open', 'in_progress', 'waiting'))
$$;
-- the job read has been wrapped more than once: patch the one layer that builds the job, whatever its name is now
do $$
declare f regprocedure;
begin
  select p.oid::regprocedure into strict f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname like 'field_read%' and p.prosrc like '%''tracker'', app.tracker_reading(j.vehicle_id),%';
  perform pg_temp.patch_fn(f, $o$'tracker', app.tracker_reading(j.vehicle_id),$o$,
    $n$'money', case when b.id is null then null else jsonb_build_object(
        'open_cents', app.booking_part_open(b.id, 'rental') + app.booking_part_open(b.id, 'fees'), 'deposit_cents', b.deposit_cents,
        'pay_later', b.pay_later_at is not null, 'insurer', coalesce(b.rental_pay_method = 'insurer', false),
        'reported', (select e.covers from etransfer_reports e where e.booking_id = b.id and e.status = 'open' order by e.reported_at desc limit 1)) end,
      'id_check', case when b.id is null then null else app.id_at_door_last(b.id) end, 'id_stopped', coalesce(app.id_stopped(b.id), false),
      'tracker', app.tracker_reading(j.vehicle_id),$n$);
end $$;

-- ================================================================ 3. not a match stops the handover
-- the 7428 sweep closed it as soon as no photo waited; an ID approved earlier would then free the car within minutes
select pg_temp.patch_fn('app.licence_ask_sweep(timestamptz)'::regprocedure,
  $o$     and (b.handed_over_at is not null or b.status::text not in ('pending_payment', 'confirmed')$o$,
  $n$     and (t.dedupe_key <> 'licence_exception:' || b.id || ':face' or b.handed_over_at is not null or b.status::text not in ('pending_payment', 'confirmed'))   -- 7627
     and (b.handed_over_at is not null or b.status::text not in ('pending_payment', 'confirmed')$n$);

create function app.handover_stopped_by_id() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if app.id_stopped(new.id) then
    raise exception 'Do not release the car: the ID was marked not a match. An Admin decides: call the office' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger bookings_id_not_matched before update of handed_over_at on bookings
  for each row when (old.handed_over_at is null and new.handed_over_at is not null) execute function app.handover_stopped_by_id();

do $$
declare f text;
begin
  foreach f in array array['app.id_at_door(uuid)', 'app.log_door_id(uuid,uuid,text)', 'app.verify_task_at_door()', 'app.field_job_takes_id()', 'app.handover_stopped_by_id()', 'app.id_at_door_last(uuid)', 'app.id_stopped(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
