-- 8045 (REQ-1464, REQ-1217; the owner: "they respond to all owner chats and all customers"). Live on Jan 1 three customers waited 10 h 36 min, 5 h and
-- 1 h 52 min. How a customer who wrote to us could stay without an answer, and what changes:
-- 1. The limit of one agent text in 24 hours read only texts and calls, and counted our own "got your message" as the answer: the real answer was
--    refused for a day, also to somebody who had written in the portal, a chat or an email. The run that an agent has on a conversation is never refused an
--    answer to words that still wait. The limits on messages nobody asked for stay, also for somebody whose last words needed no answer, and for who said stop.
--    Two agents never both answer: a send waits for the other one and looks again.
-- 2. A limit made the item of a waiting customer rest 12 hours, or 130 minutes. Now 3 minutes, or until the 30 minutes of a person of ours are over.
-- 3. "Done" counted as an answer also when nothing was sent. The site looks itself: twice the agent has it back, then a person is asked.
-- 4. A failed run was tried again after 30 minutes: now after 3.
-- 5. An open To do or a call item stood before a waiting customer when it was older: who waits goes first.
-- 6. One fault in one conversation or To do stopped the whole round, for everybody: now only that one is left out.
-- 7. The alert at 15 minutes began again with each new text of theirs, and never came for a portal message, an email or a chat of a renter only a person
--    writes to. It counts from the first words without an answer, and comes for them too.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_sig);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '8045: % does not hold the text once: %', p_sig, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

-- 1. who waits ------------------------------------------------------------------------------------------------------------------------------
-- the conversation a phone number is in
create function app.number_convo(p_number text) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when t.renter_id is not null then 'r:' || t.renter_id when t.owner_id is not null then 'o:' || t.owner_id when t.lead_id is not null then 'l:' || t.lead_id else 'p:' || t.id end
    from phone_threads t where t.number = p_number
$$;
-- the conversation an item of the queue is about
create function app.agent_item_convo(p_source text, p_ref text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case when x.v ~ '^[rolpce]:[0-9a-f-]{36}$' then x.v end
    from (select case when p_source = 'chat' then 'c:' else '' end || lower(split_part(coalesce(p_ref, ''), '@', 1)) as v) x where p_source in ('inbox', 'chat')
$$;
-- when this person last wrote or called, in any conversation of theirs, with no real answer of ours after it in any of them; null: nobody waits.
-- The rules are those of the waiting list: app.msg_talks (a holding line or a notice is no answer), app.msg_closer ("ok thanks" asks nothing). What did not
-- arrive is no answer. Nobody waits for an agent when a run read their words and found that they need none, when they said stop, or when only a person writes.
create function app.customer_waits(p_convo text, p_now timestamptz default now()) returns timestamptz
language sql stable security definer set search_path = public, app, pg_temp as $$
  with k as materialized (select u.v from unnest(app.convo_person(coalesce(p_convo, ''))) u(v)),
  n as materialized (select substr(k.v, 3) as number from k where k.v like 't:%'),
  c as materialized (
    select p_convo as convo where p_convo ~ '^[rolpce]:[0-9a-f-]{36}$'
    union select app.number_convo(n.number) from n where app.number_convo(n.number) is not null
    union select 'r:' || r.id from renters r where r.merged_into is null and lower(btrim(r.email)) in (select substr(k.v, 3) from k where k.v like 'e:%')
    union select 'c:' || h.id from chat_conversations h where h.last_message_at > p_now - interval '7 days'
             and (app.phone_e164(h.phone) in (select n.number from n) or lower(btrim(h.email)) in (select substr(k.v, 3) from k where k.v like 'e:%'))),
  i as materialized (select c.convo, x.id, x.dir, x.channel, x.body, x.at, x.status from c cross join lateral app.msg_items_raw(c.convo, 60) x where x.at > p_now - interval '14 days' and x.at <= p_now),
  q as materialized (select i.convo, i.at from i where i.dir = 'in' and (i.channel = 'call' or not coalesce(app.msg_closer(i.body), false)) order by i.at desc limit 1)
  select q.at from q
   where not exists (select 1 from i where i.at >= q.at and (i.dir = 'out' or i.channel = 'call') and app.msg_talks(i.id, i.dir, i.channel, i.body)
                        and (i.channel = 'call' or coalesce(i.status, '') not in ('failed', 'undelivered'))
                        and not exists (select 1 from notification_outbox x where x.status in ('failed', 'suppressed', 'skipped')   -- an email that did not go
                                           and (x.event_id = case when i.id ~ '^s[0-9]+$' then substr(i.id, 2)::bigint end or x.message_id = case when left(i.id, 1) = 'm' then substr(i.id, 2)::uuid end)))
     -- a text that is on its way is not in the conversation yet
     and not exists (select 1 from phone_outbox o join n on n.number = o.to_number where o.created_at >= q.at and o.created_at <= p_now and o.kind = 'staff'
                        and o.status in ('queued', 'sending', 'sent', 'merged') and not app.msg_stall(o.body)
                        and not exists (select 1 from phone_threads t join phone_activity a on a.thread_id = t.id where t.number = n.number and a.started_at >= q.at and a.outbox_id = o.id and a.status in ('failed', 'undelivered')))
     and not app.phone_wait_over(q.convo, q.at)
     and not exists (select 1 from agent_escalations e where e.block = 'no_answer_needed' and e.status = 'done' and e.claimed_at >= q.at and app.agent_item_convo(e.source, e.source_ref) in (select c.convo from c))
     and not app.agent_leaves(array(select k.v from k)) and not app.convo_person_only(q.convo)
$$;
comment on function app.customer_waits(text, timestamptz) is 'When this person last wrote with no real answer of ours since, in any channel; null when nobody waits (REQ-1464).';

-- the conversation with this person that the agent works on now: its own claimed item about their words (not a chase, a round or a To do). No agent: any.
create function app.agent_item_on(p_by uuid, p_keys text[]) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select x.convo from agent_escalations e left join auto_replies r on e.source = 'auto_reply' and r.id::text = e.source_ref
    cross join lateral (select case when r.id is null then app.agent_item_convo(e.source, e.source_ref) else app.agent_sender_convo(r.channel, r.sender, r.task_id) end as convo) x
   where e.status = 'running' and e.source in ('inbox', 'chat', 'auto_reply') and e.claimed_at > now() - interval '1 hour' and (p_by is null or e.claimed_by = p_by)
     and x.convo ~ '^[rolpce]:[0-9a-f-]{36}$' and app.convo_person(x.convo) && p_keys
   order by e.claimed_at desc limit 1
$$;
-- the keys (email, phone) of whoever has this number
create function app.number_keys(p_number text) returns text[]
language sql stable security definer set search_path = public, app, pg_temp as $$ select array_append(app.convo_person(coalesce(app.number_convo(p_number), '')), 't:' || p_number) $$;
-- one agent at a time writes to a person: the second waits for the first, then looks whether the words it was to answer have their answer by now
create function app.agent_answer_turn(p_by uuid, p_keys text[]) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_key text; v_item text; v_since timestamptz;
begin
  if not exists (select 1 from agent_roles r where r.user_id = p_by) then return; end if;
  for v_key in select distinct k.v from unnest(p_keys) k(v) where k.v is not null order by 1 loop perform pg_advisory_xact_lock(8045, hashtext(v_key)); end loop;
  v_item := app.agent_item_on(p_by, p_keys);
  if v_item is null or app.agent_person_asked(p_keys, p_by) or app.customer_waits(v_item) is not null then return; end if;
  select min(e.created_at) into v_since from agent_escalations e where e.status = 'running' and e.claimed_by = p_by and e.source in ('inbox', 'chat', 'auto_reply');
  if exists (select 1 from app.msg_items_raw(v_item, 60) i join agent_roles r on r.user_id = i.by_id where i.dir = 'out' and i.at >= v_since and i.by_id <> p_by and app.msg_talks(i.id, i.dir, i.channel, i.body))
     or exists (select 1 from phone_outbox o join agent_roles r on r.user_id = o.sent_by where 't:' || o.to_number = any (p_keys) and o.to_number in (select substr(k.v, 3) from unnest(p_keys) k(v))
                   and o.created_at >= v_since and o.sent_by <> p_by and o.status in ('queued', 'sending', 'sent', 'merged') and not app.msg_stall(o.body)) then
    raise exception 'Another agent has just answered this person. Do not write again: read the conversation, and finish as done when nothing is left.' using errcode = '23514';
  end if;
end $$;

-- an answer is never refused; a second holding line still is
select pg_temp.patch_fn('app.api_text_send(uuid,jsonb)'::regprocedure, 'and not app.agent_person_asked(array[''t:'' || v_number], p_by)   -- 7943',
  'and not app.agent_person_asked(array[''t:'' || v_number], p_by)   -- 7943
       and (app.msg_stall(a ->> ''body'') or app.customer_waits(app.agent_item_on(p_by, app.number_keys(v_number))) is null)   -- 8045: they wrote and wait: this is the answer');
-- the text that goes with the answer in a live chat: the answer stands in the chat by now, and our holding line is not it
select pg_temp.patch_fn('app.api_text_send(uuid,jsonb)'::regprocedure, '            and not exists (select 1 from phone_activity p join phone_threads t on t.id = p.thread_id
                             where t.number = v_number and p.direction = ''in'' and p.started_at > o.created_at)) then',
  '            and not (app.msg_stall(o.body) and not app.msg_stall(a ->> ''body'') and app.agent_item_on(p_by, app.number_keys(v_number)) is not null)   -- 8045
            and not exists (select 1 from phone_activity p join phone_threads t on t.id = p.thread_id
                             where t.number = v_number and p.direction = ''in'' and p.started_at > o.created_at)) then');
select pg_temp.patch_fn('app.api_text_send(uuid,jsonb)'::regprocedure, '    if v_number is not null and not app.staff_number(v_number) and not app.chase_text_ok(',
  '    if v_number is not null and not app.staff_number(v_number) then perform app.agent_answer_turn(p_by, app.number_keys(v_number)); end if;   -- 8045
    if v_number is not null and not app.staff_number(v_number) and not app.chase_text_ok(');
-- every other way an agent answers (chat, portal, email)
select pg_temp.patch_fn('app.api_msg_reply(uuid,jsonb)'::regprocedure, '  if v_key !~ ''^e:[0-9a-f-]{36}$'' then return', '  if v_key !~ ''^s:'' and exists (select 1 from agent_roles r where r.user_id = p_by) then   -- 8045
    perform app.agent_answer_turn(p_by, app.convo_person(coalesce(case when v_key ~ ''^e:[0-9a-f-]{36}$'' then v_key else app.agent_convo_key(v_key) end, '''')));
  end if;
  if v_key !~ ''^e:[0-9a-f-]{36}$'' then return');
-- the same limit on an answer by email
select pg_temp.patch_fn('app.email_answer_send(uuid,text,text,text,text)'::regprocedure, '    if v_last > now() - interval ''24 hours'' and not exists',
  '    if v_last > now() - interval ''24 hours'' and (app.msg_stall(p_body) or app.customer_waits(app.agent_item_on(p_by, array[''e:'' || app.person_email(v_to)])) is null) /* 8045 */ and not exists');
-- the same for the pauses that the connector and the relay keep (plain-words.mjs, notYourTurn): "person_asked" lets an agent write now
select pg_temp.patch_fn('public.server_message_facts(jsonb)'::regprocedure, '''person_asked'', app.agent_person_asked(k),', '''person_asked'', app.agent_person_asked(k) or app.customer_waits(app.agent_item_on(null, k)) is not null /* 8045 */,');
select pg_temp.patch_fn('app.api_msg_thread(uuid,jsonb)'::regprocedure, '''person_asked'', app.agent_person_asked(app.convo_person(t ->> ''convo''), p_by),',
  '''person_asked'', app.agent_person_asked(app.convo_person(t ->> ''convo''), p_by) or app.customer_waits(app.agent_item_on(p_by, app.convo_person(t ->> ''convo''))) is not null /* 8045 */,');

-- 2 and 3. the end of a run -----------------------------------------------------------------------------------------------------------------
-- a person of ours has them: what they said stands for 30 minutes after a new question (app.person_has_them). How long that still is; null: nobody has them.
create function app.person_rest(p_convo text, p_at timestamptz) returns interval
language sql stable security definer set search_path = public, app, pg_temp as $$
  select greatest(p_at + interval '31 minutes' - now(), interval '3 minutes')
   where p_at + interval '31 minutes' > now() and exists (select 1 from unnest(app.convo_person(coalesce(p_convo, ''))) k(v) where k.v like 't:%' and app.person_has_them(substr(k.v, 3)))
$$;
-- how long an item rests after a limit: short while the customer waits
create function app.agent_limit_wait(e agent_escalations, p_wait interval) returns interval
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_convo text := app.agent_item_convo(e.source, e.source_ref); v_at timestamptz := app.customer_waits(v_convo);
begin
  if p_wait is null or v_at is null then return p_wait; end if;
  return least(p_wait, coalesce(app.person_rest(v_convo, v_at), interval '3 minutes'));
end $$;
select pg_temp.patch_fn('app.agent_op(text,text,jsonb,text)'::regprocedure, '    v_wait := app.agent_send_limit(v_text);', '    v_wait := app.agent_limit_wait(e, app.agent_send_limit(v_text));   -- 8045');

-- a run that ends as done while their words still have no answer: back to the agent twice, then a person is asked. A run that left them to the person of ours
-- who has them was right: it comes back when that time is over, and is not counted. Null: nothing to do here.
-- "customer" comes from the runner; one without it (an older container) ends as before.
create function app.agent_not_answered(p_hash text, p_args jsonb, p_client text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare e agent_escalations; v_user uuid; v_at timestamptz; v_rest interval; v_actions jsonb; chk jsonb; v_text text := left(coalesce(nullif(btrim(p_args ->> 'summary'), ''), 'No summary given.'), 3000);
begin
  if coalesce(p_args ->> 'customer', 'no_answer_needed') = 'no_answer_needed' or coalesce(p_args ->> 'id', '') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return null; end if;
  select k.user_id into v_user from api_keys k join agent_roles a on a.user_id = k.user_id and a.enabled where k.key_hash = p_hash and k.revoked_at is null;
  select * into e from agent_escalations where id = (p_args ->> 'id')::uuid and claimed_by = v_user and status = 'running' for update;
  if e.id is null then return null; end if;
  v_at := app.customer_waits(app.agent_item_convo(e.source, e.source_ref));
  if v_at is null or v_at > e.claimed_at then return null; end if;   -- what they wrote during the run is a new item (app.agent_waits)
  v_rest := app.person_rest(app.agent_item_convo(e.source, e.source_ref), v_at);
  if e.waits >= 2 and v_rest is null then
    return app.agent_op(p_hash, 'finish', p_args || jsonb_build_object('result', 'hand_back', 'summary', 'The customer still has no answer after three tries. ' || v_text), p_client);
  end if;
  chk := app.api_key_check(p_hash, 'admin:write', 'agent_finish', p_args - 'summary', p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  select coalesce(jsonb_agg(jsonb_build_object('at', c.created_at, 'tool', c.tool, 'target', c.target, 'ok', c.ok, 'error', c.error, 'before', c.before, 'after', c.after, 'args', c.args) order by c.created_at), '[]'::jsonb)
    into v_actions from (select * from api_calls where user_id = v_user and created_at >= e.claimed_at and tool not like 'agent\_%' and tool <> 'whoami' order by created_at limit 150) c;
  update agent_escalations set actions = actions || v_actions, status = 'queued', claimed_by = null, attempts = 0, waits = waits + (v_rest is null)::integer, not_before = now() + coalesce(v_rest, interval '3 minutes'), outcome = v_text,
         detail = case when v_rest is not null then left(format(E'%s\nA person of ours had them then. Read the conversation: answer only what nobody has answered.', left(coalesce(detail, ''), 3800)), 4000) else left(format(E'%s\nYou ended this as done (%s), but their last words still have no answer of ours: a holding line or an automatic notice is none. Answer them now from the records. Only when they need no answer, end as done with "customer":"no_answer_needed".',
                              left(coalesce(detail, ''), 3000), left(v_text, 400)), 4000) end
   where id = e.id;
  return jsonb_build_object('ok', true, 'number', e.number, 'status', 'queued', 'actions', jsonb_array_length(v_actions), 'todo', null);
end $$;
select pg_temp.patch_fn('app.agent_op(text,text,jsonb,text)'::regprocedure, '  if e.id is null then
    r := app.agent_op_pre7962(', '  if p_op = ''finish'' and jsonb_typeof(p_args) = ''object'' and p_args ->> ''result'' = ''done'' then   -- 8045
    r := app.agent_not_answered(p_hash, p_args, p_client);
    if r is not null then return r; end if;
  end if;
  if e.id is null then
    r := app.agent_op_pre7962(');
-- their words needed no answer: kept on the run, so nobody waits any more (app.customer_waits)
select pg_temp.patch_fn('app.agent_op(text,text,jsonb,text)'::regprocedure, '    return case when p_op = ''next'' then', '    if p_op = ''finish'' and p_args ->> ''result'' = ''done'' and p_args ->> ''customer'' = ''no_answer_needed'' and coalesce((r ->> ''ok'')::boolean, false) then   -- 8045
      update agent_escalations set block = ''no_answer_needed'' where id::text = lower(p_args ->> ''id'') and status = ''done'' and source in (''inbox'', ''chat'');
    end if;
    return case when p_op = ''next'' then');

-- 4. a failed run ---------------------------------------------------------------------------------------------------------------------------
select pg_temp.patch_fn('app.agent_waits(uuid,timestamptz)'::regprocedure, 'and r.finished_at < p_now - interval ''30 minutes''', 'and r.finished_at < p_now - case when r.status = ''failed'' then interval ''3 minutes'' else interval ''30 minutes'' end /* 8045 */');

-- 5. who waits goes first -------------------------------------------------------------------------------------------------------------------
select pg_temp.patch_fn('app.agent_op_pre7293(text,text,jsonb,text)'::regprocedure, 'order by priority, created_at limit 1 for update skip locked;', 'order by priority > 1, not (priority <= 3 and app.agent_item_waits(source)) /* 8045 */, priority, created_at limit 1 for update skip locked;');

-- 6. one fault never stops the round --------------------------------------------------------------------------------------------------------
-- begin and end of a block go in together: half of it is no function
do $$
declare v text := pg_get_functiondef('app.agent_sweep(timestamptz)'::regprocedure); x record;
begin
  for x in select * from (values
      ($q$    continue when app.convo_person_only(x.convo);   -- 7787$q$, $q$   begin   -- 8045
    continue when app.convo_person_only(x.convo);   -- 7787$q$),
      ($q$    if v_id is not null then n_inbox := n_inbox + 1; end if;
  end loop;$q$, $q$    if v_id is not null then n_inbox := n_inbox + 1; end if;
   exception when others then raise warning 'agent_sweep %: %', x.convo, sqlerrm;
   end;
  end loop;$q$),
      ($q$    if app.agent_enqueue(x.role, 'inbox', x.source_ref, x.title, x.detail, null, x.priority) is not null then n_inbox := n_inbox + 1; end if;$q$,
       $q$    begin   -- 8045
      if app.agent_enqueue(x.role, 'inbox', x.source_ref, x.title, x.detail, null, x.priority) is not null then n_inbox := n_inbox + 1; end if;
    exception when others then raise warning 'agent_sweep after a pause %: %', x.source_ref, sqlerrm;
    end;$q$),
      ($q$    v_role := x.to_role;$q$, $q$   begin   -- 8045
    v_role := x.to_role;$q$),
      ($q$    if v_id is not null then n_todo := n_todo + 1; v_waits := jsonb_set(v_waits, array[v_role], to_jsonb(coalesce((v_waits ->> v_role)::integer, 0) + 1)); end if;$q$,
       $q$    if v_id is not null then n_todo := n_todo + 1; v_waits := jsonb_set(v_waits, array[v_role], to_jsonb(coalesce((v_waits ->> v_role)::integer, 0) + 1)); end if;
   exception when others then raise warning 'agent_sweep to do %: %', x.id, sqlerrm;
   end;$q$),
      ($q$  -- 3b. To do's nobody took: at most 3 waiting per role$q$, $q$  exception when query_canceled or others then raise warning 'agent_sweep after a pause: %', sqlerrm;
  end;

  begin   -- 8045
  -- 3b. To do's nobody took: at most 3 waiting per role$q$),
      ($q$  -- 7817: the agents were paused when it came in$q$, $q$  begin   -- 8045
  -- 7817: the agents were paused when it came in$q$),
      ($q$  perform app.ticket_sweep_continue(p_now);$q$, $q$  perform app.ticket_sweep_continue(p_now);
  exception when query_canceled or others then raise warning 'agent_sweep to dos: %', sqlerrm;
  end;$q$)) t(a, b) loop
    if (length(v) - length(replace(v, x.a, ''))) / length(x.a) <> 1 then raise exception '8045: app.agent_sweep does not hold the text once: %', left(x.a, 80); end if;
    v := replace(v, x.a, x.b);
  end loop;
  execute v;
end $$;

-- 7. the alert to a person ------------------------------------------------------------------------------------------------------------------
-- the first text or missed call of this number that has no answer yet
create function app.text_waits_since(p_thread uuid, p_newest timestamptz) returns timestamptz
language sql stable security definer set search_path = public, app, pg_temp as $$
  with a as materialized (select p.id, p.direction, p.kind, p.body, p.status, p.missed, p.missed_handled, p.started_at from phone_activity p where p.thread_id = p_thread and p.started_at > p_newest - interval '1 day' and p.started_at <= p_newest),
  l as (select greatest((select t.answered_mark_at from phone_threads t where t.id = p_thread),
                        (select a.started_at from a where (a.direction = 'out' or a.kind = 'call') and (a.kind = 'call' or coalesce(a.status, '') not in ('failed', 'undelivered')) and app.msg_talks('t' || a.id, a.direction, a.kind, a.body) order by a.started_at desc limit 1)) as at)
  select coalesce(min(a.started_at), p_newest) from a, l
   where a.direction = 'in' and a.started_at > coalesce(l.at, '-infinity') and case when a.kind = 'text' then not coalesce(app.msg_closer(a.body), false) else a.missed and not coalesce(a.missed_handled, false) end
$$;
-- its age, its words and "told already" all count from there: one wait is one alert
do $$
declare v text := pg_get_functiondef('app.job_unanswered(timestamptz)'::regprocedure); x record;
begin
  for x in select * from (values
      ($q$select u.*, coalesce(t.name, t.number) who from app.unanswered_rows(p_now) u join phone_threads t on t.id = u.thread_id$q$,
       $q$select u.thread_id, u.kind, u.preview, s.since, coalesce(t.name, t.number) who from app.unanswered_rows(p_now) u join phone_threads t on t.id = u.thread_id
            cross join lateral (select app.text_waits_since(u.thread_id, u.waiting_since) as since offset 0) s   -- 8045$q$),
      ($q$where u.waiting_since < p_now - make_interval(mins => v_sla) and (t.unanswered_alerted_at is null or t.unanswered_alerted_at < u.waiting_since)$q$,
       $q$where s.since < p_now - make_interval(mins => v_sla) and (t.unanswered_alerted_at is null or t.unanswered_alerted_at < s.since)$q$),
      ($q$to_char(r.waiting_since, 'YYYYMMDDHH24MI')$q$, $q$to_char(r.since, 'YYYYMMDDHH24MI')$q$),
      ($q$left(format('%s, %s minutes ago: %s', case r.kind when 'missed_call' then 'Missed call' else 'Text' end, floor(extract(epoch from p_now - r.waiting_since) / 60), coalesce(r.preview, '')), 240)$q$,
       $q$left(format('%s, waiting for %s minutes: %s', case r.kind when 'missed_call' then 'Missed call' else 'Text' end, floor(extract(epoch from p_now - r.since) / 60), coalesce(r.preview, '')), 240)$q$)) t(a, b) loop
    if (length(v) - length(replace(v, x.a, ''))) / length(x.a) <> 1 then raise exception '8045: app.job_unanswered does not hold the text once: %', left(x.a, 80); end if;
    v := replace(v, x.a, x.b);
  end loop;
  execute v;
end $$;
-- a renter only a person writes to: no agent answers, so a person must hear of it (an insurer has its own list)
select pg_temp.patch_fn('app.waiting_elsewhere(timestamptz)'::regprocedure, 'and not app.convo_person_only(x.convo)', 'and not app.convo_insurer(x.convo) /* 8045 */');

do $$
declare f text;
begin
  foreach f in array array['app.number_convo(text)', 'app.customer_waits(text,timestamptz)', 'app.agent_item_convo(text,text)', 'app.agent_item_on(uuid,text[])', 'app.number_keys(text)', 'app.agent_answer_turn(uuid,text[])', 'app.person_rest(text,timestamptz)', 'app.agent_limit_wait(agent_escalations,interval)',
                           'app.agent_not_answered(text,jsonb,text)', 'app.text_waits_since(uuid,timestamptz)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
