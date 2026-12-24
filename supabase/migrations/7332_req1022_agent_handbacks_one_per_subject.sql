-- 7332 (REQ-1022 and REQ-1217, Dec 20 live audit): the open To do pile was 790, over REQ-1022's limit of 400, and 275 of them
-- were agent hand-backs made in the last 3 days. The sweep queues a conversation again each time the customer writes, and each
-- hand-back of it opened a new To do, so one chat could leave five. Now:
--   1. A hand-back (or failure) of a conversation, a daily round or an owner WhatsApp adds the agent's note to the open hand-back
--      To do of the same subject (same role and source, the same conversation for an inbox item) and opens nothing new.
--   2. Agent hand-back and failure To dos close themselves after 2 days (REQ-1091 'expires'): each one also went to the owners
--      on WhatsApp, and the sweep queues the conversation or To do again while it is still waiting.
--   3. Once now: the open hand-backs of the same subject are folded into the newest one, and the sweep runs.
-- No applied migration is edited: app.agent_op_pre7293 is patched from its live text (7309). SCHEMA_MARKER 7332.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7332: the text to change was not found in %', p_sig; end if;
  execute replace(d, p_old, p_new);
end $$;

-- the subject of an agent item: one conversation (inbox refs are convo@time), one round, one To do
create function app.agent_subject(p_source text, p_ref text) returns text
language sql immutable as $$ select p_source || ':' || split_part(coalesce(p_ref, ''), '@', 1) $$;

-- the agent's note on the open hand-back To do of the same subject; null when there is none
create function app.agent_note_handback(p_esc uuid, p_note text) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  e agent_escalations;
  v_label text;
  v_id uuid;
begin
  select * into e from agent_escalations where id = p_esc;
  if e.id is null or e.source = 'todo' or coalesce(e.source_ref, '') = '' then return null; end if;
  select label into v_label from agent_roles where role = e.role;
  select t.id into v_id from tasks t join agent_escalations x on x.id = t.related_id
   where t.task_type in ('agent_handback', 'agent_failed') and t.related_table = 'agent_escalations'
     and t.status in ('open', 'in_progress', 'waiting') and x.id <> e.id and x.role = e.role
     and app.agent_subject(x.source, x.source_ref) = app.agent_subject(e.source, e.source_ref)
   order by t.created_at desc limit 1;
  if v_id is null then return null; end if;
  update tasks set detail = left(format('%s (%s agent, %s): %s', e.number, v_label,
                                   to_char(now() at time zone 'America/Toronto', 'Mon FMDD FMHH12:MI a.m.'), p_note)
                                 || coalesce(E'\n\n' || detail, ''), 6000),
                   updated_at = now()
   where id = v_id;
  return v_id;
end $$;
revoke all on function app.agent_note_handback(uuid, text) from public, anon, authenticated;
grant execute on function app.agent_note_handback(uuid, text) to service_role;

select pg_temp.patch_fn('app.agent_op_pre7293(text, text, jsonb, text)'::regprocedure,
  $o$  if a ->> 'result' in ('hand_back', 'failed') and v_task is null then$o$,
  $n$  if a ->> 'result' in ('hand_back', 'failed') and v_task is null then
    v_task := app.agent_note_handback(e.id, v_out);
  end if;
  if a ->> 'result' in ('hand_back', 'failed') and v_task is null then$n$);

-- 2. hand-backs expire after 2 days
alter function app.todo_expires_after(text) rename to todo_expires_after_pre7332;
create function app.todo_expires_after(p_type text) returns interval
language sql stable set search_path = public, app, pg_temp as $$
  select case when p_type in ('agent_handback', 'agent_failed') then interval '2 days' else app.todo_expires_after_pre7332(p_type) end
$$;
revoke all on function app.todo_expires_after_pre7332(text) from public, anon, authenticated;
grant execute on function app.todo_expires_after_pre7332(text) to service_role;
revoke all on function app.todo_expires_after(text) from public, anon, authenticated;
grant execute on function app.todo_expires_after(text) to service_role;
update task_rules set auto_close = 'expires' where task_type in ('agent_handback', 'agent_failed') and auto_close is distinct from 'expires';

-- 3. once now: fold the open hand-backs of one subject into the newest, the older ones cancelled with their note kept there
create function app.agent_handback_fold() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  x record;
  n integer := 0;
begin
  for x in select t.id, t.detail, e.id as esc_id,
                  first_value(t.id) over (partition by e.role, app.agent_subject(e.source, e.source_ref) order by t.created_at desc) as keep_id
             from tasks t join agent_escalations e on e.id = t.related_id
            where t.task_type in ('agent_handback', 'agent_failed') and t.related_table = 'agent_escalations'
              and t.status in ('open', 'in_progress', 'waiting') and e.source <> 'todo' and coalesce(e.source_ref, '') <> ''
            order by t.created_at loop
    continue when x.id = x.keep_id;
    update tasks set detail = left(coalesce(detail, '') || E'\n\n' || coalesce(x.detail, ''), 6000), updated_at = now() where id = x.keep_id;
    update agent_escalations set task_id = x.keep_id where id = x.esc_id;
    update tasks set status = 'cancelled', completion_note = 'Folded into the newer hand-back of the same conversation (7332)', updated_at = now()
     where id = x.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function app.agent_handback_fold() from public, anon, authenticated;
grant execute on function app.agent_handback_fold() to service_role;
select app.agent_handback_fold();
