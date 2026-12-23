-- 7434 (REQ-1292, Dec 23): the hourly field routing (field_route_run_pre7305, 5173) puts a job whose shift has ended on the next
-- live shift, and the shift trigger then gives it to a person on that shift, even when Fleet or an Admin chose the person by hand
-- (shift_pinned). An evening handover given by hand could so move to someone else once the day shift was over. A job given to a
-- person by hand now stays with them while they may work; a cancelled shift clears the person itself (fx_slot_jobs_after), and a job
-- nobody chose by hand still carries over.
do $$
declare
  d text := pg_get_functiondef('app.field_route_run_pre7305(timestamptz)'::regprocedure);
  v_old constant text := 'or (f.shift_slot_id is not null and not app.fx_slot_live(f.shift_slot_id, p_now))';
begin
  if position(v_old in d) = 0 then raise exception '7434: the text to change was not found'; end if;
  execute replace(d, v_old, $x$or (f.shift_slot_id is not null and not app.fx_slot_live(f.shift_slot_id, p_now)
                       and not (coalesce(f.shift_pinned, false) and f.assigned_to is not null
                                and app.is_field_person(f.assigned_to) and not app.academy_locked(f.assigned_to)))$x$);
end $$;
