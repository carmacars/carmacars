-- 99: REQ-710 (migration 5502): staff enter their own birthday as part of their onboarding; onboarding does not finish
-- without it; an Admin no longer sets it. Fixtures start with "r710"; example.test addresses only.
select test.suite('99 req710 birthday in onboarding');
select test.mk_user('r710_admin', 'admin');
select test.mk_user('r710_sam', 'va', 'sales');
select test.mk_user('r710_old', 'va', 'sales');
update staff_profiles set onboarding_exempt = false where user_id in (test.id('r710_sam'), test.id('r710_old'));
update program_settings set staff_onboarding_gate = true, academy_gate = true, staff_agreement_gate = true where id = (app.settings()).id;
create function pg_temp.st(p_user text) returns jsonb language sql as $$ select app.staff_onboarding_state(test.id(p_user)) $$;
-- the academy and the agreement done (waived), the WhatsApp groups confirmed: only the approval is left
insert into academy_waivers (user_id, waived_by, reason) select test.id(u), test.id('r710_admin'), 'Passed elsewhere' from unnest(array['r710_sam', 'r710_old']) u;
update staff_profiles set agreement_waived_at = now(), agreement_waived_by = test.id('r710_admin'), agreement_waived_reason = 'Signed on paper'
 where user_id in (test.id('r710_sam'), test.id('r710_old'));
select app.staff_whatsapp_mark(test.id('r710_admin'), jsonb_build_object('user', test.id('r710_sam'), 'joined', true));
select app.staff_whatsapp_mark(test.id('r710_admin'), jsonb_build_object('user', test.id('r710_old'), 'joined', true));

-- ================================================================ 1. no birthday: held before the approval
select test.eq('without a birthday: the step is the birthday, not the approval, and it is not done',
  (pg_temp.st('r710_sam') ->> 'step') || '/' || (pg_temp.st('r710_sam') ->> 'done') || '/' || (pg_temp.st('r710_sam') ->> 'birthday_required'), 'birthday/false/true');
select test.eq('waiting on: the birthday only (no approval yet)', pg_temp.st('r710_sam') -> 'waiting_on', '["Your birthday (month and day)"]'::jsonb);
select test.eq('no approval To do is asked yet', (select count(*) from tasks where task_type = 'approve_onboarding' and related_id = test.id('r710_sam')), 0::bigint);
select test.throws('the one-press approval refuses, saying why', format('select public.door(%L, ''aal2'', ''ops_do'', ''staff_whatsapp_approve'', %L::jsonb)', test.id('r710_admin'), jsonb_build_object('user', test.id('r710_sam'))), '%birthday%');
select test.throws('the plain approval refuses too', format('select public.door(%L, ''aal2'', ''ops_do'', ''staff_onboarding_approve'', %L::jsonb)', test.id('r710_admin'), jsonb_build_object('user', test.id('r710_sam'))), '%not waiting for approval%');
select test.eq('Welcome lists a required birthday step, last', (select (x ->> 'key') || '/' || (x ->> 'required') from jsonb_array_elements(app.staff_welcome(test.id('r710_sam')) -> 'steps') with ordinality t(x, n) order by n desc limit 1), 'birthday/true');

-- ================================================================ 2. an Admin does not set it
select test.throws('an Admin cannot set someone else''s', format('select public.door(%L, ''aal2'', ''admin_do'', ''staff_birthday_save'', %L::jsonb)', test.id('r710_admin'),
  jsonb_build_object('user_id', test.id('r710_sam'), 'month', 5, 'day', 6)), 'Staff enter their own birthday%');
select test.eq('nothing was saved', (select birthday_month from staff_profiles where user_id = test.id('r710_sam')), null::smallint);

-- ================================================================ 3. the person enters it: the approval is asked
select public.door(test.id('r710_sam'), 'aal2', 'ops_do', 'staff_birthday_save', jsonb_build_object('month', 5, 'day', 6));
select test.eq('saved: month and day, the step is the approval, the approval is asked once',
  (select birthday_month || '-' || birthday_day from staff_profiles where user_id = test.id('r710_sam')) || '/' || (pg_temp.st('r710_sam') ->> 'step') || '/'
  || (select count(*) from tasks where task_type = 'approve_onboarding' and related_id = test.id('r710_sam')), '5-6/approval/1');
select test.ok('Welcome: the birthday step is done', (select (s ->> 'done')::boolean from jsonb_array_elements(app.staff_welcome(test.id('r710_sam')) -> 'steps') s where s ->> 'key' = 'birthday'));
select public.door(test.id('r710_admin'), 'aal2', 'ops_do', 'staff_whatsapp_approve', jsonb_build_object('user', test.id('r710_sam')));
select test.eq('approved: onboarding done', (pg_temp.st('r710_sam') ->> 'done') || '/' || app.staff_fully_onboarded(test.id('r710_sam')), 'true/true');

-- ================================================================ 4. someone already approved is not held again
update staff_profiles set onboarding_approved_at = now(), onboarding_approved_by = test.id('r710_admin') where user_id = test.id('r710_old');
select test.eq('approved before, no birthday: still done, the step is not required', (pg_temp.st('r710_old') ->> 'done') || '/' || (pg_temp.st('r710_old') ->> 'birthday_required'), 'true/false');

-- ================================================================ 5. privileges
select test.ok('the new function and the wrapped ones are the server''s only', not has_function_privilege('authenticated', 'app.staff_has_birthday(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app.staff_onboarding_state_pre5502(uuid)', 'execute') and not has_function_privilege('anon', 'app.staff_welcome_pre5502(uuid)', 'execute'));

update program_settings set staff_onboarding_gate = false where id = (app.settings()).id;
