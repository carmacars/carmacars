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

-- REQ-999 (6394): emails received are kept and tied by themselves; staff tie an unknown number or an email to a booking,
-- move one text, or mark it not a customer; the Unmatched list and a renter's comms follow. Fictional people only.
select test.mk_user('c999_admin', 'admin');
select test.mk_owner('c999_owner');
select test.mk_vehicle('c999_car', 'c999_owner');
select test.mk_renter('c999_rita');
select test.mk_booking('CC-99901', 'c999_car', 'c999_rita', '2026-12-01 10:00', '2026-12-03 10:00', 'confirmed', 20000);
select test.mk_booking('CC-99902', 'c999_car', 'c999_rita', '2026-12-10 10:00', '2026-12-12 10:00', 'confirmed', 20000);
update renters set email = 'rita.c999@example.test' where id = (select renter_id from bookings where booking_number = 'CC-99901');
select test.eq('an email naming a booking is tied to it', app.inbound_email_store('{"message_id":"<c999-1@x>","from":"payer.c999@example.test","subject":"Re: CC-99902 pickup","body":"card 4242 4242 4242 4242 is mine"}') ->> 'booking_number', 'CC-99902');
select test.ok('card numbers are taken out', (select body not like '%4242 4242 4242 4242%' from inbound_emails where message_id = '<c999-1@x>'));
select test.eq('the same message is kept once', app.inbound_email_store('{"message_id":"<c999-1@x>","from":"payer.c999@example.test","subject":"again"}') ->> 'stored', 'false');
select test.eq('a renter''s email is tied by the sender', app.inbound_email_store('{"message_id":"<c999-2@x>","from":"Rita.C999@example.test","subject":"hello"}') ->> 'matched', 'renter_email');
select app.inbound_email_store('{"message_id":"<c999-3@x>","from":"stranger.c999@example.test","subject":"I paid for my friend"}');
select app.inbound_email_store('{"message_id":"<c999-4@x>","from":"no-reply@bank.example.test","subject":"Deposit"}');
insert into phone_threads (number, last_direction, last_preview, last_at) values ('+14165550999', 'in', 'I sent the e-Transfer for my sister', now());
insert into phone_activity (thread_id, kind, direction, body, started_at) select id, 'text', 'in', last_preview, now() from phone_threads where number = '+14165550999';
select test.ok('the unknown number is unmatched', app.comms_unmatched(test.id('c999_admin'), '{}') -> 'threads' @> '[{"number":"+14165550999"}]');
select test.ok('the stranger''s email is unmatched', app.comms_unmatched(test.id('c999_admin'), '{}') -> 'emails' @> '[{"from":"stranger.c999@example.test"}]');
select test.ok('an automatic email is not', not (app.comms_unmatched(test.id('c999_admin'), '{}') -> 'emails' @> '[{"from":"no-reply@bank.example.test"}]'));
select test.throws('a renter cannot tie comms', format($q$select app.comms_link(%L, '{"kind":"email","id":"%s","booking":"CC-99901"}')$q$,
  (select user_id from renters where email = 'rita.c999@example.test'), (select id from inbound_emails where message_id = '<c999-3@x>')), '%');
select test.eq('the number is tied to a booking', app.door(test.id('c999_admin'), 'aal2', 'ops_do', 'comms_link', jsonb_build_object('kind', 'thread',
  'id', (select id from phone_threads where number = '+14165550999'), 'booking', 'CC-99901')) ->> 'booking_number', 'CC-99901');
select test.eq('its text follows', (select b.booking_number from phone_activity a join phone_threads t on t.id = a.thread_id join bookings b on b.id = a.booking_id where t.number = '+14165550999'), 'CC-99901');
select test.eq('one text moves to another booking', app.comms_link(test.id('c999_admin'), jsonb_build_object('kind', 'activity',
  'id', (select a.id from phone_activity a join phone_threads t on t.id = a.thread_id where t.number = '+14165550999'), 'booking', 'CC-99902')) ->> 'booking_number', 'CC-99902');
select test.eq('the stranger''s email is tied', app.comms_link(test.id('c999_admin'), jsonb_build_object('kind', 'email',
  'id', (select id from inbound_emails where message_id = '<c999-3@x>'), 'booking', 'CC-99902')) ->> 'booking_number', 'CC-99902');
select test.throws('not a customer needs a reason', format($q$select app.comms_link(%L, '{"kind":"email","id":"%s","dismiss":true}')$q$,
  test.id('c999_admin'), (select id from inbound_emails where message_id = '<c999-4@x>')), '%why%');
select test.ok('a tied number leaves the list', not (app.comms_unmatched(test.id('c999_admin'), '{}') -> 'threads' @> '[{"number":"+14165550999"}]'));
select app.inbound_email_store('{"message_id":"<c999-5@x>","from":"spam.c999@example.test","subject":"SEO offer"}');
select app.comms_link(test.id('c999_admin'), jsonb_build_object('kind', 'email', 'id', (select id from inbound_emails where message_id = '<c999-5@x>'), 'dismiss', true, 'reason', 'Marketing'));
select test.ok('not a customer leaves the list', not (app.comms_unmatched(test.id('c999_admin'), '{}') -> 'emails' @> '[{"from":"spam.c999@example.test"}]'));
select test.ok('the booking''s comms show the emails received', app.comms_list('{"booking":"CC-99902","kinds":["email"]}') -> 'items' @> '[{"from":"stranger.c999@example.test"}]');

-- REQ-1011 (6397): a silent call or a do_not_email booking emails and texts no renter or owner; staff still hear.
select test.mk_booking('CC-99903', 'c999_car', 'c999_rita', '2026-12-14 10:00', '2026-12-16 10:00', 'confirmed', 20000);
create temp table t1000 (k text, id bigint);
do $$
declare b uuid := (select id from bookings where booking_number = 'CC-99903');
begin
  insert into t1000 values ('loud', app.ntf_emit('renter_booking_confirmed', 'booking', b, 'r1000loud', '{}'::jsonb)),
                           ('owner_loud', app.ntf_emit('owner_new_booking', 'booking', b, 'r1000loud', '{}'::jsonb));
  perform set_config('app.silent', 'on', true);
  insert into t1000 values ('silent', app.ntf_emit('renter_booking_confirmed', 'booking', b, 'r1000silent', '{}'::jsonb)),
                           ('owner_silent', app.ntf_emit('owner_new_booking', 'booking', b, 'r1000silent', '{}'::jsonb));
  perform set_config('app.silent', '', true);
end $$;
select test.ok('an event raised in a silent call is marked', (select (payload ->> '_silent')::boolean from app_events where id = (select id from t1000 where k = 'silent')));
select app.process_events(500, now());
select test.ok('a normal confirm emails the renter', exists (select 1 from notification_outbox where event_id = (select id from t1000 where k = 'loud') and audience = 'renter'));
select test.eq('a silent confirm emails no renter', (select count(*) from notification_outbox where event_id = (select id from t1000 where k = 'silent') and audience not like 'staff\_%'), 0::bigint);
select test.eq('a silent new booking tells no owner', (select count(*) from notification_outbox where event_id = (select id from t1000 where k = 'owner_silent')), 0::bigint);
select test.eq('no in-app notice to the renter either', (select count(*) from notifications where event_id = (select id from t1000 where k = 'silent')), 0::bigint);
update bookings set do_not_email = true where booking_number = 'CC-99903';
select app.ntf_emit('renter_rental_started', 'booking', (select id from bookings where booking_number = 'CC-99903'), 'r1000dne', '{}'::jsonb);
select app.process_events(500, now());
select test.eq('a do_not_email booking emails no renter later either', (select count(*) from notification_outbox o join bookings b on b.id = o.booking_id
  where b.booking_number = 'CC-99903' and o.code = 'renter_rental_started' and o.audience not like 'staff\_%'), 0::bigint);
select test.ok('no automatic text for a do_not_email booking', app.phone_outbox_put('+14165550998', 'Your rental started', 'auto', (select id from bookings where booking_number = 'CC-99903')) is null);
select test.ok('a staff member''s own text still goes', (app.phone_outbox_put('+14165550998', 'Hi, this is CarmaCars', 'staff', (select id from bookings where booking_number = 'CC-99903'), null, null, null, null, now(), 'queued', test.id('c999_admin'))).id is not null);
select test.ok('a silent write still runs', (app.door(test.id('c999_admin'), 'aal2', 'ops_do', 'comms_link', jsonb_build_object('kind', 'email',
  'id', (select id from inbound_emails where message_id = '<c999-4@x>'), 'dismiss', true, 'reason', 'Bank notice', 'silent', true)) ->> 'ok')::boolean);

-- REQ-1037 (6398): a receipt and the deposit line say how the money came in, never the card on file for an e-Transfer.
create temp table t1034 (k text, id uuid);
with p as (insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, currency, status, processed_at)
  select b.id, b.renter_id, 'booking_total', 'charge', 'e_transfer', 40000, 'CAD', 'succeeded', (date '2026-12-11' + time '10:00') at time zone 'America/Toronto'
    from bookings b where b.booking_number = 'CC-99903' returning id) insert into t1034 select 'etr', id from p;
with p as (insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, currency, status, card_brand, card_last4, processed_at)
  select b.id, b.renter_id, 'extension', 'charge', 'card', 11300, 'CAD', 'succeeded', 'visa', '3753', (date '2026-12-11' + time '11:00') at time zone 'America/Toronto'
    from bookings b where b.booking_number = 'CC-99903' returning id) insert into t1034 select 'card', id from p;
create temp table r1034 as
  select t.k, app.notification_payload('renter_payment_receipt', jsonb_populate_record(null::app_events, jsonb_build_object('code', 'renter_payment_receipt',
           'entity', 'payment', 'entity_id', t.id, 'payload', jsonb_build_object('booking_id', (select id from bookings where booking_number = 'CC-99903')))), '{}'::jsonb) x
    from t1034 t;
select test.eq('an e-Transfer receipt says Interac e-Transfer', (select x ->> 'paid_with' from r1034 where k = 'etr'), 'Interac e-Transfer');
select test.ok('an e-Transfer receipt names no card', not ((select x from r1034 where k = 'etr') ? 'card_last4'));
select test.eq('a card receipt names the card used', (select x ->> 'paid_with' from r1034 where k = 'card'), 'Visa ending 3753');
update bookings set deposit_pay_method = 'e_transfer' where booking_number = 'CC-99903';
select test.eq('a deposit still to come by e-Transfer is not a card hold', app.deposit_line((select id from bookings where booking_number = 'CC-99903'), '$400.00'), '$400.00 by e-Transfer before pickup');
insert into deposits (booking_id, amount_cents, method, paid_method, status, taken_at)
  select id, 40000, 'offline', 'e_transfer', 'held', (date '2026-12-11' + time '10:00') at time zone 'America/Toronto' from bookings where booking_number = 'CC-99903';
select test.eq('a deposit paid by e-Transfer says so, with no card', app.deposit_line((select id from bookings where booking_number = 'CC-99903'), '$400.00'), '$400.00 paid by e-Transfer');
