-- 5852 (REQ-483, part 2): the Admin plans next week's field shifts by hand, one screen, and nobody sees them until Publish.
--   Owner: "I told you to stop offering field staff shifts automatically, and this should be a thing that we do manually on
--   Sundays during the admin call". 5850 stopped every automatic slot, claim and offer. This migration adds the by-hand plan.
--   - field_shift_slots.published_at: null is a draft. Every slot that exists now, and every slot made by an older path
--     (Fleet's field_slot_publish, the Admin shift screen), is published the moment it is made (the column default).
--     Only the planner makes a draft (published_at null).
--   - field_shift_plan_drafts: who the Admin put on a shift but did not publish yet. No shift plan row exists for a draft, so
--     nothing a person reads (their shifts, the calendar, the feed, job routing, notices) can show it. Publish books them.
--   - Staff-facing reads of slots show published slots only (job routing, the work day, the standing view, free people,
--     the "nobody on it" alert). A draft slot does not move a job, fill a standing shift or alert anyone until it is published.
--   - field_my_shifts: while field_shifts_manual is on the "open shifts" and "offers" lists are empty (no one claims shifts).
--   - Door calls (an Admin, or Fleet: the same schedule rights as field_slot_publish): admin_read or ops_read shift_plan
--     {week_start}; admin_do or ops_do shift_plan_add, shift_plan_assign, shift_plan_unassign, shift_plan_publish {week_start}
--     (ONE notice per person with new shifts, rule shift_plan_published, sent as the catalogue's staff alert).
--   - field_shift_book refuses a draft slot (from the review of the first draft): Publish publishes the slots first.
--   - The Admin call deck: the "Shifts for the coming week" slide (with its claim approvals) is now "Plan next week's shifts",
--     linking to the planner and marked done once next week is published.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5852: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. draft or published
alter table field_shift_slots add column published_at timestamptz default now();
comment on column field_shift_slots.published_at is 'REQ-483 (5852): when the Admin published the slot to staff. Null is a draft: no staff read shows it. Older paths make published slots (default now()); the planner makes drafts.';
create index field_shift_slots_draft_idx on field_shift_slots (starts_at) where published_at is null and cancelled_at is null;

drop policy field_select on field_shift_slots;
create policy field_select on field_shift_slots for select to authenticated using (app.has_role('field'::app_role) and published_at is not null);

create table field_shift_plan_drafts (
  id         uuid primary key default gen_random_uuid(),
  slot_id    uuid not null references field_shift_slots (id) on delete cascade,
  staff_id   uuid not null references users (id),
  created_by uuid references users (id),
  created_at timestamptz not null default now(),
  skipped_why text,
  skipped_at timestamptz,
  unique (slot_id, staff_id)
);
create index field_shift_plan_drafts_staff_idx on field_shift_plan_drafts (staff_id);
comment on table field_shift_plan_drafts is 'REQ-483 (5852): people the Admin put on a shift in the planner, not published yet. Publish turns each into a shift plan (app.field_shift_book_pre5850) and removes the row.';
comment on column field_shift_plan_drafts.skipped_why is 'REQ-483 (5852): why the last Publish could not book this person (the planner shows it); the row stays staged.';
alter table field_shift_plan_drafts enable row level security;
create policy admin_all on field_shift_plan_drafts for select to authenticated using (app.is_admin());
revoke all on field_shift_plan_drafts from anon, authenticated;
grant select on field_shift_plan_drafts to authenticated;
grant select, insert, update, delete on field_shift_plan_drafts to service_role;
create trigger audit_field_shift_plan_drafts after insert or update or delete on field_shift_plan_drafts for each row execute function app.audit_row();

-- a draft slot starts nothing: jobs move and standing shifts fill when it is published
select pg_temp.patch_fn('app.fx_slot_jobs_after()'::regprocedure,
  $$if tg_op = 'INSERT' and new.cancelled_at is null then$$,
  $$if new.cancelled_at is null and new.published_at is not null and (tg_op = 'INSERT' or old.published_at is null) then$$);
select pg_temp.patch_fn('app.fx_slot_standing_after()'::regprocedure,
  $$perform app.fx_standing_fill(null, new.id);$$,
  $$if new.published_at is not null and (tg_op = 'INSERT' or old.published_at is null) then perform app.fx_standing_fill(null, new.id); end if;$$);
drop trigger field_shift_slots_jobs on field_shift_slots;
create trigger field_shift_slots_jobs after insert or update of cancelled_at, published_at on field_shift_slots for each row execute function app.fx_slot_jobs_after();
drop trigger field_shift_slots_standing on field_shift_slots;
create trigger field_shift_slots_standing after insert or update of published_at on field_shift_slots for each row execute function app.fx_slot_standing_after();

-- staff-facing and routing reads: published slots only
select pg_temp.patch_fn('app.fx_slot_for(timestamptz, boolean)'::regprocedure, 'join field_shift_slots s on s.cancelled_at is null', 'join field_shift_slots s on s.published_at is not null and s.cancelled_at is null');
select pg_temp.patch_fn('app.fx_route_slot_among(text, timestamptz, timestamptz, boolean)'::regprocedure, 'where x.cancelled_at is null and x.ends_at > p_now', 'where x.published_at is not null and x.cancelled_at is null and x.ends_at > p_now');
select pg_temp.patch_fn('app.fx_slot_live(uuid, timestamptz)'::regprocedure, 'where s.id = p_slot and s.cancelled_at is null', 'where s.id = p_slot and s.published_at is not null and s.cancelled_at is null');
select pg_temp.patch_fn('app.fx_slot_free_people(uuid)'::regprocedure, 'where s.id = p_slot and', 'where s.id = p_slot and s.published_at is not null and');
select pg_temp.patch_fn('app.fx_standing_fill_pre5850(uuid, uuid, timestamptz)'::regprocedure, 'and s.cancelled_at is null and s.starts_at > p_now', 'and s.published_at is not null and s.cancelled_at is null and s.starts_at > p_now');
select pg_temp.patch_fn('app.fx_standing_view(uuid)'::regprocedure, 'from field_shift_slots s where s.cancelled_at is null and', 'from field_shift_slots s where s.published_at is not null and s.cancelled_at is null and');
select pg_temp.patch_fn('app.field_work_day(timestamptz, boolean)'::regprocedure, 'from field_shift_slots s where s.cancelled_at is null)', 'from field_shift_slots s where s.published_at is not null and s.cancelled_at is null)');
select pg_temp.patch_fn('app.job_field_shift_jobs(timestamptz)'::regprocedure, 'from field_shift_slots x where x.cancelled_at is null and x.jobs_alerted_at is null', 'from field_shift_slots x where x.published_at is not null and x.cancelled_at is null and x.jobs_alerted_at is null');

-- no open shifts and no offers for staff to claim while shifts are planned by hand
alter function app.field_my_shifts(uuid) rename to field_my_shifts_pre5852;
create function app.field_my_shifts(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when (app.settings()).field_shifts_manual
              then app.field_my_shifts_pre5852(p_user) || jsonb_build_object('open', '[]'::jsonb, 'offers', '[]'::jsonb)
              else app.field_my_shifts_pre5852(p_user) end
$$;
select pg_temp.copy_grants('app.field_my_shifts(uuid)'::regprocedure, 'app.field_my_shifts_pre5852(uuid)'::regprocedure);
revoke all on function app.field_my_shifts_pre5852(uuid) from public, anon, authenticated;
grant execute on function app.field_my_shifts_pre5852(uuid) to service_role;

-- ================================================================ 2. the notice
insert into staff_alert_rules (rule, label, grp, who, tier, topic, enabled, wired, hint, sort, pref_type) values
  ('shift_plan_published', 'Your shifts for the week', 'Staff', '{assigned}', 'normal', 'alerts', true, true, 'The Admin published the shifts: you are on the plan for the week.', 135, 'staff_fleet')
on conflict (rule) do nothing;

-- ================================================================ 3. the planner
-- who plans: an Admin, or a staff member who runs Fleet (the schedule rights of field_slot_publish, 0880)
create function app.shift_plan_assert(p_by uuid) returns void
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_by is null or not app.user_runs_fleet(p_by) then raise exception 'Only an Admin or Fleet plans field shifts' using errcode = '42501'; end if;
end $$;
revoke all on function app.shift_plan_assert(uuid) from public, anon, authenticated;
grant execute on function app.shift_plan_assert(uuid) to service_role;

-- the Monday after the day of p_at (Toronto): the week the Sunday call plans
create function app.shift_plan_week(p_at timestamptz) returns date
language sql immutable set search_path = public, app, pg_temp as $$ select (date_trunc('week', p_at at time zone 'America/Toronto'))::date + 7 $$;
revoke all on function app.shift_plan_week(timestamptz) from public, anon, authenticated;
grant execute on function app.shift_plan_week(timestamptz) to service_role;

-- the Monday of the week of a given day
create function app.shift_plan_monday(p_day date) returns date
language sql immutable set search_path = public, app, pg_temp as $$ select date_trunc('week', p_day::timestamp)::date $$;
revoke all on function app.shift_plan_monday(date) from public, anon, authenticated;
grant execute on function app.shift_plan_monday(date) to service_role;

-- {slots, drafts, staged, published}: published is true when the week has a slot and nothing is waiting for Publish
create function app.shift_plan_state(p_week date) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with w as (select (p_week::timestamp at time zone 'America/Toronto') a, ((p_week + 7)::timestamp at time zone 'America/Toronto') z),
       s as (select x.id, x.published_at from field_shift_slots x, w where x.cancelled_at is null and x.starts_at >= w.a and x.starts_at < w.z),
       d as (select count(*) n from field_shift_plan_drafts t join s on s.id = t.slot_id)
  select jsonb_build_object('slots', (select count(*) from s), 'drafts', (select count(*) from s where published_at is null), 'staged', (select n from d),
    'published', (select count(*) from s) > 0 and (select count(*) from s where published_at is null) = 0 and (select n from d) = 0)
$$;
revoke all on function app.shift_plan_state(date) from public, anon, authenticated;
grant execute on function app.shift_plan_state(date) to service_role;

create function app.shift_plan_week_of(p jsonb) returns date
language plpgsql stable set search_path = public, app, pg_temp as $$
begin
  if nullif(p ->> 'week_start', '') is null then return app.shift_plan_week(now()); end if;
  if (p ->> 'week_start') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Choose the week by its Monday (YYYY-MM-DD)' using errcode = '22023'; end if;
  return app.shift_plan_monday((p ->> 'week_start')::date);
end $$;
revoke all on function app.shift_plan_week_of(jsonb) from public, anon, authenticated;
grant execute on function app.shift_plan_week_of(jsonb) to service_role;

-- admin_read shift_plan {week_start}
create function app.shift_plan_read(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_week date;
  v_a timestamptz;
  v_z timestamptz;
begin
  perform app.shift_plan_assert(p_by);
  v_week := app.shift_plan_week_of(p);
  v_a := v_week::timestamp at time zone 'America/Toronto';
  v_z := (v_week + 7)::timestamp at time zone 'America/Toronto';
  return jsonb_build_object('week_start', v_week, 'week_end', v_week + 6, 'state', app.shift_plan_state(v_week),
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'kind', j.kind, 'at', j.scheduled_at, 'place', j.place,
                        'booking', b.booking_number, 'car', btrim(concat_ws(' ', v.year, v.make, v.model)), 'slot_id', j.shift_slot_id,
                        'assigned', app.staff_display_name(j.assigned_to)) order by j.scheduled_at, j.id)
                        from field_jobs j join vehicles v on v.id = j.vehicle_id left join bookings b on b.id = j.booking_id
                       where j.scheduled_at >= v_a and j.scheduled_at < v_z and j.kind in ('handover', 'delivery', 'return_check_in', 'pickup_from_renter')
                         and j.status in ('scheduled', 'acknowledged', 'in_progress')), '[]'::jsonb),
    'slots', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'starts_at', s.starts_at, 'ends_at', s.ends_at, 'capacity', s.capacity, 'note', s.note,
                        'published', s.published_at is not null,
                        'people', coalesce((select jsonb_agg(jsonb_build_object('staff_id', t.staff_id, 'name', t.name, 'draft', t.draft, 'skipped_why', t.why) order by t.draft, t.name)
                                              from (select x.staff_id, false as draft, app.staff_display_name(x.staff_id) as name, null::text as why from field_shift_plans x where x.slot_id = s.id and x.cancelled_at is null
                                                    union all
                                                    select d.staff_id, true, app.staff_display_name(d.staff_id), d.skipped_why from field_shift_plan_drafts d where d.slot_id = s.id) t), '[]'::jsonb),
                        'jobs', (select count(*) from field_jobs j where j.shift_slot_id = s.id and j.status in ('scheduled', 'acknowledged', 'in_progress'))) order by s.starts_at, s.id)
                        from field_shift_slots s where s.cancelled_at is null and s.starts_at >= v_a and s.starts_at < v_z), '[]'::jsonb),
    'no_shift', coalesce((select jsonb_agg(j.id order by j.scheduled_at)
                        from field_jobs j
                       where j.scheduled_at >= v_a and j.scheduled_at < v_z and j.kind in ('handover', 'delivery', 'return_check_in', 'pickup_from_renter')
                         and j.status in ('scheduled', 'acknowledged', 'in_progress')
                         and not exists (select 1 from field_shift_slots s where s.cancelled_at is null and s.starts_at >= v_a and s.starts_at < v_z
                                            and app.local_date(s.starts_at) = app.local_date(j.scheduled_at))), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(jsonb_build_object('id', sp.user_id, 'name', app.staff_display_name(sp.user_id)) order by app.staff_display_name(sp.user_id))
                        from staff_profiles sp where app.is_field_person(sp.user_id) and not app.staff_is_test(sp.user_id)
                         and not exists (select 1 from staff_resignations r where r.user_id = sp.user_id and r.status = 'pending')), '[]'::jsonb));
end $$;
revoke all on function app.shift_plan_read(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.shift_plan_read(uuid, jsonb) to service_role;

-- admin_do shift_plan_add {starts_at, ends_at, capacity, note, week_start}: a draft slot
create function app.shift_plan_add(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_start timestamptz := nullif(p ->> 'starts_at', '')::timestamptz;
  v_end timestamptz := nullif(p ->> 'ends_at', '')::timestamptz;
  v_cap integer := coalesce(nullif(p ->> 'capacity', '')::integer, 1);
  v_id uuid;
begin
  perform app.shift_plan_assert(p_by);
  if v_start is null or v_end is null then raise exception 'Choose the day, the start and the end' using errcode = '22023'; end if;
  if v_end <= v_start then raise exception 'The shift must end after it starts' using errcode = '23514'; end if;
  if v_end - v_start > interval '16 hours' then raise exception 'A shift is at most 16 hours' using errcode = '23514'; end if;
  if v_cap not between 1 and 50 then raise exception 'How many people: 1 to 50' using errcode = '23514'; end if;
  if nullif(p ->> 'week_start', '') is not null and app.shift_plan_monday(app.local_date(v_start)) <> app.shift_plan_week_of(p) then
    raise exception 'That day is not in the week you are planning' using errcode = '23514';
  end if;
  insert into field_shift_slots (starts_at, ends_at, capacity, note, created_by, published_at)
    values (v_start, v_end, v_cap, nullif(btrim(p ->> 'note'), ''), p_by, null) returning id into v_id;
  return jsonb_build_object('id', v_id);
end $$;
revoke all on function app.shift_plan_add(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.shift_plan_add(uuid, jsonb) to service_role;

-- admin_do shift_plan_assign {slot_id, staff_id}: the person is staged; they see nothing until Publish
create function app.shift_plan_assign(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s field_shift_slots;
  v_staff uuid := nullif(p ->> 'staff_id', '')::uuid;
  v_name text;
begin
  perform app.shift_plan_assert(p_by);
  select * into s from field_shift_slots where id = nullif(p ->> 'slot_id', '')::uuid for update;
  if s.id is null or s.cancelled_at is not null then raise exception 'That shift is not there any more' using errcode = 'P0002'; end if;
  if s.ends_at <= now() then raise exception 'That shift is already over' using errcode = '23514'; end if;
  if v_staff is null or not app.is_field_person(v_staff) then raise exception 'A shift is taken by active field staff' using errcode = '23514'; end if;
  v_name := app.staff_display_name(v_staff);
  if exists (select 1 from staff_resignations r where r.user_id = v_staff and r.status = 'pending') then
    raise exception '% has resigned: no new shift', v_name using errcode = '23514';
  end if;
  if app.academy_locked(v_staff) then raise exception '% has not passed the academy yet, so cannot take shifts', v_name using errcode = '23514'; end if;
  if exists (select 1 from field_shift_plans x where x.slot_id = s.id and x.staff_id = v_staff and x.cancelled_at is null)
     or exists (select 1 from field_shift_plan_drafts d where d.slot_id = s.id and d.staff_id = v_staff) then
    raise exception '% is already on this shift', v_name using errcode = '23505';
  end if;
  if (select count(*) from field_shift_plans x where x.slot_id = s.id and x.cancelled_at is null) + (select count(*) from field_shift_plan_drafts d where d.slot_id = s.id) >= s.capacity then
    raise exception 'This shift is full' using errcode = '23514';
  end if;
  if exists (select 1 from field_shift_plans x where x.staff_id = v_staff and x.cancelled_at is null and x.starts_at < s.ends_at and s.starts_at < x.ends_at)
     or exists (select 1 from field_shift_plan_drafts d join field_shift_slots o on o.id = d.slot_id where d.staff_id = v_staff and o.cancelled_at is null and o.starts_at < s.ends_at and s.starts_at < o.ends_at) then
    raise exception '% is already on another shift at that time', v_name using errcode = '23514';
  end if;
  insert into field_shift_plan_drafts (slot_id, staff_id, created_by) values (s.id, v_staff, p_by);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function app.shift_plan_assign(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.shift_plan_assign(uuid, jsonb) to service_role;

-- admin_do shift_plan_unassign {slot_id, staff_id}: takes a staged person off, or cancels their published shift
create function app.shift_plan_unassign(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_slot uuid := nullif(p ->> 'slot_id', '')::uuid;
  v_staff uuid := nullif(p ->> 'staff_id', '')::uuid;
  v_plan uuid;
begin
  perform app.shift_plan_assert(p_by);
  delete from field_shift_plan_drafts where slot_id = v_slot and staff_id = v_staff;
  if found then return jsonb_build_object('ok', true, 'was', 'draft'); end if;
  select id into v_plan from field_shift_plans where slot_id = v_slot and staff_id = v_staff and cancelled_at is null;
  if v_plan is null then raise exception 'That person is not on this shift' using errcode = 'P0002'; end if;
  perform app.field_shift_plan_cancel(p_by, jsonb_build_object('id', v_plan));
  return jsonb_build_object('ok', true, 'was', 'published');
end $$;
revoke all on function app.shift_plan_unassign(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.shift_plan_unassign(uuid, jsonb) to service_role;

-- admin_do shift_plan_publish {week_start}: the week's draft slots go live, the staged people are booked, each person with a
-- new shift gets ONE notice listing their shifts of the week. A second Publish notifies only people with a new shift.
-- It books through field_shift_book_pre5850: the Admin or Fleet books the people, so the 5850 guard against booking oneself
-- does not apply (a publisher who is on the plan is booked too). A person the booking refuses (no longer field staff, a full
-- or overlapping shift, after their last day) stays staged with the reason, listed in "skipped"; any other error stops Publish.
create function app.shift_plan_publish(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_week date;
  v_a timestamptz;
  v_z timestamptz;
  r record;
  l text;
  v_new jsonb := '{}'::jsonb;
  n_slots integer;
  n_booked integer := 0;
  n_notice integer := 0;
  v_skipped jsonb := '[]'::jsonb;
begin
  perform app.shift_plan_assert(p_by);
  v_week := app.shift_plan_week_of(p);
  v_a := v_week::timestamp at time zone 'America/Toronto';
  v_z := (v_week + 7)::timestamp at time zone 'America/Toronto';
  with u as (update field_shift_slots set published_at = now() where published_at is null and cancelled_at is null and starts_at >= v_a and starts_at < v_z returning id)
  select count(*) into n_slots from u;
  for r in select d.id, d.slot_id, d.staff_id from field_shift_plan_drafts d join field_shift_slots s on s.id = d.slot_id
            where s.cancelled_at is null and s.published_at is not null and s.starts_at >= v_a and s.starts_at < v_z order by s.starts_at, d.created_at loop
    begin
      perform app.field_shift_book_pre5850(r.staff_id, r.slot_id, p_by);
      v_new := v_new || jsonb_build_object(r.staff_id::text, true);
      n_booked := n_booked + 1;
      delete from field_shift_plan_drafts where id = r.id;
    exception when check_violation or unique_violation or no_data_found then
      update field_shift_plan_drafts set skipped_why = sqlerrm, skipped_at = now() where id = r.id;
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('slot_id', r.slot_id, 'staff_id', r.staff_id, 'staff', app.staff_display_name(r.staff_id), 'why', sqlerrm));
    end;
  end loop;
  for r in select k::uuid as staff_id from jsonb_object_keys(v_new) k loop
    select string_agg(app.fx_shift_words(x.starts_at, x.ends_at), '; ' order by x.starts_at) into l
      from field_shift_plans x where x.staff_id = r.staff_id and x.cancelled_at is null and x.starts_at >= v_a and x.starts_at < v_z;
    continue when l is null;
    perform app.staff_alert('shift_plan_published', 'user', r.staff_id, 'week:' || v_week || ':' || md5(l), 'Your shifts for the week of ' || app.fmt_day(v_week),
      'You are on these shifts: ' || l || '. Open Shifts in your portal.',
      jsonb_build_object('assigned_to', r.staff_id, 'path_staff', '/staff/field/shifts', 'path_admin', '/admin/field-jobs/plan'));
    n_notice := n_notice + 1;
  end loop;
  return jsonb_build_object('week_start', v_week, 'published_slots', n_slots, 'booked', n_booked, 'notified', n_notice, 'skipped', v_skipped, 'state', app.shift_plan_state(v_week));
end $$;
revoke all on function app.shift_plan_publish(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.shift_plan_publish(uuid, jsonb) to service_role;

-- ================================================================ 4. the Admin call deck
alter function app.admin_call_slides(timestamptz) rename to admin_call_slides_pre5852;
create function app.admin_call_slides(p_at timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_week date := app.shift_plan_week(p_at);
  v_a timestamptz := v_week::timestamp at time zone 'America/Toronto';
  v_z timestamptz := (v_week + 7)::timestamp at time zone 'America/Toronto';
  v_jobs integer := (select count(*) from field_jobs j where j.scheduled_at >= v_a and j.scheduled_at < v_z and j.kind in ('handover', 'delivery', 'return_check_in', 'pickup_from_renter')
                       and j.status in ('scheduled', 'acknowledged', 'in_progress'));
  v_state jsonb := app.shift_plan_state(v_week);
  v_slide jsonb;
begin
  v_slide := jsonb_build_object('key', 'plan_week', 'title', 'Plan next week''s shifts', 'href', '/admin/field-jobs/plan', 'week_start', v_week,
    'points', jsonb_build_array(app.ac_point('Pickups and returns next week', v_jobs::text), app.ac_point('Shifts planned', (v_state ->> 'slots')),
                                app.ac_point('Waiting for Publish', ((v_state ->> 'drafts')::integer + (v_state ->> 'staged')::integer)::text)),
    'lines', jsonb_build_array('Open the planner: add the shifts, put people on them, then Publish. Staff see a shift only after Publish.'));
  return (select coalesce(jsonb_agg(case when x ->> 'key' = 'shifts' then v_slide else x end order by o), '[]'::jsonb)
            from jsonb_array_elements(app.admin_call_slides_pre5852(p_at)) with ordinality t(x, o));
end $$;
select pg_temp.copy_grants('app.admin_call_slides(timestamptz)'::regprocedure, 'app.admin_call_slides_pre5852(timestamptz)'::regprocedure);
revoke all on function app.admin_call_slides_pre5852(timestamptz) from public, anon, authenticated;
grant execute on function app.admin_call_slides_pre5852(timestamptz) to service_role;

-- the deck read: the step shows done from the live plan (is next week published now?)
alter function app.admin_call_view(uuid, jsonb) rename to admin_call_view_pre5852;
create function app.admin_call_view(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.admin_call_view_pre5852(p_by, p);
begin
  if v -> 'deck' is null or jsonb_typeof(v -> 'deck') <> 'object' then return v; end if;
  return jsonb_set(v, '{deck,slides}', coalesce((
    select jsonb_agg(case when x ->> 'key' = 'plan_week'
                          then x || jsonb_build_object('done', coalesce((app.shift_plan_state(app.shift_plan_week((v #>> '{deck,call_at}')::timestamptz)) ->> 'published')::boolean, false),
                                                       'week_start', app.shift_plan_week((v #>> '{deck,call_at}')::timestamptz))
                          else x end order by o)
      from jsonb_array_elements(v #> '{deck,slides}') with ordinality t(x, o)), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('app.admin_call_view(uuid, jsonb)'::regprocedure, 'app.admin_call_view_pre5852(uuid, jsonb)'::regprocedure);
revoke all on function app.admin_call_view_pre5852(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.admin_call_view_pre5852(uuid, jsonb) to service_role;

-- ================================================================ 5. the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5852;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  p_ jsonb := coalesce(p, '{}'::jsonb) - '_va';
begin
  if (p_call in ('admin_read', 'ops_read') and p_name = 'shift_plan')
     or (p_call in ('admin_do', 'ops_do') and p_name in ('shift_plan_add', 'shift_plan_assign', 'shift_plan_unassign', 'shift_plan_publish')) then
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'shift_plan' then app.shift_plan_read(p_user, p_) when 'shift_plan_add' then app.shift_plan_add(p_user, p_)
                       when 'shift_plan_assign' then app.shift_plan_assign(p_user, p_) when 'shift_plan_unassign' then app.shift_plan_unassign(p_user, p_)
                       else app.shift_plan_publish(p_user, p_) end;
  end if;
  return app.door_pre5852(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5852(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre5852(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre5852(uuid, text, text, text, jsonb) to service_role;

-- ================================================================ 6. no booking on a draft slot
select pg_temp.patch_fn('app.field_shift_book(uuid, uuid, uuid)'::regprocedure,
  $o$return app.field_shift_book_pre5850(p_staff, p_slot, p_by);$o$,
  $n$if exists (select 1 from field_shift_slots s where s.id = p_slot and s.published_at is null) then
    raise exception 'That shift is not published yet' using errcode = '23514';
  end if;
  return app.field_shift_book_pre5850(p_staff, p_slot, p_by);$n$);

-- ================================================================ 7. calendar feeds: no draft slot outside the planners
-- The "all" feed (Admins and Fleet only, shift_feed_scopes) shows a draft slot only while its owner plans shifts; the
-- "mine" feed reads shift plans, which exist only after Publish, and reads published slots only.
select pg_temp.patch_fn('app.shift_feed_ics(text, timestamptz)'::regprocedure,
  $$where f.scope = 'all' and s.cancelled_at is null and s.ends_at >= v_from$$,
  $$where f.scope = 'all' and s.cancelled_at is null and (s.published_at is not null or app.user_runs_fleet(f.user_id)) and s.ends_at >= v_from$$);
select pg_temp.patch_fn('app.shift_feed_ics(text, timestamptz)'::regprocedure,
  $$where f.scope = 'mine' and pl.staff_id = f.user_id and pl.cancelled_at is null and s.cancelled_at is null$$,
  $$where f.scope = 'mine' and pl.staff_id = f.user_id and pl.cancelled_at is null and s.cancelled_at is null and s.published_at is not null$$);
