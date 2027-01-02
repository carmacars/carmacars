-- 8012 (REQ-1560): a question an agent asks a person opens over the whole screen. The question and its answer are 8011's
-- (agent_questions, server_agent_questions, server_agent_question_answer): who may see one is decided there and nowhere else.
-- Here: putting one off, the reads and answers of the pages, and the page an alert about one opens.

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '8012: % no longer holds: %', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;

-- put off, per person: it hides the question for that person only
create table public.agent_question_snoozes (
  question_id uuid not null references public.agent_questions(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  until timestamptz not null,
  put_off_at timestamptz not null default now(),
  primary key (question_id, user_id)
);
create index agent_question_snoozes_user on public.agent_question_snoozes (user_id);
alter table public.agent_question_snoozes enable row level security;
create policy admin_all on public.agent_question_snoozes for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on public.agent_question_snoozes from anon, authenticated;

-- the open questions of this person: a safety matter first, then the soonest needed. A put-off one says until when: at the latest
-- when its answer is needed, unless it was put off after that time. What was settled in the last quarter of an hour comes too, so a
-- screen that shows it can say who answered.
create function app.ask_list(p_user uuid) returns jsonb
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce(jsonb_agg(x.q || jsonb_build_object('mine', x.mine, 'off_until', case when x.off > now() then x.off end)
           order by x.q ->> 'status' <> 'open', (x.q ->> 'urgent')::boolean desc nulls last, (x.q ->> 'needed_by')::timestamptz nulls last, (x.q ->> 'asked_at')::timestamptz), '[]'::jsonb)
    from (select q.q, a.answered_by = p_user as mine,
                 (select case when s.put_off_at < a.needed_by then least(s.until, a.needed_by) else s.until end from agent_question_snoozes s where s.question_id = a.id and s.user_id = p_user) as off
            from jsonb_array_elements(public.server_agent_questions(p_user)) q(q) join agent_questions a on a.id = (q.q ->> 'id')::uuid
           where a.status = 'open' or a.answered_at > now() - interval '15 minutes') x
$$;

-- an answer. The first one counts: a later tap is refused with the name of who settled it.
create function app.ask_answer(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare r jsonb; v_text text := nullif(btrim(p ->> 'text'), '');
begin
  if nullif(p ->> 'key', '') is null and v_text is null then raise exception 'Tap an answer or type one' using errcode = 'P0001'; end if;
  r := public.server_agent_question_answer(p_user, (p ->> 'id')::uuid, nullif(p ->> 'key', ''), v_text, coalesce(nullif(p ->> 'via', ''), 'web'));
  if coalesce((r ->> 'already')::boolean, false) then
    raise exception '%', coalesce(nullif(r ->> 'answered_by', ''), 'Somebody else') || ' answered this first' || coalesce(': ' || nullif(r ->> 'answer_text', ''), '') using errcode = 'P0001';
  end if;
  return r;
end $$;

-- put off for this person: some minutes, or until the next 8 am in Toronto
create function app.ask_later(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v_id uuid := (p ->> 'id')::uuid; v_until timestamptz;
begin
  if not exists (select 1 from jsonb_array_elements(public.server_agent_questions(p_user)) q where q ->> 'id' = v_id::text and q ->> 'status' = 'open') then
    raise exception 'This question is settled already' using errcode = 'P0001'; end if;
  v_until := case p ->> 'for' when 'morning' then (((now() + interval '17 hours') at time zone 'America/Toronto')::date + time '08:00') at time zone 'America/Toronto'
    when '2h' then now() + interval '2 hours' else now() + interval '30 minutes' end;
  insert into agent_question_snoozes (question_id, user_id, until) values (v_id, p_user, v_until)
    on conflict (question_id, user_id) do update set until = excluded.until, put_off_at = now();
  return jsonb_build_object('ok', true, 'until', v_until);
end $$;

-- the pages' way in, at the start of the live door, no level deeper (scripts/check-migrations.mjs)
select pg_temp.patch_fn('app.door(uuid,text,text,text,jsonb)'::regprocedure, $q$
  if p_call = 'ops_do' and p_name = 'partner_car_answer' then$q$, $q$
  if (p_call = 'ops_read' and p_name = 'ask_list') or (p_call = 'ops_do' and p_name in ('ask_answer', 'ask_later')) then
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'ask_list' then app.ask_list(p_user) when 'ask_answer' then app.ask_answer(p_user, coalesce(p, '{}'::jsonb) - '_va') else app.ask_later(p_user, coalesce(p, '{}'::jsonb) - '_va') end;
  end if;
  if p_call = 'ops_do' and p_name = 'partner_car_answer' then$q$);

-- the page of an alert about a question
select pg_temp.patch_fn('app.staff_page_fns(text)'::regprocedure, $q$('^/staff/bookings$',$q$, $q$('^/staff/ask$', '{cs,finance,fleet,growth,sales}'),
('^/staff/field/ask$', '{field}'),
('^/staff/bookings$',$q$);
select pg_temp.patch_fn('app.agent_questions_for(uuid)'::regprocedure, $q$app.alert_target(p_user, v_admin, not v_admin, 'agent_questions', q.id)$q$,
  $q$app.alert_target(p_user, v_admin, not v_admin, q.entity, q.entity_id)$q$);   -- the button on the page opens the record
select pg_temp.patch_fn('app.alert_target(uuid,boolean,boolean,text,uuid,text,jsonb)'::regprocedure,
  $q$    return (select app.alert_target(p_user, p_admin, p_field_only, q.entity, q.entity_id, p_rule, p_payload) from agent_questions q where q.id = p_id);$q$,
  $q$    return case when p_id is null then null when p_admin then '/admin/ask' when p_field_only then '/staff/field/ask' else '/staff/ask' end || '?q=' || p_id;   -- 8012: the page with its answers$q$);
select pg_temp.patch_fn('app.alert_routes()'::regprocedure, $q$'^/admin/search$',$q$, $q$'^/admin/ask$', '^/staff/ask$', '^/staff/field/ask$', '^/admin/search$',$q$);
select pg_temp.patch_fn('app.alert_entity_kind(text)'::regprocedure, $q$in ('phone_activity',$q$, $q$in ('agent_questions', 'phone_activity',$q$);
select pg_temp.patch_fn('app.alert_entity_table(text)'::regprocedure, $q$select case p_entity when 'phone_activity'$q$, $q$select case p_entity when 'agent_questions' then 'agent_questions' when 'phone_activity'$q$);

-- the two alert rules of 8011: one alert per question, over once it is answered
update public.staff_alert_rules set over_when = 'answered', repeats = 'each' where rule in ('agent_question', 'agent_question_field');
select pg_temp.patch_fn('app.alert_over(app_events,timestamptz)'::regprocedure, $q$    elsif e.entity = 'phone_thread' and app.missed$q$,
  $q$    elsif e.entity = 'agent_questions' then
      return (select case when q.status <> 'open' then 'the question was answered' end from agent_questions q where q.id = e.entity_id);
    elsif e.entity = 'phone_thread' and app.missed$q$);

do $$
declare f text;
begin
  foreach f in array array['app.ask_list(uuid)', 'app.ask_answer(uuid,jsonb)', 'app.ask_later(uuid,jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
