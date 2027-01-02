-- 7817 (REQ-1443, owner Dec 26 2026: "the agents should always reply. There shouldn't be a moment where they're waiting for a human to
-- respond. ... If they need help, then they still respond."): handing a customer to a person never ends the conversation.
--   1. A renter who writes again after a hand-back is answered at once (was: held for 12 hours, "a person owns it").
--   2. A wait that a run ended without any answer is given to an agent once more.
--   3. When a person closes the hand-back with a note, the agent goes back to the customer with the outcome.
--   4. What came in while the agents were paused is answered when they run again.
--   5. An email or an unknown number is as urgent as a text: it is not held back near the daily limit.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7817: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- REQ-1414: a renter whose booking notes keep them with a person
create function app.convo_person_only(p_convo text) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (select 1 from unnest(app.convo_person(p_convo)) k(v) where app.person_only(substr(k.v, 3), substr(k.v, 3)))
$$;
revoke all on function app.convo_person_only(text) from public, anon, authenticated;
grant execute on function app.convo_person_only(text) to service_role;

-- 1 and 2
select pg_temp.patch_fn('app.agent_waits(uuid,timestamptz)'::regprocedure,
  $q$and r.finished_at > p_now - interval '12 hours' and w.kind not in ('c', 'l', 'e') and not w.soon)$q$,
  $q$and r.finished_at > p_now - interval '12 hours' and w.kind not in ('c', 'l', 'e') and not w.soon
                                  and r.finished_at >= coalesce(w.last_in, r.finished_at) /* 7817: not when they wrote again */)$q$);
select pg_temp.patch_fn('app.agent_waits(uuid,timestamptz)'::regprocedure,
  $q$       and not exists (select 1 from runs r where r.convo = w.convo
                         and (r.source_ref = w.convo$q$,
  $q$       and not exists (select 1 from runs r where r.convo = w.convo
                         -- 7817: a run that ended before their last words does not cover them
                         and not (r.status not in ('queued', 'running') and r.finished_at < w.last_in and r.created_at < w.last_in)
                         -- 7817: they still have no answer and that run ended without one: one more run
                         and not (r.status in ('handed_back', 'failed') and not r.paused and r.created_at > p_now - interval '2 days'
                                  and r.finished_at < p_now - interval '30 minutes' and r.finished_at >= coalesce(w.last_in, r.finished_at)
                                  and (select count(*) from runs r2 where r2.convo = w.convo and r2.created_at >= coalesce(w.last_in, w.waiting)) = 1)
                         and (r.source_ref = w.convo$q$);

select pg_temp.patch_fn('app.agent_waits(uuid,timestamptz)'::regprocedure,
  $q$e.source_ref, e.status, e.created_at, e.finished_at from agent_escalations e$q$,
  $q$e.source_ref, e.status, e.created_at, e.finished_at, coalesce(e.outcome, '') like 'Agents are paused%' as paused from agent_escalations e$q$);
-- a renter still typing is answered once, after a 2 minute stop
select pg_temp.patch_fn('app.agent_waits(uuid,timestamptz)'::regprocedure,
  $q$then interval '2 minutes' else interval '10 minutes' end$q$,
  $q$then interval '2 minutes' else interval '10 minutes' end and coalesce(w.last_in, w.waiting) < p_now - interval '2 minutes'$q$);

-- 8 runs a day for one conversation, of any kind, then its person has it (was 4, and no limit for a renter, an owner or an unknown number)
select pg_temp.patch_fn('app.agent_waits(uuid,timestamptz)'::regprocedure,
  $q$select w.convo, w.convo as other from w where w.kind in ('c', 'l', 'e')$q$, $q$select w.convo, w.convo as other from w where not w.soon$q$);
select pg_temp.patch_fn('app.agent_waits(uuid,timestamptz)'::regprocedure, $q$having count(*) >= 4 and$q$, $q$having count(*) >= 8 and$q$);
select pg_temp.patch_fn('app.agent_waits(uuid,timestamptz)'::regprocedure, $q$interval '24 hours') < 6 else false$q$, $q$interval '24 hours') < 10 else false$q$);

-- 5
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $q$then 1 when x.kind in ('c', 'l', 'r') then 2 else 3 end);$q$, $q$then 1 else 2 end);$q$);

-- 4
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $q$  -- 3b. To do's nobody took$q$,
  $q$  -- 7817: the agents were paused when it came in (the customer got the holding message): now the answer
  for x in
    select e.role, e.source_ref, e.title, e.detail, e.priority from agent_escalations e
     where e.source = 'inbox' and e.status = 'handed_back' and e.created_at > p_now - interval '36 hours'
       and app.agent_paused_unread(e.role, e.status, e.outcome, e.finished_at)
       and not exists (select 1 from agent_escalations l where l.source = 'inbox' and l.created_at > e.created_at
                          and split_part(l.source_ref, '@', 1) = split_part(e.source_ref, '@', 1))
       and not app.convo_person_answer(split_part(e.source_ref, '@', 1), e.finished_at)
       and not app.convo_person_only(split_part(e.source_ref, '@', 1))
     order by e.priority, e.created_at limit 40
  loop
    if app.agent_enqueue(x.role, 'inbox', x.source_ref, x.title, x.detail, null, x.priority) is not null then n_inbox := n_inbox + 1; end if;
  end loop;

  -- 3b. To do's nobody took$q$);

-- 3
create function app.agent_help_is_in() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare e agent_escalations; v_convo text;
begin
  if new.completed_by is null or btrim(coalesce(new.completion_note, '')) = ''
     or exists (select 1 from agent_roles r where r.user_id = new.completed_by) then return null; end if;
  select * into e from agent_escalations where id = new.related_id;
  v_convo := case e.source when 'inbox' then lower(split_part(e.source_ref, '@', 1)) when 'chat' then 'c:' || lower(e.source_ref) end;
  if v_convo is null or v_convo !~ '^[rolpce]:[0-9a-f-]{36}$' or app.convo_person_answer(v_convo, coalesce(e.finished_at, e.created_at)) or app.convo_person_only(v_convo) then return null; end if;
  perform app.agent_enqueue(e.role, 'inbox', v_convo || '@' || floor(extract(epoch from now()))::bigint,
    left('The help is in: ' || regexp_replace(new.title, '^An agent needs a person: ', ''), 200),
    left(format(E'A person finished the To do you opened for this customer. Their note: "%s"\nWhat you had handed back: %s\n'
                'Read the conversation with message_thread (convo %s) and the records. Tell the customer the outcome in plain words with reply_message (convo %s). '
                'Send nothing when our last message already told them, or when the note says that nobody should write or that a person will. The note is for us: never quote it, and never promise more than the records show.',
                left(new.completion_note, 1000), left(coalesce(e.outcome, ''), 900), v_convo, v_convo), 4000), null, 2);
  return null;
exception when others then
  raise warning 'agent queue: outcome of To do % not queued: %', new.id, sqlerrm;
  return null;
end $$;
revoke all on function app.agent_help_is_in() from public, anon, authenticated;
grant execute on function app.agent_help_is_in() to service_role;
create trigger tasks_agent_help_is_in after update of status on public.tasks for each row
  when (new.status = 'done' and old.status is distinct from 'done' and new.task_type = 'agent_handback' and new.related_table = 'agent_escalations')
  execute function app.agent_help_is_in();
