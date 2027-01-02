-- 99_r50_heal: the self-healing engine (4800). Fixtures start with "heal". Each scenario has its own signal (an error spike on
-- its own page, a card payment site check, the heal agent's report) and its own test playbooks, so what the earlier files left
-- does not decide the results. The engine is driven with explicit times (app.job_heal(p_now)).
select test.suite('99 r50 self-healing');
select test.mk_user('heal_admin', 'admin');
select test.mk_user('heal_sales', 'va', 'sales');

create or replace function test.heal_errors(p_path text, p_n integer, p_kind text default 'crash', p_msg text default 'heal test boom') returns void
language sql as $$
  insert into client_errors (path, message, kind, ua, created_at) select p_path, p_msg, p_kind, 'heal-test', now() from generate_series(1, p_n)
$$;
create or replace function test.heal_inc(p_fp text) returns heal_incidents
language sql stable as $$ select * from heal_incidents where fingerprint = p_fp order by first_seen desc limit 1 $$;
create or replace function test.heal_book(p_key text, p_match text, p_action text, p_successes integer default 0, p_failures integer default 0) returns uuid
language sql as $$
  insert into heal_playbooks (key, title, source, match_key, action, successes, failures, max_attempts, cooldown_minutes, verify_minutes)
  values (p_key, 'Test ' || p_key, 'site_error', p_match, p_action, p_successes, p_failures, 1, 0, 2) returning id
$$;

-- ================================================================ the library and the whitelist
select test.ok('the library is seeded from the data health fixes, the recovery jobs and the past incidents',
  (select count(*) >= 20 and bool_and(builtin) and count(distinct source) = 7 from heal_playbooks where builtin));
select test.eq('every seeded fix uses a whitelisted action, and none is about money',
  (select count(*) from heal_playbooks p where not exists (select 1 from heal_actions a where a.key = p.action) or app.heal_is_money(p.source, p.key, p.title)), 0::bigint);
select test.throws('an action outside the whitelist cannot be saved in a playbook',
  $$insert into heal_playbooks (key, title, source, action) values ('test.bad', 'Bad', 'cron', 'refund_everyone')$$, 'foreign key');

-- ================================================================ 1. an incident opens, its playbook runs, the check heals it
select test.heal_book('test.heal-a', '^/heal-a$', 'resync_sequences', 5, 0);
select test.heal_errors('/heal-a', 15);
select app.job_heal(now());
select test.eq('1 an error spike opens one incident, and the matching fix runs',
  (select format('%s|%s|%s', i.status, i.attempts, (select p.key from heal_attempts a join heal_playbooks p on p.id = a.playbook_id where a.incident_id = i.id))
     from heal_incidents i where i.fingerprint = 'site_error:/heal-a'), 'healing|1|test.heal-a');
select app.job_heal(now() + interval '1 minute');
select test.eq('1 the check waits for the playbook''s time before it decides',
  (select count(*) from heal_attempts a join heal_incidents i on i.id = a.incident_id where i.fingerprint = 'site_error:/heal-a' and a.verified is null), 1::bigint);
delete from client_errors where path = '/heal-a';
select app.job_heal(now() + interval '3 minutes');
select test.eq('1 the problem is gone at the check: healed by the playbook, the attempt verified',
  (select format('%s|%s|%s', i.status, i.healed_by, (select a.verified from heal_attempts a where a.incident_id = i.id)) from heal_incidents i where i.fingerprint = 'site_error:/heal-a'),
  'healed|playbook|t');
select test.eq('1 the playbook counts the success', (select format('%s/%s', successes, consecutive_failures) from heal_playbooks where key = 'test.heal-a'), '6/0');
select test.eq('1 a healed incident is quiet: no To do, no bug report, no alert',
  (select format('%s|%s|%s', (select count(*) from tasks t where t.related_id = i.id), (select count(*) from bug_reports b where b.context ->> 'incident' = i.id::text),
                 (select count(*) from app_events e where e.entity_id = i.id))
     from heal_incidents i where i.fingerprint = 'site_error:/heal-a'), '0|0|0');
select test.ok('1 every step is in the audit log',
  (select count(distinct a.action) = 3 from audit_log a where a.action in ('heal_incident_opened', 'heal_attempt', 'heal_attempt_cleared')
     and (a.entity_id = (test.heal_inc('site_error:/heal-a')).id::text or a.after ->> 'incident' = (test.heal_inc('site_error:/heal-a')).id::text)));

-- ================================================================ 2. a failing fix moves to the next one, then escalates exactly once
select test.heal_book('test.heal-b1', '^/heal-b$', 'resync_sequences', 3, 0);
select test.heal_book('test.heal-b2', '^/heal-b$', 'resync_sequences', 1, 0);
select test.heal_errors('/heal-b', 15);
select app.job_heal(now());
select test.eq('2 the fix with the best success rate goes first',
  (select string_agg(p.key, ',' order by a.started_at) from heal_attempts a join heal_playbooks p on p.id = a.playbook_id where a.incident_id = (test.heal_inc('site_error:/heal-b')).id),
  'test.heal-b1');
select app.job_heal(now() + interval '3 minutes');
select test.eq('2 still there at the check: the next fix runs',
  (select string_agg(p.key || ':' || coalesce(a.verified::text, 'pending'), ',' order by a.started_at) from heal_attempts a join heal_playbooks p on p.id = a.playbook_id
    where a.incident_id = (test.heal_inc('site_error:/heal-b')).id), 'test.heal-b1:false,test.heal-b2:pending');
select app.job_heal(now() + interval '6 minutes');
select test.eq('2 every fix tried: escalated',
  (select format('%s|%s|%s', status, attempts, escalation_reason is not null) from heal_incidents where fingerprint = 'site_error:/heal-b'), 'escalated|2|t');
select app.job_heal(now() + interval '9 minutes');
select app.job_heal(now() + interval '12 minutes');
select test.eq('2 one escalation only: one To do, one bug report with the evidence, one Admin alert, however many ticks',
  (select format('%s|%s|%s', (select count(*) from tasks t where t.related_table = 'heal_incidents' and t.related_id = i.id),
                 (select count(*) from bug_reports b where b.context ->> 'incident' = i.id::text and b.context -> 'evidence' ->> 'count' = '15'),
                 (select count(*) from app_events e where e.entity_id = i.id and e.payload ->> 'rule' = 'self_heal_escalated'))
     from heal_incidents i where i.fingerprint = 'site_error:/heal-b'), '1|1|1');
select test.eq('2 the To do and the bug report point at the incident',
  (select (t.queue = 'tech' and t.priority = 'high' and t.id = i.todo_id) and b.id = i.bug_report_id and b.happened like 'Self-healing incident #%'
     from heal_incidents i join tasks t on t.id = i.todo_id join bug_reports b on b.id = i.bug_report_id where i.fingerprint = 'site_error:/heal-b'), true);
select test.eq('2 the failing fix counts its failure', (select format('%s/%s', failures, consecutive_failures) from heal_playbooks where key = 'test.heal-b1'), '1/1');

-- the Admin resolves it with "Save as fix": a new playbook from a whitelisted action, the incident healed by staff, the To do done
select test.throws('2 Save as fix takes only a whitelisted action',
  format($$select app.heal_save_fix(%L, jsonb_build_object('incident', %L, 'action', 'drop_database'))$$, test.id('heal_admin'), (test.heal_inc('site_error:/heal-b')).id), 'listed actions');
select app.heal_save_fix(test.id('heal_admin'), jsonb_build_object('incident', (test.heal_inc('site_error:/heal-b')).id, 'action', 'release_locks', 'title', 'Release locks on heal-b', 'note', 'Released the locks by hand'));
select test.eq('2 the fix is in the library with the incident''s signature',
  (select format('%s|%s|%s|%s', source, match_key, action, created_by = test.id('heal_admin')) from heal_playbooks where title = 'Release locks on heal-b'),
  'site_error|^/heal-b$|release_locks|t');
select test.eq('2 the incident is resolved by staff and its To do is done',
  (select format('%s|%s|%s', i.status, i.healed_by, t.status) from heal_incidents i join tasks t on t.id = i.todo_id where i.fingerprint = 'site_error:/heal-b'), 'healed|staff|done');
delete from client_errors where path = '/heal-b';

-- ================================================================ 3. the circuit breaker
select test.heal_book('test.heal-c', '^/heal-c$', 'resync_sequences', 0, 3);
update heal_playbooks set consecutive_failures = 3 where key = 'test.heal-c';
select test.heal_errors('/heal-c', 15);
select app.job_heal(now());
select app.job_heal(now() + interval '3 minutes');
select test.eq('3 a fix failing four times in a row switches itself off',
  (select format('%s|%s|%s', enabled, consecutive_failures, disabled_reason like '%circuit breaker%') from heal_playbooks where key = 'test.heal-c'), 'f|4|t');
select test.eq('3 ...and escalates once: one alert and one To do for the fix',
  (select format('%s|%s', (select count(*) from app_events e where e.entity_id = p.id and e.payload ->> 'rule' = 'self_heal_breaker'),
                 (select count(*) from tasks t where t.related_table = 'heal_playbooks' and t.related_id = p.id)) from heal_playbooks p where p.key = 'test.heal-c'), '1|1');
select test.eq('3 the incident it was fixing has no fix left: escalated',
  (test.heal_inc('site_error:/heal-c')).status, 'escalated');
select app.job_heal(now() + interval '6 minutes');
select test.eq('3 a switched-off fix never runs again', (select count(*) from heal_attempts a join heal_playbooks p on p.id = a.playbook_id where p.key = 'test.heal-c'), 1::bigint);
select app.heal_playbook_toggle(test.id('heal_admin'), jsonb_build_object('id', (select id from heal_playbooks where key = 'test.heal-c'), 'enabled', true));
select test.eq('3 an Admin switches it on again with a clean count',
  (select format('%s|%s|%s', enabled, consecutive_failures, disabled_reason is null) from heal_playbooks where key = 'test.heal-c'), 't|0|t');
delete from client_errors where path = '/heal-c';

-- ================================================================ 4. money is never fixed automatically
-- a money site check (REQ-1028, 6549: the Stripe check is gone; a check whose key names payments is money)
insert into uptime_checks (key, label, kind, advice, sort) values ('heal_payments', 'Card payment updates', 'internal', 'Check the card processor', 999);
insert into heal_playbooks (key, title, source, match_key, action, successes) values ('test.heal-money', 'Recheck card payments', 'uptime', '^heal_payments$', 'uptime_recheck', 50);
update uptime_checks set status = 'failing', consecutive_failures = 3, enabled = true, last_detail = 'Card payment updates failing' where key = 'heal_payments';
select app.job_heal(now());
select test.eq('4 a money problem is escalated at once, with no attempt, even with a matching fix',
  (select format('%s|%s|%s', status, money, attempts) from heal_incidents where fingerprint = 'uptime:heal_payments'), 'escalated|t|0');
select test.eq('4 the matching fix never ran', (select count(*) from heal_attempts a join heal_playbooks p on p.id = a.playbook_id where p.key = 'test.heal-money'), 0::bigint);
select test.throws('4 no action runs on a money incident',
  $$select app.heal_run_action('resync_sequences', '{}', test.heal_inc('uptime:heal_payments'))$$, 'Money is never fixed automatically');
select test.ok('4 money jobs and checks are recognised',
  app.heal_is_money('cron', 'carmacars-deposits-due', null) and app.heal_is_money('cron', 'carmacars-owner-invoices', null) and app.heal_is_money('uptime', 'heal_payments', null)
  and app.heal_is_money('data_health', 'unmatched_payments', null) and not app.heal_is_money('cron', 'carmacars-uptime', 'select app.job_uptime()'));
select test.throws('4 Save as fix refuses a money incident',
  format($$select app.heal_save_fix(%L, jsonb_build_object('incident', %L, 'action', 'uptime_recheck'))$$, test.id('heal_admin'), (test.heal_inc('uptime:heal_payments')).id), 'money');
update uptime_checks set status = 'ok', consecutive_failures = 0 where key = 'heal_payments';
select app.job_heal(now() + interval '1 minute');
select test.eq('4 cleared on its own: closed, with its To do', (select format('%s|%s', i.status, t.status) from heal_incidents i join tasks t on t.id = i.todo_id where i.fingerprint = 'uptime:heal_payments'), 'healed|done');
delete from uptime_checks where key = 'heal_payments';

-- ================================================================ 5. the server: the heal agent's report, a queued action, its answer
select app.heal_agent_tick('{"web_tag": "abc1234", "previous_tag": "abc0001", "web_health": "healthy", "disk_pct": "93", "problems": [{"key": "disk_full", "title": "The disk is 93% full", "detail": "93%", "state": "full"}]}');
select app.job_heal(now());
select test.eq('5 the report opens a server incident and queues the whitelisted server action',
  (select format('%s|%s|%s', i.status, r.action, r.status) from heal_incidents i join heal_attempts a on a.incident_id = i.id join heal_requests r on r.attempt_id = a.id
    where i.fingerprint = 'server:disk_full'), 'healing|free_disk|pending');
select test.eq('5 the agent claims it on its next report',
  (select count(*) filter (where x ->> 'action' = 'free_disk') from jsonb_array_elements(app.heal_agent_tick('{"web_tag": "abc1234", "disk_pct": "93", "problems": [{"key": "disk_full", "state": "full"}]}') -> 'actions') x), 1::bigint);
select app.heal_agent_done(jsonb_build_object('id', (select r.id from heal_requests r where r.action = 'free_disk' and r.status = 'claimed' order by r.id desc limit 1), 'ok', true, 'result', 'disk 93% -> 61%'));
select app.heal_agent_tick('{"web_tag": "abc1234", "disk_pct": "61", "problems": []}');
select app.job_heal(now());
select app.job_heal(now() + interval '3 minutes');
select test.eq('5 the agent''s answer and the check after it heal the incident',
  (select format('%s|%s|%s', i.status, a.result, a.verified) from heal_incidents i join heal_attempts a on a.incident_id = i.id where i.fingerprint = 'server:disk_full'), 'healed|ok|t');
select test.ok('5 the agent''s role may report and answer, and nothing else',
  has_function_privilege('heal_agent', 'app.heal_agent_tick(jsonb)', 'execute') and has_function_privilege('heal_agent', 'app.heal_agent_done(jsonb)', 'execute')
  and not has_function_privilege('heal_agent', 'app.job_heal(timestamptz)', 'execute') and not has_function_privilege('heal_agent', 'app.heal_run_action(text, jsonb, heal_incidents, timestamptz)', 'execute')
  and not has_table_privilege('heal_agent', 'heal_incidents', 'select') and not has_table_privilege('heal_agent', 'bookings', 'select'));
select test.eq('5 an action the agent does not know is never handed out',
  (select count(*) from heal_actions where kind = 'server' and key not in ('restart_web', 'restart_caddy', 'restart_livekit', 'renew_certs', 'free_disk', 'reset_db_connections', 'rollback_web', 'restart_llm')), 0::bigint);
select app.heal_agent_tick('{"problems": []}');

-- ================================================================ 6. who may see and change it
select test.ok('6 the Admin reads incidents, the library and the server',
  (select jsonb_array_length(s -> 'playbooks') > 20 and jsonb_typeof(s -> 'incidents') = 'array' and s ? 'server' and s -> 'counts' ? 'escalated'
     from (select app.heal_status(test.id('heal_admin'), '{}') s) x));
select test.ok('6 an incident shows what was tried', (select bool_or(jsonb_array_length(i -> 'tried') = 2) from jsonb_array_elements(app.heal_status(test.id('heal_admin'), '{"limit": 200}') -> 'incidents') i));
select test.throws('6 a non-Admin cannot read it', format($$select app.heal_status(%L, '{}')$$, test.id('heal_sales')), 'Only an Admin');
select test.throws('6 ...nor through the door', format($$select app.door(%L, 'aal2', 'admin_read', 'heal_status', '{}')$$, test.id('heal_sales')), null);
select test.throws('6 a non-Admin cannot switch a fix', format($$select app.heal_playbook_toggle(%L, jsonb_build_object('id', %L, 'enabled', false))$$, test.id('heal_sales'),
  (select id from heal_playbooks where key = 'test.heal-a')), 'Only an Admin');
select test.throws('6 ...nor save one', format($$select app.heal_save_fix(%L, jsonb_build_object('incident', %L, 'action', 'release_locks'))$$, test.id('heal_sales'),
  (test.heal_inc('site_error:/heal-c')).id), 'Only an Admin');
select test.throws('6 ...nor resolve an incident', format($$select app.heal_resolve(%L, jsonb_build_object('incident', %L, 'note', 'x'))$$, test.id('heal_sales'),
  (test.heal_inc('site_error:/heal-c')).id), 'Only an Admin');
select test.eq('6 the door hands the Admin the read', (select app.door(test.id('heal_admin'), 'aal2', 'admin_read', 'heal_status', '{}') ? 'playbooks'), true);
select test.ok('6 browsers never call the engine or read the tables directly',
  not has_function_privilege('authenticated', 'app.job_heal(timestamptz)', 'execute') and not has_function_privilege('anon', 'app.heal_status(uuid, jsonb)', 'execute')
  and not has_table_privilege('anon', 'heal_incidents', 'select') and not has_table_privilege('authenticated', 'heal_playbooks', 'update'));
select test.lives('6 the Admin resolves what is left', format($$select app.heal_resolve(%L, jsonb_build_object('incident', %L, 'note', 'Test done'))$$, test.id('heal_admin'),
  (test.heal_inc('site_error:/heal-c')).id));

-- the test alerts' phone pushes are not left in the queue for the suites after this one
update push_outbox set status = 'skipped', last_error = 'test: self-healing suite'
 where status = 'queued' and notification_id in (select n.id from notifications n where n.entity_id in (select id from heal_incidents union select id from heal_playbooks));

-- the test playbooks leave the library (their attempts keep their history)
delete from heal_playbooks where key like 'test.heal-%' or created_by = test.id('heal_admin');

-- 99: REQ-795 hotfix (6230): a section added to a path never holds a person who had finished the rest of it.
select test.eq('a pair with no row is not passed', (select app.academy_passed(gen_random_uuid(), (select id from academy_sections where slug = 'r795-meetings'))), false);
insert into academy_grandfathered (user_id, section_id) select test.id('heal_admin'), id from academy_sections where slug = 'r795-meetings' on conflict do nothing;
select test.eq('a grandfathered pair is passed', app.academy_passed(test.id('heal_admin'), (select id from academy_sections where slug = 'r795-meetings')), true);

-- 7421: the rule in one function, for an approved field person with one section open and one with two open
select test.mk_user('gf_done', 'field');
select test.mk_user('gf_part', 'field');
update staff_profiles set onboarding_approved_at = now(), functions = array['field'], whatsapp_joined = array['team'], is_active = true where user_id in (test.id('gf_done'), test.id('gf_part'));
insert into academy_sections (slug, title) values ('test-gf-new', 'A new section');
insert into academy_path_sections (path_code, section_id, sort) select 'field', id, 9999 from academy_sections where slug = 'test-gf-new';
insert into academy_grandfathered (user_id, section_id)
select u, p.section_id from unnest(array[test.id('gf_done'), test.id('gf_part')]) u cross join academy_path_sections p
 where p.path_code = 'field' and p.section_id <> (select id from academy_sections where slug = 'test-gf-new') on conflict do nothing;
delete from academy_grandfathered where user_id = test.id('gf_part') and section_id = (select section_id from academy_path_sections where path_code = 'field' and sort < 9999 order by sort limit 1);
select app.academy_grandfather('test-gf-new');
select test.ok('REQ-795 a new section: staff who had finished do not need it, a person part way does',
  app.academy_passed(test.id('gf_done'), (select id from academy_sections where slug = 'test-gf-new'))
  and not app.academy_passed(test.id('gf_part'), (select id from academy_sections where slug = 'test-gf-new')));
delete from academy_sections where slug = 'test-gf-new';

-- 7447 (REQ-1303): an Academy update never makes staff take it again: two sections in one insert, two practice runs, a run
-- given to one more path, a new text, a changed and a new question, a higher pass mark. A person part way takes the new parts.
insert into academy_attempts (user_id, section_id, correct, total, score_bps, passed)
select test.id('gf_done'), section_id, 9, 10, 9000, true from academy_path_sections where path_code = 'field';
insert into academy_practice_done (user_id, run_code, mode, mistakes, seconds) select test.id('gf_done'), code, 'own', 0, 60 from academy_practice_runs where 'field' = any (paths);
create function test.gf_state() returns text language sql as $$
  select app.academy_done(test.id('gf_done')) || '/' || (app.academy_counts(test.id('gf_done')) ->> 'passed' = app.academy_counts(test.id('gf_done')) ->> 'total') || '/' || app.academy_done(test.id('gf_part'))
$$;
select test.eq('REQ-1303 before the update: one finished, one part way', test.gf_state(), 'true/true/false');
update staff_profiles set onboarding_approved_at = null where user_id = test.id('gf_done');
insert into academy_sections (slug, title) values ('test-gf-a', 'New a'), ('test-gf-b', 'New b');
insert into academy_path_sections (path_code, section_id, sort) select 'field', id, 9000 + row_number() over (order by slug) from academy_sections where slug like 'test-gf-_';
insert into academy_practice_runs (code, title, paths, sort) values ('test_gf_a', 'A', array['field'], 900), ('test_gf_b', 'B', array['field'], 901), ('test_gf_c', 'C', array['cs'], 902);
update academy_practice_runs set paths = array['cs', 'field'] where code = 'test_gf_c';
select test.eq('REQ-1303 two new sections, two new runs and a run given to the path: still finished', test.gf_state(), 'true/true/false');
select test.eq('REQ-1303 the page shows them as new and optional to the one, required to the other',
  (select string_agg((s ->> 'new_optional') || ':' || (s ->> 'passed'), ' ' order by u, s ->> 'slug') from unnest(array['gf_done', 'gf_part']) u, jsonb_array_elements(app.academy_path_progress(test.id(u), 'field') -> 'sections') s
    where s ->> 'slug' like 'test-gf-_'), 'true:true true:true false:false false:false');
select test.eq('REQ-1303 the runs too', (select string_agg(r ->> 'required', ' ' order by r ->> 'code') from jsonb_array_elements(app.academy_practice(test.id('gf_done')) -> 'runs') r where r ->> 'code' like 'test_gf_%'), 'false false false');
begin;
update academy_sections set title = title || ' (new)', blurb = 'Changed', updated_at = now();
update academy_lessons set title = left('New: ' || title, 100), updated_at = now();
update academy_questions set prompt = left('Changed: ' || prompt, 400), answer = case when options ->> 0 is distinct from joke then 0 else 1 end, updated_at = now() where section_id in (select section_id from academy_path_sections where path_code = 'field');
insert into academy_questions (section_id, sort, prompt, options, answer) select section_id, 990, 'A new question', '["a", "b"]', 1 from academy_path_sections where path_code = 'field';
update program_settings set academy_pass_bps = 10000;
select test.gf_state() as gf_after \gset
rollback;
select test.eq('REQ-1303 new texts, lessons, questions and a higher pass mark: still finished', :'gf_after', 'true/true/false');
delete from academy_practice_runs where code like 'test_gf_%';
-- a new path's first sections: a person who had no section before has finished nothing, so nothing is skipped for them
begin;
create temp table gf_old as select * from academy_path_sections where path_code = 'field';
delete from academy_grandfathered where user_id = test.id('gf_part');
delete from academy_path_sections where path_code = 'field';
insert into academy_path_sections select * from gf_old;
select (select count(*) from academy_grandfathered where user_id = test.id('gf_part')) as gf_skipped \gset
rollback;
select test.eq('REQ-1303 a path filled at once: a person who never passed is not finished', :gf_skipped, 0);
delete from academy_sections where slug like 'test-gf-_';
-- Sales opens on the basics: a new basic section does not close it again
select test.mk_user('gf_sales', 'va', 'sales');
insert into academy_attempts (user_id, section_id, correct, total, score_bps, passed)
select test.id('gf_sales'), ps.section_id, 9, 10, 9000, true from academy_path_sections ps where ps.path_code = any (app.academy_paths_of(test.id('gf_sales'))) and app.academy_is_core(ps.path_code, ps.section_id);
select test.eq('REQ-1303 Sales past the basics', app.academy_done_pre6030(test.id('gf_sales')), true);
insert into academy_sections (slug, title) values ('test-gf-a', 'New a'), ('test-gf-b', 'New b');
insert into academy_path_sections (path_code, section_id, sort) select p, s.id, case s.slug when 'test-gf-a' then 0 else 9001 end from unnest(app.academy_paths_of(test.id('gf_sales'))) p, academy_sections s where s.slug like 'test-gf-_';
select test.eq('REQ-1303 a new basic section does not close the Sales portal; a later one is still theirs to take',
  app.academy_done_pre6030(test.id('gf_sales')) || '/' || (select string_agg(app.academy_passed(test.id('gf_sales'), id)::text, ' ' order by slug) from academy_sections where slug like 'test-gf-_'), 'true/true false');
delete from academy_sections where slug like 'test-gf-_';

-- 99_req829_busy_errors: the promo job and the "busy" errors of Dec 6 (6210).

-- ================================================================ 1. a promo's post sits beside the daily seasonal post
delete from social_drafts where slot_date = app.local_date(now());
insert into social_drafts (slot_date, kind, caption, status, source) values (app.local_date(now()), 'seasonal', 'The daily post', 'draft', 'auto');
insert into promo_calendar (slug, name, kind, starts_on, ends_on, discount_bps, reward_cents)
values ('test-829-sale', 'Test 829 sale', 'sale', app.local_date(now()), app.local_date(now()) + 3, 1000, 0);
select test.eq('1 a promo goes live although the daily seasonal post already holds the day',
  (select app.promo_go(p, now()) is not null from promo_calendar p where p.slug = 'test-829-sale'), true);
select test.eq('1 its post is a custom draft by staff, beside the daily post',
  (select count(*)::int from social_drafts where slot_date = app.local_date(now()) and kind = 'custom' and source = 'staff' and caption like 'Test 829 sale at CarmaCars%'), 1);
select test.eq('1 the daily post is untouched', (select count(*)::int from social_drafts where slot_date = app.local_date(now()) and kind = 'seasonal' and source = 'auto'), 1);

-- 7599 (REQ-669): the email's words, and the To do for an event whose dates nobody entered
select test.eq('7599 a sale is written in small letters in the email', (select c.payload ->> 'lead_text' from marketing_campaigns c join promo_calendar p on p.id = c.promo_id where p.slug = 'test-829-sale'),
  'our test 829 sale offer is on. Use the code below on any car.');
select test.eq('7599 the next usual month: this month counts, a past month is next year, no month is null',
  app.event_month_next('July and August', date '2026-07-20') || '/' || app.event_month_next('May to October', date '2026-07-20') || '/' || coalesce(app.event_month_next('through the year', date '2026-07-20')::text, 'null'),
  '2026-07-01/2027-05-01/null');
create temp table t7599 as select slug, starts_on, ends_on, usual_months from seo_events where slug in ('tiff', 'cne');
update seo_events set starts_on = null, ends_on = null, usual_months = to_char(app.local_date(now()) + 60, 'FMMonth') where slug = 'tiff';
update seo_events set starts_on = null, ends_on = null, usual_months = to_char(app.local_date(now()) + 200, 'FMMonth') where slug = 'cne';
delete from tasks where dedupe_key = 'promo_calendar_settings';
select app.job_promo_calendar(now());
select test.eq('7599 the To do names the event held in two months, not the one far off',
  (select (detail like '%(TIFF)%') || '/' || (detail like '%(CNE)%') from tasks where dedupe_key = 'promo_calendar_settings' and status = 'open'), 'true/false');
update seo_events e set starts_on = x.starts_on, ends_on = x.ends_on, usual_months = x.usual_months from t7599 x where x.slug = e.slug;
drop table t7599;

-- a promo whose email day passed weeks ago is not sent late
insert into promo_calendar (slug, name, kind, starts_on, ends_on, discount_bps, reward_cents)
values ('test-829-late', 'Test 829 late', 'sale', app.local_date(now()) - 30, app.local_date(now()) + 30, 1000, 0);
select test.eq('1 a live promo whose email day was 30 days ago does not go',
  (select app.promo_go(p, now()) is null from promo_calendar p where p.slug = 'test-829-late'), true);

-- ================================================================ 2. the known fixes
select test.eq('2 the database-busy fix matches the friendly busy text of a page',
  (select 'The system was busy and nothing was changed. Try again in a moment. If it happens again, tell the office: reference E-PROEYL.' ~* match_pattern
     from heal_playbooks where key = 'site-error.db-busy'), true);
select test.eq('2 it matches a pool timeout and a gave-up call too',
  (select 'Timed out acquiring connection from connection pool.' ~* match_pattern and 'Database call fleet gave up: the database is busy' ~* match_pattern
     from heal_playbooks where key = 'site-error.db-busy'), true);
select test.eq('2 it does not match an ordinary error',
  (select 'Cannot read properties of undefined (reading ''kind'')' ~* match_pattern from heal_playbooks where key = 'site-error.db-busy'), false);
select test.eq('2 both fixes use a whitelisted action',
  (select count(*)::int from heal_playbooks p join heal_actions a on a.key = p.action
    where p.key in ('site-error.db-busy', 'server.db-pool') and a.key = 'reset_db_connections' and p.builtin and p.enabled), 2);
select test.eq('2 the pool alerts of the heal agent match the server fix',
  (select 'db_pool_busy' ~ match_key and 'db_pool_timeouts' ~ match_key and 'db_connections' !~ match_key from heal_playbooks where key = 'server.db-pool'), true);

-- REQ-561 (8035): the Admins are told when the database runs out of room, once, also while the fix deals with it
create function pg_temp.strain(p_key text, p_now timestamptz) returns void language plpgsql as $f$
begin
  perform app.heal_agent_tick(jsonb_build_object('problems', case when p_key is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('key', p_key, 'title', 'Test', 'detail', 'Test', 'state', 'busy')) end));
  perform app.job_heal(p_now);
end $f$;
select pg_temp.strain('db_pool_busy', now());
select test.eq('REQ-561 told at the first check, with the fix already asked for, and it opens the incident',
  (select string_agg(format('%s|%s|%s', e.code, e.payload ->> 'alert_title', (e.payload ->> 'path_admin' = '/admin/self-healing#incident-' || i.number) and i.attempts = 1), ';')
     from app_events e join heal_incidents i on i.id = e.entity_id where e.payload ->> 'rule' = 'server_strain'), 'staff_alert_urgent|The database is almost full|t');
select app.process_events(100000);
select test.ok('REQ-561 an Admin has it in the app', exists (select 1 from notifications n join app_events e on e.id = n.event_id where e.payload ->> 'rule' = 'server_strain' and app.user_is_admin(n.user_id)));
select pg_temp.strain('db_pool_timeouts', now() + interval '1 minute');
select test.eq('REQ-561 the same trouble under its other name is not told again', (select count(*) from app_events where payload ->> 'rule' = 'server_strain'), 1::bigint);
select pg_temp.strain(null, now() + interval '2 minutes');
select pg_temp.strain('crawler_slow', now() + interval '3 minutes');
select test.eq('REQ-561 another server problem is not this alert', (select count(*) from app_events where payload ->> 'rule' = 'server_strain'), 1::bigint);
select pg_temp.strain(null, now() + interval '4 minutes');
update push_outbox set status = 'skipped', last_error = 'test: self-healing suite'
 where status = 'queued' and notification_id in (select n.id from notifications n where n.entity_id in (select id from heal_incidents));

-- REQ-1201 (7219): Leads not followed up counts leads a person sent, not the site's own notices. Fixtures "lf".
insert into leads (kind, name, email, source, status, created_at) values
  ('contact', 'Lf Real', 'lf.real@example.test', 'email', 'new', now() - interval '5 days'),
  ('other', 'Lf Form', 'lf.form@example.test', 'unfinished_form', 'new', now() - interval '5 days'),
  ('other', 'Lf Game', 'lf.game@example.test', 'discount_game', 'new', now() - interval '5 days'),
  ('contact', 'Lf Offer', 'lf.offer@example.test', 'expired_offer', 'new', now() - interval '5 days');

select test.ok('a lead who emailed is counted',
  exists (select 1 from jsonb_array_elements(app.data_health() -> 'checks') c, jsonb_array_elements(c -> 'items') i
           where c ->> 'key' = 'lead_followup' and i ->> 'text' like 'Lf Real%'));
select test.ok('the site''s own notices are not counted',
  not exists (select 1 from jsonb_array_elements(app.data_health() -> 'checks') c, jsonb_array_elements(c -> 'items') i
               where c ->> 'key' = 'lead_followup' and (i ->> 'text' like 'Lf Form%' or i ->> 'text' like 'Lf Game%' or i ->> 'text' like 'Lf Offer%')));

-- REQ-1295 (7441): answered leads are not counted, repeat sample requests count once, the model names are read. Fixtures "dh".
insert into leads (kind, name, email, phone, source, status, created_at, handled_at) values
  ('contact', 'Dh Handled', 'dh.handled@example.test', null, 'email', 'new', now() - interval '5 days', now() - interval '1 day'),
  ('contact', 'Dh Texted', 'dh.texted@example.test', '+14165550191', 'email', 'new', now() - interval '5 days', null),
  ('sample_car', 'Dh Sample', 'dh.sample@example.test', '+14165550192', 'web', 'new', now() - interval '5 days', null),
  ('sample_car', 'Dh Sample', 'dh.sample@example.test', '+14165550192', 'web', 'new', now() - interval '4 days', null);
insert into phone_threads (number, match_kind) values ('+14165550191', 'unknown') on conflict (number) do nothing;
insert into phone_activity (thread_id, kind, direction, body, started_at)
  select id, 'text', 'out', 'On our way', now() - interval '4 days' from phone_threads where number = '+14165550191';

select test.ok('a handled or already texted lead is not counted',
  not exists (select 1 from jsonb_array_elements(app.data_health() -> 'checks') c, jsonb_array_elements(c -> 'items') i
               where c ->> 'key' = 'lead_followup' and (i ->> 'text' like 'Dh Handled%' or i ->> 'text' like 'Dh Texted%')));
select test.ok('one person who asked twice for a sample car is one line',
  (select count(*) = 1 and bool_and(i ->> 'text' like '%asked 2 times%') from jsonb_array_elements(app.data_health() -> 'checks') c, jsonb_array_elements(c -> 'items') i
    where c ->> 'key' = 'sample_requests' and i ->> 'text' like 'Dh Sample%'));
select test.ok('the total is the sum of the checks',
  (select (d ->> 'issues')::int = (select sum((c ->> 'count')::int) from jsonb_array_elements(d -> 'checks') c) from app.data_health() d));
select test.ok('the model names are read',
  app.car_model_family('BMW', 'M440', 'M-Sport') ->> 'model' = '4 Series' and app.car_model_family('BMW', '3', 'Series') ->> 'model' = '3 Series'
  and app.car_model_family('BMW', 'X5M', null) ->> 'model' = 'X5 M' and app.car_model_family('BMW', 'X4M40', null) ->> 'trim' = 'M40'
  and app.car_model_family('Mercedes-Benz', 'GTS', null) ->> 'trim' = 'GT S' and app.car_model_family('Mercedes-Benz', 'Maybach', 'Sedan') ->> 'model' = 'S-Class'
  and app.car_model_family('BMW', 'M440i', 'Gran Coupe') ->> 'model' = '4 Series');

-- ================================================================ REQ-1405 (7766): a rollback's incident closes once a newer build has run for an hour
insert into heal_incidents (fingerprint, source, key, title, state, status, keep_open, escalated_at, evidence, first_seen, last_seen)
select 'server:deploy_errors:h1405' || x, 'server', 'deploy_errors', 'Errors after the deploy of ' || x, 'spike', 'escalated', true, now() - interval '2 days',
       jsonb_build_object('tag', x, 'previous', 'h1405old'), now() - interval '2 days', now() - interval '2 days' from unnest(array['h1405bad', 'h1405now']) x;
create temp table h1405 as select web_tag, deployed_at from heal_server_state;
insert into heal_server_state (web_tag) select 'h1405now' where not exists (select 1 from heal_server_state);
update heal_server_state set web_tag = 'h1405now', deployed_at = now() - interval '10 minutes';
select app.job_heal(now());
select test.eq('REQ-1405 a newer build that just started closes nothing',
  (select string_agg(status, ',' order by fingerprint) from heal_incidents where fingerprint like 'server:deploy_errors:h1405%'), 'escalated,escalated');
update heal_server_state set deployed_at = now() - interval '61 minutes';
select app.job_heal(now());
select test.eq('REQ-1405 the bad build is gone: healed; the bad build still runs: kept',
  (select string_agg(status, ',' order by fingerprint) from heal_incidents where fingerprint like 'server:deploy_errors:h1405%'), 'healed,escalated');
update heal_incidents set status = 'healed', healed_at = now(), healed_by = 'staff', keep_open = false where fingerprint like 'server:deploy_errors:h1405%' and status <> 'healed';
update heal_server_state set web_tag = (select web_tag from h1405), deployed_at = (select deployed_at from h1405);

-- ================================================================ REQ-1373: a page error that only paused keeps its report open
select test.heal_errors('/heal-quiet', 15);
select app.job_heal(now());
delete from client_errors where path = '/heal-quiet';
select app.job_heal(now() + interval '20 minutes');
select app.heal_close_reports(now() + interval '3 hours');
select test.eq('REQ-1373 an escalated page error that went quiet by itself leaves its report open',
  (select format('%s|%s|%s', i.status, i.healed_by, b.status) from heal_incidents i join bug_reports b on b.id = i.bug_report_id where i.fingerprint = 'site_error:/heal-quiet'),
  'healed|itself|new');
update bug_reports set status = 'fixed', fixed_in = 'self-healing', status_changed_at = now() - interval '1 day'
 where id = (test.heal_inc('site_error:/heal-quiet')).bug_report_id;
select app.heal_close_reports(now() + interval '3 hours');
select test.eq('REQ-1373 a report closed by itself opens again when the problem was seen after the close',
  (select status from bug_reports where id = (test.heal_inc('site_error:/heal-quiet')).bug_report_id), 'triaged');
update heal_incidents set healed_by = 'playbook' where fingerprint = 'site_error:/heal-quiet';
update bug_reports set context = context || '{"kept_open": true}' where id = (test.heal_inc('site_error:/heal-quiet')).bug_report_id;
select app.heal_close_reports(now() + interval '5 hours');
select test.eq('REQ-1373 a report a person or a migration kept open is never closed by the sweep',
  (select status from bug_reports where id = (test.heal_inc('site_error:/heal-quiet')).bug_report_id), 'triaged');

-- 99_req1568_site_faults_quiet (8057): faults the site or a thread fixes ring no Admin; machine texts wait for no answer.
select test.suite('99 req1568 site faults are quiet');
select test.mk_user('quiet_admin', 'admin');

create function pg_temp.escalate(p_source text, p_key text) returns text language plpgsql as $$
declare v uuid;
begin
  insert into heal_incidents (fingerprint, source, key, title, detail, status)
  values ('quiet:' || p_source || p_key, p_source, p_key, 'Quiet test ' || p_key, 'quiet test', 'open') returning id into v;
  perform app.heal_escalate(v, 'No safe fix is known for it.');
  return (select format('%s|%s|%s', (select count(*) from tasks t where t.related_id = v),
                        (select count(*) from bug_reports b where b.context ->> 'incident' = v::text),
                        (select count(*) from app_events e where e.payload ->> 'rule' = 'self_heal_escalated' and e.entity_id = v)));
end $$;
select test.eq('a Google 404 is filed and rings nobody', pg_temp.escalate('gsc', 'car_page'), '1|1|0');
select test.eq('a busy crawler is filed and rings nobody', pg_temp.escalate('server', 'crawler_busy'), '1|1|0');
select test.eq('a website that is down still rings', pg_temp.escalate('server', 'web_unhealthy'), '1|1|1');

select test.ok('a sign-in notice and a shop receipt come from a machine',
  app.sender_is_automated('+12175550100', '[Airwallex] We noticed a new login from: Toronto. Login time was 9:37pm')
  and app.sender_is_automated('+16175550100', 'Receipt for Order #46 at a cafe: https://example.test/r'));
select test.ok('a person who writes about a receipt is not a machine',
  not app.sender_is_automated('+14165550100', 'Can I get the receipt for my order?'));
select test.ok('"Respect" asks nothing, a question still does',
  app.message_is_closing('Respect.') and not app.message_is_closing('With respect, where is my deposit?'));
select test.eq('the agents own faults go to the tech queue',
  (select count(*) from task_rules where task_type in ('follow_ups_late', 'agent_over_person') and queue = 'tech'), 2::bigint);

-- a question about money has answers to tap, and answering it leaves its To do for the approval
insert into tasks (queue, task_type, title) values ('finance', 'agent_handback', 'quiet money to do');
insert into agent_escalations (role, source, source_ref, title, detail) values ('finance', 'staff', null, 'quiet money', 'quiet money');
select app.agent_question_open(e, 'Refund them $50?', 'money_out', null, (select id from tasks where title = 'quiet money to do'))
  from agent_escalations e where e.title = 'quiet money';
select test.ok('the money question has answers to tap',
  (select jsonb_array_length(options) >= 2 and allow_text from agent_questions where money_task_id = (select id from tasks where title = 'quiet money to do')));
select app.agent_question_answer(test.id('quiet_admin'), id, 'go', null, 'web') from agent_questions where money_task_id = (select id from tasks where title = 'quiet money to do');
select test.eq('an Admin''s tap answers it and the To do stays open',
  (select q.status || '|' || t.status from agent_questions q join tasks t on t.id = q.money_task_id where t.title = 'quiet money to do'), 'answered|open');
select test.eq('an unconfirmed job rings no Admin', (select who::text from staff_alert_rules where rule = 'field_job_not_covered'), '{assigned,fn:fleet}');
