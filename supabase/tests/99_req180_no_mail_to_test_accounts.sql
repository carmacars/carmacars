-- 99: REQ-180 (migration 5380): a test account never gets email, text or push, and a suppressed address is never queued again,
-- including the hourly Admin digest that wrote its row straight into the outbox (5051). Fixtures "nmt_".
select test.suite('99 req180 no mail to test accounts or suppressed addresses');
select test.mk_user('nmt_admin', 'admin');
select test.mk_user('nmt_real', 'admin');
alter table users disable trigger users_admin_email_guard;
update users set email = 'verify-nmt@carmacars.ca', full_name = 'Verify Nmt' where id = test.id('nmt_admin');
alter table users enable trigger users_admin_email_guard;
select test.ok('the verify account is a test account', app.is_test_user(test.id('nmt_admin')));
select test.ok('the real one is not', not app.is_test_user(test.id('nmt_real')));

create function test.nmt_mail(p_user text, p_addr text, p_key text, p_cat text default 'transactional') returns text language sql as $$
  insert into notification_outbox (code, category, priority, audience, recipient_user_id, to_address, to_name, payload, dedupe_key, status, send_after)
  values ('staff_digest_hourly', p_cat, 3, 'staff_admin', case when p_user is null then null else test.id(p_user) end, p_addr, 'Nmt', '{}'::jsonb, 'nmt-' || p_key, 'queued', now())
  returning status || ':' || coalesce(status_reason, '') $$;

select test.eq('a row for a test account is suppressed', test.nmt_mail('nmt_admin', 'verify-nmt@carmacars.ca', 'a'), 'suppressed:test account: no real email, text or push');
select test.eq('by address alone too', test.nmt_mail(null, 'verify-other@carmacars.ca', 'b'), 'suppressed:test account: no real email, text or push');
select test.eq('and a Resend test inbox', test.nmt_mail(null, 'delivered+x@resend.dev', 'c'), 'suppressed:test account: no real email, text or push');
select test.eq('a real customer with +verify- in the address is queued', test.nmt_mail(null, 'jane+verify-x@gmail.com', 'j'), 'queued:');
select test.eq('a real address is queued', test.nmt_mail('nmt_real', 'nmt_real@example.test', 'd'), 'queued:');

-- the hourly Admin digest (the sender of the :30 bounces) writes nothing that can send; its own row has the key
-- staff_digest_hourly| (5470: the rows above, made with its code, no longer count as a digest that went)
insert into staff_email_digest_items (user_id, audience, code, line, url, created_at) values (test.id('nmt_admin'), 'staff_admin', 'staff_review_received', 'A review', '/admin', now() - interval '2 hours');
insert into staff_email_digest_items (user_id, audience, code, line, url, created_at) values (test.id('nmt_real'), 'staff_admin', 'staff_review_received', 'A review', '/admin', now() - interval '2 hours');
update users set staff_email_digest = 'hourly' where id in (test.id('nmt_admin'), test.id('nmt_real'));
select app.admin_email_digests(now());
select test.eq('the digest row for the test Admin is suppressed', (select status from notification_outbox where code = 'staff_digest_hourly' and recipient_user_id = test.id('nmt_admin') and dedupe_key like 'staff\_digest\_hourly|%'), 'suppressed');
select test.eq('nothing of the test Admin can be claimed', (select count(*) from notification_outbox where recipient_user_id = test.id('nmt_admin') and status in ('queued', 'sending')), 0::bigint);
select test.eq('the real Admin''s digest is queued', (select status from notification_outbox where code = 'staff_digest_hourly' and recipient_user_id = test.id('nmt_real') and dedupe_key like 'staff\_digest\_hourly|%'), 'queued');

-- a bounce: the address is suppressed and no job queues it again
insert into email_suppressions (email, scope, reason, detail) values ('nmt_gone@example.test', 'all', 'bounce', 'test');
select test.eq('a bounced address is not queued', test.nmt_mail(null, 'nmt_gone@example.test', 'e'), 'suppressed:address suppressed');
insert into email_suppressions (email, scope, reason, detail) values ('nmt_unsub@example.test', 'marketing', 'unsubscribe', 'test');
select test.eq('an unsubscribed address still gets non-marketing mail', test.nmt_mail(null, 'nmt_unsub@example.test', 'f'), 'queued:');
select test.eq('but not marketing', test.nmt_mail(null, 'nmt_unsub@example.test', 'g', 'marketing'), 'suppressed:address suppressed');

-- text and push
insert into phone_threads (id, number) values (test.id('thread:nmt'), '+16475550100');
insert into phone_outbox (thread_id, to_number, body, kind, status, user_id, send_after) values (test.id('thread:nmt'), '+16475550100', 'hi', 'notify', 'queued', test.id('nmt_admin'), now());
select test.eq('a text to a test account is skipped', (select status from phone_outbox where user_id = test.id('nmt_admin') order by created_at desc limit 1), 'skipped');
insert into phone_outbox (thread_id, to_number, body, kind, status, user_id, send_after) values (test.id('thread:nmt'), '+16475550101', 'hi', 'notify', 'queued', test.id('nmt_real'), now());
select test.eq('a text to a real account is queued', (select status from phone_outbox where user_id = test.id('nmt_real') order by created_at desc limit 1), 'queued');
