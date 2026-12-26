-- 7754 (REQ-1370, REQ-1387): photos and answers of a handover that arrive in the same moment. Neither found a condition report
-- yet, both made one, and the second was refused ("it would repeat something that already exists"): the photo was lost.
-- Seen in the browser tests on Dec 25. The one that finds no report now takes a lock and looks again.
do $$
declare
  f regprocedure := 'app.save_condition_report_pre3190(uuid, text, uuid, jsonb, uuid, uuid)';
  v_old text := '  if c.id is not null and c.completed_at is not null then
    raise exception ''This Condition Report is signed';
  v_def text := pg_get_functiondef(f);
begin
  if position(v_old in v_def) = 0 then raise exception '7754: save_condition_report_pre3190 changed, look again'; end if;
  execute replace(v_def, v_old, '  if c.id is null then
    perform pg_advisory_xact_lock(hashtextextended(''condition_report:'' || coalesce(p_booking, v_vehicle) || '':'' || p_kind, 0));
    select * into c from condition_reports r
     where r.kind = p_kind and r.vehicle_id = v_vehicle and r.booking_id is not distinct from p_booking
       and (p_kind in (''pickup'', ''return'') or r.completed_at is null)
     order by r.created_at desc limit 1;
  end if;
' || v_old);
end $$;
