-- 7510 (REQ-1022, Dec 24 live count: 644 open To dos). Three causes of copies and of lost hand-backs:
--   1. A visitor who starts a request for eight cars left eight "Call or message" To dos for one call (28 open for 15
--      people). A new signal of a person who already has an open follow-up in the same queue is a line on that To do. A
--      signal of a booking (an offer, a payment) keeps its own To do. A follow-up closes by itself only when every signal
--      on it is settled, not the first one.
--   2. Each agent hands back one daily round a day: yesterday's stayed open beside today's. Today's keeps the text of the
--      one before and replaces it.
--   3. A hand-back closes itself after 2 days (7332). An agent's new note on an open one did not move that time, so a note
--      an hour old could close with its To do. The 2 days now count from the last note.
--   4. Once now: the open visitor follow-ups of one person and the open daily rounds of one role are folded.
-- No applied migration is edited: the functions are patched from their live text. SCHEMA_MARKER 7510.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7510: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. one follow-up per person
-- who a signal is about: the email (the renter's, else the visit's), else the renter; null when unknown
create function app.visitor_signal_person(p_signal uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce('e:' || nullif(lower(btrim(coalesce(r.email, s.known_email))), ''), 'r:' || g.renter_id::text)
    from visitor_signals g
    left join renters r on r.id = g.renter_id
    left join visitor_sessions s on s.id = g.session_id
   where g.id = p_signal
$$;

-- the open follow-up of the same person in the queue gets the signal as a line; null when there is none
create function app.visitor_followup_join(p_signal uuid, p_queue text, p_now timestamptz) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_who text := app.visitor_signal_person(p_signal);
  v_label text;
  v_task uuid;
begin
  if v_who is null then return null; end if;
  select label into v_label from visitor_signals where id = p_signal;
  select t.id into v_task from tasks t join visitor_signals o on o.task_id = t.id
   where t.task_type = 'visitor_follow_up' and t.status in ('open', 'in_progress', 'waiting')
     and t.booking_id is null and t.queue = p_queue and o.id <> p_signal
     and app.visitor_signal_person(o.id) = v_who
     -- a follow-up closes by itself 7 days after it was made: an older one would take the new signal with it
     and t.created_at > p_now - interval '1 day'
   order by t.created_at desc limit 1;
  if v_task is null then return null; end if;
  update tasks set detail = left(coalesce(detail, '') || format(E'\nAlso %s: %s.', to_char(p_now at time zone 'America/Toronto', 'Mon FMDD FMHH12:MI a.m.'), v_label), 4000),
                   updated_at = now()
   where id = v_task;
  return v_task;
end $$;

select pg_temp.patch_fn('app.job_visitor_followups_pre0118(timestamptz)'::regprocedure,
  $o$    v_task := app.raise_task(p_type => 'visitor_follow_up', p_title$o$,
  $n$    -- 7510: a person with an open follow-up gets this as a line on it
    v_task := case when x.booking_id is null then app.visitor_followup_join(x.id, v_queue, p_now) end;
    if v_task is not null then
      update visitor_signals set task_id = v_task where id = x.id;
      continue;
    end if;
    v_task := app.raise_task(p_type => 'visitor_follow_up', p_title$n$);
select pg_temp.patch_fn('app.job_visitor_followups_pre0118(timestamptz)'::regprocedure,
  $o$   where g.task_id = t.id and g.resolved_at is not null and$o$,
  $n$   where g.task_id = t.id and g.resolved_at is not null
     and not exists (select 1 from visitor_signals o where o.task_id = t.id and o.resolved_at is null)   -- 7510: every signal on it
     and$n$);

-- ================================================================ 2. one open daily round per role
create function app.agent_round_fold(p_role text) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  x record;
  n integer := 0;
begin
  for x in select t.id, t.detail, e.id as esc_id, row_number() over (order by e.created_at desc) as nth,
                  first_value(t.id) over (order by e.created_at desc) as keep_id
             from tasks t join agent_escalations e on e.id = t.related_id
            where t.task_type in ('agent_handback', 'agent_failed') and t.related_table = 'agent_escalations'
              and t.status = 'open' and t.assigned_to is null and e.source = 'routine' and e.role = p_role
            order by e.created_at desc loop
    continue when x.nth = 1;
    -- the newest of the older ones carries its text over; it already holds what came before it
    if x.nth = 2 then
      update tasks set detail = left(coalesce(detail, '') || E'\n\nThe round before: ' || coalesce(x.detail, ''), 6000), updated_at = now() where id = x.keep_id;
    end if;
    update agent_escalations set task_id = x.keep_id where task_id = x.id;
    update tasks set status = 'cancelled', completed_at = now(), completion_note = 'Replaced by the newer daily round, which keeps its text (7510)', updated_at = now()
     where id = x.id;
    n := n + 1;
  end loop;
  return n;
end $$;

select pg_temp.patch_fn('app.agent_op_pre7293(text, text, jsonb, text)'::regprocedure,
  $o$  if e.source in ('staff', 'undo') and e.asked_by is not null then$o$,
  $n$  if e.source = 'routine' and v_task is not null then perform app.agent_round_fold(e.role); end if;   -- 7510
  if e.source in ('staff', 'undo') and e.asked_by is not null then$n$);

-- ================================================================ 3. the 2 days of a hand-back count from its last note
select pg_temp.patch_fn('app.job_todo_sweep_pre7310(timestamptz)'::regprocedure,
  $o$     and coalesce(t.due_at, t.created_at) < p_now - app.todo_expires_after(t.task_type);$o$,
  $n$     and coalesce(t.due_at, t.created_at) < p_now - app.todo_expires_after(t.task_type)
     and not (t.task_type in ('agent_handback', 'agent_failed')   -- 7510: a newer note keeps it open
              and exists (select 1 from agent_escalations e where e.task_id = t.id and e.finished_at >= p_now - app.todo_expires_after(t.task_type)));$n$);

-- ================================================================ 4. once now
create function app.visitor_followup_fold() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  x record;
  n integer := 0;
begin
  for x in with one as (
             select distinct on (t.id) t.id, t.title, t.queue, t.assigned_to, t.created_at, app.visitor_signal_person(g.id) as who
               from tasks t join visitor_signals g on g.task_id = t.id
              where t.task_type = 'visitor_follow_up' and t.status = 'open' and t.booking_id is null
              order by t.id, g.first_at)
           select id, title, first_value(id) over (partition by who, queue, assigned_to order by created_at desc, id) as keep_id
             from one where who is not null order by created_at desc loop
    continue when x.id = x.keep_id;
    update tasks set detail = left(coalesce(detail, '') || E'\nAlso: ' || x.title || '.', 4000), updated_at = now() where id = x.keep_id;
    update visitor_signals set task_id = x.keep_id where task_id = x.id;
    update tasks set status = 'cancelled', completed_at = now(), completion_note = 'Folded into the newer follow-up of the same person (7510)', updated_at = now()
     where id = x.id;
    n := n + 1;
  end loop;
  return n;
end $$;

do $$
declare f regprocedure;
begin
  foreach f in array array['app.visitor_signal_person(uuid)', 'app.visitor_followup_join(uuid, text, timestamptz)', 'app.agent_round_fold(text)', 'app.visitor_followup_fold()']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

select app.visitor_followup_fold();
select app.agent_round_fold(role) from agent_roles;
