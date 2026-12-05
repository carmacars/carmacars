-- 99: REQ-709 (migration 5501): an Admin changes a staff member's name (the door and the connector), a waiting request of that
-- person is approved with the new name, and a new request alerts the Admins. Fixtures start with "r709"; example.test addresses only.
select test.suite('99 req709 staff rename');
update app_events set processed_at = now() where processed_at is null;
create temp table r709_ps as select id, api_access_enabled e, api_calls_per_minute n from program_settings;
update program_settings set api_access_enabled = true, api_calls_per_minute = 600 where id is not null;

select test.mk_user('r709_admin', 'admin');
select test.mk_user('r709_sam', 'va', 'sales');
select test.mk_user('r709_cara', 'va', 'cs');
update users set full_name = 'Hassan Sample' where id = test.id('r709_sam');
update users set full_name = 'Cara Sample' where id = test.id('r709_cara');

-- ================================================================ 1. the request alerts the Admins
select app.name_change_request(test.id('r709_sam'), '{"requested_name": "Wishal Sample", "reason": "Legal name"}');
select test.eq('the request: a To do for the Admins and the alert name_change_asked beside it',
  (select count(*) from tasks where task_type = 'name_change_approve' and queue = 'admin' and created_by = test.id('r709_sam') and status = 'open') || '/'
  || (select count(*) from app_events e where e.entity_id in (select id from tasks where task_type = 'name_change_approve' and created_by = test.id('r709_sam'))),
  '1/1');
select test.ok('the alert rule is on, to the Admins, with a preference type',
  exists (select 1 from staff_alert_rules where rule = 'name_change_asked' and enabled and wired and who = '{admin}' and pref_type is not null));

-- ================================================================ 2. an Admin renames: the waiting request is approved with the Admin's name
select test.throws('only an Admin renames', $$select app.staff_rename(test.id('r709_cara'), jsonb_build_object('user_id', test.id('r709_sam'), 'full_name', 'Someone Else'))$$);
select test.throws('a staff member only', $$select app.staff_rename(test.id('r709_admin'), jsonb_build_object('user_id', test.id('r709_admin'), 'full_name', 'Someone Else'))$$, 'Pick a staff member%');
select test.throws('a full name', $$select app.staff_rename(test.id('r709_admin'), jsonb_build_object('user_id', test.id('r709_sam'), 'full_name', ' x '))$$, 'Write the full name%');
select test.throws('not the same name', $$select app.staff_rename(test.id('r709_admin'), jsonb_build_object('user_id', test.id('r709_sam'), 'full_name', 'hassan  sample'))$$, 'That is already%');
select app.door(test.id('r709_admin'), 'aal2', 'admin_do', 'staff_rename', jsonb_build_object('user_id', test.id('r709_sam'), 'full_name', '  Wishal   Naqvi-Sample '));
select test.eq('renamed, spaces tidied; the waiting request approved with that name; its To do closed; no second request',
  (select full_name from users where id = test.id('r709_sam')) || '/'
  || (select string_agg(status || ':' || requested_name, ',') from name_change_requests where user_id = test.id('r709_sam')) || '/'
  || (select count(*) from tasks where task_type = 'name_change_approve' and created_by = test.id('r709_sam') and status in ('open', 'in_progress', 'waiting')),
  'Wishal Naqvi-Sample/approved:Wishal Naqvi-Sample/0');
select test.eq('logged with the name before and after', (select (before ->> 'full_name') || '>' || (after ->> 'full_name') from audit_log where action = 'staff_rename' and entity_id = test.id('r709_sam')::text), 'Hassan Sample>Wishal Naqvi-Sample');

-- ================================================================ 3. no request waiting: one is recorded, approved, with no To do
select app.staff_rename(test.id('r709_admin'), jsonb_build_object('user_id', test.id('r709_cara'), 'full_name', 'Cara Corrected', 'reason', 'Typo at hiring'));
select test.eq('renamed; the record says the Admin did it and why; no To do',
  (select full_name from users where id = test.id('r709_cara')) || '/'
  || (select status || ':' || decided_by::text || ':' || decision_note from name_change_requests where user_id = test.id('r709_cara')) || '/'
  || (select count(*) from tasks where task_type = 'name_change_approve' and created_by = test.id('r709_cara')),
  'Cara Corrected/approved:' || test.id('r709_admin')::text || ':Typo at hiring/0');

-- ================================================================ 4. the connector: preview, then confirm
create function test.r709_h(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;
select app.api_key_create(test.id('r709_admin'), test.id('r709_admin'), 'Laptop', array['admin:read', 'admin:write'], test.r709_h('cc_live_r709_full'), 'cc_live_r709_');
create temp table r709_pv as select app.api_call(test.r709_h('cc_live_r709_full'), 'rename_staff', jsonb_build_object('user_id', test.id('r709_cara'), 'full_name', 'Cara Connector'), 'test') r;
select test.eq('preview: the name before and after, nothing changed yet',
  (select r #>> '{result,will_change,name,before}' || '>' || (r #>> '{result,will_change,name,after}') from r709_pv) || '/' || (select full_name from users where id = test.id('r709_cara')),
  'Cara Corrected>Cara Connector/Cara Corrected');
select app.api_call(test.r709_h('cc_live_r709_full'), 'rename_staff', jsonb_build_object('user_id', test.id('r709_cara'), 'full_name', 'Cara Connector', 'confirm', true,
  'preview_id', (select r #>> '{result,preview_id}' from r709_pv)), 'test');
select test.eq('confirmed: renamed', (select full_name from users where id = test.id('r709_cara')), 'Cara Connector');

-- ================================================================ 5. privileges
select test.ok('the new functions are the server''s only', not has_function_privilege('authenticated', 'app.staff_rename(uuid, jsonb)', 'execute')
  and not has_function_privilege('anon', 'app.staff_rename(uuid, jsonb)', 'execute') and not has_function_privilege('authenticated', 'app.door_pre5501(uuid, text, text, text, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'app.name_change_alert()', 'execute'));

update program_settings p set api_access_enabled = x.e, api_calls_per_minute = x.n from r709_ps x where x.id = p.id;
