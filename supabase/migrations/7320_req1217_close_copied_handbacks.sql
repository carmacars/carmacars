-- 7320 (REQ-1217 follow-up, Dec 19 live audit: 161 of the newest 200 open To dos were agent hand-backs that copy an open
-- To do, so REQ-1022's limit of 400 open To dos failed). 7309 stops new copies. This closes the ones already made: each open
-- agent_handback To do whose agent item came from a To do that is still open puts its note on that To do (app.agent_note_todo,
-- 7309), the agent item points at that To do, and the copy is cancelled. A hand-back of anything else, and one whose To do
-- was closed, stays open. Runs once now; the function stays for a rerun by the server.
-- SCHEMA_MARKER 7320.
create function app.agent_handback_dedupe() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  x record;
  v_to uuid;
  n integer := 0;
begin
  for x in select t.id as copy_id, e.id as esc_id, e.source_ref, e.number, e.outcome, r.label
             from tasks t join agent_escalations e on e.id = t.related_id join agent_roles r on r.role = e.role
            where t.task_type = 'agent_handback' and t.related_table = 'agent_escalations'
              and t.status in ('open', 'in_progress', 'waiting') and e.source = 'todo'
            order by t.created_at loop
    v_to := app.agent_note_todo(x.source_ref, x.number, x.label, coalesce(x.outcome, 'Handed back.'));
    continue when v_to is null;
    update agent_escalations set task_id = v_to where id = x.esc_id;
    update tasks set status = 'cancelled', updated_at = now() where id = x.copy_id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function app.agent_handback_dedupe() from public, anon, authenticated;
grant execute on function app.agent_handback_dedupe() to service_role;
select app.agent_handback_dedupe();
