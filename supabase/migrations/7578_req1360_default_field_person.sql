-- 7578 (REQ-1360, owner Dec 24): every field job goes to one default field person, chosen in Admin (Settings > Program > Fleet
-- and staff), shift or not. Until now a job went to the least busy person on the nearest shift, or to whoever had said they were
-- free then (fx_slot_pick, fx_direct_pick), so jobs reached other people. With a default person set:
--   a new job with nobody, a job taken off somebody, and a job whose time moves go to that person;
--   somebody chosen by hand (Assign, "I'll do it", a check-in started by another person) keeps the job until its time moves;
--   the routing job gives them every open job with nobody.
-- Empty (the default), or a person who may not work that day: the routing by shift, as before. SCHEMA_MARKER 7578.

create function app.field_default_person(p_at timestamptz default now()) returns uuid
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v uuid := (app.settings()).field_default_person;
begin
  if v is null or not app.is_field_person(v) or app.academy_locked(v) then return null; end if;
  if exists (select 1 from staff_resignations r where r.user_id = v and r.status = 'pending'
               and p_at >= ((r.resigned_on + 1)::timestamp at time zone 'America/Toronto')) then return null; end if;
  return v;
end $$;
comment on function app.field_default_person(timestamptz) is 'REQ-1360: who gets every field job at this time; null when nobody is set or they may not work then.';
revoke all on function app.field_default_person(timestamptz) from public, anon, authenticated;
grant execute on function app.field_default_person(timestamptz) to service_role;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7578: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- the job itself: nobody on it, or a new time: the default person, on their own shift if they have one that day
select pg_temp.patch_fn('app.field_jobs_shift()'::regprocedure, $o$  v_slot field_shift_slots;
begin$o$, $n$  v_slot field_shift_slots;
  v_def uuid;
begin$n$);
select pg_temp.patch_fn('app.field_jobs_shift()'::regprocedure,
  $o$  -- its shift deleted (the foreign key sets it empty): left with no shift$o$,
  $n$  if new.assigned_to is null or (tg_op = 'UPDATE' and new.scheduled_at is distinct from old.scheduled_at and new.assigned_to is not distinct from old.assigned_to) then
    v_def := app.field_default_person(new.scheduled_at);
    -- a job Fleet moves onto a worked shift by hand goes to the people of that shift
    if v_def is not null and not (tg_op = 'UPDATE' and new.assigned_to is null and coalesce(new.shift_pinned, false) and new.shift_slot_id is not null
         and new.shift_slot_id is distinct from old.shift_slot_id and exists (select 1 from app.fx_slot_people(new.shift_slot_id))) then
      if tg_op = 'UPDATE' and old.assigned_to is distinct from v_def then new.acknowledged_at := null; new.status := 'scheduled'; end if;
      new.assigned_to := v_def;
      new.hand_picked := v_def;   -- kept when their shift ends (field_route_run_pre7305), like a person chosen by hand
      new.shift_slot_id := app.fx_person_slot(v_def, new.scheduled_at, null);
      new.shift_pinned := true;
      new.work_day := null;
      return new;
    end if;
  end if;
  -- its shift deleted (the foreign key sets it empty): left with no shift$n$);

-- the jobs made from a booking
select pg_temp.patch_fn('app.field_auto_assignee(timestamptz)'::regprocedure,
  $o$  select case when (app.settings()).field_jobs_auto_assign = 'least_busy' then
    app.fx_slot_pick(app.fx_slot_for(p_at, app.local_date(p_at) > app.today())) end$o$,
  $n$  select coalesce(app.field_default_person(p_at), case when (app.settings()).field_jobs_auto_assign = 'least_busy' then
    app.fx_slot_pick(app.fx_slot_for(p_at, app.local_date(p_at) > app.today())) end)$n$);

-- a shift that loses people: their jobs go to the default person, not to the next one on the shift
select pg_temp.patch_fn('app.fx_slot_rebalance(uuid)'::regprocedure,
  $o$    update field_jobs set assigned_to = app.fx_slot_pick(p_slot, j.id), acknowledged_at = null, status = 'scheduled' where id = j.id;$o$,
  $n$    if app.field_default_person() is not null then
      update field_jobs set assigned_to = null, shift_slot_id = null, acknowledged_at = null, status = 'scheduled' where id = j.id;
    else
      update field_jobs set assigned_to = app.fx_slot_pick(p_slot, j.id), acknowledged_at = null, status = 'scheduled' where id = j.id;
    end if;$n$);

-- the routing job: first, every open job with nobody (an "Unassign", a day the person could not work)
select pg_temp.patch_fn('app.field_route_run(timestamptz)'::regprocedure,
  $o$  v_out text := app.field_route_run_pre7305(p_now);$o$, $n$  v_out text;$n$);
select pg_temp.patch_fn('app.field_route_run(timestamptz)'::regprocedure, $o$begin
  if (app.settings())$o$, $n$begin
  if app.field_default_person(p_now) is not null then
    -- assigned_to is named so that the notices on that column go out (the trigger above fills it in)
    update field_jobs f set assigned_to = null, shift_slot_id = null
     where f.status in ('scheduled', 'acknowledged') and f.assigned_to is null and f.scheduled_at > p_now - interval '7 days'
       and app.field_default_person(f.scheduled_at) is not null
       and (f.booking_id is null or exists (select 1 from bookings b where b.id = f.booking_id and b.status in ('confirmed', 'on_rent')));
  end if;
  v_out := app.field_route_run_pre7305(p_now);
  if (app.settings())$n$);

-- a re-shoot with nobody named: the default person, not whoever took the photos
select pg_temp.patch_fn('app.request_reshoot(uuid, uuid, text, text[], uuid, timestamptz, text)'::regprocedure,
  $o$v_to := coalesce(p_to, case$o$, $n$v_to := coalesce(p_to, app.field_default_person(coalesce(p_at, now())), case$n$);

-- the connector may set it too (it validates as Admin > Settings saves it; money and secret settings stay refused)
select pg_temp.patch_fn('app.setting_connector_keys()'::regprocedure, $o$'manual_rental_past_max_days']$o$, $n$'manual_rental_past_max_days', 'field_default_person']$n$);

-- the setting, last: it locks program_settings (nobody is set here: the person is chosen in Admin)
alter table program_settings add column if not exists field_default_person uuid references users (id);
comment on column program_settings.field_default_person is 'REQ-1360 (7578): the field person every field job goes to, new or moved, shift or not. Empty: shared by shift.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);
