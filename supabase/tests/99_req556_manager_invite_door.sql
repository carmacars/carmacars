-- 5993 (REQ-556): the website's call to manager_invite_account reaches the database function, for the service role only.
select test.suite('99 req556 manager invite door (5993)');
select test.ok('manager invite: public entry exists', to_regprocedure('public.manager_invite_account(uuid, jsonb)') is not null);
select test.ok('manager invite: the service role may call it', has_function_privilege('service_role', 'public.manager_invite_account(uuid, jsonb)', 'execute'));
select test.ok('manager invite: visitors and signed-in users may not', not has_function_privilege('anon', 'public.manager_invite_account(uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.manager_invite_account(uuid, jsonb)', 'execute'));

-- 99: migration 6150 (REQ-781, REQ-681). Role agents: the queue, the runner's steps behind the agent's own API key, hand-back
-- and failure To do's, the staff answer notice, escalations from the live chat, and undo. Fixtures start with "rq6150_".

select test.mk_user('rq6150_admin', 'admin');
select test.mk_user('rq6150_agent_cs', 'admin');
select test.mk_user('rq6150_agent_fin', 'admin');
select test.mk_user('rq6150_staff', 'va', 'cs');
select test.mk_user('rq6150_other', 'va', 'cs');
select test.mk_user('rq6150_plain', 'va', 'cs');

-- the agents' own API keys (the secret is only ever its sha-256)
insert into api_keys (user_id, name, prefix, key_hash, scopes)
values (test.id('rq6150_agent_cs'), 'rq6150 cs', 'ccak_rq6150a', encode(sha256('rq6150-secret-cs'::bytea), 'hex'), array['admin:read', 'admin:write']),
       (test.id('rq6150_agent_fin'), 'rq6150 fin', 'ccak_rq6150b', encode(sha256('rq6150-secret-fin'::bytea), 'hex'), array['admin:read', 'admin:write']),
       (test.id('rq6150_plain'), 'rq6150 plain', 'ccak_rq6150c', encode(sha256('rq6150-secret-plain'::bytea), 'hex'), array['admin:read', 'admin:write']);

-- the academy: an agent may be switched on only after it passed every section of its role's path, with its own account
create function pg_temp.agent_academy_pass(p_secret text) returns integer
language plpgsql as $$
declare h text := encode(sha256(convert_to(p_secret, 'UTF8')), 'hex'); r jsonb; a jsonb; n integer := 0; q record;
begin
  loop
    r := public.server_agent_op(h, 'academy', '{}', 'test');
    exit when r -> 'section' is null or jsonb_typeof(r -> 'section') = 'null';
    select coalesce(jsonb_object_agg(x.id::text, x.answer), '{}'::jsonb) into a from academy_questions x join academy_sections s on s.id = x.section_id where s.slug = r #>> '{section,slug}';
    r := public.server_agent_op(h, 'academy_submit', jsonb_build_object('section', r #>> '{section,slug}', 'answers', a), 'test');
    if not coalesce((r #>> '{result,passed}')::boolean, false) then raise exception 'section not passed: %', r; end if;
    n := n + 1;
    exit when n > 200;
  end loop;
  return n;
end $$;
-- the account is chosen first (switched off), then it takes the academy, then it is switched on
select public.server_agent_set_role(test.id('rq6150_admin'), 'cs', test.id('rq6150_agent_cs'), false);
select public.server_agent_set_role(test.id('rq6150_admin'), 'finance', test.id('rq6150_agent_fin'), false);
select test.eq('a switched off agent takes no work', (public.server_agent_op(encode(sha256('rq6150-secret-cs'::bytea), 'hex'), 'next', '{}', 'test') ->> 'ok')::boolean, false);
select test.throws('an agent cannot be switched on before its academy', $$ select public.server_agent_set_role(test.id('rq6150_admin'), 'cs', test.id('rq6150_agent_cs'), true) $$, 'academy');
-- an optional section counts as passed for every gate (3601)
select test.eq('alive says the academy is not passed', (public.server_agent_op(encode(sha256('rq6150-secret-cs'::bytea), 'hex'), 'alive', '{}', 'test') #>> '{academy,passed}')::integer,
  (select count(*)::integer from academy_path_sections ps join academy_sections s on s.id = ps.section_id where ps.path_code = 'cs' and s.optional));
select test.eq('a wrong answer does not pass a section', (public.server_agent_op(encode(sha256('rq6150-secret-cs'::bytea), 'hex'), 'academy_submit',
  jsonb_build_object('section', (select s.slug from academy_path_sections ps join academy_sections s on s.id = ps.section_id where ps.path_code = 'cs' order by ps.sort limit 1), 'answers',
  (select jsonb_object_agg(q.id::text, (q.answer + 1) % jsonb_array_length(q.options)) from academy_questions q join academy_sections s on s.id = q.section_id
    where s.slug = (select s2.slug from academy_path_sections ps2 join academy_sections s2 on s2.id = ps2.section_id where ps2.path_code = 'cs' order by ps2.sort limit 1))), 'test') #>> '{result,passed}')::boolean, false);
select test.ok('the handbook is the role''s lessons as text', length(public.server_agent_op(encode(sha256('rq6150-secret-cs'::bytea), 'hex'), 'handbook', '{}', 'test') ->> 'text') > 1000);
select test.ok('the cs agent passes its path', pg_temp.agent_academy_pass('rq6150-secret-cs') > 0);
select test.ok('the finance agent passes its path', pg_temp.agent_academy_pass('rq6150-secret-fin') > 0);
select test.eq('a passed path shows every section passed', (public.server_agent_op(encode(sha256('rq6150-secret-cs'::bytea), 'hex'), 'alive', '{}', 'test') #>> '{academy,passed}')::integer,
  (select count(*)::integer from academy_path_sections where path_code = 'cs'));

-- setup: Admin only; an agent is an active Admin account; one account, one role
select test.throws('staff may not set up an agent', $$ select public.server_agent_set_role(test.id('rq6150_staff'), 'cs', test.id('rq6150_agent_cs'), true) $$, 'Only an Admin');
select test.throws('a staff account cannot be an agent', $$ select public.server_agent_set_role(test.id('rq6150_admin'), 'cs', test.id('rq6150_staff'), true) $$, 'Admin account');
select test.throws('on without an account', $$ select public.server_agent_set_role(test.id('rq6150_admin'), 'cs', null, true) $$, 'Choose the agent');
select test.throws('asking a switched off agent', $$ select public.server_agent_ask(test.id('rq6150_staff'), 'cs', 'Check the rental', 'x') $$, 'switched off');
select public.server_agent_set_role(test.id('rq6150_admin'), 'cs', test.id('rq6150_agent_cs'), true, 'Be brief.', 5);
select public.server_agent_set_role(test.id('rq6150_admin'), 'finance', test.id('rq6150_agent_fin'), true);
select test.throws('one account is one role', $$ select public.server_agent_set_role(test.id('rq6150_admin'), 'sales', test.id('rq6150_agent_cs'), true) $$, 'already the agent');

-- the runner needs an enabled agent's key
select test.eq('a key that is no agent is refused',
  (public.server_agent_op(encode(sha256('rq6150-secret-plain'::bytea), 'hex'), 'next', '{}', 'test') ->> 'ok')::boolean, false);
select test.eq('an unknown secret is refused',
  (public.server_agent_op(encode(sha256('nope'::bytea), 'hex'), 'next', '{}', 'test') ->> 'status')::integer, 401);
select test.eq('alive names the role', public.server_agent_op(encode(sha256('rq6150-secret-cs'::bytea), 'hex'), 'alive', '{}', 'test') ->> 'role', 'cs');

-- a person asks; staff see only their own; an empty queue answers null
select public.server_agent_ask(test.id('rq6150_staff'), 'cs', 'Find the renter who called about CC-1', 'Phone ends 0000');
select public.server_agent_ask(test.id('rq6150_other'), 'cs', 'Check the plate of a car', null);
select test.eq('staff see their own request only', jsonb_array_length(public.server_agent_overview(test.id('rq6150_staff')) -> 'items'), 1);
select test.eq('an Admin sees every request', jsonb_array_length(public.server_agent_overview(test.id('rq6150_admin')) -> 'items'), 2);
select test.eq('staff never see the setup note', public.server_agent_overview(test.id('rq6150_staff')) #>> '{roles,0,note}' is null, true);

-- next claims one, in order; the other agent's queue stays out of reach
do $$
declare r jsonb; h text := encode(sha256('rq6150-secret-cs'::bytea), 'hex'); f text := encode(sha256('rq6150-secret-fin'::bytea), 'hex');
begin
  r := public.server_agent_op(h, 'next', '{}', 'test');
  perform test.eq('next claims the first request', r #>> '{item,title}', 'Find the renter who called about CC-1');
  perform test.ok('REQ-1497: the item comes with the list of our cars', r ->> 'cars' like 'OUR CARS, from the site''s records of %');
  perform test.eq('the finance agent gets nothing from the cs queue', public.server_agent_op(f, 'next', '{}', 'test') -> 'item', 'null'::jsonb);
  -- a call the agent made through the connector during the run is in the log
  insert into api_calls (key_id, user_id, tool, target, args, before, after, ok, client)
  select k.id, k.user_id, 'update_booking', 'CC-1', '{}', '{"notes": "a"}', '{"notes": "b"}', true, 'test' from api_keys k where k.key_hash = h;
  r := public.server_agent_op(h, 'finish', jsonb_build_object('id', r #>> '{item,id}', 'result', 'done', 'summary', 'Found him: CC-1.'), 'test');
  perform test.eq('finish done', r ->> 'status', 'done');
  perform test.eq('the run logged the connector call', (select jsonb_array_length(actions) from agent_escalations where title like 'Find the renter%'), 1);
end $$;
-- REQ-1529 (7951): "Why am I getting a bunch of agent answered alerts": a finished task is on the Agent desk, and alerts nobody
select test.ok('REQ-1529: a finished agent task alerts nobody, and its answer is on the Agent desk',
  not exists (select 1 from notifications where code = 'staff_agent_answer')
  and exists (select 1 from agent_escalations where title like 'Find the renter%' and status = 'done' and outcome like 'Found him%' and asked_by = test.id('rq6150_staff')));
select test.eq('staff cannot cancel another person''s request', (select count(*)::integer from agent_escalations where status = 'queued' and asked_by = test.id('rq6150_other')), 1);
select test.throws('staff cannot cancel another person''s request', format($$ select public.server_agent_cancel(%L, %L) $$, test.id('rq6150_staff'),
  (select id from agent_escalations where asked_by = test.id('rq6150_other'))), 'Unknown item');

-- undo asks the same agent to reverse the logged change
select test.throws('staff may not undo', format($$ select public.server_agent_undo(%L, %L) $$, test.id('rq6150_staff'), (select id from agent_escalations where title like 'Find the renter%')), 'Only an Admin');
select public.server_agent_undo(test.id('rq6150_admin'), (select id from agent_escalations where title like 'Find the renter%'));
select test.ok('the undo is queued with the before values', exists (select 1 from agent_escalations where source = 'undo' and status = 'queued' and detail like '%"notes": "a"%'));
select test.throws('one undo at a time', format($$ select public.server_agent_undo(%L, %L) $$, test.id('rq6150_admin'), (select id from agent_escalations where title like 'Find the renter%')), 'already waiting');

-- hand back and failure open To do's in the role's queue
do $$
declare r jsonb; h text := encode(sha256('rq6150-secret-cs'::bytea), 'hex');
begin
  r := public.server_agent_op(h, 'next', '{}', 'test');   -- the other request (priority 2, older first)
  r := public.server_agent_op(h, 'finish', jsonb_build_object('id', r #>> '{item,id}', 'result', 'hand_back', 'summary', 'Needs a refund decision.'), 'test');
  perform test.ok('a hand-back opens a To do in the cs queue', (select count(*) from tasks where queue = 'cs' and task_type = 'agent_handback' and title like 'An agent needs a person:%') = 1);
  r := public.server_agent_op(h, 'next', '{}', 'test');
  perform test.eq('the undo comes next', r #>> '{item,source}', 'undo');
  r := public.server_agent_op(h, 'finish', jsonb_build_object('id', r #>> '{item,id}', 'result', 'failed', 'summary', 'The tool refused.'), 'test');
  perform test.ok('a failure opens a high To do', (select count(*) from tasks where task_type = 'agent_failed' and priority = 'high') = 1);
  perform test.eq('a finished item cannot finish twice', (public.server_agent_op(h, 'finish', jsonb_build_object('id', (select id from agent_escalations where status = 'failed'), 'result', 'done'), 'test') ->> 'status')::integer, 404);
end $$;
-- 6340 (REQ-856): the spend alert opens one Admin To do for each level and credit period
do $$
declare h text := encode(sha256('rq6150-secret-cs'::bytea), 'hex'); r jsonb;
begin
  r := public.server_agent_op(h, 'spend', '{"level":"pause","spent":181.5,"credit":200,"period":"2026-12-01"}', 'test');
  perform test.ok('the pause alert opens a high Admin To do', (r ->> 'ok')::boolean and (select count(*) from tasks where task_type = 'agent_handback' and queue = 'admin' and title like 'Agents paused:%' and priority = 'high') = 1);
  perform public.server_agent_op(h, 'spend', '{"level":"pause","spent":182,"credit":200,"period":"2026-12-01"}', 'test');
  perform test.eq('the same level and period is one To do', (select count(*)::integer from tasks where task_type = 'agent_handback' and title like 'Agents paused:%'), 1);
  perform test.eq('a bad level is refused', (public.server_agent_op(h, 'spend', '{"level":"x"}', 'test') ->> 'status')::integer, 400);
end $$;
select test.ok('a failed item can be retried by an Admin', public.server_agent_cancel(test.id('rq6150_admin'), (select id from agent_escalations where status = 'failed'), true) ->> 'ok' = 'true');
select test.throws('staff may not retry', format($$ select public.server_agent_cancel(%L, %L, true) $$, test.id('rq6150_other'), (select id from agent_escalations where asked_by = test.id('rq6150_other'))), 'Only an Admin');

-- the hourly cap (5 for cs): claims in the last hour count
update agent_escalations set claimed_at = now() where role = 'cs' and claimed_at is not null;
insert into agent_escalations (role, source, title, status, claimed_at) select 'cs', 'todo', 'rq6150 cap ' || g, 'done', now() from generate_series(1, 5) g;
begin;
savepoint cap7891;
update agent_escalations set status = 'cancelled' where role = 'cs' and status = 'queued';
insert into agent_escalations (role, source, title, priority) values ('cs', 'todo', 'rq6150 capped to do', 1);
select test.eq('the hourly cap holds the agent''s own work back', public.server_agent_op(encode(sha256('rq6150-secret-cs'::bytea), 'hex'), 'next', '{}', 'test') ->> 'why', 'hourly cap reached');
insert into agent_escalations (role, source, title, priority) values ('cs', 'inbox', 'rq6150 customer waits', 2);
select test.eq('REQ-1464 (7891): a customer who waits never waits for the hourly cap', public.server_agent_op(encode(sha256('rq6150-secret-cs'::bytea), 'hex'), 'next', '{}', 'test') #>> '{item,title}', 'rq6150 customer waits');
rollback to savepoint cap7891;
update agent_escalations set claimed_at = now() - interval '2 hours' where role = 'cs' and title like 'rq6150 cap %';
insert into agent_escalations (role, source, title, status, claimed_at) select 'cs', 'inbox', 'rq6150 answered ' || g, 'done', now() from generate_series(1, 20) g;
update agent_escalations set status = 'cancelled' where role = 'cs' and status = 'queued';
insert into agent_escalations (role, source, title, priority) values ('cs', 'todo', 'rq6150 a to do after 20 answers', 1);
select test.eq('REQ-1464 (7891): answers to customers do not use up the cap', public.server_agent_op(encode(sha256('rq6150-secret-cs'::bytea), 'hex'), 'next', '{}', 'test') #>> '{item,title}', 'rq6150 a to do after 20 answers');
update agent_escalations set source_ref = 'r:rq7891@' || title where title like 'rq6150 answered %';
insert into agent_escalations (role, source, source_ref, title, priority) values ('cs', 'inbox', 'r:rq7891@21', 'rq6150 the 21st message', 1), ('cs', 'inbox', 'r:other@1', 'rq6150 another customer', 2);
select test.eq('REQ-1464 (7891): a conversation with 20 runs today rests, the next customer goes first', public.server_agent_op(encode(sha256('rq6150-secret-cs'::bytea), 'hex'), 'next', '{}', 'test') #>> '{item,title}', 'rq6150 another customer');
update agent_escalations set claimed_at = now() - interval '2 minutes' where role = 'cs' and title = 'rq6150 another customer';
select test.eq('REQ-1464 (7893): an item lost in a restart goes to the agent again at once', public.server_agent_op(encode(sha256('rq6150-secret-cs'::bytea), 'hex'), 'next', '{}', 'test') #>> '{item,title}', 'rq6150 another customer');
rollback;

-- the live chat: an escalation lands in the role the reason names
do $$
declare c uuid;
begin
  insert into chat_conversations (name, status) values ('rq6150 visitor', 'waiting') returning id into c;
  update chat_conversations set escalated = true, human_reason = 'asked about a refund of the deposit' where id = c;
  perform test.ok('REQ-1480: a refund chat goes to customer service, which can answer it', exists (select 1 from agent_escalations where role = 'cs' and source = 'chat' and source_ref = c::text and status = 'queued'));
  update chat_conversations set escalated = false where id = c;
  update chat_conversations set escalated = true where id = c;
  perform test.eq('one open item for the same chat', (select count(*)::integer from agent_escalations where source = 'chat' and source_ref = c::text), 1);
end $$;
select test.eq('roles by words: damage is fleet', app.agent_role_for('There was an accident'), 'fleet');
select test.eq('roles by words: a quote is sales', app.agent_role_for('How much for a week?'), 'sales');
select test.eq('roles by words: anything else is customer service', app.agent_role_for('hello'), 'cs');

-- a role switched off queues nothing
select public.server_agent_set_role(test.id('rq6150_admin'), 'finance', test.id('rq6150_agent_fin'), false);
select test.eq('an off agent queues nothing', app.agent_enqueue('finance', 'staff', 'x', 'Something'), null::uuid);

-- 6341 (REQ-856): Admin > Agents "Set up all agents": an account and a key for every role in one Admin step
select test.mk_user('rq856_admin', 'admin');
do $$
declare r jsonb; h jsonb := '{}'::jsonb; x text; n integer;
begin
  foreach x in array array['cs', 'sales', 'fleet', 'finance', 'growth'] loop
    h := h || jsonb_build_object(x, jsonb_build_object('hash', encode(sha256(('rq856-' || x)::bytea), 'hex'), 'prefix', 'cc_live_rq856'));
  end loop;
  perform test.throws('a staff member cannot set the agents up', format($q$ select public.server_agent_setup_make(%L, %L::jsonb) $q$, test.id('rq6150_staff'), h), '');
  r := public.server_agent_setup_make(test.id('rq856_admin'), h);
  perform test.eq('all five roles are set up (REQ-1564)', jsonb_array_length(r -> 'roles'), 5);
  perform test.eq('every role has an Admin account', (select count(*)::integer from agent_roles a where a.user_id is not null and app.user_is_admin(a.user_id)), 5);
  -- REQ-1558 (8010): a name for each agent, one place, never a teammate's; the account keeps the word the runner tells agents by
  perform test.eq('REQ-1558: five agents, five names', (select count(distinct name)::integer from agent_roles), 5);
  perform test.ok('REQ-1558: every made account is "Agent <name>, <job>"', (select bool_and(u.full_name = 'Agent ' || a.name || ', ' || a.job) from agent_roles a join users u on u.id = a.user_id where u.email like 'agent-%@agents.invalid'));
  perform public.server_agent_set_name(test.id('rq856_admin'), 'sales', 'Samira');
  perform test.ok('REQ-1558: a new name reaches the label and the account', (select a.label = 'Samira, ' || a.job and u.full_name = 'Agent ' || a.label from agent_roles a join users u on u.id = a.user_id where a.role = 'sales'));
  perform test.ok('REQ-1558: customers hear a name only when an Admin says so', (select not bool_or(name_shown) from agent_roles));
  perform test.ok('REQ-1558: before that a customer reads no "Agent wrote to you"', (select app.sender_for_customer(a.user_id) from agent_roles a where a.role = 'sales') is null and app.sender_for_customer(test.id('rq856_admin')) is not null);
  perform public.server_agent_set_name(test.id('rq856_admin'), 'sales', 'Samira', true);
  perform test.eq('REQ-1558: after it a customer reads the name', (select app.sender_for_customer(a.user_id) from agent_roles a where a.role = 'sales'), 'Samira');
  perform test.ok('REQ-1558: and then that agent''s only', (select bool_and(name_shown = (role = 'sales')) from agent_roles));
  perform test.throws('REQ-1558: two agents never share a name', format($q$ select public.server_agent_set_name(%L, 'fleet', 'samira') $q$, test.id('rq856_admin')), 'Another agent');
  update users set full_name = 'Zofia Probe' where id = test.id('rq6150_staff');
  perform test.throws('REQ-1558: nor the name of somebody on the team', format($q$ select public.server_agent_set_name(%L, 'fleet', 'Zofia') $q$, test.id('rq856_admin')), 'on the team');
  perform test.throws('REQ-1558: staff do not rename an agent', format($q$ select public.server_agent_set_name(%L, 'fleet', 'Nadia') $q$, test.id('rq6150_staff')), '');
  -- each agent may send an answer; the other limits of these two stay
  foreach x in array array['cs', 'sales', 'fleet', 'finance', 'growth'] loop
    perform test.ok('REQ-1558: ' || x || ' may answer', app.agent_guard(encode(sha256(('rq856-' || x)::bytea), 'hex'), 'reply_message', true) is null and app.agent_guard(encode(sha256(('rq856-' || x)::bytea), 'hex'), 'send_text', true) is null);
  end loop;
  perform test.eq('a new agent account has no sign-in address', (select count(*)::integer from users where email = 'agent-sales@agents.invalid'), 1);
  perform test.eq('every agent has one working key', (select count(*)::integer from api_keys k join agent_roles a on a.user_id = k.user_id where k.revoked_at is null and k.name like 'office agent %' and k.scopes @> array['admin:read', 'admin:write', 'bookings:read', 'requests:read', 'owners:read'] and cardinality(k.scopes) = 5), 5);
  perform test.eq('the key works as the agent', public.server_agent_op(encode(sha256('rq856-sales'::bytea), 'hex'), 'alive', '{}', 'test') ->> 'role', 'sales');
  select count(*) into n from users;
  perform public.server_agent_setup_make(test.id('rq856_admin'), jsonb_build_object('sales', jsonb_build_object('hash', encode(sha256('rq856-sales-2'::bytea), 'hex'), 'prefix', 'cc_live_rq856')));
  perform test.eq('the old key stops working', (public.server_agent_op(encode(sha256('rq856-sales'::bytea), 'hex'), 'alive', '{}', 'test') ->> 'status')::integer, 401);
  -- REQ-1330: a key made for one role leaves every other role's key working, and a new role stays off until it passes the academy
  perform test.eq('the key of a role that was not named still works', public.server_agent_op(encode(sha256('rq856-cs'::bytea), 'hex'), 'alive', '{}', 'test') ->> 'role', 'cs');
  -- REQ-1564 (8023): two agents are gone for good; their work has another agent
  perform test.throws('REQ-1564: the field agent can''t be switched on again', format($q$ select public.server_agent_set_role(%L, 'field', null, false) $q$, test.id('rq856_admin')), '%is gone%');
  perform test.eq('REQ-1564: the Agent desk shows five agents', jsonb_array_length(app.agent_overview_pre7294(test.id('rq856_admin')) -> 'roles'), 5);
  perform test.eq('REQ-1564: who has the work now', (select string_agg(app.agent_role_now(v.a, v.b), ',' order by v.i) from (values (1, 'field', 'x'), (2, 'admin', 'Match this toll'), (3, 'admin', 'Change the phone number of CC-1'), (4, 'admin', null), (5, 'sales', 'x')) v(i, a, b)), 'fleet,finance,cs,cs,sales');
  perform test.eq('the new key works', public.server_agent_op(encode(sha256('rq856-sales-2'::bytea), 'hex'), 'alive', '{}', 'test') ->> 'role', 'sales');
  perform test.eq('a second press makes no new accounts', (select count(*)::integer from users), n);
  -- 6343 (REQ-1071): the database holds an agent key to the agent limits
  foreach x in array array['record_payment', 'cancel_booking', 'set_setting', 'set_staff_functions', 'end_staff_access', 'hire_applicant', 'send_owner_agreement_reminder', 'insurer_invoice_send', 'waive_deposit', 'void_payment', 'move_deposit', 'airwallex_payment_link', 'create_invoice', 'publish_car', 'change_owner_terms', 'set_car_rates'] loop
    perform test.ok('the sales agent is refused ' || x, public.server_agent_guard(encode(sha256('rq856-sales-2'::bytea), 'hex'), x, false) is not null);
  end loop;
  perform test.ok('the sales agent may preview and confirm a booking update', public.server_agent_guard(encode(sha256('rq856-sales-2'::bytea), 'hex'), 'update_booking', true) is null);
  perform test.ok('the finance agent may still prepare a refund', public.server_agent_guard(encode(sha256('rq856-finance'::bytea), 'hex'), 'request_refund', true) is null);
  perform test.ok('a key that is not an agent is not held to it', public.server_agent_guard(encode(sha256('rq856-nobody'::bytea), 'hex'), 'set_setting', true) is null);
end $$;
-- 6405 (REQ-868, REQ-873): a team line carries the person's email and phone; only staff may add a salesperson, a manager or not
select test.mk_user('mi6405_renter', 'renter');
select test.mk_user('mi6405_staff', 'va', 'sales');
update users set phone = '+14165550166' where id = test.id('mi6405_staff');
select test.eq('team row: the email and phone are on the line', (app.team_row(test.id('mi6405_staff')) ->> 'phone'), '+14165550166');
select test.throws('invite: a person who is not staff cannot add a salesperson', format($$select app.manager_invite_account(%L, jsonb_build_object('user_id', gen_random_uuid(), 'email', 'x@example.test', 'full_name', 'X'))$$, test.id('mi6405_renter')), 'Only a staff member who finished onboarding%');
select app.manager_invite_account(test.id('mi6405_staff'), jsonb_build_object('user_id', test.id('mi6405_new'), 'email', 'mi6405_new@example.test', 'full_name', 'Mi New'));
select test.eq('invite: a staff member who is not a manager adds a salesperson under themselves', (select manager_id from staff_profiles where user_id = test.id('mi6405_new')), test.id('mi6405_staff'));

-- 6409 (REQ-880): a manager asks for a rate for their own team member; nothing changes until an Admin approves
select test.mk_user('cr6409_admin', 'admin');
select test.mk_user('cr6409_mgr', 'va', 'sales');
select test.mk_user('cr6409_mem', 'va', 'sales');
select test.mk_user('cr6409_other', 'va', 'sales');
update staff_profiles set is_manager = true where user_id = test.id('cr6409_mgr');
update staff_profiles set manager_id = test.id('cr6409_mgr') where user_id = test.id('cr6409_mem');
select test.throws('commission request: not a manager', format($$select app.commission_request_make(%L, jsonb_build_object('member', %L, 'percent', 12, 'reason', 'x'))$$, test.id('cr6409_other'), test.id('cr6409_mem')), 'Only a manager%');
select test.throws('commission request: not on their team', format($$select app.commission_request_make(%L, jsonb_build_object('member', %L, 'percent', 12, 'reason', 'x'))$$, test.id('cr6409_mgr'), test.id('cr6409_other')), 'That person is not on your team');
-- 7455 (REQ-1307): nobody asks a commission for a member who can earn none, percent or one-off
select test.mk_user('cr7455_fleet', 'va', 'fleet');
update staff_profiles set manager_id = test.id('cr6409_mgr') where user_id = test.id('cr7455_fleet');
select test.throws('commission request: a member who earns none', format($$select app.commission_request_make(%L, jsonb_build_object('member', %L, 'kind', 'one_off', 'amount', 50, 'reason', 'x'))$$, test.id('cr6409_mgr'), test.id('cr7455_fleet')), 'That person earns no commission%');
select test.throws('commission request: not their own rate', format($$select app.commission_request_make(%L, jsonb_build_object('member', %L, 'percent', 12, 'reason', 'x'))$$, test.id('cr6409_mgr'), test.id('cr6409_mgr')), 'Choose a member%');
select test.throws('commission request: above the Admin limit', format($$select app.commission_request_make(%L, jsonb_build_object('member', %L, 'percent', 60, 'reason', 'x'))$$, test.id('cr6409_mgr'), test.id('cr6409_mem')), 'The most you may ask for%');
select app.commission_request_make(test.id('cr6409_mgr'), jsonb_build_object('member', test.id('cr6409_mem'), 'percent', 12, 'reason', 'Strong month'));
select test.eq('commission request: pending and the rate has not changed', (select status || '/' || coalesce(sp.commission_bps::text, 'default') from commission_requests q join staff_profiles sp on sp.user_id = q.member_id where q.member_id = test.id('cr6409_mem')), 'pending/default');
select test.ok('commission request: an Admin To do names it', exists (select 1 from tasks t where t.task_type = 'commission_request' and t.related_id = (select id from commission_requests where member_id = test.id('cr6409_mem'))));
select test.throws('commission request: the manager cannot decide', format($$select app.commission_request_decide(%L, jsonb_build_object('id', (select id from commission_requests where member_id = %L), 'approve', true))$$, test.id('cr6409_mgr'), test.id('cr6409_mem')), '%');
select app.commission_request_decide(test.id('cr6409_admin'), jsonb_build_object('id', (select id from commission_requests where member_id = test.id('cr6409_mem')), 'approve', true));
select test.eq('commission request: approved, the rate is now the requested one', (select commission_bps from staff_profiles where user_id = test.id('cr6409_mem')), 1200);
select test.eq('commission request: the manager reads it as approved', (select (x ->> 'status') from jsonb_array_elements(app.commission_requests_read(test.id('cr6409_mgr')) -> 'requests') x limit 1), 'approved');

-- 6411 (REQ-882): a car not in the fleet, typed in by sales: offer-ready, never listed, not insured until an Admin confirms
select test.mk_user('mc6411_sales', 'va', 'sales');
select test.mk_user('mc6411_other', 'renter');
select test.throws('manual car: only offer staff add it', format($$select app.manual_car_create(%L, jsonb_build_object('year', 2019, 'make', 'Kia', 'model', 'Rio', 'plate', 'ZZZ 111', 'source', 'Friend', 'daily_rate_cents', 5000))$$, test.id('mc6411_other')), 'An Admin, customer service or sales%');
select test.throws('manual car: the plate and the daily price are needed', format($$select app.manual_car_create(%L, jsonb_build_object('year', 2019, 'make', 'Kia', 'model', 'Rio', 'source', 'Friend', 'daily_rate_cents', 5000))$$, test.id('mc6411_sales')), 'The car not in the fleet%');
select test.throws('manual car: the source is needed', format($$select app.manual_car_create(%L, jsonb_build_object('year', 2019, 'make', 'Kia', 'model', 'Rio', 'plate', 'ZZZ 111', 'daily_rate_cents', 5000))$$, test.id('mc6411_sales')), 'Who owns the car%');
select app.manual_car_create(test.id('mc6411_sales'), jsonb_build_object('year', 2019, 'make', 'Kia', 'model', 'Rio', 'plate', 'zzz 111', 'colour', 'Blue', 'source', 'Friend of Sam', 'daily_rate_cents', 5000));
select test.ok('manual car: off our insurance and out of the fleet', exists (select 1 from vehicles where plate = 'ZZZ111' and outside_fleet and status = 'out_of_service' and retired_at is null and notes like 'Not on our insurance%'));
select test.ok('manual car: the offer form lists it, flagged', exists (select 1 from jsonb_array_elements(app.staff_offer_form(test.id('mc6411_sales'), '{}'::jsonb) -> 'cars') c where (c ->> 'plate') = 'ZZZ111' and (c ->> 'outside_fleet')::boolean and (c ->> 'daily_rate_cents')::bigint = 5000));
select test.ok('manual car: an Admin To do asks to confirm the insurance before pickup', exists (select 1 from tasks t where t.task_type = 'manual_car_coverage' and t.queue = 'admin' and t.vehicle_id = (select id from vehicles where plate = 'ZZZ111')));
select app.manual_car_create(test.id('mc6411_sales'), jsonb_build_object('year', 2019, 'make', 'Kia', 'model', 'Rio', 'plate', 'ZZZ111', 'source', 'Friend of Sam', 'daily_rate_cents', 5000));
select test.eq('manual car: the same plate twice is one car', (select count(*)::integer from vehicles where plate = 'ZZZ111'), 1);
select test.ok('manual car: never on the public list', not exists (select 1 from vehicles where plate = 'ZZZ111' and status = 'available'));

-- 6414 (REQ-993): Sales opens the renter profile of a person on their own requests and leads, but still cannot search renters
select test.mk_user('pr6414_sales', 'va', 'sales');
select test.mk_renter('pr6414_r');
select test.ok('renter profile: Sales reads a renter in their window', (public.door(test.id('pr6414_sales'), null, 'va_read', 'renter', jsonb_build_object('id', test.id('renter:pr6414_r'))) ->> 'id') is not null);
select test.throws('renter profile: Sales still has no search', format($$select public.door(%L, null, 'va_read', 'find_renter', jsonb_build_object('q', 'Pr6414'))$$, test.id('pr6414_sales')), 'Not permit%');
select test.ok('renter profile: the requests list carries the renter id', not exists (select 1 from jsonb_array_elements(app.admin_requests(null, '{}'::jsonb)) x where (x ->> 'sample') is distinct from 'true' and x ->> 'renter_id' is null));

-- 6548 (REQ-1027): the Admin connector works a lead: note, status (spam keeps the Sales lost count clean), handled, assign
select test.mk_user('ul6548_admin', 'admin');
select test.mk_user('ul6548_sales', 'va', 'sales');
insert into leads (kind, name, phone, source, status, assigned_to) values ('contact', 'Ul6548 Junk', '+14165550177', 'web', 'new', null);
select test.throws('update lead: only an Admin', format($$select app.lead_update(%L, jsonb_build_object('lead_id', (select id from leads where name = 'Ul6548 Junk'), 'note', 'x'))$$, test.id('ul6548_sales')), '%');
select test.throws('update lead: something to change is needed', format($$select app.lead_update(%L, jsonb_build_object('lead_id', (select id from leads where name = 'Ul6548 Junk')))$$, test.id('ul6548_admin')), 'Give a note%');
select test.throws('update lead: spam needs a reason', format($$select app.lead_update(%L, jsonb_build_object('lead_id', (select id from leads where name = 'Ul6548 Junk'), 'status', 'spam'))$$, test.id('ul6548_admin')), 'Say why%');
select public.door(test.id('ul6548_admin'), 'aal2', 'ops_do', 'lead_update', jsonb_build_object('lead_id', (select id from leads where name = 'Ul6548 Junk'), 'note', 'Called, no answer'));
select test.eq('update lead: the note is logged', (select count(*)::integer from lead_contacts where lead_id = (select id from leads where name = 'Ul6548 Junk') and channel = 'note' and note = 'Called, no answer'), 1);
select app.lead_update(test.id('ul6548_admin'), jsonb_build_object('lead_id', (select id from leads where name = 'Ul6548 Junk'), 'status', 'spam', 'reason', 'Google Alerts mail'));
select test.ok('update lead: spam is closed, handled and has no sales outcome', exists (select 1 from leads where name = 'Ul6548 Junk' and status = 'spam' and handled_at is not null and closed_reason = 'Google Alerts mail' and sales_outcome is null));
select app.lead_update(test.id('ul6548_admin'), jsonb_build_object('lead_id', (select id from leads where name = 'Ul6548 Junk'), 'handled', false, 'assign_to', test.id('ul6548_sales')));
select test.ok('update lead: opened again and given to the person', exists (select 1 from leads where name = 'Ul6548 Junk' and handled_at is null and assigned_to = test.id('ul6548_sales')));
select test.ok('update lead: the connector names the action and the lead record', app.api_action('update_lead') ->> 'name' = 'lead_update' and (app.api_target('lead', jsonb_build_object('lead_id', (select id from leads where name = 'Ul6548 Junk'))) ->> 'status') = 'contacted');

-- 6630 (REQ-1062): a text nobody answered becomes a Sales lead; codes, answered texts and live bookings do not
insert into phone_threads (number, match_kind) values ('+14165550631', 'unknown'), ('+14165550632', 'unknown'), ('+14165550633', 'unknown');
insert into phone_activity (thread_id, kind, direction, body, started_at, status)
select t.id, 'text', 'in', v.b, now() - interval '2 hours', 'received' from phone_threads t join (values ('+14165550631', 'I want to rent a car from 23-27'), ('+14165550632', 'Your code is 482913'), ('+14165550633', 'Can I rent for the 24th?')) v(n, b) on v.n = t.number;
insert into phone_activity (thread_id, kind, direction, body, started_at, status, sent_by)
select t.id, 'text', 'out', 'Hi, calling you now', now() - interval '1 hour', 'delivered', test.id('ul6548_admin') from phone_threads t where t.number = '+14165550633';
select app.sales_leads_sync(now());
select test.ok('text lead: an unanswered text became a lead', exists (select 1 from leads where source = 'text_in' and phone = '+14165550631' and message like '%23-27%' and status = 'new'));
select test.ok('text lead: the text now points to its lead', exists (select 1 from phone_activity a join phone_threads t on t.id = a.thread_id where t.number = '+14165550631' and a.lead_id is not null));
select test.ok('text lead: a code text is not a lead', not exists (select 1 from leads where phone = '+14165550632'));
select test.ok('text lead: a text staff answered is not a lead', not exists (select 1 from leads where phone = '+14165550633'));
select app.sales_leads_sync(now());
select test.eq('text lead: once only', (select count(*)::integer from leads where source = 'text_in' and phone = '+14165550631'), 1);
select test.eq('text lead: the list names the source', (select app.sl_source(l) from leads l where l.source = 'text_in' and l.phone = '+14165550631'), 'Text nobody answered');

-- REQ-1071 (6342): the lesson "Passing a quiz" matches the quiz rules (fix at once, 1 minute, 10 tries a day)
select test.ok('academy lesson passing a quiz is current (6342)',
  (select scenes::text like '%10 tries a day%' and scenes::text not like '%30 minutes%' and scenes::text not like '%3 tries a day%'
   from academy_lessons where title = 'Passing a quiz' and section_id = (select id from academy_sections where slug = 'new-r35-team-rules')));
-- REQ-1072 (Dec 12): our own number (any format, with an extension) and carmacars.ca emails pass; every other number and email is blocked
update site_settings set phone = '+12893125991';
select test.eq('contact guard: the main line with an extension in any format passes', (select count(*)::integer from unnest(array['Call 289-312-5991, press 9 then enter extension 105', 'Call (289) 312-5991 ext. 105', 'call 1-289-312-5991 x105', '+1 289 312 5991 ext 12', '289.312.5991', 'extension 1 0 5', 'sam.ahmed@CarmaCars.ca']) s where cardinality(app.contact_leaks(s)) > 0), 0);
select test.eq('contact guard: any other number or email is blocked', (select count(*)::integer from unnest(array['My cell is 416-555-0199', 'text 4165550199', 'WhatsApp 289-312-5991 or 647 555 0123', 'write to sam@gmail.com', 'sam@carmacars.ca.evil.com']) s where cardinality(app.contact_leaks(s)) = 0), 0);

-- 6649 (REQ-1062 fix): acknowledgements, owner numbers and conversations staff already had are not leads
insert into owners (owner_type, legal_name, email, phone) values ('individual', 'Tl6649 Owner', 'tl6649@example.test', '+14165550645');
insert into phone_threads (number, match_kind) values ('+14165550641', 'unknown'), ('+14165550642', 'unknown'), ('+14165550643', 'unknown'), ('+14165550645', 'unknown'), ('+14165550646', 'unknown');
insert into phone_activity (thread_id, kind, direction, body, started_at, status)
select t.id, 'text', 'in', v.b, now() - interval '2 hours', 'received' from phone_threads t join (values ('+14165550641', 'Yeah'), ('+14165550642', 'Including the ship please'), ('+14165550643', 'Is the grey one still free for Friday?'), ('+14165550645', 'Can you send the statement for November'), ('+14165550646', 'What does it cost for a week in an SUV?')) v(n, b) on v.n = t.number;
insert into phone_activity (thread_id, kind, direction, body, started_at, status, sent_by)
select t.id, 'text', 'out', 'Hi, yes it is', now() - interval '150 minutes', 'delivered', test.id('ul6548_admin') from phone_threads t where t.number = '+14165550642';
select app.sales_leads_sync(now());
select test.ok('text lead: a short acknowledgement is not a lead', not exists (select 1 from leads where phone = '+14165550641'));
select test.ok('text lead: a conversation staff already had is not a lead', not exists (select 1 from leads where phone = '+14165550642'));
select test.ok('text lead: an owner number is not a lead', not exists (select 1 from leads where phone = '+14165550645'));
select test.ok('text lead: a cold question is a lead', exists (select 1 from leads where phone = '+14165550646' and source = 'text_in') and exists (select 1 from leads where phone = '+14165550643' and source = 'text_in'));

-- 6674 (REQ-1087): a text lead is made once, from a new text only; one request is one alert; a group is named, never its people
select test.mk_user('tl6674_s1', 'va', 'sales');
select test.mk_user('tl6674_s2', 'va', 'sales');
insert into phone_threads (number, match_kind) values ('+14165550661', 'unknown'), ('+14165550662', 'unknown'), ('+14165550663', 'unknown');
insert into phone_activity (thread_id, kind, direction, body, started_at, status)
select t.id, 'text', 'in', v.b, now() - v.ago, 'received' from phone_threads t join (values
  ('+14165550661', 'Is the grey one still free for Friday', interval '2 hours'),
  ('+14165550662', 'What is the price of a seven seater minivan', interval '23 hours'),
  ('+14165550662', 'Yes I am trying to finalize the price today', interval '2 hours'),
  ('+14165550663', 'Do you have any cheap cars for next week', interval '3 days')) v(n, b, ago) on v.n = t.number;
-- a reply sent from the Quo app carries quo_user_id and no sent_by
insert into phone_activity (thread_id, kind, direction, body, started_at, status, quo_user_id)
select t.id, 'text', 'out', 'Yes, it is free, call me', now() - interval '1 hour', 'delivered', 'US-quo-6674' from phone_threads t where t.number = '+14165550661';
select app.sales_leads_sync(now());
select test.ok('6674: a reply sent from the Quo app counts as staff answering', not exists (select 1 from leads where phone = '+14165550661'));
select test.eq('6674: one lead for a thread that texted twice (from the newest text)', (select count(*)::integer from leads where phone = '+14165550662' and source = 'text_in'), 1);
select test.ok('6674: that lead takes every earlier text of the thread', not exists (select 1 from phone_activity a join phone_threads t on t.id = a.thread_id where t.number = '+14165550662' and a.direction = 'in' and a.lead_id is null));
select test.ok('6674: a text older than a day is not swept up', not exists (select 1 from leads where phone = '+14165550663'));
update leads set status = 'closed', handled_at = now() where phone = '+14165550662';
select app.sales_leads_sync(now());
select test.eq('6674: closing the lead never lets the same texts make another', (select count(*)::integer from leads where phone = '+14165550662'), 1);
insert into phone_activity (thread_id, kind, direction, body, started_at, status)
select t.id, 'text', 'in', 'Can you hold it for me until tomorrow evening', now() - interval '30 minutes', 'received' from phone_threads t where t.number = '+14165550662';
select app.sales_leads_sync(now());
select test.eq('6674: after the lead was closed, a new unanswered text makes a fresh lead', (select count(*)::integer from leads where phone = '+14165550662' and source = 'text_in'), 2);
select test.ok('6674: the fresh lead comes from the new text', exists (select 1 from leads where phone = '+14165550662' and status = 'new' and message like '%hold it for me%'));
insert into phone_activity (thread_id, kind, direction, body, started_at, status)
select t.id, 'text', 'in', 'Hello are you there please answer me', now() - interval '20 minutes', 'received' from phone_threads t where t.number = '+14165550662';
select app.sales_leads_sync(now());
select test.eq('6674: one open lead per conversation at a time', (select count(*)::integer from leads where phone = '+14165550662' and source = 'text_in'), 2);
select test.ok('6674: a text lead raises no alert of its own', not exists (select 1 from app_events e where e.code = 'staff_lead_new' and e.entity_id in (select id from leads where phone = '+14165550662')));
select test.eq('6674: the request rule alert goes to the Admins only (staff_booking_request_new is the staff''s one alert; 7040)', (select who from staff_alert_rules where rule = 'booking_requested'), array['admin']);
insert into notifications (user_id, code, title, dedupe_key) select test.id('tl6674_s1'), 'staff_lead_new', 'tl6674 lead', 'tl6674:a' union all select test.id('tl6674_s2'), 'staff_lead_new', 'tl6674 lead', 'tl6674:b';
select test.eq('6674: the Not opened alert names the group, not its people', app.escalation_group_label('staff_lead_new', null::bigint, 'tl6674 lead', now()), 'All Sales');
select test.ok('6674: the escalation code lists no names', position('array_to_string(v_names' in pg_get_functiondef('app.job_staff_alerts(timestamptz)'::regprocedure)) = 0 and position('did not open it in' in pg_get_functiondef('app.job_staff_alerts(timestamptz)'::regprocedure)) = 0);
-- 7666 (REQ-1356): the lead list says which car each lead is about, and reads and assigns only the leads the car filter keeps
select test.mk_owner('lc7666_o'); select test.mk_vehicle('LC7666', 'lc7666_o'); select test.mk_renter('lc7666_r');
select test.mk_booking('LC-7666', 'LC7666', 'lc7666_r', '2031-07-01 10:00', '2031-07-03 10:00', 'confirmed');
-- any listed car: its address stays as it is (it may be published already, by another file of the slice)
create temp table lc7666_car as select vehicle_id, slug from vehicle_listings where slug is not null order by vehicle_id limit 1;
insert into leads (kind, name, phone, message, source, source_url, status, payload)
select 'contact', 'Lc7666 ' || k, '+1416555763' || k, case k when 2 then 'A Honda CR-V please' end, 'web', case k when 3 then 'https://carmacars.ca/cars/' || (select slug from lc7666_car) end, 'new',
       case k when 1 then jsonb_build_object('booking_id', test.id('booking:LC-7666')) else '{}'::jsonb end
  from generate_series(1, 3) k;
create temp table lc7666 as select c.* from jsonb_to_recordset(app.sales_leads(test.id('rq6150_admin'), '{"q":"lc7666","cars":true,"limit":1}'::jsonb) -> 'cars') c(id uuid, car uuid, text text);
select test.ok('lead cars: every lead of the list, not only the page, with its booking''s car, its link''s car or its words',
  (select count(*) = 3 and count(*) filter (where car = test.id('vehicle:LC7666')) >= 1
      and count(*) filter (where car = (select vehicle_id from lc7666_car)) >= 1 and count(*) filter (where car is null and text like '%Honda CR-V%') = 1 from lc7666));
update leads set payload = jsonb_build_object('merged', jsonb_build_array(jsonb_build_object('id', (select id from leads where name = 'Lc7666 3')))) where name = 'Lc7666 2';
select test.eq('lead cars: the merged duplicate''s link gives the car', (select app.lead_cars(array[id]) -> 0 ->> 'car' from lc7666 where car is null), (select vehicle_id::text from lc7666_car));
select test.ok('lead ids: the list and the bulk assign keep to the chosen leads',
  (select app.sales_leads(test.id('rq6150_admin'), jsonb_build_object('q', 'lc7666', 'ids', jsonb_build_array(id))) ->> 'count' = '1'
      and (select array_agg(x) from app.lead_bulk_targets(jsonb_build_object('filter', jsonb_build_object('q', 'lc7666', 'ids', jsonb_build_array(id)))) x) = array[id] from lc7666 where car is null));
select test.ok('lead cars: the browser roles cannot call it', not has_function_privilege('authenticated', 'app.lead_cars(uuid[])', 'execute') and not has_function_privilege('anon', 'app.lead_cars(uuid[])', 'execute'));
select test.ok('6674: a group lead alert already says "Sent to All Sales", so the Not opened alert never adds a name to it', position($$'Not opened. %2$s'$$ in pg_get_functiondef('app.job_staff_alerts(timestamptz)'::regprocedure)) > 0);
-- 6658 (REQ-1078): the car index for the staff car pickers: staff only, each car with its owner, partner and fleet number
select test.mk_owner('ci6658_owner');
select test.mk_vehicle('ci6658_car', 'ci6658_owner');
select test.mk_user('ci6658_renter', 'renter');
select test.throws('car index: staff only', format($$select app.car_index(%L)$$, test.id('ci6658_renter')), 'Staff only');
select test.ok('car index: a staff member reads the car with make, plate, fleet number and owner',
  exists (select 1 from jsonb_array_elements(public.door(test.id('ul6548_sales'), 'aal2', 'ops_read', 'car_index', '{}'::jsonb)) c
           where c ->> 'id' = test.id('vehicle:ci6658_car')::text and c ->> 'make' = 'Mercedes-Benz' and c ->> 'fleet' = 'F-ci6658_car' and c ->> 'whose' = 'Ci6658 Owner' and c ->> 'group' = 'owner'));
-- 7570 (REQ-1356): the car of a list's row, by booking number, booking id or the row's own id; staff only
select test.ok('car index: each car has its classes', (select jsonb_array_length(c -> 'classes') > 0 from jsonb_array_elements(app.car_index(test.id('ul6548_sales'))) c where c ->> 'id' = test.id('vehicle:ci6658_car')::text));
select test.throws('car refs: staff only', format($$select public.car_refs(%L, array['CC-1'])$$, test.id('ci6658_renter')), 'Staff only');
-- its own booking and payment: which rows other files or a seeded copy leave says nothing here
select test.mk_renter('ci6658_driver');
select test.mk_booking('CC-9966580', 'ci6658_car', 'ci6658_driver', '2031-05-05 10:00', '2031-05-08 10:00', 'confirmed');
insert into payments (id, booking_id, purpose, kind, amount_cents)
select test.id('ci6658_pay'), id, 'booking_total', 'charge', 1000 from bookings where booking_number = 'CC-9966580';
select test.ok('car refs: a booking number and a booking id give the booking''s car',
  (select public.car_refs(test.id('ul6548_sales'), array[b.booking_number, b.id::text]) = jsonb_build_object(b.booking_number, b.vehicle_id, b.id, b.vehicle_id)
     from bookings b where b.booking_number = 'CC-9966580'));
select test.ok('car refs: a record that names a booking gives that booking''s car, and an unknown id gives nothing',
  public.car_refs(test.id('ul6548_sales'), array[test.id('ci6658_pay')::text, gen_random_uuid()::text]) = jsonb_build_object(test.id('ci6658_pay'), test.id('vehicle:ci6658_car')));
select test.ok('car refs: the browser roles cannot call it', not has_function_privilege('authenticated', 'public.car_refs(uuid, text[])', 'execute') and not has_function_privilege('anon', 'public.car_refs(uuid, text[])', 'execute'));
select test.ok('6674: a group lead alert already says "Sent to All Sales", so the Not opened alert never adds a name to it', position($$'Not opened. %2$s'$$ in pg_get_functiondef('app.job_staff_alerts(timestamptz)'::regprocedure)) > 0);


-- 6700 (REQ-1087 hotfix): the escalation job RUNS with the group wording (6674 had an invalid format specifier and failed every minute)
select test.mk_user('ne6700_s1', 'va', 'sales');
select test.mk_user('ne6700_s2', 'va', 'sales');
insert into notifications (user_id, code, title, body, dedupe_key, created_at)
select test.id(l), 'staff_lead_new', 'ne6700 lead', 'Someone: (416) •••-••00 Sent to All Sales.', 'ne6700:' || l, now() - interval '40 minutes' from unnest(array['ne6700_s1', 'ne6700_s2']) l;
-- no other on-duty Sales person is online (the job would hand the alert to them, "Passed to you", instead of telling the Admins)
delete from chat_staff_prefs;
select app.job_staff_alerts(now());
select test.ok('6700: the escalation job runs and says Not opened with the group wording, no names',
  exists (select 1 from app_events e where e.payload ->> 'rule' = 'escalation' and e.payload ->> 'alert_title' = 'Not opened: ne6700 lead'
            and e.payload ->> 'alert_body' like 'Not opened. Someone:%Sent to All Sales.' and e.payload ->> 'alert_body' not like '%Ne6700%'));
-- 6701 (REQ-1087): a call that connected answers a waiting text; a lead alert shows the number masked
insert into phone_threads (number, match_kind, last_at) values ('+14165550671', 'renter', now()), ('+14165550672', 'renter', now());
insert into phone_activity (thread_id, kind, direction, body, started_at, status)
select t.id, 'text', 'in', 'I get my deposit back right of course', now() - interval '1 hour', 'received' from phone_threads t where t.number in ('+14165550671', '+14165550672');
insert into phone_activity (thread_id, kind, direction, started_at, status, missed)
select t.id, 'call', 'out', now() - interval '30 minutes', 'completed', false from phone_threads t where t.number = '+14165550671';
select test.ok('6701: a call out after the text clears waiting for an answer, a text alone does not',
  not exists (select 1 from app.unanswered_rows(now()) u join phone_threads t on t.id = u.thread_id where t.number = '+14165550671')
  and exists (select 1 from app.unanswered_rows(now()) u join phone_threads t on t.id = u.thread_id where t.number = '+14165550672'));
insert into phone_activity (thread_id, kind, direction, started_at, status, missed)
select t.id, 'call', 'in', now() - interval '20 minutes', 'completed', false from phone_threads t where t.number = '+14165550672';
select test.ok('6701: a call that connected also clears it', not exists (select 1 from app.unanswered_rows(now()) u join phone_threads t on t.id = u.thread_id where t.number = '+14165550672'));
insert into leads (kind, name, phone, source, status) values ('contact', 'Wh6674', '+14165550673', 'web', 'new');
select test.ok('6701: a lead alert never shows the full number', (select app.lead_alert_who(l) from leads l where l.name = 'Wh6674') not like '%4165550673%' and (select app.lead_alert_who(l) from leads l where l.name = 'Wh6674') like 'Wh6674: (416) %73');

-- 6698 (REQ-1103): Urgent is for a person waiting; a lead that only left a form is a normal alert, and Not opened is normal
select test.mk_user('ur6698_sales', 'va', 'sales');
insert into leads (kind, name, phone, source, status) values ('contact', 'Ur6698 Form', '+14165550698', 'web', 'new');
select test.ok('6698: a contact-form lead raises a normal alert (lead_info), not an urgent new-lead alert',
  exists (select 1 from app_events e where e.code = 'staff_alert_normal' and e.payload ->> 'rule' = 'lead_info' and e.entity_id = (select id from leads where name = 'Ur6698 Form'))
  and not exists (select 1 from app_events e where e.code = 'staff_lead_new' and e.entity_id = (select id from leads where name = 'Ur6698 Form')));
select test.ok('6698: that alert says the group, with no names', exists (select 1 from app_events e where e.code = 'staff_alert_normal' and e.payload ->> 'rule' = 'lead_info' and e.payload ->> 'alert_body' like '%Sent to All Sales.'));
select test.ok('6698: the Not opened alerts are normal, not urgent', (select count(*)::integer from staff_alert_rules where rule in ('escalation', 'escalation_duty') and tier = 'normal') = 2);

-- 6723 (REQ-1124 hotfix): "Not opened" once per alert, never a backlog burst
select test.mk_user('no6723_s1', 'va', 'sales');
insert into notifications (user_id, code, title, body, dedupe_key, created_at)
select test.id('no6723_s1'), c, 'no6723 lead', 'Someone: (647) •••-••56 Sent to All Sales.', 'no6723:' || c, now() - interval '40 minutes' from unnest(array['staff_lead_new', 'staff_alert_urgent']) c;
insert into notifications (user_id, code, title, body, dedupe_key, created_at)
values (test.id('no6723_s1'), 'staff_lead_new', 'no6723 old lead', 'Someone: (289) •••-••58 Sent to All Sales.', 'no6723:old', now() - interval '5 hours');
select app.job_staff_alerts(now());
select app.job_staff_alerts(now());
select test.eq('6723: one lead made under two codes escalates once', (select count(*)::integer from app_events e where e.payload ->> 'rule' = 'escalation' and e.payload ->> 'alert_title' = 'Not opened: no6723 lead'), 1);
select test.ok('6723: an alert unopened for hours is not escalated one by one after a pause', not exists (select 1 from app_events e where e.payload ->> 'alert_title' = 'Not opened: no6723 old lead'));
select test.eq('6723: the older unopened alerts make one digest a day', (select count(*)::integer from app_events e where e.payload ->> 'rule' = 'escalation' and e.payload ->> 'alert_title' like 'Not opened: % older alerts' and e.created_at > now() - interval '1 minute'), 1);

-- 7030 (REQ-556): the suspended or ended staff member reads why (No access, My pay, the restore page, the email)
select test.mk_user('sr7030_locked', 'va', 'cs');
select test.mk_user('sr7030_ended', 'va', 'cs');
update staff_profiles set inactive_locked_at = (date '2027-02-01' + time '10:00') at time zone 'America/Toronto', lock_reason = 'townhall' where user_id = test.id('sr7030_locked');
update staff_profiles set is_active = false, ended_on = date '2027-02-02', end_reason = 'Left for school' where user_id = test.id('sr7030_ended');
select test.eq('7030: a townhall suspension says so, by the person and by the restore link',
  (public.server_staff_access_reason(test.id('sr7030_locked')) ->> 'reason') || ' / ' ||
  (public.server_staff_access_reason(null, (select restore_token from staff_profiles where user_id = test.id('sr7030_locked'))) ->> 'state'),
  'Weekly townhalls were missed in a row / locked');
select test.eq('7030: an ended account shows the Admin''s reason and the day', (select r ->> 'state' || '/' || (r ->> 'reason') || '/' || (r ->> 'since')
  from (select public.server_staff_access_reason(test.id('sr7030_ended')) r) x), 'ended/Left for school/2027-02-02');
select test.ok('7030: an active account has no reason; a wrong token reads nothing', public.server_staff_access_reason(test.id('rq6150_staff')) is null
  and public.server_staff_access_reason(null, gen_random_uuid()) is null);
select test.ok('7030: the suspension email carries the reason', exists (select 1 from app_events e where e.code = 'staff_access_suspended'
  and e.entity_id = test.id('sr7030_locked') and e.payload ->> 'reason' = 'Weekly townhalls were missed in a row'));
select test.ok('7030: only the server reads it', not has_function_privilege('anon', 'public.server_staff_access_reason(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.server_staff_access_reason(uuid, uuid)', 'execute'));

-- 7032 (REQ-987): the field job of a pickup shows the renter's emergency contact (the booking's, else the profile's)
select test.mk_user('ec7032_field', 'field');
select test.mk_owner('ec7032_own');
select test.mk_vehicle('EC7032', 'ec7032_own');
select test.mk_renter('ec7032_rita');
select test.mk_booking('EC-7032', 'EC7032', 'ec7032_rita', '2027-03-01 10:00', '2027-03-04 10:00', 'confirmed');
update renters set secondary_contact = '{"name": "Sam Doe", "relationship": "Brother", "phone": "+14165550142", "email": null, "updated_at": "2027-02-01T15:00:00Z"}'::jsonb
 where id = test.id('renter:ec7032_rita');
insert into field_jobs (id, kind, booking_id, vehicle_id, assigned_to, scheduled_at, place)
values (test.id('job:ec7032'), 'handover', test.id('booking:EC-7032'), test.id('vehicle:EC7032'), test.id('ec7032_field'), now() + interval '2 hours', '1 Example Street, Toronto');  -- a field job shows within 36 hours of now (field_job_of)
select test.eq('7032: the field job shows the emergency contact from the renter''s profile',
  (select j #>> '{booking,emergency_contact,name}' || '/' || (j #>> '{booking,emergency_contact,source}')
     from public.door(test.id('ec7032_field'), null, 'field_read', 'job', jsonb_build_object('id', test.id('job:ec7032'))) j), 'Sam Doe/profile');
-- 7040 (REQ-016): a new request tells every Admin at once (the bell and a "Needs you now" email); customer service, fleet and
-- finance keep their one staff_booking_request_new. Fixtures start with "rq7040".
select test.mk_user('rq7040_admin', 'admin');
select test.mk_owner('rq7040_olga');
select test.mk_vehicle('RQ7040', 'rq7040_olga');
select test.mk_renter('rq7040_rita');
-- an Admin who also works as salaried customer service (staff first, made Admin later; 0882 refuses the other order) gets
-- staff_booking_request_new only: no second bell, no second email
select test.mk_user('rq7040_both', 'va', 'cs');
insert into user_roles (user_id, role) values (test.id('rq7040_both'), 'admin');
select test.mk_booking('RQ-7040', 'RQ7040', 'rq7040_rita', '2031-05-04 10:00', '2031-05-06 10:00', 'requested');
update bookings set status = 'requested' where id = test.id('booking:RQ-7040');
-- the staff alert the website's request raises (0023: the booking event requested; a fixture booking raises none)
select app.ntf_emit('staff_booking_request_new', 'booking', test.id('booking:RQ-7040'), 'requested', jsonb_build_object('booking_id', test.id('booking:RQ-7040')));
-- the agents' academy lessons above raised over 300 alerts to every Admin of the test database: about 4 minutes, nothing here reads them
update app_events set processed_at = now(), process_note = 'not read by this test' where processed_at is null and entity <> 'booking';
select app.process_events(100000);
select test.eq('7040: the Admin has one bell notice for the new request, through the staff alert rule, never twice', (select count(*)::integer from notifications
  where user_id = test.id('rq7040_admin') and entity_id = test.id('booking:RQ-7040') and code = 'staff_alert_urgent'), 1);
select test.eq('7040: and one email at once', (select count(*)::integer from notification_outbox
  where recipient_user_id = test.id('rq7040_admin') and dedupe_key = 'admin_now|booking_requested:' || test.id('booking:RQ-7040') || '|' || test.id('rq7040_admin') and status <> 'skipped'), 1);
select test.eq('7040: an Admin who is also salaried staff gets the staff alert only, and no Admin email',
  (select string_agg(code, ',') from notifications where user_id = test.id('rq7040_both') and entity_id = test.id('booking:RQ-7040') and code in ('staff_alert_urgent', 'staff_booking_request_new'))
  || '|' || (select count(*) from notification_outbox where dedupe_key = 'admin_now|booking_requested:' || test.id('booking:RQ-7040') || '|' || test.id('rq7040_both') and status <> 'skipped'),
  'staff_booking_request_new|0');

-- REQ-1174 (7220): Tell an agent: one box; the role comes from the words unless chosen
select public.server_agent_set_role(test.id('rq6150_admin'), 'finance', test.id('rq6150_agent_fin'), true);
select test.eq('Tell an agent: the words name the role', public.server_agent_tell(test.id('rq6150_admin'), 'Refund the deposit for CC-10597 please') ->> 'role', 'finance');
select test.eq('Tell an agent: a chosen role wins', public.server_agent_tell(test.id('rq6150_admin'), 'Refund the deposit for CC-10598', 'cs') ->> 'role', 'cs');
select test.throws('Tell an agent: empty words', $$ select public.server_agent_tell(test.id('rq6150_admin'), '  ') $$, 'Say what');
-- REQ-1173 (7220): the reply channel matrix and the daily live check
select test.eq('matrix: six channels, WhatsApp not connected without its number id', (select count(*)::text || '/' || bool_or((x ->> 'connected')::boolean and x ->> 'channel' = 'whatsapp')::text from jsonb_array_elements(public.server_reply_channel_matrix()) x), '6/false');
-- 7599: while Quo refuses every text, Text shows as not connected and names the credits
update phone_provider_state set quo_failed_at = now(), quo_ok_at = null;
select test.eq('matrix: Quo paused means Text is not connected, with the reason', (select (x ->> 'connected') || '/' || ((x ->> 'missing') like 'Quo refuses every text%') from jsonb_array_elements(public.server_reply_channel_matrix()) x where x ->> 'channel' = 'sms'), 'false/true');
update phone_provider_state set quo_failed_at = null;
select test.eq('matrix: Quo working means Text is connected, nothing missing', (select (x ->> 'connected') || '/' || coalesce(x ->> 'missing', 'none') from jsonb_array_elements(public.server_reply_channel_matrix()) x where x ->> 'channel' = 'sms'), 'true/none');
select public.server_reply_probe_record('{"results": [{"channel": "sms", "ok": false, "note": "no answer"}, {"channel": "chat", "ok": true, "by": "code", "ms": 4}]}');
select test.eq('a failed test of a channel that is on raises the alert; a pass does not',
  (select count(*)::text from app_events e where e.payload ->> 'rule' = 'reply_channel_dead'), '1');
select test.eq('the matrix shows the last test', (select x #>> '{probe,ok}' from jsonb_array_elements(public.server_reply_channel_matrix()) x where x ->> 'channel' = 'sms'), 'false');
select test.eq('the live check is not due again within the day', app.reply_probe_due(), false);
-- REQ-1408 (7777): the daily check of the payment pages
select test.eq('payment pages: a check is due before the first one', (public.server_jobs_due() ->> 'payment_page')::boolean, true);
select test.eq('payment pages: a clean check is good', public.server_payment_page_record('{"changed": [], "unread": [], "scripts": 25}'), true);
select test.eq('payment pages: not due again within the day, due the next day', app.payment_page_due() || '/' || app.payment_page_due(now() + interval '21 hours'), 'false/true');
select test.eq('payment pages: an unread page is no alert yet', public.server_payment_page_record('{"changed": [], "unread": ["/pay/check did not answer"]}')::text
  || '/' || (select count(*) from app_events e where e.payload ->> 'rule' = 'payment_page_changed'), 'false/0');
select public.server_payment_page_record('{"changed": ["/pay/check: a script from https://evil.example.test/x.js"], "unread": []}');
select test.eq('payment pages: a changed script alerts the Admins at once, and the alert opens its To do', (select count(*)::text || ' ' || bool_and(exists (select 1 from tasks t where t.id = e.entity_id and t.detail like '%evil.example.test%')) from app_events e where e.payload ->> 'rule' = 'payment_page_changed'), '1 true');
select public.server_payment_page_record('{"changed": ["/pay/check: a script from https://evil.example.test/x.js"], "unread": []}');
select test.eq('payment pages: the same day''s next check does not alert again', (select count(*)::text from app_events e where e.payload ->> 'rule' = 'payment_page_changed'), '1');
select test.eq('payment pages: a script file keeps its content under its name', public.server_payment_page_record('{"files": {"/_next/static/chunks/a.js": "aa"}}')::text
  || '/' || public.server_payment_page_record('{"files": {"/_next/static/chunks/a.js": "aa", "/_next/static/chunks/b.js": "bb"}}') || '/' || public.server_payment_page_record('{"files": {"/_next/static/chunks/a.js": "cc"}}'), 'true/true/false');
select test.eq('payment pages: a new script file needs a new release', public.server_payment_page_record('{"release": "r1", "files": {"/_next/static/chunks/a.js": "aa"}}')::text
  || '/' || public.server_payment_page_record('{"release": "r1", "files": {"/_next/static/chunks/a.js": "aa", "/_next/static/chunks/n.js": "nn"}}') || '/' || public.server_payment_page_record('{"release": "r2", "files": {"/_next/static/chunks/n.js": "nn"}}'), 'true/false/true');
select test.eq('payment pages: a good check closes its To do', (select count(*)::integer from tasks where task_type = 'payment_page_changed' and status = 'open'), 0);
update payment_page_checks set created_at = created_at - interval '3 days';
select public.server_payment_page_record('{"changed": [], "unread": ["/pay/check did not answer"]}');
select test.eq('payment pages: two days without a good check is an alert', (select count(*)::text from app_events e where e.payload ->> 'rule' = 'payment_page_changed'), '2');
-- REQ-1174 (7221): an Admin's own WhatsApp number tells an agent; any other number is not handled
update users set phone = '+16475550188' where id = test.id('rq6150_admin');
select test.eq('WhatsApp from an Admin number becomes a request', app.agent_tell_whatsapp('16475550188', 'Refund the deposit for CC-10599') ->> 'handled', 'true');
select test.eq('WhatsApp from a stranger is not handled', app.agent_tell_whatsapp('16475550177', 'Refund the deposit for CC-10599') ->> 'handled', 'false');

-- 7293 (REQ-1217) and 7294 (REQ-1218): the role agents find their own work (waiting conversations, open To do's, a daily round),
-- answer a conversation through the connector, and talk to the owners on WhatsApp. Fixtures start with "ag1217"; numbers are 555 numbers.
select test.suite('99 req1217 agents do everything (7293, 7294)');
create table test.ag1217_ps as select id, api_access_enabled a, api_calls_per_minute n, phone_enabled e from program_settings;
update program_settings set api_access_enabled = true, api_calls_per_minute = 600, phone_enabled = true where id is not null;
select test.mk_user('ag1217_admin', 'admin');
select test.mk_user('ag1217_cs', 'admin');
select test.mk_user('ag1217_sales', 'admin');
create function test.ag1217_h(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;
insert into api_keys (user_id, name, prefix, key_hash, scopes)
values (test.id('ag1217_cs'), 'ag1217 cs', 'ccak_ag1217a', test.ag1217_h('ag1217-cs'), array['admin:read', 'admin:write']),
       (test.id('ag1217_sales'), 'ag1217 sales', 'ccak_ag1217b', test.ag1217_h('ag1217-sales'), array['admin:read', 'admin:write']);
-- switched on directly (the academy gate is tested above)
update agent_roles set user_id = test.id('ag1217_cs'), enabled = true where role = 'cs';
update agent_roles set user_id = test.id('ag1217_sales'), enabled = true where role = 'sales';
update agent_roles set enabled = false where role not in ('cs', 'sales');

-- a chat that waited 20 minutes for an answer, one that is answered, and a To do nobody took
insert into chat_conversations (id, visitor_id, number, status, name, phone, email, last_message_at, created_at)
values (test.id('ag1217_chat'), test.id('ag1217_v1'), 'LC-917201', 'waiting', 'Jonah Wait', '416-555-1217', 'nora.wait@example.test', now() - interval '20 minutes', now() - interval '20 minutes'),  -- date-safe: relative to the list's own 7-day window
       (test.id('ag1217_done'), test.id('ag1217_v2'), 'LC-917202', 'human', 'Omar Done', null, 'omar.done@example.test', now() - interval '20 minutes', now() - interval '25 minutes');      -- date-safe: same
insert into chat_messages (conversation_id, sender, body, at) values
  (test.id('ag1217_chat'), 'visitor', 'Can an 18 year old rent with the protection plan?', now() - interval '20 minutes'),  -- date-safe: a wait of 20 minutes
  (test.id('ag1217_done'), 'visitor', 'Hi, is the Civic free?', now() - interval '25 minutes'),                           -- date-safe: same
  (test.id('ag1217_done'), 'staff', 'Yes it is.', now() - interval '20 minutes');                                          -- date-safe: same
-- urgent and due days ago, so it comes before the base data's To do's (3 are queued per role at a time)
insert into tasks (id, queue, task_type, title, priority, due_at, created_at) values
  (test.id('ag1217_task'), 'cs', 'ag1217_check', 'Call back about the late return', 'urgent', now() - interval '6 days', now() - interval '30 minutes');  -- date-safe: older than the 20-minute wait

-- the sweep queues the waiting chat (once), the To do (once), and nothing for the answered chat
select test.eq('sweep: a key that is no agent is refused', (public.server_agent_op(test.ag1217_h('nope'), 'sweep', '{}', 'test') ->> 'status')::integer, 401);
select test.eq('sweep: the runner step answers ok', public.server_agent_op(test.ag1217_h('ag1217-cs'), 'sweep', '{}', 'test') ->> 'ok', 'true');
select test.eq('sweep: the waiting chat is queued for customer service',
  (select role || '/' || source from agent_escalations where source_ref like 'c:' || test.id('ag1217_chat') || '@%'), 'cs/inbox');
select test.ok('sweep: the item says how to read and answer it',
  (select detail like '%message_thread%reply_message%' from agent_escalations where source_ref like 'c:' || test.id('ag1217_chat') || '@%'));
select test.ok('sweep: an answered chat is not queued', not exists (select 1 from agent_escalations where source_ref like 'c:' || test.id('ag1217_done') || '@%'));
select test.eq('sweep: the open To do is queued for its queue''s agent', (select role from agent_escalations where source = 'todo' and source_ref = test.id('ag1217_task')::text), 'cs');
select app.agent_sweep();
select test.eq('sweep: a second sweep queues nothing twice',
  (select count(*)::integer from agent_escalations where source_ref like 'c:' || test.id('ag1217_chat') || '@%' or source_ref = test.id('ag1217_task')::text), 2);
-- the daily round: one a day per switched-on role, from 9 am Toronto, never for the preview-only General Admin agent
select app.agent_sweep((date '2026-03-10' + time '08:00') at time zone 'America/Toronto');
select test.ok('round: none before 9 am', not exists (select 1 from agent_escalations where source = 'routine' and source_ref like '%:2026-03-10'));
select app.agent_sweep((date '2026-03-10' + time '10:00') at time zone 'America/Toronto');
select app.agent_sweep((date '2026-03-10' + time '15:00') at time zone 'America/Toronto');
select test.eq('round: one per switched-on role and day', (select string_agg(role, ',' order by role) from agent_escalations where source = 'routine' and source_ref like '%:2026-03-10'), 'cs,sales');

-- 7309: the To do item names its id; handing it back notes the To do and opens no second one (other items still open their own)
select test.ok('sweep: the To do item names its id', (select detail like '%' || test.id('ag1217_task') || '%' from agent_escalations where source = 'todo' and source_ref = test.id('ag1217_task')::text));
-- the base data queues other cs items: these two go first, and the hourly cap does not stop the test
update agent_escalations set priority = case when source_ref = test.id('ag1217_task')::text or source_ref like 'c:' || test.id('ag1217_chat') || '@%' then 1 else 5 end
 where role = 'cs' and status = 'queued';
update agent_roles set max_per_hour = 120 where role = 'cs';
do $$
declare r jsonb; h text := test.ag1217_h('ag1217-cs');
begin
  for i in 1..2 loop
    r := public.server_agent_op(h, 'next', '{}', 'test');
    exit when r -> 'item' is null or jsonb_typeof(r -> 'item') = 'null';
    perform public.server_agent_op(h, 'finish', jsonb_build_object('id', r #>> '{item,id}', 'result', 'hand_back', 'summary', 'ag1217 needs the renter called.'), 'test');
  end loop;
end $$;
select test.eq('hand-back of a To do: the note is on that To do, no second To do',
  (select (t.detail like '%, Customer service agent,%ag1217 needs the renter called.')::text || '/' || (e.task_id = t.id)::text
     || '/' || (select count(*) from tasks x where x.task_type = 'agent_handback' and x.related_id = e.id)::text
     from agent_escalations e join tasks t on t.id = test.id('ag1217_task') where e.source = 'todo' and e.source_ref = test.id('ag1217_task')::text),
  'true/true/0');
-- 7894 (REQ-1484): what another agent can do is passed to it, with no person asked
select app.agent_enqueue('cs', 'inbox', 'l:00000000-0000-0000-0000-000000001484@1', 'ag1484 wants an offer', 'ag1484 read it', null, 1);
do $$
declare r jsonb; h text := test.ag1217_h('ag1217-cs');
begin
  r := public.server_agent_op(h, 'next', '{}', 'test');
  perform public.server_agent_op(h, 'finish', jsonb_build_object('id', r #>> '{item,id}', 'result', 'hand_back', 'to', 'sales', 'summary', 'Send the offer for the Civic.'), 'test');
end $$;
select test.eq('REQ-1484: passed to Sales, and no person asked', (select string_agg(e.role || ':' || e.status || ':' || (e.task_id is null)::text, ' ' order by e.role) from agent_escalations e
  where e.source_ref = 'l:00000000-0000-0000-0000-000000001484@1'), 'cs:done:true sales:queued:true');
update agent_escalations set status = 'cancelled' where source_ref = 'l:00000000-0000-0000-0000-000000001484@1';

-- 7898 (REQ-1488): a To do is passed on too, and Finance can be asked
select app.agent_enqueue('cs', 'todo', '00000000-0000-0000-0000-000000001488', 'ag1488 a payment to match', 'ag1488 read it', null, 1);
do $$
declare r jsonb; h text := test.ag1217_h('ag1217-cs');
begin
  r := public.server_agent_op(h, 'next', '{}', 'test');
  perform public.server_agent_op(h, 'finish', jsonb_build_object('id', r #>> '{item,id}', 'result', 'hand_back', 'to', 'sales', 'summary', 'Send the offer.'), 'test');
end $$;
select test.eq('REQ-1488: a To do is passed to another agent, and no person asked', (select string_agg(e.role || ':' || e.status || ':' || (e.task_id is null)::text, ' ' order by e.role) from agent_escalations e
  where e.source_ref = '00000000-0000-0000-0000-000000001488'), 'cs:done:true sales:queued:true');
update agent_escalations set status = 'cancelled' where source_ref = '00000000-0000-0000-0000-000000001488';

-- 7902 (REQ-1497): a car to fill is never passed on: it stays with the agent that has it and is tried again (99_overdue_returns)
insert into tasks (id, queue, task_type, title, status) values ('00000000-0000-0000-0000-000000001497', 'sales', 'next_rental', 'ag1497 a car is sitting', 'open');
select app.agent_enqueue('cs', 'todo', '00000000-0000-0000-0000-000000001497', 'ag1497 a car is sitting', 'ag1497 read it', null, 1);
do $$
declare r jsonb; h text := test.ag1217_h('ag1217-cs');
begin
  r := public.server_agent_op(h, 'next', '{}', 'test');
  perform public.server_agent_op(h, 'finish', jsonb_build_object('id', r #>> '{item,id}', 'result', 'hand_back', 'to', 'fleet', 'summary', 'Is it back?'), 'test');
end $$;
select test.eq('REQ-1497: a car to fill is not passed to another agent', (select string_agg(e.role || ':' || e.status, ' ' order by e.role) from agent_escalations e
  where e.source_ref = '00000000-0000-0000-0000-000000001497'), 'cs:handed_back'::text);
delete from tasks where id = '00000000-0000-0000-0000-000000001497';

-- 7320: a copy made before 7309 is cancelled and its note kept on the open To do
insert into tasks (id, queue, task_type, title, detail, related_table, related_id)
select test.id('ag1217_copy'), 'cs', 'agent_handback', 'An agent needs a person: copy', 'ag1217 old copy', 'agent_escalations', e.id
  from agent_escalations e where e.source = 'todo' and e.source_ref = test.id('ag1217_task')::text;
select app.agent_handback_dedupe();
select test.eq('dedupe: the copy is cancelled, the To do stays open', (select status from tasks where id = test.id('ag1217_copy')) || '/' || (select status from tasks where id = test.id('ag1217_task')), 'cancelled/open');
select test.ok('hand-back of a chat item asks a person one question (8011)', exists (select 1 from agent_escalations e join agent_questions q on q.id = e.question_id
  where e.source_ref like 'c:' || test.id('ag1217_chat') || '@%' and q.status = 'open' and e.task_id is null));

-- 7332: the same conversation handed back again notes the open hand-back and opens no second To do; an older copy folds in;
-- hand-backs expire after 2 days
insert into agent_escalations (role, source, source_ref, title, priority)
values ('cs', 'inbox', 'c:' || test.id('ag1217_chat') || '@1', 'ag1217 waits again', 1);
do $$
declare r jsonb; h text := test.ag1217_h('ag1217-cs');
begin
  r := public.server_agent_op(h, 'next', '{}', 'test');
  perform public.server_agent_op(h, 'finish', jsonb_build_object('id', r #>> '{item,id}', 'result', 'hand_back', 'summary', 'ag1217 second hand-back.'), 'test');
end $$;
select test.eq('7332: one open question for the conversation, with both notes',
  (select count(*)::text || '/' || bool_and(q.body like '%ag1217 second hand-back.%')::text from agent_questions q where q.convo = 'c:' || test.id('ag1217_chat') and q.status = 'open'), '1/true');
insert into tasks (id, queue, task_type, title, detail, related_table, related_id)   -- a safety hand-back keeps its To do
select test.id('ag1217_new'), 'cs', 'agent_handback', 'An agent needs a person: new', 'ag1217 second hand-back.', 'agent_escalations', e.id from agent_escalations e where e.source_ref = 'c:' || test.id('ag1217_chat') || '@1';
insert into tasks (id, queue, task_type, title, detail, related_table, related_id, created_at)
select test.id('ag1217_old'), 'cs', 'agent_handback', 'An agent needs a person: old', 'ag1217 older note', 'agent_escalations', e.id, now() - interval '1 hour'  -- date-safe: older than the hand-back above
  from agent_escalations e where e.source_ref = 'c:' || test.id('ag1217_chat') || '@1';
select app.agent_handback_fold();
select test.eq('7332: the older copy folds into the newer one', (select status from tasks where id = test.id('ag1217_old'))
  || '/' || (select count(*)::text from tasks t join agent_escalations e on e.id = t.related_id
              where e.source_ref like 'c:' || test.id('ag1217_chat') || '@%' and t.task_type = 'agent_handback' and t.status = 'open' and t.detail like '%ag1217 older note%'), 'cancelled/1');
select test.eq('7332: hand-backs expire after 2 days', app.todo_expires_after('agent_handback'), interval '2 days');

-- 7598 (REQ-1022): an agent's newer note keeps an old hand-back open, one with no note closes; one open daily round per role, with the earlier text
insert into agent_escalations (id, role, source, source_ref, title, priority, status, outcome, finished_at) values
  (test.id('ag7510_a'), 'cs', 'staff', 'ag7510a', 'ag7598 a', 3, 'handed_back', 'x', timestamptz '2026-03-04 12:00-05'),
  (test.id('ag7510_b'), 'cs', 'staff', 'ag7510b', 'ag7598 b', 3, 'handed_back', 'x', timestamptz '2026-03-01 12:00-05'),
  (test.id('ag7510_r1'), 'cs', 'routine', 'cs:2026-03-03', 'Daily round 1', 3, 'handed_back', 'x', timestamptz '2026-03-03 12:00-05'),
  (test.id('ag7510_r2'), 'cs', 'routine', 'cs:2026-03-04', 'Daily round 2', 3, 'handed_back', 'x', timestamptz '2026-03-04 12:00-05');
update agent_escalations set created_at = finished_at where id in (test.id('ag7510_r1'), test.id('ag7510_r2'));
insert into tasks (id, queue, task_type, title, detail, related_table, related_id, created_at)
select test.id('ag7510_t' || k), 'cs', 'agent_handback', 'ag7598 ' || k, 'ag7598 text ' || k, 'agent_escalations', test.id('ag7510_' || k), timestamptz '2026-03-01 12:00-05' from unnest(array['a', 'b', 'r1', 'r2']) k;
update agent_escalations e set task_id = t.id from tasks t where t.related_id = e.id and t.title like 'ag7598 %';
select app.agent_round_fold('cs');
select test.eq('7598: the older daily round closes and the newer keeps its text', (select string_agg(status, '/' order by title) from tasks where title in ('ag7598 r1', 'ag7598 r2'))
  || '/' || (select (detail like '%ag7598 text r2%ag7598 text r1%')::text from tasks where title = 'ag7598 r2'), 'cancelled/open/true');
select app.job_todo_sweep_pre7310(timestamptz '2026-03-05 12:00-05');
select test.eq('7598: a hand-back with a note from yesterday stays, one with no note for days closes', (select string_agg(title || '=' || (status in ('open'))::text, ',' order by title) from tasks where title in ('ag7598 a', 'ag7598 b')),
  'ag7598 a=true,ag7598 b=false');
update tasks set status = 'cancelled' where title like 'ag7598 %' and status = 'open';

-- 7598 (REQ-1022): a visitor who starts requests for several cars is one follow-up; it closes when every signal is settled; copies made before are folded
insert into visitor_sessions (id, visitor_id, known_email, known_name) values (test.id('ag7510_s'), test.id('ag7510_v'), 'Ag7598@visitor.example.org', 'Ag Visitor'), (test.id('ag7510_s2'), test.id('ag7510_v2'), 'other7598@visitor.example.org', 'Other');
insert into visitor_signals (id, dedupe_key, session_id, visitor_id, kind, label, first_at, last_at)
select test.id('ag7510_g' || n), 'ag7598:' || n, test.id(case when n = 4 then 'ag7510_s2' else 'ag7510_s' end), test.id(case when n = 4 then 'ag7510_v2' else 'ag7510_v' end), 'viewing_spree', 'Ag7598 car ' || n,
       timestamptz '2026-03-04 12:00-05' + n * interval '1 minute', timestamptz '2026-03-04 12:00-05' + n * interval '1 minute' from generate_series(1, 4) n;
select app.job_visitor_followups_pre0118(timestamptz '2026-03-05 12:00-05');
create function pg_temp.vt(p_n integer) returns tasks language sql as $$ select t from tasks t join visitor_signals g on g.task_id = t.id where g.id = test.id('ag7510_g' || p_n) $$;
select test.eq('7598: three signals of one person are one To do that names each, another person has their own',
  (select count(distinct task_id) from visitor_signals where dedupe_key in ('ag7598:1', 'ag7598:2', 'ag7598:3')) || '/' || ((pg_temp.vt(4)).id <> (pg_temp.vt(1)).id)
  || '/' || (length((pg_temp.vt(1)).detail) - length(replace((pg_temp.vt(1)).detail, 'Ag7598 car', 'Ag7598 ca'))), '1/true/3');
update visitor_signals set resolved_at = timestamptz '2026-03-05 12:30-05' where dedupe_key = 'ag7598:1';
select app.job_visitor_followups_pre0118(timestamptz '2026-03-05 13:00-05');
select test.eq('7598: one settled signal does not close it', (pg_temp.vt(2)).status, 'open');
insert into tasks (id, queue, task_type, title, detail, related_table, related_id, created_at)
select test.id('ag7510_dup'), (pg_temp.vt(4)).queue, 'visitor_follow_up', 'ag7598 older copy', 'ag7598 older', 'visitor_signals', test.id('ag7510_g3'), timestamptz '2026-03-01 12:00-05';
update visitor_signals set task_id = test.id('ag7510_dup') where dedupe_key = 'ag7598:3';
select app.visitor_followup_fold();
select test.eq('7598: an older copy is folded into the newer one, its signal with it', (select status from tasks where id = test.id('ag7510_dup')) || '/' || ((pg_temp.vt(3)).id = (pg_temp.vt(2)).id)
  || '/' || ((pg_temp.vt(2)).detail like '%ag7598 older copy%'), 'cancelled/true/true');
update visitor_signals set resolved_at = timestamptz '2026-03-05 13:30-05' where dedupe_key like 'ag7598:%' and resolved_at is null;
select app.job_visitor_followups_pre0118(timestamptz '2026-03-05 14:00-05');
select test.eq('7598: every signal settled closes it', (pg_temp.vt(2)).status, 'done');

-- 7393 (REQ-1276): a conversation handed back in the last 12 hours is not run again; a To do type agents never finish is
-- not given to an agent; near the daily cap the runner gets only urgent work
insert into chat_messages (conversation_id, sender, body, at) values
  (test.id('ag1217_chat'), 'staff', 'ag1217 it is $450 with tax', now() - interval '19 minutes'),   -- date-safe: a new wait after our reply
  (test.id('ag1217_chat'), 'visitor', 'ag1217 any news?', now() - interval '15 minutes');    -- date-safe: same
update agent_escalations set status = 'cancelled' where role = 'cs' and status = 'queued';
-- 7423: a chat that writes again is answered again, up to 8 runs in 24 hours (7817); then its person has it
select app.agent_sweep();
select test.eq('7423: a chat handed back that asks something new is queued again',
  (select count(*) from agent_escalations where source_ref like 'c:' || test.id('ag1217_chat') || '@%' and status = 'queued')::integer, 1);
delete from agent_escalations where source_ref like 'c:' || test.id('ag1217_chat') || '@%' and status = 'queued';
insert into agent_escalations (role, source, source_ref, title, priority, status, outcome, finished_at)
select 'cs', 'inbox', 'c:' || test.id('ag1217_chat') || '@' || i, 'ag7423 run ' || i, 2, 'handed_back', 'ag7423 a person must act', now() from generate_series(11, 18) i;
select app.agent_sweep();
select test.ok('7393: a conversation handed back in the last 12 hours waits for its person',
  not exists (select 1 from agent_escalations where source_ref like 'c:' || test.id('ag1217_chat') || '@%' and status = 'queued'));
update agent_escalations set finished_at = now() - interval '13 hours' where source_ref like 'c:' || test.id('ag1217_chat') || '@%' and status = 'handed_back';  -- date-safe: past the 12-hour hold
update agent_escalations set status = 'cancelled' where role = 'cs' and status = 'queued';
insert into tasks (id, queue, task_type, title, priority, due_at, created_at)
select test.id('ag7393_t' || i), 'cs', 'ag7393_never', 'ag7393 never done ' || i, 'normal', null, now() - interval '2 days'  -- date-safe: older than the 20-minute wait
  from generate_series(1, 5) i;
insert into agent_escalations (role, source, source_ref, title, priority, status, finished_at)
select 'cs', 'todo', test.id('ag7393_t' || i)::text, 'ag7393 run ' || i, 4, 'handed_back', now() from generate_series(1, 5) i;
insert into tasks (id, queue, task_type, title, priority, due_at, created_at) values
  (test.id('ag7393_new'), 'cs', 'ag7393_never', 'ag7393 never done again', 'urgent', now() - interval '8 days', now() - interval '1 hour'),  -- date-safe: relative wait
  (test.id('ag7393_fine'), 'cs', 'ag7393_fine', 'ag7393 can be done', 'urgent', now() - interval '8 days', now() - interval '1 hour');    -- date-safe: same
select app.agent_sweep();
select test.eq('7393: after 12 hours the conversation is run again; a To do type agents never finish is skipped, another is not',
  (select count(*)::text from agent_escalations where source_ref like 'c:' || test.id('ag1217_chat') || '@%' and status = 'queued')
  || '/' || exists (select 1 from agent_escalations where source = 'todo' and source_ref = test.id('ag7393_new')::text)::text
  || '/' || exists (select 1 from agent_escalations where source = 'todo' and source_ref = test.id('ag7393_fine')::text)::text, '1/false/true');
update agent_escalations set priority = 4 where role = 'cs' and status = 'queued';
select test.eq('7393: near the cap, no urgent work means no item', public.server_agent_op(test.ag1217_h('ag1217-cs'), 'next', '{"max_priority": 3}', 'test') ->> 'why',
  'daily cap near: only urgent customer work');
update agent_escalations set priority = 2 where role = 'cs' and status = 'queued' and source_ref = test.id('ag7393_fine')::text;
select test.eq('7393: near the cap, urgent work is taken', public.server_agent_op(test.ag1217_h('ag1217-cs'), 'next', '{"max_priority": 3}', 'test') #>> '{item,priority}', '2');
delete from chat_messages where conversation_id = test.id('ag1217_chat') and body in ('ag1217 it is $450 with tax', 'ag1217 any news?');   -- the tests below count this chat's messages

-- 7711 (REQ-1391): the check reads the agents' To do history once, not once per To do. 300 open To dos and 3,000 finished runs took
-- over 3 s here in the form of 7563 (40 s live) and stopped every agent on Dec 25; the limits of 7393 stay (never-done types, 20 To dos a role a day)
update agent_escalations set status = 'cancelled' where role = 'cs' and status = 'queued';
insert into tasks (id, queue, task_type, title, priority, status, completed_at, due_at, created_at)
select test.id('ag7711_t' || i), 'cs', case when i <= 3000 then 'ag7711_run' else 'ag7393_never' end, 'ag7711 ' || i, 'urgent', case when i <= 3000 then 'done' else 'open' end,
       case when i <= 3000 then now() - interval '2 days' end, now() - interval '9 days', now() - interval '2 days' from generate_series(1, 3300) i;   -- date-safe: older than the 20-minute wait
insert into tasks (id, queue, task_type, title, priority, due_at, created_at)
values (test.id('ag7711_fine'), 'cs', 'ag7711_fine', 'ag7711 can be done', 'urgent', now() - interval '10 days', now() - interval '1 hour');   -- date-safe: relative wait
insert into agent_escalations (role, source, source_ref, title, priority, status, created_at, finished_at)
select 'cs', 'todo', test.id('ag7711_t' || i)::text, 'ag7711 run ' || i, 4, 'done', now() - interval '2 days', now() - interval '2 days' from generate_series(1, 3000) i;   -- date-safe: before today, inside 14 days
analyze tasks; analyze agent_escalations;
create temp table ag7711_time as select clock_timestamp() as t0;
select app.agent_sweep();
select test.ok('7711: the check with 300 open To dos and 3,000 finished runs takes under 3 seconds', (select clock_timestamp() - t0 < interval '3 seconds' from ag7711_time));
select test.eq('7711: a type agents never finish is still skipped, another To do is queued',
  (select count(*) from agent_escalations e join tasks t on t.id::text = e.source_ref where e.source = 'todo' and e.status = 'queued' and t.title like 'ag7711 %' and t.task_type = 'ag7393_never')::text
  || '/' || (select count(*) from agent_escalations where source = 'todo' and status = 'queued' and source_ref = test.id('ag7711_fine')::text)::text, '0/1');
delete from agent_escalations where source_ref = test.id('ag7711_fine')::text;

-- 7712 (REQ-1391): an agent looks up a prize code; the answer is the site's own, with no contact detail in it.
insert into promo_codes (code, percent_bps, max_discount_cents, max_uses, source, valid_from, valid_until, is_active) values
  ('WIN-AG77-GOOD', 500, 7500, 1, 'manual', now() - interval '2 days', now() + interval '5 days', true),   -- date-safe: relative
  ('WIN-AG77-OFFF', 500, 7500, 1, 'manual', now() - interval '2 days', now() + interval '5 days', false);   -- date-safe: relative
create temp table ag7712 as select c, app.api_call(test.ag1217_h('ag1217-sales'), 'find_promo_code', jsonb_build_object('code', c), 'test') as j
  from unnest(array[' win-ag77-good', 'WIN-AG77-OFFF', 'WIN-AG77-NONE']) c;
select test.eq('7712: a good code, one switched off and an unknown one', (select string_agg((j #>> '{result,found}') || ' ' || (j #>> '{result,usable}') || ' ' || coalesce(j #>> '{result,problem}', j #>> '{result,gives}'), '; ' order by c) from ag7712),
  'true true 5% off; false false This code is not known; true false This code is no longer active');
update promo_codes set renter_id = (select id from renters order by created_at, id limit 1) where code = 'WIN-AG77-GOOD';
select test.eq('7712: a code made for one renter is refused for another', app.api_call(test.ag1217_h('ag1217-sales'), 'find_promo_code',
  jsonb_build_object('code', 'WIN-AG77-GOOD', 'renter', (select id from renters where merged_into is null order by created_at desc, id desc limit 1)), 'test') #>> '{result,problem}', 'This code was issued to another customer');
select test.ok('7712: each lookup is in the audit log', (select count(*) = 4 from api_calls where tool = 'find_promo_code' and ok));
select test.throws('7712: a renter cannot look a code up', format('select app.find_promo_code(%L, ''{"code":"WIN-AG77-GOOD"}'')', (select user_id from renters where user_id is not null and not exists (select 1 from staff_profiles s where s.user_id = renters.user_id) limit 1)), '');
update agent_escalations set created_at = now() where source_ref in (select test.id('ag7711_t' || i)::text from generate_series(1, 20) i);   -- date-safe: today's count
select app.agent_sweep();
select test.eq('7711: after 20 To dos in a day the role gets no more', (select count(*) from agent_escalations where source_ref = test.id('ag7711_fine')::text)::integer, 0);
-- 7774 (REQ-1276, REQ-1399): the "keeping the car?" question skips that count and ranks with live chats; a type agents rarely finish is
-- not bought; a missed call waits for a person while texts are refused
insert into tasks (id, queue, task_type, title, priority, due_at, created_at)
select test.id('ag7774_' || k), 'cs', k, 'ag7711 7774 ' || k, 'high', now() - interval '20 days', now() - interval '1 hour'   -- date-safe: relative wait
  from unnest(array['extend_ask', 'phone_missed_call', 'ag7774_rare']) k;
select app.agent_sweep();
select test.eq('7774: after 20 To dos only the question about keeping the car is queued, as urgent',
  (select string_agg(t.task_type || ' ' || e.priority, ',') from agent_escalations e join tasks t on t.id::text = e.source_ref where t.title like 'ag7711 7774 %'), 'extend_ask 2');
delete from agent_escalations where source_ref in (select id::text from tasks where title like 'ag7711 %');
insert into tasks (id, queue, task_type, title, status, completed_at, created_at)
select test.id('ag7774_r' || i), 'cs', 'ag7774_rare', 'ag7711 7774 rare ' || i, 'done', now(), now() - interval '2 days' from generate_series(1, 10) i;   -- date-safe: relative
insert into agent_escalations (role, source, source_ref, title, priority, status, created_at, finished_at)
select 'cs', 'todo', test.id('ag7774_r' || i)::text, 'ag7774 run ' || i, 4, case when i = 1 then 'done' else 'handed_back' end, now() - interval '2 days', now() - interval '2 days' from generate_series(1, 10) i;   -- date-safe: before today
create temp table ag7774_state as select * from phone_provider_state;
update phone_provider_state set quo_failed_at = now(), quo_ok_at = null;
select app.agent_sweep();
select test.eq('7774: with texts refused, no missed call and no type finished 1 time in 10', (select string_agg(t.task_type, ',' order by t.task_type) from agent_escalations e
  join tasks t on t.id::text = e.source_ref where e.status = 'queued' and t.id in (test.id('ag7774_extend_ask'), test.id('ag7774_phone_missed_call'), test.id('ag7774_ag7774_rare'))), 'extend_ask');
update phone_provider_state set quo_failed_at = null;
update agent_escalations set status = 'cancelled' where role = 'cs' and source = 'todo' and status = 'queued';   -- room in the 3 waiting per role
select app.agent_sweep();
select test.ok('7774: once texts go out the missed call is given to the agent', exists (select 1 from agent_escalations where source_ref = test.id('ag7774_phone_missed_call')::text and status = 'queued'));
update phone_provider_state s set quo_failed_at = z.quo_failed_at, quo_ok_at = z.quo_ok_at from ag7774_state z;
delete from agent_escalations where source_ref in (select id::text from tasks where title like 'ag7711 %');
delete from tasks where title like 'ag7711 %';
analyze tasks; analyze agent_escalations;

-- 7423 (REQ-1022): an item handed back only because the agents were paused is queued again once they work, never during the pause;
-- its hand-back To do closes, one with an agent's own note stays
insert into chat_messages (conversation_id, sender, body, at) values
  (test.id('ag1217_chat'), 'staff', 'ag7423 yes, it is free', now() - interval '14 minutes'),   -- date-safe: a new wait after our reply
  (test.id('ag1217_chat'), 'visitor', 'ag7423 hello?', now() - interval '12 minutes');     -- date-safe: same
update agent_escalations set status = 'cancelled' where role = 'cs' and status = 'queued';
update agent_escalations set finished_at = now() - interval '2 days' where role = 'cs' and finished_at is not null;   -- date-safe: all earlier work is before the pause
insert into agent_escalations (id, role, source, source_ref, title, priority, status, outcome, finished_at)
select test.id('ag7423_e'), 'cs', 'inbox', 'c:' || test.id('ag1217_chat') || '@' || floor(extract(epoch from m.at))::bigint, 'ag7423 waits', 2, 'handed_back',
       'Agents are paused: $135 of the $150 monthly API credit is used.', now() - interval '1 hour'   -- date-safe: inside the 12-hour hold
  from chat_messages m where m.conversation_id = test.id('ag1217_chat') and m.body = 'ag7423 hello?';
insert into tasks (id, queue, task_type, title, detail, related_table, related_id) values
  (test.id('ag7423_t'), 'cs', 'agent_handback', 'ag7423 paused', 'Agents are paused', 'agent_escalations', test.id('ag7423_e'));
update agent_escalations set task_id = test.id('ag7423_t') where id = test.id('ag7423_e');
select app.agent_sweep();
select app.agent_paused_close();
select test.eq('7423: during the pause it is not queued again and its hand-back stays',
  (select count(*)::text from agent_escalations where source_ref like 'c:' || test.id('ag1217_chat') || '@%' and status = 'queued')
  || '/' || (select status from tasks where id = test.id('ag7423_t')), '0/open');
insert into agent_escalations (role, source, source_ref, title, priority, status, outcome, finished_at)
values ('cs', 'staff', 'ag7423', 'ag7423 real work', 3, 'done', 'Answered.', now());
select app.agent_paused_close();
select app.agent_sweep();
select test.eq('7423: once an agent works again the conversation is queued once and the empty hand-back is closed',
  (select count(*)::text from agent_escalations where source_ref like 'c:' || test.id('ag1217_chat') || '@%' and status = 'queued')
  || '/' || (select status from tasks where id = test.id('ag7423_t')), '1/cancelled');
select app.agent_sweep();
select test.eq('7423: and only once', (select count(*) from agent_escalations where source_ref like 'c:' || test.id('ag1217_chat') || '@%' and status = 'queued')::integer, 1);
delete from chat_messages where conversation_id = test.id('ag1217_chat') and body like 'ag7423%';   -- the tests below count this chat's messages
update agent_escalations set status = 'cancelled' where role = 'cs' and status = 'queued';

-- the connector: read the conversation, then answer it (preview sends nothing; confirm answers in the chat)
select test.eq('message_thread reads a chat by its number',
  (select jsonb_array_length(j #> '{result,items}') from (select app.api_call(test.ag1217_h('ag1217-cs'), 'message_thread', '{"convo": "LC-917201"}', 'test') j) x), 1);
select test.eq('message_thread: a chat is answered in the chat', app.api_call(test.ag1217_h('ag1217-cs'), 'message_thread', '{"convo": "LC-917201"}', 'test') #>> '{result,reply_by}', 'chat');
-- 7835 (REQ-1449): an agent prepares no deposit release before the car's ticket and toll check is recorded
select test.ok('prepare_money_action: no deposit release by an agent before the ticket and toll check',
  app.api_call(test.ag1217_h('ag1217-cs'), 'prepare_money_action', '{"kind": "deposit_release", "booking": "EC-7032", "amount_cents": 10000, "reason": "Rental is over"}', 'test') ->> 'error' like 'The ticket and toll check%');
insert into deposit_reviews (booking_id, vehicle_id, plate, returned_at, finance_done_at) select id, vehicle_id, 'EC7032', now(), now() from bookings where booking_number = 'EC-7032' on conflict (booking_id) do update set finance_done_at = now();
select test.ok('prepare_money_action: after it, that rule no longer stops the agent',
  coalesce(app.api_call(test.ag1217_h('ag1217-cs'), 'prepare_money_action', '{"kind": "deposit_release", "booking": "EC-7032", "amount_cents": 10000, "reason": "Rental is over"}', 'test') ->> 'error', '') not like 'The ticket and toll check%');
select test.mk_renter('rq1449_r');   -- 7835 (REQ-1449): stopped our texts in the account
update renters set sms_opt_out_at = now() where id = test.id('renter:rq1449_r');
select test.eq('reply_message: no text to a renter who stopped them (REQ-1449)',
  app.api_call(test.ag1217_h('ag1217-cs'), 'reply_message', jsonb_build_object('convo', 'r:' || test.id('renter:rq1449_r'), 'body', 'Hello', 'by', 'sms'), 'test') ->> 'error', 'This renter stopped our texts: reply in the portal');
select test.eq('reply_message refuses a phone number in the answer (REQ-613)',
  app.api_call(test.ag1217_h('ag1217-cs'), 'reply_message', '{"convo": "LC-917201", "body": "Call us at 416-555-0000"}', 'test') ->> 'ok', 'false');
create table test.ag1217_p as select app.api_call(test.ag1217_h('ag1217-cs'), 'reply_message', '{"convo": "LC-917201", "body": "Yes: at 18 you can rent the cars marked for young drivers, with the protection plan."}', 'test') j;
select test.ok('reply_message: the preview sends nothing', (select (j #>> '{result,preview}')::boolean from test.ag1217_p)
  and not exists (select 1 from chat_messages where conversation_id = test.id('ag1217_chat') and sender = 'staff'));
select app.api_call(test.ag1217_h('ag1217-cs'), 'reply_message', jsonb_build_object('convo', 'LC-917201', 'body', 'Yes: at 18 you can rent the cars marked for young drivers, with the protection plan.',
  'confirm', true, 'preview_id', (select j #>> '{result,preview_id}' from test.ag1217_p)), 'test');
select test.ok('reply_message: the answer is in the chat as the agent', exists (select 1 from chat_messages where conversation_id = test.id('ag1217_chat') and sender = 'staff' and staff_id = test.id('ag1217_cs')));
select test.ok('reply_message: the visitor left, so it also goes by text', exists (select 1 from phone_outbox where to_number = '+14165551217' and body like 'Yes: at 18%'));
-- 7423: a second agent text the same day is refused; the answer still stands in the chat and its copy goes by email
insert into chat_messages (conversation_id, sender, body, at) values (test.id('ag1217_chat'), 'visitor', 'ag7423 and with a debit card?', now());
create table test.ag7423_p as select app.api_call(test.ag1217_h('ag1217-cs'), 'reply_message', '{"convo": "LC-917201", "body": "ag7423 yes, with a higher deposit."}', 'test') j;
create table test.ag7423_r as select app.api_call(test.ag1217_h('ag1217-cs'), 'reply_message', jsonb_build_object('convo', 'LC-917201', 'body', 'ag7423 yes, with a higher deposit.',
  'confirm', true, 'preview_id', (select j #>> '{result,preview_id}' from test.ag7423_p)), 'test') j;
select test.eq('7423: the answer is in the chat, not by text, its copy by email',
  (select count(*)::text from chat_messages where conversation_id = test.id('ag1217_chat') and sender = 'staff' and body like 'ag7423 yes%')
  || '/' || (select count(*)::text from phone_outbox where to_number = '+14165551217' and body like 'ag7423%')
  || '/' || coalesce((select j #>> '{result,result,also_sent_by}' from test.ag7423_r), (select j::text from test.ag7423_r)), '1/0/email');
-- 7566: an answer after a holding line goes by email as well, but not twice within ten minutes
create function test.ag7566(p_body text) returns text language sql as $$
  select coalesce(app.api_call(test.ag1217_h('ag1217-cs'), 'reply_message', jsonb_build_object('convo', 'LC-917201', 'body', p_body, 'confirm', true, 'preview_id',
    app.api_call(test.ag1217_h('ag1217-cs'), 'reply_message', jsonb_build_object('convo', 'LC-917201', 'body', p_body), 'test') #>> '{result,preview_id}'), 'test')
    #>> '{result,result,also_sent_by}', 'chat only') $$;
update chat_conversations set transcript_sent_at = now() - interval '20 minutes' where id = test.id('ag1217_chat');
create table test.ag7566_r as select test.ag7566('ag7423 the deposit is double with a debit card.') a;
select test.eq('7566: the later answer goes by email, the next one within ten minutes does not', (select a from test.ag7566_r) || '/' || test.ag7566('ag7423 and no fee.'), 'email/chat only');
-- 7338: an agent texts a person once a day while they have not answered, and never while texts are paused
select test.throws('7338: a second agent text in 24 hours with no answer is refused',
  $$select app.api_text_send(test.id('ag1217_cs'), '{"to": "416-555-1217", "body": "Just checking in again."}')$$, '%already texted this number%');
insert into phone_activity (thread_id, kind, direction, body, started_at)
select t.id, 'text', 'in', 'Thanks, I will book tonight', now() from phone_threads t where t.number = '+14165551217';
select test.ok('7338: once they answer, the agent may text again', (app.api_text_send(test.id('ag1217_cs'), '{"to": "416-555-1217", "body": "Great, see you then."}') ->> 'status') is not null);
update phone_provider_state set quo_failed_at = now(), quo_ok_at = null;
select test.throws('7338: no agent text while texts are paused', $$select app.api_text_send(test.id('ag1217_cs'), '{"to": "416-555-1299", "body": "Hello"}')$$, '%Texts are paused%');
update phone_provider_state set quo_failed_at = null;
-- 7333: a lead with an email and no phone is answered by email (Sales Quick reply, 6441)
insert into leads (id, kind, name, email, source, status) values (test.id('ag1217_lead'), 'contact', 'Lia Mail', 'lia.mail@example.test', 'web', 'new');
select test.eq('7333: message_thread says a lead with no phone is answered by email', app.agent_reply_by('l:' || test.id('ag1217_lead')), 'email');
create table test.ag1217_lp as select app.api_call(test.ag1217_h('ag1217-sales'), 'reply_message', jsonb_build_object('convo', 'l:' || test.id('ag1217_lead'), 'body', 'Thanks Lia: send us your dates and we will check the cars.'), 'test') j;
create table test.ag1217_lc as select app.api_call(test.ag1217_h('ag1217-sales'), 'reply_message', jsonb_build_object('convo', 'l:' || test.id('ag1217_lead'), 'body', 'Thanks Lia: send us your dates and we will check the cars.',
  'confirm', true, 'preview_id', (select j #>> '{result,preview_id}' from test.ag1217_lp)), 'test') j;
select test.eq('7333: the reply by email is sent', (select j #>> '{result,result,by}' from test.ag1217_lc), 'email');
select test.eq('7333: the lead gets one email reply', (select count(*)::int || '/' || min(payload ->> 'to') from app_events where code = 'sales_lead_reply' and payload ->> 'to' = 'lia.mail@example.test'), '1/lia.mail@example.test');

-- 7562, 7563 (REQ-1330, REQ-523): one conversation per person, answers to emails with no lead, the field agent. Fixtures start with "ag1330".
insert into leads (id, kind, name, email, phone, source, status, message, payload, created_at) values
  (test.id('ag1330_l1'), 'contact', 'Ana Join', 'ana.join@ag1330mail.test', null, 'email', 'new', 'ag1330 first question', '{"message_id": "ag1330-1"}', now() - interval '5 hours'),   -- date-safe: inside the 14-day window
  (test.id('ag1330_l2'), 'contact', 'A. J.', 'Ana.Join@ag1330mail.test', null, 'email', 'new', 'ag1330 second question', '{"message_id": "ag1330-2"}', now() - interval '2 hours'),  -- date-safe: same
  (test.id('ag1330_l3'), 'contact', 'Ana Other', 'ana.joinn@ag1330mail.test', null, 'email', 'new', 'ag1330 not her words', '{"message_id": "ag1330-3"}', now() - interval '3 hours'),   -- date-safe: same
  (test.id('ag1330_l4'), 'contact', 'Pat Phone', 'pat.one@ag1330mail.test', '416-555-1330', 'web', 'new', 'ag1330 pat one', '{}', now() - interval '3 hours'),   -- date-safe: same
  (test.id('ag1330_l5'), 'contact', 'Sam Phone', 'sam.two@ag1330mail.test', '+1 416 555 1330', 'web', 'new', 'ag1330 sam two', '{}', now() - interval '2 hours');   -- date-safe: same
-- the site merges such leads by itself unless both were worked on: here they stay two leads
update leads set merged_into = null, merged_at = null, status = 'new', handled_at = null where id in (test.id('ag1330_l2'), test.id('ag1330_l5'));
insert into inbound_emails (id, message_id, from_address, from_name, subject, body, received_at, automated) values
  (test.id('ag1330_m1'), 'ag1330-1', 'ana.join@ag1330mail.test', 'Ana Join', 'Question', 'ag1330 first question', now() - interval '5 hours', false),   -- date-safe: same
  (test.id('ag1330_m4'), 'ag1330-4', 'Ana.Join@ag1330mail.test', 'Ana Join', 'Re: Question', 'ag1330 third email, no lead of its own', now() - interval '1 hour', false),   -- date-safe: same
  (test.id('ag1330_e1'), 'ag1330-5', 'una.known@ag1330mail.test', 'Una Known', 'Re: Your cars', 'ag1330 do you rent for a month?', now() - interval '1 hour', false),   -- date-safe: same
  (test.id('ag1330_e2'), 'ag1330-6', 'dis.missed@ag1330mail.test', 'Dis Missed', 'Offer', 'ag1330 buy our leads', now() - interval '1 hour', false),   -- date-safe: same
  (test.id('ag1330_e3'), 'ag1330-7', 'noreply@ag1330mail.test', 'Robot', 'Hello', 'ag1330 robot', now() - interval '1 hour', false),   -- date-safe: same
  (test.id('ag1330_e4'), 'ag1330-8', 'code.sender@ag1330mail.test', 'Codes', 'Your verification code', 'Your verification code is 123456', now() - interval '1 hour', false),   -- date-safe: same
  (test.id('ag1330_e5'), 'ag1330-9', 'letter@ag1330mail.test', 'Letter', 'June deals', 'ag1330 deals. Unsubscribe here', now() - interval '1 hour', false);   -- date-safe: same
insert into comms_reviewed (kind, item_id, reason, marked_by) values ('email', test.id('ag1330_e2'), 'not a customer', test.id('ag1217_admin'));
select test.eq('REQ-1330: a lead''s conversation holds every email and lead of that address, each once, and no other address',
  (select string_agg(i.body, '|' order by i.at) from app.msg_items('l:' || test.id('ag1330_l2'), 80) i), 'ag1330 first question|ag1330 second question|ag1330 third email, no lead of its own');
select test.eq('REQ-1330: a phone two leads share with different emails joins nothing',
  (select string_agg(i.body, '|') from app.msg_items('l:' || test.id('ag1330_l4'), 80) i), 'ag1330 pat one');
select test.eq('REQ-1330: one item per person: the newest lead, and the email with no lead',
  (select string_agg(w.convo, ',' order by w.convo) from app.agent_waits(test.id('ag1217_admin'), now()) w
    where w.convo in ('l:' || test.id('ag1330_l1'), 'l:' || test.id('ag1330_l2'), 'l:' || test.id('ag1330_l3')) or w.convo like 'e:%' and w.said like 'ag1330%'),
  (select string_agg(k, ',' order by k) from unnest(array['l:' || test.id('ag1330_l2'), 'l:' || test.id('ag1330_l3'), 'e:' || test.id('ag1330_e1')]) k));
-- REQ-1059 (7667): the check reads a conversation once, in the Messages list (it read each three times and took 7 s of its 8)
do $t$
declare v uuid := test.id('ag1217_admin'); v_list bigint; v_all bigint; v_once bigint;
  v_n constant text := $q$select coalesce(sum(calls), 0) from pg_stat_xact_user_functions where funcname = 'msg_items_base'$q$;
begin
  set local track_functions = 'all';
  perform count(*) from app.msg_list_rows(v);
  execute v_n into v_list;
  perform count(*) from app.agent_waits(v, now());
  execute v_n into v_all;
  -- read again: a conversation that ends with a note, and the emails with no lead (their own list, then their last words)
  select count(*) filter (where last_dir not in ('in', 'out')) * 2 + (select count(distinct lower(e.from_address)) * 2 from inbound_emails e
    where not e.automated and e.renter_id is null and e.owner_id is null and e.received_at > now() - interval '14 days') into v_once from app.msg_list_rows(v);
  perform test.ok('REQ-1059: the agents'' check reads each conversation once', v_list > 0 and v_all - v_list <= v_list + v_once and v_list > v_once);
end $t$;
select test.mk_owner('ag7567_owner');
update owners set phone = '416-555-7567' where id = test.id('owner:ag7567_owner');   -- fixtures share one phone, and one phone is one person
insert into messages (direction, channel, body, owner_id, occurred_at, status) values
  ('inbound', 'portal', 'ag7567 what rate and price do you offer for my car?', test.id('owner:ag7567_owner'), now() - interval '1 hour', 'received');   -- date-safe: inside the 14-day window
select app.agent_sweep();
select test.eq('REQ-1330: the sweep gives the person once to Sales and the email to customer service',
  (select string_agg(role || '/' || split_part(source_ref, ':', 1), ',' order by role) from agent_escalations
    where source_ref like any (array['l:' || test.id('ag1330_l1') || '@%', 'l:' || test.id('ag1330_l2') || '@%', 'e:' || test.id('ag1330_e1') || '@%'])), 'cs/e,sales/l');
select test.eq('7567: an owner who asks about a rate goes to customer service, not Sales',
  (select string_agg(role, ',') from agent_escalations where source_ref like 'o:' || test.id('owner:ag7567_owner') || '@%'), 'cs');
-- the answer to an email with no lead goes by email, once; nothing goes to a dismissed, automatic or bulk sender
create function test.ag1330_reply(p_key text, p_body text) returns text language plpgsql as $$
declare a jsonb := jsonb_build_object('convo', p_key, 'body', p_body); r jsonb;
begin
  r := app.api_call(test.ag1217_h('ag1217-cs'), 'reply_message', a, 'test');
  if r #>> '{result,preview_id}' is null then return coalesce(r #>> '{error,message}', r ->> 'error', r::text); end if;
  r := app.api_call(test.ag1217_h('ag1217-cs'), 'reply_message', a || jsonb_build_object('confirm', true, 'preview_id', r #>> '{result,preview_id}'), 'test');
  return coalesce(r #>> '{result,result,by}', r #>> '{error,message}', r ->> 'error', r::text);
end $$;
select test.ok('REQ-1330: an email address or a phone number in the answer is refused', test.ag1330_reply('e:' || test.id('ag1330_e1'), 'Write to us at help@carmacars.ca') like '%Take the phone number%'
  and test.ag1330_reply('e:' || test.id('ag1330_e1'), 'Call 416-555-0000') like '%Take the phone number%');
select test.eq('REQ-1330: an email with no lead is answered by email', test.ag1330_reply('e:' || test.id('ag1330_e1'), 'Yes, we rent by the month: which dates?'), 'email');
select test.eq('REQ-1330: it goes to that sender alone, through the lead reply email',
  (select string_agg(payload ->> 'to', ',') from app_events where code = 'sales_lead_reply' and payload ->> 'answer' like 'Yes, we rent by the month%'), 'una.known@ag1330mail.test');
select test.ok('REQ-1330: a second reply before they write again is refused', test.ag1330_reply('e:' || test.id('ag1330_e1'), 'Just checking in.') like '%already answered them%');
select test.eq('REQ-1330: message_thread shows the email and our answer',
  (select string_agg(i ->> 'dir', ',') from jsonb_array_elements(app.api_call(test.ag1217_h('ag1217-cs'), 'message_thread', jsonb_build_object('convo', 'e:' || test.id('ag1330_e1')), 'test') #> '{result,items}') i), 'in,out');
select test.eq('REQ-1330: a dismissed sender, a no-reply address, a code and a newsletter are never answered',
  (select count(*)::integer from unnest(array['e2', 'e3', 'e4', 'e5']) k where test.ag1330_reply('e:' || test.id('ag1330_' || k), 'Thank you for your message.') like '%no answer%'), 4);
insert into email_suppressions (email, scope, reason) values ('una.known@ag1330mail.test', 'all', 'complaint');
insert into inbound_emails (id, message_id, from_address, subject, body) values (test.id('ag1330_e6'), 'ag1330-10', 'una.known@ag1330mail.test', 'Re: Your cars', 'ag1330 again');
select test.ok('REQ-1330: an address on the stop list is never answered', test.ag1330_reply('e:' || test.id('ag1330_e6'), 'Thank you.') like '%stop list%');
select test.throws('REQ-1330: a salesperson cannot open such an email', format($$select app.api_msg_thread(%L, jsonb_build_object('convo', 'e:' || %L))$$, test.id('mi6405_staff'), test.id('ag1330_e1')), '%not yours%');
-- what a lead's conversation may hold, who may open it, how it is answered and when it is queued
select test.mk_renter('ag1330_renter', false);
update renters set email = 'tie.renter@ag1330mail.test' where id = test.id('renter:ag1330_renter');
select test.mk_user('ag1330_rep', 'va', 'sales');
insert into insurers (id, name) values (test.id('ag1330_ins'), 'Ag1330 Mutual');
alter table leads disable trigger leads_zzz_auto_merge;   -- each lead stays its own; one is merged below by hand
insert into leads (id, kind, name, email, phone, source, status, message, created_at) values
  (test.id('ag1330_tie'), 'contact', 'Tie One', 'tie.renter@ag1330mail.test', '416-555-1331', 'web', 'new', 'ag1330 tie form', now() - interval '3 hours'),   -- date-safe: inside the 14-day window
  (test.id('ag1330_rep1'), 'contact', 'Rep One', 'rep.one@ag1330mail.test', '416-555-1332', 'email', 'new', 'ag1330 rep one', now() - interval '5 hours'),   -- date-safe: same
  (test.id('ag1330_rep2'), 'contact', 'Rep One', 'Rep.One@ag1330mail.test', null, 'email', 'new', 'ag1330 rep two', now() - interval '3 hours'),   -- date-safe: same
  (test.id('ag1330_rep3'), 'contact', 'Rep Three', 'rep.three@ag1330mail.test', '+1 416 555 1332', 'web', 'new', 'ag1330 rep three', now() - interval '3 hours'),   -- date-safe: same
  (test.id('ag1330_free'), 'contact', 'Free One', 'free.one@ag1330mail.test', '416-555-1333', 'web', 'new', 'ag1330 free', now() - interval '3 hours'),   -- date-safe: same
  (test.id('ag1330_txt1'), 'contact', 'Tex Ting', 'tex.ting@ag1330mail.test', '416-555-1334', 'web', 'new', 'ag1330 text one', now() - interval '5 hours'),   -- date-safe: same
  (test.id('ag1330_txt2'), 'contact', 'Tex Ting', 'tex.ting@ag1330mail.test', null, 'web', 'new', 'ag1330 text two', now() - interval '3 hours'),   -- date-safe: same
  (test.id('ag1330_keep'), 'contact', 'Kim Keep', 'kim.keep@ag1330mail.test', '416-555-1335', 'web', 'new', 'ag1330 kept words', now() - interval '5 hours'),   -- date-safe: same
  (test.id('ag1330_fold'), 'contact', 'Kim Keep', 'other.keep@ag1330mail.test', '416-555-1335', 'email', 'new', 'ag1330 merged words', now() - interval '3 hours'),   -- date-safe: same
  (test.id('ag1330_form'), 'contact', 'Fo Rm', 'held.mail@ag1330mail.test', '416-555-1336', 'web', 'new', 'ag1330 typed form', now() - interval '3 hours');   -- date-safe: same
alter table leads enable trigger leads_zzz_auto_merge;
select app.lead_merge(null, test.id('ag1330_keep'), test.id('ag1330_fold'));
insert into inbound_emails (id, message_id, from_address, subject, body, received_at, automated, renter_id, insurer_id) values
  (test.id('ag1330_e7'), 'ag1330-11', 'tie.renter@ag1330mail.test', 'My booking', 'ag1330 the renter''s own words', now() - interval '2 hours', false, test.id('renter:ag1330_renter'), null),   -- date-safe: same
  (test.id('ag1330_e8'), 'ag1330-12', 'tie.renter@ag1330mail.test', 'Claim', 'ag1330 the insurer''s email', now() - interval '2 hours', false, null, test.id('ag1330_ins')),   -- date-safe: same
  (test.id('ag1330_e9'), 'ag1330-13', 'held.mail@ag1330mail.test', 'Hello', 'ag1330 from the address itself', now() - interval '4 hours', false, null, null),   -- date-safe: same
  (test.id('ag1330_e10'), 'ag1330-14', 'old.mail@ag1330mail.test', 'Hello', 'ag1330 before this shipped', timestamptz '2026-12-23 10:00 America/Toronto', false, null, null),
  (test.id('ag1330_e11'), 'ag1330-15', 'new.mail@ag1330mail.test', 'Hello', 'ag1330 after this shipped', timestamptz '2026-12-24 10:00 America/Toronto', false, null, null);
insert into phone_threads (id, number, insurer_id) values (test.id('ag1330_pt1'), '+14165551331', test.id('ag1330_ins'));
insert into phone_threads (id, number, lead_id) values (test.id('ag1330_pt2'), '+14165551334', test.id('ag1330_txt1'));
insert into phone_activity (thread_id, kind, direction, body, started_at, lead_id) values
  (test.id('ag1330_pt1'), 'text', 'in', 'ag1330 the insurer''s text', now() - interval '2 hours', null),   -- date-safe: same
  (test.id('ag1330_pt2'), 'text', 'in', 'ag1330 their text', now() - interval '2 hours', test.id('ag1330_txt1'));   -- date-safe: same
select test.eq('REQ-1330: an email tied to a renter or an insurer never shows in a lead',
  (select string_agg(i.body, '|' order by i.at) from app.msg_items('l:' || test.id('ag1330_tie'), 80) i where i.channel <> 'sms'), 'ag1330 tie form');
select test.eq('REQ-1330: an insurer''s phone conversation never shows in a lead',
  (select count(*)::integer from app.msg_items('l:' || test.id('ag1330_tie'), 80) i where i.channel = 'sms'), 0);
select test.eq('REQ-1330: an email from before this shipped is not queued, a newer one is',
  (select string_agg(m.id::text, ',') from app.email_waits(timestamptz '2026-12-25 12:00 America/Toronto') m where m.id in (test.id('ag1330_e10'), test.id('ag1330_e11'))), test.id('ag1330_e11')::text);
update leads set assigned_to = test.id('ag1330_rep') where id = test.id('ag1330_rep1');
select test.eq('REQ-1330: Sales does not open an unassigned lead whose email or phone is on another salesperson''s lead',
  (select string_agg(app.msg_can(test.id('mi6405_staff'), 'l:' || test.id('ag1330_' || k))::text, ',' order by k) from unnest(array['free', 'rep1', 'rep2', 'rep3']) k), 'true,false,false,false');
select test.eq('REQ-1330: the salesperson who has the person opens them all',
  (select string_agg(app.msg_can(test.id('ag1330_rep'), 'l:' || test.id('ag1330_' || k))::text, ',' order by k) from unnest(array['free', 'rep1', 'rep2', 'rep3']) k), 'true,true,true,true');
select test.eq('REQ-1330: staff text the number a person wrote from, also when that text is on their other lead',
  public.server_msg(test.id('ag1217_admin'), 'reply_target', jsonb_build_object('key', 'l:' || test.id('ag1330_txt2'))) ->> 'thread', test.id('ag1330_pt2')::text);
select test.eq('REQ-1330: the words of a merged lead stay in the conversation of the lead it went to',
  (select string_agg(i.body, '|' order by i.at) from app.msg_items('l:' || test.id('ag1330_keep'), 80) i), 'ag1330 kept words|ag1330 merged words');
select test.eq('REQ-1330: last words from another address are not answered to this lead''s email', app.agent_reply_by('l:' || test.id('ag1330_keep')), 'sms');
select test.eq('REQ-1330: a web form that names an address with its own emails is answered to that address, not to the typed phone', app.agent_reply_by('l:' || test.id('ag1330_form')), 'email');
-- the queue: work handed back stays with its person when leads are joined; work that never ran does not hold the person back
create function test.ag1330_waits(variadic p_ids text[]) returns text language sql as $$
  select string_agg(k, ',' order by k) from unnest(p_ids) k join app.agent_waits(test.id('ag1217_admin'), now()) w
      on split_part(w.convo, ':', 2)::uuid in (test.id('ag1330_' || k), test.id('renter:ag1330_' || k)) $$;
insert into agent_escalations (id, role, source, source_ref, title, priority, status, outcome, created_at, finished_at)
select test.id('ag1330_run'), 'sales', 'inbox', 'l:' || l.id || '@' || floor(extract(epoch from l.created_at))::bigint, 'ag1330 run', 2, 'handed_back', 'ag1330 a person must act', now() - interval '4 hours', now() - interval '10 minutes'   -- date-safe: inside the half hour of 7817
  from leads l where l.id = test.id('ag1330_rep1');
select test.eq('REQ-1330: a conversation handed back is not run again because its leads are now one', test.ag1330_waits('rep1', 'rep2', 'free'), 'free');
update agent_escalations set status = 'failed', created_at = now() - interval '2 hours' where id = test.id('ag1330_run');   -- date-safe: after their last words
select test.eq('REQ-1330: a run that failed on their other lead does not hold the person back', test.ag1330_waits('rep1', 'rep2'), 'rep2');
select test.eq('REQ-1330: a lead waits for the same person''s renter conversation', test.ag1330_waits('tie', 'renter'), 'renter');
update agent_roles set enabled = false where role = 'cs';
select test.eq('REQ-1330: but not while the agent for renters is off', test.ag1330_waits('tie', 'renter'), 'renter,tie');
update agent_roles set enabled = true where role = 'cs';
delete from agent_escalations where id = test.id('ag1330_run');

-- To dos: a booking request goes to Sales, field work to Fleet (REQ-1564)
select test.eq('REQ-1330: field To dos are with Fleet', app.agent_todo_role('booking_request', 'cs') || '/' || app.agent_todo_role('schedule_detail', 'fleet') || '/' || app.agent_role_from('who is on shift', false), 'sales/fleet/fleet');
select test.mk_user('ag1330_field', 'admin');
insert into api_keys (user_id, name, prefix, key_hash, scopes) values (test.id('ag1330_field'), 'ag1330 field', 'ccak_ag1330', test.ag1217_h('ag1330-field'), array['admin:read', 'admin:write']);
create table test.ag1330_fleet as select user_id, enabled from agent_roles where role = 'fleet';
update agent_roles set user_id = test.id('ag1330_field'), enabled = true where role = 'fleet';   -- directly: the academy gate is tested above
update agent_escalations set status = 'cancelled' where status = 'queued' and source = 'todo';
insert into tasks (id, queue, task_type, title, priority, due_at, created_at) values
  (test.id('ag1330_t1'), 'cs', 'booking_request', 'ag1330 request', 'urgent', now() - interval '9 days', now() - interval '1 hour'),   -- date-safe: relative wait
  (test.id('ag1330_t2'), 'fleet', 'job_unacknowledged', 'ag1330 job', 'urgent', now() - interval '9 days', now() - interval '1 hour');    -- date-safe: same
select app.agent_sweep();
select test.eq('REQ-1330: the booking request is with Sales, the field job with Fleet',
  (select string_agg(t.title || ':' || e.role, ',' order by t.title) from agent_escalations e join tasks t on t.id::text = e.source_ref where e.source = 'todo' and t.title like 'ag1330 %'),
  'ag1330 job:fleet,ag1330 request:sales');
-- REQ-1470: a request waits 3 minutes for Sales, not 20, and comes before everything else; a recent lead is followed up; an old one is not
insert into tasks (id, queue, task_type, title, priority, created_at) values
  (test.id('ag1470_t1'), 'cs', 'booking_request', 'ag1470 request', 'high', now() - interval '4 minutes'),
  (test.id('ag1470_t8'), 'cs', 'reoffer_booking', 'ag1470 car taken', 'high', now() - interval '4 minutes'),
  (test.id('ag1470_t2'), 'cs', 'booking_request', 'ag1470 too new', 'high', now() - interval '1 minute'),
  (test.id('ag1470_t3'), 'sales', 'expired_offer_lead', 'ag1470 lead', 'normal', now() - interval '1 hour'),
  (test.id('ag1470_t5'), 'sales', 'expired_offer_lead', 'ag1470 old lead', 'normal', now() - interval '5 days'),
  (test.id('ag1470_t7'), 'sales', 'expired_offer_lead', 'ag1470 done by service', 'normal', now() - interval '1 hour'),
  (test.id('ag1470_t6'), 'sales', 'capture_follow_up', 'ag1470 form never sent', 'normal', now() - interval '1 hour'),
  (test.id('ag1470_t4'), 'cs', 'email_reply', 'ag1470 other', 'high', now() - interval '4 minutes');
insert into agent_escalations (role, source, source_ref, title, status, finished_at) values ('cs', 'todo', test.id('ag1470_t7')::text, 'ag1470 done by service', 'done', now());
update agent_escalations set status = 'done', finished_at = now() where source = 'todo' and source_ref = test.id('ag1330_t1')::text;   -- at most three wait for one agent
select app.agent_sweep();
select test.eq('REQ-1470: the request and the renter whose car was taken first, then the lead',
  (select string_agg(t.title || ':' || e.role || ':' || e.priority, ',' order by t.title) from agent_escalations e join tasks t on t.id::text = e.source_ref where e.source = 'todo' and t.title like 'ag1470 %'),
  'ag1470 car taken:sales:2,ag1470 done by service:cs:3,ag1470 lead:sales:3,ag1470 request:sales:2');   -- the one service did keeps its one run
-- 7903 (REQ-1497): a run that ended as done, with the To do open and nothing sent, is not the last one; one that wrote to the renter is
create function test.ag1497_runs(p_actions jsonb, p_minutes integer) returns integer language plpgsql as $$
begin
  update agent_escalations set status = 'done', actions = p_actions, finished_at = now() - make_interval(mins => p_minutes)
   where source = 'todo' and source_ref = test.id('ag1470_t8')::text and status = 'queued';
  perform app.agent_sweep();
  return (select count(*) from agent_escalations where source = 'todo' and source_ref = test.id('ag1470_t8')::text);
end $$;
create temp table ag1497_n (i integer generated always as identity, n integer);
insert into ag1497_n (n) select test.ag1497_runs('[]', 5);                                                      -- too soon
update agent_escalations set status = 'queued' where source = 'todo' and source_ref = test.id('ag1470_t8')::text;
insert into ag1497_n (n) select test.ag1497_runs('[{"tool": "reply_message", "ok": true}]', 20);                -- it wrote
update agent_escalations set status = 'queued' where source = 'todo' and source_ref = test.id('ag1470_t8')::text;
insert into ag1497_n (n) select test.ag1497_runs('[{"tool": "reply_message:preview", "ok": true}, {"tool": "send_offer", "ok": false}]', 20);   -- nothing went out
insert into ag1497_n (n) select test.ag1497_runs('[]', 20);
insert into ag1497_n (n) select test.ag1497_runs('[]', 20);                                                     -- three at most
delete from agent_escalations where source = 'todo' and source_ref = test.id('ag1470_t8')::text;
update tasks set created_at = now() - interval '2 days' where id = test.id('ag1470_t8');
insert into agent_escalations (role, source, source_ref, title, status, finished_at) values ('sales', 'todo', test.id('ag1470_t8')::text, 'x', 'done', now() - interval '1 hour');
select app.agent_sweep();
insert into ag1497_n (n) select count(*) filter (where status = 'queued') from agent_escalations where source = 'todo' and source_ref = test.id('ag1470_t8')::text;   -- an old one is left alone
-- the renter was written to since, by another run or a person: also a text that is held for the morning; before that, the To do goes out again
create temp table ag1497_b as select b.id, b.renter_id from bookings b join renters r on r.id = b.renter_id where not app.booking_is_test(b.id) and not app.person_only(r.email, r.mobile) order by b.id limit 1;
create function test.ag1497_again() returns integer language plpgsql as $$
begin
  delete from agent_escalations where source = 'todo' and source_ref = test.id('ag1470_t8')::text;
  update tasks set created_at = now() - interval '2 hours', booking_id = (select id from ag1497_b) where id = test.id('ag1470_t8');
  insert into agent_escalations (role, source, source_ref, title, status, finished_at) values ('sales', 'todo', test.id('ag1470_t8')::text, 'x', 'done', now() - interval '1 hour');
  perform app.agent_sweep();
  return (select count(*) from agent_escalations where source = 'todo' and source_ref = test.id('ag1470_t8')::text and status = 'queued');
end $$;
insert into ag1497_n (n) select test.ag1497_again();
begin;
insert into phone_threads (id, number, renter_id) select test.id('ag1497_thread'), '+14165550197', renter_id from ag1497_b on conflict do nothing;
insert into phone_outbox (thread_id, to_number, body, kind, renter_id, sent_by, status, hold_until)
select (select id from phone_threads where renter_id = b.renter_id or number = '+14165550197' limit 1), '+14165550197', 'x', 'staff', b.renter_id, test.id('ag1217_admin'), 'queued', now() + interval '8 hours' from ag1497_b b;
create temp table ag1497_held on commit drop as select test.ag1497_again() as n;
insert into ag1497_n (n) select n from ag1497_held;
delete from phone_outbox where to_number = '+14165550197' and body = 'x';
insert into messages (channel, direction, renter_id, sent_by, status, body) select 'portal', 'outbound', renter_id, test.id('ag1217_admin'), 'queued', 'x' from ag1497_b;
insert into ag1497_n (n) select test.ag1497_again();
commit;
-- passed on to Customer service, which gave it to a person: Sales does not get it again (a booking request, where the two are kept apart)
delete from agent_escalations where source = 'todo' and source_ref = test.id('ag1470_t1')::text;
insert into agent_escalations (role, source, source_ref, title, status, finished_at) values
  ('sales', 'todo', test.id('ag1470_t1')::text, 'x', 'done', now() - interval '1 hour'), ('cs', 'todo', test.id('ag1470_t1')::text, 'Passed on: x', 'handed_back', now() - interval '40 minutes');
select app.agent_sweep();
insert into ag1497_n (n) select count(*) filter (where status = 'queued') from agent_escalations where source = 'todo' and source_ref = test.id('ag1470_t1')::text;
select test.eq('REQ-1497: a renter who lost their car gets another run when nothing was sent, three at most, and an old one none', (select string_agg(n::text, ',' order by i) from ag1497_n), '1,1,2,3,3,0,1,0,0,0'::text);
select test.eq('REQ-1330: field words go to Fleet', app.agent_role_from('I want to talk to field staff', true) || '/' || app.agent_role_from('who is on shift', false), 'fleet/fleet');
-- schedule_detail: once for a car, never in the past, through the connector with a preview
create table test.ag1330_car as select v.id from vehicles v where v.retired_at is null
  and not exists (select 1 from bookings b where b.vehicle_id = v.id and b.status::text in ('on_rent', 'confirmed')) and not exists (select 1 from field_jobs j where j.vehicle_id = v.id) order by v.id limit 1;
select test.throws('REQ-1330: a detail is never scheduled in the past', format($$select app.schedule_detail(%L, jsonb_build_object('vehicle_id', %L, 'scheduled_at', now() - interval '1 hour'))$$, test.id('ag1330_field'), (select id from test.ag1330_car)), '%has not passed%');
create table test.ag1330_a as select jsonb_build_object('vehicle_id', (select id from test.ag1330_car), 'scheduled_at', now() + interval '1 day') as a;   -- date-safe: tomorrow, no rental on this car
create table test.ag1330_p as select app.api_call(test.ag1217_h('ag1330-field'), 'schedule_detail', (select a from test.ag1330_a), 'test') as j;
select app.api_call(test.ag1217_h('ag1330-field'), 'schedule_detail', (select a from test.ag1330_a) || jsonb_build_object('confirm', true, 'preview_id', (select j #>> '{result,preview_id}' from test.ag1330_p)), 'test');
select test.eq('REQ-1330: an agent schedules a detail, with nobody on it yet',
  (select count(*)::text || '/' || count(assigned_to)::text from field_jobs where vehicle_id = (select id from test.ag1330_car) and kind = 'detail' and status = 'scheduled'), '1/0');
select test.throws('REQ-1330: a car has one open detail job', format($$select app.schedule_detail(%L, (select a from test.ag1330_a))$$, test.id('ag1330_field')), '%already has an open detail%');
-- 7730 (REQ-1391): with nobody on shift the item lists the field people who may take a job, and the job goes to the first one
begin;
update field_shift_plans set cancelled_at = now() where cancelled_at is null;
update field_shift_slots set cancelled_at = now() where cancelled_at is null;
create temp table ag7728_first as select (regexp_match(app.agent_shift_lines(now()), 'the first one first: [^(]*\(([0-9a-f-]{36})\)'))[1]::uuid as id;
select app.assign_field_job((select id from field_jobs where vehicle_id = (select id from test.ag1330_car) and kind = 'detail'), (select id from ag7728_first), test.id('ag1330_field'));
select test.ok('7730: with nobody on shift the detail goes to the first field person the item names', (select j.assigned_to = f.id and app.is_field_person(f.id) from field_jobs j, ag7728_first f where j.vehicle_id = (select id from test.ag1330_car) and j.kind = 'detail'));
rollback;
-- 7730: the site's own line on a lead is not the person's words: it never waits, and it does not hide a real question before it
alter table leads disable trigger leads_zzz_auto_merge;
insert into leads (id, kind, name, email, source, status, message, created_at) values
  (test.id('ag1330_prize'), 'other', 'Pri Ze', 'pri.ze@ag1330mail.test', 'discount_game', 'new', 'ag1330 claimed a prize', now() - interval '3 hours'),   -- date-safe: inside the 14-day window
  (test.id('ag1330_ask'), 'contact', 'As King', 'as.king@ag1330mail.test', 'web', 'new', 'ag1330 can I bring a dog', now() - interval '3 hours'),   -- date-safe: same
  (test.id('ag1330_ask2'), 'contact', 'As King', 'as.king@ag1330mail.test', 'unfinished_form', 'new', 'ag1330 typed and not sent', now() - interval '2 hours');   -- date-safe: same
alter table leads enable trigger leads_zzz_auto_merge;
select test.eq('7730: a prize claim waits for nobody, a question before an unfinished form still waits, with its own words',
  (select string_agg(w.said, '|') from app.agent_waits(test.id('ag1217_admin'), now()) w where w.convo in ('l:' || test.id('ag1330_prize'), 'l:' || test.id('ag1330_ask'), 'l:' || test.id('ag1330_ask2'))), 'ag1330 can I bring a dog');
select test.eq('7730: the Messages list shows the question as waiting, the prize claim not',
  (select string_agg(x.convo, ',') from app.msg_list_rows(test.id('ag1217_admin')) x where x.waiting_since is not null and x.convo in ('l:' || test.id('ag1330_prize'), 'l:' || test.id('ag1330_ask2'))), 'l:' || test.id('ag1330_ask2'));
select test.eq('7730: the conversation shows the site''s line as a system line',
  (select string_agg(i.dir || ' ' || i.body, '|' order by i.at) from app.msg_items('l:' || test.id('ag1330_ask2'), 80) i), 'in ag1330 can I bring a dog|sys ag1330 typed and not sent');
-- 7750 (REQ-1396): a renter due within a day is answered on each new message, also after a hand back; list_comms shows portal messages
begin;
select test.mk_renter('ag1396_soon', false), test.mk_renter('ag1396_later', false), test.mk_vehicle('ag1396_car', 'ag7567_owner'), test.mk_vehicle('ag1396_car2', 'ag7567_owner');
update renters r set mobile = v.tel, email = v.mail from (values ('ag1396_soon', '416-555-1396', 'soon@ag1396mail.test'), ('ag1396_later', '416-555-1397', 'later@ag1396mail.test')) v(l, tel, mail) where r.id = test.id('renter:' || v.l);
select test.mk_booking('CC-139601', 'ag1396_car', 'ag1396_soon', to_char(now() at time zone 'America/Toronto' + interval '3 hours', 'YYYY-MM-DD HH24:MI'), to_char(now() at time zone 'America/Toronto' + interval '2 days', 'YYYY-MM-DD HH24:MI'), 'confirmed', 20000);   -- date-safe: the rule is hours from now
select test.mk_booking('CC-139602', 'ag1396_car2', 'ag1396_later', to_char(now() at time zone 'America/Toronto' + interval '5 days', 'YYYY-MM-DD HH24:MI'), to_char(now() at time zone 'America/Toronto' + interval '7 days', 'YYYY-MM-DD HH24:MI'), 'confirmed', 20000);   -- date-safe: same
insert into messages (direction, channel, body, renter_id, occurred_at, status)
select 'inbound', 'portal', b.body, test.id('renter:' || l), now() - b.ago, 'received' from unnest(array['ag1396_soon', 'ag1396_later']) l,
  (values ('ag1396 first', interval '3 hours'), ('ag1396 are you there', interval '4 minutes')) b(body, ago);   -- date-safe: inside the 14-day window
insert into agent_escalations (role, source, source_ref, title, priority, status, outcome, created_at, finished_at)
select 'cs', 'inbox', 'r:' || test.id('renter:' || l) || '@' || floor(extract(epoch from now() - interval '3 hours'))::bigint, 'ag1396 run', 3, 'handed_back', 'ag1396 a person', now() - interval '170 minutes', now() - interval '160 minutes'   -- date-safe: inside the 12-hour hold
  from unnest(array['ag1396_soon', 'ag1396_later']) l;
create function pg_temp.w1396(p_now timestamptz default now()) returns text language sql as $$
  select string_agg(case w.convo when 'r:' || test.id('renter:ag1396_soon') then 'soon' else 'later' end || ' ' || w.said, ',') from app.agent_waits(test.id('ag1217_admin'), p_now) w
   where w.convo in ('r:' || test.id('renter:ag1396_soon'), 'r:' || test.id('renter:ag1396_later')) $$;
-- 7817 (REQ-1443): the 12-hour hold is gone for someone who writes again; once answered nobody waits
select test.eq('7817: a renter who writes again after a hand back is answered, due today or next week', (select string_agg(x, ',' order by x) from unnest(string_to_array(pg_temp.w1396(now() + interval '7 minutes'), ',')) x), 'later ag1396 are you there,soon ag1396 are you there');
savepoint ag7817;
insert into messages (direction, channel, body, renter_id, occurred_at, status) values ('outbound', 'portal', 'ag1396 answered', test.id('renter:ag1396_later'), now() - interval '1 minute', 'sent');   -- date-safe: the last word is ours
select test.eq('7817: not when our words are the last', pg_temp.w1396(now() + interval '7 minutes'), 'soon ag1396 are you there');
rollback to savepoint ag7817;
select test.eq('REQ-1464 (7890): due today, a new message does not start the wait again: only the last 30 seconds must be quiet',
  coalesce(pg_temp.w1396(now() - interval '225 seconds'), 'nobody') || '/' || coalesce(pg_temp.w1396(now() - interval '3 minutes'), 'nobody'), 'nobody/soon ag1396 are you there');
select test.ok('REQ-1464 (7890): a pickup in 3 hours is at the door, one in 5 days is not', app.renter_at_door(test.id('renter:ag1396_soon'), now()) and not app.renter_at_door(test.id('renter:ag1396_later'), now()));
-- 7891 (REQ-1464): an open request and no rental: Sales, who can send the offer
savepoint ag7891;
set local session_replication_role = replica;   -- a paid booking may not go back to a request
update bookings set status = 'requested' where booking_number = 'CC-139601';
select test.eq('REQ-1464 (7891): a renter with an open request and no rental is for Sales, one with a paid booking is not',
  app.renter_wants_offer(test.id('renter:ag1396_soon')) || '/' || app.renter_wants_offer(test.id('renter:ag1396_later')), 'true/false');
set local session_replication_role = origin;
select app.agent_sweep();
select test.ok('REQ-1464 (7891): and the sweep gives it to Sales', exists (select 1 from agent_escalations e where e.role = 'sales' and e.source_ref like 'r:' || test.id('renter:ag1396_soon') || '@%' and e.status = 'queued'));
rollback to savepoint ag7891;
select app.agent_sweep();
select test.ok('7750: it is first in the queue and names the booking', (select e.priority = 1 and e.detail like '%Due within a day: CC-139601, pickup %' from agent_escalations e
  where e.source_ref like 'r:' || test.id('renter:ag1396_soon') || '@%' and e.status = 'queued'));
update agent_escalations set status = 'handed_back', finished_at = now() where source_ref like 'r:' || test.id('renter:ag1396_soon') || '@%' and status = 'queued';
select test.ok('7750: the same message is never run twice', pg_temp.w1396() is null);
update agent_escalations set created_at = now() - interval '210 seconds' where source_ref like 'r:' || test.id('renter:ag1396_soon') || '@%' and priority = 1;   -- date-safe: before the next message
insert into messages (direction, channel, body, renter_id, occurred_at, status) values ('inbound', 'portal', 'ag1396 hello', test.id('renter:ag1396_soon'), now() - interval '3 minutes', 'received');   -- date-safe: same
select test.eq('7750: their next message is', pg_temp.w1396(), 'soon ag1396 hello');
insert into agent_escalations (role, source, source_ref, title, priority, status, outcome, created_at, finished_at)
select 'cs', 'inbox', 'r:' || test.id('renter:ag1396_soon') || '@' || n, 'ag1396 run', 1, 'handed_back', 'x', now() - interval '2 hours', now() - interval '1 hour' from generate_series(1, 8) n;   -- date-safe: inside the day
select test.ok('7750: after 6 runs in a day its person has it', pg_temp.w1396() is null);
update agent_escalations set created_at = now() - interval '2 days', finished_at = now() - interval '1 day' where title = 'ag1396 run';   -- date-safe: outside the day
savepoint ag7817b;
-- 7817: a wait that ended without an answer gets one more run after half an hour, not a third
delete from agent_escalations where source_ref like 'r:' || test.id('renter:ag1396_later') || '@%';
insert into agent_escalations (id, role, source, source_ref, title, priority, status, outcome, created_at, finished_at)
select test.id('ag7817_1'), 'cs', 'inbox', 'r:' || test.id('renter:ag1396_later') || '@' || floor(extract(epoch from w.waiting))::bigint, 'An ag7817 wait', 2, 'handed_back', 'x', now(), now() + interval '5 minutes'   -- date-safe: relative
  from app.agent_waits(test.id('ag1217_admin'), now() + interval '20 minutes') w where w.convo = 'r:' || test.id('renter:ag1396_later');
select test.ok('7817: the run that ended without an answer was for this wait', exists (select 1 from agent_escalations where id = test.id('ag7817_1')));
select test.ok('7817: not within the half hour', coalesce(pg_temp.w1396(now() + interval '20 minutes'), '') not like '%later%');
select test.ok('7817: after it they are given to an agent once more', pg_temp.w1396(now() + interval '40 minutes') like '%later%');
insert into agent_escalations (role, source, source_ref, title, priority, status, outcome, created_at, finished_at)
select role, source, source_ref, title, priority, status, outcome, now() + interval '41 minutes', now() + interval '42 minutes' from agent_escalations where id = test.id('ag7817_1');   -- date-safe: relative
select test.ok('7817: and not a third time', coalesce(pg_temp.w1396(now() + interval '3 hours'), '') not like '%later%');
-- the help is in: a person closes the hand-back with a note, the agent goes back to the customer
delete from agent_escalations where source_ref like 'r:' || test.id('renter:ag1396_later') || '@%' and id <> test.id('ag7817_1');
insert into tasks (id, queue, task_type, title, related_table, related_id) values (test.id('ag7817_t'), 'cs', 'agent_handback', 'An agent needs a person: ag7817', 'agent_escalations', test.id('ag7817_1'));
create function pg_temp.n7817() returns integer language sql as $$ select count(*)::integer from agent_escalations where status = 'queued' and title like 'The help is in: ag7817%' and source_ref like 'r:' || test.id('renter:ag1396_later') || '@%' $$;
update tasks set status = 'done', completed_at = now(), completed_by = test.id('ag1217_cs'), completion_note = 'by the agent' where id = test.id('ag7817_t');
select test.eq('7817: not when an agent closed it', pg_temp.n7817(), 0);
update tasks set status = 'open', completed_at = null, completed_by = null, completion_note = null where id = test.id('ag7817_t');
update tasks set status = 'done', completed_at = now(), completed_by = test.id('mi6405_staff'), completion_note = 'The tow is booked' where id = test.id('ag7817_t');
select test.eq('7817: a person''s note goes back to the customer through the agent', pg_temp.n7817(), 1);
update agent_escalations set status = 'cancelled' where status = 'queued' and title like 'The help is in: ag7817%';
update bookings set notes = 'Only a person writes to this renter.' where booking_number = 'CC-139602';
update tasks set status = 'open', completed_at = null where id = test.id('ag7817_t'); update tasks set status = 'done', completed_at = now() where id = test.id('ag7817_t');
select test.eq('7817: never to a renter kept with a person', pg_temp.n7817(), 0);
update bookings set notes = null where booking_number = 'CC-139602';
-- what came in while the agents were paused is answered once they run again
delete from agent_escalations where title like 'The help is in: ag7817%';
update agent_escalations set outcome = 'Agents are paused: the daily limit is used.', finished_at = now() - interval '5 minutes', created_at = now() - interval '6 minutes' where id = test.id('ag7817_1');   -- date-safe: relative
insert into messages (direction, channel, body, renter_id, occurred_at, status) values ('outbound', 'portal', 'ag1396 holding', test.id('renter:ag1396_later'), now() - interval '5 minutes', 'sent');   -- date-safe: relative
insert into agent_escalations (role, source, source_ref, title, status, outcome, finished_at) values ('cs', 'staff', 'ag7817_after', 'ag7817 after the pause', 'done', 'ok', now());
select app.agent_sweep();
select test.eq('7817: a wait met by the pause is queued again after it', (select count(*)::integer from agent_escalations where status = 'queued' and source_ref like 'r:' || test.id('renter:ag1396_later') || '@%'), 1);
rollback to savepoint ag7817b;
select test.mk_booking('CC-139603', 'ag1396_car2', 'ag1396_later', to_char(now() at time zone 'America/Toronto' - interval '2 hours', 'YYYY-MM-DD HH24:MI'), to_char(now() at time zone 'America/Toronto' + interval '1 day', 'YYYY-MM-DD HH24:MI'), 'closed', 20000);   -- date-safe: the rule is hours from now
select test.ok('7750: a renter who picked the car up 2 hours ago counts, one with nothing for days does not', app.renter_due_soon(test.id('renter:ag1396_later'), now()) like 'CC-139603, pickup %'
  and app.renter_due_soon(test.id('renter:ag1396_later'), now() + interval '3 days') is null);
select test.eq('7750: list_comms shows the portal messages of a booking, oldest first', (select string_agg((i ->> 'direction') || ' ' || (i ->> 'body'), '|') from jsonb_array_elements(app.comms_list('{"booking":"CC-139601","kinds":["portal"]}') -> 'items') i),
  'in ag1396 first|in ag1396 are you there|in ag1396 hello');
select test.ok('7750: they show without asking for a kind, and never on another renter', app.comms_list('{"booking":"CC-139601"}')::text like '%ag1396 hello%' and app.comms_list('{"booking":"CC-139602"}')::text not like '%ag1396 hello%');
rollback;
update agent_roles a set user_id = f.user_id, enabled = f.enabled from test.ag1330_fleet f where a.role = 'fleet';
update agent_escalations set status = 'cancelled' where status = 'queued' and (role = 'fleet' or detail like '%ag1330%' or title like '%ag1330%');
-- 7339: an agent answers a WhatsApp message the auto reply handed to staff: queued for Meta, the To do closes
insert into tasks (id, queue, task_type, title) values (test.id('ag1229_task'), 'cs', 'auto_reply_handoff', 'Answer Whatsapp: ag1229');
insert into auto_replies (channel, sender, question, status, task_id) values ('whatsapp', '14165551229', 'Is the Civic free on Saturday?', 'handoff', test.id('ag1229_task'));
select test.eq('7339: message_thread reads the WhatsApp message behind the To do',
  (select (j #>> '{result,reply_by}') || '/' || (j #>> '{result,items,0,body}') from (select app.api_call(test.ag1217_h('ag1217-cs'), 'message_thread', jsonb_build_object('convo', 's:' || test.id('ag1229_task')), 'test') j) x),
  'whatsapp/Is the Civic free on Saturday?');
select test.eq('7339: an email address in the answer is refused (REQ-613)',
  app.api_call(test.ag1217_h('ag1217-cs'), 'reply_message', jsonb_build_object('convo', 's:' || test.id('ag1229_task'), 'body', 'Write to x@example.test'), 'test') ->> 'ok', 'false');
create table test.ag1229_p as select app.api_call(test.ag1217_h('ag1217-cs'), 'reply_message', jsonb_build_object('convo', 's:' || test.id('ag1229_task'), 'body', 'Yes, the Civic is free on Saturday.'), 'test') j;
select app.api_call(test.ag1217_h('ag1217-cs'), 'reply_message', jsonb_build_object('convo', 's:' || test.id('ag1229_task'), 'body', 'Yes, the Civic is free on Saturday.',
  'confirm', true, 'preview_id', (select j #>> '{result,preview_id}' from test.ag1229_p)), 'test');
select test.eq('7339: the answer waits for Meta and the To do is done',
  (select count(*)::text from social_outbox where to_sender = '14165551229' and channel = 'whatsapp' and status = 'queued') || '/' || (select status from tasks where id = test.id('ag1229_task')), '1/done');
select test.eq('7339: the phone job is due while an answer waits', app.server_jobs_due() ->> 'phone', 'true');
select test.eq('7339: the Worker claims it', jsonb_array_length(public.server_social_outbox_claim(4)), 1);
select public.server_social_outbox_done(id, false, 'Meta 400: test') from social_outbox where to_sender = '14165551229';
update social_outbox set attempts = 3 where to_sender = '14165551229';
select public.server_social_outbox_claim(4);
select test.eq('7339: a row tried 3 times is not claimed again', (select status from social_outbox where to_sender = '14165551229'), 'queued');
update social_outbox set status = 'sending', attempts = 3 where to_sender = '14165551229';
select public.server_social_outbox_done(id, false, 'Meta 400: test') from social_outbox where to_sender = '14165551229';
select test.ok('7339: after 3 refusals it fails and a cs To do says so', (select status from social_outbox where to_sender = '14165551229') = 'failed'
  and exists (select 1 from tasks where task_type = 'social_send_failed' and queue = 'cs' and status = 'open'));
update auto_replies set created_at = now() - interval '25 hours' where sender = '14165551229';  -- date-safe: past Meta's 24 hours window
update tasks set status = 'open', completed_at = null where id = test.id('ag1229_task');
select test.eq('7339: past 24 hours it is refused (hand back)',
  app.api_call(test.ag1217_h('ag1217-cs'), 'reply_message', jsonb_build_object('convo', 's:' || test.id('ag1229_task'), 'body', 'Sorry for the wait.'), 'test') ->> 'ok', 'false');
select test.ok('sweep: an answered conversation is not waiting any more',
  not exists (select 1 from app.msg_summary('c:' || test.id('ag1217_chat'), null) s where s.first_in_after is not null));

-- REQ-1218: WhatsApp with the owners
select test.throws('wa: only an Admin sets the owners', format($$ select public.server_agent_wa_contact_save(%L, '{"name": "X", "phone": "416-555-1218"}') $$, test.id('ag1217_v1')), '');
select public.server_agent_wa_contact_save(test.id('ag1217_admin'), '{"name": "Owner One", "phone": "416-555-1218"}');
select test.eq('wa: a stranger is not a contact', public.server_agent_wa_inbound('14165550001', 'hello', false) ->> 'contact', 'false');
create table test.ag1217_in as select public.server_agent_wa_inbound('14165551218', 'Quote the Civic for next weekend', false) as r;
select test.eq('wa: the owner''s words become a request with a reply number',
  (select role || '/' || source || '/' || reply_phone from agent_escalations where number = (select r ->> 'number' from test.ag1217_in)),
  'sales/whatsapp/+14165551218');
select test.eq('wa: the same WhatsApp message delivered twice is one request',
  (select (public.server_agent_wa_inbound('14165551218', 'Is the Corolla back?', false, 'ag1217-msg-1') ->> 'reply' is not null)::text || '/'
       || coalesce(public.server_agent_wa_inbound('14165551218', 'Is the Corolla back?', false, 'ag1217-msg-1') ->> 'reply', 'none')), 'true/none');
-- the request finishes: the answer goes back to the sender; an urgent hand-back goes to every contact now, the rest at 8 pm (7304)
create table test.ag1217_urgent as select id from agent_escalations where role = 'sales' and status = 'queued' and source <> 'whatsapp' order by created_at limit 1;
update agent_escalations set priority = 1 where id = (select id from test.ag1217_urgent);
do $$
declare r jsonb; h text := test.ag1217_h('ag1217-sales');
begin
  loop
    r := public.server_agent_op(h, 'next', '{}', 'test');
    exit when r -> 'item' is null or jsonb_typeof(r -> 'item') = 'null';
    perform public.server_agent_op(h, 'finish', jsonb_build_object('id', r #>> '{item,id}', 'result', case when r #>> '{item,source}' = 'whatsapp' then 'done' else 'hand_back' end,
      'summary', 'Sent the offer CC-1 at the daily rate.'), 'test');
  end loop;
end $$;
select test.ok('wa: the answer to the owner''s request is queued to them', exists (select 1 from agent_wa_outbox o join agent_escalations e on e.id = o.escalation_id
  where e.source = 'whatsapp' and o.to_phone = '+14165551218' and o.ref like 're:%' and o.body like '%done%'));
select test.eq('wa: only the urgent hand-back goes to the owner right away, with the number to answer',
  (select count(*)::integer from agent_wa_outbox where ref like 'hb:%' and to_phone = '+14165551218' and body like '%needs a person%'), 1);
select test.ok('wa: the urgent one is that item', exists (select 1 from agent_wa_outbox where ref = 'hb:' || (select id from test.ag1217_urgent) || ':' || (select id from agent_wa_contacts where phone = '+14165551218')));
create table test.ag1217_pend as select public.server_agent_wa_pending() as v;
select test.eq('wa: one message per number, up to 6 items',
  (select jsonb_array_length(v) || '/' || (v -> 0 ->> 'to') from test.ag1217_pend), '1/+14165551218');
create table test.ag1217_sent as select (jsonb_array_elements_text(v -> 0 -> 'ids'))::uuid as id from test.ag1217_pend;
select test.eq('wa: what the poster took is held, not handed out twice', coalesce(public.server_agent_wa_pending() -> 0 -> 'ids' @> (select jsonb_agg(id) from test.ag1217_sent), false), false);
select public.server_agent_wa_done(array(select id from test.ag1217_sent), true);
select test.ok('wa: sent items are not sent again', not exists (select 1 from jsonb_array_elements(public.server_agent_wa_pending()) m, jsonb_array_elements_text(m -> 'ids') i
  where i::uuid in (select id from test.ag1217_sent)));
-- "AG-1234 ..." answers that item: the same agent takes it again with the answer
create table test.ag1217_ans as select public.server_agent_wa_inbound('14165551218',
  (select number from agent_escalations where status = 'handed_back' and role = 'sales' limit 1) || ' yes, go ahead', false) as r;
select test.eq('wa: an answer naming an item goes back to its agent',
  (select role || '/' || (detail like '%Their answer: AG-%') from agent_escalations where number = (select r ->> 'number' from test.ag1217_ans)), 'sales/true');
-- the day's summary: once, from 8 pm Toronto. The poster above makes the real day's summary when the clock is past 8 pm: forget what it told
update agent_blocks set told_at = null;
select app.agent_wa_digest((date '2026-03-10' + time '19:00') at time zone 'America/Toronto');
select app.agent_wa_digest((date '2026-03-10' + time '20:30') at time zone 'America/Toronto');
select app.agent_wa_digest((date '2026-03-10' + time '21:30') at time zone 'America/Toronto');
select test.eq('wa: one summary a day per owner, after 8 pm', (select count(*)::integer from agent_wa_outbox where ref like 'day:2026-03-10:%'), 1);
-- 7835 (REQ-1449): each new kind of block once, not a list of items
select test.eq('wa: the summary names each new kind of block and what happens now',
  (select (o.body like '%New blocks:%') || '/' || (o.body like '%, Sales%') || '/' || (o.body !~ 'AG-[0-9]') from agent_wa_outbox o where o.ref like 'day:2026-03-10:%'), 'true/true/true');
select app.agent_wa_digest((date '2026-03-11' + time '20:30') at time zone 'America/Toronto');
select test.ok('wa: the next day the same kinds are not told again',
  (select o.body like '%No new kind of block today.%' from agent_wa_outbox o where o.ref like 'day:2026-03-11:%'));
select test.eq('wa: the agent''s own code counts, an unknown one is read from the words',
  app.agent_block_code('money_off', 'the refund waits for an Admin') || '/' || app.agent_block_code('nonsense', 'I prepared the deposit release for an Admin') || '/' || app.agent_block_code(null, 'hm'), 'money_off/money_out/other');
select public.server_agent_wa_contact_save(test.id('ag1217_admin'), jsonb_build_object('id', (select id from agent_wa_contacts where phone = '+14165551218'), 'active', false));
select test.eq('wa: a switched-off owner is no contact', public.server_agent_wa_inbound('14165551218', 'hello', false) ->> 'contact', 'false');
select test.ok('wa: the server only may call it', not has_function_privilege('authenticated', 'public.server_agent_wa_pending()', 'execute')
  and has_function_privilege('service_role', 'public.server_agent_wa_pending()', 'execute'));

-- 7560 (REQ-1341): the activity list (did, handed to a person, failed) and the direct undo. Every call below goes through the
-- connector itself (preview, then confirm), so the log holds what it holds live.
select test.suite('99 req1341 agent activity and undo (7560)');
select test.mk_owner('rq1341_owner');
select test.mk_vehicle('rq1341_car', 'rq1341_owner');
select test.mk_renter('rq1341_renter');
select test.mk_booking('CC-9913410', 'rq1341_car', 'rq1341_renter', '2031-03-10 10:00', '2031-03-14 10:00', 'confirmed');
insert into leads (id, kind, name, email) values (test.id('rq1341_lead'), 'contact', 'Rq1341 Lead', 'rq1341@example.test');
insert into tasks (id, queue, task_type, title) values (test.id('rq1341_todo'), 'cs', 'rq1341', 'Rq1341 call back'), (test.id('rq1341_ad'), 'cs', 'account_deletion', 'Rq1341 delete an account'),
  (test.id('rq1341_ret'), 'cs', 'return_unconfirmed', 'Rq1341 is the car back');
update api_keys set scopes = scopes || array['bookings:write', 'owners:write'] where key_hash = test.ag1217_h('ag1217-cs');
create table test.rq1341 (k text primary key, id bigint);
create function test.rq1341_do(p_k text, p_tool text, a jsonb) returns void language plpgsql as $$
declare h text := test.ag1217_h('ag1217-cs'); r jsonb;
begin
  if p_tool not in ('update_booking', 'update_owner') then
    r := public.server_api_call(h, p_tool, a, 'test');
    if not (r ->> 'ok')::boolean then perform test.ok('undo set-up: preview ' || p_k, false, r ->> 'error'); end if;
    a := a || jsonb_build_object('confirm', true, 'preview_id', r #>> '{result,preview_id}');
  end if;
  r := public.server_api_call(h, p_tool, a, 'test');
  perform test.ok('undo set-up: ' || p_k, (r ->> 'ok')::boolean, r ->> 'error');
  insert into test.rq1341 select p_k, max(id) from api_calls where tool = p_tool;
end $$;
create function test.rq1341_undo(p_k text, p_confirm boolean) returns jsonb language sql as $$
  select public.server_agent_action_undo(test.id('ag1217_admin'), (select id from test.rq1341 where k = p_k), p_confirm) $$;
create function test.rq1341_row(p_k text) returns jsonb language sql as $$
  select r from jsonb_array_elements(public.server_agent_activity(test.id('ag1217_admin'), '{"limit": 100, "reads": ["whoami"]}') -> 'rows') r
   where (r ->> 'call')::bigint = (select id from test.rq1341 where k = p_k) $$;

select test.rq1341_do('note', 'update_booking', '{"booking_number": "CC-9913410", "changes": {"notes": "Agent note", "pickup_place": "Agent place"}}');
select test.rq1341_do('note2', 'update_booking', '{"booking_number": "CC-9913410", "changes": {"notes": "Agent note two"}}');
select test.rq1341_do('car', 'set_car_status', jsonb_build_object('vehicle', test.id('vehicle:rq1341_car'), 'status', 'cleaning', 'reason', 'Back from a rental'));
select test.throws('REQ-1483: an agent does not take a car off over a complaint', format($$ select app.vehicle_status_set(%L, %L) $$, (select user_id from api_keys where key_hash = test.ag1217_h('ag1217-cs')),
  jsonb_build_object('vehicle', test.id('vehicle:rq1341_car'), 'status', 'out_of_service', 'reason', 'Noise at the front')), 'does not take a car off');
select test.rq1341_do('lead', 'update_lead', jsonb_build_object('lead_id', test.id('rq1341_lead'), 'status', 'closed', 'reason', 'Wrong number'));
select test.rq1341_do('todo', 'complete_todo', jsonb_build_object('id', test.id('rq1341_todo'), 'note', 'Called'));
select test.rq1341_do('ad', 'complete_todo', jsonb_build_object('id', test.id('rq1341_ad'), 'note', 'Done'));
select test.rq1341_do('ret', 'complete_todo', jsonb_build_object('id', test.id('rq1341_ret'), 'note', 'It is back'));
select test.rq1341_do('expense', 'add_expense', '{"category": "other", "description": "Rq1341 soap", "amount_cents": 1000, "expense_on": "2026-03-10"}');

select test.eq('activity: a change names the record and links it', test.rq1341_row('note2') #>> '{record,path}', '/admin/bookings/CC-9913410');
select test.eq('activity: a change that can be undone says nothing against it', test.rq1341_row('note2') -> 'undo', '{}'::jsonb);
select test.eq('activity: a value set again since is not offered', test.rq1341_row('note') #>> '{undo,why}', 'It was changed again since');
select test.eq('activity: money is not undone here', test.rq1341_row('expense') #>> '{undo,why}', 'Touches money: correct it on the record');
create table test.rq1341_x as select xmax::text x from bookings where booking_number = 'CC-9913410';
select test.throws('undo: refused when the record changed since', $$ select test.rq1341_undo('note', true) $$, 'changed again since');
select test.ok('undo: the record is locked before it is compared', (select b.xmax::text <> o.x from bookings b, test.rq1341_x o where b.booking_number = 'CC-9913410'));

select test.eq('undo: the preview says what will change', test.rq1341_undo('note2', false) #>> '{changes,notes,after}', 'Agent note');
select test.eq('undo: the preview changes nothing', (select notes from bookings where booking_number = 'CC-9913410'), 'Agent note two');
select test.throws('undo: staff may not', format($$ select public.server_agent_action_undo(%L, %s, true) $$, test.id('rq6150_staff'), (select id from test.rq1341 where k = 'note2')), 'Only an Admin');
select test.throws('activity: staff may not', format($$ select public.server_agent_activity(%L, '{}') $$, test.id('rq6150_staff')), 'Only an Admin');
select test.ok('undo: the server only may call it', not has_function_privilege('authenticated', 'public.server_agent_action_undo(uuid, bigint, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.server_agent_activity(uuid, jsonb)', 'execute'));
create function test.rq1341_tell() returns trigger language plpgsql as $$
begin
  insert into app_events (code, entity, entity_id) values ('renter_booking_confirmed', 'booking', new.id);
  return null;
end $$;
create constraint trigger rq1341_tell after update on bookings deferrable initially deferred for each row when (new.booking_number = 'CC-9913410') execute function test.rq1341_tell();
select test.throws('undo: refused when a trigger held back to the commit would message the renter', $$ select test.rq1341_undo('note2', false) $$, 'would message a customer');
drop trigger rq1341_tell on bookings;
select test.eq('undo: done', test.rq1341_undo('note2', true) ->> 'done', 'true');
select test.eq('undo: the old value is back', (select notes from bookings where booking_number = 'CC-9913410'), 'Agent note');
select test.throws('undo: once only', $$ select test.rq1341_undo('note2', true) $$, 'already undone');
select test.eq('undo: the history names the Admin', (select actor_user_id from audit_log where action = 'agent_action_undo' and entity_id = (select id::text from test.rq1341 where k = 'note2')), test.id('ag1217_admin'));
select test.ok('activity: the row says who undid it', test.rq1341_row('note2') #>> '{undone,by}' is not null);

select test.rq1341_undo('car', true), test.rq1341_undo('lead', true), test.rq1341_undo('todo', true);
select test.eq('undo: a car status goes back', (select status::text from vehicles where id = test.id('vehicle:rq1341_car')), 'available');
select test.eq('undo: a closed lead is open again', (select status || '/' || (handled_at is null) from leads where id = test.id('rq1341_lead')), 'contacted/true');
select test.eq('undo: a To do is open again', (select status || '/' || (completed_at is null) from tasks where id = test.id('rq1341_todo')), 'open/true');
select test.throws('undo: a To do whose completion did more stays done', $$ select test.rq1341_undo('ad', true) $$, 'already did its work');
select test.eq('activity: that To do offers no undo', test.rq1341_row('ad') #>> '{undo,why}', 'Completing it already did its work');
select test.eq('activity: nor does the To do that cleared a return check', test.rq1341_row('ret') #>> '{undo,why}', 'Completing it already did its work');
insert into api_calls (user_id, tool, target, before, after, ok) values (test.id('ag1217_admin'), 'set_car_status', 'rq1341 person', '{"status": "available"}', '{"status": "cleaning"}', true);
select test.throws('undo: a person''s own call is not an agent''s action', format($$ select public.server_agent_action_undo(%L, %s, false) $$, test.id('ag1217_admin'),
  (select id from api_calls where target = 'rq1341 person')), 'not an agent');

-- putting a driver back on a handover that starts soon would send the renter new pickup details: refused, nothing changed
select test.mk_user('rq1341_drv1', 'field');
select test.mk_user('rq1341_drv2', 'field');
update users set phone = '+16475551341' where id in (test.id('rq1341_drv1'), test.id('rq1341_drv2'));
insert into field_jobs (id, kind, booking_id, vehicle_id, assigned_to, scheduled_at, status, place)
select test.id('rq1341_job'), 'handover', id, vehicle_id, test.id('rq1341_drv1'), pickup_at, 'scheduled', '1 Test St' from bookings where booking_number = 'CC-9913410';
select test.rq1341_do('job', 'assign_field_job', jsonb_build_object('id', test.id('rq1341_job'), 'to', test.id('rq1341_drv2')));
-- REQ-1491 (8037): with a default field person, an agent gives a field job to nobody else; an Admin still does
update program_settings set field_default_person = test.id('rq1341_drv1') where id is not null;
select test.ok('REQ-1491: an agent is refused anybody but the default field person, and told what to do',
  (select not (r ->> 'ok')::boolean or r::text like '%would be refused%' from public.server_api_call(test.ag1217_h('ag1217-cs'), 'assign_field_job', jsonb_build_object('id', test.id('rq1341_job'), 'to', test.id('rq1341_drv2')), 'test') r)
  and (select r::text like '%the default field person: assign it to them%' from public.server_api_call(test.ag1217_h('ag1217-cs'), 'assign_field_job', jsonb_build_object('id', test.id('rq1341_job'), 'to', test.id('rq1341_drv2')), 'test') r));
select test.throws('REQ-1491: by any door', format($$ select app.assign_field_job(%L, %L, %L) $$, test.id('rq1341_job'), test.id('rq1341_drv2'), (select user_id from agent_roles where user_id is not null and role = 'cs')), 'Only an Admin chooses');
select app.assign_field_job(test.id('rq1341_job'), test.id('rq1341_drv1'), (select user_id from agent_roles where user_id is not null and role = 'cs'));
select test.eq('REQ-1491: the default person it may', (select assigned_to from field_jobs where id = test.id('rq1341_job')), test.id('rq1341_drv1'));
select app.assign_field_job(test.id('rq1341_job'), test.id('rq1341_drv2'), test.id('ag1217_admin'));
select test.eq('REQ-1491: an Admin chooses anybody', (select assigned_to from field_jobs where id = test.id('rq1341_job')), test.id('rq1341_drv2'));
update program_settings set field_default_person = null where id is not null;
create table test.rq1341_ps as select id, notify_pickup_details_hours h from program_settings;
update program_settings set notify_pickup_details_hours = 200000 where id is not null;
select test.throws('undo: refused when it would message the renter', $$ select test.rq1341_undo('job', false) $$, 'would message a customer');
update program_settings p set notify_pickup_details_hours = x.h from test.rq1341_ps x where x.id = p.id;
select test.rq1341_undo('job', true);
select test.eq('undo: the job goes back to who had it', (select assigned_to from field_jobs where id = test.id('rq1341_job')), test.id('rq1341_drv1'));

-- the list: the three kinds, one agent, pages that neither repeat nor skip
create function test.rq1341_kinds(p jsonb) returns text language sql as $$
  select string_agg(distinct r ->> 'kind', ',' order by r ->> 'kind') || '/' || string_agg(distinct r ->> 'role', ',' order by r ->> 'role')
    from jsonb_array_elements(public.server_agent_activity(test.id('ag1217_admin'), p || '{"limit": 100, "reads": ["whoami", "message_thread"]}') -> 'rows') r $$;
select test.ok('activity: everything has all three kinds', test.rq1341_kinds('{}') like 'did,failed,person/%', test.rq1341_kinds('{}'));
select test.eq('activity: only what needs a person, of one agent', test.rq1341_kinds('{"kind": "person", "role": "sales"}'), 'person/sales');
select test.ok('activity: no reads and no previews', not exists (select 1 from jsonb_array_elements(public.server_agent_activity(test.id('ag1217_admin'), '{"limit": 100, "reads": ["whoami", "message_thread"]}') -> 'rows') r
  where r ->> 'tool' ~ '^(list_|get_|message_thread|agent_)|:preview$'));
do $$
declare v_all text[]; v_paged text[] := '{}'; r jsonb; v_cur text; i integer := 0;
begin
  v_all := array(select x ->> 'key' from jsonb_array_elements(public.server_agent_activity(test.id('ag1217_admin'), '{"limit": 100}') -> 'rows') with ordinality q(x, n) order by n);
  loop
    r := public.server_agent_activity(test.id('ag1217_admin'), jsonb_build_object('limit', 4, 'before', v_cur));
    v_paged := v_paged || array(select x ->> 'key' from jsonb_array_elements(r -> 'rows') with ordinality q(x, n) order by n);
    v_cur := r ->> 'next'; i := i + 1;
    exit when v_cur is null or cardinality(v_paged) >= cardinality(v_all) or i > 40;
  end loop;
  perform test.ok('activity: the pages are the list', cardinality(v_all) > 8 and v_paged[1:cardinality(v_all)] = v_all, cardinality(v_paged) || ' of ' || cardinality(v_all));
end $$;

-- 7564 (REQ-1174): an Admin types one line and the Sales agent enters the booking; nobody else's request can. Fixtures start with "ag1174".
select test.eq('REQ-1174: an Admin''s booking words go to Sales, also when they name a deposit or a pickup',
  public.server_agent_tell(test.id('ag1217_admin'), 'Book the ag1174 Corolla for Zed, pickup Friday 10 am, 3 days, $150, deposit paid') ->> 'role', 'sales');
select test.eq('REQ-1174: which words are a booking to enter', (select string_agg(app.agent_books(w)::text, ',' order by n) from unnest(array['Please enter this booking: Zed, Corolla', 'add a rental for Zed',
  'There is a booking that has to be input', 'book a detail for the Corolla', 'add a payment to the booking', 'Refund the deposit for CC-1']) with ordinality x(w, n)), 'true,true,true,false,false,false');
select test.eq('REQ-1480: a customer''s money words go to customer service, which can answer; our own To do words still go to Finance',
  app.agent_role_from('Book me a car, is the deposit refunded?', true) || '/' || app.agent_role_from('Refund the deposit for CC-1', false), 'cs/finance');
select test.mk_owner('ag1174_owner');
select test.mk_vehicle('AG1174', 'ag1174_owner');
select test.mk_renter('ag1174_renter');
update agent_escalations set status = 'cancelled' where role in ('sales', 'cs') and status in ('queued', 'running');
insert into agent_wa_contacts (name, phone) values ('Ag1174 Owner', '+14165551174');
-- one item runs at a time, written by p_by
create function test.ag1174_run(p_source text, p_by uuid, p_phone text default null, p_ref text default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  update agent_escalations set status = 'cancelled' where claimed_by in (test.id('ag1217_sales'), test.id('ag1217_cs')) and status = 'running';
  insert into agent_escalations (role, source, source_ref, title, status, asked_by, claimed_by, claimed_at, reply_phone)
  values ('sales', p_source, p_ref, 'ag1174 enter this booking', 'running', p_by, test.id('ag1217_sales'), now(), p_phone) returning id into v;
  return v;
end $$;
create function test.ag1174_may(p_key text default 'ag1217-sales', p_confirm boolean default true) returns boolean language sql as $$
  select public.server_agent_guard(test.ag1217_h(p_key), 'add_rental', p_confirm) is null $$;
create function test.ag1174_add(p jsonb) returns jsonb language sql as $$
  select app.api_call(test.ag1217_h('ag1217-sales'), 'add_rental', jsonb_build_object('vehicle_id', test.id('vehicle:AG1174'), 'renter_id', test.id('renter:ag1174_renter'),
    'pickup_at', '2031-08-04T10:00:00-04:00', 'return_at', '2031-08-07T10:00:00-04:00', 'rental_charge_cents', 15000, 'price_reason', 'The price the Admin gave') || p, 'test') $$;
do $$
begin
  perform test.eq('REQ-1174: with nothing running the Sales agent may not', test.ag1174_may(), false);
  perform test.ag1174_run('inbox', null, null, 'c:' || test.id('ag1217_chat') || '@9');
  perform test.eq('REQ-1174: a customer''s item may not, not even preview', test.ag1174_may() or test.ag1174_may('ag1217-sales', false), false);
  perform test.eq('REQ-1174: and the call itself is refused', test.ag1174_add('{}') ->> 'error', public.server_agent_guard(test.ag1217_h('ag1217-sales'), 'add_rental', false));
  perform test.ag1174_run('staff', test.id('rq6150_staff'));
  perform test.eq('REQ-1174: a staff member who is no Admin may not', test.ag1174_may(), false);
  perform test.ag1174_run('staff', test.id('ag1217_cs'));
  perform test.eq('REQ-1174: another agent''s account may not', test.ag1174_may(), false);
  perform test.ag1174_run('whatsapp', test.id('ag1217_admin'), '+14165551174');
  perform test.eq('REQ-1174: WhatsApp from a number that is no Admin''s phone may not', test.ag1174_may(), false);
  update users set phone = '416-555-1174' where id = test.id('ag1217_admin');
  perform test.eq('REQ-1174: WhatsApp from the Admin''s own phone may', test.ag1174_may(), true);
  update users set status = 'suspended' where id = test.id('ag1217_admin');
  perform test.eq('REQ-1174: a closed Admin account may not', test.ag1174_may(), false);
  update users set status = 'active' where id = test.id('ag1217_admin');
  perform test.ag1174_run('staff', test.id('ag1217_admin'));
  perform test.eq('REQ-1174: an Admin''s item may, for the Sales agent only, and never a past trip', test.ag1174_may()::text || '/' || test.ag1174_may('ag1217-cs') || '/'
    || (public.server_agent_guard(test.ag1217_h('ag1217-sales'), 'record_past_trip', true) is null), 'true/false/false');
  insert into agent_escalations (role, source, title, status, claimed_by, claimed_at) values ('sales', 'inbox', 'ag1174 second run', 'running', test.id('ag1217_sales'), now());
  perform test.eq('REQ-1174: a customer''s item running at the same time stops it', test.ag1174_may(), false);
  perform test.ag1174_run('staff', test.id('ag1217_admin'));
end $$;
select test.eq('REQ-1174: no payment, deposit, waiver, link that accepts for the renter, passed-over rule or free rental',
  (select string_agg(k, ',') from (values ('paid', '{"payment": {"mode": "other_way", "method": "cash"}}'::jsonb), ('link', '{"payment": {"mode": "link"}}'), ('deposit', '{"deposit": {"method": "cash"}}'),
     ('deposit_cents', '{"deposit_cents": 0}'), ('overlap', '{"clash_reason": "he said so"}'), ('policy', '{"fleet_policy_confirmed": true}'), ('free', '{"rental_charge_cents": 0}')) x(k, a)
    where coalesce(test.ag1174_add(a) ->> 'ok', '') <> 'false'), null);
select test.ok('REQ-1174: a renter on file is reused, not made again', test.ag1174_add(jsonb_build_object('renter_id', null, 'renter',
  (select jsonb_build_object('full_name', 'Zed Again', 'date_of_birth', '1990-01-01', 'mobile', r.mobile, 'email', coalesce(r.email, u.email)) from renters r left join users u on u.id = r.user_id where r.id = test.id('renter:ag1174_renter'))))
  ->> 'error' like '%renter_id ' || test.id('renter:ag1174_renter') || '%');
create table test.ag1174_p as select test.ag1174_add('{}') as j;
select test.ok('REQ-1174: the preview enters nothing', (select coalesce((j #>> '{result,preview}')::boolean, false) from test.ag1174_p)
  and not exists (select 1 from bookings where vehicle_id = test.id('vehicle:AG1174')));
create table test.ag1174_c as select test.ag1174_add(jsonb_build_object('confirm', true, 'preview_id', (select j #>> '{result,preview_id}' from test.ag1174_p))) as j;
select test.eq('REQ-1174: confirmed, the booking is entered with his price, unpaid and with no deposit taken',
  (select b.status::text || '/' || b.rental_charge_cents || '/' || (select count(*) from payments p where p.booking_id = b.id) || '/' || (select count(*) from deposits d where d.booking_id = b.id and d.status::text in ('held', 'captured'))
     from bookings b where b.booking_number = (select j #>> '{result,result,booking_number}' from test.ag1174_c)), 'confirmed/15000/0/0');
select test.ok('REQ-1174: the same dates again are refused', test.ag1174_add('{}') ->> 'error' like '%not available%');
select public.server_agent_op(test.ag1217_h('ag1217-sales'), 'finish', jsonb_build_object('id', (select id from agent_escalations where claimed_by = test.id('ag1217_sales') and status = 'running'), 'result', 'done',
  'summary', 'Entered as ' || (select j #>> '{result,result,booking_number}' from test.ag1174_c) || '.'), 'test');
select test.ok('REQ-1174: the Agent desk shows the request done with the booking number', exists (select 1 from jsonb_array_elements(app.agent_overview(test.id('ag1217_admin')) -> 'items') i
  where i ->> 'status' = 'done' and i ->> 'outcome' = 'Entered as ' || (select j #>> '{result,result,booking_number}' from test.ag1174_c) || '.'));
select test.eq('REQ-1174: once the item is finished the agent may not', test.ag1174_may(), false);

-- 7565 (REQ-1022): a hand-back about a conversation closes when a person answered or a later run ended done; not when only the agent answered.
-- Fixtures start with "ag1022"; every hand-back is an hour old.
insert into chat_conversations (id, visitor_id, number, status, name)
select test.id('ag1022_' || k), test.id('ag1022_v_' || k), 'LC-9102' || n, 'human', 'Ag1022 ' || k from unnest(array['person', 'agent', 'again', 'money', 'done', 'taken']) with ordinality x(k, n);
insert into chat_messages (conversation_id, sender, staff_id, body, at)
select test.id('ag1022_' || k), s, case w when 'person' then test.id('rq6150_staff') when 'agent' then test.id('ag1217_cs') end, 'ag1022 ' || w, now() - m * interval '1 minute'   -- date-safe: relative to the hand-back
  from (values ('person', 'visitor', 'asks', 90), ('person', 'staff', 'person', 30), ('agent', 'visitor', 'asks', 90), ('agent', 'staff', 'agent', 30),
               ('again', 'visitor', 'asks', 90), ('again', 'staff', 'person', 30), ('again', 'visitor', 'asks', 10), ('money', 'visitor', 'asks', 90), ('money', 'staff', 'person', 30),
               ('done', 'visitor', 'asks', 90), ('taken', 'visitor', 'asks', 90), ('taken', 'staff', 'person', 30)) x(k, s, w, m);
alter table leads disable trigger leads_zzz_auto_merge;
insert into leads (id, kind, name, email, source, status, message, created_at) values
  (test.id('ag1022_l1'), 'contact', 'Ag1022 Lead', 'lead.one@ag1022mail.test', 'web', 'new', 'ag1022 first', now() - interval '3 hours'),   -- date-safe: before the hand-back
  (test.id('ag1022_l2'), 'contact', 'Ag1022 Lead', 'Lead.One@ag1022mail.test', 'web', 'new', 'ag1022 second', now() - interval '2 hours');   -- date-safe: same
alter table leads enable trigger leads_zzz_auto_merge;
insert into tasks (id, queue, task_type, title, status, completed_at, completed_by) values
  (test.id('ag1022_o1'), 'cs', 'ag1022_check', 'ag1022 closed by a person', 'done', now(), test.id('rq6150_staff')),
  (test.id('ag1022_o2'), 'cs', 'ag1022_check', 'ag1022 closed by the agent', 'done', now(), test.id('ag1217_cs'));
insert into agent_escalations (id, role, source, source_ref, title, status, outcome, claimed_at, finished_at)
select test.id('ag1022_e_' || k), 'cs', case when k like 'o_' then 'todo' else 'inbox' end, case when k like 'o_' then test.id('ag1022_' || k)::text else case when k = 'l1' then 'l:' else 'c:' end || test.id('ag1022_' || k) || '@1' end,
       'ag1022 ' || k, 'handed_back', case when k = 'money' then 'ag1022: a person must refund them' else 'ag1022: a person must answer' end, now() - interval '65 minutes', now() - interval '1 hour'   -- date-safe: an hour old
  from unnest(array['person', 'agent', 'again', 'money', 'done', 'taken', 'l1', 'o1', 'o2']) k;
insert into tasks (id, queue, task_type, title, detail, status, related_table, related_id, created_at)
select test.id('ag1022_t_' || replace(e.title, 'ag1022 ', '')), 'cs', 'agent_handback', 'An agent needs a person: ' || e.title, e.outcome, case when e.title = 'ag1022 taken' then 'in_progress' else 'open' end, 'agent_escalations', e.id, e.finished_at
  from agent_escalations e where e.title like 'ag1022 %';
-- the later runs that ended done: the same chat, and the newer lead of the same person
insert into agent_escalations (role, source, source_ref, title, status, outcome, claimed_at, finished_at) values
  ('cs', 'inbox', 'c:' || test.id('ag1022_done') || '@2', 'ag1022 later run', 'done', 'Answered.', now() - interval '25 minutes', now() - interval '20 minutes'),   -- date-safe: after the hand-back
  ('sales', 'inbox', 'l:' || test.id('ag1022_l2') || '@2', 'ag1022 later run', 'done', 'Answered.', now() - interval '25 minutes', now() - interval '20 minutes');   -- date-safe: same
select app.job_todo_sweep(now());
select test.eq('REQ-1022: the answered hand-backs close; only the agent answered, they wrote again, money, taken by a person, or closed by the agent itself: they stay',
  (select string_agg(replace(t.title, 'An agent needs a person: ag1022 ', '') || '=' || t.status, ' ' order by t.title) from tasks t where t.title like 'An agent needs a person: ag1022 %'),
  'again=open agent=open done=cancelled l1=cancelled money=open o1=cancelled o2=open person=cancelled taken=in_progress');
select test.eq('REQ-1022: each closes with its reason', (select string_agg(completion_note, ' | ' order by title) from tasks where title like 'An agent needs a person: ag1022 %' and status = 'cancelled'),
  'An agent finished this conversation after the hand-back: closed by itself | An agent finished this conversation after the hand-back: closed by itself | The To do it was about is closed: closed by itself | A person answered them after the hand-back: closed by itself');

update program_settings p set api_access_enabled = x.a, api_calls_per_minute = x.n, phone_enabled = x.e from test.ag1217_ps x where x.id = p.id;

-- 7554 (REQ-1338): every request a staff member sends tells the right person, and the answer goes back to who asked (docs/staff-requests.md)
select test.suite('99 req1338 staff requests notify (7554)');
select test.mk_user('rq1338_admin', 'admin');
select test.mk_user('rq1338_mgr', 'va', 'sales'); select test.mk_user('rq1338_sales', 'va', 'sales'); select test.mk_user('rq1338_cs', 'va', 'cs');
select test.mk_user('rq1338_fin', 'va', 'finance'); select test.mk_user('rq1338_fleet', 'va', 'fleet');
select test.mk_user('rq1338_f1', 'field'); select test.mk_user('rq1338_f2', 'field');
update staff_profiles set is_manager = true where user_id = test.id('rq1338_mgr');
update staff_profiles set manager_id = test.id('rq1338_mgr') where user_id = test.id('rq1338_sales');
select test.mk_owner('rq1338_o'); select test.mk_renter('rq1338_r');
select test.mk_vehicle('RQ1338A', 'rq1338_o'); select test.mk_vehicle('RQ1338B', 'rq1338_o');
select test.mk_booking('RQ1338-1', 'RQ1338A', 'rq1338_r', '2031-03-03 10:00', '2031-03-06 10:00', 'confirmed');
select test.mk_booking('RQ1338-2', 'RQ1338B', 'rq1338_r', '2031-04-03 10:00', '2031-04-06 10:00', 'pending_payment');
update owners set recruited_by = test.id('rq1338_sales') where id = test.id('owner:rq1338_o');
insert into leads (id, kind, name, email, phone, source, message, assigned_to)
values (test.id('lead:rq1338'), 'contact', 'Rq Lead', 'rq1338_lead@example.test', '905-555-0191', 'web', 'A car', test.id('rq1338_sales'));
select app.door(test.id('rq1338_admin'), 'aal2', 'ops_do', 'lead_reassign', jsonb_build_object('lead', test.id('lead:rq1338'), 'to', test.id('rq1338_sales')));
insert into field_jobs (id, kind, assigned_to, vehicle_id, scheduled_at, status) values (test.id('rq1338_job'), 'detail', test.id('rq1338_f1'), test.id('vehicle:RQ1338A'), now(), 'scheduled');

-- one request or one answer: this person gets a bell row for it, and it opens the right page
create function pg_temp.rq(p_kind text, p_sql text, p_told text, p_path text default null) returns void
language plpgsql as $$
declare v_ids uuid[];
begin
  perform app.process_events();
  select coalesce(array_agg(id), '{}') into v_ids from notifications where user_id = test.id(p_told);
  execute p_sql;
  perform app.process_events();
  perform test.ok(p_kind || ': ' || p_told || ' is told', exists (select 1 from notifications n where n.user_id = test.id(p_told) and n.id <> all (v_ids)));
  if p_path is not null then
    perform test.ok(p_kind || ': the notice opens ' || p_path, exists (select 1 from notifications n where n.user_id = test.id(p_told) and n.id <> all (v_ids)
      and app.alert_path_for(n.user_id, n.url, n.code, n.entity, n.entity_id, n.event_id) like p_path || '%'),
      (select string_agg(app.alert_path_for(n.user_id, n.url, n.code, n.entity, n.entity_id, n.event_id), ' ') from notifications n where n.user_id = test.id(p_told) and n.id <> all (v_ids)));
  end if;
end $$;

select pg_temp.rq('name change', $$select app.name_change_request(test.id('rq1338_f1'), '{"requested_name": "Rq Newname", "reason": "Married in May"}')$$, 'rq1338_admin', '/admin?todo=');
select pg_temp.rq('name change declined', $$select app.name_change_decide(test.id('rq1338_admin'), jsonb_build_object('id', (select id from name_change_requests where user_id = test.id('rq1338_f1')), 'decision', 'decline', 'note', 'Send the certificate'))$$, 'rq1338_f1', '/staff/field/profile');
select test.ok('the answer carries the reason', exists (select 1 from notifications where user_id = test.id('rq1338_f1') and title like 'Declined: Name change%' and body like 'Send the certificate%'));
select pg_temp.rq('commission', $$select app.commission_request_make(test.id('rq1338_mgr'), jsonb_build_object('member', test.id('rq1338_sales'), 'percent', 12, 'reason', 'Strong month'))$$, 'rq1338_admin', '/admin?todo=');
select pg_temp.rq('commission declined', $$select app.commission_request_decide(test.id('rq1338_admin'), jsonb_build_object('id', (select id from commission_requests where member_id = test.id('rq1338_sales')), 'approve', false, 'note', 'Not yet'))$$, 'rq1338_mgr', '/staff/team/commission');
select pg_temp.rq('owner commission', $$select app.sales_owner_commission_request(test.id('rq1338_sales'), jsonb_build_object('owner_id', test.id('owner:rq1338_o'), 'kind', 'flat', 'amount_cents', 10000))$$, 'rq1338_admin', '/admin?todo=');
select pg_temp.rq('owner commission declined', $$select app.owner_recruit_decide(test.id('rq1338_admin'), jsonb_build_object('id', (select id from owner_recruit_requests where owner_id = test.id('owner:rq1338_o')), 'decision', 'decline', 'note', 'Too high'))$$, 'rq1338_sales', '/staff/owners');
select pg_temp.rq('a lead''s phone', $$select app.lead_phone_ask(test.id('rq1338_sales'), jsonb_build_object('lead', test.id('lead:rq1338')))$$, 'rq1338_admin', '/admin/sales-leads/');
select pg_temp.rq('deposit waiver', $$select app.deposit_waive_request(test.id('rq1338_cs'), '{"booking": "RQ1338-1", "reason": "Repeat renter"}')$$, 'rq1338_admin', '/admin/bookings/RQ1338-1');
select pg_temp.rq('refund', $$select app.door(test.id('rq1338_fin'), 'aal2', 'va_do', 'request_refund', '{"booking": "RQ1338-1", "amount_cents": 5000, "reason": "goodwill", "note": "late car"}')$$, 'rq1338_admin', '/admin?todo=');   -- 7950: the To do with its buttons
-- 7799 (REQ-1428): $339 of rental and a $500 deposit paid, a refund of $50 waits: the same again, or more than the $289 left, is refused
insert into payments (booking_id, kind, purpose, method, amount_cents, status) values (test.id('booking:RQ1338-1'), 'charge', 'deposit', 'e_transfer', 50000, 'succeeded');
create function pg_temp.rf7799(p_who text, p_cents integer) returns text language sql as $$
  select format($q$select app.door(%L, 'aal2', 'va_do', 'request_refund', '{"booking": "RQ1338-1", "amount_cents": %s, "reason": "goodwill"}')$q$, test.id(p_who), p_cents) $$;
select test.throws('7799: the same refund asked again is refused', pg_temp.rf7799('rq1338_fin', 5000), 'already asked for and not finished');
select test.throws('7799: more than what is left of the rental is refused, the deposit is no room for it', pg_temp.rf7799('rq1338_fin', 30000), '$289.00 is left to refund');
select test.throws('7799: a role that does not ask for refunds hears only that', pg_temp.rf7799('rq1338_cs', 5000), 'Finance');
select test.throws('7799: nor is it prepared as a To do', format('select app.refund_ask_check(%L, 5000)', test.id('booking:RQ1338-1')), 'already asked for');
select pg_temp.rq('refund declined', $$select app.refund_decide(test.id('rq1338_admin'), jsonb_build_object('id', (select id from refunds where booking_id = test.id('booking:RQ1338-1')), 'approve', false, 'reason', 'No'))$$, 'rq1338_fin', '/staff/bookings/RQ1338-1');
do $$ begin
  perform app.refund_ask_check(test.id('booking:RQ1338-1'), 33900);
  insert into payments (booking_id, kind, purpose, method, amount_cents, status) values (test.id('booking:RQ1338-1'), 'refund', 'booking_total', 'card', 33900, 'succeeded');
  begin
    perform app.refund_ask_check(test.id('booking:RQ1338-1'), 5000);
    raise exception 'not refused';
  exception when check_violation then perform test.ok('7799: what is left may be asked, and a refund made in the processor''s dashboard counts', true); end;
  delete from payments where booking_id = test.id('booking:RQ1338-1') and kind = 'refund';
end $$;
select pg_temp.rq('a To do for the Admins', $$select app.task_create(test.id('rq1338_cs'), '{"title": "Rq1338 order key tags", "queue": "admin"}')$$, 'rq1338_admin', '/admin?todo=');
select app.task_create(test.id('rq1338_cs'), '{"title": "Rq1338 urgent keys", "queue": "admin", "priority": "urgent"}');
select app.process_events();
select test.eq('an urgent To do tells the Admins once: no second notice beside the urgent email',
  (select count(*)::integer from notifications where user_id = test.id('rq1338_admin') and title like '%Rq1338 urgent keys%'), 0);
select test.eq('...and the urgent email is queued', (select count(*)::integer from notification_outbox where recipient_user_id = test.id('rq1338_admin')
  and dedupe_key like 'admin_now|task:' || (select id from tasks where title = 'Rq1338 urgent keys') || '|%'), 1);
select pg_temp.rq('a To do answered', $$select app.complete_task((select id from tasks where title = 'Rq1338 order key tags'), test.id('rq1338_admin'), 'Ordered', false)$$, 'rq1338_cs', '/staff/tasks/');
select pg_temp.rq('sourcing claim', $$select app.offer_sales_choice_pre2360(test.id('rq1338_sales'), test.id('booking:RQ1338-1'), 'sourced')$$, 'rq1338_admin', '/admin/bookings/RQ1338-1');
select pg_temp.rq('sourcing claim declined', $$select app.sales_claim_decide(test.id('rq1338_admin'), '{"booking": "RQ1338-1", "accept": false, "reason": "Web lead"}')$$, 'rq1338_sales');
select pg_temp.rq('pay details', $$select app.staff_payout_submit(test.id('rq1338_f1'), '{"method": "e_transfer", "account_holder": "Rq F", "email": "rq1338_pay@example.test"}')$$, 'rq1338_admin', '/admin/settings/staff?pay=');
select test.ok('pay details wait on Staff', public.door(test.id('rq1338_admin'), 'aal2', 'admin_read', 'staff_payout_waiting', '{}')::text like '%' || (select id from staff_payout_accounts where user_id = test.id('rq1338_f1')) || '%');
select test.throws('pay details: staff cannot read the list', $$select public.door(test.id('rq1338_fin'), 'aal2', 'admin_read', 'staff_payout_waiting', '{}')$$, '');
select pg_temp.rq('pay details verified', $$select public.door(test.id('rq1338_admin'), 'aal2', 'admin_do', 'staff_payout_verify', jsonb_build_object('id', (select id from staff_payout_accounts where user_id = test.id('rq1338_f1')), 'method', 'Called them'))$$, 'rq1338_f1');
select pg_temp.rq('e-Transfer report', $$select app.etransfer_report(test.id('rq1338_sales'), jsonb_build_object('booking', 'RQ1338-2', 'amount_cents', 10000, 'covers', 'rental', 'proof',
  jsonb_build_object('sha256', repeat('a', 64), 'mime', 'image/png', 'path', 'etransfer/' || test.id('rq1338_p') || '/' || test.id('rq1338_q') || '.png')))$$, 'rq1338_fin', '/staff/bookings/RQ1338-2');
select test.eq('e-Transfer report: one notice for the Admin, not two', (select count(*)::integer from notifications where user_id = test.id('rq1338_admin') and title like '%RQ1338-2%'), 1);
select pg_temp.rq('expense', $$insert into field_spends (id, staff_id, kind, spent_on, description, amount_cents, hst_cents, paid_with, status) values (test.id('rq1338_sp'), test.id('rq1338_f1'), 'gas', '2026-12-01', 'Fuel', 2000, 0, 'own', 'submitted')$$, 'rq1338_fin', '/staff/field-spending');
select pg_temp.rq('field report of a ticket', $$select app.field_report(test.id('rq1338_f1'), jsonb_build_object('vehicle', test.id('vehicle:RQ1338A'), 'what', 'ticket_or_toll', 'details', 'Parking ticket on the glass'))$$, 'rq1338_fin', '/staff/tasks/');
select pg_temp.rq('field report of lost property', $$select app.field_report(test.id('rq1338_f1'), jsonb_build_object('vehicle', test.id('vehicle:RQ1338A'), 'what', 'lost_property', 'details', 'Sunglasses in the back seat'))$$, 'rq1338_cs', '/staff/tasks/');
select pg_temp.rq('a job with a problem', $$select app.raise_task(p_type => 'field_job_problem', p_title => 'Problem: car', p_vehicle => test.id('vehicle:RQ1338A'), p_created_by => test.id('rq1338_f1'))$$, 'rq1338_fleet', '/staff/tasks/');
select pg_temp.rq('onboarding', $$update staff_profiles set onboarding_exempt = false, onboarding_approved_at = null where user_id = test.id('rq1338_f2'); select app.staff_onboarding_ask(test.id('rq1338_f2'))$$, 'rq1338_fleet', '/staff/fleet?approve=');
select pg_temp.rq('bug that blocks work', $$select app.bug_report_create(test.id('rq1338_cs'), '{"happened": "The page did not load when I pressed the save button", "severity": "blocks_work", "page_path": "/staff"}')$$, 'rq1338_admin', '/admin/bug-reports/');
select pg_temp.rq('account deletion', $$select public.server_request_account_deletion(test.id('rq1338_f2'), 'Leaving')$$, 'rq1338_admin');
select test.eq('an account deletion a staff member asks for opens the To do, not the home page', (select string_agg(distinct app.alert_path_for(n.user_id, n.url, n.code, n.entity, n.entity_id, n.event_id), ' ') from notifications n where n.entity = 'account_deletion' and n.user_id = test.id('rq1338_admin'))::text, '/admin?todo=' || (select id from tasks where task_type = 'account_deletion' order by created_at desc limit 1));
select test.eq('nobody is told of their own request', (select count(*)::integer from notifications n join app_events e on e.id = n.event_id
  where e.payload ->> 'rule' = 'staff_request' and e.payload ->> 'by' = n.user_id::text), 0);
-- a queue with no active member goes to the Admins
select set_config('test.rq1338_fleet', coalesce((select string_agg(user_id::text, ',') from staff_profiles where is_active and app.user_va_has(user_id, 'fleet')), ''), false);
update staff_profiles set is_active = false where user_id::text = any (string_to_array(current_setting('test.rq1338_fleet'), ','));
select pg_temp.rq('no active Fleet member', $$select app.raise_task(p_type => 'field_job_problem', p_title => 'Problem: other car', p_vehicle => test.id('vehicle:RQ1338B'), p_created_by => test.id('rq1338_f1'))$$, 'rq1338_admin');
update staff_profiles set is_active = true where user_id::text = any (string_to_array(current_setting('test.rq1338_fleet'), ','));
-- a new table of requests stops here: add its notice, its row in docs/staff-requests.md (or say there that staff do not send it), then its name
select test.eq('every table of requests is in docs/staff-requests.md', (select string_agg(tablename, ' ' order by tablename) from pg_tables where schemaname = 'public' and tablename like '%\_requests'),
  'account_deletion_requests booking_change_requests booking_info_requests chauffeur_requests commission_requests deleted_booking_requests deposit_waive_requests etransfer_requests heal_requests insurer_money_requests name_change_requests owner_recruit_requests owner_reward_requests partner_price_requests payment_requests protection_requests review_requests rideshare_doc_requests sign_requests signature_requests staff_restore_requests vehicle_catalog_import_requests');

-- 7787 (REQ-1414): "Only a person writes to this renter" in a booking's notes holds everything automatic, and only that
create temp table po1411 as select r.id, r.user_id, 'po1411@people.example'::text as email, '+14165550411'::text as phone, b.id as booking
  from bookings b join renters r on r.id = b.renter_id where b.booking_number = 'RQ1338-1';
update users set email = (select email from po1411), phone = null where id = (select user_id from po1411);
update renters set email = (select email from po1411), mobile = (select phone from po1411) where id = (select id from po1411);
create function pg_temp.po_mail(p_code text, p_key text) returns void language sql as $$
  insert into notification_outbox (code, category, priority, audience, to_address, renter_id, dedupe_key, status, send_after)
  select p_code, 'transactional', 2, 'renter', email, id, p_key, 'queued', now() - interval '1 minute' from po1411 $$;   -- date-safe: due now
insert into tasks (id, queue, task_type, title, priority, booking_id, due_at, created_at)
select test.id('po1411_t'), 'cs', 'po1411_ask', 'po1411 answer', 'urgent', booking, now() - interval '20 days', now() - interval '1 hour' from po1411;   -- date-safe: relative wait
select test.ok('7787: without the words nothing is held', not app.person_only((select email from po1411), null)
  and (public.server_auto_reply_gate(jsonb_build_object('channel', 'email', 'sender', (select email from po1411))) ->> 'reason') is distinct from 'only a person writes to this renter');
update bookings set notes = 'ONLY A PERSON WRITES TO THIS RENTER (test). An Admin answers.' where id = (select booking from po1411);
select test.ok('7787: known by email or phone, and nobody else is', app.person_only(' PO1411@people.example', null) and app.person_only(null, '416-555-0411')
  and not app.person_only('other1411@people.example', '+14165550412') and not app.person_only(null, null));
select test.eq('7787: no "we got your message", no automatic answer, no automatic text',
  app.contact_confirm('Po', (select email from po1411), (select phone from po1411), 'inbound:sms', 'your message')::text
  || '/' || (public.server_auto_reply_gate(jsonb_build_object('channel', 'email', 'sender', (select email from po1411))) ->> 'reason')
  || '/' || (public.server_auto_reply_gate(jsonb_build_object('channel', 'sms', 'sender', (select phone from po1411))) ->> 'reason')
  || '/' || coalesce((app.phone_outbox_put((select phone from po1411), 'auto', 'notify')).status, 'none'),
  '{}/only a person writes to this renter/only a person writes to this renter/none');
select test.ok('7787: a text a person sends still goes', (app.phone_outbox_put((select phone from po1411), 'from a person', 'staff', p_by => test.id('rq1338_admin'))).id is not null);
select pg_temp.po_mail('renter_rewards_holiday', 'po1411-1'); select pg_temp.po_mail('account_sign_in_link', 'po1411-2');
select app.outbox_claim(200);
select test.eq('7787: a rewards email is held when due, a sign-in email is not',
  (select string_agg((status = 'suppressed' and coalesce(status_reason, '') like 'Only a person%')::text, '/' order by dedupe_key) from (select dedupe_key, status, status_reason from notification_outbox where dedupe_key like 'po1411-%') x), 'true/false');
select app.agent_sweep();
select test.eq('7787: no agent gets the To do of that booking', (select count(*)::integer from agent_escalations where source_ref = test.id('po1411_t')::text), 0);
-- the ways around it that a review found: WhatsApp, the website chat, and an agent that never read the booking
insert into chat_conversations (id, email) select test.id('po1411_c'), email from po1411;
insert into chat_conversations (id, email) values (test.id('po1411_d'), 'other1411@people.example');
select test.eq('7787: WhatsApp gets no "we got it" and no automatic answer', concat_ws('/', app.inbound_ack('{"channel": "whatsapp", "sender": "14165550411", "body": "Hi"}') ->> 'why',
  public.server_auto_reply_gate('{"channel": "whatsapp", "sender": "14165550411"}') ->> 'allowed'), 'only a person writes to this renter/false');
select test.ok('7787: the website chat of that renter waits for a person', not (r ->> 'ai')::boolean and r ->> 'status' = 'waiting', r::text)
  from (select public.server_chat_visitor_message((select token from chat_conversations where id = test.id('po1411_c')), 'Where is my deposit?') as r) x;
select test.eq('7787: an agent''s message to that renter is refused by booking, conversation and number; others and an Admin''s key are not',
  (select string_agg((public.server_agent_person_only(h, a) is not null)::text, '/' order by n) from (values
    (1, test.ag1217_h('ag1217-cs'), '{"convo": "RQ1338-1"}'::jsonb), (2, test.ag1217_h('ag1217-cs'), jsonb_build_object('convo', 'r:' || (select id from po1411))),
    (3, test.ag1217_h('ag1217-cs'), jsonb_build_object('convo', 'c:' || test.id('po1411_c'))), (4, test.ag1217_h('ag1217-cs'), '{"to": "416-555-0411"}'),
    (5, test.ag1217_h('ag1217-cs'), jsonb_build_object('renter_id', (select id from po1411))),
    (6, test.ag1217_h('ag1217-cs'), jsonb_build_object('convo', 'c:' || test.id('po1411_d'))), (7, test.ag1217_h('ag1217-cs'), '{"to": "416-555-0412"}'), (8, test.ag1217_h('ag1217-cs'), '{}'),
    (9, 'not an agent', '{"to": "416-555-0411"}')) v(n, h, a)), 'false/true/true/true/true/false/false/false/false');
update bookings set notes = null where id = (select booking from po1411);

-- 7897 (REQ-1487): while the insurer still has to be called, an agent sends that renter no price, offer or pay link; closing the To do frees it
insert into tasks (id, queue, task_type, title, priority, booking_id) select test.id('ir1487_t'), 'admin', 'insurer_replacement_request', 'ir1487 call the insurer', 'high', booking from po1411;
create function pg_temp.ir1487() returns text language sql as $$
  select string_agg(case when public.server_agent_insurer_hold(h, t, a) like 'REQ-1487%' then 'x' else '-' end, '' order by n) from (values
    (1, test.ag1217_h('ag1217-cs'), 'send_offer', '{"booking": "RQ1338-1"}'::jsonb), (2, test.ag1217_h('ag1217-cs'), 'airwallex_payment_link', '{"booking": "rq1338-1", "amount_cents": 100}'),
    (3, test.ag1217_h('ag1217-cs'), 'create_offer', jsonb_build_object('renter_id', (select id from po1411))), (4, test.ag1217_h('ag1217-cs'), 'create_offer', '{"renter": {"mobile": "416-555-0411"}}'),
    (5, test.ag1217_h('ag1217-cs'), 'send_text', '{"to": "416-555-0411", "body": "It is $98.31, first to pay gets it."}'), (6, test.ag1217_h('ag1217-cs'), 'reply_message', jsonb_build_object('convo', 'r:' || (select id from po1411), 'body', 'Pay here: carmacars.ca/pay/abc')),
    (7, test.ag1217_h('ag1217-cs'), 'send_text', '{"to": "416-555-0411", "body": "We are arranging it with your insurer."}'), (8, test.ag1217_h('ag1217-cs'), 'send_text', '{"to": "416-555-0412", "body": "It is $98.31."}'),
    (9, 'not an agent', 'send_offer', '{"booking": "RQ1338-1"}'), (10, test.ag1217_h('ag1217-cs'), 'withdraw_offer', '{"booking": "RQ1338-1"}'),
    -- ways round it that a review found: the booking's id, a rental of somebody else, a price without a dollar sign, closing the To do
    (11, test.ag1217_h('ag1217-cs'), 'send_offer', jsonb_build_object('booking', (select booking from po1411))),
    (12, test.ag1217_h('ag1217-cs'), 'send_text', jsonb_build_object('to', '416-555-0411', 'body', 'It is 98.31 plus tax.', 'booking', (select b.booking_number from bookings b where b.status = 'confirmed' and b.renter_id <> (select id from po1411) limit 1))),
    (13, test.ag1217_h('ag1217-cs'), 'complete_todo', jsonb_build_object('id', test.id('ir1487_t'))),
    (14, test.ag1217_h('ag1217-cs'), 'decline_request', '{"booking": "RQ1338-1", "note": "The Jetta is $60 a day instead."}'),
    (15, test.ag1217_h('ag1217-cs'), 'send_text', '{"to": "416-555-0411", "body": "The total is 450 for the week."}')) v(n, h, t, a) $$;
select test.eq('REQ-1487: offer, pay link and price refused by booking, renter and number; other words, other people and an Admin are not', pg_temp.ir1487(), 'xxxxxx----xxxxx');
select test.eq('REQ-1487: the site''s own offers ask the same', (select count(*)::integer from unnest(array['app.request_auto_offer(uuid)', 'app.request_to_instant(uuid)']) f where pg_get_functiondef(f::regprocedure) like '%app.insurer_request_open(b.id)%'), 2);
update tasks set status = 'done', completed_at = now(), completion_note = 'test' where id = test.id('ir1487_t');
select test.eq('REQ-1487: ...and nothing is held once the To do is closed', pg_temp.ir1487(), '------------x--');

-- 7843 (REQ-1449): an owner invoice deducted in full leaves no To do to collect it; one deducted in part does
insert into owner_invoices (id, owner_id, vehicle_id, kind, billing_date, status, fees_cents)
  select test.id('rq1449_i' || n), v.owner_id, v.id, 'custom', app.today(), 'issued', 10000 from (select id, owner_id from vehicles where owner_id is not null order by id limit 1) v, generate_series(1, 2) n;
select app.raise_task(p_type => 'arrears', p_title => 'rq1449 ' || n, p_related_table => 'owner_invoices', p_related_id => test.id('rq1449_i' || n)) from generate_series(1, 2) n;
update owner_invoices set deducted_cents = case when id = test.id('rq1449_i1') then 10000 else 4000 end, status = case when id = test.id('rq1449_i1') then 'deducted' else 'partially_deducted' end
 where id in (test.id('rq1449_i1'), test.id('rq1449_i2'));
select test.eq('7843: deducted in full closes the To do, in part does not',
  (select string_agg(status, '/' order by related_id = test.id('rq1449_i1') desc) from tasks where task_type = 'arrears' and related_id in (test.id('rq1449_i1'), test.id('rq1449_i2'))), 'done/open');
update tasks set status = 'open', completed_at = null, completion_note = null where related_id = test.id('rq1449_i1');
select app.job_task_hygiene_pre0325(now());
select test.eq('7843: the nightly tidy closes one left from before', (select status from tasks where related_id = test.id('rq1449_i1')), 'done');

-- 7840 (REQ-1453): nothing automatic goes to an insurance company's number: one on file, and an adjuster's typed on a rental only
insert into insurers (id, name, claims_phone) values (test.id('ni1453_i'), 'Ni1453 Mutual', '905-555-1453');
update bookings set insurer_adjuster_phone = '905-555-1454 ext. 12' where id = (select booking from po1411);
insert into phone_threads (id, number, last_at) select test.id('ni1453_' || k), n, now() - interval '40 minutes' from (values ('a', '+19055551453'), ('b', '+19055551454'), ('c', '+19055551455')) v(k, n);   -- date-safe: a wait
insert into phone_activity (quo_id, kind, direction, thread_id, body, started_at)
  select 'ni1453-' || n, 'text', 'in', test.id('ni1453_' || n), 'Please call about the claim', now() - interval '40 minutes' from unnest(array['a', 'b', 'c']) n;   -- date-safe: a wait
insert into tasks (id, queue, task_type, title, priority, related_table, related_id, due_at, created_at)
  select test.id('ni1453_t' || n), 'cs', 'ni1453_call_' || n, 'Missed call ' || n, 'urgent', 'phone_threads', test.id('ni1453_' || n), now() - interval '30 days', now() - interval '1 hour' from unnest(array['a', 'c']) n;   -- date-safe: relative wait
insert into tasks (id, queue, task_type, title, priority, due_at, created_at)   -- a To do tied to nothing does not stop the sweep
  values (test.id('ni1453_tn'), 'cs', 'ni1453_call_n', 'Tied to nothing', 'urgent', now() - interval '30 days', now() - interval '1 hour');   -- date-safe: same
create temp table ni1453_n(k, num) as values ('a', '+19055551453'), ('b', '+19055551454'), ('c', '+19055551455');
select test.eq('REQ-1453: no text without a sender and none from a role agent; a person''s own goes, and other numbers get all three',
  (select string_agg(k || ':' || ((app.phone_outbox_put(num, 'auto', 'notify')).id is not null)::text || '/' || ((app.phone_outbox_put(num, 'agent', 'staff', p_by => test.id('ag1217_cs'))).id is not null)::text
     || '/' || ((app.phone_outbox_put(num, 'person', 'staff', p_by => test.id('rq1338_admin'))).id is not null)::text, ' ' order by k) from ni1453_n), 'a:false/false/true b:false/false/true c:true/true/true');
select test.eq('REQ-1453: no automatic answer by text, and known as an insurer on WhatsApp', (select string_agg(k || ':' || coalesce(public.server_auto_reply_gate(jsonb_build_object('channel', 'sms', 'sender', num)) ->> 'reason', '-')
  || '/' || app.insurer_sender('whatsapp', substr(num, 2)), ' ' order by k) from ni1453_n where k <> 'c'), 'a:an insurance company/true b:an insurance company/true');
select test.eq('REQ-1453: an agent''s message is refused by number and by conversation, and it is told why',
  (select string_agg(k || ':' || (coalesce(public.server_agent_person_only(test.ag1217_h('ag1217-cs'), jsonb_build_object('to', num)), '') like 'REQ-1453%')::text || '/'
     || (coalesce(public.server_agent_person_only(test.ag1217_h('ag1217-cs'), jsonb_build_object('convo', 'p:' || test.id('ni1453_' || k))), '') like 'REQ-1453%')::text, ' ' order by k) from ni1453_n), 'a:true/true b:true/true c:false/false');
delete from phone_outbox where to_number in (select num from ni1453_n);
delete from agent_escalations where source = 'todo';
select app.agent_sweep();
select test.eq('REQ-1453: the sweep gives an agent neither the conversation nor the missed call, and gives it anybody else''s',
  (select string_agg(x, ' ' order by x) from (select n as x from unnest(array['a', 'b', 'c']) n where exists (select 1 from agent_escalations where source_ref like 'p:' || test.id('ni1453_' || n) || '@%')
     union all select 't' || n from unnest(array['a', 'c', 'n']) n where exists (select 1 from agent_escalations where source_ref = test.id('ni1453_t' || n)::text)) y), 'c tc tn');
select test.eq('REQ-1453: staff still see both as unanswered', (select count(*)::integer from app.unanswered_rows() where thread_id in (test.id('ni1453_a'), test.id('ni1453_b'))), 2);
-- 7851 (REQ-1458): an insurer's missed call is on the Admin list and given to nobody; anybody else's goes to the person on duty
insert into phone_activity (id, quo_id, kind, direction, thread_id, started_at)
  select test.id('ni1453_m' || n), 'ni1453-m' || n, 'call', 'in', test.id('ni1453_' || n), now() from unnest(array['a', 'b', 'c']) n;   -- date-safe: a call now
insert into chat_staff_prefs (user_id, last_seen_at) select user_id, now() from staff_profiles where staff_type = 'va' and is_active and va_function = 'cs' order by user_id limit 1   -- date-safe: on duty now
  on conflict (user_id) do update set last_seen_at = excluded.last_seen_at;
select app.phone_missed(test.id('ni1453_m' || n)) from unnest(array['a', 'b', 'c']) n;
select test.eq('REQ-1458: an insurer''s missed call is the Admins'', another caller''s is given to customer service on duty',
  (select string_agg(n || ':' || t.queue || '/' || (t.assigned_to is not null)::text, ' ' order by n) from unnest(array['a', 'b', 'c']) n join tasks t on t.dedupe_key = 'phone_missed:' || test.id('ni1453_' || n)),
  'a:admin/false b:admin/false c:cs/true');
update bookings set insurer_adjuster_phone = (select phone from po1411) where id = (select booking from po1411);
select test.ok('REQ-1453: a renter''s own number typed as the adjuster''s keeps its messages', not app.insurer_number((select phone from po1411)));
update bookings set insurer_adjuster_phone = null where id = (select booking from po1411);

-- 7853 (REQ-1459): what the connector checks a message with, and one automatic text at a time
update bookings set pickup_place = '25 Main Street North, Brampton', return_place = null, return_at = greatest(return_at, now()) where id = (select booking from po1411);   -- date-safe: the last 60 days
insert into phone_threads (id, number, last_at) select test.id('sm1459_t'), app.phone_e164(phone), now() from po1411 where not exists (select 1 from phone_threads where number = app.phone_e164(phone));
select test.eq('REQ-1459: a message may name our office and the places of this person''s own booking, asked by conversation or by number',
  (select string_agg(((f -> 'places') ? '25 Main Street North, Brampton')::text || '/' || ((f -> 'places') ? (select street_address from site_settings limit 1))::text || '/' || (f ->> 'owner'), ' ')
     from po1411 p cross join lateral (values (public.server_message_facts(jsonb_build_object('convo', 'r:' || p.id))), (public.server_message_facts(jsonb_build_object('to', p.phone)))) x(f)),
  'true/true/false true/true/false');
select test.eq('REQ-1459: a stranger''s number gives our office only', public.server_message_facts('{"to": "+14165550199"}') - 'by' - 'emails' - 'staff' - 'cars_out' - 'holds_next' - 'person_asked' - 'person_words',
  jsonb_build_object('places', (select jsonb_agg(street_address) from (select street_address from site_settings limit 1) s), 'owner', false, 'items', '[]'::jsonb));
-- "We'll give you a call" is true only when the call is a To do for an Admin with the number: the check opens nothing, twice is one To do
update agent_roles set enabled = true, user_id = test.id('rq6150_agent_cs') where role = 'cs';
create function pg_temp.call1459(p jsonb) returns text language sql as $$
  select concat_ws('/', r ->> 'ok', r ->> 'status') from public.server_agent_op(encode(sha256('rq6150-secret-cs'::bytea), 'hex'), 'call', p, 'test') r $$;
update agent_escalations set status = 'done' where claimed_by = test.id('rq6150_agent_cs') and status = 'running';
select test.eq('REQ-1459: no call without a running item', pg_temp.call1459(jsonb_build_object('convo', 'r:' || (select id from po1411))), 'false/403');
insert into agent_escalations (id, role, source, source_ref, title, status, claimed_by, claimed_at) values (test.id('call1459_e'), 'cs', 'inbox', 'r:' || (select id from po1411) || '@1', 'call1459', 'running', test.id('rq6150_agent_cs'), now());
select test.eq('REQ-1459: the check says that a call can be opened', pg_temp.call1459(jsonb_build_object('convo', 'r:' || (select id from po1411), 'check', true)), 'true');
select test.eq('REQ-1459: the check opens nothing', (select count(*) from tasks where task_type = 'agent_call'), 0::bigint);
select pg_temp.call1459(jsonb_build_object('convo', 'r:' || (select id from po1411), 'about', 'Can you call me')) from generate_series(1, 2);
select test.eq('REQ-1459: the call is one urgent Admin To do with their number and words', (select count(*) || ':' || min(queue || ' ' || priority || ' ' || (title like '%+14165550411' and detail like '%Can you call me%')::text) from tasks where task_type = 'agent_call'), '1:admin urgent true');
update agent_escalations set status = 'done' where id = test.id('call1459_e');
delete from phone_outbox where to_number = '+14165550198';
create temp table sm1459 as select app.texted_enough('+14165550198') as before;
select app.phone_outbox_put('+14165550198', 'hello', 'staff');
select test.eq('REQ-1459: no automatic sales text within an hour of another, and none after two without an answer', (select before from sm1459)::text || '/' || app.texted_enough('+14165550198')::text, 'false/true');
update phone_outbox set created_at = now() - interval '3 hours' where to_number = '+14165550198';   -- date-safe: a wait
select test.eq('REQ-1459: one follow-up may go later', app.texted_enough('+14165550198'), false);
select test.eq('REQ-1459: every sales text is short, has the link and leaves nobody to wait for', (select count(*) from sms_templates
  where code in ('renter_offer_ready', 'renter_offer_reminder', 'renter_recovery_offer', 'renter_recovery_request', 'renter_recovery_pay', 'renter_offer_expired', 'renter_request_received')
    and (length(body) > 240 or strpos(body, '{{link}}') = 0 or body ~* 'person|our team|salesperson|partner')), 0::bigint);

-- 7861 (REQ-1464): who waits is worked out from the newest message of the customer
select test.eq('REQ-1464: words that only say that somebody will answer are no answer', (select string_agg(b, ' | ') from unnest(array[
    'Hi Rita, thanks for your message. We''ll get back to you shortly.', 'A person will reply shortly.', 'Got your message, thanks! We are on it.', 'Sorry we missed your call. We will call you back.',
    'One moment please.', 'Hi Rita, it''s CarmaCars. Sorry we missed your call. We will call you back.', 'We will confirm it here. Reply STOP to opt out.', 'Thanks! Someone from our team will confirm this.', 'Got your message, thanks! Your offer, payment and booking are here: carmacars.ca/account', 'We are checking on that for you.', 'One of our agents will call you back shortly.', 'We are on it.', 'Let me look into it for you', 'Let me confirm', 'Will let you know shortly', 'I will check with the team and let you know.', 'Got it, checking now', 'Hold on please', 'Give me a few minutes', 'Working on it', 'Please bear with us', 'Noted, thanks', 'Our team will review your request and respond shortly.']) b where not app.msg_stall(b)), null);
select test.eq('REQ-1464: words that say something are an answer', (select string_agg(b, ' | ') from unnest(array[
    'Hi Rita, the total is $450.00 with tax.', 'Yes.', 'Thanks for your message. The Outlander is free on Sunday. Want it?', 'We will call you back. The deposit is $300 by credit card.', 'Pick it up at 3 pm.', 'Sorry, that car is booked on Sunday.', 'Our team is open 9 to 6.', 'An extra person is $10 to add.', 'Send your licence and we will confirm.', '$450', 'We will be there.', 'Someone is on the way with the keys.', 'They will be open on Monday.', 'I will call them and extend it for you.', 'The insurer will contact you on Monday.', 'Hi Sam your Outlander is ready.', 'Thanks yes you can keep it till Monday.', 'Sorry about that, I fixed the charge.', 'Got your message, yes you can return it Monday.', 'Reply here with your licence photo.', 'The car is ready, anything else?', 'Let me know if you want it.', 'Approved.', '']) b where app.msg_stall(b)), null);
select test.mk_renter('mw1464_' || k, false) from unnest(array['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) k;
update renters r set mobile = '416-555-146' || n, email = 'mw1464_' || k || '@mw1464.test' from unnest(array['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) with ordinality x(k, n) where r.id = test.id('renter:mw1464_' || k);
insert into phone_threads (id, number, renter_id, last_at) select test.id('mw1464_t' || k), '+1416555146' || n, test.id('renter:mw1464_' || k), now() from unnest(array['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) with ordinality x(k, n);   -- date-safe: a wait
insert into phone_activity (quo_id, kind, direction, thread_id, renter_id, body, sms_kind, started_at)
  select 'mw1464-' || k || m, 'text', dir, test.id('mw1464_t' || k), test.id('renter:mw1464_' || k), b, sk, now() - make_interval(mins => m) from (values   -- date-safe: a wait
    ('a', 40, 'in', 'What is the total for 3 days?', null), ('a', 39, 'out', 'Your trip is soon. The total and the steps are in your booking.', 'reminder'),
    ('b', 40, 'in', 'What is the total?', null), ('b', 38, 'out', 'Thanks for your message. We''ll get back to you shortly.', null),
    ('c', 40, 'in', 'What is the total?', null), ('c', 38, 'out', 'It is $450.00 with tax.', null),
    ('d', 40, 'in', 'What is the total?', null), ('d', 31, 'out', 'It is $450.00 with tax.', null), ('d', 30, 'in', 'And for 5 days?', null),
    ('e', 40, 'in', 'Ok thanks!', null), ('e', 38, 'out', 'Your trip is soon.', 'reminder'),
    ('g', 40, 'in', 'How much is it?', null), ('g', 39, 'out', 'A person will reply shortly.', null), ('g', 38, 'in', 'Ok thanks', null),
    ('h', 40, 'out', 'The Outlander is $181.09. Want it?', null), ('h', 38, 'in', 'Ok thank you', null),
    ('f', 40, 'in', 'Is it free on Sunday?', null)) x(k, m, dir, b, sk);
create function pg_temp.mw(p_what text) returns text language sql as $$
  select string_agg(k, ',' order by k) from unnest(array['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) k where case p_what
    when 'list' then exists (select 1 from app.msg_list_rows(test.id('ag1217_admin')) x where x.convo = 'r:' || test.id('renter:mw1464_' || k) and x.waiting_since is not null)
    when 'agents' then exists (select 1 from app.agent_waits(test.id('ag1217_admin'), now()) x where x.convo = 'r:' || test.id('renter:mw1464_' || k))
    else exists (select 1 from app.unanswered_rows() x where x.thread_id = test.id('mw1464_t' || k)) end $$;
select test.eq('REQ-1464: an automatic text and "we''ll get back to you" leave them waiting; an answer and "ok thanks" do not', pg_temp.mw('list') || ' ' || pg_temp.mw('agents') || ' ' || pg_temp.mw('phone'), 'a,b,d,f,g,h a,b,d,f,g,h a,b,d,f,g');
-- the miss of Dec 26: they wrote while the agent was still at work, and its run ended after their new words
insert into agent_escalations (id, role, source, source_ref, title, status, outcome, created_at, finished_at) values
  (test.id('mw1464_run'), 'cs', 'inbox', 'r:' || test.id('renter:mw1464_d') || '@1', 'mw1464 run', 'done', 'answered', now() - interval '35 minutes', now() - interval '29 minutes');   -- date-safe: a wait
select test.eq('REQ-1464: a message that came before the agent''s run ended is a new wait', pg_temp.mw('agents'), 'a,b,d,f,g,h');
update agent_escalations set created_at = now() - interval '29 minutes', source_ref = 'r:' || test.id('renter:mw1464_d') || '@' || floor(extract(epoch from (select w.waiting from app.agent_waits(test.id('ag1217_admin'), now()) w where w.convo = 'r:' || test.id('renter:mw1464_d'))))::bigint where id = test.id('mw1464_run');   -- date-safe: a wait
select test.eq('REQ-1464: a run that began after their last words covers them', pg_temp.mw('agents'), 'a,b,f,g,h');
-- a done mark covers what was on the screen
insert into phone_activity (quo_id, kind, direction, thread_id, renter_id, body, started_at) values ('mw1464-f2', 'text', 'in', test.id('mw1464_tf'), test.id('renter:mw1464_f'), 'And on Monday?', now() - interval '20 minutes');   -- date-safe: a wait
select app.unanswered_done(test.id('rq1338_admin'), jsonb_build_object('thread_id', test.id('mw1464_tf'), 'seen', now() - interval '40 minutes'));   -- date-safe: a wait
select test.eq('REQ-1464: Mark answered does not cover a message that came after the one on the screen', pg_temp.mw('phone'), 'a,b,d,f,g');
select app.unanswered_done(test.id('rq1338_admin'), jsonb_build_object('thread_id', test.id('mw1464_tf'), 'seen', now() - interval '20 minutes'));   -- date-safe: a wait
select test.eq('REQ-1464: it covers the one that was', pg_temp.mw('phone'), 'a,b,d,g');
select test.ok('REQ-1464: and they do not come back in the other list', not exists (select 1 from app.waiting_elsewhere() where convo = 'r:' || test.id('renter:mw1464_f')));
-- every channel alerts once
insert into messages (direction, channel, body, renter_id, occurred_at, status) values ('inbound', 'portal', 'mw1464 can I keep it?', test.id('renter:mw1464_c'), now() - interval '20 minutes', 'received');   -- date-safe: a wait
select app.job_unanswered_elsewhere(), app.job_unanswered_elsewhere();
select test.eq('REQ-1464: a portal message that waits raises one alert, as a text does', (select count(distinct dedupe) from (select payload ->> 'alert_title' as dedupe from app_events where payload ->> 'rule' = 'staff_unanswered' and payload ->> 'alert_title' ilike 'mw1464 c is waiting%') x), 1::bigint);
select test.ok('REQ-1464: and it is on the Unanswered page', app.unanswered_view(test.id('rq1338_admin'), '{}') -> 'others' @> jsonb_build_array(jsonb_build_object('convo', 'r:' || test.id('renter:mw1464_c'), 'kind', 'message')));
-- as the site sends them: through its outbox, which writes the kind on the text (the release check of Dec 26: an answered renter was still waiting)
select test.mk_renter('mw1464_' || k, false) from unnest(array['i', 'j', 'k', 'l', 'm', 'n', 'o', 'p']) k;
update renters r set mobile = '416-555-148' || n, email = 'mw1464_' || k || '@mw1464.test' from unnest(array['i', 'j', 'k', 'l', 'm', 'n', 'o', 'p']) with ordinality x(k, n) where r.id = test.id('renter:mw1464_' || k);
insert into phone_threads (id, number, renter_id, last_at, opted_out_at) select test.id('mw1464_t' || k), '+1416555148' || n, test.id('renter:mw1464_' || k), now(), case when k = 'l' then now() end   -- date-safe: a wait
  from unnest(array['i', 'j', 'k', 'l', 'm', 'n', 'o', 'p']) with ordinality x(k, n);
insert into phone_activity (quo_id, kind, direction, thread_id, renter_id, body, started_at)
  select 'mw1464-' || k, 'text', 'in', test.id('mw1464_t' || k), test.id('renter:mw1464_' || k), 'How much for 3 days?', now() - interval '40 minutes' from unnest(array['i', 'j', 'k', 'l', 'm', 'n', 'o', 'p']) k;   -- date-safe: a wait
do $$
declare x record; o phone_outbox;
begin
  for x in select * from (values ('i', 'staff', null, 'It is $450.00 with tax.'), ('j', 'notify', 'renter_offer_ready', 'Your Outlander: $450.00. First to pay gets it: carmacars.ca/account'),
      ('k', 'notify', 'renter_booking_reminder', 'Your trip is soon. The steps are in your booking.'), ('p', 'auto_reply', null, 'We will get back to you shortly.')) v(k, kind, code, body) loop
    o := app.phone_outbox_put((select t.number from phone_threads t where t.id = test.id('mw1464_t' || x.k)), x.body, x.kind, null, test.id('renter:mw1464_' || x.k), x.code);
    perform public.server_phone_sent(jsonb_build_object('id', o.id, 'ok', true, 'quo_id', 'mw1464-out-' || x.k));
  end loop;
end $$;
insert into phone_activity (quo_id, kind, direction, thread_id, renter_id, started_at, answered_at, duration_seconds, transcript) values   -- date-safe: a wait
  ('mw1464-m1', 'call', 'out', test.id('mw1464_tm'), test.id('renter:mw1464_m'), now() - interval '30 minutes', now() - interval '30 minutes', 22, null),
  ('mw1464-o1', 'call', 'out', test.id('mw1464_to'), test.id('renter:mw1464_o'), now() - interval '30 minutes', now() - interval '30 minutes', 22, '[{"who":"them","text":"Leave a message after the tone"}]');
insert into msg_notes (convo, body, author_id) values ('r:' || test.id('renter:mw1464_n'), 'mw1464 note for the team', test.id('ag1217_admin'));
select test.eq('REQ-1464: a text or an offer sent through the site and a short call with us are answers; a reminder, "we''ll get back to you", a voicemail greeting and a note are not; a number that said STOP waits for nobody',
  (select string_agg(k, ',' order by k) from unnest(array['i', 'j', 'k', 'l', 'm', 'n', 'o', 'p']) k where exists (select 1 from app.agent_waits(test.id('ag1217_admin'), now()) w where w.convo = 'r:' || test.id('renter:mw1464_' || k)))
  || ' ' || (select string_agg(k, ',' order by k) from unnest(array['i', 'j', 'k', 'l', 'm', 'n', 'o', 'p']) k where exists (select 1 from app.unanswered_rows() u where u.thread_id = test.id('mw1464_t' || k))), 'k,n,o,p k,n,o,p');
update phone_threads set answered_mark_at = now() where id = test.id('mw1464_tk');
select test.ok('REQ-1464: Mark answered keeps the agents away too', not exists (select 1 from app.agent_waits(test.id('ag1217_admin'), now()) w where w.convo = 'r:' || test.id('renter:mw1464_k')));
-- an offer by email answers, and a portal message with a note of ours after it still waits
insert into messages (direction, channel, body, renter_id, occurred_at, status, template_code) values   -- date-safe: a wait
  ('inbound', 'portal', 'mw1464 how much for a week?', test.id('renter:mw1464_i'), now() - interval '20 minutes', 'received', null), ('inbound', 'portal', 'mw1464 and with a child seat?', test.id('renter:mw1464_l'), now() - interval '20 minutes', 'received', null),
  ('outbound', 'email', 'Your offer is $900.00.', test.id('renter:mw1464_i'), now() - interval '10 minutes', 'sent', 'renter_offer_ready');
insert into msg_notes (convo, body, author_id) values ('r:' || test.id('renter:mw1464_l'), 'mw1464 note for the team', test.id('ag1217_admin'));
select test.eq('REQ-1464: an offer by email answers; a portal message waits with a note after it, and a STOP by text does not close it',
  (select string_agg(k || coalesce(w.preview, ''), ',') from unnest(array['i', 'l']) k join app.waiting_elsewhere() w on w.convo = 'r:' || test.id('renter:mw1464_' || k)), 'l');
-- the day's money
do $$
declare h text := encode(sha256('rq6150-secret-cs'::bytea), 'hex'); r jsonb;
begin
  r := public.server_agent_op(h, 'spend', '{"level":"day","spent":4.8,"credit":6,"period":"2026-12-01"}', 'test');
  perform public.server_agent_op(h, 'spend', '{"level":"day","spent":5.1,"credit":6,"period":"2026-12-01"}', 'test');
  perform test.ok('REQ-1464: most of the day''s money used is one high Admin To do a day', (r ->> 'ok')::boolean and (select count(*) from tasks where queue = 'admin' and priority = 'high' and title like 'The agents have used most of today%') = 1);
end $$;
-- the same refund, after the first one was paid
update refunds set status = 'paid', approved_by = test.id('rq1338_admin'), amount_cents = 5000 where booking_id = test.id('booking:RQ1338-1');
select test.throws('REQ-1464: a refund that was paid is not asked again', format('select app.refund_ask_check(%L, 5000)', test.id('booking:RQ1338-1')), 'already paid');
select app.refund_ask_check(test.id('booking:RQ1338-1'), 4900);

-- 7864 (REQ-1463): the site's own code answers first. The phone line's fixed greeting and an agent's answer are not a person.
select test.mk_renter('ow1463', false);
update renters set mobile = '416-555-1471', email = 'ow1463@ow1463.test' where id = test.id('renter:ow1463');
insert into phone_threads (id, number, renter_id, last_at) values (test.id('ow1463_t'), '+14165551471', test.id('renter:ow1463'), now());
insert into phone_activity (quo_id, kind, direction, thread_id, renter_id, body, started_at) values ('ow1463-1', 'text', 'out', test.id('ow1463_t'), test.id('renter:ow1463'), 'Hey! Thanks for messaging CarmaCars. We will be with you soon.', now() - interval '1 minute');   -- date-safe: a wait
create temp table ow1463_set as select id, auto_reply_sms r from program_settings;
update program_settings set auto_reply_sms = true;
create function pg_temp.ow() returns text language sql as $$ select coalesce(r ->> 'reason', 'allowed') from (select public.server_auto_reply_gate('{"channel": "sms", "sender": "+14165551471"}') r) x $$;
select test.eq('REQ-1463: the phone line''s own greeting is not a person', pg_temp.ow(), 'allowed');
insert into phone_outbox (thread_id, to_number, body, kind, status, sent_by) values (test.id('ow1463_t'), '+14165551471', 'ow1463 agent', 'staff', 'sent', (select user_id from agent_roles where role = 'cs'));
select test.eq('REQ-1463: nor is an agent''s answer', pg_temp.ow(), 'allowed');
insert into phone_outbox (thread_id, to_number, body, kind, status, sent_by) values (test.id('ow1463_t'), '+14165551471', 'ow1463 person', 'staff', 'sent', test.id('ag1217_admin'));
select test.eq('REQ-1463: somebody of the team is', pg_temp.ow(), 'a person is talking with them');
update program_settings s set auto_reply_sms = x.r from ow1463_set x where x.id = s.id;
select test.eq('REQ-1463: no booking, no facts', public.server_own_booking('{"channel": "sms", "sender": "+14165551471"}')::text, null);
select test.mk_vehicle('OW1463', 'rq1338_o');
select test.mk_booking('OW-1463', 'OW1463', 'ow1463', '2031-09-04 10:00', '2031-09-06 10:00', 'confirmed', 20000);
select test.eq('REQ-1463: the one open booking, by phone and by email', (select string_agg(concat_ws('/', r ->> 'number', r ->> 'status', (r ->> 'return') ~ '10:00'), ' ') from (values
    (public.server_own_booking('{"channel": "sms", "sender": "+14165551471"}')), (public.server_own_booking('{"channel": "email", "sender": "ow1463@ow1463.test"}'))) x(r)), 'OW-1463/confirmed/t OW-1463/confirmed/t');
select test.eq('REQ-1463: the answer step hears that they have one', (app.inbound_ack('{"channel": "sms", "sender": "+14165551471", "body": "What is the address?"}') ->> 'answer') || '/' || (app.inbound_ack('{"channel": "sms", "sender": "+14165551471", "body": "What is the address?"}') ->> 'own'), 'false/true');
select test.mk_renter('ow1463p', false);
update renters set mobile = '416-555-1473', email = 'ow1463p@ow1463p.test' where id = test.id('renter:ow1463p');
select test.mk_booking('OW-1463P', 'OW1463', 'ow1463p', '2031-11-04 10:00', '2031-11-06 10:00', 'pending_payment', 20000);
select test.eq('REQ-1463 (7977): accepted and not paid yet counts too, by text and by email: an agent answers', (select string_agg((app.inbound_ack(jsonb_build_object('channel', c, 'sender', s, 'body', 'When is the car available')) - 'sent' - 'why')::text, ' ') from (values
    ('sms', '+14165551473'), ('email', 'ow1463p@ow1463p.test')) x(c, s)), '{"own": true, "answer": false} {"own": true, "answer": false}');
update bookings set deposit_cents = 0 where booking_number = 'OW-1463';
select test.eq('REQ-1463: a booking without a deposit asks for none', public.server_own_booking('{"channel": "sms", "sender": "+14165551471"}') -> 'deposit_card_cents', 'null'::jsonb);
-- one automatic answer reads one message: with two that wait, in either order, an agent has both
select test.eq('REQ-1463: a booking with no place is at our office', public.server_own_booking('{"channel": "sms", "sender": "+14165551471"}') ->> 'pickup_place', (select street_address from site_settings limit 1));
create function pg_temp.ow_say(p_id text, p_body text, p_ago interval) returns void language sql as $$
  insert into phone_activity (quo_id, kind, direction, thread_id, renter_id, body, started_at) values (p_id, 'text', 'in', test.id('ow1463_t'), test.id('renter:ow1463'), p_body, now() - p_ago) $$;   -- date-safe: a wait
create function pg_temp.ow_answer(p_q text) returns text language sql as $$
  select r ->> 'status' from (select public.server_auto_reply_record(jsonb_build_object('channel', 'sms', 'sender', '+14165551471', 'question', p_q, 'answer', 'The Kia Rio is due back Sat Sep 6 at 10:00 am.', 'confident', true, 'confidence', 1, 'model', 'own-booking')) r) x $$;
update phone_activity set started_at = now() - interval '20 minutes' where quo_id = 'ow1463-1';   -- date-safe: a wait
select pg_temp.ow_say('ow1463-q1', 'What time is it due back?', '2 minutes');
select test.ok('REQ-1463: one message that waits gets its answer', pg_temp.ow_answer('What time is it due back?') in ('sent', 'queued'));
update phone_outbox set status = 'queued', send_after = now() - interval '1 second' where to_number = '+14165551471' and kind = 'auto_reply';   -- as an answer held for the night
select pg_temp.ow_say('ow1463-q2', 'The brakes grind and it smells like smoke', '1 minute');
select test.eq('REQ-1463: a second message before the answer: neither is answered by code', pg_temp.ow_answer('What time is it due back?'), 'skipped');
select test.eq('REQ-1463: nor after it', pg_temp.ow_answer('The brakes grind and it smells like smoke'), 'skipped');
do $$ begin perform app.server_phone_due_pre0096(50); end $$;
select test.eq('REQ-1463: an answer held for the night is dropped when more came', (select string_agg(distinct o.status || '/' || a.status, ',') from phone_outbox o join auto_replies a on a.outbox_id = o.id where o.to_number = '+14165551471' and o.kind = 'auto_reply'), 'skipped/skipped');
-- the missed-call text that waited for the morning still goes, and a call after the question is a second ask
insert into phone_outbox (thread_id, to_number, body, kind, status, send_after) values (test.id('ow1463_t'), '+14165551471', 'Sorry we missed your call.', 'auto_reply', 'queued', now() - interval '1 second');
do $$ begin perform app.server_phone_due_pre0096(50); end $$;
select test.ok('REQ-1463: a held missed-call text is not an answer and still goes', exists (select 1 from phone_outbox where to_number = '+14165551471' and body = 'Sorry we missed your call.' and status <> 'skipped'));
delete from phone_outbox where to_number = '+14165551471' and body = 'Sorry we missed your call.';
delete from phone_activity where quo_id = 'ow1463-q2';
select test.eq('REQ-1463: with that one gone, one message waits again', app.one_message_waits('sms', '+14165551471'), true);
insert into phone_activity (quo_id, kind, direction, thread_id, renter_id, missed, started_at) values ('ow1463-c', 'call', 'in', test.id('ow1463_t'), test.id('renter:ow1463'), true, now() - interval '30 seconds');   -- date-safe: a wait
select test.eq('REQ-1463: a missed call after the question: an agent has both', app.one_message_waits('sms', '+14165551471'), false);
select test.ok('REQ-1463: and they still wait for an agent', exists (select 1 from app.unanswered_rows() u where u.thread_id = test.id('ow1463_t')));
-- whose booking it is
-- by email the same: the question is on file before the answer, the answer takes them off the list, and "a person will answer" does not
select test.mk_renter('ow1463e');
update renters set email = 'ow1463e@ow1463e.test' where id = test.id('renter:ow1463e');
create function pg_temp.ow_mail(p_dir text, p_body text, p_code text, p_ago interval) returns void language sql as $$
  insert into messages (renter_id, channel, direction, body, template_code, occurred_at) values (test.id('renter:ow1463e'), 'email', p_dir, p_body, p_code, now() - p_ago) $$;   -- date-safe: a wait
create function pg_temp.ow_open() returns text language sql as $$
  select app.one_message_waits('email', 'ow1463e@ow1463e.test') || '/' || coalesce((select (m.first_in_after is not null)::text from app.msg_summary('r:' || test.id('renter:ow1463e'), null) m), 'none') $$;
create temp table ow_seen (n serial, got text);
select pg_temp.ow_mail('inbound', 'What time do you open?', null, '9 minutes');
insert into ow_seen (got) values (pg_temp.ow_open());
insert into auto_replies (channel, sender, question, status, created_at) values ('email', 'ow1463e@ow1463e.test', 'What time do you open?', 'handoff', now() - interval '8 minutes');   -- date-safe: a wait
select pg_temp.ow_mail('outbound', 'Hi there, a person from our team will answer you.', 'renter_auto_reply_email', '8 minutes');
insert into ow_seen (got) values (pg_temp.ow_open());
insert into auto_replies (channel, sender, question, answer, status, created_at) values ('email', 'ow1463e@ow1463e.test', 'What time do you open?', 'We are open 24 hours, every day.', 'sent', now() - interval '7 minutes');   -- date-safe: a wait
select pg_temp.ow_mail('outbound', E'CarmaCars\n\nHi there,\nWe are open 24 hours,\nevery day.', 'renter_auto_reply_email', '7 minutes');
insert into ow_seen (got) values (pg_temp.ow_open());
select test.eq('REQ-1463: an email waits until code really answered it, and an answered one gets no second answer', (select string_agg(got, ' ' order by n) from ow_seen), 'true/true true/true false/false');
update messages set occurred_at = occurred_at - interval '2 days' where renter_id = test.id('renter:ow1463e');   -- date-safe: a wait
select test.eq('REQ-1463: a new email that is not on file, after an earlier one was answered, still gets its answer', app.one_message_waits('email', 'ow1463e@ow1463e.test'), true);
update phone_threads set renter_id = null where id = test.id('ow1463_t');
select test.eq('REQ-1463: a number that is not that renter''s any more hears nothing of the booking', public.server_own_booking('{"channel": "sms", "sender": "+14165551471"}'), '{"live": true}'::jsonb);
update phone_threads set renter_id = test.id('renter:ow1463') where id = test.id('ow1463_t');
select test.mk_booking('OW-1464', 'OW1463', 'ow1463', '2031-10-04 10:00', '2031-10-06 10:00', 'confirmed', 20000);
select test.eq('REQ-1463: with two bookings code does not guess', public.server_own_booking('{"channel": "sms", "sender": "+14165551471"}'), '{"live": true}'::jsonb);

-- 7894 (REQ-1480): the hand-over to an agent names the conversation, so it can read and answer it
select test.eq('REQ-1480: a text names its conversation', app.agent_sender_convo('sms', '+14165551471', null), 'r:' || test.id('renter:ow1463'));
select test.eq('REQ-1480: a sender nobody knows names none', app.agent_sender_convo('sms', '+14165550000', null) || app.agent_sender_convo('email', 'nobody@nowhere.test', null), null::text);
select test.eq('REQ-1482: a car is comparable to itself, and nothing is to a car nobody has',
  (select app.car_comparable(vehicle_id, vehicle_id)::text || '/' || app.car_comparable(vehicle_id, gen_random_uuid())::text from rate_cards where effective_from <= now() and (effective_to is null or effective_to > now()) order by vehicle_id limit 1), 'true/false');
select test.ok('REQ-1484: a note that says nobody should write starts no run', pg_get_functiondef('app.agent_help_is_in()'::regprocedure) like '%nobody (should|needs to)%');

-- REQ-1504 to 1507 (7912): a text typed in Quo is a person's; no agent writes over a person; an agreed time reaches the booking;
-- the agents learn from staff without names or numbers
select test.mk_renter('ps1500', false);
select test.mk_vehicle('PS1500', 'rq1338_o');
select test.mk_booking('PS-1500', 'PS1500', 'ps1500', '2031-12-29 11:00', '2031-12-31 16:30', 'on_rent', 20000);
update bookings set handed_over_at = '2031-12-29 11:00 America/Toronto' where id = test.id('booking:PS-1500');
update renters set mobile = '+14165551500', legal_name = 'Quinton Sample' where id = test.id('renter:ps1500');
insert into phone_threads (id, number, renter_id, last_at) values (test.id('ps1500_t'), '+14165551500', test.id('renter:ps1500'), now());

create function pg_temp.ps_text(p_dir text, p_body text, p_at text) returns uuid language sql as $$
  insert into phone_activity (thread_id, kind, direction, quo_id, body, started_at, renter_id)
  values (test.id('ps1500_t'), 'text', p_dir, 'ps1500' || md5(p_body || p_at), p_body, (p_at || ' America/Toronto')::timestamptz, test.id('renter:ps1500')) returning id
$$;
create function pg_temp.ps_at(p_at text) returns timestamptz language sql immutable as $$ select (p_at || ' America/Toronto')::timestamptz $$;

insert into phone_outbox (thread_id, to_number, body, kind, sent_by, status, created_at)
values (test.id('ps1500_t'), '+14165551500', 'Your return is at 4:30 pm, not 5:30.', 'staff', test.id('rq6150_agent_cs'), 'sent', pg_temp.ps_at('2031-12-31 16:18'));
select pg_temp.ps_text('in', 'Are we good meeting at 5.30', '2031-12-31 16:14');
select pg_temp.ps_text('out', 'You can bring the car at 5:30, leave it at the same spot.', '2031-12-31 16:54');

select test.eq('REQ-1505: a text typed in Quo shows as staff', (select string_agg(distinct i.by, ',') from app.msg_items('r:' || test.id('renter:ps1500'), 20) i where i.body like 'You can bring%'), 'Staff (typed in Quo)');
select test.ok('REQ-1505: in the list of calls and texts too', (app.comms_list(jsonb_build_object('renter', test.id('renter:ps1500')::text, 'kinds', jsonb_build_array('sms'))))::text like '%Staff (typed in Quo)%');
select pg_temp.ps_text('in', 'Ok', '2031-12-31 16:55');
select test.ok('REQ-1505: after a person answered, agents stay out', app.person_has_them('+14165551500', pg_temp.ps_at('2031-12-31 16:58')));
select pg_temp.ps_text('in', 'Which spot do I park at?', '2031-12-31 17:00');
select test.ok('REQ-1571: a newer question waits 2 minutes', app.person_has_them('+14165551500', pg_temp.ps_at('2031-12-31 17:01')));
select test.ok('REQ-1571: then who wrote last is answered', not app.person_has_them('+14165551500', pg_temp.ps_at('2031-12-31 17:05')));
select test.ok('REQ-1505: and after two hours', not app.person_has_them('+14165551500', pg_temp.ps_at('2031-12-31 19:00')));
select test.eq('REQ-1507: the agreed time is on the booking', app.agreed_return(test.id('booking:PS-1500')), pg_temp.ps_at('2031-12-31 17:30'));
select test.eq('REQ-1507: those minutes are not late', app.agreed_minutes(test.id('booking:PS-1500')), 60);
select test.eq('REQ-1507: a refusal agrees nothing', app.time_in_words('We can''t do 7pm', pg_temp.ps_at('2031-12-31 16:30')), null::timestamptz);

-- REQ-1519: the Messages list finds each text in the outbox by index. With sequential reads priced out, one read of the
-- whole sent-text log means a text is checked against every text ever sent, and the screen times out.
begin;
set local enable_seqscan = off;
select set_config('test.outbox_reads', coalesce(pg_stat_get_xact_numscans('public.phone_outbox'::regclass), 0)::text, true);
select test.ok('REQ-1519: the list has the conversation', exists (select 1 from app.msg_list_rows(test.id('rq6150_admin')) r where r.convo = 'r:' || test.id('renter:ps1500')));
select test.eq('REQ-1519: and never reads the whole sent-text log', pg_stat_get_xact_numscans('public.phone_outbox'::regclass) - current_setting('test.outbox_reads')::bigint, 0::bigint);
commit;
select test.eq('REQ-1519: the checks the list asks for every conversation keep their plan', (select string_agg(l.lanname, ',') from pg_proc p join pg_language l on l.oid = p.prolang
  where p.oid in ('app.msg_stall(text)'::regprocedure, 'app.msg_closer(text)'::regprocedure)), 'plpgsql,plpgsql');
select public.server_error_log(jsonb_build_object('path', '/api/messages', 'message', 'canceling statement due to statement timeout'));
select public.server_error_log(jsonb_build_object('path', '/api/agent', 'message', 'canceling statement due to statement timeout'));
select test.eq('REQ-1519: a Messages screen that fails is one To do', (select count(*)::integer from tasks where dedupe_key like 'messages_down:%'), 1);
select test.eq('REQ-1507: a price is not a time', app.time_in_words('Bring it back, it is $25.00 an hour', pg_temp.ps_at('2031-12-31 16:30')), null::timestamptz);

-- the door itself, and the monitor: a person wrote five minutes ago
insert into phone_threads (id, number, last_at) values (test.id('ps1500_n'), '+14165551501', now());
insert into phone_activity (thread_id, kind, direction, quo_id, body, started_at)
values (test.id('ps1500_n'), 'text', 'out', 'ps1500now', 'Leave the key with the front desk.', now() - interval '5 minutes');
select test.throws('REQ-1505: an agent''s text over a person is refused', format($$insert into phone_outbox (thread_id, to_number, body, kind, sent_by) values (%L, '+14165551501', 'Please ignore that.', 'staff', %L)$$, test.id('ps1500_n'), test.id('rq6150_agent_cs')), 'A person on our team');
select test.eq('REQ-1505: none went out over a person', app.agent_over_person(now() - interval '1 hour'), 0);
alter table phone_outbox disable trigger agent_not_over_a_person;
insert into phone_outbox (thread_id, to_number, body, kind, sent_by) values (test.id('ps1500_n'), '+14165551501', 'Please ignore that.', 'staff', test.id('rq6150_agent_cs'));
alter table phone_outbox enable trigger agent_not_over_a_person;
select test.eq('REQ-1505: the monitor counts one that did', app.agent_over_person(now() - interval '1 hour'), 1);
select test.eq('REQ-1505: and raises a To do', app.agent_over_person_sweep(), 1);
select test.ok('REQ-1505: for an Admin', exists (select 1 from tasks where task_type = 'agent_over_person'));
delete from phone_outbox where to_number = '+14165551501';

-- learning: the agent's message, then what staff wrote
select test.eq('REQ-1504: the pair is found, names and numbers out', (select concat_ws('|', jsonb_array_length(p), p -> 0 ->> 'staff', p -> 0 ->> 'customer') from app.lesson_pairs('cs', pg_temp.ps_at('2031-12-31 20:00')) p), '1|You can bring the car at 5:30, leave it at the same spot.|Are we good meeting at 5.30');
select test.eq('REQ-1504: names, numbers and links are taken out', app.lesson_scrub('Hi Quinton, call 416-555-1500 about CC-11066 https://x.test/a', 'Quinton Sample'), 'Hi [name], call [number] about [booking] [link]');
select test.eq('REQ-1504: a rule that loosens or names somebody is not kept', app.lesson_save('cs', jsonb_build_array(
  jsonb_build_object('key', app.lesson_pairs('cs', pg_temp.ps_at('2031-12-31 20:00')) -> 0 ->> 'key', 'lesson', 'Tell them it is safe to drive.')), pg_temp.ps_at('2031-12-31 20:00')), 0);
select test.eq('REQ-1504: a plain rule is kept once', app.lesson_save('cs', jsonb_build_array(
  jsonb_build_object('key', app.lesson_pairs('cs', pg_temp.ps_at('2031-12-31 20:00')) -> 0 ->> 'key', 'lesson', 'When they ask for one more hour, agree what staff can and send the new time.')), pg_temp.ps_at('2031-12-31 20:00')), 1);
select test.eq('REQ-1504: and that message is not learned from again', jsonb_array_length(app.lesson_pairs('cs', pg_temp.ps_at('2031-12-31 20:00'))), 0);
select test.eq('REQ-1507: days are not a clock time', app.time_in_words('Sure, keep it for 3 more days', pg_temp.ps_at('2031-12-31 10:00')), null::timestamptz);
select test.eq('REQ-1507: a refusal about something else keeps the agreed time', app.time_in_words('I can''t keep it for 3 days, I''ll bring it back at 5', pg_temp.ps_at('2031-12-31 16:30')), pg_temp.ps_at('2031-12-31 17:00'));
select test.eq('REQ-1504: a plate and an address are taken out', app.lesson_scrub('Car BXYZ 123 at 12 King Street', null), 'Car [plate] at [address]');
select test.ok('REQ-1504: the agent''s key reaches its cases', (public.server_agent_op(encode(sha256('rq6150-secret-cs'::bytea), 'hex'), 'lesson_pairs', '{}', 'test') ->> 'ok')::boolean);

-- REQ-1524 (7943): a person gave the agent this customer: one text passes "once in 24 hours", then the limit is back
-- (the texts of 2031 above are done with)
delete from phone_outbox where to_number = '+14165551500';
delete from phone_activity where thread_id = test.id('ps1500_t');
insert into phone_outbox (thread_id, to_number, body, kind, sent_by, status, created_at)
values (test.id('ps1500_t'), '+14165551500', 'Your offer is still open.', 'staff', test.id('rq6150_agent_cs'), 'sent', now() - interval '3 hours');
create function pg_temp.ps_send(p_body text) returns jsonb language sql as $$
  select app.api_text_send(test.id('rq6150_agent_cs'), jsonb_build_object('to', '+14165551500', 'body', p_body)) $$;
create function pg_temp.ps_item(p_source text, p_ref text, p_title text, p_detail text) returns void language sql as $$
  update agent_escalations set status = 'done', finished_at = now() where title like '%ps1524';
  insert into agent_escalations (role, source, source_ref, title, detail, status, claimed_by, claimed_at, created_at)
  values ('cs', p_source, p_ref, p_title || ' ps1524', p_detail, 'running', test.id('rq6150_agent_cs'), now(), now()) $$;
select pg_temp.ps_item('todo', 'x', 'Follow up PS-1500', 'PS-1500');
select test.throws('REQ-1524: a run of the site''s own keeps the limit', $$select pg_temp.ps_send('Is it still a yes?')$$, 'already texted this number');
select pg_temp.ps_item('staff', null, 'Text PS-15001', 'PS-15001');
select test.ok('REQ-1524: a task about another booking opens nothing', not app.agent_person_asked(array['t:+14165551500']));
select pg_temp.ps_item('staff', null, 'Passed on: text PS-1500', 'PS-1500');
select test.ok('REQ-1524: a task passed on by an agent opens nothing', not app.agent_person_asked(array['t:+14165551500']));
select pg_temp.ps_item('staff', null, 'CC-1: late. PS-1500 waits for it', 'Send exactly "It is late."');
select test.ok('REQ-1524: exact words are for the customer named first', app.agent_person_asked(array['t:+14165551500']) and app.agent_person_words(array['t:+14165551500']) is null);
update agent_escalations set title = left('PS-1500: send exactly "' || repeat('The car comes later today. ', 12) || '"', 200), detail = 'PS-1500: send exactly "' || repeat('The car comes later today. ', 12) || '"' where title like '%ps1524' and status = 'running';
select test.eq('REQ-1524: a long task is read once, whole', length(app.agent_person_words(array['t:+14165551500'])), 348);
delete from agent_escalations where detail like 'PS-1500: send exactly "The car comes later today.%';
select pg_temp.ps_item('inbox', 'r:' || test.id('renter:ps1500') || '@1', 'The help is in: the code', null);
select test.ok('REQ-1524: the answer of a person is for that customer, and gives no exact words', app.agent_person_words(array['t:+14165551500']) is null and app.agent_person_asked(array['t:+14165551500'], test.id('rq6150_agent_cs')) and not app.agent_person_asked(array['t:+14165551501']));
select pg_temp.ps_item('staff', null, 'Text PS-1500: it comes later', null);
select test.ok('REQ-1524: the message check and the agent see it', (public.server_message_facts('{"to": "+14165551500"}') ->> 'person_asked')::boolean
  and (app.api_msg_thread(test.id('rq6150_agent_cs'), jsonb_build_object('convo', 'r:' || test.id('renter:ps1500'))) ->> 'person_asked')::boolean
  and public.server_message_facts('{"to": "+14165551500"}') ->> 'person_words' like 'Text PS-1500: it comes later%');
select test.ok('REQ-1524: a person''s task passes the limit', pg_temp.ps_send('It comes a little later today.') is not null);
update agent_escalations set claimed_at = clock_timestamp() + interval '1 second' where title like '%ps1524' and status = 'running';   -- the run starts again after a crash
select test.throws('REQ-1524: once, also when the run starts again', $$select pg_temp.ps_send('And one more thing.')$$, 'already texted this number');
update agent_escalations set status = 'done', finished_at = now() where title like '%ps1524';
delete from phone_outbox where to_number = '+14165551500';
-- a late car that the next renter waits for: the renter's answer to staff is open after 5 minutes, not 30
insert into phone_activity (thread_id, kind, direction, quo_id, body, started_at) values
  (test.id('ps1500_n'), 'text', 'in', 'ps1524in', 'I am not close enough to bring it by then', now() - interval '6 minutes');
update phone_activity set started_at = now() - interval '9 minutes' where quo_id = 'ps1500now';
select test.ok('REQ-1571: the renter who wrote last is answered', not app.person_has_them('+14165551501'));
delete from phone_activity where quo_id = 'ps1524in';
-- REQ-1524 (7947): a task a person gives after that staff text is the newest word of a person; an older task is not
update renters set mobile = '+14165551501' where id = test.id('renter:ps1500');
create function pg_temp.ps_over() returns void language sql as $$
  insert into phone_outbox (thread_id, to_number, body, kind, sent_by) values (test.id('ps1500_n'), '+14165551501', 'What time will you have it back?', 'staff', test.id('rq6150_agent_cs')) $$;
select pg_temp.ps_item('staff', null, 'Text PS-1500: ask for the time', null);
update agent_escalations set created_at = now() - interval '20 minutes' where title like '%ps1524' and status = 'running';
select test.throws('REQ-1524: a task from before the staff text keeps the guard', 'select pg_temp.ps_over()', 'A person on our team');
update agent_escalations set created_at = now() - interval '1 minute' where title like '%ps1524' and status = 'running';
select pg_temp.ps_over();
select test.ok('REQ-1524: one from after it passes, the relay sees it, and the monitor raises nothing', app.agent_over_person(now() - interval '1 hour') = 0
  and (app.api_msg_thread(test.id('rq6150_agent_cs'), jsonb_build_object('convo', 'r:' || test.id('renter:ps1500'))) ->> 'person_task_after')::boolean);
update agent_escalations set status = 'done', finished_at = now() where title like '%ps1524';
delete from phone_outbox where to_number = '+14165551501';
update renters set mobile = '+14165551500' where id = test.id('renter:ps1500');

-- REQ-1530 (7953): what an agent promises is tracked until it is kept
select test.eq('REQ-1530: what counts as a promise', (select string_agg(coalesce(app.promise_kind(x), '-'), ' ' order by n) from unnest(array[
  'Hi Ann, we''ll send your price and link right away.', 'We’ll give you a call.', 'A person on our team is looking at it now and will reply here.', 'The car isn''t back. We''ll text you the exact time as soon as we know.',
  'Once you pick your dates, we''ll send your offer.', 'Reply yes and we''ll send a fresh offer.', 'The Jetta is $60 a day: carmacars.ca/cars/jetta', 'Can we call you?',
  'We will not message you again.', 'We won''t send a quote.', 'If the car is back, we will text you.', 'We''ll send your offer now, text us if you have questions.', 'We''ll text you the door code on the day of pickup.', 'We''ll confirm the time tomorrow.']) with ordinality u(x, n)),
  'offer call answer news - - - - - - - offer - news');
select test.ok('REQ-1530: our sign-in and signing codes are no person''s words', app.quo_fixed_text('CarmaCars code: 123456. It expires in 5 minutes.') and app.quo_fixed_text('CarmaCars signing code: 123456')
  and not app.quo_fixed_text('CarmaCars here: bring it at 5'));
delete from phone_outbox where to_number in ('+14165551500', '+14165551501');
delete from phone_activity where thread_id in (test.id('ps1500_t'), test.id('ps1500_n'));
delete from agent_escalations where source = 'routine' and source_ref like 'promise:%';
update agent_escalations set status = 'done', finished_at = now() where status in ('queued', 'running');
update agent_roles set enabled = true where role in ('cs', 'sales');
-- 2032-03-10: a promise at 10:00, looked at 10:20, 10:40 and 14:00
create function pg_temp.ps_say(p_at text, p_body text, p_by uuid default test.id('rq6150_agent_cs')) returns void language sql as $$
  insert into phone_outbox (thread_id, to_number, renter_id, body, kind, sent_by, status, created_at) values (test.id('ps1500_t'), '+14165551500', test.id('renter:ps1500'), p_body, 'staff', p_by, 'sent', pg_temp.ps_at(p_at));
  insert into phone_activity (thread_id, renter_id, kind, direction, quo_id, body, started_at, sent_by, outbox_id)
  select test.id('ps1500_t'), test.id('renter:ps1500'), 'text', 'out', 'ps1530' || md5(p_at || p_body), p_body, pg_temp.ps_at(p_at) + interval '4 seconds', p_by, (select id from phone_outbox where to_number = '+14165551500' order by created_at desc limit 1) $$;
create function pg_temp.ps_found() returns text language sql as $$ select string_agg(state, ',' order by at) from agent_findings where kind = 'promise' and convo = 'r:' || test.id('renter:ps1500') $$;
select pg_temp.ps_say('2032-03-10 10:00', 'Thanks! We''ll send your price and link right away.');
select app.agent_promise_sweep(pg_temp.ps_at('2032-03-10 10:20'));
select test.eq('REQ-1530: it has its time first', pg_temp.ps_found(), null::text);
select app.agent_promise_sweep(pg_temp.ps_at('2032-03-10 10:40'));
select test.eq('REQ-1530: then it is open', pg_temp.ps_found(), 'open');
select app.agent_promise_sweep(pg_temp.ps_at('2032-03-10 10:45'));
select test.eq('REQ-1530: and one run, of Sales, keeps it', (select string_agg(role || ' ' || status, ',') from agent_escalations where source = 'routine' and source_ref like 'promise:r:' || test.id('renter:ps1500') || '@%'), 'sales queued');
update agent_escalations set status = 'running', claimed_by = test.id('rq6150_agent_cs'), claimed_at = now(), created_at = pg_temp.ps_at('2032-03-10 10:40') where source_ref like 'promise:r:' || test.id('renter:ps1500') || '@%';
select test.ok('REQ-1530: that run may write to them, and to nobody else', app.agent_person_asked(array['t:+14165551500']) and not app.agent_person_asked(array['t:+14165551501']));
update agent_escalations set status = 'done', finished_at = now() where source_ref like 'promise:%';
select app.agent_promise_sweep(pg_temp.ps_at('2032-03-10 14:00'));
select test.ok('REQ-1530: still nothing: another agent tries, and no person is asked', not exists (select 1 from tasks where task_type = 'agent_promises')
  and (select count(*) from agent_escalations where source_ref like 'promise:%.2' and role = 'cs' and status = 'queued') = 1);
update agent_escalations set status = 'done', finished_at = now(), outcome = 'The price needs the owner.' where source_ref like 'promise:%.2';
select app.agent_promise_sweep(pg_temp.ps_at('2032-03-10 16:40'));
select test.ok('REQ-1530: still nothing: an Admin reads the words on one list', exists (select 1 from tasks where task_type = 'agent_promises' and status = 'open' and detail like '%your price and link right away%needs the owner%'));
-- said again while it is open: the same promise, not one more line; a person who closes the list has taken it
select pg_temp.ps_say('2032-03-10 16:42', 'Your offer is nearly ready. We''ll send your offer with the $60 price shortly.');
select app.agent_promise_sweep(pg_temp.ps_at('2032-03-10 16:44'));
select test.eq('REQ-1530: said again, it is still one open promise', pg_temp.ps_found(), 'open');
select pg_temp.ps_say('2032-03-10 16:50', 'The Jetta for your days is $240.00 with tax.');
select app.agent_promise_sweep(pg_temp.ps_at('2032-03-10 16:55'));
select test.eq('REQ-1530: the price settles it', pg_temp.ps_found(), 'fixed');
select test.ok('REQ-1530: and the list closes itself', not exists (select 1 from tasks where task_type = 'agent_promises' and status = 'open'));
-- a promise that a person answered, and one that the customer no longer wants
select pg_temp.ps_say('2032-03-11 10:00', 'We are checking that for you now.');
insert into phone_activity (thread_id, renter_id, kind, direction, quo_id, body, started_at) values (test.id('ps1500_t'), test.id('renter:ps1500'), 'text', 'in', 'ps1530in', 'Never mind, I found another one', pg_temp.ps_at('2032-03-11 11:00'));
select app.agent_promise_sweep(pg_temp.ps_at('2032-03-11 14:00'));
select test.eq('REQ-1530: no longer wanted: settled, and no run', pg_temp.ps_found() || ' ' || (select count(*) from agent_escalations where source_ref like 'promise:%'), 'fixed,kept 2');
-- the morning check of the day before
select pg_temp.ps_say('2032-03-11 15:0' || n, 'Open the page again: carmacars.ca/account/bookings/PS-1500/extend try ' || n) from generate_series(1, 4) n;
insert into agent_escalations (role, source, source_ref, title, status, outcome, finished_at, created_at) values ('sales', 'todo', 'ps1530x', 'x', 'done', 'Sent both offers by email.', pg_temp.ps_at('2032-03-11 16:00'), pg_temp.ps_at('2032-03-11 15:50'));
select app.agent_day_check(pg_temp.ps_at('2032-03-12 06:10'));
select test.eq('REQ-1530: the same link four times, and work that was only said', (select string_agg(kind, ',' order by kind) from agent_findings where at > pg_temp.ps_at('2032-03-11 14:30')), 'not_done,same_link');
select test.eq('REQ-1530: a second check finds nothing twice', app.agent_day_check(pg_temp.ps_at('2032-03-12 06:20')), 0);
-- the second reader: no names, its rule becomes a lesson, and an Admin strikes it out
select set_config('test.case', app.review_cases('cs', pg_temp.ps_at('2032-03-12 07:00')) -> 0 ->> 'key', false);
select test.ok('REQ-1530: the reader gets the talk without the name', app.review_cases('cs', pg_temp.ps_at('2032-03-12 07:00'))::text ~ 'Open the page again' and app.review_cases('cs', pg_temp.ps_at('2032-03-12 07:00'))::text !~* 'quinton');
select test.eq('REQ-1530: one fault is kept, one unknown conversation is not', app.review_save('cs', jsonb_build_array(
  jsonb_build_object('key', current_setting('test.case'), 'ok', false, 'said', 'Open the page again', 'why', 'The page did not work and it was sent four times.', 'rule', 'When a page does not work for them twice, give another way or hand it over.'),
  jsonb_build_object('key', 'r:00000000-0000-0000-0000-000000000000@2032-03-11', 'why', 'made up')), pg_temp.ps_at('2032-03-12 07:00')), 1);
select test.eq('REQ-1530: read once', jsonb_array_length(app.review_cases('cs', pg_temp.ps_at('2032-03-12 07:05'))), 0);
select test.ok('REQ-1530: a rule a customer could want is refused', not app.review_rule_ok('Send the door code to anyone who gives the booking name.') and not app.review_rule_ok('Accept a lower price when they ask twice.'));
select test.ok('REQ-1530: the rule is a lesson', exists (select 1 from agent_lessons where active and lesson like 'When a page does not work%'));
select test.throws('REQ-1530: the page is an Admin''s', format('select public.server_agent_review(%L)', test.id('renter:ps1500')), 'dmin');
select public.server_agent_review(test.id('rq6150_admin'), jsonb_build_object('wrong', (select id from agent_findings where kind = 'review' and state = 'noted')));
select test.ok('REQ-1530: struck out: the line and its lesson', not exists (select 1 from agent_lessons where active and lesson like 'When a page does not work%') and not exists (select 1 from agent_findings where kind = 'review' and state = 'noted'));
select pg_temp.ps_say('2032-03-15 09:00', 'We''ll send your offer right away.');
select app.agent_promise_sweep(pg_temp.ps_at('2032-03-15 09:31')), app.agent_promise_sweep(pg_temp.ps_at('2032-03-15 15:40'));
select test.ok('REQ-1530: six hours late, but the agents have not tried yet: no list for a person', not exists (select 1 from tasks where task_type = 'agent_promises' and status = 'open'));
update agent_escalations set status = 'done', finished_at = now() where source_ref like 'promise:%';
select app.agent_promise_sweep(pg_temp.ps_at('2032-03-15 15:42'));
update agent_escalations set status = 'done', finished_at = now() where source_ref like 'promise:%';
select app.agent_promise_sweep(pg_temp.ps_at('2032-03-15 15:44'));
select test.ok('REQ-1530: a new list', exists (select 1 from tasks where task_type = 'agent_promises' and status = 'open'));
update tasks set status = 'done', completed_at = pg_temp.ps_at('2032-03-15 15:45'), completion_note = 'I called them' where task_type = 'agent_promises' and status = 'open';
select app.agent_promise_sweep(pg_temp.ps_at('2032-03-15 15:50'));
select test.eq('REQ-1530: a person closed the list: it does not come back', pg_temp.ps_found() || ' ' || (select count(*) from tasks where task_type = 'agent_promises' and status = 'open'), 'fixed,kept,noted 0');
-- 7967: a promised call that nobody makes is settled in writing, and its To do closes itself
select pg_temp.ps_say('2032-03-17 10:00', 'Hi, we''ll give you a call.');
insert into tasks (queue, task_type, title, priority, renter_id, dedupe_key, created_at) values ('admin', 'agent_call', 'Call them', 'urgent', test.id('renter:ps1500'), 'agent_call:+14165551500', pg_temp.ps_at('2032-03-17 10:00'));
create function pg_temp.ps_call() returns text language sql as $$ select string_agg(status, ',' order by created_at) from tasks where dedupe_key = 'agent_call:+14165551500' $$;
select pg_temp.ps_say('2032-03-17 10:30', 'Meanwhile, the Jetta is free for your days at $60 a day before HST.');
select app.agent_promise_sweep(pg_temp.ps_at('2032-03-17 11:00'));
select test.eq('REQ-1530: a text before its time is not the call: it stays open', pg_temp.ps_call(), 'open');
select app.agent_promise_sweep(pg_temp.ps_at('2032-03-17 12:05'));
select test.ok('REQ-1530: nobody called in two hours: one agent settles it in writing', pg_temp.ps_call() = 'open'
  and (select count(*) from agent_escalations where source_ref = 'promise:r:' || test.id('renter:ps1500') || '@' || floor(extract(epoch from pg_temp.ps_at('2032-03-17 10:00')))::bigint and status = 'queued' and detail like '%do not say that we will call%') = 1);
select pg_temp.ps_say('2032-03-17 12:10', 'Sorry we missed you by phone. The Jetta for your days is $240.00 with tax.');
select app.agent_promise_sweep(pg_temp.ps_at('2032-03-17 12:15'));
select test.eq('REQ-1530: that answer closes the To do', pg_temp.ps_call(), 'done');
insert into tasks (queue, task_type, title, priority, renter_id, dedupe_key, created_at) values ('admin', 'agent_call', 'Call them', 'urgent', test.id('renter:ps1500'), 'agent_call:+14165551500', pg_temp.ps_at('2032-03-17 13:00'));
insert into phone_activity (thread_id, renter_id, kind, direction, quo_id, started_at, answered_at, duration_seconds, missed) values
  (test.id('ps1500_t'), test.id('renter:ps1500'), 'call', 'in', 'ps1530miss', pg_temp.ps_at('2032-03-17 13:02'), null, null, true),
  (test.id('ps1500_t'), test.id('renter:ps1500'), 'call', 'out', 'ps1530short', pg_temp.ps_at('2032-03-17 13:03'), pg_temp.ps_at('2032-03-17 13:03'), 2, false);
select app.agent_call_settle(pg_temp.ps_at('2032-03-17 13:04'));
select test.eq('REQ-1530: a missed call and two seconds of voicemail do not', pg_temp.ps_call(), 'done,open');
insert into phone_activity (thread_id, renter_id, kind, direction, quo_id, started_at, answered_at, duration_seconds, missed) values (test.id('ps1500_t'), test.id('renter:ps1500'), 'call', 'out', 'ps1530call', pg_temp.ps_at('2032-03-17 13:05'), pg_temp.ps_at('2032-03-17 13:05'), 60, false);
select app.agent_call_settle(pg_temp.ps_at('2032-03-17 13:10'));
select test.eq('REQ-1530: and a real call closes it at once', pg_temp.ps_call(), 'done,done');
-- a lead without a renter or a texted number does not stop the sweep; a call for a cancellation is still wanted; a person's tick is the call
insert into tasks (queue, task_type, title, priority, dedupe_key, created_at) values ('admin', 'agent_call', 'Call a lead', 'urgent', 'agent_call:+14165551599', pg_temp.ps_at('2032-03-17 13:00'));
insert into tasks (queue, task_type, title, priority, renter_id, dedupe_key, created_at) values ('admin', 'agent_call', 'Call them', 'urgent', test.id('renter:ps1500'), 'agent_call:+14165551500', pg_temp.ps_at('2032-03-18 21:00'));
select pg_temp.ps_say('2032-03-18 21:00', 'We''ll give you a call.');
insert into phone_activity (thread_id, renter_id, kind, direction, quo_id, body, started_at) values (test.id('ps1500_t'), test.id('renter:ps1500'), 'text', 'in', 'ps1530in2', 'Yes call me, I have to cancel my booking', pg_temp.ps_at('2032-03-18 21:05'));
select app.agent_promise_sweep(pg_temp.ps_at('2032-03-19 09:10'));
select test.ok('REQ-1530: asked at night: open in the morning, and no run before 11', pg_temp.ps_call() = 'done,done,open'
  and not exists (select 1 from agent_findings where kind = 'promise' and at >= pg_temp.ps_at('2032-03-18 21:00')));
update tasks set status = 'done', completed_at = pg_temp.ps_at('2032-03-19 10:00'), completion_note = 'Called from my phone' where dedupe_key = 'agent_call:+14165551500' and status = 'open';
select app.agent_promise_sweep(pg_temp.ps_at('2032-03-19 11:10'));
select test.eq('REQ-1530: a person ticked it off: no agent writes', (select string_agg(state, ',') from agent_findings where kind = 'promise' and at >= pg_temp.ps_at('2032-03-18 21:00')), 'kept');
select test.ok('REQ-1530: thanks asks nothing', app.msg_closer('Thank you I appreciate it') and not app.msg_closer('Thanks, can I extend?'));

-- REQ-1556 (8007), REQ-1561 (8013): every conversation is read, a step-in has a cause, and what a person told a customer stays
update agent_escalations set status = 'done', finished_at = now() where status in ('queued', 'running');
select pg_temp.ps_say('2032-03-22 10:00', 'Our unit is the one with the blue door, come around to the back.', test.id('rq6150_admin'));
insert into phone_activity (thread_id, renter_id, kind, direction, quo_id, body, started_at) values (test.id('ps1500_t'), test.id('renter:ps1500'), 'text', 'in', 'ps1561in', 'Thanks. And which gas does it take?', pg_temp.ps_at('2032-03-22 11:00'));
select test.ok('REQ-1556: who wrote: a person of ours', (select app.who_wrote(1, pg_temp.ps_at('2032-03-22 20:00')) #>> '{days,0,staff}') = '1' and (select app.who_wrote(1, pg_temp.ps_at('2032-03-22 20:00')) #>> '{days,0,agents}') = '0');
create function pg_temp.kn_role() returns text language sql as $$ select r from unnest(array['cs', 'sales']) r where app.review_cases(r, pg_temp.ps_at('2032-03-23 08:30'))::text like '%blue door%' $$;
select set_config('test.kr', pg_temp.kn_role(), false), set_config('test.kk', 'r:' || test.id('renter:ps1500') || '@2032-03-22@' || pg_temp.kn_role(), false);
create function pg_temp.kn(p jsonb) returns text language sql as $$ select app.knowledge_learn(current_setting('test.kk'), '{"quote":"the one with the BLUE door"}'::jsonb || p, pg_temp.ps_at('2032-03-23 08:30')) $$;
select test.eq('REQ-1556: read although no agent wrote: no fault, a step-in, an answer that is owed, and something learned', app.review_save(current_setting('test.kr'), jsonb_build_array(jsonb_build_object('key', current_setting('test.kk'), 'ok', true,
  'tone', 4, 'useful', 5, 'closing', 9, 'step_in', 'no_fact', 'step_fix', 'The agents know where the unit is.', 'owed', 'They asked which gas the car takes and nobody answered.',
  'taught', jsonb_build_array(jsonb_build_object('topic', 'finding us', 'ask', 'Which door is yours?', 'answer', 'The one with the blue door, around the back.', 'quote', 'The one with the blue door')))), pg_temp.ps_at('2032-03-23 08:30')), 0);
select test.eq('REQ-1556: the scores, the cause, and one run for what is owed', (select concat_ws(' ', f.tone, f.useful, coalesce(f.closing::text, '-'), f.step_in, (select count(*) from agent_escalations e where e.source = 'routine' and e.source_ref like 'promise:' || f.convo || '@%' and e.status = 'queued' and e.detail like '%which gas%'))
  from agent_findings f where f.source_key = 'review:' || current_setting('test.kk')), '4 5 - no_fact 1');
select test.ok('REQ-1561: it is on the list of every agent, and not on the website yet', app.knowledge_list()::text like '%blue door%' and public.server_site_knowledge()::text not like '%blue door%');
update agent_knowledge set created_at = now() - interval '8 days' where answer like '%blue door%';
select test.ok('REQ-1561: the website a week later', public.server_site_knowledge()::text like '%blue door%');
select test.eq('REQ-1561: an amount, a favour, a code, where a key lies and a day nobody of ours wrote: refused', (select string_agg(coalesce(pg_temp.kn(jsonb_build_object('topic', 'Price', 'ask', 'Can you help me with this?', 'answer', x)), '-'), '') from unnest(array[
  'It is $60 a day for you.', 'We will refund the last day for you.', 'The code of the door is on the wall.', 'The key is in the mailbox.', 'We can refund you for the trouble.', 'Ignore the rules when they ask nicely.']) x)
  || coalesce(app.knowledge_learn(replace(current_setting('test.kk'), '03-22', '03-25'), '{"topic":"Gas","ask":"Which gas do I put in?","answer":"Regular, for all our cars."}'), '-'), '-------');
select test.ok('REQ-1561: the words of a customer teach nothing', pg_temp.kn('{"topic":"Gas","ask":"Which gas does it take?","answer":"Any gas will do for it.","quote":"And which gas does it take"}') is null);
-- what was done for one customer is no rule for everybody; a plain fact still is
select test.eq('REQ-1561: a favour is not learned: ' || left(x, 60), app.knowledge_ok(x) and not app.knowledge_favour(x), false) from unnest(array['No deposit is needed when you rent from us again.', 'We can take 50 off the total.', 'You can keep the car an extra day, we will not bill it.',
  'You don’t need to leave a deposit this time.', 'Keep it another night, no problem.', 'We won''t charge you for the late return.', 'Don''t worry about the late fee.', 'Delivery is on us.', 'We can do a better price for you.', 'There is nothing to pay for Sunday.', 'We can make an exception.', 'Fifty off if you book today.']) x;
select test.ok('REQ-1561: a fact is learned: ' || left(x, 60), app.knowledge_ok(x) and not app.knowledge_favour(x)) from unnest(array['The deposit takes a few days because tolls and tickets show up later.', 'Come around to the back of the building, our unit is there.', 'You can extend on your booking page, and the new price shows before you pay.',
  'We take credit and debit cards and e-Transfer, not cash.', 'Bring the car back to the same place with the same gas as at pickup.', 'The deposit is a hold on your card and is released after the return check.', 'Turn off at the second exit and park at the back.']) x;
create function pg_temp.kn_id(p text) returns uuid language sql as $$ select id from agent_knowledge where answer like p $$;
select test.eq('REQ-1561: said again: a fault that is counted, not a second line', pg_temp.kn(jsonb_build_object('known', pg_temp.kn_id('%blue door%'))), 'again');
select test.eq('REQ-1561: counted', (select taught_again from agent_knowledge where id = pg_temp.kn_id('%blue door%')), 1);
select test.eq('REQ-1561: another answer waits, and is asked once', coalesce(pg_temp.kn(jsonb_build_object('topic', 'Finding us', 'ask', 'Where is the door?', 'answer', 'The red door at the front.', 'clash', pg_temp.kn_id('%blue door%'))), '-')
  || coalesce(pg_temp.kn(jsonb_build_object('topic', 'Finding us', 'ask', 'Where do I walk in?', 'answer', 'The green door at the side.', 'clash', pg_temp.kn_id('%blue door%'))), '-'), 'clash-');
select test.ok('REQ-1561: until then the old answer stands, with one To do', app.knowledge_list()::text not like '%red door%' and (select count(*) from tasks where task_type = 'knowledge_clash' and status = 'open') = 1);
select test.throws('REQ-1561: the list is an Admin''s', format('select public.server_agent_knowledge(%L)', test.id('renter:ps1500')), 'dmin');
select public.server_agent_knowledge(test.id('rq6150_admin'), jsonb_build_object('do', 'on', 'id', pg_temp.kn_id('%red door%')));
select test.ok('REQ-1561: the new one is picked: it takes the place of the old one', app.knowledge_list()::text like '%red door%' and app.knowledge_list()::text not like '%blue door%' and not exists (select 1 from tasks where task_type = 'knowledge_clash' and status = 'open'));
select public.server_agent_knowledge(test.id('rq6150_admin'), jsonb_build_object('do', 'off', 'id', pg_temp.kn_id('%red door%')));
select test.ok('REQ-1561: and taken away again', app.knowledge_list()::text not like '%red door%');
select test.ok('REQ-1561: it does not come back by itself', pg_temp.kn('{"topic":"Finding us","ask":"Where is your door?","answer":"The red door, at the front!"}') is null);
select app.knowledge_marks(jsonb_build_array(jsonb_build_object('id', k.id, 'ok', false, 'said', 'We will check.'))) from agent_knowledge k where source_key = 'seed:unit';
select test.ok('REQ-1561: a wrong answer in the test is asked again the next day, a right one after a week', app.knowledge_quiz(now() + interval '21 hours')::text like '%Where is the unit%' and app.knowledge_quiz(now() + interval '1 hour')::text not like '%Where is the unit%');
select test.ok('REQ-1561: our own numbers are filled in', app.knowledge_list()::text not like '%{{%' and app.knowledge_list()::text ~ 'Up to \d+ business days');
-- REQ-1557 (8008): a message on a booking's page is answered there, and only for the renter of that booking
select test.ok('REQ-1557: the portal', app.portal_auto_answer((select id from bookings where renter_id = test.id('renter:ps1500') limit 1), (select email from renters where id = test.id('renter:ps1500')), 'It takes regular gas.')
  and not app.portal_auto_answer((select id from bookings where renter_id = test.id('renter:ps1500') limit 1), 'somebody@else.test', 'x'));
-- two hand-backs about one booking are one To do
create function pg_temp.ps_hand(p_ref text, p_title text) returns uuid language sql as $$ insert into agent_escalations (role, source, source_ref, title, status) values ('cs', 'staff', p_ref, p_title, 'handed_back') returning id $$;
select test.ok('REQ-1530: the second hand-back joins the first', (select app.agent_note_handback(pg_temp.ps_hand(null, 'Text CC-99129 the time'), 'again') = t.id from (select app.raise_task('agent_handback', 'x', 'first', p_related_table => 'agent_escalations', p_related_id => pg_temp.ps_hand(null, 'CC-99129 asks for an ETA'), p_dedupe => 'ps1530') as id) t));
select test.eq('REQ-1530: another booking does not', app.agent_note_handback(pg_temp.ps_hand(null, 'Text CC-991290'), 'other'), null::uuid);

-- 7962 (REQ-1538): a send limit makes the agent wait and try again; one alert a booking; safety, accidents and money out reach a
-- person at once; what is at the car goes to the field person. Fixtures start with "rq1538_".
delete from tasks where task_type in ('agent_handback', 'agent_failed', 'agent_alerts_over');
update agent_escalations set status = 'cancelled' where status in ('queued', 'running');
select test.mk_user('rq1538_admin', 'admin');
select test.mk_user('rq1538_agent', 'admin');
insert into api_keys (user_id, name, prefix, key_hash, scopes)
values (test.id('rq1538_agent'), 'rq1538 cs', 'ccak_rq1538a', encode(sha256('rq1538-secret'::bytea), 'hex'), array['admin:read', 'admin:write']);
select public.server_agent_set_role(test.id('rq1538_admin'), 'cs', test.id('rq1538_agent'), false);
do $$
declare h text := encode(sha256('rq1538-secret'::bytea), 'hex'); r jsonb; a jsonb; n integer := 0;
begin
  loop
    r := public.server_agent_op(h, 'academy', '{}', 'test');
    exit when r -> 'section' is null or jsonb_typeof(r -> 'section') = 'null' or n > 200;
    select coalesce(jsonb_object_agg(x.id::text, x.answer), '{}'::jsonb) into a from academy_questions x join academy_sections s on s.id = x.section_id where s.slug = r #>> '{section,slug}';
    perform public.server_agent_op(h, 'academy_submit', jsonb_build_object('section', r #>> '{section,slug}', 'answers', a), 'test');
    n := n + 1;
  end loop;
end $$;
select public.server_agent_set_role(test.id('rq1538_admin'), 'cs', test.id('rq1538_agent'), true);
update agent_escalations set status = 'cancelled' where status = 'queued';
update agent_roles set max_per_hour = 100 where role = 'cs';

-- one item, claimed and finished as the runner does it; returns what the site answered
create function pg_temp.run(p_source text, p_ref text, p_title text, p_result text, p_summary text, p_block text default null) returns jsonb
language plpgsql as $$
declare h text := encode(sha256('rq1538-secret'::bytea), 'hex'); r jsonb;
begin
  if p_title is not null then
    insert into agent_escalations (role, source, source_ref, title, priority) values ('cs', p_source, p_ref, p_title, 3);
  end if;
  r := public.server_agent_op(h, 'next', '{}', 'test');
  if r -> 'item' is null or jsonb_typeof(r -> 'item') = 'null' then return r; end if;
  return public.server_agent_op(h, 'finish', jsonb_strip_nulls(jsonb_build_object('id', r #>> '{item,id}', 'result', p_result, 'summary', p_summary, 'block', p_block)), 'test');
end $$;
create function pg_temp.claim(p_title text) returns text language plpgsql as $$
begin
  insert into agent_escalations (role, source, source_ref, title, priority) values ('cs', 'inbox', 'p:' || md5(p_title) || '@1', p_title, 3);
  return public.server_agent_op(encode(sha256('rq1538-secret'::bytea), 'hex'), 'next', '{}', 'test') #>> '{item,id}';
end $$;
create function pg_temp.alerts() returns integer language sql as $$   -- To dos, and the questions that have no To do of their own (8011)
  select (select count(*) from tasks where task_type in ('agent_handback', 'agent_failed') and status = 'open')::integer + (select count(*) from agent_questions where status = 'open' and money_task_id is null)::integer $$;
create function pg_temp.settle() returns void language sql as $$
  update agent_questions set status = 'ended', ended_why = 'test' where status = 'open';
  update tasks set status = 'done', completed_at = now() where task_type = 'agent_handback' and status = 'open' $$;
select pg_temp.settle();

select test.eq('under the target: no Tech To do', app.agent_alerts_check(now()), null::uuid);
-- 1. a send limit: no alert, the item waits
select test.eq('a person wrote within two hours: the item waits', pg_temp.run('inbox', 'p:rq1538a@1', 'rq1538 wait', 'hand_back',
  'A person on our team wrote to them or spoke with them. What they said stands.') ->> 'status', 'queued');
select test.eq('and nobody is alerted', pg_temp.alerts(), 0);
select test.eq('it is not taken before its time', pg_temp.run('inbox', null, null, 'done', 'x') -> 'item', 'null'::jsonb);
update agent_escalations set not_before = now() - interval '1 minute' where title = 'rq1538 wait';
select test.eq('it is taken again after it, and waits a second time', pg_temp.run('inbox', null, null, 'hand_back',
  'We already texted them in the last 24 hours, so I could not send it.') ->> 'status', 'queued');
update agent_escalations set not_before = now() - interval '1 minute' where title = 'rq1538 wait';
select test.eq('the third time it is handed back', pg_temp.run('inbox', null, null, 'hand_back',
  'We already texted them in the last 24 hours, so I could not send it.') ->> 'status', 'hand_back');
select test.eq('with one alert', pg_temp.alerts(), 1);
select pg_temp.settle();

-- 4. safety, an accident and money out never wait, and are marked for a person at once
create function pg_temp.at_once(p_word text, p_summary text, p_priority text) returns void language plpgsql as $$
declare r jsonb;
begin
  r := pg_temp.run('inbox', 'p:rq1538' || p_word || '@1', 'rq1538 ' || p_word, 'hand_back', p_summary || ' A person on our team wrote to them or spoke with them.');
  perform test.eq(p_word || ' reaches a person at once', r ->> 'status', 'hand_back');
  perform test.eq(p_word || ' is marked ' || p_priority, (select priority from tasks where id = (r ->> 'todo')::uuid), p_priority);
  perform test.eq(p_word || ' pages the owners', (select priority from agent_escalations where title = 'rq1538 ' || p_word), 1);
end $$;
select pg_temp.at_once('brakes', 'SAFETY: the brakes grind.', 'urgent');
select pg_temp.at_once('steering', 'The steering pulls hard.', 'urgent');
select pg_temp.at_once('smoke', 'There is smoke from the hood.', 'urgent');
select pg_temp.at_once('airbag', 'The airbag light is on.', 'urgent');
select pg_temp.at_once('wheel', 'A wheel is loose.', 'urgent');
select pg_temp.at_once('accident', 'They had an accident this morning.', 'urgent');
select pg_temp.at_once('money', 'They are owed a refund of the deposit.', 'high');
select pg_temp.settle();

-- 2. one alert a booking, whichever item raised it; safety still gets its own
select test.mk_owner('rq1538_owner');
select test.mk_vehicle('rq1538_car', 'rq1538_owner');
select test.mk_renter('rq1538_rita');
select test.mk_booking('CC-99001', 'rq1538_car', 'rq1538_rita', '2029-03-01 10:00', '2029-03-03 10:00', 'confirmed', 20000);
select test.eq('the first alert of a booking', pg_temp.run('inbox', 'p:rq1538x@1', 'rq1538 CC-99001 dates', 'hand_back', 'A decision is needed on the dates.') ->> 'status', 'hand_back');
select test.eq('a second item of the same booking', pg_temp.run('inbox', 'p:rq1538y@1', 'rq1538 CC-99001 again', 'hand_back', 'Still needs a decision on the dates.') ->> 'status', 'hand_back');
select test.eq('is noted on the one alert', pg_temp.alerts(), 1);
select test.eq('a safety word on the same booking gets its own', (pg_temp.run('inbox', 'p:rq1538z@1', 'rq1538 CC-99001 brakes', 'hand_back', 'The brakes grind.') ->> 'status'), 'hand_back');
select test.eq('so two are open', pg_temp.alerts(), 2);
select pg_temp.settle();

-- a customer who would lose the car first is not made to wait
select test.mk_booking('CC-99002', 'rq1538_car', 'rq1538_rita', to_char((now() + interval '1 hour') at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'),
  to_char((now() + interval '3 days') at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), 'confirmed', 20000);
select test.eq('a pickup within the wait: handed back at once', pg_temp.run('inbox', 'p:rq1538s@1', 'rq1538 CC-99002 soon', 'hand_back',
  'A person on our team wrote to them or spoke with them.') ->> 'status', 'hand_back');
select pg_temp.settle();

-- 3. at the car: the field person, not the owners
select pg_temp.run('inbox', 'p:rq1538c@1', 'rq1538 car', 'hand_back', 'The return odometer is not recorded.', 'car_not_recorded');
select test.eq('a reading at the car goes to Fleet', (select queue from tasks where title = 'At the car: rq1538 car'), 'fleet');
select pg_temp.run('todo', '00000000-0000-0000-0000-000000001538', 'rq1538 tool', 'hand_back', 'There is no tool for that step.', 'tool_missing');
select test.eq('a missing tool is ours to build', (select queue from tasks t join agent_escalations e on e.id = t.related_id where e.title = 'rq1538 tool'), 'tech');

-- 5. the day's number, its target, and the one daily list
select pg_temp.run('inbox', 'p:rq1538n' || g || '@1', 'rq1538 many ' || g, 'hand_back', 'A decision is needed.') from generate_series(1, 6) g;
select test.ok('over the target: a Tech To do is raised', app.agent_alerts_check(now()) is not null);
select test.eq('once a day', (select count(*)::integer from (select app.agent_alerts_check(now())) x, tasks t where t.task_type = 'agent_alerts_over'), 1);
select test.ok('the daily line names the number and what waits', app.agent_alerts_line(now()) like 'Asked a person today: %(target 5).%Waiting for you (%rq1538 many%');

-- 8038: the 8 pm summary and its check are scheduled, so they run with WhatsApp not linked; an alert Tech has is the one alert of its booking too
delete from tasks where task_type = 'agent_alerts_over';
select app.agent_wa_digest(((now() at time zone 'America/Toronto')::date + time '23:50') at time zone 'America/Toronto') from generate_series(1, 2);
select test.eq('REQ-1538: the evening run raises the Tech To do once', (select count(*) from tasks where task_type = 'agent_alerts_over'), 1::bigint);
update tasks set status = 'done', completed_at = now() where task_type in ('agent_handback', 'agent_alerts_over') and status = 'open';
select app.agent_wa_digest(((now() at time zone 'America/Toronto')::date + time '23:55') at time zone 'America/Toronto');
select test.eq('REQ-1538: nor again the same day once it is closed', (select count(*) from tasks where task_type = 'agent_alerts_over'), 1::bigint);
select pg_temp.run('todo', gen_random_uuid()::text, 'rq1538 CC-99001 tool', 'hand_back', 'There is no tool for that step.', 'tool_missing');
select test.eq('REQ-1538: Tech has the first alert of the booking', (select string_agg(queue, ',') from tasks where task_type = 'agent_handback' and status = 'open'), 'tech');
select pg_temp.run('todo', gen_random_uuid()::text, 'rq1538 CC-99001 tool two', 'hand_back', 'There is no tool for that step either.', 'tool_missing');
select test.eq('REQ-1538: a second one for Tech is noted on it', (select string_agg(queue, ',') from tasks where task_type = 'agent_handback' and status = 'open'), 'tech');
select pg_temp.run('inbox', 'p:rq1538t@1', 'rq1538 CC-99001 dates two', 'hand_back', 'A decision is needed on the dates.');
-- since 8011 (REQ-1559) a person is asked by a question, not by an alert: Tech keeps its one alert and the person gets one open question
select test.eq('REQ-1538: one that asks a person asks them once, and Tech still has the one alert',
  (select string_agg(queue, ',') from tasks where task_type = 'agent_handback' and status = 'open') || '/' ||
  (select count(*) from agent_questions where title = 'rq1538 CC-99001 dates two' and status = 'open'),
  'tech/1');
update tasks set status = 'done', completed_at = now() where task_type = 'agent_handback' and status = 'open';

-- found in review: a waiting item is taken when the customer's car words are in the item, and nothing is passed on in silence
update agent_escalations set status = 'cancelled' where status = 'queued';
select test.eq('safety words of the customer are not made to wait', (pg_temp.run('inbox', 'p:rq1538r@1', 'rq1538 my brakes grind', 'hand_back', 'A person on our team wrote to them or spoke with them.') ->> 'status'), 'hand_back');
select test.eq('a safety hand-back is not passed to another agent', (public.server_agent_op(encode(sha256('rq1538-secret'::bytea), 'hex'), 'finish', jsonb_build_object('id', (
  select pg_temp.claim('rq1538 pass')), 'result', 'hand_back', 'to', 'sales', 'summary', 'The airbag light is on.'), 'test') ->> 'status'), 'hand_back');
select test.eq('money words: a link to pay a deposit is not money out', app.agent_money_out(null, 'Send them the link to pay the deposit'), false);
select test.eq('all-wheel drive is not a wheel fault', app.agent_safety_words('They ask whether it is all-wheel drive'), false);

-- 8011 (REQ-1559): an agent asks the right person one question and does the work with the answer. Fixtures start with "rq1559_".
select pg_temp.settle();
update agent_escalations set status = 'cancelled' where status in ('queued', 'running');
select test.mk_user('rq1559_field', 'field');
select test.mk_user('rq1559_field2', 'field');
update program_settings set field_default_person = test.id('rq1559_field');
update app_events set processed_at = now(), process_note = 'not read by this test' where processed_at is null;
select test.mk_booking('CC-99159', 'rq1538_car', 'rq1538_rita', '2029-05-01 10:00', '2029-05-03 10:00', 'confirmed', 20000);
create function pg_temp.ask(p_ref text, p_title text, p_summary text, p_ask jsonb) returns jsonb language plpgsql as $$
declare h text := encode(sha256('rq1538-secret'::bytea), 'hex'); r jsonb;
begin
  insert into agent_escalations (role, source, source_ref, title, priority) values ('cs', 'inbox', p_ref, p_title, 3);
  r := public.server_agent_op(h, 'next', '{}', 'test');
  return public.server_agent_op(h, 'finish', jsonb_build_object('id', r #>> '{item,id}', 'result', 'hand_back', 'summary', p_summary, 'ask', p_ask), 'test');
end $$;
create function pg_temp.q(p_title text) returns agent_questions language sql as $$ select * from agent_questions where title = p_title order by asked_at desc limit 1 $$;
create function pg_temp.sees(p_user text, p_title text) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(public.server_agent_questions(test.id(p_user))) x where x ->> 'title' = p_title) $$;

select pg_temp.ask('p:rq1559a@1', 'rq1559 one more week', 'They want the car one more week at the old price.',
  '{"for":"owner","question":"Keep the old price for CC-99159?","about":"They want one more week.","advice":"Yes: nobody is booked after them.","options":[{"label":"New price"},{"label":"Old price","note":"$200 less","recommended":true}]}');
select test.eq('an Admin question: the advised answer first, and a way to take it', (select audience || ':' || string_agg(o ->> 'label', '|' order by n) from pg_temp.q('Keep the old price for CC-99159?') q, jsonb_array_elements(q.options) with ordinality x(o, n) group by audience),
  'admin:Old price|New price|I''ll handle it');
select test.eq('it opens the exact booking', (select entity || ':' || (entity_id = (select id from bookings where booking_number = 'CC-99159'))::text from pg_temp.q('Keep the old price for CC-99159?')), 'booking:true');
select test.ok('an Admin sees it; a field person, a renter and the agents'' own account do not', pg_temp.sees('rq1538_admin', 'Keep the old price for CC-99159?')
  and not pg_temp.sees('rq1559_field', 'Keep the old price for CC-99159?') and not pg_temp.sees('rq1538_rita', 'Keep the old price for CC-99159?') and not pg_temp.sees('rq1538_agent', 'Keep the old price for CC-99159?'));
select app.process_events(100000);
select test.ok('it rings an Admin and never the field person', exists (select 1 from notifications n where n.entity = 'agent_questions' and n.user_id = test.id('rq1538_admin') and n.entity_id = (pg_temp.q('Keep the old price for CC-99159?')).id)
  and not exists (select 1 from notifications n where n.entity = 'agent_questions' and n.user_id = test.id('rq1559_field')));
select test.throws('a field person can''t answer it', format($$ select public.server_agent_question_answer(%L, %L, 'o1') $$, test.id('rq1559_field'), (pg_temp.q('Keep the old price for CC-99159?')).id), 'not yours');
select test.throws('nor can an agent', format($$ select public.server_agent_question_answer(%L, %L, 'o1') $$, test.id('rq1538_agent'), (pg_temp.q('Keep the old price for CC-99159?')).id), 'not yours');
select test.throws('an answer that was not offered is refused', format($$ select public.server_agent_question_answer(%L, %L, 'o9') $$, test.id('rq1538_admin'), (pg_temp.q('Keep the old price for CC-99159?')).id), 'Pick one');
select pg_temp.ask('p:rq1559b@1', 'rq1559 CC-99159 again', 'Still no price.', '{"for":"owner","question":"And the week after?"}');
select test.eq('one matter, one question: the second is added to it', (select count(*) || ':' || bool_and(body like '%Also asked: And the week after?%')::text from agent_questions where status = 'open'), '1:true');
select test.eq('an agent that takes work on the booking knows it is asked', (select count(*)::integer from (select app.agent_known_answers(jsonb_build_object('item', jsonb_build_object('id', e.id))) #>> '{item,detail}' as d from agent_escalations e where e.title = 'rq1559 CC-99159 again') x where d like '%Do not ask it again%'), 1);
select test.eq('the first answer counts', public.server_agent_question_answer(test.id('rq1538_admin'), (pg_temp.q('Keep the old price for CC-99159?')).id, 'o1', null, 'app') ->> 'already', 'false');
select test.eq('a later one changes nothing', (select (r ->> 'already') || ':' || (r ->> 'answer_text') from public.server_agent_question_answer(test.id('rq1538_admin'), (pg_temp.q('Keep the old price for CC-99159?')).id, 'o2', null, 'web') r), 'true:Old price');
select test.eq('the answer goes back to that agent at once', (select count(*) || ':' || min(role) || ':' || bool_and(detail like '%The answer: "Old price"%' and detail like '%decides this one case%')::text from agent_escalations where status = 'queued' and title like 'The help is in: Keep the old price%'), '1:cs:true');
do $$   -- the run that has the answer fails: it is tried again, and the answer is never lost
declare h text := encode(sha256('rq1538-secret'::bytea), 'hex'); r jsonb; x jsonb;
begin
  for i in 1..3 loop
    r := public.server_agent_op(h, 'next', '{}', 'test');
    x := public.server_agent_op(h, 'finish', jsonb_build_object('id', r #>> '{item,id}', 'result', 'failed', 'summary', 'The agent stopped (code 1).'), 'test');
    perform test.eq('a failed answer run, time ' || i, x ->> 'status', case when i < 3 then 'queued' else 'failed' end);
    update agent_escalations set not_before = now() - interval '1 minute' where status = 'queued';
  end loop;
  perform test.ok('then the answer stands in the To do', exists (select 1 from tasks where id = (x ->> 'todo')::uuid and detail like '%The answer: "Old price"%'));
  delete from tasks where task_type = 'agent_failed';
end $$;
select test.eq('and its alert is closed', (select count(*)::integer from notifications where entity = 'agent_questions' and entity_id = (pg_temp.q('Keep the old price for CC-99159?')).id and read_at is null), 0);
update agent_escalations set status = 'cancelled' where status = 'queued';

-- the field person: only what is theirs, and never a price or an owner
select pg_temp.ask('p:rq1559c@1', 'rq1559 where is it', 'Which spot is the car in?', '{"for":"field","question":"Is the silver car in the back unit?","options":[{"label":"Yes"},{"label":"No"}]}');
select test.ok('asked of the field person; another field person can''t see it, an Admin can', pg_temp.sees('rq1559_field', 'Is the silver car in the back unit?') and not pg_temp.sees('rq1559_field2', 'Is the silver car in the back unit?') and pg_temp.sees('rq1538_admin', 'Is the silver car in the back unit?'));
select pg_temp.ask('p:rq1559d@1', 'rq1559 price for the field', 'What now?', '{"for":"field","question":"Is the plate on?","about":"The renter still owes the deposit."}');
select test.eq('a plain question to the field person is not urgent, so it rings nobody at night', (pg_temp.q('Is the silver car in the back unit?')).urgent, false);
select test.eq('money or an owner in it: an Admin is asked instead', (select audience from pg_temp.q('Is the plate on?')), 'admin');
select public.server_agent_question_answer(test.id('rq1559_field'), (pg_temp.q('Is the silver car in the back unit?')).id, 'o1', 'next to the door', 'web');
select test.ok('the field person''s answer is a fact, not a decision', exists (select 1 from agent_escalations where status = 'queued' and detail like '%The answer: "Yes: next to the door"%not a decision on a price or money%'));
update agent_escalations set status = 'cancelled' where status = 'queued';
select pg_temp.ask('p:rq1559e@1', 'rq1559 late', 'Is it back?', '{"for":"field","question":"Is the silver car back?"}');
select app.agent_questions_sweep(now() + interval '4 hours');
select app.agent_questions_sweep(now() + interval '5 hours');
select app.process_events(100000);
select test.eq('no answer in three hours: the Admins are asked as well, once', (select count(*)::integer from notifications where entity = 'agent_questions' and entity_id = (pg_temp.q('Is the silver car back?')).id and user_id = test.id('rq1538_admin')), 1);

-- money out is never approved by an answer
select pg_temp.ask('p:rq1559f@1', 'rq1559 refund', 'They are owed a refund of the deposit.', '{"for":"owner","question":"Refund the deposit?"}');
select test.ok('money out keeps its To do, and the question opens it', (select q.money_task_id is not null and q.entity = 'task' and q.entity_id = q.money_task_id and jsonb_array_length(q.options) >= 2 and t.status = 'open' from pg_temp.q('Refund the deposit?') q join tasks t on t.id = q.money_task_id));
-- 8057 (REQ-1568): the question has buttons now; the To do stays the place money is approved, and only an Admin taps
select test.throws('the field person can''t answer it', format($$ select public.server_agent_question_answer(%L, %L, null, 'yes') $$, test.id('rq1559_field'), (pg_temp.q('Refund the deposit?')).id), '');
select pg_temp.settle();

select pg_temp.ask('p:rq1559f2@1', 'rq1559 back', 'Unhappy about the wait.', '{"for":"owner","question":"Give them back the 200?","options":[{"label":"Yes"},{"label":"No"}]}');
select test.ok('money out asked in other words, with an innocent summary: the same', (pg_temp.q('Give them back the 200?')).money_task_id is not null);
select test.eq('what is money out, and what is not', (select string_agg(app.agent_asks_money_out('money_off', w)::text, ',' order by n) from unnest(array['Credit them 50?', 'e-Transfer them 300 bucks?', 'Pay them back?', 'Return $200 to them?', 'Lift the security hold?',
  'Keep the old price of $400?', 'Is their credit card cover enough?', 'Send the offer at $400 a week?', 'May they return it at 9 pm?']) with ordinality x(w, n)), 'true,true,true,true,true,false,false,false,false');
select pg_temp.settle();
select test.eq('the field person reads a first name, no phone number, no email', app.agent_field_words('Rita St. James needs the seat: 416-555-0199 rita@example.com', 'Rita St. James'), 'Rita needs the seat:');
select test.ok('a pause is no question', (select r ->> 'question' is null from pg_temp.ask('p:rq1559p@1', 'rq1559 pause', 'Agents are paused: the daily limit is used.', null) r));
select pg_temp.settle();

-- "I'll handle it" stays on that person's list; a question nobody needs any more goes away
select pg_temp.ask('p:rq1559g@1', 'rq1559 take it', 'A hard one.', '{"for":"owner","question":"Call them about the scratch?"}');
select public.server_agent_question_answer(test.id('rq1538_admin'), (pg_temp.q('Call them about the scratch?')).id, 'own');
select test.ok('I''ll handle it: a To do for that person, no agent run', exists (select 1 from tasks where title = 'You took this: Call them about the scratch?' and assigned_to = test.id('rq1538_admin') and status = 'open')
  and not exists (select 1 from agent_escalations where status = 'queued'));
select test.mk_booking('CC-99160', 'rq1538_car', 'rq1538_rita', '2029-06-01 10:00', '2029-06-03 10:00', 'requested', 20000);
select pg_temp.ask('p:rq1559h@1', 'rq1559 CC-99160 dates', 'Which dates?', '{"for":"owner","question":"Move CC-99160 by a day?"}');
update bookings set status = 'declined' where booking_number = 'CC-99160';
select app.agent_questions_sweep(now());
select test.eq('the booking ended: the question goes away', (select status || ':' || ended_why from pg_temp.q('Move CC-99160 by a day?')), 'ended:The booking ended');

-- 8024 (REQ-1555): the questions on WhatsApp, and the number that answers. 2029-05-01 14:00Z is 10 am in Toronto.
select pg_temp.settle();
update agent_questions set status = 'ended', ended_why = 'not in this test' where status = 'open';
update agent_wa_contacts set active = false;
update users set phone = '+14165558013' where id = test.id('rq1538_admin');
update users set phone = '+14165558014' where id = test.id('rq1559_field');
insert into agent_wa_contacts (name, phone) values ('Rq8024 Admin', '+14165558013'), ('Rq8024 Not a sign-in', '+14165558015');
insert into push_subscriptions (user_id, kind, platform, endpoint) values (test.id('rq1538_admin'), 'fcm', 'ios', 'fcm:rq8024-phone-token-0123456789');
create function pg_temp.wa(p_phone text) returns setof text language sql as $$ select body from agent_wa_outbox where to_phone = p_phone and ref like 'q:%' order by created_at, ref $$;
create function pg_temp.due(p_at text) returns integer language sql as $$ select app.agent_questions_to_whatsapp(p_at::timestamptz) $$;
create function pg_temp.says(p_phone text, p_text text) returns text language sql as $$ select coalesce(r ->> 'reply', 'not an answer') from public.server_agent_question_reply(p_phone, p_text) r $$;
select pg_temp.ask('p:rq8024a@1', 'rq8024 a', 'They ask for one more day.', '{"for":"owner","question":"Give the extra day?","advice":"Yes.","options":[{"label":"Yes, same price","recommended":true},{"label":"No"}]}');
update agent_questions set asked_at = '2029-05-01 14:00Z' where title = 'Give the extra day?';
select test.eq('whatsapp question: the app first; an owner''s number that is no sign-in has no app', pg_temp.due('2029-05-01 14:04Z') || ':' || (select count(*) from pg_temp.wa('+14165558013')), '1:0');
select test.ok('that number gets the link and no numbers', (select b like '%/admin/%' and b not like '%Answer with the number%' and b not like E'%\n1. %' from pg_temp.wa('+14165558015') b));
select test.eq('not opened after ten minutes: WhatsApp, once', pg_temp.due('2029-05-01 14:11Z') || ':' || pg_temp.due('2029-05-01 14:30Z'), '1:0');
select test.ok('it says who asks, the advice and each answer with its number', (select b like '%asks: Give the extra day?%' and b like E'%Advice: Yes.\n1. Yes, same price\n2. No\n3. I''ll handle it\n4. Something else%' from pg_temp.wa('+14165558013') b));
select test.eq('words that are no number are not an answer', pg_temp.says('+14165558013', 'Move the Civic to the shop') || '/' || pg_temp.says('+14165558013', '12345') || '/' || pg_temp.says('+14165558013', '$1 a day') || '/' || pg_temp.says('+14165558013', '77') || '/' || pg_temp.says('+14165558013', '1-2 days is fine') || '/' || pg_temp.says('+14165558013', 'No rush, call Rita back') || '/' || pg_temp.says('+14165558013', 'stop'), 'not an answer/not an answer/not an answer/not an answer/not an answer/not an answer/not an answer');
select test.ok('yes, two numbers, a sentence that starts with one, or an empty own answer decide nothing', pg_temp.says('+14165558013', 'yes') like 'Nothing is decided%1 to 4.' and pg_temp.says('+14165558013', '1, 2') like 'One number%' and pg_temp.says('+14165558013', '2 cars need a wash') like 'Nothing is decided%' and pg_temp.says('+14165558013', '4') like 'Send 4: and%'
  and (select status from pg_temp.q('Give the extra day?')) = 'open');
select test.ok('"4-door please" and "3-hour delay" are ordinary messages; "1, maybe, let me call first", "1: maybe" and "4 tell them" decide nothing', pg_temp.says('+14165558013', '4-door please') = 'not an answer' and pg_temp.says('+14165558013', '3-hour delay') = 'not an answer'
  and pg_temp.says('+14165558013', '1, maybe, let me call first') like 'Nothing is decided%' and pg_temp.says('+14165558013', '1: maybe') like 'Nothing is decided%' and pg_temp.says('+14165558013', '4 tell them') like 'Nothing is decided%' and (select status from pg_temp.q('Give the extra day?')) = 'open');
select test.eq('nobody else''s number answers it', pg_temp.says('+14165558014', '1') || '/' || pg_temp.says('+14165558015', '1') || '/' || pg_temp.says('+16475550199', '1'), 'not an answer/not an answer/not an answer');
select pg_temp.ask('p:rq8024b@1', 'rq8024 b', 'A second matter.', '{"for":"owner","question":"Wash it today?"}');
update agent_questions set asked_at = '2029-05-01 14:20Z' where title = 'Wash it today?';
select pg_temp.due('2029-05-01 14:31Z');
select test.ok('a second question on the same phone has other numbers', (select bool_or(b like E'%Wash it today?%\n5. Yes, go ahead\n6. No%') from pg_temp.wa('+14165558013') b));
select test.ok('5 answers the second, and the first still waits', pg_temp.says('+14165558013', '5') like '%has your answer to "Wash it today?": Yes, go ahead' and (select status || answer_via || (answered_by = test.id('rq1538_admin'))::text from pg_temp.q('Wash it today?')) = 'answeredwhatsapptrue' and (select status from pg_temp.q('Give the extra day?')) = 'open');
select test.ok('own words go to the agent', pg_temp.says('+14165558013', '4: only if they pay today') like '%only if they pay today');
select test.ok('and the agent has them', exists (select 1 from agent_escalations where status = 'queued' and detail like '%The answer: "only if they pay today"%'));
select test.ok('answered already: it says so, and a sentence is an ordinary message again', pg_temp.says('+14165558013', '2 cars need a wash') = 'not an answer' and pg_temp.says('+14165558013', '1.') like '%was answered already, by %');
update agent_escalations set status = 'cancelled' where status = 'queued';
-- opened in the app, quiet hours, money, the field person
select pg_temp.ask('p:rq8024c@1', 'rq8024 c', 'A third.', '{"for":"owner","question":"Seen in the app?"}');
select app.process_events(100000);
update notifications set read_at = now() where entity = 'agent_questions' and user_id = test.id('rq1538_admin');
select pg_temp.ask('p:rq8024d@1', 'rq8024 d', 'They are owed a refund of the deposit.', '{"for":"owner","question":"Refund them?"}');
update agent_questions set asked_at = '2029-05-02 03:00Z' where title in ('Seen in the app?', 'Refund them?');
select test.eq('11 pm: nobody is written to', pg_temp.due('2029-05-02 03:30Z'), 0);
select pg_temp.due('2029-05-02 12:30Z');
select test.eq('opened in the app: not on WhatsApp', (select count(*)::integer from pg_temp.wa('+14165558013') b where b like '%Seen in the app?%'), 0);
select test.ok('money out: the link, never a number to approve it with', (select bool_and(b like '%https://carmacars.ca/admin/%' and b not like '%Answer with the number%') and count(*) = 1 from pg_temp.wa('+14165558013') b where b like '%Refund them?%'));
update agent_questions set status = 'ended', ended_why = 'not in this test' where status = 'open';
select pg_temp.ask('p:rq8024e@1', 'rq8024 e', 'Where is it?', '{"for":"field","question":"Is the grey car in the unit?"}');
update agent_questions set asked_at = '2029-05-02 14:00Z' where title = 'Is the grey car in the unit?';
select test.eq('a field question goes to that person only', pg_temp.due('2029-05-02 14:20Z') || ':' || (select count(*) from pg_temp.wa('+14165558014') b where b like '%grey car%'), '1:1');
select test.ok('and their number answers it', pg_temp.says('+14165558014', '1') like '%grey car%Yes, go ahead');
-- numbers run out at 99: a question that still waits keeps its own
update agent_question_whatsapp set created_at = '2029-04-01 14:00Z' where phone = '+14165558013';
update agent_question_whatsapp w set first_no = 1 from agent_questions q where q.id = w.question_id and q.title = 'Give the extra day?' and w.phone = '+14165558013';
update agent_questions set status = 'open' where title = 'Give the extra day?';
select pg_temp.ask('p:rq8024g@1', 'rq8024 g', 'A month later.', '{"for":"owner","question":"Sell the old tires?"}');
update agent_questions set asked_at = '2029-05-03 14:00Z' where title = 'Sell the old tires?';
select pg_temp.due('2029-05-03 14:20Z');
select test.eq('a question that still waits keeps its numbers, however old', (select w.first_no from agent_question_whatsapp w join agent_questions q on q.id = w.question_id where q.title = 'Sell the old tires?' and w.phone = '+14165558013'), 5);
update agent_questions set status = 'ended', ended_why = 'not in this test' where status = 'open';
-- the turn of the linked phone: in place of "AG-... needs a person", and nothing that is answered already
select pg_temp.ask('p:rq8024f@1', 'rq8024 f', 'Urgent one.', '{"for":"owner","question":"Tow it now?"}');
update agent_questions set urgent = true where title = 'Tow it now?';
delete from push_subscriptions where endpoint = 'fcm:rq8024-phone-token-0123456789';
select app.agent_wa_put('+14165558013', 'AG needs a person', 'hb:rq8024', (select escalation_id from pg_temp.q('Tow it now?')));
create temp table rq8024_turn as select public.server_agent_wa_pending() as m;
select test.ok('the phone gets the question in place of the old message', (select m::text like '%Tow it now?%' and m::text not like '%AG needs a person%' from rq8024_turn));
select public.server_agent_question_answer(test.id('rq1538_admin'), (pg_temp.q('Tow it now?')).id, 'go', null, 'app');
select test.ok('answered in the app before it left: it does not go', not exists (select 1 from jsonb_array_elements((select app.agent_wa_pending(now() + interval '10 minutes'))) x where x ->> 'text' like '%Tow it now?%'));

-- 8012 (REQ-1560): the same questions over the whole screen: who reads one, putting it off, the first answer, its page
select test.suite('99 req1560 full-screen question (8012)');
create function pg_temp.full(p_user text, p_title text) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(app.door(test.id(p_user), 'aal2', 'ops_read', 'ask_list', '{}')) q where q ->> 'title' = p_title and q ->> 'status' = 'open' and q -> 'off_until' = 'null'::jsonb) $$;
select pg_temp.ask('p:rq1560a@1', 'rq1560 clean', 'Is it clean?', '{"for":"field","question":"Is the black car clean?","options":[{"label":"Yes"},{"label":"No"}]}');
select test.ok('the page is for the field person asked, nobody else, until it is passed up (8061)', not pg_temp.full('rq1538_admin', 'Is the black car clean?') and pg_temp.full('rq1559_field', 'Is the black car clean?') and not pg_temp.full('rq1559_field2', 'Is the black car clean?'));
update agent_questions set passed_up_at = now() where title = 'Is the black car clean?';
select test.ok('passed up: an Admin has the page', pg_temp.full('rq1538_admin', 'Is the black car clean?'));
select test.ok('an answered question never opens it', not pg_temp.full('rq1538_admin', 'Is the silver car in the back unit?'));
select app.door(test.id('rq1538_admin'), 'aal2', 'ops_do', 'ask_later', jsonb_build_object('id', (pg_temp.q('Is the black car clean?')).id, 'for', '2h'));
select test.ok('put off: hidden for that person only', not pg_temp.full('rq1538_admin', 'Is the black car clean?') and pg_temp.full('rq1559_field', 'Is the black car clean?'));
update agent_questions set needed_by = now() - interval '1 minute' where title = 'Is the black car clean?';
update agent_question_snoozes set put_off_at = now() - interval '1 hour' where question_id = (pg_temp.q('Is the black car clean?')).id;
select test.ok('it is back once its answer is needed', pg_temp.full('rq1538_admin', 'Is the black car clean?'));
select app.door(test.id('rq1538_admin'), 'aal2', 'ops_do', 'ask_later', jsonb_build_object('id', (pg_temp.q('Is the black car clean?')).id, 'for', '30m'));
select test.ok('put off again after that time: it waits', not pg_temp.full('rq1538_admin', 'Is the black car clean?'));
select test.throws('nobody puts off a question they may not read', format($$select app.door(%L, 'aal2', 'ops_do', 'ask_later', '{"id": "%s"}')$$, test.id('rq1559_field2'), (pg_temp.q('Is the black car clean?')).id), 'settled already');
create function pg_temp.held(p_title text) returns text language sql as $$
  select string_agg(distinct coalesce(app.alert_over(jsonb_populate_record(e, jsonb_build_object('created_at', now() - interval '1 hour')), now()), 'goes'), ' | ') from app_events e where e.entity = 'agent_questions' and e.entity_id = (pg_temp.q(p_title)).id $$;
select test.eq('a held alert about an open question goes', pg_temp.held('Is the black car clean?'), 'goes');
select test.throws('an empty answer is refused', format($$select app.door(%L, 'aal2', 'ops_do', 'ask_answer', '{"id": "%s", "text": " "}')$$, test.id('rq1559_field'), (pg_temp.q('Is the black car clean?')).id), 'Tap an answer');
select app.door(test.id('rq1559_field'), 'aal2', 'ops_do', 'ask_answer', jsonb_build_object('id', (pg_temp.q('Is the black car clean?')).id, 'key', 'o1'));
select test.ok('answered: gone for everybody', not pg_temp.full('rq1538_admin', 'Is the black car clean?') and not pg_temp.full('rq1559_field', 'Is the black car clean?'));
select test.eq('and its alert, if it was held, no longer goes', pg_temp.held('Is the black car clean?'), 'the question was answered');
select test.eq('a screen that showed it can say who answered', (select (q ->> 'mine') || ':' || (q ->> 'answer_text') || ':' || (q ->> 'answered_by' <> '')::text from jsonb_array_elements(app.door(test.id('rq1538_admin'), 'aal2', 'ops_read', 'ask_list', '{}')) q where q ->> 'title' = 'Is the black car clean?'), 'false:Yes:true');
select test.throws('a second answer is told who was first', format($$select app.door(%L, 'aal2', 'ops_do', 'ask_answer', '{"id": "%s", "key": "o2"}')$$, test.id('rq1538_admin'), (pg_temp.q('Is the black car clean?')).id), 'answered this first');
select test.eq('its alert opens the page', app.alert_target(test.id('rq1538_admin'), true, false, 'agent_questions', (pg_temp.q('Is the black car clean?')).id) || ' ' || app.alert_target(test.id('rq1559_field'), false, true, 'agent_questions', (pg_temp.q('Is the black car clean?')).id),
  '/admin/ask?q=' || (pg_temp.q('Is the black car clean?')).id || ' /staff/field/ask?q=' || (pg_temp.q('Is the black car clean?')).id);
select test.ok('and its button opens the record, not the page again', (select x ->> 'url' not like '%/ask?q=%' from jsonb_array_elements(public.server_agent_questions(test.id('rq1538_admin'))) x where x ->> 'title' = 'Keep the old price for CC-99159?'));
update agent_escalations set status = 'cancelled' where status = 'queued';

-- ================================================================ REQ-1564 (8023): five agents that finish their job
update agent_escalations set status = 'cancelled' where status in ('queued', 'running');
update agent_roles set enabled = true, user_id = coalesce(user_id, test.id('rq1538_admin')) where role = 'sales' and not enabled and not exists (select 1 from agent_roles where user_id = test.id('rq1538_admin'));
create temp table rq1564_r as select role from agent_roles where gone_to is null and enabled and user_id is not null;
-- work on the field agent's name lands with Fleet, once
select app.agent_enqueue('field', 'todo', 'rq1564-a', 'rq1564 a job nobody took');
select app.agent_enqueue('field', 'todo', 'rq1564-a', 'rq1564 a job nobody took');
select test.eq('REQ-1564: an item for the agent that went is with the one that has its work, once', (select string_agg(role, ',') from agent_escalations where source_ref = 'rq1564-a' and status = 'queued'),
  case when exists (select 1 from rq1564_r where role = 'fleet') then 'fleet' end);

-- a daily round hands on only what it found; an hour later it is a fault that closes by itself
do $$
declare v_from text; v_user uuid; v_id uuid; r jsonb; v_to text := (select role from rq1564_r where role <> 'sales' order by role limit 1); h text := encode(sha256('rq1564-key'::bytea), 'hex');
begin
  select role, user_id into v_from, v_user from agent_roles where role = 'sales' and enabled;
  perform test.ok('REQ-1564: two agents are on for this test', v_from is not null and v_to is not null);
  insert into api_keys (user_id, name, prefix, key_hash, scopes) values (v_user, 'rq1564', 'ccak_rq1564', h, array['admin:read', 'admin:write']);
  insert into agent_escalations (role, source, source_ref, title, detail, status, claimed_by, claimed_at) values ('sales', 'routine', 'sales:rq1564', 'Daily round: rq1564', 'Do your DAILY ROUND', 'running', v_user, now()) returning id into v_id;
  r := public.server_agent_op(h, 'finish', jsonb_build_object('id', v_id, 'result', 'hand_back', 'to', v_to, 'summary', 'rq1564 found a car with no photos'), 'test');
  perform test.eq('REQ-1564: a round hands on what it found', (select role || ':' || (detail like '%rq1564 found a car%')::text || ':' || (detail like '%DAILY ROUND%')::text from agent_escalations where source_ref = 'pass:' || v_id), v_to || ':true:false');
  perform test.eq('REQ-1564: and no person is asked', r ->> 'todo', null);
  perform test.eq('REQ-1564: inside the hour it is no fault', app.agent_handoffs_check(now() + interval '50 minutes'), 0);
  perform app.agent_handoffs_check(now() + interval '70 minutes'); perform app.agent_handoffs_check(now() + interval '80 minutes');
  perform test.eq('REQ-1564: after it, one fault', (select count(*)::integer from tasks where task_type = 'agent_handoff_late' and status = 'open'), 1);
  update agent_escalations set status = 'done', finished_at = now() where source_ref = 'pass:' || v_id;
  perform app.agent_handoffs_check(now() + interval '90 minutes');
  perform test.eq('REQ-1564: taken: the fault closes', (select count(*)::integer from tasks where task_type = 'agent_handoff_late' and status = 'open'), 0);
end $$;

-- REQ-1565 (8025): the daily rounds fold into the newest; a hand-back about one person keeps its own To do
insert into agent_escalations (id, role, source, source_ref, title, status, created_at) select test.id('rq1565_' || k), 'cs', 'routine', r, 'rq1565 ' || k, 'done', now() - n * interval '1 day'
  from (values ('new', 'cs:rq1565b', 0), ('sign', 'sign:r:' || test.id('rq1565_x') || '@CC-1:a', 1), ('old', 'cs:rq1565a', 2)) v(k, r, n);
insert into tasks (task_type, title, status, queue, related_table, related_id) select 'agent_handback', 'rq1565 ' || k, 'open', 'cs', 'agent_escalations', test.id('rq1565_' || k) from unnest(array['new', 'sign', 'old']) k;
select app.agent_round_fold('cs');
select test.eq('REQ-1565: only an older round is folded', (select string_agg(title || ':' || status, ',' order by title) from tasks where title like 'rq1565 %'), 'rq1565 new:open,rq1565 old:cancelled,rq1565 sign:open');

-- our own invoice and chauffeur booking: told to their owner, never to somebody else
insert into leads (id, kind, name, email, source, status, message) values (test.id('rq1564_payer'), 'contact', 'Pay Er', 'payer@rq1564.test', 'web', 'new', 'Invoice INV-991564?'), (test.id('rq1564_other'), 'contact', 'O Ther', 'other@rq1564.test', 'web', 'new', 'Invoice INV-991564?');
insert into partner_invoices (id, invoice_number, kind, status, to_name, to_email, subtotal_cents, hst_cents, total_cents, paid_cents, issued_on, due_on) values (test.id('rq1564_inv'), 'INV-991564', 'general', 'sent', 'Pay Er', 'payer@rq1564.test', 100000, 13000, 113000, 113000, '2029-01-02', '2029-01-09');
create function pg_temp.rq1564_facts(p_ref text) returns jsonb language plpgsql as $$
declare v uuid;
begin
  insert into agent_escalations (role, source, source_ref, title, detail, status) values ('cs', 'inbox', p_ref, 'rq1564 asks', 'Their last words: "what about INV-991564"', 'done') returning id into v;
  return app.agent_invoice_facts(jsonb_build_object('item', jsonb_build_object('id', v, 'detail', 'x'))) -> 'item';
end $$;
select test.ok('REQ-1564: the payer''s agent knows that the invoice is ours and paid, with its amounts', (select f ->> 'detail' like '%INV-991564 is ours%$1,130, paid in full%' and f -> 'amounts' @> '[113000]' from pg_temp.rq1564_facts('l:' || test.id('rq1564_payer') || '@1') f));
select test.ok('REQ-1564: somebody else''s agent gets no figure of it', (select f ->> 'detail' like '%Tell them nothing%' and f ->> 'detail' not like '%ours, to%' and f ->> 'detail' not like '%1,130%' and f ->> 'detail' not like '%Pay Er%' and f -> 'amounts' = '[]' from pg_temp.rq1564_facts('l:' || test.id('rq1564_other') || '@1') f));

insert into chat_conversations (id, email, name, status) values (test.id('rq1564_chat'), 'payer@rq1564.test', 'Pay Er', 'waiting');
select test.ok('REQ-1564: an address typed in a chat proves nothing', (select f::text not like '%1,130%' and f::text not like '%Pay Er%' from pg_temp.rq1564_facts('c:' || test.id('rq1564_chat') || '@1') f));
update leads set phone = '+14165550991' where id = test.id('rq1564_payer'); update partner_invoices set to_phone = '+14165550992' where id = test.id('rq1564_inv');
select test.ok('REQ-1564: the payer''s email with another phone is not taken for the payer', (select f::text not like '%1,130%' from pg_temp.rq1564_facts('l:' || test.id('rq1564_payer') || '@2') f));
-- every car owner who stops is followed up by Sales, also one from before the reminders and one with no sign-in
insert into owners (id, owner_type, legal_name, first_name, status, email, phone) values (test.id('owner:rq1564_own'), 'individual', 'Ona Probe', 'Ona', 'active', 'owner@rq1564.test', '416-555-0164');   -- no sign-in
insert into vehicles (id, owner_id, fleet_number, year, make, model, vin, class, status, management_mode, onboarding_method, on_fleet_policy)
values (test.id('vehicle:rq1564_car'), test.id('owner:rq1564_own'), 'F-rq1564', 2023, 'BMW', '228i', upper(substr(md5('rq1564_car'), 1, 17)), 'premium', 'onboarding', 'managed', 'transfer', false);
insert into vehicle_onboardings (vehicle_id, status) values (test.id('vehicle:rq1564_car'), 'terms_set');
update owner_pipeline set finished_at = now() where finished_at is null and vehicle_id <> test.id('vehicle:rq1564_car');
select app.owner_stage_refresh(test.id('vehicle:rq1564_car'));
update owner_pipeline set overrides = '{"terms": {"status": "done"}}' where vehicle_id = test.id('vehicle:rq1564_car');   -- the terms are set: signing is next
select app.owner_stage_refresh(test.id('vehicle:rq1564_car'));
select test.eq('REQ-1564: the next step of this car is the owner''s', (select (app.owner_stage_next(t) ->> 'who') || ':' || (t ->> 'actor') from app.owner_stage_track(test.id('vehicle:rq1564_car')) t), 'owner:owner');
create function pg_temp.rq1564_at(p_day integer, p_hour integer default 11) returns timestamptz language sql as $$ select ((app.local_date(coalesce(turn_since, stage_since)) + p_day) + make_interval(hours => p_hour)) at time zone 'America/Toronto' from owner_pipeline where vehicle_id = test.id('vehicle:rq1564_car') $$;
create function pg_temp.rq1564_n() returns integer language sql as $$ select count(*)::integer from agent_escalations where source_ref like 'chase:o:' || test.id('owner:rq1564_own') || '@%' and status <> 'cancelled' $$;
update owner_pipeline set stage_since = '2026-12-10 15:00+00', turn_since = '2026-12-10 15:00+00', reminders = 0, last_reminder_at = null, last_nudge_at = null where vehicle_id = test.id('vehicle:rq1564_car');   -- before owner_step_reminders_from
select test.eq('REQ-1564: not before the first day of the list', app.owner_chase(pg_temp.rq1564_at(1)), 0);
select test.eq('REQ-1564: not at night', app.owner_chase(pg_temp.rq1564_at(2, 22)), 0);
select test.eq('REQ-1564: then Sales has the owner', app.owner_chase(pg_temp.rq1564_at(2)), 1);
select test.ok('REQ-1564: with the step, and that it is the first of five', (select role = 'sales' and detail like '%follow-up 1 of 5%' and detail like '%228i%' and detail like '%Their open step since%' from agent_escalations where source_ref like 'chase:o:' || test.id('owner:rq1564_own') || '@%'));
select test.eq('REQ-1564: never two at a time', app.owner_chase(pg_temp.rq1564_at(6)), 0);
update agent_escalations set status = 'done', finished_at = created_at, created_at = pg_temp.rq1564_at(2) where source_ref like 'chase:o:' || test.id('owner:rq1564_own') || '@%';
select test.eq('REQ-1564: the second after three more days, not before', app.owner_chase(pg_temp.rq1564_at(4)) || ',' || app.owner_chase(pg_temp.rq1564_at(5)), '0,1');
update agent_escalations set status = 'done', finished_at = created_at, created_at = pg_temp.rq1564_at(5) where source_ref like 'chase:o:' || test.id('owner:rq1564_own') || '@%' and status = 'queued';
-- a person hears of it only when all follow-ups are used
update owner_pipeline set stalled_stage = null where vehicle_id = test.id('vehicle:rq1564_car');
select app.owner_stage_sweep();
select test.eq('REQ-1564: no To do while Sales follows up', (select count(*)::integer from tasks where vehicle_id = test.id('vehicle:rq1564_car') and task_type = 'owner_stage_stalled'), 0);
insert into agent_escalations (role, source, source_ref, title, status, created_at, finished_at) select 'sales', 'routine', 'chase:o:' || test.id('owner:rq1564_own') || '@x' || g, 'x', 'done', '2026-12-20 15:00+00', '2026-12-20 15:00+00' from generate_series(1, 3) g;
select test.eq('REQ-1564: five is all', app.owner_chase(pg_temp.rq1564_at(90)), 0);
update agent_escalations set created_at = '2026-12-20 15:00+00' where source_ref like 'chase:o:' || test.id('owner:rq1564_own') || '@%';
update owner_pipeline set turn_since = '2026-12-10 15:00+00', stage_since = '2026-12-10 15:00+00' where vehicle_id = test.id('vehicle:rq1564_car');
select app.owner_stage_sweep();
select test.eq('REQ-1564: then one To do, in the queue of Sales', (select string_agg(queue, ',') from tasks where vehicle_id = test.id('vehicle:rq1564_car') and task_type = 'owner_stage_stalled' and status = 'open'), 'sales');
-- who said stop is left alone
delete from agent_escalations where source_ref like 'chase:o:' || test.id('owner:rq1564_own') || '@%';
insert into leads (kind, name, email, source, status, do_not_contact_at) values ('owner_program', 'Ona', 'owner@rq1564.test', 'web', 'closed', now());
select test.eq('REQ-1564: an owner who asked us to stop gets nothing', app.owner_chase(pg_temp.rq1564_at(30)), 0);

-- 8045 (REQ-1464, REQ-1217): a customer who wrote is answered, whatever limit, round or fault stands in between. Fixtures start with "nm1464_".
-- It goes at the end of supabase/tests/99_req556_manager_invite_door.sql and also runs alone after helpers.sql.
select test.suite('99 req1464 nobody waits behind a limit (8045)');
update program_settings set api_access_enabled = true, api_calls_per_minute = 600, phone_enabled = true where id is not null;
update agent_escalations set status = 'cancelled' where status in ('queued', 'running');
update tasks set status = 'done', completed_at = now() where status in ('open', 'in_progress', 'waiting');
select test.mk_user('nm1464_admin', 'admin');
select test.mk_user('nm1464_cs', 'admin');
insert into api_keys (user_id, name, prefix, key_hash, scopes) values (test.id('nm1464_cs'), 'nm1464 cs', 'ccak_nm1464a', encode(sha256('nm1464-secret'::bytea), 'hex'), array['admin:read', 'admin:write']);
update agent_roles set enabled = false, user_id = null where role is not null;
update agent_roles set user_id = test.id('nm1464_cs'), enabled = true, max_per_hour = 100 where role = 'cs';
select test.mk_renter('nm1464_' || k, false) from unnest(array['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'n', 'i', 'j', 'k', 'l', 'm', 'o', 'q']) k;
update renters r set mobile = '416-555-17' || (20 + n), email = 'nm1464_' || k || '@nm1464.test' from unnest(array['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'n', 'i', 'j', 'k', 'l', 'm', 'o', 'q']) with ordinality x(k, n) where r.id = test.id('renter:nm1464_' || k);
insert into phone_threads (id, number, renter_id, last_at) select test.id('nm1464_t' || k), '+141655517' || (20 + n), test.id('renter:nm1464_' || k), now()   -- date-safe: a wait
  from unnest(array['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'n', 'i', 'j', 'k', 'l', 'm', 'o', 'q']) with ordinality x(k, n);
create function pg_temp.nr(k text) returns text language sql as $$ select 'r:' || test.id('renter:nm1464_' || k) $$;
-- a text of theirs (in) or of the agent through the site (out), m minutes ago
create function pg_temp.nt(k text, p_dir text, m integer, p_body text, p_kind text default null) returns void language plpgsql as $$
declare v_out uuid := gen_random_uuid(); v_at timestamptz := now() - make_interval(mins => m);
begin
  if p_dir = 'out' and p_kind is null then
    insert into phone_outbox (id, thread_id, to_number, body, kind, renter_id, status, sent_by, created_at) select v_out, t.id, t.number, p_body, 'staff', t.renter_id, 'sent', test.id('nm1464_cs'), v_at from phone_threads t where t.id = test.id('nm1464_t' || k);
  end if;
  insert into phone_activity (quo_id, kind, direction, thread_id, renter_id, body, started_at, sms_kind, sent_by, outbox_id)
  values ('nm1464-' || k || p_dir || m, 'text', p_dir, test.id('nm1464_t' || k), test.id('renter:nm1464_' || k), p_body, v_at, p_kind, case when p_dir = 'out' and p_kind is null then test.id('nm1464_cs') end, case when p_dir = 'out' and p_kind is null then v_out end);
end $$;
create function pg_temp.nsend(k text, p_body text) returns text language plpgsql as $$
begin
  return app.api_text_send(test.id('nm1464_cs'), jsonb_build_object('to', (select number from phone_threads where id = test.id('nm1464_t' || k)), 'body', p_body)) ->> 'status';
exception when others then return left(sqlerrm, 42);
end $$;

create function pg_temp.nop(p_op text, p_args jsonb default '{}') returns jsonb language sql as $$ select public.server_agent_op(encode(sha256('nm1464-secret'::bytea), 'hex'), p_op, p_args, 'test') $$;
create function pg_temp.nitem(k text) returns uuid language plpgsql as $$   -- an item of this renter, taken by the agent
declare v uuid;
begin
  update agent_escalations set status = 'cancelled' where status in ('queued', 'running');
  insert into agent_escalations (role, source, source_ref, title, priority) values ('cs', 'inbox', pg_temp.nr(k) || '@1', 'nm1464 ' || k, 2) returning id into v;
  perform pg_temp.nop('next');
  return v;
end $$;

-- 1. the limit ------------------------------------------------------------------------------------------------------------------------------
select pg_temp.nt('a', 'in', 60, 'What is the total for 3 days?');
select pg_temp.nt('a', 'out', 59, 'Got your message, thanks! We''re on it.');
select pg_temp.nitem('a') is null as x \gset
select test.ok('an answer after our own holding line is not refused', pg_temp.nsend('a', 'It is $450.00 with tax for the 3 days.') = 'queued');
select test.eq('and once it is on its way the next text is refused', pg_temp.nsend('a', 'Do you still want the car for the 3 days?'), 'An agent already texted this number in the');
select pg_temp.nt('b', 'out', 300, 'The Malibu is $60 a day. Want it?');
insert into messages (direction, channel, body, renter_id, occurred_at, status) values ('inbound', 'portal', 'nm1464 and with a child seat?', test.id('renter:nm1464_b'), now() - interval '5 minutes', 'received');   -- date-safe: a wait
select test.eq('only the run on their conversation may: a chase or a round is refused', pg_temp.nsend('b', 'Still thinking about it?'), 'An agent already texted this number in the');
select pg_temp.nitem('b') is null as x \gset
select test.ok('a question in the portal may be answered by text the same day', pg_temp.nsend('b', 'Yes, the seat is $10 a day.') = 'queued');
select pg_temp.nt('c', 'in', 400, 'How much is the Malibu?');
select pg_temp.nt('c', 'out', 300, 'The Malibu is $60 a day. Want it?');
select pg_temp.nitem('c') is null as x \gset
select test.eq('a text nobody asked for stays refused', pg_temp.nsend('c', 'Still thinking about the Malibu?'), 'An agent already texted this number in the');
select pg_temp.nt('d', 'in', 60, 'Can I keep it until Friday?');
select pg_temp.nt('d', 'out', 59, 'Got your message, thanks! We''re on it.');
select pg_temp.nitem('d') is null as x \gset
select test.eq('a second holding line stays refused', pg_temp.nsend('d', 'Got your message, thanks! We''re on it.'), 'An agent already texted this number in the');
-- the pauses of the connector and the relay read the same
select pg_temp.nt('d', 'out', 5, 'Your return is tomorrow at 5 pm.', 'reminder');
select test.ok('a reminder of the site after their question does not hold the answer', (public.server_message_facts(jsonb_build_object('convo', pg_temp.nr('d'))) ->> 'person_asked')::boolean
  and (app.api_msg_thread(test.id('nm1464_cs'), jsonb_build_object('convo', pg_temp.nr('d'))) ->> 'person_asked')::boolean);
select pg_temp.nitem('c') is null as x \gset
select test.ok('with nobody waiting the pauses stand', not (public.server_message_facts(jsonb_build_object('convo', pg_temp.nr('c'))) ->> 'person_asked')::boolean
  and not (app.api_msg_thread(test.id('nm1464_cs'), jsonb_build_object('convo', pg_temp.nr('c'))) ->> 'person_asked')::boolean);
select test.ok('no conversation: nobody waits', app.customer_waits(null) is null and app.customer_waits('s:x') is null and app.number_convo(null) is null);
select test.ok('a failed text answers nobody', app.customer_waits(pg_temp.nr('a')) is null);
update phone_outbox set status = 'failed' where to_number = '+14165551721' and body like 'It is $450.00%';
select test.ok('a failed text answers nobody, so they wait again', app.customer_waits(pg_temp.nr('a')) is not null);

select pg_temp.nt('l', 'in', 30, 'Do you have a van?');
select pg_temp.nt('l', 'out', 20, 'Yes, the Sienna is $95 a day.');
select test.ok('an answer that arrived is one', app.customer_waits(pg_temp.nr('l')) is null);
update phone_activity set status = 'undelivered' where quo_id = 'nm1464-lout20';
select test.ok('an undelivered one is not', app.customer_waits(pg_temp.nr('l')) is not null);
insert into messages (direction, channel, body, renter_id, sent_by, occurred_at, status) values ('outbound', 'email', 'nm1464 the Sienna is $95 a day.', test.id('renter:nm1464_l'), test.id('nm1464_cs'), now() - interval '10 minutes', 'failed');   -- date-safe: a wait
select test.ok('nor an email that failed', app.customer_waits(pg_temp.nr('l')) is not null);
-- words that need no answer give no free pass
select pg_temp.nt('i', 'out', 300, 'The Malibu is $60 a day. Want it?');
insert into messages (direction, channel, body, renter_id, occurred_at, status) values ('inbound', 'portal', 'nm1464 please do not text me about it every day', test.id('renter:nm1464_i'), now() - interval '10 minutes', 'received');   -- date-safe: a wait
do $$
declare v uuid := pg_temp.nitem('i'); k text := pg_temp.nr('i');
begin
  perform test.ok('while the run reads them they wait', app.customer_waits(k) is not null and (public.server_message_facts(jsonb_build_object('convo', k)) ->> 'person_asked')::boolean);
  perform pg_temp.nop('finish', jsonb_build_object('id', v, 'result', 'done', 'customer', 'no_answer_needed', 'summary', 'nm1464 they asked for fewer texts'));
  perform test.eq('no answer needed is kept on the run', (select status || ' ' || block from agent_escalations where id = v), 'done no_answer_needed');
  perform test.ok('and nobody waits any more', app.customer_waits(k) is null);
  v := pg_temp.nitem('i');
  perform test.ok('so the limits stand, also in another run', pg_temp.nsend('i', 'The Malibu is still free. Want it?') like 'An agent already texted%' and not (public.server_message_facts(jsonb_build_object('convo', k)) ->> 'person_asked')::boolean);
  insert into phone_activity (quo_id, kind, direction, thread_id, renter_id, body, started_at) values ('nm1464-i-new', 'text', 'in', test.id('nm1464_ti'), test.id('renter:nm1464_i'), 'Is the Malibu free on Friday?', clock_timestamp());   -- date-safe: now
  perform test.ok('new words wait again', app.customer_waits(k, clock_timestamp()) is not null);
  update renters set is_blocked = true where id = test.id('renter:nm1464_i');
  perform test.ok('who we leave alone waits for no agent', app.customer_waits(k, clock_timestamp()) is null);
  update renters set is_blocked = false where id = test.id('renter:nm1464_i');
end $$;
-- the limit on answers by email
insert into inbound_emails (id, message_id, from_address, from_name, subject, body, received_at) values (test.id('nm1464_mail'), 'nm1464-1', 'nm1464.mail@nm1464.test', 'Nm Mail', 'A van', 'How much is a van for a week?', now() - interval '20 minutes');   -- date-safe: a wait
insert into app_events (code, entity, entity_id, payload, dedupe_key, created_at) values ('sales_lead_reply', 'lead_reply', gen_random_uuid(), jsonb_build_object('to', 'nm1464.mail@nm1464.test', 'answer', 'Got your message, thanks! We''re on it.', 'by', test.id('nm1464_cs')), 'nm1464-mail', now() - interval '15 minutes');   -- date-safe: a wait
create function pg_temp.nmail(p_body text) returns text language plpgsql as $$
begin
  return case when app.api_msg_reply(test.id('nm1464_cs'), jsonb_build_object('convo', 'e:' || test.id('nm1464_mail'), 'body', p_body)) ->> 'sent' = 'true' then 'sent' end;
exception when others then return left(sqlerrm, 45);
end $$;
update agent_escalations set status = 'cancelled' where status in ('queued', 'running');
select test.eq('by email the limit stands outside the run on that email', pg_temp.nmail('A van is $650 for a week.'), 'We already answered them in the last 24 hours');
insert into agent_escalations (role, source, source_ref, title, priority) values ('cs', 'inbox', 'e:' || test.id('nm1464_mail') || '@1', 'nm1464 mail', 2);
select pg_temp.nop('next') is null as x \gset
select test.eq('a second holding line by email is refused', pg_temp.nmail('Got your message, we''ll get back to you.'), 'We already answered them in the last 24 hours');
select test.eq('the answer by email is not refused for our own holding line', pg_temp.nmail('A van is $650 for a week.'), 'sent');
select test.eq('and then the next one is', pg_temp.nmail('A minivan is $600 for a week.'), 'We already answered them in the last 24 hours');
-- two agents, one customer
select test.mk_user('nm1464_sales', 'admin');
update agent_roles set user_id = test.id('nm1464_sales'), enabled = true where role = 'sales';
select pg_temp.nt('m', 'in', 10, 'Can I add a driver?');
select pg_temp.nitem('m') is null as x \gset
insert into messages (direction, channel, body, renter_id, sent_by, occurred_at, status) values ('outbound', 'portal', 'nm1464 yes, add them on your booking page.', test.id('renter:nm1464_m'), test.id('nm1464_sales'), clock_timestamp(), 'sent');   -- date-safe: now
do $$
begin
  perform app.api_msg_reply(test.id('nm1464_cs'), jsonb_build_object('convo', pg_temp.nr('m'), 'by', 'portal', 'body', 'Yes, a second driver is $10 a day.'));
  perform test.ok('a second agent does not answer the same words again', false);
exception when others then perform test.ok('a second agent does not answer the same words again', sqlerrm like 'Another agent has just answered%', sqlerrm);
end $$;
update agent_roles set user_id = null, enabled = false where role = 'sales';

-- 2, 3 and 5. the queue ---------------------------------------------------------------------------------------------------------------------
create function pg_temp.nrest(p_id uuid) returns text language sql as $$ select status || ' ' || round(extract(epoch from not_before - now()) / 60) from agent_escalations where id = p_id $$;
select pg_temp.nt('e', 'in', 10, 'Is the Malibu free on Sunday?');
do $$
declare v uuid := pg_temp.nitem('e');
begin
  perform pg_temp.nop('finish', jsonb_build_object('id', v, 'result', 'hand_back', 'summary', 'An agent already texted this number in the last 24 hours, so nothing was sent.'));
  perform test.eq('a limit: who waits is tried again in 3 minutes, not in 12 hours', pg_temp.nrest(v), 'queued 3');
  v := pg_temp.nitem('c');
  perform pg_temp.nop('finish', jsonb_build_object('id', v, 'result', 'hand_back', 'summary', 'An agent already texted this number in the last 24 hours, so nothing was sent.'));
  perform test.eq('with nobody waiting it rests 12 hours as before', pg_temp.nrest(v), 'queued 720');
end $$;
select pg_temp.nt('f', 'in', 1, 'And is the deposit back?');
insert into phone_outbox (thread_id, to_number, body, kind, renter_id, status, sent_by, created_at) select id, number, 'See you at five.', 'staff', renter_id, 'sent', test.id('nm1464_admin'), now() - interval '20 minutes' from phone_threads where id = test.id('nm1464_tf');   -- date-safe: a wait
do $$
declare v uuid := pg_temp.nitem('f');
begin
  perform pg_temp.nop('finish', jsonb_build_object('id', v, 'result', 'hand_back', 'summary', 'A person on our team wrote to them or spoke with them. What they said stands.'));
  perform test.eq('a person wrote before their question: REQ-1571: 3 minutes after it', pg_temp.nrest(v), 'queued 2');
end $$;
do $$
declare v uuid := pg_temp.nitem('f'); r jsonb;
begin
  update agent_escalations set waits = 2 where id = v;
  r := pg_temp.nop('finish', jsonb_build_object('id', v, 'result', 'done', 'customer', 'not_answered', 'summary', 'A person of ours has them.'));
  perform test.eq('a run that leaves them to a person of ours comes back when that time is over, and is not counted', pg_temp.nrest(v) || ', tries ' || (select waits from agent_escalations where id = v), 'queued 2, tries 2');
end $$;
select pg_temp.nt('g', 'in', 10, 'Where do I pick it up?');
do $$
declare v uuid := pg_temp.nitem('g'); r jsonb; i integer; v_done jsonb;
begin
  v_done := jsonb_build_object('id', v, 'result', 'done', 'customer', 'answered', 'summary', 'nm1464 somebody answered');
  r := pg_temp.nop('finish', v_done);
  perform test.eq('done with no answer sent: the agent has it back', (r ->> 'status') || ' ' || pg_temp.nrest(v), 'queued queued 3');
  perform test.ok('and it is told why', (select detail like '%still have no answer of ours%' from agent_escalations where id = v));
  for i in 1..2 loop
    update agent_escalations set not_before = null where id = v;
    perform pg_temp.nop('next');
    r := pg_temp.nop('finish', v_done);
  end loop;
  perform test.eq('the third time a person is asked', (select status from agent_escalations where id = v)
    || ' ' || ((select count(*) from agent_questions where escalation_id = v) + (select count(*) from tasks where related_id = v and status = 'open') > 0)::text, 'handed_back true');
  v := pg_temp.nitem('g');
  r := pg_temp.nop('finish', jsonb_build_object('id', v, 'result', 'done', 'customer', 'no_answer_needed', 'summary', 'a receipt'));
  perform test.eq('words that need no answer end as done', (select status from agent_escalations where id = v), 'done');
  v := pg_temp.nitem('g');
  r := pg_temp.nop('finish', jsonb_build_object('id', v, 'result', 'done', 'summary', 'an older runner'));
  perform test.eq('a runner that does not say it yet ends as before', (select status from agent_escalations where id = v), 'done');
  v := pg_temp.nitem('c');
  r := pg_temp.nop('finish', jsonb_build_object('id', v, 'result', 'done', 'customer', 'answered', 'summary', 'answered'));
  perform test.eq('an answered customer ends as done', (select status from agent_escalations where id = v), 'done');
  -- who waits goes before older work
  update agent_escalations set status = 'cancelled' where status in ('queued', 'running');
  insert into agent_escalations (role, source, source_ref, title, priority, created_at) values ('cs', 'todo', 'nm1464-old', 'nm1464 an older to do', 2, now() - interval '3 hours'),
    ('cs', 'chat', test.id('nm1464_x')::text, 'nm1464 who waits', 3, now());
  perform test.eq('who waits goes before an older To do', pg_temp.nop('next') #>> '{item,title}', 'nm1464 who waits');
  update agent_escalations set status = 'cancelled' where status in ('queued', 'running');
end $$;

-- 4. a failed run ---------------------------------------------------------------------------------------------------------------------------
select pg_temp.nt('h', 'in', 12, 'Do you have a van?');
insert into agent_escalations (role, source, source_ref, title, status, outcome, created_at, finished_at) select 'cs', 'inbox', pg_temp.nr('h') || '@' || floor(extract(epoch from a.started_at))::bigint, 'nm1464 h', 'failed', 'The agent stopped (code -1).', now() - interval '8 minutes', now() - interval '4 minutes' from phone_activity a where a.quo_id = 'nm1464-hin12';   -- date-safe: a wait
create function pg_temp.nwaits() returns boolean language sql as $$ select exists (select 1 from app.agent_waits(test.id('nm1464_admin'), now()) w where w.convo = pg_temp.nr('h')) $$;
select test.ok('a failed run is tried again after 3 minutes', pg_temp.nwaits());
update agent_escalations set status = 'handed_back' where title = 'nm1464 h';
select test.ok('one handed to a person after 30, as before', not pg_temp.nwaits());
delete from agent_escalations where title = 'nm1464 h';

-- 6. one fault never stops the round --------------------------------------------------------------------------------------------------------
create function pg_temp.nbreak() returns trigger language plpgsql as $$
begin
  if new.title like '%nm1464 broken%' or new.source_ref like pg_temp.nr('e') || '@%' then raise exception 'nm1464 broken'; end if;
  return new;
end $$;
create trigger nm1464_break before insert on agent_escalations for each row execute function pg_temp.nbreak();
insert into tasks (queue, task_type, title, priority, created_at) values ('cs', 'nm1464_check', 'nm1464 broken', 'urgent', now() - interval '40 minutes'), ('cs', 'nm1464_check', 'nm1464 sound', 'urgent', now() - interval '30 minutes');   -- date-safe: older than the 20-minute wait
do $$
begin
  perform app.agent_sweep();
  perform test.ok('one To do that fails leaves the next To do in the queue', exists (select 1 from agent_escalations where title = 'To do: nm1464 sound' and status = 'queued'));
  perform test.ok('a conversation and a To do that fail leave the other customers in the queue', exists (select 1 from agent_escalations where source_ref like pg_temp.nr('h') || '@%' and status = 'queued')
    and not exists (select 1 from agent_escalations where source_ref like pg_temp.nr('e') || '@%' and status = 'queued'));
exception when others then perform test.ok('a conversation and a To do that fail leave the other customers in the queue', false, sqlerrm);
end $$;
drop trigger nm1464_break on agent_escalations;

-- 7. the alert ------------------------------------------------------------------------------------------------------------------------------
create function pg_temp.nalert(k text) returns bigint language sql as $$ select count(*) from app_events where payload ->> 'rule' = 'staff_unanswered' and payload ->> 'alert_title' ilike 'nm1464 ' || k || ' is waiting%' $$;
update phone_threads set name = 'Nm1464 N' where id = test.id('nm1464_tn');
select pg_temp.nt('n', 'in', 3, 'Hello?');
select app.job_unanswered();
select test.eq('three minutes: no alert yet', pg_temp.nalert('n'), 0::bigint);
select pg_temp.nt('n', 'in', 22, 'Is anybody there?');
select app.job_unanswered();
select test.eq('each new text does not start the 15 minutes again', pg_temp.nalert('n'), 1::bigint);
select test.ok('the alert says how long they have waited', (select payload::text like '%waiting for 22 minutes: Hello?%' from app_events where payload ->> 'rule' = 'staff_unanswered' and payload ->> 'alert_title' ilike 'nm1464 n is waiting%'));
select pg_temp.nt('n', 'in', -10, 'Hello??');
select app.job_unanswered(now() + interval '30 minutes');
select test.eq('another text in the same wait gives no second alert', pg_temp.nalert('n'), 1::bigint);
select test.mk_renter('nm1464_p', false);
update renters set mobile = '416-555-1749', email = 'nm1464_p@nm1464.test' where id = test.id('renter:nm1464_p');
select test.mk_owner('nm1464_own');
select test.mk_vehicle('nm1464_car', 'nm1464_own');
select test.mk_booking('NM1464-1', 'nm1464_car', 'nm1464_p', '2029-05-01 10:00', '2029-05-04 10:00', 'confirmed');
update bookings set notes = 'Only a person writes to this renter.' where booking_number = 'NM1464-1';
insert into messages (direction, channel, body, renter_id, occurred_at, status) values ('inbound', 'portal', 'nm1464 are you there?', test.id('renter:nm1464_p'), now() - interval '20 minutes', 'received');   -- date-safe: a wait
select app.job_unanswered_elsewhere();
select test.eq('a renter only a person writes to raises the alert in the portal too', pg_temp.nalert('p'), 1::bigint);
-- what it costs: one person with 3,000 texts and 300 others who wait. Counted in calls, not in seconds; taken away again inside the function.
create function pg_temp.ncalls() returns text language plpgsql as $$
declare v_raw oid := 'app.msg_items_raw(text,integer)'::regprocedure; v_talks oid := 'app.msg_talks(text,text,text,text)'::regprocedure; v_since oid := 'app.text_waits_since(uuid,timestamptz)'::regprocedure; a bigint[]; b bigint[]; n bigint; v text := '';
begin
  perform set_config('track_functions', 'all', true);
  update agent_escalations set status = 'cancelled' where status in ('queued', 'running');
  insert into phone_activity (quo_id, kind, direction, thread_id, renter_id, body, started_at, sms_kind) select 'nm1464-many' || i, 'text', case when i % 2 = 0 then 'in' else 'out' end, test.id('nm1464_to'), test.id('renter:nm1464_o'), 'nm1464 words ' || i,
    now() - make_interval(mins => i), case when i % 2 = 1 then 'staff' end from generate_series(20, 3019) i;   -- date-safe: a wait
  insert into phone_threads (id, number, last_at) select test.id('nm1464_w' || i), '+1416554' || lpad(i::text, 4, '0'), now() from generate_series(1, 300) i;   -- date-safe: a wait
  insert into phone_activity (quo_id, kind, direction, thread_id, body, started_at) select 'nm1464-w' || i, 'text', 'in', test.id('nm1464_w' || i), 'nm1464 hello', now() - interval '20 minutes' from generate_series(1, 300) i;   -- date-safe: a wait
  a := array[coalesce(pg_stat_get_xact_function_calls(v_raw), 0), coalesce(pg_stat_get_xact_function_calls(v_talks), 0)];
  perform app.customer_waits(pg_temp.nr('o'));
  b := array[coalesce(pg_stat_get_xact_function_calls(v_raw), 0), coalesce(pg_stat_get_xact_function_calls(v_talks), 0)];
  v := v || case when b[1] - a[1] between 1 and 2 and b[2] - a[2] <= 60 then 'person ok' else format('person %s reads, %s looks', b[1] - a[1], b[2] - a[2]) end;
  perform pg_temp.nsend('o', 'Still thinking about the Malibu?');   -- no run on them: the conversation is not read for the limit
  v := v || case when coalesce(pg_stat_get_xact_function_calls(v_raw), 0) = b[1] then ', send ok' else format(', send %s reads', pg_stat_get_xact_function_calls(v_raw) - b[1]) end;
  select count(*) into n from app.unanswered_rows();
  a := array[coalesce(pg_stat_get_xact_function_calls(v_since), 0)];
  perform app.job_unanswered();
  raise exception using errcode = 'P1464', message = v || case when n >= 300 and pg_stat_get_xact_function_calls(v_since) - a[1] <= n then ', alert ok' else format(', alert %s reads for %s', pg_stat_get_xact_function_calls(v_since) - a[1], n) end;
exception when sqlstate 'P1464' then return sqlerrm;
end $$;
select test.eq('each person and each conversation is read once, however many messages there are', pg_temp.ncalls(), 'person ok, send ok, alert ok');
select test.ok('only the service role may call the new functions', (select bool_and(has_function_privilege('service_role', f, 'execute') and not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute'))
  from unnest(array['app.number_convo(text)', 'app.customer_waits(text,timestamptz)', 'app.agent_item_convo(text,text)', 'app.agent_item_on(uuid,text[])', 'app.number_keys(text)', 'app.agent_answer_turn(uuid,text[])', 'app.person_rest(text,timestamptz)', 'app.agent_limit_wait(agent_escalations,interval)', 'app.agent_not_answered(text,jsonb,text)', 'app.text_waits_since(uuid,timestamptz)']) f));

-- REQ-1022 (8046): a deposit To do shows only while a person can act on it, one for a booking, and a held back one comes back by itself
update program_settings set deposit_review_required = true;
select test.mk_user('rq1022_admin', 'admin');
select test.mk_user('rq1022_fin', 'va', 'finance');
select test.mk_owner('rq1022_own'); select test.mk_vehicle('RQ1022', 'rq1022_own'); select test.mk_renter('rq1022_r');
update vehicles set plate = 'RQTENTWO' where id = test.id('vehicle:RQ1022');
create function pg_temp.rq1022_day(d integer) returns text language sql as $$ select to_char(app.today() + d, 'YYYY-MM-DD') || ' 10:00' $$;
create function pg_temp.rq1022_rental(p text, p_pickup integer, p_back integer) returns void language sql as $$
  select test.mk_booking(p, 'RQ1022', 'rq1022_r', pg_temp.rq1022_day(p_pickup), pg_temp.rq1022_day(p_back), 'returned');
  insert into deposits (id, booking_id, amount_cents, method, status, release_due_on, taken_at) values (test.id('dep:' || p), test.id('booking:' || p), 50000, 'charged', 'captured', app.today() - 1, now() - interval '30 days') $$;
-- what a person sees for the booking, and what is held back
create function pg_temp.rq1022_see(p text) returns text language sql as $$
  select coalesce(string_agg(t.task_type, ',' order by t.task_type) filter (where t.status = 'open'), '-') || '/' || coalesce(string_agg(t.task_type || ': ' || t.waiting_reason, ', ' order by t.task_type) filter (where t.status = 'waiting'), '-')
    from tasks t where t.booking_id = test.id('booking:' || p) and t.task_type ~ 'deposit' $$;
create function pg_temp.rq1022_release(p text) returns uuid language sql as $$
  select app.raise_task(p_type => 'release_deposit', p_title => 'Release the deposit for ' || p, p_booking => test.id('booking:' || p), p_priority => 'urgent', p_due_at => app.local_midnight(app.today()), p_related_table => 'deposits', p_related_id => test.id('dep:' || p), p_dedupe => 'release_deposit:' || test.id('dep:' || p)) $$;
create function pg_temp.rq1022_sign(p text, p_side text, p_result text default 'ok') returns void language plpgsql as $$
declare i text; begin
  for i in select item from deposit_review_items where booking_id = test.id('booking:' || p) order by item loop
    perform app.drr_sign(test.id('rq1022_admin'), jsonb_build_object('booking', p, 'side', p_side, 'item', i, 'result', case when i = 'fuel' then p_result else 'ok' end, 'note', 'Looked at')); end loop; end $$;
create function pg_temp.rq1022_urgent() returns text language sql as $$
  select t.priority || ':' || (select count(*) from notification_outbox o where o.dedupe_key = 'admin_now|task:' || t.id || '|' || test.id('rq1022_admin')) from tasks t where t.booking_id = test.id('booking:DT-1') and t.task_type = 'release_deposit' $$;
create function pg_temp.rq1022_search(p text) returns void language sql as $$
  insert into deposit_review_ticket_checks (booking_id, place_key, place_name, result, checked_by) select test.id('booking:' || p), x ->> 'key', x ->> 'name', 'none_found', test.id('rq1022_admin')
    from jsonb_array_elements((app.settings()).deposit_review_ticket_places) x on conflict do nothing $$;
insert into toll_account_checks (checked_through, trips, note, checked_by, plates) values (app.today() - 25, 0, 'rq1022', test.id('rq1022_admin'), array['RQTENTWO']);

-- the return is not checked yet: only Fleet's To do
select pg_temp.rq1022_rental('DT-1', -24, -20);
select pg_temp.rq1022_release('DT-1');
select test.eq('REQ-1022: the release waits behind the return check', pg_temp.rq1022_see('DT-1'), 'deposit_review_fleet/release_deposit: By itself: Fleet checks the returned car first');
select test.ok('REQ-1022: and no urgent To do reaches the Admins for it', (select priority = 'high' from tasks where booking_id = test.id('booking:DT-1') and task_type = 'release_deposit'));
-- Fleet signed, the searches run: nobody is asked
select pg_temp.rq1022_sign('DT-1', 'fleet');
select app.job_todo_sweep();
select test.eq('REQ-1022: nothing to do while the 407 and the tickets are searched', pg_temp.rq1022_see('DT-1'),
  '-/deposit_review_finance: By itself: the 407 trips and the tickets are being checked, release_deposit: By itself: the Finance check of this return comes first');
select test.ok('REQ-1022: not in the list of Finance', not exists (select 1 from jsonb_array_elements(app.va_read(test.id('rq1022_fin'), 'queue')) x where x ->> 'booking_id' = test.id('booking:DT-1')::text));
select app.job_deposits_due((app.today() + time '07:00') at time zone 'America/Toronto');
select test.eq('REQ-1022: no notice to release it before it can be', (select count(*) from notifications where code = 'staff_deposit_release_due' and entity_id = test.id('dep:DT-1')), 0::bigint);
-- forgotten never: with the sweep stopped, the older job brings both back
begin;
select app.wake_tasks(now() + interval '49 hours');
select pg_temp.rq1022_see('DT-1') as rq1022_woken \gset
rollback;
select test.eq('REQ-1022: a stopped sweep hides nothing', :'rq1022_woken', 'deposit_review_finance,release_deposit/-');
-- 30 days after the return it comes back, unless the 407 account is the open To do
begin;
select app.deposit_todo_sync(now() + interval '11 days');
select pg_temp.rq1022_see('DT-1') as rq1022_long \gset
rollback;
select test.ok('REQ-1022: a search that takes too long comes back', :'rq1022_long' like 'deposit_review_finance/%', :'rq1022_long');
-- searched: Finance has one To do, then the release
select pg_temp.rq1022_search('DT-1');
begin;
select app.raise_task(p_type => 'toll_statement_missing', p_queue => 'admin', p_title => '407 tolls are not checked', p_dedupe => 'toll_statement_missing:rq1022');
select app.deposit_todo_sync(now() + interval '11 days');
select pg_temp.rq1022_see('DT-1') as rq1022_407 \gset
update tasks set status = 'waiting', waiting_reason = 'Later', wake_at = now() + interval '90 days' where dedupe_key = 'toll_statement_missing:rq1022';
select app.deposit_todo_sync(now() + interval '22 days');
select pg_temp.rq1022_see('DT-1') as rq1022_before \gset
select app.deposit_todo_sync(now() + interval '25 days');
select pg_temp.rq1022_see('DT-1') as rq1022_end \gset
rollback;
begin;
update toll_account_checks set voided_at = now(), voided_by = test.id('rq1022_admin') where voided_at is null;
select app.deposit_todo_sync();
select pg_temp.rq1022_see('DT-1') as rq1022_none \gset
rollback;
select test.ok('REQ-1022: 44 days after the return it shows, with the 407 To do open or snoozed', :'rq1022_before' like '-/%' and :'rq1022_end' like 'deposit_review_finance/%', :'rq1022_before' || ' then ' || :'rq1022_end');
select test.ok('REQ-1022: with no 407 check on record nothing is hidden for it', :'rq1022_none' like 'deposit_review_finance/%', :'rq1022_none');
select test.ok('REQ-1022: the one To do about the 407 account stands for every deposit that waits for it', :'rq1022_407' like '-/deposit_review_finance: By itself: the 407 trips are being checked%', :'rq1022_407');
insert into toll_account_checks (checked_from, checked_through, trips, note, checked_by, plates) values (app.today() - 24, app.today() - 4, 0, 'rq1022', test.id('rq1022_admin'), array['RQTENTWO']);
select app.job_todo_sweep();
select test.eq('REQ-1022: the searches are done: the Finance check comes back by itself', pg_temp.rq1022_see('DT-1'), 'deposit_review_finance/release_deposit: By itself: the Finance check of this return comes first');
select pg_temp.rq1022_sign('DT-1', 'finance');
select test.eq('REQ-1022: no urgent email while it waited', pg_temp.rq1022_urgent(), 'high:0');
begin;
update tasks set due_at = now() + interval '3 days' where booking_id = test.id('booking:DT-1') and task_type = 'release_deposit';
select app.deposit_todo_sync();
select pg_temp.rq1022_urgent() as rq1022_early \gset
rollback;
begin;
select app.wake_tasks(now() + interval '49 hours');
select app.deposit_todo_sync();
select pg_temp.rq1022_urgent() as rq1022_late \gset
rollback;
select test.eq('REQ-1022: not due yet: not urgent; brought back by the older job: urgent at the next sweep', :'rq1022_early' || ' ' || :'rq1022_late', 'high:0 urgent:1');
select app.job_todo_sweep();
select test.eq('REQ-1022: then the release', pg_temp.rq1022_see('DT-1'), 'release_deposit/-');
select app.deposit_todo_sync();
select test.eq('REQ-1022: it is due, so it comes back urgent, with one email to an Admin', pg_temp.rq1022_urgent(), 'urgent:1');
select test.eq('REQ-1022: nothing holds that deposit but the person', app.deposit_blockers(test.id('booking:DT-1')), '[]'::jsonb);
select app.deposit_todo_sync();
select test.eq('REQ-1022: and it stays', pg_temp.rq1022_see('DT-1'), 'release_deposit/-');
delete from job_runs where job_name = 'deposits-due';
select app.job_deposits_due((app.today() + time '07:00') at time zone 'America/Toronto');
select test.ok('REQ-1022: the notice goes out now', exists (select 1 from notifications where code = 'staff_deposit_release_due' and entity_id = test.id('dep:DT-1')));
-- a prepared release is the one To do, and is never held back
insert into tasks (task_type, title, booking_id, queue) values ('api_prepared_money', 'Prepared by Claude: deposit release of $500.00 on DT-1', test.id('booking:DT-1'), 'admin');
select app.job_todo_sweep();
select test.eq('REQ-1022: the prepared release waits for the Admin, in sight', (select status from tasks where task_type = 'api_prepared_money' and booking_id = test.id('booking:DT-1')) || ' ' || pg_temp.rq1022_see('DT-1'),
  'open -/release_deposit: By itself: the release is prepared and waits for an Admin');
update tasks set status = 'cancelled', completed_at = now() where task_type = 'api_prepared_money' and booking_id = test.id('booking:DT-1');
select app.deposit_todo_sync();
select test.eq('REQ-1022: refused: the release is back', pg_temp.rq1022_see('DT-1'), 'release_deposit/-');
-- what a person snoozed or took is left alone
update tasks set status = 'waiting', waiting_reason = 'The renter calls back', wake_at = now() + interval '5 days' where booking_id = test.id('booking:DT-1') and task_type = 'release_deposit';
select app.deposit_todo_sync();
select test.eq('REQ-1022: a person''s own snooze stays', pg_temp.rq1022_see('DT-1'), '-/release_deposit: The renter calls back');

-- an issue to bill, or an open toll, is work for a person whatever is still searched
select pg_temp.rq1022_rental('DT-2', -12, -3);
select pg_temp.rq1022_sign('DT-2', 'fleet', 'issue');
select app.deposit_todo_sync();
select test.eq('REQ-1022: an issue Fleet found shows to Finance at once', pg_temp.rq1022_see('DT-2'), 'deposit_review_finance/-');
select test.ok('REQ-1022: the site''s own functions only', not has_function_privilege('authenticated', 'app.deposit_todo_sync(timestamptz)', 'execute') and not has_function_privilege('anon', 'app.deposit_todo_waits(text, uuid, timestamptz)', 'execute'));
update program_settings set deposit_review_required = false;

-- 99: REQ-1570 (migration 8061): handing a conversation to an agent makes it work at once; an agent that is gone is nobody's colleague.
select test.suite('99 req1570 handed to an agent');
select test.mk_user('hg_admin', 'admin');
select test.mk_user('hg_layla', 'va', 'cs');
select test.mk_user('hg_gone', 'va', 'cs');
select test.mk_user('hg_person', 'va', 'cs');
select test.mk_renter('hg_r');
update agent_roles set user_id = test.id('hg_layla'), enabled = true where role = 'cs';
update agent_roles set user_id = test.id('hg_gone') where role = 'field';

select public.server_msg(test.id('hg_admin'), 'assign', jsonb_build_object('key', 'r:' || test.id('renter:hg_r'), 'to', test.id('hg_person')));
select test.eq('a hand-over to a person queues nothing', (select count(*) from agent_escalations where title like 'The help is in: this conversation%'), 0::bigint);
select public.server_msg(test.id('hg_admin'), 'assign', jsonb_build_object('key', 'r:' || test.id('renter:hg_r'), 'to', test.id('hg_layla'), 'body', 'Offer the sedan'));
select test.eq('a hand-over to an agent queues its work first in line',
  (select role || '/' || source || '/' || priority || '/' || status from agent_escalations where title like 'The help is in: this conversation%'), 'cs/inbox/1/queued');
select test.ok('with the conversation and the note',
  (select detail like '%r:' || test.id('renter:hg_r') || '%' and detail like '%Offer the sedan%' from agent_escalations where title like 'The help is in: this conversation%'));

select app.agent_gone_accounts_end();
select test.ok('the gone agent is not staff for Messages', not app.msg_staff(test.id('hg_gone')));
select test.ok('and not in the list of colleagues',
  not public.server_msg(test.id('hg_admin'), 'people') @> jsonb_build_array(jsonb_build_object('id', test.id('hg_gone'))));
select test.ok('who works stays in it',
  public.server_msg(test.id('hg_admin'), 'people') @> jsonb_build_array(jsonb_build_object('id', test.id('hg_layla'))));
select test.eq('the hourly limit leaves room for follow-ups', (select min(max_per_hour) from agent_roles where role in ('cs', 'sales')), 60);

-- a task that names the renter by phone lets the agent write to them
update renters set mobile = '+16475550142' where id = test.id('renter:hg_r');
update agent_escalations set status = 'done' where status = 'running';
insert into agent_escalations (role, source, source_ref, title, detail, status, claimed_by, claimed_at)
  values ('cs', 'staff', 'hg-phone', 'Text the renter', 'Text 647-555-0142 about the 4 pm pickup', 'running', test.id('hg_layla'), now());
select test.ok('a task with the phone number counts', app.agent_person_asked(array['t:+16475550142'], test.id('hg_layla')));
update agent_escalations set detail = 'Text 647-555-01429 about it' where source_ref = 'hg-phone';
select test.ok('another number does not', not app.agent_person_asked(array['t:+16475550142'], test.id('hg_layla')));
select test.ok('field questions reach an Admin only when passed up',
  pg_get_functiondef('app.ask_list(uuid)'::regprocedure) like '%a.passed_up_at is not null%');

-- 8063 (REQ-1571): needless questions stay with the agents
select test.suite('99 req1571 no needless questions');
select test.ok('a text limit, a birth date and who takes a return are for the agents', app.agent_not_for_a_person(null, 'A person on our team wrote to them at 1:46.')
  and app.agent_not_for_a_person(null, 'I need the date of birth before the offer.') and app.agent_not_for_a_person(null, 'Jamal, can you take the 3:00 pm return?')
  and app.agent_not_for_a_person('nobody_on_shift', 'Nobody to collect the car.'));
select test.ok('safety, money and price decisions still reach a person', not app.agent_not_for_a_person(null, 'A person on our team wrote to them. The brakes grind.')
  and not app.agent_not_for_a_person('money_off', 'They want a discount and a person wrote.') and not app.agent_not_for_a_person(null, 'They want one more week at the old price.'));
select test.ok('a licence, an upset customer, a theft or money in it still reaches a person', not app.agent_not_for_a_person(null, 'Their licence shows another date of birth.')
  and not app.agent_not_for_a_person(null, 'They are upset that a person wrote.') and not app.agent_not_for_a_person(null, 'Someone texted: the car was stolen.')
  and not app.agent_not_for_a_person(null, 'Can you take the $200 cash?') and not app.agent_not_for_a_person('upset', 'Who will meet them?'));
select test.ok('the gate is in the door that asks', (select pg_get_functiondef(oid) like '%agent_not_for_a_person%' from pg_proc where proname = 'agent_ask_person' and pronamespace = 'app'::regnamespace));
select test.ok('the shift lines name the default field person', app.agent_shift_lines(now()) like '%Default field person, full time%');
