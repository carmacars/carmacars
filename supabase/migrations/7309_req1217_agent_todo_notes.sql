-- 7309 (REQ-1217 follow-up, Dec 19 audit of the live agents): two gaps in the sweep of 7293.
--   1. An agent that took an open To do and handed it back opened a second To do (agent_handback) while the first stayed
--      open, so the queues doubled (Fleet: 20 hand-backs beside the 10 To dos they came from). Now a hand-back of a To do
--      item adds the agent's note to that To do and opens nothing new; a failure, and a hand-back of any other item, still
--      opens its own To do. When the To do is no longer open the hand-back opens its own To do as before.
--   2. The sweep told the agent to "find it with list_todos", and agents read pages without finding it. The item now names
--      the To do id, which complete_todo takes.
-- No applied migration is edited: app.agent_op_pre7293 and app.agent_sweep are patched from their live text. SCHEMA_MARKER 7309.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7309: the text to change was not found in %', p_sig; end if;
  execute replace(d, p_old, p_new);
end $$;

-- the agent's note on the open To do it came from; null when that To do is not open any more
create function app.agent_note_todo(p_ref text, p_number text, p_label text, p_note text) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_id uuid;
begin
  update tasks set detail = left(coalesce(detail || E'\n\n', '') || format('%s (%s agent, %s): %s', p_number, p_label,
                                   to_char(now() at time zone 'America/Toronto', 'Mon FMDD FMHH12:MI a.m.'), p_note), 6000)
   where id = case when p_ref ~* '^[0-9a-f-]{36}$' then p_ref::uuid end and status in ('open', 'in_progress', 'waiting')
  returning id into v_id;
  return v_id;
end $$;
revoke all on function app.agent_note_todo(text, text, text, text) from public, anon, authenticated;
grant execute on function app.agent_note_todo(text, text, text, text) to service_role;

select pg_temp.patch_fn('app.agent_op_pre7293(text, text, jsonb, text)'::regprocedure,
  $o$  if a ->> 'result' in ('hand_back', 'failed') then
    v_task := app.raise_task($o$,
  $n$  if a ->> 'result' = 'hand_back' and e.source = 'todo' then
    v_task := app.agent_note_todo(e.source_ref, e.number, r.label, v_out);
  end if;
  if a ->> 'result' in ('hand_back', 'failed') and v_task is null then
    v_task := app.raise_task($n$);

select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$(find it with list_todos, queue %s; read every record it names)$o$,
  $n$(To do id %s in the %s queue: complete_todo takes this id; read every record it names)$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$''), x.queue), 4000),$o$,
  $n$''), x.id::text, x.queue), 4000),$n$);
