-- 7305 (REQ-1224, Abbas Dec 19: "the fleet is definitely not working because my field staff have not been getting notified of
-- tasks."). Found Dec 19 (Admin connector): shifts are planned by hand (REQ-483) and no week was planned, so the hourly routing
-- (5173 app.field_route_run) found no shift anybody works for 31 open jobs and left them with nobody. A field person is told
-- of a job only when it is given to them (0020 staff_field_job_assigned: push, text, email), so nobody in the field heard of
-- them; only Fleet got one To do. Now, after the routing, an open job that still has nobody and starts within the next 48
-- hours goes straight to the least busy field person who may work (app.is_field_person: active, signed, past onboarding; not
-- academy-locked), without a shift, which tells them at once. A job given to a person without a shift is never moved by the
-- routing (5173), so Fleet can still give it to someone else; if they do not acknowledge it, Fleet's existing alert stands.
-- Field routing off (Program settings, Who gets an automatic job: none) switches this off too. Shifts are not made or offered
-- (REQ-483 stands): only the job goes to a person.
-- SCHEMA_MARKER 7305.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- the least busy field person who may work now (the open jobs of the next 7 days), or nobody
create function app.fx_direct_pick(p_job uuid) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  select u.id from users u join user_roles r on r.user_id = u.id and r.role = 'field'
   where app.is_field_person(u.id) and not app.academy_locked(u.id)
   order by (select count(*) from field_jobs j where j.assigned_to = u.id and j.status not in ('cancelled', 'done') and j.id is distinct from p_job
               and j.scheduled_at between now() - interval '1 day' and now() + interval '7 days'),
            u.full_name, u.id
   limit 1
$$;
revoke all on function app.fx_direct_pick(uuid) from public, anon, authenticated;
grant execute on function app.fx_direct_pick(uuid) to service_role;

alter function app.field_route_run(timestamptz) rename to field_route_run_pre7305;
create function app.field_route_run(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_out text := app.field_route_run_pre7305(p_now);
  j record;
  v_to uuid;
  n integer := 0;
begin
  if (app.settings()).field_jobs_auto_assign <> 'least_busy' then return v_out; end if;
  for j in select f.id from field_jobs f
            where f.status in ('scheduled', 'acknowledged') and f.assigned_to is null
              and f.scheduled_at > p_now - interval '2 hours' and f.scheduled_at <= p_now + interval '48 hours'
              and (f.booking_id is null or exists (select 1 from bookings b where b.id = f.booking_id and b.status in ('confirmed', 'on_rent')))
              and (f.shift_slot_id is null or not exists (select 1 from app.fx_slot_people(f.shift_slot_id)))
            order by f.scheduled_at, f.id loop
    v_to := app.fx_direct_pick(j.id);
    exit when v_to is null;
    update field_jobs set assigned_to = v_to, shift_slot_id = null, shift_pinned = true, status = 'scheduled', acknowledged_at = null
     where id = j.id and assigned_to is null;
    n := n + 1;
  end loop;
  return v_out || format(', %s given to a field person directly (no shift in the next 48 hours)', n);
end $$;
select pg_temp.copy_grants('app.field_route_run(timestamptz)'::regprocedure, 'app.field_route_run_pre7305(timestamptz)'::regprocedure);
comment on function app.field_route_run(timestamptz) is 'Field routing (5173), then (7305, REQ-1224) every open job still with nobody that starts within 48 hours goes to the least busy field person who may work, without a shift, so they are told.';
