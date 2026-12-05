-- 99: REQ-732 (5587): an email's AI answer goes out as its own CarmaCars email, one per question. Fixtures start with "ar732".
select test.suite('99 req732 auto reply email');

select test.eq('a bad address makes no email', public.server_auto_reply_email_send(jsonb_build_object('to', 'nope', 'answer', 'x')) ->> 'error', 'bad address');
select test.eq('an empty answer makes no email', public.server_auto_reply_email_send(jsonb_build_object('to', 'ar732@example.test', 'answer', '  ')) ->> 'error', 'no answer');
select public.server_auto_reply_email_send(jsonb_build_object('to', 'AR732@example.test', 'subject', 'Do you rent under 21?', 'answer', 'Drivers must be 21 or older.', 'ref', '<ar732-1@mail.test>'));
select public.server_auto_reply_email_send(jsonb_build_object('to', 'ar732@example.test', 'subject', 'Do you rent under 21?', 'answer', 'Drivers must be 21 or older.', 'ref', '<ar732-1@mail.test>'));
select test.eq('a retried delivery of the same email makes one event', (select count(*) from app_events where code = 'renter_auto_reply_email' and payload ->> 'to' = 'ar732@example.test'), 1::bigint);
select test.flush();
select test.eq('the answer is one queued email to the sender, every variable filled',
  (select count(*) from notification_outbox o where o.code = 'renter_auto_reply_email' and o.to_address = 'ar732@example.test'
      and o.status not in ('suppressed', 'failed') and cardinality(o.missing_variables) = 0), 1::bigint);
select test.ok('it carries the question as the subject and the answer as the body',
  exists (select 1 from notification_outbox o where o.code = 'renter_auto_reply_email' and o.to_address = 'ar732@example.test'
            and o.payload ->> 'question_subject' = 'Do you rent under 21?' and o.payload ->> 'answer_text' = 'Drivers must be 21 or older.'));
select test.ok('privileges: only the server asks for it', not has_function_privilege('anon', 'public.server_auto_reply_email_send(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'app.auto_reply_email_send(jsonb)', 'execute'));
