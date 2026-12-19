-- 7323 (REQ-1224 follow-up, Dec 19 live check): after 7305 went live, the CC-10918 return job (Dec 20, 8 pm Toronto) stayed
-- with nobody. It sits on a shift that somebody works, so neither the routing of 5173 (it moves only jobs on dead or empty
-- shifts) nor 7305 (only jobs on no shift or an empty one) touched it: a person added to a shift after its jobs came gets
-- none of them, and nobody is told. Now, in the next 48 hours, an open job with nobody on a worked shift goes to the least
-- busy person on that shift (app.fx_slot_pick), and one on no shift or an empty shift goes to a field person directly (7305).
-- The person gets the job notice. SCHEMA_MARKER 7323.
create or replace function app.field_route_run(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_out text := app.field_route_run_pre7305(p_now);
  j record;
  v_to uuid;
  v_keep boolean;
  n integer := 0;
begin
  if (app.settings()).field_jobs_auto_assign <> 'least_busy' then return v_out; end if;
  for j in select f.id, f.shift_slot_id from field_jobs f
            where f.status in ('scheduled', 'acknowledged') and f.assigned_to is null
              and f.scheduled_at > p_now - interval '2 hours' and f.scheduled_at <= p_now + interval '48 hours'
              and (f.booking_id is null or exists (select 1 from bookings b where b.id = f.booking_id and b.status in ('confirmed', 'on_rent')))
            order by f.scheduled_at, f.id loop
    v_to := case when j.shift_slot_id is not null and app.fx_slot_live(j.shift_slot_id, p_now) then app.fx_slot_pick(j.shift_slot_id, j.id) end;
    v_keep := v_to is not null;
    v_to := coalesce(v_to, app.fx_direct_pick(j.id));
    continue when v_to is null;
    if v_keep then
      update field_jobs set assigned_to = v_to, status = 'scheduled', acknowledged_at = null where id = j.id and assigned_to is null;
    else
      update field_jobs set assigned_to = v_to, shift_slot_id = null, shift_pinned = true, status = 'scheduled', acknowledged_at = null
       where id = j.id and assigned_to is null;
    end if;
    n := n + 1;
  end loop;
  return v_out || format(', %s given to a field person (no one on them in the next 48 hours)', n);
end $$;
