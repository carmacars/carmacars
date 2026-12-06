-- 99: migration 0802 (release 34, part N): the academy gate. A new hire opens only the academy, the guide, their profile and
-- Welcome until every section of their path is passed (each quiz at 80%, retakes allowed); an Admin waives it for one
-- person with a reason; the content of releases 33 and 34 is on the paths of the roles that use it, with a quiz per
-- section; a guide chapter published again flags the sections written from it. Fixtures start with "zag"; example.test only.
select test.suite('99 r34n academy gate (0802)');
grant usage on schema test to service_role;

select test.mk_user('zag_admin', 'admin');
select test.mk_user('zag_cs', 'va', 'cs');
select test.mk_user('zag_field', 'field');
select test.mk_user('zag_other', 'va', 'cs');
update program_settings set academy_gate = true;
select app.academy_enroll(test.id('zag_cs'), test.id('zag_admin'), 'hire', now());
select app.academy_enroll(test.id('zag_field'), test.id('zag_admin'), 'hire', now());
select app.academy_enroll(test.id('zag_other'), test.id('zag_admin'), 'hire', now());
select test.mk_user('zag_old', 'va', 'cs');
-- REQ-786 (6030): the portal also waits for the practice runs; this file tests the sections, so the runs are done here
insert into academy_practice_done (user_id, run_code, mode, mistakes, seconds)
select u, r.code, 'own', 0, 60 from unnest(array[test.id('zag_cs'), test.id('zag_field'), test.id('zag_other'), test.id('zag_old')]) u cross join academy_practice_runs r on conflict do nothing;
create function test.zag_locked(p text) returns boolean language sql as $$ select (app.my_roles(test.id(p)) ->> 'academy_locked')::boolean $$;

-- ================================================================ 1. the gate
select test.eq('gate: a new customer service hire is held', test.zag_locked('zag_cs'), true);
select test.eq('gate: a new field hire is held', test.zag_locked('zag_field'), true);
select test.eq('gate: an Admin is never held', test.zag_locked('zag_admin'), false);
select test.eq('gate: staff already working, with no enrollment from Hire or an Admin, are never held (0840)', test.zag_locked('zag_old'), false);

-- ================================================================ 2. the content of releases 33 and 34
select test.eq('content: the four new sections are on the paths of the roles that use them',
  (select string_agg(s.slug || ':' || (select string_agg(ps.path_code, ',' order by ps.path_code) from academy_path_sections ps where ps.section_id = s.id), ' ' order by s.slug)
     from academy_sections s where s.slug in ('new-r33-bookings', 'new-r33-money', 'new-r33-photos', 'new-r34-caller-notes')),
  'new-r33-bookings:admin,cs,field,fleet,sales_in_person,sales_remote new-r33-money:admin,finance new-r33-photos:admin,cs,fleet new-r34-caller-notes:admin,cs,sales_in_person,sales_remote');
select test.eq('content: every section of every path has lessons and a quiz', (select count(*) from academy_path_sections ps
  where not exists (select 1 from academy_questions q where q.section_id = ps.section_id) or not exists (select 1 from academy_lessons l where l.section_id = ps.section_id)), 0::bigint);
select test.eq('content: each new section names the guide chapters it was written from', (select count(*) from academy_sections where slug like 'new-r3%' and slug in ('new-r33-bookings', 'new-r33-money', 'new-r33-photos', 'new-r34-caller-notes') and cardinality(guide_refs) > 0), 4::bigint);
select test.eq('content: no vendor names in the new sections', (select count(*) from academy_lessons l join academy_sections s on s.id = l.section_id
  where s.slug in ('new-r33-bookings', 'new-r33-money', 'new-r33-photos', 'new-r34-caller-notes') and l.scenes::text ~* '(google|stripe|quo\M|openphone|cloudflare|claude)'), 0::bigint);

-- ================================================================ 3. passing: 90% (1154), retakes
-- 5170: the basics (the first 5 sections of customer service) open the portal: the first four passed; then the fifth one's quiz
insert into academy_attempts (user_id, section_id, correct, total, score_bps, passed)
select test.id('zag_cs'), ps.section_id, 1, 1, 10000, true from academy_path_sections ps where ps.path_code = 'cs' and ps.sort <= 4;
select test.eq('passing: one basics section left, still held', test.zag_locked('zag_cs'), true);
-- 1154: the quiz is started first (its reading time and cooldown have a suite of their own: off here)
update program_settings set academy_read_wpm = 0, academy_fail_cooldown_minutes = 0 where id = (app.settings()).id;
create function test.zag_quiz(p_right integer) returns jsonb language sql as $$
  select app.academy_quiz_start(test.id('zag_cs'), '{"section": "documents-and-signing"}');
  select app.academy_quiz_submit(test.id('zag_cs'), jsonb_build_object('section', 'documents-and-signing', 'answers',
    (select jsonb_object_agg(q.id::text, case when q.sort <= p_right then q.answer else (q.answer + 1) % jsonb_array_length(q.options) end)
       from academy_questions q join academy_sections s on s.id = q.section_id where s.slug = 'documents-and-signing'))) $$;
select test.eq('passing: 3 of 5 right (60%) is not a pass', (select (x ->> 'passed') || '/' || (x ->> 'score_bps') from test.zag_quiz(3) x), 'false/6000');
select test.eq('passing: still held after a failed quiz', test.zag_locked('zag_cs'), true);
select test.eq('passing: 4 of 5 (80%) is under the 90% mark (1154)', (select (x ->> 'passed') || '/' || (x ->> 'score_bps') from test.zag_quiz(4) x), 'false/8000');
select test.eq('passing: a retake with 5 of 5 passes', (select (x ->> 'passed') || '/' || (x ->> 'score_bps') from test.zag_quiz(5) x), 'true/10000');
select test.eq('passing: the basics alone keep customer service held (the owner, Nov 27 15:05: the full academy)', test.zag_locked('zag_cs'), true);
-- 5070: the 3 of 5 was a first check held for its one fix; the 4 of 5 was that fix (graded), then the 5 of 5
select test.eq('passing: the two graded attempts are kept', (select count(*) from academy_attempts a join academy_sections s on s.id = a.section_id where a.user_id = test.id('zag_cs') and s.slug = 'documents-and-signing'), 2::bigint);

insert into academy_attempts (user_id, section_id, correct, total, score_bps, passed)
select test.id('zag_cs'), ps.section_id, 1, 1, 10000, true from academy_path_sections ps where ps.path_code = any (app.academy_paths_of(test.id('zag_cs')))
   and not app.academy_passed(test.id('zag_cs'), ps.section_id);
select test.eq('passing: the full academy passed opens the portal', test.zag_locked('zag_cs'), false);

-- ================================================================ 4. the waiver
select test.throws('waiver: staff cannot waive', format($$ select app.door(%L, 'aal2', 'admin_do', 'academy_waive', jsonb_build_object('user_id', %L, 'reason', 'experienced')) $$, test.id('zag_other'), test.id('zag_field')), '%Admin%');
select test.throws('waiver: an Admin gives a reason', format($$ select app.door(%L, 'aal2', 'admin_do', 'academy_waive', jsonb_build_object('user_id', %L)) $$, test.id('zag_admin'), test.id('zag_field')), '%reason%');
select test.throws('waiver: refused before 6 sections are passed (REQ-663)', format($$ select app.door(%L, 'aal2', 'admin_do', 'academy_waive', jsonb_build_object('user_id', %L, 'reason', 'Ten years of handovers elsewhere')) $$, test.id('zag_admin'), test.id('zag_field')), '%6 academy sections%');
select test.eq('waiver: the person stays held', test.zag_locked('zag_field'), true);
select test.eq('waiver: the passed count is a number', app.academy_passed_count(test.id('zag_field')) >= 0, true);

-- ================================================================ 5. Welcome
create table test.zag_t as select app.raise_task(p_type => 'first_day', p_title => 'First day: read your guide', p_detail => 'Guide in your portal', p_related_table => 'users', p_related_id => test.id('zag_field'),
  p_due_at => now(), p_priority => 'normal', p_dedupe => 'zag:first', p_queue => 'fleet', p_created_by => test.id('zag_admin')) as id;
update tasks set assigned_to = test.id('zag_field') where id = (select id from test.zag_t);
create table test.zag_w as select app.door(test.id('zag_field'), 'aal2', 'ops_read', 'staff_welcome', '{}'::jsonb) as j;
select test.eq('welcome: the steps in order (r48 FE: the agreement first, then the academy; 1154: the approval after the team group; 1770: a field person''s availability after the agreement)', (select string_agg(x ->> 'key', ',') from test.zag_w, jsonb_array_elements(j -> 'steps') x), 'welcome,profile,agreement,academy,availability,team,approval,tasks,pay,birthday'); -- r48 FE: the agreement comes right after the profile; R51 (5205): pay details last
select test.eq('welcome: a field hire, held, with the academy not done and the first task open',
  (select (j ->> 'portal') || '/' || (j ->> 'locked') || '/' || (j #>> '{steps,3,done}') || '/' || (j #>> '{steps,7,done}') || '/' || jsonb_array_length(j #> '{steps,7,tasks}') from test.zag_w), 'field/true/false/false/1');
select test.throws('welcome: nobody ticks another person''s task', format($$ select app.door(%L, 'aal2', 'ops_do', 'staff_welcome_task', jsonb_build_object('id', %L)) $$,
  test.id('zag_other'), (select id from test.zag_t)), '%not one of your%');
select app.door(test.id('zag_field'), 'aal2', 'ops_do', 'staff_welcome_task', jsonb_build_object('id', (select id from test.zag_t)));
select test.eq('welcome: the hire ticks off their own first task', (select app.staff_welcome(test.id('zag_field')) #>> '{steps,6,done}'), 'true');

-- ================================================================ 6. kept up to date with the guides
-- the chapter as published (the local guides are seeded outside the migrations), then published again
insert into guide_sections (portal, kind, sort_order, slug, title, body_md, published_version)
select 'va', 'chapter', 9990, 'texts-and-calls', 'Texts and calls', 'Text', 1 where not exists (select 1 from guide_sections where portal = 'va' and slug = 'texts-and-calls');
update guide_sections set published_version = coalesce(published_version, 0) + 1 where portal = 'va' and slug = 'texts-and-calls';
-- 5262 (REQ-049): nothing is queued for an Admin; the change is logged against each section written from the chapter
select test.eq('review: a guide chapter published again flags nothing', (select count(*)::int from academy_sections where review_due_at is not null), 0);
select test.eq('review: it is logged against the sections written from it',
  (select string_agg(s.slug, ',' order by s.slug) from academy_sections s where 'va/texts-and-calls' = any (s.guide_refs)
      and exists (select 1 from audit_log l where l.action = 'academy_section_guide_changed' and l.entity_id = s.id::text and l.after ->> 'guide' = 'va/texts-and-calls')),
  (select string_agg(slug, ',' order by slug) from academy_sections where 'va/texts-and-calls' = any (guide_refs)));
select test.eq('review: Admin > Academy lists nothing to review', jsonb_array_length(app.door(test.id('zag_admin'), 'aal2', 'admin_read', 'academy_reviews', '{}'::jsonb)), 0);
select test.eq('the door still answers what it did before', (select app.door(test.id('zag_cs'), 'aal2', 'ops_read', 'academy_home', '{}'::jsonb) ? 'paths'), true);

-- leave no unprocessed events for the suites after this one (99_staff_alerts counts the Admin digest)
select app.process_events(1000) >= 0 as processed;
-- 1154's settings back to their defaults for the suites after this one
update program_settings set academy_read_wpm = 200, academy_fail_cooldown_minutes = 2 where id = (app.settings()).id;

-- 5640 (REQ-557): the staff-without-alerts list runs and lists a staff member with no device
select test.eq('alerts off: the list is an array', jsonb_typeof(public.server_staff_without_alerts()), 'array');
select test.eq('alerts off: a staff member with no device is listed', (select count(*) from jsonb_array_elements(public.server_staff_without_alerts()) e where e ->> 'user_id' = test.id('zag_field')::text), 1::bigint);

-- 5640 (REQ-693): the auto-clear runs and returns its counts
select test.eq('auto clear: returns counts', (select (public.server_auto_clear_reviews() ? 'call_flags')), true);
