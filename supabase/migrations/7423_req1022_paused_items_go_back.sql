-- 7423 (REQ-1022, REQ-1217, Dec 23 live count: 733 open To dos). 36 of them carry only "Agents are paused": on Dec 22 the agents
-- stopped at the credit limit and handed every waiting item to a person unread. When they started again the sweep skipped those
-- items (each wait and each To do is queued once, whatever its outcome), so 23 customer conversations were read by nobody, and
-- their hand-back closes by itself after 2 days. Now:
--   1. An item handed back only because the agents were paused counts as not run once an agent of that role has worked again:
--      the sweep queues it again while the person still waits or the To do is still open. During a pause nothing is queued twice.
--   2. Once now: the open hand-backs that say only that are closed (the sweep queues what still waits).
--   3. REQ-1217 (Dec 23: three website chats waited up to a day): an agent's answer in a live chat was refused as a whole while
--      texts were paused (7338), because the copy by text was refused. The answer now stays in the chat and the copy goes by
--      email when the text is refused or texts are paused (everyone's answers, not only an agent's).
--   4. The 12-hour hold of 7393 no longer holds a website chat or a lead that writes again: a new question gets an answer, up to
--      4 runs of one conversation in 24 hours. Renters, owners and unknown numbers keep the hold.
-- No applied migration is edited: app.agent_sweep (7293, 7309, 7393, 7401) and app.api_msg_reply_pre7333 (7293) are patched from their live text. SCHEMA_MARKER 7423.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7423: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- handed back unread in a pause that is over: an agent of the role finished real work after it
create function app.agent_paused_unread(p_role text, p_status text, p_outcome text, p_finished timestamptz) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select p_status = 'handed_back' and coalesce(p_outcome, '') like 'Agents are paused%'
     and exists (select 1 from agent_escalations w where w.role = p_role and w.finished_at > p_finished
                    and w.status in ('done', 'handed_back') and coalesce(w.outcome, '') not like 'Agents are paused%')
$$;
revoke all on function app.agent_paused_unread(text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function app.agent_paused_unread(text, text, text, timestamptz) to service_role;

select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$where e.source = 'inbox'
                         and (e.source_ref = $o$,
  $n$where e.source = 'inbox'
                         and not app.agent_paused_unread(e.role, e.status, e.outcome, e.finished_at)   -- 7423
                         and (e.source_ref = $n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$where e.source = 'todo' and e.source_ref = t.id::text)$o$,
  $n$where e.source = 'todo' and e.source_ref = t.id::text
                         and not app.agent_paused_unread(e.role, e.status, e.outcome, e.finished_at))   -- 7423$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$where e2.source = 'todo' and e2.finished_at > p_now - interval '14 days'$o$,
  $n$where e2.source = 'todo' and e2.finished_at > p_now - interval '14 days'
                                  and coalesce(e2.outcome, '') not like 'Agents are paused%'   -- 7423: never tried$n$);

-- the open hand-backs that hold no agent's work: only the pause note
create function app.agent_paused_close() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  update tasks t set status = 'cancelled', completed_at = now(), updated_at = now(),
         completion_note = 'No agent had read it: the agents were paused. It is queued for them again while it still waits (7423)'
    from agent_escalations e
   where e.id = t.related_id and t.related_table = 'agent_escalations' and t.task_type = 'agent_handback'
     and t.status = 'open' and t.assigned_to is null and e.source in ('inbox', 'todo')
     and app.agent_paused_unread(e.role, e.status, e.outcome, e.finished_at)
     and not exists (select 1 from agent_escalations o where o.task_id = t.id and coalesce(o.outcome, '') not like 'Agents are paused%');
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.agent_paused_close() from public, anon, authenticated;
grant execute on function app.agent_paused_close() to service_role;
select app.agent_paused_close();

-- 3. the chat answer never depends on the text
select pg_temp.patch_fn('app.api_msg_reply_pre7333(uuid, jsonb)'::regprocedure,
  $o$      if app.phone_e164(c.phone) is not null and (app.settings()).phone_enabled then
        perform app.api_text_send(p_by, jsonb_build_object('to', c.phone, 'body', v_body));
        v_also := 'text';
      elsif c.email is not null$o$,
  $n$      if app.phone_e164(c.phone) is not null and (app.settings()).phone_enabled and not app.quo_paused() then
        begin
          perform app.api_text_send(p_by, jsonb_build_object('to', c.phone, 'body', v_body));
          v_also := 'text';
        exception when check_violation then v_also := null;   -- 7423: the answer stands in the chat, the copy goes by email
        end;
      end if;
      if v_also is null and c.email is not null$n$);

-- 4. a website chat or a lead that writes again is answered again
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$e.status = 'handed_back' and e.finished_at > p_now - interval '12 hours')$o$,
  $n$e.status = 'handed_back' and e.finished_at > p_now - interval '12 hours'
                                  and (l.kind not in ('c', 'l')   -- 7423
                                       or (select count(*) from agent_escalations h where h.source = 'inbox' and h.source_ref like l.convo || '@%'
                                             and h.finished_at > p_now - interval '24 hours') >= 4))$n$);
