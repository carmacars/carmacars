-- 99: migration 7962 (REQ-1538). A send limit makes the agent wait and try again; one alert a booking; safety, accidents and money
-- out reach a person at once; what is at the car goes to the field person. Fixtures start with "rq1538_".
select test.suite('99 agents finish on their own (7962)');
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
create function pg_temp.alerts() returns integer language sql as $$
  select count(*)::integer from tasks where task_type in ('agent_handback', 'agent_failed') and status = 'open' $$;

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
update tasks set status = 'done', completed_at = now() where task_type = 'agent_handback' and status = 'open';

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
update tasks set status = 'done', completed_at = now() where task_type = 'agent_handback' and status = 'open';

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
update tasks set status = 'done', completed_at = now() where task_type = 'agent_handback' and status = 'open';

-- a customer who would lose the car first is not made to wait
select test.mk_booking('CC-99002', 'rq1538_car', 'rq1538_rita', to_char((now() + interval '1 hour') at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'),
  to_char((now() + interval '3 days') at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), 'confirmed', 20000);
select test.eq('a pickup within the wait: handed back at once', pg_temp.run('inbox', 'p:rq1538s@1', 'rq1538 CC-99002 soon', 'hand_back',
  'A person on our team wrote to them or spoke with them.') ->> 'status', 'hand_back');
update tasks set status = 'done', completed_at = now() where task_type = 'agent_handback' and status = 'open';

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

-- found in review: a waiting item is taken when the customer's car words are in the item, and nothing is passed on in silence
update agent_escalations set status = 'cancelled' where status = 'queued';
select test.eq('safety words of the customer are not made to wait', (pg_temp.run('inbox', 'p:rq1538r@1', 'rq1538 my brakes grind', 'hand_back', 'A person on our team wrote to them or spoke with them.') ->> 'status'), 'hand_back');
select test.eq('a safety hand-back is not passed to another agent', (public.server_agent_op(encode(sha256('rq1538-secret'::bytea), 'hex'), 'finish', jsonb_build_object('id', (
  select pg_temp.claim('rq1538 pass')), 'result', 'hand_back', 'to', 'sales', 'summary', 'The airbag light is on.'), 'test') ->> 'status'), 'hand_back');
select test.eq('money words: a link to pay a deposit is not money out', app.agent_money_out(null, 'Send them the link to pay the deposit'), false);
select test.eq('all-wheel drive is not a wheel fault', app.agent_safety_words('They ask whether it is all-wheel drive'), false);
