-- 99: REQ-814 (migration 6140 and 6141): codes and machine senders are never leads or unread inbox items. Fictional numbers only.
select test.suite('99 req814 automated senders');
select test.ok('code text is automated', app.sender_is_automated(null, 'Your Airwallex verification code is 482910'));
select test.ok('code-only is automated', app.sender_is_automated(null, '482910'));
select test.ok('no-reply email is automated', app.sender_is_automated('noreply@accounts.example.test', null));
select test.ok('short code is automated', app.sender_is_automated('22395', null));
select test.ok('a person asking is not', not app.sender_is_automated('+14165550123', 'Is the Civic free on Friday? Booking is 10482'));
select test.ok('empty is not', not app.sender_is_automated(null, null));

-- a code text from an unknown number: flagged, not counted unread; a person's text counts
insert into phone_threads (number, last_direction, last_preview, unread) values ('+14165550391', 'in', 'hi', 0), ('+14165550392', 'in', 'hi', 0);
update phone_threads set last_preview = 'Your Airwallex verification code is 482910', unread = unread + 1 where number = '+14165550391';
update phone_threads set last_preview = 'Is the Civic free on Friday?', unread = unread + 1 where number = '+14165550392';
select test.ok('code thread flagged automated', (select automated from phone_threads where number = '+14165550391'));
select test.eq('code thread not unread', (select unread from phone_threads where number = '+14165550391'), 0);
select test.ok('person thread not automated', not (select automated from phone_threads where number = '+14165550392'));
select test.eq('person thread unread', (select unread from phone_threads where number = '+14165550392'), 1);

-- no lead for the code number's missed call or a no-reply email; a person still gets one
insert into leads (kind, phone, message, source) values ('contact', '+14165550391', 'Missed call', 'missed_call');
insert into leads (kind, email, message, source) values ('contact', 'no-reply@accounts.example.test', 'x', 'web');
insert into leads (kind, phone, message, source) values ('contact', '+14165550392', 'Missed call', 'missed_call');
select test.eq('no lead for the code number', (select count(*) from leads where phone = '+14165550391'), 0::bigint);
select test.eq('no lead for a no-reply email', (select count(*) from leads where email = 'no-reply@accounts.example.test'), 0::bigint);
select test.eq('a person still becomes a lead', (select count(*) from leads where phone = '+14165550392'), 1::bigint);

-- the Unanswered list (and so its urgent alert) leaves the code thread out and keeps the person's
insert into phone_activity (thread_id, kind, direction, body, started_at)
select t.id, 'text', 'in', t.last_preview, now() from phone_threads t where t.number in ('+14165550391', '+14165550392');
update phone_threads set last_at = now() where number in ('+14165550391', '+14165550392');
select test.ok('the person text is unanswered', exists (select 1 from app.unanswered_rows(now()) u join phone_threads t on t.id = u.thread_id where t.number = '+14165550392'));
select test.ok('the code text is not unanswered', not exists (select 1 from app.unanswered_rows(now()) u join phone_threads t on t.id = u.thread_id where t.number = '+14165550391'));
