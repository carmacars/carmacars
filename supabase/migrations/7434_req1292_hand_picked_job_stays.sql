-- 7434 (REQ-1292, Dec 23): the hourly field routing (field_route_run_pre7305, 5173) puts a job whose shift has ended on the next
-- live shift, and the shift trigger then gives it to a person on that shift, even when Fleet or an Admin chose the person by hand.
-- An evening handover given by hand could so move to someone else once the day shift was over. field_jobs.hand_picked now names the
-- person who was chosen by hand (or took the job in the app): while they hold the job and may work, the routing leaves it with them.
-- shift_pinned does not say that: it is also set when Fleet picks only a shift, and by the automatic pick (7305). A cancelled shift
-- still clears the person (fx_slot_jobs_after), and a job nobody chose by hand still carries over.
alter table field_jobs add column hand_picked uuid;
comment on column field_jobs.hand_picked is 'The person Fleet or an Admin chose by hand, or who took the job in the app (REQ-1292). It counts only while assigned_to is the same person.';

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7434: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.field_route_run_pre7305(timestamptz)'::regprocedure,
  'or (f.shift_slot_id is not null and not app.fx_slot_live(f.shift_slot_id, p_now))',
  'or (f.shift_slot_id is not null and not app.fx_slot_live(f.shift_slot_id, p_now)
                       and not (f.assigned_to is not null and f.hand_picked is not distinct from f.assigned_to
                                and app.is_field_person(f.assigned_to) and not app.academy_locked(f.assigned_to)))');
select pg_temp.patch_fn('app.assign_field_job_pre5020(uuid, uuid, uuid)'::regprocedure,
  'update field_jobs set shift_pinned = true where id = p_job;',
  'update field_jobs set shift_pinned = true, hand_picked = p_assignee where id = p_job;');
select pg_temp.patch_fn('app.assign_field_job_pre5020(uuid, uuid, uuid)'::regprocedure,
  'set assigned_to = p_assignee, shift_slot_id = v_slot,', 'set assigned_to = p_assignee, hand_picked = p_assignee, shift_slot_id = v_slot,');
select pg_temp.patch_fn('app.fx_job_take(uuid, jsonb)'::regprocedure,
  'update field_jobs set assigned_to = p_user,', 'update field_jobs set assigned_to = p_user, hand_picked = p_user,');
select pg_temp.patch_fn('app.create_field_job(text, uuid, timestamptz, uuid, uuid, uuid, text, text)'::regprocedure,
  'insert into field_jobs (kind, booking_id, vehicle_id, assigned_to,', 'insert into field_jobs (kind, booking_id, vehicle_id, hand_picked, assigned_to,');
select pg_temp.patch_fn('app.create_field_job(text, uuid, timestamptz, uuid, uuid, uuid, text, text)'::regprocedure,
  'values (p_kind, p_booking, p_vehicle, p_assigned_to,', 'values (p_kind, p_booking, p_vehicle, p_assigned_to, p_assigned_to,');

-- the open jobs given by hand before this: assign_field_job writes who gave it (dispatched_by) and pins it
update field_jobs set hand_picked = assigned_to
 where status in ('scheduled', 'acknowledged') and assigned_to is not null and dispatched_by is not null and shift_pinned;
