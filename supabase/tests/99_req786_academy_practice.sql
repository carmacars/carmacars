-- 99: migration 6030 (REQ-786). The academy's practice runs: each role's runs, the one row a run writes (nothing else: no
-- booking, payment, message, text or renter notice), the portal held until every run of the person's paths is done, staff who
-- passed before 6030 not held, Admins (and so the role agents, Admin accounts) never held, the reads that carry the runs.
-- Fixtures start with "rp786".
select test.suite('99 REQ-786 academy practice runs (6030)');

select test.mk_user('rp786_admin', 'admin');
select test.mk_user('rp786_cs', 'va', 'cs');
select test.mk_user('rp786_fin', 'va', 'finance');
select test.mk_user('rp786_field', 'field');
select test.mk_user('rp786_renter', 'renter');
update staff_profiles set onboarding_exempt = false, agreement_waived_at = now(), agreement_waived_by = test.id('rp786_admin'), agreement_waived_reason = 'Signed on paper',
       whatsapp_joined = array['team'], onboarding_approved_at = now(), onboarding_approved_by = test.id('rp786_admin'), birthday_month = 1, birthday_day = 1
 where user_id in (test.id('rp786_cs'), test.id('rp786_fin'), test.id('rp786_field'));
update program_settings set academy_gate = true, staff_onboarding_gate = true where id = (app.settings()).id;
insert into academy_enrollments (user_id, path_code, source, gate, lock_from)
select u, c, 'hire', true, now() - interval '1 day' from (values (test.id('rp786_cs')), (test.id('rp786_fin')), (test.id('rp786_field'))) v(u), unnest(app.academy_paths_of(u)) c
on conflict do nothing;
-- every section passed (the quizzes are other files' business)
insert into academy_attempts (user_id, section_id, correct, total, score_bps, passed)
select u, ps.section_id, 1, 1, 10000, true from (values (test.id('rp786_cs')), (test.id('rp786_fin')), (test.id('rp786_field'))) v(u)
  join academy_path_sections ps on ps.path_code = any (app.academy_paths_of(u));

create function pg_temp.dr(p_user text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb language sql as
$$ select public.door(test.id(p_user), 'aal2', p_call, p_name, p) $$;
create function pg_temp.finish(p_user text, p_run text, p_mode text default 'show', p_mis int default 0) returns jsonb language sql as
$$ select pg_temp.dr(p_user, 'ops_do', 'academy_practice_done', jsonb_build_object('run', p_run, 'mode', p_mode, 'mistakes', p_mis, 'seconds', 95)) $$;
create function pg_temp.codes(p jsonb, p_required boolean default null) returns text language sql as
$$ select string_agg(x ->> 'code', ',' order by ord) from jsonb_array_elements(p -> 'runs') with ordinality t(x, ord) where p_required is null or (x ->> 'required')::boolean = p_required $$;

-- ================================================================ 1. each role's runs
select test.eq('21 runs (REQ-786 screens, REQ-794 the job on both sides)', (select count(*)::int from academy_practice_runs), 21);
select test.eq('customer service: the screens, a booking per coverage, a changed offer, an extension, a late return, a lead call, a chat', pg_temp.codes(pg_temp.dr('rp786_cs', 'ops_read', 'academy_practice'), true), 'offer,request,rental,lead,book_card,book_opcf,book_plan,edit_offer,extension,late_return,lead_call,chat_reply');
select test.eq('finance: payment, deposit, expense approval, late return, tolls and tickets, return fees', pg_temp.codes(pg_temp.dr('rp786_fin', 'ops_read', 'academy_practice'), true), 'payment,deposit,approve,late_return,tolls_tickets,return_fees');
select test.eq('field: add a rental, pickup, return, expense, late return', pg_temp.codes(pg_temp.dr('rp786_field', 'ops_read', 'academy_practice'), true), 'rental,pickup,return,expense,late_return');
select test.eq('an Admin sees every run, none required, and is never held', (select jsonb_array_length(p -> 'runs') || '/' || coalesce(pg_temp.codes(p, true), '') || '/' || (p ->> 'all') || '/' || app.academy_practice_left(test.id('rp786_admin'))
  from (select pg_temp.dr('rp786_admin', 'ops_read', 'academy_practice') p) x), '21//true/0');
select test.eq('the Admin path (the role agents'' path) has no run', (select count(*)::int from academy_practice_runs where 'admin' = any (paths)), 0);
select test.throws('a renter cannot read the runs', $$ select pg_temp.dr('rp786_renter', 'ops_read', 'academy_practice') $$, 'Not allowed');

-- ================================================================ 2. the portal waits for the runs
select app.staff_onboarding_refresh(test.id('rp786_cs'));
select test.eq('every section passed, runs not done: still held', app.academy_done_pre6030(test.id('rp786_cs')) || '/' || app.academy_done(test.id('rp786_cs')) || '/' || app.academy_locked(test.id('rp786_cs'))
  || '/' || (app.my_roles(test.id('rp786_cs')) ->> 'onboarding_locked'), 'true/false/true/true');
select test.eq('the academy home carries the runs', (app.academy_home(test.id('rp786_cs')) #>> '{practice,left}'), '12');
select test.eq('Welcome''s academy step counts the runs', (select (s ->> 'practice_left') || '/' || (s ->> 'practice_total') || '/' || (s ->> 'done') from jsonb_array_elements(app.staff_welcome(test.id('rp786_cs')) -> 'steps') s where s ->> 'key' = 'academy'), '12/12/false');
select test.eq('Admin''s gate state carries the runs', jsonb_array_length(app.academy_gate_state(test.id('rp786_cs')) #> '{practice,runs}'), 12);
select test.throws('a run of another role is refused', $$ select pg_temp.finish('rp786_cs', 'pickup') $$, 'not one of yours');
select test.throws('an unknown run is refused', $$ select pg_temp.finish('rp786_cs', 'nope') $$, 'No such practice run');
select test.throws('the mode is show or own', $$ select pg_temp.finish('rp786_cs', 'offer', 'fast') $$, 'mode must be');
select test.throws('a run finished faster than anyone can play it is refused', $$ select pg_temp.dr('rp786_cs', 'ops_do', 'academy_practice_done', '{"run": "offer", "mode": "own", "mistakes": 0, "seconds": 2}') $$, 'too fast');

select app.process_events(1000);
create temp table rp786_before as select (select count(*) from bookings) b, (select count(*) from payments) p, (select count(*) from messages) m, (select count(*) from phone_outbox) t,
  (select count(*) from notification_outbox o where o.recipient_user_id is distinct from test.id('rp786_admin') and o.recipient_user_id is distinct from test.id('rp786_cs') and not exists (select 1 from user_roles r where r.user_id = o.recipient_user_id and r.role = 'admin')) o;
select test.eq('a run done: eleven left', (pg_temp.finish('rp786_cs', 'offer', 'show', 3) ->> 'left'), '11');
select pg_temp.finish('rp786_cs', 'offer', 'own', 0);
select test.eq('stored: twice, the last time on their own with no mistakes', (select times || '/' || mode || '/' || mistakes from academy_practice_done where user_id = test.id('rp786_cs') and run_code = 'offer'), '2/own/0');
select pg_temp.finish('rp786_cs', c) from unnest(array['request', 'rental', 'book_card', 'book_opcf', 'book_plan', 'edit_offer', 'extension', 'late_return', 'lead_call', 'chat_reply']) c;
select test.eq('the last run opens the academy', (select (r ->> 'left') || '/' || (r ->> 'academy_done') || '/' || (r ->> 'opened') from (select pg_temp.finish('rp786_cs', 'lead') r) x), '0/true/true');
select test.eq('the run moved onboarding on (as a passed quiz does): the portal is open', app.academy_locked(test.id('rp786_cs')) || '/' || app.staff_fully_onboarded(test.id('rp786_cs'))
  || '/' || (app.my_roles(test.id('rp786_cs')) ->> 'onboarding_locked'), 'false/true/false');
select app.process_events(1000);
select test.eq('nothing else was written: no booking, payment, message, text, or notice to anyone but Admins and the trainee (whose portal opening sends the usual staff notice)', (select (b - (select count(*) from bookings)) || '/' || (p - (select count(*) from payments))
  || '/' || (m - (select count(*) from messages)) || '/' || (t - (select count(*) from phone_outbox))
  || '/' || (o - (select count(*) from notification_outbox x where x.recipient_user_id is distinct from test.id('rp786_admin') and x.recipient_user_id is distinct from test.id('rp786_cs') and not exists (select 1 from user_roles r where r.user_id = x.recipient_user_id and r.role = 'admin'))) from rp786_before), '0/0/0/0/0');
select test.eq('Admin is told once a run (a line of the Admin digest, as a passed quiz), not again for a repeat',
  (select count(*)::int from staff_digest_items where line like 'Practice done: %' and entity_id = test.id('rp786_cs')), 12);

-- ================================================================ 3. who is not held
update staff_profiles set practice_exempt = true where user_id = test.id('rp786_fin');
select test.eq('passed before the runs existed: not held, runs still listed (not required)', app.academy_done(test.id('rp786_fin')) || '/' || coalesce(pg_temp.codes(app.academy_practice(test.id('rp786_fin')), true), '')
  || '/' || pg_temp.codes(app.academy_practice(test.id('rp786_fin'))), 'true//payment,deposit,approve,late_return,tolls_tickets,return_fees');
select test.eq('an Admin may play any run, with no alert', (pg_temp.finish('rp786_admin', 'pickup') ->> 'ok') || '/' || (select count(*) from notifications n where n.title = 'Practice done: ' || (select full_name from users where id = test.id('rp786_admin'))), 'true/0');

-- ================================================================ REQ-795 (6231): a run added later never holds finished staff
select test.mk_user('rp786_done', 'va', 'cs');
select test.mk_user('rp786_new', 'va', 'cs');
update staff_profiles set practice_exempt = false where user_id in (test.id('rp786_done'), test.id('rp786_new'));
insert into academy_enrollments (user_id, path_code, source, gate, lock_from)
select u, c, 'hire', true, now() - interval '1 day' from (values (test.id('rp786_done')), (test.id('rp786_new'))) v(u), unnest(app.academy_paths_of(u)) c on conflict do nothing;
insert into academy_attempts (user_id, section_id, correct, total, score_bps, passed)
select test.id('rp786_done'), ps.section_id, 1, 1, 10000, true from academy_path_sections ps where ps.path_code = any (app.academy_paths_of(test.id('rp786_done')));
insert into academy_practice_done (user_id, run_code, mode, mistakes, seconds)
select test.id('rp786_done'), r.code, 'show', 0, 95 from academy_practice_runs r where r.paths && app.practice_paths(test.id('rp786_done'));
insert into academy_practice_runs (code, title, paths, sort) values ('zzlater', 'A run added later', array['cs'], 99);
select test.eq('finished staff do not need a run added later', app.academy_practice_left(test.id('rp786_done')), 0);
select test.eq('a person who has done nothing does', app.academy_practice_left(test.id('rp786_new')) > 0, true);
delete from academy_practice_runs where code = 'zzlater';

-- ================================================================ REQ-504 (1061): office staff clock in and out; REQ-663 (5640): no waiver before 6 sections
select test.eq('customer service clocks in', (pg_temp.dr('rp786_cs', 'ops_do', 'va_clock_in') -> 'open') is not null and (pg_temp.dr('rp786_cs', 'ops_read', 'va_clock') ->> 'open') is not null, true);
select test.throws('a second clock in is refused', $$ select pg_temp.dr('rp786_cs', 'ops_do', 'va_clock_in') $$, 'already clocked in');
select test.eq('customer service clocks out: no open entry in the state', coalesce(pg_temp.dr('rp786_cs', 'ops_do', 'va_clock_out') ->> 'open', 'none'), 'none');
select test.eq('the entry is closed', (select count(*)::int from staff_clock_entries where user_id = test.id('rp786_cs') and ended_at is not null and voided_at is null), 1);
select app.staff_onboarding_refresh(test.id('rp786_fin'));
select test.eq('Finance clocks in too', (pg_temp.dr('rp786_fin', 'ops_do', 'va_clock_in') ->> 'open') is not null, true);
select test.mk_user('rp786_new_hire', 'va', 'cs');
select test.throws('no academy waiver can be made (REQ-663, 6741)', $$ select pg_temp.dr('rp786_admin', 'admin_do', 'academy_waive', jsonb_build_object('user_id', test.id('rp786_new_hire'), 'reason', 'Trusted')) $$, 'waivers are removed');
select test.eq('no active academy waiver exists (REQ-663, 6741)', (select count(*)::int from academy_waivers where revoked_at is null), 0);
select test.eq('REQ-309: a light question of a later section carries its own joke, a serious one none', (select count(*)::int from academy_questions q join academy_sections s on s.id = q.section_id where (s.slug = 'r982-messages' and q.sort = 2 and q.joke is not null) or (s.slug = 'trip-rules' and q.sort = 1 and q.joke is null)), 2);
select test.eq('role pay is stored: customer service 350 a month, Fleet 400, Finance 200',
  (select (a #>> '{va,by_function,cs,rate}') || '/' || (a #>> '{va,by_function,fleet,rate}') || '/' || (a #>> '{va,by_function,finance,rate}') from (select (app.settings()).staff_agreement_defaults as a) x), '350.00/400.00/200.00');

-- ================================================================ REQ-207 (5199, 1154): a click-through quiz is voided, an honest one is graded at the 90% mark, an Admin resets sections
create temp table rp786_q as select q.section_id, count(*)::int n from academy_questions q join academy_path_sections ps on ps.section_id = q.section_id where ps.path_code = 'cs' group by 1 having count(*) >= 3 order by 1 limit 1;
grant select on rp786_q to public;
insert into academy_quiz_starts (user_id, section_id, started_at) select test.id('rp786_done'), section_id, now() - interval '10 minutes' from rp786_q;   -- date-safe: ten minutes on the quiz page
create temp table rp786_v as select app.academy_quiz_submit(test.id('rp786_done'), jsonb_build_object('section', q.section_id, 'answers', '{}'::jsonb,
  'integrity', jsonb_build_object('gaps_ms', (select jsonb_agg(200) from generate_series(1, q.n))))) r from rp786_q q;
select test.eq('REQ-207: a click-through attempt is voided, not passed, and the pass mark is 90%', (select (r ->> 'voided') || '/' || (r ->> 'passed') || '/' || (r ->> 'pass_bps') || '/' || (r -> 'reasons')::text from rp786_v), 'true/false/9000/["too_fast"]');
select test.eq('REQ-207: it is stored as voided and the quiz must be started again', (select count(*) from academy_attempts where user_id = test.id('rp786_done') and voided and 'too_fast' = any (void_reasons))
  || '/' || (select count(*) from academy_quiz_starts where user_id = test.id('rp786_done')), '1/0');
insert into academy_section_opens (user_id, section_id) select test.id('rp786_done'), section_id from rp786_q on conflict do nothing;
select test.eq('REQ-207: an Admin resets the section', app.academy_reset(test.id('rp786_admin'), (select jsonb_build_object('user_id', test.id('rp786_done'), 'sections', jsonb_build_array(section_id)) from rp786_q)) ->> 'reset', '1');
select test.eq('REQ-207: the reset is kept with who made it', (select count(*)::int from academy_resets x join rp786_q q using (section_id) where x.user_id = test.id('rp786_done') and x.reset_by = test.id('rp786_admin')), 1);
select test.throws('REQ-207: staff cannot reset their own', format('select app.academy_reset(%L, %L)', test.id('rp786_done'), jsonb_build_object('user_id', test.id('rp786_done'))), 'Only an Admin');

-- ================================================================ REQ-784 (6634): the Team chat roster, both ways
update users set phone = '+14165550101' where id = test.id('rp786_cs');
update users set phone = '+14165550102' where id = test.id('rp786_fin');
update users set phone = '+14165550100' where id = test.id('rp786_admin');
create function pg_temp.roster(p text) returns jsonb language sql as $$ select pg_temp.dr('rp786_admin', 'admin_read', 'staff_team_roster', jsonb_build_object('numbers', p)) $$;
select test.eq('a group number with no staff account is listed; staff, an owner and a name-only line are not',
  (pg_temp.roster(E'+1 (416) 555-0101\n+14165550100\n416-555-0199\nSome Name') -> 'in_group_no_portal')::text, '["+14165550199"]');
select test.eq('a name-only line is reported as unreadable', (pg_temp.roster(E'416-555-0101\nSome Name') -> 'unreadable')::text, '["Some Name"]');
select test.eq('staff outside the group are listed, those inside are not',
  (select bool_or(x ->> 'name' = 'Rp786 Fin') and not bool_or(x ->> 'name' = 'Rp786 Cs') from jsonb_array_elements(pg_temp.roster('4165550101') -> 'portal_not_in_group') x), true);
select test.throws('only an Admin reads the roster', $$ select pg_temp.dr('rp786_cs', 'admin_read', 'staff_team_roster', '{"numbers":"4165550101"}') $$, 'Only an Admin');
-- REQ-1216 (7290): a section the person passed before the stuck-page assignment no longer holds them; one they have not passed still does
insert into academy_assignments (user_id, section_id, path_code, area, reason)
select test.id('rp786_cs'), ps.section_id, ps.path_code, '/staff/va', 'stuck_idle' from academy_path_sections ps
 where ps.path_code = 'cs' order by ps.section_id limit 1;
select test.eq('REQ-1216: a section passed before its assignment is not required', jsonb_array_length(app.academy_required(test.id('rp786_cs'))), 0);
update academy_attempts t set created_at = a.created_at - interval '30 days' from academy_assignments a
 where a.user_id = test.id('rp786_cs') and t.user_id = a.user_id and t.section_id = a.section_id;
select test.eq('REQ-1226: a section passed 30 days before its assignment is not required either', jsonb_array_length(app.academy_required(test.id('rp786_cs'))), 0);
delete from academy_attempts where user_id = test.id('rp786_cs') and section_id = (select section_id from academy_assignments where user_id = test.id('rp786_cs') limit 1);
select test.eq('REQ-1216: the same section not passed is still required', jsonb_array_length(app.academy_required(test.id('rp786_cs'))), 1);
delete from academy_assignments where user_id = test.id('rp786_cs');
-- REQ-1226 (7321): job alerts reach a suspended person, other staff notices do not; a clocked shift counts as activity
update staff_profiles set inactive_locked_at = '2026-01-07 15:00Z', lock_reason = 'inactivity' where user_id = test.id('rp786_field');
select test.eq('REQ-1226: a field job alert passes a suspension, another staff notice does not',
  coalesce(app.staff_notice_block(test.id('rp786_field'), 'staff_field_job_assigned'), 'sent') || '/' || coalesce(app.staff_notice_block(test.id('rp786_field'), 'staff_commission_paid'), 'sent'),
  'sent/not sent: staff access suspended');
update staff_profiles set inactive_locked_at = null, last_seen_at = null, inactive_unlocked_at = null, created_at = '2025-01-01 15:00Z' where user_id = test.id('rp786_field');
delete from staff_seen where user_id = test.id('rp786_field');
update users set last_sign_in_at = null where id = test.id('rp786_field');
insert into field_shifts (staff_id, started_at) values (test.id('rp786_field'), '2026-01-06 15:00Z');
select test.eq('REQ-1226: a clocked shift counts as activity for the inactivity rule',
  (select app.staff_last_active(sp) from staff_profiles sp where sp.user_id = test.id('rp786_field')), '2026-01-06 15:00Z'::timestamptz);
delete from field_shifts where staff_id = test.id('rp786_field');
-- REQ-1075: leave no staff member mid-academy behind (another file's nudge run counts everyone who is in the academy step)
update staff_profiles set onboarding_exempt = true where user_id in (select test.id(n) from unnest(array['rp786_cs','rp786_fin','rp786_field','rp786_done','rp786_new']) n);

-- REQ-1550 (8032): no lesson, quiz, saved answer or follow-up message calls a car or a time "free"
select test.eq('REQ-1550: stored words say available, never free, of a car or a time',
  (select count(*) from (
    select title || scenes::text as w from academy_lessons union all select prompt || options::text || coalesce(explain, '') from academy_questions
    union all select message from visitor_signal_rules union all select title || coalesce(description, '') from task_rules
    union all select data::text || coalesce(body, '') from site_content_blocks union all select body_md || faq::text from articles) x
   where w ~* '(car|which ones|friday to sunday it''s) (is|are|be)? ?free|free (cars?|times?)\M'), 0::bigint);
