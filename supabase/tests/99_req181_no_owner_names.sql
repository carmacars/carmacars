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

-- 5. the email and text templates to non-staff hold no owner name
select test.eq('no email template to non-staff names an owner', (select count(*) from notification_catalogue t where t.audience not like 'staff%'
  and lower(concat_ws(' ', t.from_address, t.subject, t.preheader, t.template_html, t.template_text)) ~ ('\m' || test.onp_first() || '\M')), 0::bigint);
select test.eq('no text template names an owner', (select count(*) from sms_templates s where lower(s::text) ~ ('\m' || test.onp_first() || '\M')), 0::bigint);
select test.eq('no message template or quick reply names an owner', (select count(*) from message_templates m where lower(m::text) ~ ('\m' || test.onp_first() || '\M'))
  + (select count(*) from quick_replies q where lower(q::text) ~ ('\m' || test.onp_first() || '\M')), 0::bigint);
