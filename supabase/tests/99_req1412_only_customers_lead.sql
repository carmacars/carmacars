-- 99: REQ-1412 (migration 7782): services, bounce addresses and code texts are never leads; a person still is. Fictional people only.
select test.suite('99 req1412 only customers become leads');
select test.ok('an OTP is a code text', app.sender_is_automated(null, '123456 is your OTP for Example Pay'));
select test.ok('use-to-verify is a code text', app.sender_is_automated(null, 'Use 482910 to verify your account'));
select test.ok('a French code is a code text', app.sender_is_automated(null, 'Votre code de vérification : 482910'));
select test.ok('a booking message is not', not app.sender_is_automated('+14165550123', 'Use 4829 to confirm CC-10482 please'));
select test.ok('a budget is not', not app.sender_is_automated('+14165550123', 'My budget is 1500 and I want to use it to book a car'));

select test.eq('a billing service makes no lead', app.email_lead_capture('{"from":"billing@stripe.com","inbox":"info","subject":"Receipt","body":"Your receipt","ref":"<r1412-1@x>"}') ->> 'quiet', 'true');
select test.eq('a person is a lead', app.email_lead_capture('{"from":"renter.r1412@people.example","inbox":"info","subject":"Rent a car","body":"I need a car Friday","ref":"<r1412-2@x>"}') ->> 'ok', 'true');
select test.eq('one lead for the person', (select count(*) from leads where email = 'renter.r1412@people.example'), 1::bigint);
select test.eq('none for the service', (select count(*) from leads where email = 'billing@stripe.com'), 0::bigint);

insert into leads (kind, phone, message, source) values ('contact', '+14165551412', 'Missed call on Dec 1. Voicemail: your verification code is 482910', 'missed_call');
insert into leads (kind, phone, message, source) values ('contact', '+14165551413', 'Missed call on Dec 1. Voicemail: I want to rent a car', 'missed_call');
select test.eq('no lead for a code voicemail', (select count(*) from leads where phone = '+14165551412'), 0::bigint);
select test.eq('a voicemail from a person is a lead', (select count(*) from leads where phone = '+14165551413'), 1::bigint);
