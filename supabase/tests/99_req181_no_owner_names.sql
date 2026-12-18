-- 99: REQ-181 (migration 5392): an owner's name never reaches a public surface. The owner is an Admin account whose
-- name is the signing officer's (program_settings, as on the live site); the fixture officer is a made-up name.
-- Fixtures "onp_".
select test.suite('99 req181 no owner names in public output');
select test.mk_user('onp_owner', 'admin');
select test.mk_user('onp_cs', 'va', 'cs');
update program_settings set signing_officer_name = 'Onpofficer Example';
alter table users disable trigger users_admin_email_guard;
update users set full_name = (select signing_officer_name from program_settings limit 1) where id = test.id('onp_owner');
alter table users enable trigger users_admin_email_guard;
update users set full_name = 'Priya Onp' where id = test.id('onp_cs');
update program_settings set privacy_officer_name = signing_officer_name;
delete from app.public_read_cache where key = 'site_facts';

create function test.onp_first() returns text language sql as $$ select lower(split_part(btrim(full_name), ' ', 1)) from users where id = test.id('onp_owner') $$;
select test.ok('the fixture owner has a name', coalesce(test.onp_first(), '') <> '');
select test.ok('the owner''s first name is an owner name', test.onp_first() = any (app.owner_names()));

-- 1. the public facts (every public page, the chat's facts) carry no officer name
select test.ok('site_facts has no officer name', position(test.onp_first() in lower(public.site_facts()::text)) = 0, left(public.site_facts() ->> 'privacy_officer_name', 40));
select test.ok('site_facts still answers (the phone number box is there)', public.site_facts() ? 'phone_gate');

-- 2. the website chat: an owner who takes it is "A team member"; another staff member keeps their first name
insert into chat_conversations (id, status, assigned_to, token) values (test.id('chat:onp1'), 'human', test.id('onp_owner'), 'onp-token-1');
insert into chat_conversations (id, status, assigned_to, token) values (test.id('chat:onp2'), 'human', test.id('onp_cs'), 'onp-token-2');
select test.ok('chat_poll names no owner', public.chat_poll('onp-token-1', 0) -> 'agent' = 'null'::jsonb, public.chat_poll('onp-token-1', 0) ->> 'agent');
select test.eq('chat_poll names other staff', public.chat_poll('onp-token-2', 0) ->> 'agent', 'Priya');

-- 3. a guide's byline: an owner as author is left out (the page then says "By the CarmaCars team")
insert into articles (slug, title, description, body_md, author_name) values ('onp-guide-1', 'Onp guide number one', 'A test guide of the REQ-181 suite, long enough for the description rule.', 'Onp body', (select full_name from users where id = test.id('onp_owner')));
insert into articles (slug, title, description, body_md, author_name) values ('onp-guide-2', 'Onp guide number two', 'A test guide of the REQ-181 suite, long enough for the description rule.', 'Onp body', 'Priya Onp');
select test.ok('a guide by an owner shows no author', public.article('onp-guide-1') -> 'author_name' = 'null'::jsonb, public.article('onp-guide-1') ->> 'author_name');
select test.eq('a guide by other staff keeps the author', public.article('onp-guide-2') ->> 'author_name', 'Priya Onp');

-- 4. emails and texts to non-staff: the sender's name is "Our team" when it is an owner
create function test.onp_mail(p_code text, p_aud text, p_payload jsonb, p_key text) returns jsonb language sql as $$
  insert into notification_outbox (code, category, priority, audience, to_address, to_name, payload, dedupe_key, status, send_after)
  values (p_code, 'transactional', 3, p_aud, 'onp_' || p_key || '@example.test', 'Onp', p_payload, 'onp-' || p_key, 'queued', now())
  returning payload $$;
select test.eq('renter message from an owner', test.onp_mail('renter_staff_message', 'renter',
  jsonb_build_object('staff_name', initcap(test.onp_first()), 'first_name', 'Rita'), 'a') ->> 'staff_name', 'Our team');
select test.eq('owner nudge from an owner', test.onp_mail('owner_stage_nudge', 'owner', jsonb_build_object('agent', initcap(test.onp_first())), 'b') ->> 'agent', 'Our team');
select test.eq('owner outreach from an owner', test.onp_mail('owner_recruit_outreach', 'owner', jsonb_build_object('sender_name', initcap(test.onp_first())), 'c') ->> 'sender_name', 'Our team');
select test.eq('pickup details with an owner as field staff', test.onp_mail('renter_pickup_details', 'renter', jsonb_build_object('field_staff_name', initcap(test.onp_first())), 'd') ->> 'field_staff_name', 'Our team');
select test.eq('a message from other staff keeps their name', test.onp_mail('renter_staff_message', 'renter', jsonb_build_object('staff_name', 'Priya'), 'e') ->> 'staff_name', 'Priya');
select test.eq('staff notices are not changed', test.onp_mail('staff_digest_hourly', 'staff_admin', jsonb_build_object('staff_name', initcap(test.onp_first())), 'f') ->> 'staff_name', initcap(test.onp_first()));

-- 5. a real-style Admin name (not the fixture's): owner_names() holds it even when a field driver shares the first
-- name, and no text, message template or quick reply carries any owner name. The check is shown to catch one.
select test.mk_user('onp_admin2', 'admin');
select test.mk_user('onp_driver', 'field');
update users set full_name = 'Yasmin Haddad' where id = test.id('onp_admin2');
update users set full_name = 'Yasmin Field' where id = test.id('onp_driver');
select test.ok('owner_names holds the full name and the shared first name', array['yasmin haddad', 'yasmin'] <@ app.owner_names(), array_to_string(app.owner_names(), ','));
-- REQ-1220 (7227): an office agent account (an Admin user on an .invalid address) is not an owner: its name is not masked in texts
update site_settings set admin_allowed_emails = admin_allowed_emails || array['agent-r1220@agents.invalid'] where singleton;
insert into users (email, full_name, status) values ('agent-r1220@agents.invalid', 'Agent R1220', 'active');
insert into user_roles (user_id, role) select id, 'admin' from users where email = 'agent-r1220@agents.invalid';
select test.ok('REQ-1220: an agent account is not an owner name', not (app.owner_names() && array['agent', 'agent r1220']), array_to_string(app.owner_names(), ','));
delete from users where email = 'agent-r1220@agents.invalid';
update site_settings set admin_allowed_emails = array_remove(admin_allowed_emails, 'agent-r1220@agents.invalid') where singleton;
select test.ok('owner_names leaves out words that are not names', not (app.owner_names() && array['admin', 'carmacars', 'team']));
create function test.onp_bad() returns bigint language sql as $$
  select (select count(*) from sms_templates s where app.without_owner_names(s.body) is distinct from s.body)
       + (select count(*) from message_templates m where app.without_owner_names(m.body) is distinct from m.body)
       + (select count(*) from quick_replies q where app.without_owner_names(q.body) is distinct from q.body) $$;
select test.eq('no text, message template or quick reply names an owner', test.onp_bad(), 0::bigint);
update sms_templates set body = body || ' Yasmin' where code = (select min(code) from sms_templates);
select test.eq('the check finds one that does', test.onp_bad(), 1::bigint);
update sms_templates set body = regexp_replace(body, ' Yasmin$', '') where code = (select min(code) from sms_templates);
select test.eq('no email template to non-staff names an owner', (select count(*) from notification_catalogue t where t.audience not like 'staff%'
  and app.without_owner_names(concat_ws(' ', t.from_address, t.subject, t.preheader, t.template_html, t.template_text)) is distinct from concat_ws(' ', t.from_address, t.subject, t.preheader, t.template_html, t.template_text)), 0::bigint);

-- 6. the whole notice: subject, body and to_name, on insert and on a later change of the payload
select test.eq('a shared first name is masked too', test.onp_mail('renter_staff_message', 'renter', jsonb_build_object('staff_name', 'Yasmin'), 'g') ->> 'staff_name', 'Our team');
select test.eq('subject and body lose the names, whole words in any case',
  (select p ->> 'subject_line' || ' / ' || (p ->> 'message_body') from test.onp_mail('owner_recruit_outreach', 'owner',
    jsonb_build_object('subject_line', 'From YASMIN HADDAD', 'message_body', 'Hi, yasmin here. Yasminah is not a name of ours.'), 'h') p),
  'From our team / Hi, our team here. Yasminah is not a name of ours.');
insert into notification_outbox (code, category, priority, audience, to_address, to_name, payload, dedupe_key, status, send_after)
  values ('renter_staff_message', 'transactional', 3, 'renter', 'onp_i@example.test', 'Yasmin Haddad', '{}'::jsonb, 'onp-i', 'queued', now());
select test.ok('to_name is cleared', (select to_name from notification_outbox where dedupe_key = 'onp-i') is null);
update notification_outbox set payload = jsonb_build_object('message_body', 'Signed, Yasmin') where dedupe_key = 'onp-i';
select test.eq('a later change of the payload is cleaned', (select payload ->> 'message_body' from notification_outbox where dedupe_key = 'onp-i'), 'Signed, our team');

-- 7. the website chat's messages: an Admin's message is from "A team member"; staff screens keep the name
insert into chat_messages (conversation_id, sender, staff_id, body) values (test.id('chat:onp1'), 'staff', test.id('onp_admin2'), 'Hello from the desk');
insert into chat_messages (conversation_id, sender, staff_id, body) values (test.id('chat:onp2'), 'staff', test.id('onp_cs'), 'Hello again');
select test.eq('the visitor sees no owner name', (select string_agg(e ->> 'name', ',') from jsonb_array_elements(public.chat_poll('onp-token-1', 0) -> 'messages') e), 'A team member');
select test.eq('other staff keep their first name', (select string_agg(e ->> 'name', ',') from jsonb_array_elements(public.chat_poll('onp-token-2', 0) -> 'messages') e), 'Priya');
select test.eq('staff screens keep the real name', (select e ->> 'name' from jsonb_array_elements(app.chat_messages_json(test.id('chat:onp1'), 0, true)) e), 'Yasmin');
