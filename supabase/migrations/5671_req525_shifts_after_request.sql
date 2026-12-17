-- 5671 (REQ-525). No applied migration is edited.
--   A field person who resigns loses every shift and job after the DAY OF THE REQUEST (5020 freed from the day after the last
--   day). The shift slot stays: it shows on the Admin's plan with nobody on it. Admins get one To do listing the freed shifts.
--   The same happens when an Admin ends access early (app.staff_access_end), for every shift still to come.
--   Nobody puts a person with a pending resignation on a shift or job after the request day.
--   Anyone already resigned or ended keeps no future shift (done here once).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5671: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- one To do for the Admins: the shifts that went back to the plan
create function app.staff_shifts_freed_notice(p_user uuid, p_why text, p_shifts jsonb) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_list text;
begin
  if p_shifts is null or jsonb_array_length(p_shifts) = 0 then return; end if;
  select string_agg(app.fmt_day(((x ->> 's')::timestamptz at time zone 'America/Toronto')::date), ', ' order by x ->> 's') into v_list from jsonb_array_elements(p_shifts) x;
  perform app.raise_task(p_type => 'staff_shifts_freed', p_title => format('%s shift%s of %s back on the plan with nobody on %s', jsonb_array_length(p_shifts),
           case when jsonb_array_length(p_shifts) = 1 then '' else 's' end, app.staff_resign_name(p_user), case when jsonb_array_length(p_shifts) = 1 then 'it' else 'them' end),
    p_detail => format('%s. Freed shifts: %s. Put someone else on them in the Sunday shift plan.', p_why, v_list), p_queue => 'admin', p_priority => 'high',
    p_dedupe => 'staff_shifts_freed:' || p_user || ':' || app.today());
end $$;
revoke all on function app.staff_shifts_freed_notice(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function app.staff_shifts_freed_notice(uuid, text, jsonb) to service_role;

-- a resignation: from the day after the day it was given
create or replace function app.staff_resign_release(p_id uuid, p_by uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r staff_resignations;
  v_cut timestamptz;
  n_jobs integer;
  n_plans integer;
  n_offers integer;
  v_freed jsonb;
begin
  select * into r from staff_resignations where id = p_id;
  -- from the start of the day after the request, Toronto time (REQ-525)
  v_cut := ((r.resigned_on + 1)::timestamp at time zone 'America/Toronto');
  update field_jobs set assigned_to = null, status = case when status = 'acknowledged' then 'scheduled' else status end, acknowledged_at = null
   where assigned_to = r.user_id and status in ('scheduled', 'acknowledged') and scheduled_at >= v_cut;
  get diagnostics n_jobs = row_count;
  with x as (update field_shift_plans set cancelled_at = now(), cancelled_by = p_by, cancel_reason = left('Resigned: shifts after ' || app.fmt_day(r.resigned_on), 300)
   where staff_id = r.user_id and cancelled_at is null and starts_at >= v_cut returning starts_at)
  select coalesce(jsonb_agg(jsonb_build_object('s', starts_at)), '[]'::jsonb) into v_freed from x;
  n_plans := jsonb_array_length(v_freed);
  update field_shift_offers set status = 'withdrawn' where from_staff = r.user_id and status = 'open' and starts_at >= v_cut;
  get diagnostics n_offers = row_count;
  update staff_resignations set released = jsonb_build_object('jobs', coalesce((released ->> 'jobs')::int, 0) + n_jobs, 'shifts', coalesce((released ->> 'shifts')::int, 0) + n_plans,
    'offers', coalesce((released ->> 'offers')::int, 0) + n_offers) where id = p_id;
  perform app.staff_shifts_freed_notice(r.user_id, 'They resigned', v_freed);
  return jsonb_build_object('jobs', n_jobs, 'shifts', n_plans, 'offers', n_offers);
end $$;

-- the guards: no new shift or job after the request day
select pg_temp.patch_fn('app.field_shift_book(uuid, uuid, uuid)'::regprocedure, 'r.last_day + 1', 'r.resigned_on + 1');
select pg_temp.patch_fn('app.field_shift_book(uuid, uuid, uuid)'::regprocedure,
  $o$'That shift is after % last day', case when p_staff = p_by then 'your' else 'their' end$o$, $n$'That shift is after the day of the resignation'$n$);
select pg_temp.patch_fn('app.assign_field_job(uuid, uuid, uuid)'::regprocedure, 'r.last_day + 1', 'r.resigned_on + 1');
select pg_temp.patch_fn('app.assign_field_job(uuid, uuid, uuid)'::regprocedure, 'That job is after their last day (they resigned)', 'That job is after the day they resigned');

-- End access early: every shift and job still to come goes back
alter function app.staff_access_end(uuid, date) rename to staff_access_end_pre5671;
create function app.staff_access_end(p_user uuid, p_on date default null) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_freed jsonb;
begin
  perform app.staff_access_end_pre5671(p_user, p_on);
  update field_jobs set assigned_to = null, status = case when status = 'acknowledged' then 'scheduled' else status end, acknowledged_at = null
   where assigned_to = p_user and status in ('scheduled', 'acknowledged') and scheduled_at >= now();
  with x as (update field_shift_plans set cancelled_at = now(), cancelled_by = p_user, cancel_reason = 'Access ended'
   where staff_id = p_user and cancelled_at is null and starts_at >= now() returning starts_at)
  select coalesce(jsonb_agg(jsonb_build_object('s', starts_at)), '[]'::jsonb) into v_freed from x;
  update field_shift_offers set status = 'withdrawn' where from_staff = p_user and status = 'open' and starts_at >= now();
  perform app.staff_shifts_freed_notice(p_user, 'Their access ended', v_freed);
end $$;
revoke all on function app.staff_access_end(uuid, date) from public, anon, authenticated;
grant execute on function app.staff_access_end(uuid, date) to service_role;
revoke all on function app.staff_access_end_pre5671(uuid, date) from public, anon, authenticated;
grant execute on function app.staff_access_end_pre5671(uuid, date) to service_role;
grant execute on function app.staff_shifts_freed_notice(uuid, text, jsonb) to service_role;

-- the live data: anyone already resigned or ended keeps no future shift
update field_shift_plans p set cancelled_at = now(), cancelled_by = p.staff_id, cancel_reason = 'Resigned or ended: no future shifts'
 where p.cancelled_at is null and p.starts_at >= now()
   and exists (select 1 from staff_profiles sp where sp.user_id = p.staff_id and not sp.is_active);
update field_shift_plans p set cancelled_at = now(), cancelled_by = p.staff_id, cancel_reason = 'Resigned: shifts after ' || app.fmt_day(r.resigned_on)
  from staff_resignations r
 where r.user_id = p.staff_id and r.status = 'pending' and p.cancelled_at is null and p.starts_at >= ((r.resigned_on + 1)::timestamp at time zone 'America/Toronto');
