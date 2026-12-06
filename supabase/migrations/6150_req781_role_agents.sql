-- 6130 (REQ-781, REQ-681; owner Nov 30 and Dec 4): role agents for escalations. The site's own model answers first (live
-- chat, auto-replies). When it hands a customer to a person, an agent for that staff role (customer service, sales, fleet,
-- finance, growth, general Admin) may pick the escalation up. The agents run on the office PC (office-agent/ in the repo) in
-- Claude Code on the owner's Claude subscription: no API key, no pay per use (REQ-681, Dec 4 10:16). They work through the
-- Admin connector (every call already logged with the values before and after, as the agent's own Admin account) and the
-- browser only when the connector cannot do a step. Money out stays an Admin To do for a person.
--   1. agent_roles: one row per role: which Admin account is the agent, on or off, an extra note for its brief, an hourly cap.
--   2. agent_escalations: the queue and the log. Sources: the live chat (escalated), the auto-reply (handoff), a person (Ask an
--      agent, on the Admin Agents page and in the staff portal), or an undo of an earlier run. One open item per source.
--   3. server_agent_op: the runner's four steps (next, finish, ask, alive) behind the agent's own API key.
--   4. The pages' reads and writes (server_agent_overview, _ask, _set_role, _cancel, _retry).
--   5. The academy (Abbas, Dec 5: "put them through the academy"): each agent takes the quiz of the academy path of its role (the
--      same sections and questions a person in that role takes), through its own account, and an agent can only be switched on once
--      it passed every section of its path. Its lessons are also its handbook: the runner puts them in every run.
--   6. A hand-back or a failure opens a To do in the role's queue (agent_handback, agent_failed), with the notices every To do has.
--      A person who asked gets a notice with the answer (staff_agent_answer).
-- Admin or staff only; no renter, owner or investor reads any of it. Tests: supabase/tests/99_req781_role_agents.sql.

create sequence if not exists agent_number_seq start 1001;

create table agent_roles (
  role         text primary key check (role in ('cs', 'sales', 'fleet', 'finance', 'growth', 'admin')),
  label        text not null,
  queue        text not null check (queue in ('cs', 'sales', 'fleet', 'finance', 'admin')),
  user_id      uuid references users (id) on delete set null,
  enabled      boolean not null default false,
  note         text check (length(note) <= 2000),
  max_per_hour integer not null default 12 check (max_per_hour between 1 and 120),
  updated_at   timestamptz not null default now(),
  updated_by   uuid references users (id) on delete set null
);
comment on table agent_roles is '6130 (REQ-781): the role agents. user_id is the agent''s own Admin account (its API key is what the office PC uses). Off by default: nothing is queued for a role that is off.';
insert into agent_roles (role, label, queue) values
  ('cs', 'Customer service', 'cs'), ('sales', 'Sales', 'sales'), ('fleet', 'Fleet', 'fleet'),
  ('finance', 'Finance', 'finance'), ('growth', 'Growth', 'admin'), ('admin', 'General Admin tasks', 'admin');

create table agent_escalations (
  id          uuid primary key default gen_random_uuid(),
  number      text not null unique default ('AG-' || nextval('agent_number_seq')),
  role        text not null references agent_roles (role),
  source      text not null check (source in ('chat', 'auto_reply', 'staff', 'undo')),
  source_ref  text,
  title       text not null check (length(title) between 1 and 200),
  detail      text check (length(detail) <= 4000),
  priority    integer not null default 3 check (priority between 1 and 5),
  status      text not null default 'queued' check (status in ('queued', 'running', 'done', 'handed_back', 'failed', 'cancelled')),
  attempts    integer not null default 0,
  asked_by    uuid references users (id) on delete set null,
  claimed_by  uuid references users (id) on delete set null,
  claimed_at  timestamptz,
  finished_at timestamptz,
  outcome     text check (length(outcome) <= 4000),
  actions     jsonb not null default '[]'::jsonb,
  task_id     uuid,
  created_at  timestamptz not null default now()
);
comment on table agent_escalations is '6130 (REQ-781): the escalation queue and the log of what each agent did (actions: the agent''s Admin connector calls during its run, with the values before and after).';
create index on agent_roles (user_id);
create index on agent_roles (updated_by);
create index on agent_escalations (asked_by);
create index on agent_escalations (claimed_by);
create unique index agent_escalations_one_open on agent_escalations (role, source, source_ref) where source_ref is not null and status in ('queued', 'running');
create index agent_escalations_next on agent_escalations (role, priority, created_at) where status = 'queued';
create index agent_escalations_recent on agent_escalations (created_at desc);

insert into notification_catalogue (code, audience, also_sent_to, category, subject, preheader, has_email, priority, emitted_by, link_path, push_topic)
values ('staff_agent_answer', 'staff_va_cs', '{}'::text[], 'transactional', 'An agent answered: {{title}}', '{{outcome}}', false, 3, 'app.agent_finish (6130)', '/staff/agents', 'messages')
on conflict (code) do nothing;

-- ================================================================ 1. which role an escalation belongs to
create function app.agent_role_for(p_text text) returns text
language sql immutable as $$
  select case
    when p_text ~* '(refund|deposit|payment|paid|charge|invoice|e-?transfer|billing|owe)' then 'finance'
    when p_text ~* '(damage|accident|breakdown|broke|flat tire|tow|collision|crash|dashboard light|pickup|drop.?off|keys?)' then 'fleet'
    when p_text ~* '(quote|price|rate|offer|book|reserve|availab|how much|discount|promo)' then 'sales'
    else 'cs' end
$$;

-- the academy path of each role (academy_paths): a sales agent takes the remote Sales path
create function app.agent_path(p_role text) returns text
language sql immutable as $$
  select case p_role when 'sales' then 'sales_remote' else p_role end
$$;
-- every section of the role's path passed by the agent's account
create function app.agent_academy(p_role text, p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('path', app.agent_path(p_role),
    'sections', (select count(*) from academy_path_sections ps where ps.path_code = app.agent_path(p_role)),
    'passed', (select count(*) from academy_path_sections ps where ps.path_code = app.agent_path(p_role) and p_user is not null and app.academy_passed(p_user, ps.section_id)))
$$;

-- ================================================================ 2. the queue
create function app.agent_enqueue(p_role text, p_source text, p_ref text, p_title text, p_detail text default null, p_by uuid default null, p_priority integer default 3)
returns uuid language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r agent_roles; v_id uuid;
begin
  select * into r from agent_roles where role = p_role;
  if r.role is null or not r.enabled or r.user_id is null then return null; end if;
  insert into agent_escalations (role, source, source_ref, title, detail, priority, asked_by)
  values (p_role, p_source, nullif(p_ref, ''), left(btrim(p_title), 200), left(p_detail, 4000), p_priority, p_by)
  on conflict (role, source, source_ref) where source_ref is not null and status in ('queued', 'running') do nothing
  returning id into v_id;
  return v_id;
end $$;

create function app.agent_chat_escalated() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.agent_enqueue(app.agent_role_for(coalesce(new.human_reason, '')), 'chat', new.id::text,
    'Live chat ' || new.number || ' needs a person',
    format('Live chat %s (id %s) was handed to a person: %s. Read the whole conversation with list_chats (conversation %s) before you answer.', new.number, new.id, coalesce(new.human_reason, 'no reason given'), new.number));
  return null;
exception when others then
  raise warning 'agent queue: chat % not queued: %', new.id, sqlerrm;
  return null;
end $$;
create trigger chat_conversations_agent_queue after update of escalated on chat_conversations for each row
  when (new.escalated and not old.escalated) execute function app.agent_chat_escalated();

create function app.agent_auto_reply_handoff() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.agent_enqueue(app.agent_role_for(coalesce(new.question, '')), 'auto_reply', new.id::text,
    'A ' || new.channel || ' question needs a person',
    format('The site''s assistant could not answer a %s message (auto reply %s, reason: %s). The customer asked: %s. Find the conversation with list_comms or list_chats, read it, and answer or hand it back.',
           new.channel, new.id, coalesce(new.reason, 'none'), coalesce(new.question, '(not kept)')));
  return null;
exception when others then
  raise warning 'agent queue: auto reply % not queued: %', new.id, sqlerrm;
  return null;
end $$;
create trigger auto_replies_agent_queue after insert on auto_replies for each row
  when (new.status = 'handoff' and new.channel <> 'chat') execute function app.agent_auto_reply_handoff();

-- ================================================================ 3. the runner (the agent's own API key)
-- a lesson's scenes as plain text: the caption and the words each scene says
create function app.agent_lesson_text(p_scenes jsonb) returns text
language sql immutable as $$
  select coalesce(string_agg(trim(both ' ' from coalesce(sc ->> 'caption', '') || ': ' || coalesce(sc ->> 'say', '')), E'\n' order by ord), '')
    from jsonb_array_elements(case when jsonb_typeof(p_scenes) = 'array' then p_scenes else '[]'::jsonb end) with ordinality as t(sc, ord)
$$;

create function app.agent_op(p_hash text, p_op text, p_args jsonb, p_client text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  chk jsonb; k api_keys; r agent_roles; e agent_escalations;
  v_out text; v_actions jsonb; v_task uuid; v_n integer; sec academy_sections; ls record;
begin
  if p_op not in ('next', 'finish', 'alive', 'handbook', 'academy', 'academy_submit') then return jsonb_build_object('ok', false, 'status', 400, 'error', 'Unknown step'); end if;
  chk := app.api_key_check(p_hash, 'admin:write', 'agent_' || p_op, a - 'summary', p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  select * into r from agent_roles where user_id = k.user_id;
  if r.role is null then return jsonb_build_object('ok', false, 'status', 403, 'error', 'This key is not the account of a role agent (Admin > Agents).'); end if;

  if p_op = 'alive' then
    return jsonb_build_object('ok', true, 'role', r.role, 'label', r.label, 'note', r.note, 'enabled', r.enabled, 'academy', app.agent_academy(r.role, k.user_id));
  end if;

  -- the academy: the next section of the role's path not passed yet (its lessons as text, its questions without the answers), and the quiz
  if p_op = 'academy' then
    select s.* into sec from academy_path_sections ps join academy_sections s on s.id = ps.section_id
     where ps.path_code = app.agent_path(r.role) and not app.academy_passed(k.user_id, s.id) order by ps.sort limit 1;
    if sec.id is null then return jsonb_build_object('ok', true, 'section', null, 'academy', app.agent_academy(r.role, k.user_id)); end if;
    return jsonb_build_object('ok', true, 'academy', app.agent_academy(r.role, k.user_id), 'pass_bps', (app.settings()).academy_pass_bps,
      'section', jsonb_build_object('slug', sec.slug, 'title', sec.title,
        'lessons', (select coalesce(jsonb_agg(jsonb_build_object('title', l.title, 'text', app.agent_lesson_text(l.scenes)) order by l.sort), '[]'::jsonb) from academy_lessons l where l.section_id = sec.id),
        'questions', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'prompt', q.prompt, 'options', q.options) order by q.sort), '[]'::jsonb) from academy_questions q where q.section_id = sec.id)));
  end if;
  if p_op = 'academy_submit' then
    select * into sec from academy_sections where slug = a ->> 'section';
    if sec.id is null or not exists (select 1 from academy_path_sections ps where ps.section_id = sec.id and ps.path_code = app.agent_path(r.role)) then
      return jsonb_build_object('ok', false, 'status', 404, 'error', 'That section is not on this role''s path.');
    end if;
    for ls in select id from academy_lessons where section_id = sec.id loop perform app.academy_viewed(k.user_id, jsonb_build_object('lesson', ls.id)); end loop;
    return jsonb_build_object('ok', true, 'result', app.academy_quiz_submit(k.user_id, jsonb_build_object('section', sec.slug, 'answers', coalesce(a -> 'answers', '{}'::jsonb))),
      'academy', app.agent_academy(r.role, k.user_id));
  end if;
  -- the handbook: every lesson of the role's path as plain text, put in front of every run
  if p_op = 'handbook' then
    return jsonb_build_object('ok', true, 'text', left((
      select coalesce(string_agg('## ' || s.title || E'\n' || (select coalesce(string_agg('### ' || l.title || E'\n' || app.agent_lesson_text(l.scenes), E'\n' order by l.sort), '') from academy_lessons l where l.section_id = s.id), E'\n\n' order by ps.sort), '')
        from academy_path_sections ps join academy_sections s on s.id = ps.section_id where ps.path_code = app.agent_path(r.role)), 150000));
  end if;
  if not r.enabled then return jsonb_build_object('ok', false, 'status', 403, 'error', 'This agent is switched off (Admin > Agents).'); end if;

  if p_op = 'next' then
    -- a run that never finished (the PC went off) goes back in the queue twice, then fails
    update agent_escalations set status = case when attempts >= 3 then 'failed' else 'queued' end,
           outcome = case when attempts >= 3 then 'The agent stopped three times before it finished.' else outcome end,
           finished_at = case when attempts >= 3 then now() end
     where role = r.role and status = 'running' and claimed_at < now() - interval '30 minutes';
    select count(*) into v_n from agent_escalations where role = r.role and claimed_at > now() - interval '1 hour';
    if v_n >= r.max_per_hour then return jsonb_build_object('ok', true, 'item', null, 'why', 'hourly cap reached'); end if;
    select * into e from agent_escalations where role = r.role and status = 'queued' order by priority, created_at limit 1 for update skip locked;
    if e.id is null then return jsonb_build_object('ok', true, 'item', null); end if;
    update agent_escalations set status = 'running', claimed_by = k.user_id, claimed_at = now(), attempts = attempts + 1 where id = e.id returning * into e;
    return jsonb_build_object('ok', true, 'role', r.role, 'label', r.label, 'note', r.note,
      'item', jsonb_build_object('id', e.id, 'number', e.number, 'source', e.source, 'title', e.title, 'detail', e.detail, 'priority', e.priority, 'attempt', e.attempts));
  end if;

  -- finish: done, hand_back (a person must), or failed
  select * into e from agent_escalations where id = case when a ->> 'id' ~* '^[0-9a-f-]{36}$' then (a ->> 'id')::uuid end for update;
  if e.id is null or e.claimed_by is distinct from k.user_id or e.status <> 'running' then
    return jsonb_build_object('ok', false, 'status', 404, 'error', 'That item is not running for this agent.');
  end if;
  if a ->> 'result' not in ('done', 'hand_back', 'failed') then return jsonb_build_object('ok', false, 'status', 400, 'error', 'result must be done, hand_back or failed'); end if;
  v_out := left(coalesce(nullif(btrim(a ->> 'summary'), ''), 'No summary given.'), 4000);
  select coalesce(jsonb_agg(jsonb_build_object('at', c.created_at, 'tool', c.tool, 'target', c.target, 'ok', c.ok, 'error', c.error, 'before', c.before, 'after', c.after, 'args', c.args)
                           order by c.created_at), '[]'::jsonb)
    into v_actions
    from (select * from api_calls where user_id = k.user_id and created_at >= e.claimed_at and tool not like 'agent\_%' and tool <> 'whoami'
           order by created_at limit 150) c;
  if a ->> 'result' in ('hand_back', 'failed') then
    v_task := app.raise_task(case when a ->> 'result' = 'failed' then 'agent_failed' else 'agent_handback' end,
      case when a ->> 'result' = 'failed' then 'Agent could not finish: ' else 'An agent needs a person: ' end || e.title,
      format('%s (%s, from the %s agent). %s', e.number, e.source, r.label, v_out), null, null, null, null, 'agent_escalations', e.id, null,
      case when a ->> 'result' = 'failed' then 'high' else null end, 'agent:' || e.id, r.queue, null, null);
  end if;
  update agent_escalations set status = case a ->> 'result' when 'done' then 'done' when 'hand_back' then 'handed_back' else 'failed' end,
         finished_at = now(), outcome = v_out, actions = v_actions, task_id = v_task where id = e.id;
  if e.source in ('staff', 'undo') and e.asked_by is not null then
    insert into notifications (user_id, code, title, body, url, entity, entity_id, dedupe_key)
    values (e.asked_by, 'staff_agent_answer', left('Agent ' || case a ->> 'result' when 'done' then 'answered: ' when 'hand_back' then 'needs a person: ' else 'could not finish: ' end || e.title, 200),
            left(v_out, 500), '/staff/agents', 'agent_escalation', e.id, 'agent_answer:' || e.id)
    on conflict (dedupe_key) do nothing;
  end if;
  return jsonb_build_object('ok', true, 'number', e.number, 'status', a ->> 'result', 'actions', jsonb_array_length(v_actions), 'todo', v_task);
end $$;

create function public.server_agent_op(p_hash text, p_op text, p_args jsonb, p_client text default null) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.agent_op(p_hash, p_op, p_args, p_client) $$;

-- ================================================================ 4. the pages
-- Admin sees every item and the setup; staff see only what they asked.
create function app.agent_overview(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_admin boolean := app.user_is_admin(p_user);
begin
  if not v_admin and not app.is_staff(p_user) then raise exception 'Only staff may use the agents' using errcode = '42501'; end if;
  return jsonb_build_object(
    'admin', v_admin,
    'admins', case when v_admin then (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', coalesce(nullif(btrim(u.full_name), ''), u.email)) order by coalesce(nullif(btrim(u.full_name), ''), u.email)), '[]'::jsonb)
                                         from users u where app.user_is_admin(u.id)) else '[]'::jsonb end,
    'roles', (select coalesce(jsonb_agg(jsonb_build_object('role', r.role, 'label', r.label, 'enabled', r.enabled and r.user_id is not null, 'user_id', r.user_id,
        'agent', (select coalesce(nullif(btrim(u.full_name), ''), u.email) from users u where u.id = r.user_id),
        'note', case when v_admin then r.note end, 'max_per_hour', r.max_per_hour,
        'academy', app.agent_academy(r.role, r.user_id),
        'queued', (select count(*) from agent_escalations e where e.role = r.role and e.status = 'queued'),
        'running', (select count(*) from agent_escalations e where e.role = r.role and e.status = 'running'),
        'done_7d', (select count(*) from agent_escalations e where e.role = r.role and e.status = 'done' and e.finished_at > now() - interval '7 days'),
        'handed_back_7d', (select count(*) from agent_escalations e where e.role = r.role and e.status = 'handed_back' and e.finished_at > now() - interval '7 days'),
        'failed_7d', (select count(*) from agent_escalations e where e.role = r.role and e.status = 'failed' and e.finished_at > now() - interval '7 days'),
        'last_seen', (select max(c.created_at) from api_calls c where c.user_id = r.user_id)) order by r.label), '[]'::jsonb) from agent_roles r),
    'items', (select coalesce(jsonb_agg(x order by x ->> 'created_at' desc), '[]'::jsonb) from (
        select jsonb_build_object('id', e.id, 'number', e.number, 'role', e.role, 'source', e.source, 'title', e.title, 'detail', e.detail, 'status', e.status,
            'priority', e.priority, 'attempts', e.attempts, 'outcome', e.outcome, 'created_at', e.created_at, 'claimed_at', e.claimed_at, 'finished_at', e.finished_at,
            'asked_by', (select coalesce(nullif(btrim(u.full_name), ''), u.email) from users u where u.id = e.asked_by),
            'task_id', e.task_id, 'actions', case when v_admin then e.actions else '[]'::jsonb end,
            'action_count', jsonb_array_length(e.actions)) as x
          from agent_escalations e
         where v_admin or e.asked_by = p_user
         order by e.created_at desc limit 80) q));
end $$;

create function public.server_agent_overview(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.agent_overview(p_user) $$;

create function app.agent_ask(p_user uuid, p_role text, p_title text, p_detail text default null, p_source text default 'staff', p_ref text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r agent_roles; v_id uuid; v_n integer;
begin
  if not app.user_is_admin(p_user) and not app.is_staff(p_user) then raise exception 'Only staff may ask an agent' using errcode = '42501'; end if;
  select * into r from agent_roles where role = p_role;
  if r.role is null then raise exception 'Unknown agent' using errcode = '22023'; end if;
  if not r.enabled or r.user_id is null then raise exception 'The % agent is switched off (Admin > Agents)', r.label using errcode = '22023'; end if;
  if length(btrim(coalesce(p_title, ''))) < 3 then raise exception 'Say what the agent should do' using errcode = '22023'; end if;
  select count(*) into v_n from agent_escalations where asked_by = p_user and status in ('queued', 'running');
  if v_n >= 10 then raise exception 'You already have 10 requests waiting: wait for them to finish' using errcode = '22023'; end if;
  v_id := app.agent_enqueue(p_role, p_source, p_ref, p_title, p_detail, p_user, 2);
  if v_id is null then raise exception 'That request is already waiting' using errcode = '22023'; end if;
  return jsonb_build_object('id', v_id, 'number', (select number from agent_escalations where id = v_id));
end $$;
create function public.server_agent_ask(p_user uuid, p_role text, p_title text, p_detail text default null) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.agent_ask(p_user, p_role, p_title, p_detail) $$;

-- undo: the agent that did it is asked to reverse its logged changes with the before values, through the same previewed tools
create function app.agent_undo(p_admin uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare e agent_escalations; v_changes text;
begin
  perform app.assert_admin(p_admin);
  select * into e from agent_escalations where id = p_id;
  if e.id is null then raise exception 'Unknown item' using errcode = 'P0002'; end if;
  select string_agg(format('- %s on %s: before %s, after %s', x ->> 'tool', coalesce(x ->> 'target', '?'), coalesce(x ->> 'before', 'not logged'), coalesce(x ->> 'after', 'not logged')), E'\n')
    into v_changes from jsonb_array_elements(e.actions) x
   where (x ->> 'ok')::boolean and (x ->> 'tool') not like '%:preview' and (x ->> 'tool') !~ '^(list|get|whoami|car_|rep_|staff_onboarding_status|site_|heal_|townhall_status|search_)';
  if v_changes is null then raise exception 'This run changed nothing that can be undone' using errcode = '22023'; end if;
  return app.agent_ask(p_admin, e.role, 'Undo ' || e.number || ': ' || e.title,
    'A person asked you to reverse your changes from ' || e.number || '. Reverse each one with the same tool, preview first, setting the fields back to the logged before values. If a change cannot be reversed with a tool (money, a sent message, a signed paper), do not guess: hand it back and say which.' || E'\n' || v_changes,
    'undo', 'undo:' || e.id);
end $$;
create function public.server_agent_undo(p_admin uuid, p_id uuid) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.agent_undo(p_admin, p_id) $$;

create function app.agent_set_role(p_admin uuid, p_role text, p_user uuid, p_enabled boolean, p_note text, p_max integer) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_admin);
  if p_user is not null and not app.user_is_admin(p_user) then raise exception 'An agent signs in as an active Admin account (API access needs one): make that account an Admin first' using errcode = '22023'; end if;
  if exists (select 1 from agent_roles where user_id = p_user and role <> p_role) then raise exception 'That account is already the agent of another role' using errcode = '22023'; end if;
  if p_enabled and p_user is null then raise exception 'Choose the agent''s Admin account before you switch it on' using errcode = '22023'; end if;
  -- the academy first (Abbas, Dec 5): the agent passed every section of its role's path, with this account
  if p_enabled and (select (a ->> 'passed')::integer < (a ->> 'sections')::integer from (select app.agent_academy(p_role, p_user) a) x) then
    raise exception 'This agent has not passed the % academy yet: run the runner with --academy on the office PC first', p_role using errcode = '22023';
  end if;
  update agent_roles set user_id = p_user, enabled = coalesce(p_enabled, false), note = nullif(btrim(p_note), ''), max_per_hour = least(greatest(coalesce(p_max, 12), 1), 120),
         updated_at = now(), updated_by = p_admin where role = p_role;
  if not found then raise exception 'Unknown agent' using errcode = 'P0002'; end if;
  return jsonb_build_object('ok', true);
end $$;
create function public.server_agent_set_role(p_admin uuid, p_role text, p_user uuid, p_enabled boolean, p_note text default null, p_max integer default 12) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.agent_set_role(p_admin, p_role, p_user, p_enabled, p_note, p_max) $$;

create function app.agent_cancel(p_user uuid, p_id uuid, p_retry boolean default false) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare e agent_escalations; v_admin boolean := app.user_is_admin(p_user);
begin
  select * into e from agent_escalations where id = p_id;
  if e.id is null or not (v_admin or e.asked_by = p_user) then raise exception 'Unknown item' using errcode = 'P0002'; end if;
  if p_retry then
    if not v_admin then raise exception 'Only an Admin may retry' using errcode = '42501'; end if;
    if e.status not in ('failed', 'cancelled', 'handed_back') then raise exception 'Only a failed, cancelled or handed-back item can be retried' using errcode = '22023'; end if;
    update agent_escalations set status = 'queued', attempts = 0, claimed_by = null, claimed_at = null, finished_at = null where id = e.id;
  else
    if e.status not in ('queued', 'running') then raise exception 'It already finished' using errcode = '22023'; end if;
    update agent_escalations set status = 'cancelled', finished_at = now(), outcome = 'Cancelled by a person.' where id = e.id;
  end if;
  return jsonb_build_object('ok', true);
end $$;
create function public.server_agent_cancel(p_user uuid, p_id uuid, p_retry boolean default false) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.agent_cancel(p_user, p_id, p_retry) $$;

-- ================================================================ 5. rights and audit
alter table agent_roles enable row level security;
alter table agent_escalations enable row level security;
create policy admin_all on agent_roles for select to authenticated using (app.is_admin());
create policy admin_all on agent_escalations for select to authenticated using (app.is_admin());
revoke all on agent_roles, agent_escalations from public, anon, authenticated;
grant select on agent_roles, agent_escalations to authenticated;
grant all on agent_roles, agent_escalations to service_role;
create trigger audit_agent_roles after insert or update or delete on agent_roles for each row execute function app.audit_row();
create trigger audit_agent_escalations after insert or update or delete on agent_escalations for each row execute function app.audit_row('redact');

revoke all on function app.agent_path(text), app.agent_academy(text, uuid), app.agent_lesson_text(jsonb), app.agent_role_for(text), app.agent_enqueue(text, text, text, text, text, uuid, integer), app.agent_chat_escalated(), app.agent_auto_reply_handoff(),
  app.agent_op(text, text, jsonb, text), app.agent_overview(uuid), app.agent_ask(uuid, text, text, text, text, text), app.agent_undo(uuid, uuid),
  app.agent_set_role(uuid, text, uuid, boolean, text, integer), app.agent_cancel(uuid, uuid, boolean),
  public.server_agent_op(text, text, jsonb, text), public.server_agent_overview(uuid), public.server_agent_ask(uuid, text, text, text), public.server_agent_undo(uuid, uuid),
  public.server_agent_set_role(uuid, text, uuid, boolean, text, integer), public.server_agent_cancel(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function app.agent_path(text), app.agent_academy(text, uuid), app.agent_lesson_text(jsonb), app.agent_role_for(text), app.agent_enqueue(text, text, text, text, text, uuid, integer), app.agent_chat_escalated(), app.agent_auto_reply_handoff(),
  app.agent_op(text, text, jsonb, text), app.agent_overview(uuid), app.agent_ask(uuid, text, text, text, text, text), app.agent_undo(uuid, uuid),
  app.agent_set_role(uuid, text, uuid, boolean, text, integer), app.agent_cancel(uuid, uuid, boolean),
  public.server_agent_op(text, text, jsonb, text), public.server_agent_overview(uuid), public.server_agent_ask(uuid, text, text, text), public.server_agent_undo(uuid, uuid),
  public.server_agent_set_role(uuid, text, uuid, boolean, text, integer), public.server_agent_cancel(uuid, uuid, boolean) to service_role;

-- the two trigger functions: the server role runs every function in app (06, 08, 09 tests)
revoke all on function app.agent_chat_escalated(), app.agent_auto_reply_handoff() from public, anon, authenticated;
grant execute on function app.agent_chat_escalated(), app.agent_auto_reply_handoff() to service_role;
