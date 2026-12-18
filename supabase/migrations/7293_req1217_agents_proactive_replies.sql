-- 7293 (REQ-1217, Abbas Dec 18: "make sure agents r being proactive and reactive ... they respond to all owner chats and all
-- customers and they do EVERYTHING, as the human escalation past the code and AI"). Until now an agent only woke for a chat the
-- assistant escalated, an auto-reply hand-off or a staff request, and it had no way to answer anyone (the connector could not
-- reply in a chat or the portal, and the server runner has no browser). On Dec 18 the six agents had spent $2.59 all month while
-- customer chats waited unanswered for days (LC-1765 since Dec 16, LC-1785, LC-1789, LC-1674 since Dec 8).
--   1. More sources: inbox (a customer, owner or lead conversation waiting on us), todo (an open To do nobody took), routine (a
--      role's daily round), whatsapp (an owner of the company wrote to the agents, 7294).
--   2. app.agent_sweep(): run by the server runner every 5 minutes (runner step "sweep"). It queues
--        - every conversation in Messages (renter, owner, lead, unknown number, live chat) whose newest message from the person has
--          waited 10 minutes for our answer (14 days back at most): leads and price or booking questions to Sales, the rest to
--          customer service. A visitor who left a chat with no contact cannot be answered and is skipped.
--        - open, unassigned To do's older than 20 minutes (14 days back), at most 3 waiting per role at a time, in due order, for the
--          agent of the To do's queue. Agent To do's and the chat To do's (the inbox covers those) are left out.
--        - one daily round per role from 9 am Toronto (its brief says what the round is).
--      Each conversation wait, To do and day is queued once (any earlier item with the same reference, whatever its state).
--   3. Two connector tools for the agents (and any Admin key):
--        message_thread (read)   one conversation of Messages, by its key (r:, o:, l:, p:, c:), a chat number LC-... or a booking CC-...
--        reply_message (write)   answer it the way the person last wrote: in the live chat (by text or email as well when the visitor
--                                left the site), by text, or in the portal (a renter also gets it by email). The REQ-613 contact
--                                guard applies. Previewed, then confirmed.
-- No applied migration is edited: app.agent_op and app.api_call are wrapped (_pre7293). SCHEMA_MARKER 7293.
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

-- ================================================================ 1. the new sources
alter table agent_escalations drop constraint agent_escalations_source_check;
alter table agent_escalations add constraint agent_escalations_source_check
  check (source in ('chat', 'auto_reply', 'staff', 'undo', 'inbox', 'todo', 'routine', 'whatsapp'));
create index agent_escalations_source_ref on agent_escalations (source, source_ref);

-- ================================================================ 2. a conversation key from what a person or an agent types
create function app.agent_convo_key(p text) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v text := btrim(coalesce(p, '')); v_id uuid;
begin
  if v ~* '^[rolpc]:[0-9a-f-]{36}$' then return lower(v); end if;
  if v ~* '^LC-\d+$' then select 'c:' || c.id into v from chat_conversations c where c.number = upper(v); return case when v like 'c:%' then v end; end if;
  if v ~* '^CC-\d+$' then select b.renter_id into v_id from bookings b where b.booking_number = upper(v); return case when v_id is not null then 'r:' || v_id end; end if;
  return null;
end $$;

-- ================================================================ 3. the sweep
create function app.agent_sweep(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_viewer uuid;
  x record;
  v_role text;
  v_ref text;
  v_id uuid;
  v_waits jsonb := '{}'::jsonb;
  n_inbox integer := 0; n_todo integer := 0; n_routine integer := 0;
  v_day text := to_char(p_now at time zone 'America/Toronto', 'YYYY-MM-DD');
  v_kind text;
begin
  -- one sweep at a time (two runners or a slow sweep never queue the same item twice)
  perform pg_advisory_xact_lock(7293);
  -- Messages as an agent sees it (an Admin account: every customer conversation)
  select r.user_id into v_viewer from agent_roles r where r.user_id is not null and r.enabled order by (r.role = 'cs') desc, r.role limit 1;
  if v_viewer is null then return jsonb_build_object('inbox', 0, 'todo', 0, 'routine', 0, 'note', 'no agent is switched on'); end if;

  -- 3a. conversations waiting on us
  for x in
    select l.convo, l.kind, l.title, l.ref, s.first_in_after as waiting,
           (select i.body from app.msg_items(l.convo, 60) i where i.dir = 'in' order by i.at desc limit 1) as said
      from app.msg_list_rows(v_viewer) l
      cross join lateral app.msg_summary(l.convo, null) s
     where l.kind in ('r', 'o', 'l', 'p', 'c')
       and s.first_in_after is not null
       and s.first_in_after < p_now - interval '10 minutes'
       and s.first_in_after > p_now - interval '14 days'
       -- a closed chat counts only when the reply can reach the visitor (the same test as app.api_msg_reply)
       and (l.kind <> 'c' or exists (select 1 from chat_conversations c where c.id = split_part(l.convo, ':', 2)::uuid
                                      and (c.status <> 'closed' or c.phone is not null or c.email is not null)))
       -- queued before (any outcome) for this wait, or still open for this conversation: skipped before the limit,
       -- so handed-back conversations never crowd out newer ones
       and not exists (select 1 from agent_escalations e where e.source = 'inbox'
                         and (e.source_ref = l.convo || '@' || floor(extract(epoch from s.first_in_after))::bigint
                              or (e.source_ref like l.convo || '@%' and e.status in ('queued', 'running'))))
     order by s.first_in_after
     limit 80
  loop
    v_ref := x.convo || '@' || floor(extract(epoch from x.waiting))::bigint;
    v_role := case when x.kind = 'l' or app.agent_role_for(coalesce(x.said, '')) = 'sales' then 'sales' else 'cs' end;
    v_kind := case x.kind when 'r' then 'Renter' when 'o' then 'Owner' when 'l' then 'Lead' when 'p' then 'Unknown number' else 'Live chat' end;
    v_id := app.agent_enqueue(v_role, 'inbox', v_ref,
      left(format('%s %s waits for an answer%s', v_kind, coalesce(nullif(btrim(x.title), ''), 'Unknown'), coalesce(' (' || x.ref || ')', '')), 200),
      left(format(E'Conversation %s (%s: %s%s) has waited since %s Toronto time for our answer. Their last words: "%s"\n'
                  'Read the whole conversation with message_thread (convo %s) and anything it names (bookings, chats, To do''s). Then answer with reply_message (convo %s). '
                  'If you cannot answer fully, send a short reply that says what happens next and hand back with what a person must do.',
                  x.convo, v_kind, coalesce(nullif(btrim(x.title), ''), 'Unknown'), coalesce(', ' || x.ref, ''),
                  to_char(x.waiting at time zone 'America/Toronto', 'Dy Mon FMDD FMHH12:MI a.m.'), left(coalesce(x.said, '(a call or a file)'), 600), x.convo, x.convo), 4000),
      null, case when x.kind in ('c', 'l') then 2 else 3 end);
    if v_id is null and v_role = 'sales' then   -- the Sales agent is off: customer service answers
      v_id := app.agent_enqueue('cs', 'inbox', v_ref, left(format('%s %s waits for an answer%s', v_kind, coalesce(nullif(btrim(x.title), ''), 'Unknown'), coalesce(' (' || x.ref || ')', '')), 200),
        left(format(E'Conversation %s has waited since %s Toronto time. Their last words: "%s"\nRead it with message_thread (convo %s), then answer with reply_message (convo %s), or hand back.',
                    x.convo, to_char(x.waiting at time zone 'America/Toronto', 'Dy Mon FMDD FMHH12:MI a.m.'), left(coalesce(x.said, ''), 600), x.convo, x.convo), 4000), null, 2);
    end if;
    if v_id is not null then n_inbox := n_inbox + 1; end if;
  end loop;

  -- 3b. To do's nobody took: at most 3 waiting per role
  select coalesce(jsonb_object_agg(e.role, e.n), '{}'::jsonb) into v_waits
    from (select role, count(*) as n from agent_escalations where source = 'todo' and status in ('queued', 'running') group by role) e;
  for x in
    select t.id, t.queue, t.title, t.detail, t.task_type, t.due_at, t.priority, b.booking_number
      from tasks t left join bookings b on b.id = t.booking_id
     where t.status = 'open' and t.assigned_to is null
       and t.created_at < p_now - interval '20 minutes' and t.created_at > p_now - interval '14 days'
       and t.task_type not like 'agent\_%' and t.task_type not in ('live_chat_waiting', 'chat_contact')
       and (t.booking_id is null or not app.booking_is_test(t.booking_id))
       and not exists (select 1 from agent_escalations e where e.source = 'todo' and e.source_ref = t.id::text)
       and exists (select 1 from agent_roles r where r.role = t.queue and r.enabled and r.user_id is not null)
     order by case t.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end, coalesce(t.due_at, t.created_at)
     limit 200
  loop
    v_role := case x.queue when 'admin' then 'admin' else x.queue end;
    if coalesce((v_waits ->> v_role)::integer, 0) >= 3 then continue; end if;
    v_id := app.agent_enqueue(v_role, 'todo', x.id::text, left('To do: ' || x.title, 200),
      left(format(E'An open To do in the %s queue has waited with nobody on it: "%s"%s%s%s\n'
                  'Do it with your tools if your role may (find it with list_todos, queue %s; read every record it names). When it is fully done, close it with complete_todo and a note of what you did. '
                  'If it needs a person (money, a visit, a decision), hand back and say the one thing the person must do.',
                  x.queue, x.title, coalesce(E'\nDetails: ' || left(x.detail, 1500), ''), coalesce(E'\nBooking: ' || x.booking_number, ''),
                  coalesce(E'\nDue: ' || to_char(x.due_at at time zone 'America/Toronto', 'Dy Mon FMDD FMHH12:MI a.m.'), ''), x.queue), 4000),
      null, case x.priority when 'urgent' then 2 when 'high' then 3 else 4 end);
    if v_id is not null then n_todo := n_todo + 1; v_waits := jsonb_set(v_waits, array[v_role], to_jsonb(coalesce((v_waits ->> v_role)::integer, 0) + 1)); end if;
  end loop;

  -- 3c. the daily round of each role, from 9 am Toronto
  if extract(hour from p_now at time zone 'America/Toronto') >= 9 then
    for x in select r.role, r.label from agent_roles r where r.enabled and r.user_id is not null and r.role <> 'admin' loop
      v_ref := x.role || ':' || v_day;
      if exists (select 1 from agent_escalations e where e.source = 'routine' and e.source_ref = v_ref) then continue; end if;
      v_id := app.agent_enqueue(x.role, 'routine', v_ref, left('Daily round: ' || x.label || ', ' || v_day, 200),
        'Do your DAILY ROUND, as your brief lists it, for today. Look for work nobody asked for yet and do what your role may. '
        'Hand back only what needs a person, as one list in your summary.', null, 4);
      if v_id is not null then n_routine := n_routine + 1; end if;
    end loop;
  end if;
  return jsonb_build_object('inbox', n_inbox, 'todo', n_todo, 'routine', n_routine);
end $$;
revoke all on function app.agent_convo_key(text), app.agent_sweep(timestamptz) from public, anon, authenticated;
grant execute on function app.agent_convo_key(text), app.agent_sweep(timestamptz) to service_role;

-- the runner's step "sweep" (any switched-on agent's key)
alter function app.agent_op(text, text, jsonb, text) rename to agent_op_pre7293;
create function app.agent_op(p_hash text, p_op text, p_args jsonb, p_client text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare chk jsonb; k api_keys; r agent_roles;
begin
  if p_op <> 'sweep' then return app.agent_op_pre7293(p_hash, p_op, p_args, p_client); end if;
  chk := app.api_key_check(p_hash, 'admin:write', 'agent_sweep', '{}'::jsonb, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  select * into r from agent_roles where user_id = k.user_id;
  if r.role is null then return jsonb_build_object('ok', false, 'status', 403, 'error', 'This key is not the account of a role agent (Admin > Agents).'); end if;
  if not r.enabled then return jsonb_build_object('ok', false, 'status', 403, 'error', 'This agent is switched off (Admin > Agents).'); end if;
  return jsonb_build_object('ok', true) || app.agent_sweep();
end $$;
select pg_temp.copy_grants('app.agent_op(text, text, jsonb, text)'::regprocedure, 'app.agent_op_pre7293(text, text, jsonb, text)'::regprocedure);
revoke all on function app.agent_op_pre7293(text, text, jsonb, text) from public, anon, authenticated;
grant execute on function app.agent_op_pre7293(text, text, jsonb, text) to service_role;

-- ================================================================ 4. the connector: read and answer one conversation
create function app.api_msg_thread(p_by uuid, a jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_key text := app.agent_convo_key(a ->> 'convo'); t jsonb;
begin
  if v_key is null then raise exception 'Give the conversation: its key (r:, o:, l:, p: or c: and an id), a chat number (LC-...) or a booking (CC-...)' using errcode = '22023'; end if;
  t := public.server_msg(p_by, 'thread', jsonb_build_object('key', v_key, 'n', 80));
  return jsonb_build_object('convo', v_key, 'context', t -> 'context', 'assigned', t -> 'assigned',
    'items', (select coalesce(jsonb_agg(jsonb_build_object('dir', i ->> 'dir', 'channel', i ->> 'channel', 'at', i ->> 'at', 'by', i ->> 'by', 'subject', i ->> 'subject',
                  'body', left(i ->> 'body', 2000), 'booking', i ->> 'booking')), '[]'::jsonb) from jsonb_array_elements(t -> 'items') i),
    'reply_by', app.agent_reply_by(v_key));
end $$;

-- the way an answer goes: the live chat for a chat; otherwise how the person last wrote (a text or a call: by text; else the portal)
create function app.agent_reply_by(p_key text) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when split_part(p_key, ':', 1) = 'c' then 'chat'
    when split_part(p_key, ':', 1) in ('l', 'p') then 'sms'
    when (select i.channel from app.msg_items(p_key, 60) i where i.dir = 'in' order by i.at desc limit 1) in ('sms', 'call') then 'sms'
    else 'portal' end
$$;

create function app.api_msg_reply(p_by uuid, a jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_key text := app.agent_convo_key(a ->> 'convo');
  k text;
  v_id uuid;
  v_body text := btrim(coalesce(a ->> 'body', ''));
  v_by text := lower(coalesce(nullif(btrim(a ->> 'by'), ''), 'auto'));
  v_problem text;
  c chat_conversations;
  v_thread uuid;
  v_number text;
  v_out jsonb := '{}'::jsonb;
  v_also text;
begin
  if v_key is null then raise exception 'Give the conversation: its key (r:, o:, l:, p: or c: and an id), a chat number (LC-...) or a booking (CC-...)' using errcode = '22023'; end if;
  if v_body = '' then raise exception 'Write the reply first' using errcode = '22023'; end if;
  if length(v_body) > 1600 then raise exception 'Keep a reply under 1,600 characters' using errcode = '22023'; end if;
  -- REQ-613: no email address or phone number goes to a customer
  v_problem := app.staff_message_problem(v_body);
  if v_problem is not null then raise exception '%', v_problem using errcode = '23514'; end if;
  if not app.msg_can(p_by, v_key) then raise exception 'This conversation is not yours to open' using errcode = '42501'; end if;
  k := split_part(v_key, ':', 1); v_id := split_part(v_key, ':', 2)::uuid;
  if v_by = 'auto' then v_by := app.agent_reply_by(v_key); end if;
  if v_by not in ('chat', 'sms', 'portal') then raise exception 'by is auto, chat, sms or portal' using errcode = '22023'; end if;

  if v_by = 'chat' then
    if k <> 'c' then raise exception 'Only a live chat is answered in the chat' using errcode = '22023'; end if;
    select * into c from chat_conversations where id = v_id;
    if c.status = 'closed' then
      if c.phone is null and c.email is null then raise exception 'This chat is closed and the visitor left no contact' using errcode = '23514'; end if;
      update chat_conversations set status = 'waiting', closed_at = null, closed_reason = null where id = c.id;
    end if;
    perform app.chat_staff_do(p_by, 'chat_reply', jsonb_build_object('id', v_id, 'body', v_body));
    -- a visitor no longer on the site gets the answer by text (their phone) or by email (the chat's transcript)
    if c.followup_at is not null or c.status = 'closed' or app.chat_last_seen(c) < now() - interval '3 minutes' then
      if app.phone_e164(c.phone) is not null and (app.settings()).phone_enabled then
        perform app.api_text_send(p_by, jsonb_build_object('to', c.phone, 'body', v_body));
        v_also := 'text';
      elsif c.email is not null and (select count(*) from chat_messages m where m.conversation_id = c.id and m.sender = 'staff'
                                       and m.at > coalesce((select max(v.at) from chat_messages v where v.conversation_id = c.id and v.sender = 'visitor'), '-infinity')) <= 1 then
        -- the transcript goes once for each thing the visitor said, not on every reply
        perform app.chat_send_transcript(c.id);
        v_also := 'email';
      end if;
      update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = 'Answered by the agent' || coalesce(' by ' || v_also, '')
       where id = c.followup_task_id and status in ('open', 'in_progress', 'waiting');
    end if;
    v_out := jsonb_build_object('chat', c.number, 'also_sent_by', v_also);
  elsif v_by = 'sms' then
    v_thread := ((public.server_msg(p_by, 'reply_target', jsonb_build_object('key', v_key))) ->> 'thread')::uuid;
    select t.number into v_number from phone_threads t where t.id = v_thread;
    if v_number is null and k = 'c' then v_number := (select phone from chat_conversations where id = v_id); end if;
    if v_number is null and k = 'l' then v_number := (select phone from leads where id = v_id); end if;
    if v_number is null then raise exception 'No phone number to text in this conversation: reply in the portal' using errcode = '23514'; end if;
    v_out := app.api_text_send(p_by, jsonb_build_object('to', v_number, 'body', v_body, 'booking', a ->> 'booking'));
    perform public.server_msg(p_by, 'replied', jsonb_build_object('key', v_key));
  else
    v_out := public.server_msg(p_by, 'portal_reply', jsonb_build_object('key', v_key, 'body', v_body, 'subject', a ->> 'subject', 'booking', a ->> 'booking'));
  end if;
  return jsonb_build_object('convo', v_key, 'by', v_by, 'body', v_body) || v_out;
end $$;
revoke all on function app.api_msg_thread(uuid, jsonb), app.agent_reply_by(text), app.api_msg_reply(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.api_msg_thread(uuid, jsonb), app.agent_reply_by(text), app.api_msg_reply(uuid, jsonb) to service_role;

alter function app.api_call(text, text, jsonb, text) rename to api_call_pre7293;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  chk jsonb;
  k api_keys;
  v_args jsonb;
  v_confirm boolean;
  pv api_previews;
  v_out jsonb;
  v_result jsonb;
  v_target text := left(coalesce(nullif(a ->> 'convo', ''), p_tool), 200);
begin
  if p_tool not in ('message_thread', 'reply_message') then return app.api_call_pre7293(p_hash, p_tool, p_args, p_client); end if;
  v_args := a - 'confirm' - 'preview_id';
  chk := app.api_key_check(p_hash, case when p_tool = 'message_thread' then 'admin:read' else 'admin:write' end, p_tool, v_args, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  v_confirm := coalesce((a ->> 'confirm')::boolean, false);
  begin
    if p_tool = 'message_thread' then
      v_result := app.api_msg_thread(k.user_id, v_args);
    elsif not v_confirm then
      begin
        v_out := app.api_msg_reply(k.user_id, v_args);
        raise exception using errcode = 'P0001', message = 'cc_preview_undo';
      exception when others then
        if sqlerrm <> 'cc_preview_undo' then raise; end if;
      end;
      insert into api_previews (key_id, user_id, tool, args, before, after) values (k.id, k.user_id, p_tool, v_args, '{}'::jsonb, v_out) returning * into pv;
      v_result := jsonb_build_object('preview', true, 'preview_id', pv.id, 'tool', p_tool, 'expires_at', pv.created_at + interval '10 minutes', 'would_be', v_out,
        'will_do', format('Answer %s by %s%s: "%s"', v_out ->> 'convo', v_out ->> 'by', coalesce(' (also by ' || (v_out ->> 'also_sent_by') || ')', ''), left(v_out ->> 'body', 200)),
        'next', 'Nothing was sent. To send it, call this tool again with exactly the same arguments plus "confirm": true and "preview_id": "' || pv.id || '".');
    else
      select * into pv from api_previews where id = case when a ->> 'preview_id' ~* '^[0-9a-f-]{36}$' then (a ->> 'preview_id')::uuid end for update;
      if pv.id is null or pv.key_id <> k.id or pv.tool <> p_tool then raise exception 'Preview first: call without confirm, then confirm with its preview_id' using errcode = '22023'; end if;
      if pv.used_at is not null then raise exception 'This preview was already used: preview again' using errcode = '22023'; end if;
      if pv.created_at < now() - interval '10 minutes' then raise exception 'This preview is more than 10 minutes old: preview again' using errcode = '22023'; end if;
      if pv.args is distinct from v_args then raise exception 'The arguments differ from the preview: preview again with these' using errcode = '22023'; end if;
      update api_previews set used_at = now() where id = pv.id;
      v_out := app.api_msg_reply(k.user_id, v_args);
      v_result := jsonb_build_object('done', true, 'tool', p_tool, 'result', v_out);
    end if;
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client)
    values (k.id, k.user_id, p_tool, v_target, v_args, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when 'P0002' then 404 when '42501' then 403 else 400 end, 'error', regexp_replace(sqlerrm, '^.*?ERROR:\s*', ''));
  end;
  insert into api_calls (key_id, user_id, tool, target, args, after, ok, client)
  values (k.id, k.user_id, case when v_confirm or p_tool = 'message_thread' then p_tool else p_tool || ':preview' end, v_target, v_args,
          case when p_tool = 'reply_message' then v_out end, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre7293(text, text, jsonb, text)'::regprocedure);
revoke all on function app.api_call_pre7293(text, text, jsonb, text) from public, anon, authenticated;
grant execute on function app.api_call_pre7293(text, text, jsonb, text) to service_role;
