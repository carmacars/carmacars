-- 99: a referral to Sales in one click (5505, REQ-063). Fixtures "r5505"; example.test.
select test.suite('99 hiring refer to Sales in one click');
select test.mk_user('r5505_admin', 'admin');
select test.mk_user('r5505_staff', 'va', 'cs');
update app_events set processed_at = now(), process_note = 'test: left by an earlier file' where processed_at is null;
insert into job_applications (role_id, status, full_name, email, phone) select id, 'below_bar', 'R5505 Person', 'p@r5505.example.test', '+639170005509' from hiring_roles where slug = 'va-fleet-operations';
insert into job_applications (role_id, status, full_name, email, phone) select id, 'new', 'R5505 Sales', 's@r5505.example.test', '+639170005510' from hiring_roles where slug = 'sales-remote';
select test.throws('only an Admin', $$ select app.door(test.id('r5505_staff'), 'aal1', 'admin_do', 'hiring_refer', jsonb_build_object('id', (select id from job_applications where email = 'p@r5505.example.test'))) $$);
select test.throws('a Sales application cannot be referred to Sales', $$ select app.door(test.id('r5505_admin'), 'aal2', 'admin_do', 'hiring_refer', jsonb_build_object('id', (select id from job_applications where email = 's@r5505.example.test'))) $$, 'This is a Sales%');
select test.eq('one click: referred to the remote Sales role',
  (app.door(test.id('r5505_admin'), 'aal2', 'admin_do', 'hiring_refer', jsonb_build_object('id', (select id from job_applications where email = 'p@r5505.example.test'))) ->> 'other_role'), 'sales-remote');
select test.eq('the status is Referred to another role', (select status || '/' || (select slug from hiring_roles where id = referred_role_id) from job_applications where email = 'p@r5505.example.test'), 'referred/sales-remote');
select test.eq('one referral email whose link carries the person''s token (the Sales form opens filled in)',
  (select count(*) from app_events e where e.code = 'applicant_referred' and e.entity_id = (select id from job_applications where email = 'p@r5505.example.test')
     and e.payload ->> 'apply_url' like '%/careers/sales-remote/apply?ref=' || (select token from job_applications where email = 'p@r5505.example.test') || '&src=referral'), 1::bigint);
select test.throws('a second click is refused', $$ select app.door(test.id('r5505_admin'), 'aal2', 'admin_do', 'hiring_refer', jsonb_build_object('id', (select id from job_applications where email = 'p@r5505.example.test'))) $$, 'Only a candidate who is not hired%');
select test.eq('logged', (select count(*) from audit_log where action = 'hiring_refer_one' and entity_id = (select id::text from job_applications where email = 'p@r5505.example.test')), 1::bigint);
