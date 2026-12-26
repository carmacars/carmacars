-- 99: one answer per booking request (migration 0177, docs/changes/2026-10-27-one-offer-per-request.md).
-- Two staff answering at once (the row lock: the second is told who answered and when), a stale offer edit refused, the claim
-- (taken, renewed, released, run out and taken over, taken over by an Admin), decline racing an offer, the history rows, the
-- task going to the person answering, the lists and Admin > Today saying who answers, and the Sales wait with its task.
-- Fixtures start with "ocl".
select test.suite('99 offer claims');
grant usage on schema test to service_role;
grant execute on all functions in schema test to authenticated, anon, service_role;

select test.mk_user('ocl_admin', 'admin');
select test.mk_user('ocl_cs', 'va', 'cs');
select test.mk_user('ocl_cs2', 'va', 'cs');
select test.mk_user('ocl_sales', 'va', 'sales');
select test.mk_user('ocl_sales2', 'va', 'sales');
select test.mk_owner('ocl_o');
select test.mk_vehicle('OCLA', 'ocl_o');
select test.mk_vehicle('OCLB', 'ocl_o');
select test.mk_vehicle('OCLC', 'ocl_o');
select test.mk_vehicle('OCLD', 'ocl_o');
select test.mk_vehicle('OCLE', 'ocl_o');
select test.mk_vehicle('OCLF', 'ocl_o');
select test.mk_vehicle('OCLG', 'ocl_o');
select test.mk_vehicle('OCLH', 'ocl_o');
select test.mk_renter('ocl_r');
create function test.ocl_day(p_days integer) returns text language sql stable as $$
  select to_char(app.today() + p_days, 'YYYY-MM-DD') || ' 10:00' $$;
create function test.oclb(p text) returns uuid language sql stable as $$ select test.id('booking:' || p) $$;
create function test.ocl(p_user text, p_call text, p_name text, p jsonb default '{}') returns jsonb language sql as $$
  select app.door(test.id(p_user), 'aal2', p_call, p_name, p) $$;
create function test.ocl_va(p_user text, p_name text, p_booking text, p jsonb default '{}') returns jsonb language sql as $$
  select app.door(test.id(p_user), 'aal2', 'va_do', p_name, jsonb_build_object('booking', test.oclb(p_booking))
    || case when p_name = 'send_offer' then '{"sales_choice": "for_carmacars"}'::jsonb else '{}'::jsonb end || p) $$;
create function test.ocl_claim(p_user text, p_booking text, p_mode text default 'claim') returns jsonb language sql as $$
  select app.door(test.id(p_user), 'aal2', 'ops_do', 'request_claim', jsonb_build_object('booking', test.oclb(p_booking), 'mode', p_mode)) $$;
create function test.ocl_state(p_user text, p_booking text) returns jsonb language sql as $$
  select app.door(test.id(p_user), 'aal2', 'ops_do', 'request_state', jsonb_build_object('booking', test.oclb(p_booking))) $$;
create function test.ocl_status(p text) returns text language sql stable as $$ select status::text from bookings where id = test.oclb(p) $$;

-- seven requests from the website, an hour old (open to Sales), except OCL-5 (just in) and OCL-7 (entered by staff, just in)
select test.mk_booking('OCL-' || n, 'OCL' || chr(64 + n), 'ocl_r', test.ocl_day(4 + n), test.ocl_day(6 + n), 'requested') from generate_series(1, 8) n;
update bookings set requested_at = now() - interval '1 hour' where id in (select test.oclb('OCL-' || n) from generate_series(1, 8) n);
update bookings set requested_at = now() where id in (test.oclb('OCL-5'), test.oclb('OCL-7'));
insert into booking_events (booking_id, kind, from_status, to_status, actor_type, actor_user_id) values (test.oclb('OCL-7'), 'requested', null, 'requested', 'staff', test.id('ocl_cs'));
select app.raise_task('booking_request', format('New booking request %s', 'OCL-' || n), p_booking => test.oclb('OCL-' || n)) from generate_series(1, 4) n;

-- ================================================================ 1. the claim and the single answer
select test.eq('claim: customer service opens OCL-1 to answer it and holds it', (test.ocl_claim('ocl_cs', 'OCL-1') #>> '{claim,mine}'), 'true');
select test.eq('claim: the request''s task goes to them (in progress)', (select assigned_to::text || '/' || status from tasks where booking_id = test.oclb('OCL-1') and task_type = 'booking_request'),
  test.id('ocl_cs')::text || '/in_progress');
select test.ok('claim: the others see who and since when', (test.ocl_state('ocl_cs2', 'OCL-1') #>> '{claim,text}') like 'Being answered by Ocl Cs since %'
  and (test.ocl_state('ocl_cs2', 'OCL-1') #>> '{claim,mine}') = 'false');
select test.eq('claim: another person opening it does not take it', (test.ocl_claim('ocl_cs2', 'OCL-1') #>> '{claim,by}'), test.id('ocl_cs')::text);
select test.throws('claim: another person cannot send the offer meanwhile', $$select test.ocl_va('ocl_cs2', 'send_offer', 'OCL-1')$$, 'Being answered by Ocl Cs since%');
select test.throws('claim: nor decline it', $$select test.ocl_va('ocl_cs2', 'decline_request', 'OCL-1', '{"note": "No car"}')$$, 'Being answered by Ocl Cs since%');
select test.throws('claim: nor ask the renter', $$select test.ocl_va('ocl_cs2', 'ask_info', 'OCL-1', '{"question": "Which hotel?"}')$$, 'Being answered by Ocl Cs since%');
select test.throws('claim: only an Admin takes over a live claim', $$select test.ocl_claim('ocl_cs2', 'OCL-1', 'takeover')$$, '%only an Admin takes over%');
select test.throws('claim: app.send_offer itself refuses it for any caller', format($$select app.send_offer(%L, %L)$$, test.oclb('OCL-1'), test.id('ocl_cs2')), 'Being answered by Ocl Cs since%');
select test.eq('send: the person answering sends the offer (version 1)', (test.ocl_va('ocl_cs', 'send_offer', 'OCL-1') ->> 'version'), '1');
select test.ok('send: the claim ends with the answer', not exists (select 1 from request_claims where booking_id = test.oclb('OCL-1')));
select test.throws('late send: a second offer is refused with who answered and when', $$select test.ocl_va('ocl_cs2', 'send_offer', 'OCL-1')$$,
  'Already answered by Ocl Cs at %: open the offer to see it.');
select test.throws('late decline: refused too', $$select test.ocl_va('ocl_cs2', 'decline_request', 'OCL-1', '{"note": "No car"}')$$, 'Already answered by Ocl Cs at %');
select test.throws('late question: refused too', $$select test.ocl_va('ocl_cs2', 'ask_info', 'OCL-1', '{"question": "Which hotel?"}')$$, 'Already answered by Ocl Cs at %');
select test.eq('late send: still one offer', (select count(*) from booking_offers where booking_id = test.oclb('OCL-1')), 1::bigint);

-- ================================================================ 2. a stale screen cannot overwrite a newer offer
select test.eq('edit: sent again from the screen of version 1 (version 2)', (test.ocl('ocl_admin', 'admin_do', 'resend_offer', jsonb_build_object('booking', test.oclb('OCL-1'), 'expected_version', 1,
  'expires_at', now() + interval '2 days')) ->> 'version'), '2');
select test.throws('edit: a change from a screen still showing version 1 is refused', format($$select test.ocl('ocl_cs2', 'ops_do', 'offer_revise', %L::jsonb)$$,
  jsonb_build_object('booking', test.oclb('OCL-1'), 'changes', '{}'::jsonb, 'expected_version', 1)), 'Changed by Ocl Admin at % (now version 2): open the offer to see it.');
select test.throws('edit: withdraw from a stale screen is refused', $$select test.ocl_va('ocl_cs2', 'withdraw_offer', 'OCL-1', '{"expected_version": 1}')$$, 'Changed by Ocl Admin%');
select test.throws('edit: approved by phone from a stale screen is refused', format($$select test.ocl('ocl_admin', 'admin_do', 'approve_offer_by_phone', %L::jsonb)$$,
  jsonb_build_object('booking', test.oclb('OCL-1'), 'expected_version', 1)), 'Changed by Ocl Admin%');
select test.throws('edit: "send the offer" on an offer that is out, without the version, is a second answer', $$select test.ocl_va('ocl_cs2', 'send_offer', 'OCL-1')$$, 'Already answered by Ocl Admin at %');
select test.eq('edit: with the current version it goes (version 3)', (test.ocl_va('ocl_cs2', 'send_offer', 'OCL-1', '{"expected_version": 2}') ->> 'version'), '3');

-- ================================================================ 3. run out, renewed, released, taken over
select test.ocl_claim('ocl_cs', 'OCL-2');
update request_claims set claimed_at = now() - interval '25 minutes', expires_at = now() - interval '5 minutes' where booking_id = test.oclb('OCL-2');
select test.ok('expiry: a claim that ran out shows nobody', (test.ocl_state('ocl_cs2', 'OCL-2') -> 'claim') = 'null'::jsonb);
select test.lives('expiry: anyone may answer it now', format($$select app.request_answer_guard(%L, %L, 'offer')$$, test.id('ocl_cs2'), test.oclb('OCL-2')));
select test.eq('expiry: the next person opening it takes it over', (test.ocl_claim('ocl_cs2', 'OCL-2') #>> '{claim,mine}'), 'true');
select test.ok('expiry: logged on the booking history', exists (select 1 from booking_events where booking_id = test.oclb('OCL-2') and kind = 'claim_taken_over'
  and actor_user_id = test.id('ocl_cs2') and note like 'Taken over from Ocl Cs (their claim had run out at %)'));
select test.eq('expiry: the task follows', (select assigned_to from tasks where booking_id = test.oclb('OCL-2') and task_type = 'booking_request'), test.id('ocl_cs2'));

select test.ocl_claim('ocl_cs', 'OCL-3');
select test.eq('Admin: opening it does not take it from the person', (test.ocl_claim('ocl_admin', 'OCL-3') #>> '{claim,mine}'), 'false');
select test.ok('Admin: may press Take over', (test.ocl_state('ocl_admin', 'OCL-3') ->> 'admin')::boolean);
select test.eq('Admin: takes it over at any time', (test.ocl_claim('ocl_admin', 'OCL-3', 'takeover') #>> '{claim,mine}'), 'true');
select test.ok('Admin: the takeover is in the history', exists (select 1 from booking_events where booking_id = test.oclb('OCL-3') and kind = 'claim_taken_over'
  and actor_user_id = test.id('ocl_admin') and note = 'Taken over from Ocl Cs (by an Admin)'));
select test.throws('Admin: the earlier person can no longer send', $$select test.ocl_va('ocl_cs', 'send_offer', 'OCL-3')$$, 'Being answered by Ocl Admin since%');

select test.ocl_claim('ocl_cs', 'OCL-4');
update request_claims set expires_at = now() + interval '1 minute' where booking_id = test.oclb('OCL-4');
select test.ok('renew: working on it renews the claim (20 minutes)', (test.ocl_claim('ocl_cs', 'OCL-4', 'renew') #>> '{claim,until}')::timestamptz > now() + interval '19 minutes');
select test.eq('renew: someone else renewing does not take it', (test.ocl_claim('ocl_cs2', 'OCL-4', 'renew') #>> '{claim,by}'), test.id('ocl_cs')::text);
select test.ok('release: leaving the page ends the claim', (test.ocl('ocl_cs', 'ops_do', 'request_release', jsonb_build_object('booking', test.oclb('OCL-4'))) -> 'claim') = 'null'::jsonb);
select test.eq('release: the task goes back to the queue', (select coalesce(assigned_to::text, 'none') || '/' || status from tasks where booking_id = test.oclb('OCL-4') and task_type = 'booking_request'), 'none/open');
select test.ok('release: someone else''s release does nothing', (select (test.ocl_claim('ocl_cs', 'OCL-4') #>> '{claim,mine}') = 'true'
  and (test.ocl('ocl_cs2', 'ops_do', 'request_release', jsonb_build_object('booking', test.oclb('OCL-4'))) #>> '{claim,by}') = test.id('ocl_cs')::text));
update program_settings set request_claim_minutes = 30;
select test.ok('setting: request_claim_minutes sets how long', (test.ocl_claim('ocl_cs', 'OCL-4', 'renew') #>> '{claim,until}')::timestamptz > now() + interval '29 minutes');
update program_settings set request_claim_minutes = 20;
delete from request_claims where booking_id = test.oclb('OCL-4');

-- ================================================================ 4. two at the same moment (two connections, where dblink is installed)
create or replace function pg_temp.race(p_booking text, p_first text, p_second text) returns text language plpgsql as $$
declare
  c text := format('host=%s port=%s dbname=%s user=%s', split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user);
  a text; b text;
begin
  begin
    create extension if not exists dblink with schema test;
  exception when others then return 'skipped';
  end;
  begin
    perform test.dblink_connect('ocl1', c); perform test.dblink_connect('ocl2', c);
  exception when others then return 'skipped';
  end;
  perform test.dblink_exec('ocl1', 'begin');
  select x into a from test.dblink('ocl1', p_first) as t(x text);
  perform test.dblink_send_query('ocl2', p_second);
  perform pg_sleep(0.3);
  perform test.dblink_exec('ocl1', 'commit');
  begin
    select x into b from test.dblink_get_result('ocl2') as t(x text);
  exception when others then b := sqlerrm;
  end;
  perform test.dblink_disconnect('ocl1'); perform test.dblink_disconnect('ocl2');
  return coalesce(a, '') || ' | ' || coalesce(b, '');
end $$;
create temp table ocl_race (k text, v text);
insert into ocl_race select 'offer', pg_temp.race('OCL-6',
  format('select app.door(%L, ''aal2'', ''va_do'', ''send_offer'', %L::jsonb) ->> ''version''', test.id('ocl_cs'), jsonb_build_object('booking', test.oclb('OCL-6'), 'sales_choice', 'for_carmacars')),
  format('select app.door(%L, ''aal2'', ''va_do'', ''send_offer'', %L::jsonb) ->> ''version''', test.id('ocl_cs2'), jsonb_build_object('booking', test.oclb('OCL-6'), 'sales_choice', 'for_carmacars')));
select test.ok('race: two offers at once, the first wins and the second is told who answered (or dblink is not installed)',
  (select v = 'skipped' or (v like '1 | %Already answered by Ocl Cs at %: open the offer to see it.%') from ocl_race where k = 'offer'), (select v from ocl_race where k = 'offer'));
select test.ok('race: never two offers on one request', (select count(*) <= 1 from booking_offers where booking_id = test.oclb('OCL-6')));
insert into ocl_race select 'decline', pg_temp.race('OCL-4',
  format('select app.door(%L, ''aal2'', ''va_do'', ''decline_request'', %L::jsonb) is not null', test.id('ocl_cs'), jsonb_build_object('booking', test.oclb('OCL-4'), 'note', 'No car those days')),
  format('select app.door(%L, ''aal2'', ''va_do'', ''send_offer'', %L::jsonb) ->> ''version''', test.id('ocl_cs2'), jsonb_build_object('booking', test.oclb('OCL-4'), 'sales_choice', 'for_carmacars')));
select test.ok('race: a decline and an offer at once, the offer is refused (or dblink is not installed)',
  (select v = 'skipped' or (v like 't | %Already answered by Ocl Cs at %: open the booking to see it.%') from ocl_race where k = 'decline'), (select v from ocl_race where k = 'decline'));
select test.ok('race: the declined request has no offer', (select v = 'skipped' from ocl_race where k = 'decline')
  or (test.ocl_status('OCL-4') = 'declined' and not exists (select 1 from booking_offers where booking_id = test.oclb('OCL-4'))));
drop extension if exists dblink;

-- ================================================================ 5. the lists and Admin > Today
select test.ok('lists: the requests list says who answers it (and Assigned)', (select x #>> '{claim,name}' = 'Ocl Cs2' and x ->> 'assigned' = 'Ocl Cs2'
  from jsonb_array_elements(test.ocl('ocl_admin', 'admin_read', 'requests')) x where x ->> 'booking_number' = 'OCL-2'));
select test.ok('lists: the person answering sees it as theirs', (select (x #>> '{claim,mine}')::boolean from jsonb_array_elements(test.ocl('ocl_cs2', 'va_read', 'requests')) x where x ->> 'booking_number' = 'OCL-2'));
select test.ok('Today: the "Answer the request" line says who is answering it', (select x ->> 'why' like '%Being answered by Ocl Cs2 since %' and x #>> '{claim,name}' = 'Ocl Cs2'
  from jsonb_array_elements(app.todo_prompts(test.id('ocl_admin')) -> 'prompts') x where x ->> 'key' = 'request:' || test.oclb('OCL-2')));

-- ================================================================ 6. Sales wait for customer service first
select test.ok('Sales: a request just in waits for customer service', (test.ocl_state('ocl_sales', 'OCL-5') ->> 'sales_waits')::boolean
  and (test.ocl_state('ocl_sales', 'OCL-5') ->> 'sales_text') like 'Open to Sales at % if nobody answers');
select test.ok('Sales: the list says when it opens to them', (select (x ->> 'sales_waits')::boolean and (x ->> 'sales_opens_at')::timestamptz between now() + interval '14 minutes' and now() + interval '16 minutes'
  from jsonb_array_elements(test.ocl('ocl_sales', 'va_read', 'requests')) x where x ->> 'booking_number' = 'OCL-5'));
select test.ok('Sales: opening it does not claim it', (test.ocl_claim('ocl_sales', 'OCL-5') -> 'claim') = 'null'::jsonb);
select test.throws('Sales: cannot send the offer yet', $$select test.ocl_va('ocl_sales', 'send_offer', 'OCL-5')$$, '%it opens to Sales at % if nobody answers it.');
select test.throws('Sales: nor decline it', $$select test.ocl_va('ocl_sales', 'decline_request', 'OCL-5', '{"note": "No"}')$$, '%opens to Sales%');
select test.throws('Sales: nor take it over', $$select test.ocl_claim('ocl_sales', 'OCL-5', 'takeover')$$, '%opens to Sales%');
select test.ok('Sales: customer service sees the same note but may answer', (test.ocl_state('ocl_cs', 'OCL-5') ->> 'sales_waits') = 'false' and (test.ocl_state('ocl_cs', 'OCL-5') ->> 'sales_text') is not null);
select test.ok('Sales: a request staff entered has no wait', (test.ocl_state('ocl_sales', 'OCL-7') ->> 'sales_waits') = 'false' and (test.ocl_state('ocl_sales', 'OCL-7') -> 'sales_opens_at') = 'null'::jsonb);
select test.eq('Sales: no task before it opens', (select count(*) from tasks where booking_id = test.oclb('OCL-5') and task_type = 'request_open_to_sales'), 0::bigint);
-- 3462: the Sales To do is raised in business hours only (8 am to 9 pm Toronto); outside them the job waits for the morning, so the job runs at now, or at the next noon
create function test.ocl_business_now() returns timestamptz language sql stable as $$
  select case when app.r49_business_hours(now()) then now()
              else ((date_trunc('day', now() at time zone 'America/Toronto') + case when extract(hour from now() at time zone 'America/Toronto') < 8 then interval '12 hours' else interval '36 hours' end) at time zone 'America/Toronto') end $$;
select app.job_requests_open_to_sales(now());
select test.eq('Sales: still none before the wait is over', (select count(*) from tasks where booking_id = test.oclb('OCL-5') and task_type = 'request_open_to_sales'), 0::bigint);
-- a claim that ran out does not restart the wait
select test.ocl_claim('ocl_cs', 'OCL-5');
update request_claims set expires_at = now() - interval '1 minute' where booking_id = test.oclb('OCL-5');
update bookings set requested_at = now() - interval '31 minutes' where id = test.oclb('OCL-5');
select test.ok('Sales: once the wait is over it is open to them (the claim that ran out does not restart it)', (test.ocl_state('ocl_sales', 'OCL-5') ->> 'sales_waits') = 'false');
select app.job_requests_open_to_sales(test.ocl_business_now());
select test.ok('Sales: a task in the Sales queue tells them it is open', exists (select 1 from tasks where booking_id = test.oclb('OCL-5') and task_type = 'request_open_to_sales'
  and queue = 'sales' and status = 'open' and title like 'Answer Ocl R''s request for %: open to Sales now'));
select app.job_requests_open_to_sales(test.ocl_business_now());
select test.eq('Sales: one task, however often the job runs', (select count(*) from tasks where booking_id = test.oclb('OCL-5') and task_type = 'request_open_to_sales'), 1::bigint);
select test.eq('Sales: they take it like anyone', (test.ocl_claim('ocl_sales', 'OCL-5') #>> '{claim,mine}'), 'true');
select test.ok('Sales: the takeover of the expired claim is logged', exists (select 1 from booking_events where booking_id = test.oclb('OCL-5') and kind = 'claim_taken_over' and actor_user_id = test.id('ocl_sales')));
-- 5770 (REQ-583): Sales sends the first offer after a call that connects or two calls
select test.throws('Sales: no offer before calling the customer', $$select test.ocl_va('ocl_sales', 'send_offer', 'OCL-5')$$, 'Call the customer first%');
-- 6400 (REQ-866, 869, 870): no text or email before a call attempt, and no answer to a request nobody claimed
select test.ok('6400: Sales may not text the person with an open request before a call attempt', app.contact_blocked(test.id('ocl_sales'), null, (select renter_id from bookings where id = test.oclb('OCL-5')), null));
select test.throws('6400: Sales cannot answer a request nobody holds', $$select test.ocl_va('ocl_sales', 'send_offer', 'OCL-8')$$, 'Claim this request first%');
select test.ok('6400: Admin is not asked', not app.contact_blocked(test.id('ocl_admin'), null, (select renter_id from bookings where id = test.oclb('OCL-5')), null));
insert into leads (kind, name, phone, source, status, assigned_to) values ('contact', 'Ocl Lead', '+14165550188', 'web', 'new', null);
update leads set assigned_to = test.id('ocl_sales') where name = 'Ocl Lead';
select test.throws('6400: Sales cannot text a lead before calling', format($$select app.lead_contact(%L, jsonb_build_object('lead', %L, 'channel', 'text'))$$, test.id('ocl_sales'), (select id from leads where name = 'Ocl Lead')), 'Call them first%');
-- 7344 (REQ-1256, BR-501): a lead with no phone number has nothing to call, so Sales may email it at once
insert into leads (kind, name, email, source, status, assigned_to) values ('contact', 'Ocl NoPhone', 'ocl-nophone@example.test', 'web', 'new', null);
update leads set assigned_to = test.id('ocl_sales') where name = 'Ocl NoPhone';
select test.ok('7344: no phone on the lead, so no call is asked before an email', not app.contact_blocked(test.id('ocl_sales'), (select id from leads where name = 'Ocl NoPhone'), null, null));
select app.lead_contact(test.id('ocl_sales'), jsonb_build_object('lead', (select id from leads where name = 'Ocl Lead'), 'channel', 'call'));
select test.ok('6400: after one call attempt the text is allowed', (select app.lead_contact(test.id('ocl_sales'), jsonb_build_object('lead', (select id from leads where name = 'Ocl Lead'), 'channel', 'text')) is not null));
-- 6404 (REQ-874, REQ-865): another salesperson still sees a claimed lead, and a person someone works is one person
update leads set created_at = now() - interval '1 hour' where name = 'Ocl Lead';
select test.ok('6404: a lead another salesperson works is still listed for the others', app.sl_sees(test.id('ocl_sales2'), (select l from leads l where l.name = 'Ocl Lead')));
select test.eq('6404: the person with an open request is handled by the one answering it', app.person_handler(null, (select email from renters where id = (select renter_id from bookings where id = test.oclb('OCL-5'))), null), test.id('ocl_sales'));
select test.sales_called(test.id('ocl_sales'), (select renter_id from bookings where id = test.oclb('OCL-5')));
select test.eq('Sales: they send the offer', (test.ocl_va('ocl_sales', 'send_offer', 'OCL-5') ->> 'version'), '1');
select test.eq('Sales: the task is done with the answer', (select status from tasks where booking_id = test.oclb('OCL-5') and task_type = 'request_open_to_sales'), 'done');
select test.eq('Sales: the first offer still credits its sender (unchanged)', (select sales_staff_id from bookings where id = test.oclb('OCL-5')), test.id('ocl_sales'));
-- after the wait it is never Sales' alone: whoever claims first holds it
select test.eq('after the wait: customer service still claims an unclaimed request', (test.ocl_claim('ocl_cs', 'OCL-8') #>> '{claim,mine}'), 'true');
select test.ocl('ocl_cs', 'ops_do', 'request_release', jsonb_build_object('booking', test.oclb('OCL-8')));
select test.eq('after the wait: Sales claim it first', (test.ocl_claim('ocl_sales', 'OCL-8') #>> '{claim,mine}'), 'true');
select test.eq('after the wait: customer service cannot take a request Sales are answering', (test.ocl_claim('ocl_cs', 'OCL-8') #>> '{claim,by}'), test.id('ocl_sales')::text);
select test.throws('after the wait: nor send the offer on it', $$select test.ocl_va('ocl_cs', 'send_offer', 'OCL-8')$$, 'Being answered by Ocl Sales since%');
select test.throws('after the wait: nor take it over', $$select test.ocl_claim('ocl_cs', 'OCL-8', 'takeover')$$, '%only an Admin takes over%');
select test.eq('after the wait: an Admin can take it over', (test.ocl_claim('ocl_admin', 'OCL-8', 'takeover') #>> '{claim,mine}'), 'true');
update program_settings set request_sales_after_minutes = 0;
select test.ok('setting: 0 opens a request to Sales at once', (test.ocl_state('ocl_sales', 'OCL-2') ->> 'sales_waits') = 'false');
update program_settings set request_sales_after_minutes = 15;  -- 5641: the wait is 15 minutes

-- ================================================================ 6b. an in-person Sales assistant with a $0 single limit (2026-10-28)
-- The owner: an in-person Sales person opening a website request could not press anything, could not see the renter's phone
-- or email, and could not send the offer. The database side: after the wait, with nobody else on it, they read the renter's
-- contact, save and send an ordinary offer at the rate sheet price (the single limit is for money taken or given back, never
-- for an offer); while an Admin holds the request they are told who and until when, and once that claim runs out it is theirs.
select test.mk_user('ocl_sales_ip', 'va', 'sales');
update staff_profiles set single_limit_cents = 0 where user_id = test.id('ocl_sales_ip');
select test.mk_vehicle('OCLI', 'ocl_o');
select test.mk_booking('OCL-9', 'OCLI', 'ocl_r', test.ocl_day(14), test.ocl_day(16), 'requested');
update bookings set requested_at = now() - interval '31 minutes' where id = test.oclb('OCL-9');
select test.eq('in person: the Sales assistant is in person with a $0 single limit',
  (select sales_work_mode || '/' || single_limit_cents from staff_profiles where user_id = test.id('ocl_sales_ip')), 'in_person/0');
select test.ok('in person: the renter''s email and mobile reach the Sales page (the mobile masked for Sales, 0970)',
  (select x #>> '{renter,email}' = 'ocl_r@example.test' and x #>> '{renter,mobile}' = '(647) ' || chr(8226) || chr(8226) || chr(8226) || '-' || chr(8226) || chr(8226) || '99'
     from (select app.door(test.id('ocl_sales_ip'), 'aal2', 'va_read', 'booking', jsonb_build_object('number', 'OCL-9', '_va', 'sales')) x) y));
select test.eq('in person: an Admin opens it first and holds it', (test.ocl_claim('ocl_admin', 'OCL-9') #>> '{claim,mine}'), 'true');
select test.ok('in person: Sales see who holds it and until when (no wait left)', (select s ->> 'sales_waits' = 'false' and s #>> '{claim,name}' = 'Ocl Admin' and (s #>> '{claim,until}') is not null
  from (select test.ocl_state('ocl_sales_ip', 'OCL-9') s) y));
select test.throws('in person: the send is refused with who and until when', $$select test.ocl_va('ocl_sales_ip', 'send_offer', 'OCL-9')$$,
  'Being answered by Ocl Admin since %: it is theirs until % unless they finish sooner (an Admin can take it over).');
update request_claims set expires_at = now() - interval '1 minute' where booking_id = test.oclb('OCL-9');
select test.eq('in person: the Admin''s claim ran out (idle): Sales take it', (test.ocl_claim('ocl_sales_ip', 'OCL-9') #>> '{claim,mine}'), 'true');
select test.lives('in person: Save with nothing changed', format($$select app.door(%L, 'aal2', 'va_do', 'booking_save', %L::jsonb)$$, test.id('ocl_sales_ip'),
  jsonb_build_object('booking', test.oclb('OCL-9'), 'changes', '{}'::jsonb, 'internal_note', '', '_va', 'sales')));
select test.sales_called(test.id('ocl_sales_ip'), (select renter_id from bookings where id = test.oclb('OCL-9')));
select test.eq('in person: the offer at the rate sheet price goes out (the $0 single limit does not stop it)',
  (test.ocl_va('ocl_sales_ip', 'send_offer', 'OCL-9', jsonb_build_object('changes', '{}'::jsonb, 'message', '', 'expires_at', now() + interval '24 hours', '_va', 'sales')) ->> 'version'), '1');
select test.eq('in person: one offer, sent by them', (select count(*)::text || '/' || min(sent_by::text) from booking_offers where booking_id = test.oclb('OCL-9')), '1/' || test.id('ocl_sales_ip')::text);

-- 6407-era (REQ-879, the co-owner edit 13): no licence gate on the offer; the sales rep can open the licence review for the same request
select test.ok('a sales rep can open the licence review of an offered request',
  app.sales_licence_can(test.id('ocl_sales_ip'), test.oclb('OCL-9')));
-- ================================================================ 6407 (REQ-872): the Marketing tab carries the person's own extension
insert into staff_phone_lines (user_id, extension) select test.id('ocl_sales2'), '9871' where not exists (select 1 from staff_phone_lines where user_id = test.id('ocl_sales2'));
select test.ok('the Marketing tab data holds the salesperson''s own extension', (app.mp_team_read(test.id('ocl_sales2')) #>> '{ext,extension}') is not null);

-- ================================================================ 7. privileges
select test.throws('privileges: a browser session cannot claim', format($$set local role authenticated; select app.request_claim(%L, %L)$$, test.id('ocl_cs'), test.oclb('OCL-2')), 'permission denied%');
select test.throws('privileges: nor read the claims table', $$set local role authenticated; select count(*) from public.request_claims$$, 'permission denied%');
select test.throws('privileges: a renter cannot use the claim door', format($$select app.door(%L, 'aal1', 'ops_do', 'request_claim', %L::jsonb)$$, test.id('ocl_r'), jsonb_build_object('booking', test.oclb('OCL-2'))), 'Not permitted');

-- 6413 (REQ-865, the owner Dec 11): a group is named by one label, never by the names of its people
select test.eq('audience label: Sales', app.audience_label('staff_va_sales'), 'All Sales');
select test.eq('audience label: owners', app.audience_label('owner'), 'All owners');
select test.eq('audience label: any other staff group', app.audience_label('staff_something'), 'All staff');
select app.lead_alert_emit('staff_hot_visitor', 'visitor', gen_random_uuid(), 'grp6413', 'Hot visitor: Test', 'Score 9', '{}'::jsonb);
select test.ok('lead alert to the group ends "Sent to All Sales."', exists (select 1 from app_events e where e.code = 'staff_hot_visitor' and e.payload ->> 'alert_title' = 'Hot visitor: Test' and (e.payload ->> 'alert_body') = 'Score 9 Sent to All Sales.'));
select app.lead_alert_emit('staff_hot_visitor', 'visitor', gen_random_uuid(), 'one6413', 'Hot visitor: Worked', 'Score 9', jsonb_build_object('assigned_to', gen_random_uuid()));
select test.ok('a person someone already works is not announced as a group', exists (select 1 from app_events e where e.code = 'staff_hot_visitor' and e.payload ->> 'alert_title' = 'Hot visitor: Worked' and (e.payload ->> 'alert_body') = 'Score 9'));
-- 7353 (REQ-1247, REQ-1248): a hot visitor alert carries score, reasons and city, and the feed names what an alert is about
select test.ok('the hot visitor alert puts score, reasons and city in its event, and the score first in its words',
  pg_get_functiondef('app.hot_visitor_alert()'::regprocedure) like '%''reasons''%' and pg_get_functiondef('app.hot_visitor_alert()'::regprocedure) like '%''Score '' || coalesce(new.score, 0)%');
select test.ok('the Alerts feed returns entity, entity_id and data',
  pg_get_functiondef('app.server_alert_feed(uuid, integer, text)'::regprocedure) like '%''entity_id'', n.entity_id%' and pg_get_functiondef('app.server_alert_feed(uuid, integer, text)'::regprocedure) like '%''data'', (select jsonb_strip_nulls%');

-- 7429 (REQ-1247): the feed says who an alert is about, so one person's visit, chat, lead and booking are one card
select test.mk_renter('aw_ren'), test.mk_renter('aw_other');
update renters set mobile = '416-555-0731' where id = test.id('renter:aw_ren');
update renters set mobile = '416-555-0732' where id = test.id('renter:aw_other');
insert into visitor_sessions (id, visitor_id, known_email, started_at, last_seen_at) values (test.id('ses:aw'), test.id('vis:aw'), 'AW_ren@example.test', '2026-12-01 15:00+00', '2026-12-01 15:05+00');
insert into leads (id, kind, phone) values (test.id('lead:aw'), 'contact', '(416) 555-0731');
select test.ok('a visit shares a mark with the renter of its known email', app.alert_who('visitor', test.id('vis:aw')) && app.alert_who('renter', test.id('renter:aw_ren')));
select test.ok('a lead shares a mark with the renter of its phone', app.alert_who('lead', test.id('lead:aw')) && app.alert_who('renter', test.id('renter:aw_ren')));
select test.ok('another renter shares none', not (app.alert_who('renter', test.id('renter:aw_other')) && app.alert_who('renter', test.id('renter:aw_ren'))));
insert into contact_captures (visitor_id, form, email) values (test.id('vis:aw'), 'contact', 'aw_other@example.test');
select test.ok('a browser that named two people joins neither', not (app.alert_who('visitor', test.id('vis:aw')) && (app.alert_who('renter', test.id('renter:aw_ren')) || app.alert_who('renter', test.id('renter:aw_other')))));
select test.ok('a car is about nobody, and no email or phone is in a mark', app.alert_who('vehicle', test.id('renter:aw_ren')) is null
  and array_to_string(app.alert_who('renter', test.id('renter:aw_ren')), ' ') !~ '@|416');
select test.ok('the Alerts feed carries the marks and only the server can read them',
  pg_get_functiondef('app.server_alert_feed(uuid, integer, text)'::regprocedure) like '%''who'', app.alert_who(n.entity, n.entity_id)%'
  and not has_function_privilege('authenticated', 'app.alert_who(text, uuid)', 'execute') and not has_function_privilege('anon', 'app.alert_who(text, uuid)', 'execute'));

-- 6417 (REQ-877, the owner Dec 11): the month's top seller gets 1 free day, not 2
select test.eq('top seller of the month: 1 free day', (app.settings()).staff_perk_top_seller_days, 1);

-- and leaves money To do's and young ones. Fixtures start with "tp20". Fixed dates (no today).

select test.mk_owner('tp20_own');
select test.mk_vehicle('TP20V', 'tp20_own');
select test.mk_renter('tp20_ren');
select test.mk_booking('TP2001', 'TP20V', 'tp20_ren', '2026-10-01 10:00', '2026-10-03 10:00', 'returned');
select test.mk_booking('TP2002', 'TP20V', 'tp20_ren', '2026-10-05 10:00', '2026-10-07 10:00', 'on_rent');

create function pg_temp.mk(p_type text, p_number text, p_created timestamptz) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into tasks (task_type, queue, title, status, priority, booking_id, created_at)
  select p_type, 'cs', p_type || ' ' || coalesce(p_number, 'none'), 'open', 'normal', (select id from bookings where booking_number = p_number), p_created
  returning id into v;
  return v;
end $$;

select pg_temp.mk('live_rental_identity', 'TP2001', '2026-10-02 10:00+00');   -- rental over
select pg_temp.mk('live_rental_identity', 'TP2002', '2026-10-06 10:00+00');   -- rental live
select pg_temp.mk('period_charge_failed', 'TP2001', '2026-10-02 10:00+00');         -- money: never closed here
select pg_temp.mk('handover_details', 'TP2001', '2026-10-02 10:00+00');        -- 14 days old
select pg_temp.mk('handover_details', 'TP2002', '2026-11-30 10:00+00');        -- young

-- 7766 (REQ-1405): a renter with the Protection Plan has no proof to send
select pg_temp.mk('live_rental_coverage', 'TP2002', '2026-10-06 10:00+00');
update bookings set coverage_option = 3 where booking_number = 'TP2002';

select app.job_todo_sweep('2026-12-01 12:00+00');
select test.eq('Protection Plan: the coverage proof To do closes', (select status::text || '|' || (completion_note like '%No proof to send%') from tasks where title = 'live_rental_coverage TP2002'), 'cancelled|true');
select test.eq('over rental: the live check is closed', (select status::text from tasks where title = 'live_rental_identity TP2001'), 'cancelled');
select test.eq('live rental: the check stays', (select status::text from tasks where title = 'live_rental_identity TP2002'), 'open');
select test.eq('money To do stays open', (select status::text from tasks where title = 'period_charge_failed TP2001'), 'open');
select test.eq('old handover record is closed with its reason',
  (select count(*) from tasks where title = 'handover_details TP2001' and status::text = 'cancelled' and completion_note is not null), 1::bigint);
select test.eq('young handover record stays', (select count(*) from tasks where title = 'handover_details TP2002' and status::text = 'open'), 1::bigint);
-- 6535: one roll-up To do for cars with no service record, never one per car
select app.maint_backfill_rollup();
select test.ok('service records: at most one open roll-up To do, no per-car ones',
  (select count(*) from tasks where task_type = 'maintenance_backfill' and status::text = 'open') <= 1
  and not exists (select 1 from tasks where task_type = 'maintenance_backfill' and status::text = 'open' and dedupe_key like 'maint_backfill:%'));
-- 6556 (REQ-551): live cars missing the odometer or next oil change are one fleet To do, never one per car
select test.ok('live cars missing readings: at most one open To do, and it names a count',
  (select count(*) from tasks where task_type = 'car_readings_missing' and status::text = 'open') <= 1
  and not exists (select 1 from tasks where task_type = 'car_readings_missing' and status::text = 'open' and title not like 'Live cars missing the odometer or next oil change: %'));

-- 6644 (REQ-1067, the owner Dec 12 "Bill the renter"): a toll inside a real rental matches that renter although the owner start date came later;
-- tie_toll ties a toll the matcher only calls "review" (near the pickup) to a chosen booking, and only to a booking that had the car then.
select test.mk_user('tp20_adm', 'admin');
update vehicles set enrollment_date = '2026-10-31' where id = test.id('vehicle:TP20V');
select test.eq('toll in a rental before the owner start date: the renter is the only candidate',
  (app.match_toll_candidates(test.id('vehicle:TP20V'), timestamptz '2026-10-02 10:00+00', false) ->> 'decision') || '/'
  || (app.match_toll_candidates(test.id('vehicle:TP20V'), timestamptz '2026-10-02 10:00+00', false) -> 'suggested' ->> 'booking_number'), 'auto/TP2001');
select test.eq('toll with no rental before the owner start date: still the owner',
  app.match_toll_candidates(test.id('vehicle:TP20V'), timestamptz '2026-10-04 10:00+00', false) -> 'suggested' ->> 'kind', 'owner_outside_program');
-- minutes after pickup: near the boundary, so only "review" and a renter match would need tracker proof
insert into toll_tickets (id, kind, authority, plate, vehicle_id, occurred_at, amount_cents)
values (test.id('toll:tp20'), 'parking', '407 ETR', (select plate from vehicles where id = test.id('vehicle:TP20V')), test.id('vehicle:TP20V'),
        (select pickup_at + interval '10 minutes' from bookings where booking_number = 'TP2001'), 500);
select test.throws('tie_toll: a booking that did not have the car then is refused',
  format($$select app.admin_do(%L, 'toll_tie', jsonb_build_object('id', %L, 'booking', 'TP2002', 'note', 'wrong rental on purpose'))$$, test.id('tp20_adm'), test.id('toll:tp20')), '%did not have this car%');
select test.throws('tie_toll: the Admin gives a reason',
  format($$select app.admin_do(%L, 'toll_tie', jsonb_build_object('id', %L, 'booking', 'TP2001', 'note', 'short'))$$, test.id('tp20_adm'), test.id('toll:tp20')), '%note%');
select app.admin_do(test.id('tp20_adm'), 'toll_tie', jsonb_build_object('id', test.id('toll:tp20'), 'booking', 'TP2001', 'note', 'Pickup 10 minutes before the toll'));
select test.eq('tie_toll: the toll is tied to the renter of that booking',
  (select t.matched_to || '/' || t.status::text || '/' || (select booking_number from bookings where id = t.booking_id) from toll_tickets t where t.id = test.id('toll:tp20')), 'renter/matched/TP2001');
select test.eq('tie_toll: the connector maps it to the Admin action', app.api_action('tie_toll') ->> 'name', 'toll_tie');

-- REQ-1149 (7170): the live audit's stale owner requests are one roll-up Admin To do (never one per REQ), refreshed each
-- run, with one Admin alert a day; it closes when a run finds none; a run without the list leaves it alone
create temp table r1149 (k int, r jsonb);
insert into r1149 select 1, app.req_live_audit_report('{"results": [], "stale": [{"id": "REQ-999911", "title": "A", "status": "not started", "age_days": 3, "idle_days": null}, {"id": "REQ-999912", "title": "B", "status": "in progress", "age_days": 9, "idle_days": 2}]}');
insert into r1149 select 2, app.req_live_audit_report('{"results": [], "stale": [{"id": "REQ-999911", "title": "A", "status": "not started", "age_days": 4, "idle_days": null}]}');
select test.eq('REQ-1149 one open To do on the website list (REQ-1377) whatever the number of stale REQs, its list refreshed',
  (select format('%s %s %s', count(*), min(queue), min(title)) from tasks where dedupe_key = 'req_stale' and status = 'open'), '1 tech 1 owner requests are not started or not moving');
select test.ok('REQ-1149 the To do lists each stale REQ with its age',
  (select detail like '%REQ-999911 4d%' and detail not like '%REQ-999912%' from tasks where dedupe_key = 'req_stale' and status = 'open'));
select test.eq('REQ-1149 the Admins get one alert a day',
  (select count(*) from app_events where code = 'staff_alert_normal' and payload ->> 'rule' = 'req_stale'), 1::bigint);
insert into r1149 select 3, app.req_live_audit_report('{"results": []}');
select test.eq('REQ-1149 a run without the list leaves the To do open',
  (select count(*) from tasks where dedupe_key = 'req_stale' and status = 'open'), 1::bigint);
insert into r1149 select 4, app.req_live_audit_report('{"results": [], "stale": []}');
select test.eq('REQ-1149 the To do closes when no REQ is stale',
  (select (r ->> 'stale_closed') || ' ' || (select count(*) from tasks where dedupe_key = 'req_stale' and status = 'open') from r1149 where k = 4), '1 0');
-- 7310 (REQ-1108, restored after the Dec 14 revert): a rental still on rent a day after its return time gets one "Check out" To do;
-- an owner booking gets none; when the car's next rental was picked up, the stuck one is returned by itself, silently
select test.mk_vehicle('TP20X', 'tp20_own');
select test.mk_vehicle('TP20Y', 'tp20_own');
select test.mk_vehicle('TP20Z', 'tp20_own');
select test.mk_booking('TP2005', 'TP20X', 'tp20_ren', '2026-10-01 10:00', '2026-10-03 10:00', 'on_rent');
select test.mk_booking('TP2006', 'TP20Y', 'tp20_ren', '2026-10-05 10:00', '2026-10-06 10:00', 'on_rent', null, 'owner');
select test.mk_booking('TP2007', 'TP20Z', 'tp20_ren', '2026-10-01 10:00', '2026-10-03 10:00', 'on_rent');
select test.mk_booking('TP2008', 'TP20Z', 'tp20_ren', '2026-10-10 10:00', '2026-10-30 10:00', 'on_rent');
select app.job_auto_checkout('2026-10-20 12:00+00');
select app.job_auto_checkout('2026-10-20 13:00+00');
select test.eq('auto check-out: one Check out To do for the stuck rental, none for the owner booking',
  (select string_agg(b.booking_number, ',' order by b.booking_number) from tasks t join bookings b on b.id = t.booking_id
    where t.task_type = 'checkout_needed' and t.status = 'open' and b.booking_number in ('TP2005', 'TP2006', 'TP2007')), 'TP2005');
select test.eq('auto check-out: the next rental of the car started, so the stuck one is returned by itself',
  (select status::text from bookings where booking_number = 'TP2007'), 'returned');
select test.eq('auto check-out: the hourly To do sweep runs it', position('job_auto_checkout' in pg_get_functiondef('app.job_todo_sweep(timestamptz)'::regprocedure)) > 0, true);

-- 6662 (REQ-1082, REQ-1083, the owner Dec 12): a callback To do closes once staff called or texted back; booking To do's of a booking that is over close.
select test.mk_booking('TP2003', 'TP20V', 'tp20_ren', '2026-09-01 10:00', '2026-09-03 10:00', 'cancelled');
select test.mk_booking('TP2004', 'TP20V', 'tp20_ren', '2026-10-12 10:00', '2026-10-14 10:00', 'requested');
insert into phone_threads (id, number, renter_id) values (test.id('thread:tp20a'), '+14165550201', test.id('renter:tp20_ren')), (test.id('thread:tp20b'), '+14165550202', null),
  (test.id('thread:tp20c'), '+14165550203', null);
insert into tasks (id, task_type, queue, title, status, priority, related_table, related_id, created_at)
select test.id('task:tp20' || x), 'phone_missed_call', 'cs', 'tp20 missed ' || x, 'open', 'normal', 'phone_threads', test.id('thread:tp20' || x), '2026-10-10 10:00+00' from unnest(array['a', 'b', 'c']) x;
-- a: staff texted back; b: only the automatic missed-call text; c: nobody
insert into phone_outbox (id, thread_id, to_number, body, kind) values (test.id('out:tp20a'), test.id('thread:tp20a'), '+14165550201', 'Hi, calling you back', 'staff'),
  (test.id('out:tp20b'), test.id('thread:tp20b'), '+14165550202', 'Sorry we missed your call', 'missed_call');
insert into phone_activity (thread_id, kind, direction, outbox_id, created_at) values
  (test.id('thread:tp20a'), 'text', 'out', test.id('out:tp20a'), '2026-10-10 11:00+00'),
  (test.id('thread:tp20b'), 'text', 'out', test.id('out:tp20b'), '2026-10-10 10:01+00');
-- 7524 (REQ-1083): c: Quo's own fixed text, which has no outbox row; d: a person's text typed in the Quo app
insert into phone_threads (id, number) values (test.id('thread:tp20d'), '+14165550204');
insert into tasks (id, task_type, queue, title, status, priority, related_table, related_id, created_at) values
  (test.id('task:tp20d'), 'phone_missed_call', 'cs', 'tp20 missed d', 'open', 'normal', 'phone_threads', test.id('thread:tp20d'), '2026-10-10 10:00+00');
insert into phone_activity (thread_id, kind, direction, body, created_at) values
  (test.id('thread:tp20c'), 'text', 'out', 'Sorry we missed your call! Thanks for leaving a message.', '2026-10-10 10:02+00'),
  (test.id('thread:tp20d'), 'text', 'out', 'Hi, yes we are open tomorrow', '2026-10-10 10:02+00');
select pg_temp.mk('booking_request', 'TP2003', '2026-10-01 10:00+00');
select pg_temp.mk('booking_request', 'TP2004', '2026-10-10 10:00+00');
select app.job_todo_sweep('2026-10-11 12:00+00');
select test.eq('callback: staff texted back, so it is closed', (select status::text from tasks where title = 'tp20 missed a'), 'cancelled');
select test.eq('callback: only the automatic text, so it stays', (select status::text from tasks where title = 'tp20 missed b'), 'open');
select test.eq('callback: only Quo''s own fixed text, so it stays; a text typed in the Quo app closes it',
  (select string_agg(status::text, ',' order by title) from tasks where title in ('tp20 missed c', 'tp20 missed d')), 'open,cancelled');
-- the ones closed by mistake open again, the answered ones do not
update tasks set status = 'cancelled', completed_at = now(), completion_note = 'Staff already called or texted back (Oct 10 06:02): closed by itself' where title = 'tp20 missed c';
select app.missed_call_todos_reopen('2026-10-09 00:00+00');
select test.eq('callback: a To do closed by Quo''s own text is open again, an answered one is not',
  (select string_agg(status::text, ',' order by title) from tasks where title in ('tp20 missed a', 'tp20 missed c', 'tp20 missed d')), 'cancelled,open,cancelled');
select test.eq('booking request of a cancelled booking is closed, a live one stays',
  (select string_agg(t.status::text, ',' order by b.booking_number) from tasks t join bookings b on b.id = t.booking_id where t.task_type = 'booking_request' and b.booking_number in ('TP2004', 'TP2003')), 'cancelled,open');
-- 6676 (REQ-1091): every To do type has an auto-close rule; a type without one cannot be added; chat requests close after a day.
select test.eq('every task rule has an auto-close rule', (select count(*)::int from task_rules where auto_close is null), 0);
select test.eq('a chat request expires after one day', app.todo_expires_after('chat_request'), interval '1 day');
select test.eq('a deposit release is closed by a person, never by the clock', (select auto_close from task_rules where task_type = 'release_deposit') || '/' || coalesce(app.todo_expires_after('release_deposit')::text, 'none'), 'person/none');
select test.throws('a new To do type without an auto-close rule is refused',
  $$insert into task_rules (task_type, queue, title) values ('tp20_no_rule', 'admin', 'x')$$, 'To do type tp20_no_rule has no auto-close%');
-- 7335 (REQ-1227): the connector reopens an expired offer through the Admin action of the Reopen offer button
select test.eq('reopen_offer: the connector maps it to the Admin action', app.api_action('reopen_offer') ->> 'name', 'reopen_expired');

-- 7556, 7557 (REQ-1337): how hot a lead is, its reasons in words, and the alert to the salesperson on shift. Fixtures start with "heat".
-- 1. the heat at a fixed moment: March 4 2031, 3 pm in Toronto
select test.mk_renter('heat_ren');
create function test.heat(p text) returns app.lead_hot language sql as $$ select h.lead_id, null::timestamptz, null::timestamptz, null::timestamptz, h.hot, h.heat || '|' || h.live || '|' || (select string_agg(x ->> 'label', '; ' order by i) from jsonb_array_elements(h.reasons) with ordinality t(x, i))
  from app.lead_heat(array[test.id('lead:heat_' || p)], '2031-03-04 20:00+00') h $$;
insert into leads (id, kind, name, email, phone, source, status, payload, created_at) values
  (test.id('lead:heat_live'), 'contact', 'Heat Live', 'heat_live@example.com', null, 'web', 'new', '{}', '2031-02-01 12:00+00'),
  (test.id('lead:heat_ess'), 'contact', 'Heat Essential', 'heat_ess@example.com', null, 'web', 'new', '{}', '2031-02-01 12:00+00'),
  (test.id('lead:heat_text'), 'contact', 'Heat Text', null, '4165550911', 'web', 'contacted', '{}', '2031-02-01 12:00+00'),
  (test.id('lead:heat_today'), 'buyer', 'Heat Today', 'heat_today@example.com', null, 'web', 'new', '{"pickup_at": "2031-03-04T18:00:00-05:00"}', '2031-02-01 12:00+00'),
  (test.id('lead:heat_visit'), 'contact', 'Heat Visit', 'heat_visit@example.com', null, 'web', 'new', '{}', '2031-02-01 12:00+00'),
  (test.id('lead:heat_new'), 'contact', 'Heat New', 'heat_new@example.com', null, 'web', 'new', '{}', '2031-03-04 19:50+00'),
  (test.id('lead:heat_cold'), 'contact', 'Heat Cold', 'heat_cold@example.com', null, 'web', 'new', '{}', '2031-02-01 12:00+00'),
  (test.id('lead:heat_done'), 'contact', 'Heat Done', 'heat_live@example.com', null, 'web', 'new', '{}', '2031-02-01 12:00+00'),
  (test.id('lead:heat_req'), 'contact', 'Heat Request', 'heat_ren@example.test', null, 'web', 'new', '{}', '2031-02-01 12:00+00');
update leads set handled_at = '2031-03-04 12:00+00' where id = test.id('lead:heat_done');
insert into visitor_sessions (id, visitor_id, known_email, consent, started_at, last_seen_at, current_path) values
  (test.id('ses:heat_live'), test.id('vis:heat_live'), 'heat_live@example.com', 'analytics', '2031-03-04 19:40+00', '2031-03-04 19:59+00', '/book/some-car'),
  (test.id('ses:heat_ess'), test.id('vis:heat_ess'), 'heat_ess@example.com', 'essential', '2031-03-04 19:40+00', '2031-03-04 19:59+00', '/book/some-car'),
  (test.id('ses:heat_visit'), test.id('vis:heat_visit'), 'heat_visit@example.com', 'analytics', '2031-03-04 17:00+00', '2031-03-04 18:00+00', '/faq');
insert into phone_threads (id, number, last_at) values (test.id('thread:heat'), '+14165550911', '2031-03-04 19:56+00');
insert into phone_activity (thread_id, kind, direction, body, started_at) values (test.id('thread:heat'), 'text', 'in', 'Is the car free tonight?', '2031-03-04 19:56+00');
select test.eq('heat: on the booking form now, live', (test.heat('live')).sig, '345|true|On the site now: booking request form');
select test.ok('heat: a visit without the analytics consent says nothing', (test.heat('ess')).sig is null);
select test.eq('heat: a text nobody answered for 4 minutes', (test.heat('text')).sig, '330|false|Text unanswered 4 min');
select test.eq('heat: just wrote to us', (test.heat('new')).sig, '310|false|Came in 10 min ago');
select test.eq('heat: a pickup today is hot, not live', (test.heat('today')).sig || '|' || (test.heat('today')).due, '100|false|Wants pickup today|true');
select test.eq('heat: a visit 2 hours ago is a reason, not hot', (test.heat('visit')).sig || '|' || (test.heat('visit')).due, '15|false|On the site 2 h ago|false');
select test.ok('heat: an old lead with nothing new, and a handled one, are cold', (test.heat('cold')).sig is null and (test.heat('done')).sig is null);
select test.eq('heat: the order is now, today, visited, cold', (select string_agg(l.name, ', ' order by coalesce(h.heat, 0) desc, l.name) from leads l left join app.lead_heat(null, '2031-03-04 20:00+00') h on h.lead_id = l.id
  where l.id in (test.id('lead:heat_live'), test.id('lead:heat_text'), test.id('lead:heat_today'), test.id('lead:heat_visit'), test.id('lead:heat_cold'))), 'Heat Live, Heat Text, Heat Today, Heat Visit, Heat Cold');
select test.eq('heat: app.sl_priority is the same number', (select app.sl_priority(l, '2031-03-04 20:00+00') from leads l where l.id = test.id('lead:heat_live')), 345);
insert into phone_activity (thread_id, kind, direction, body, started_at) values (test.id('thread:heat'), 'text', 'out', 'Yes it is', '2031-03-04 19:58+00');
select test.ok('heat: answered, so no longer waiting', (test.heat('text')).sig is null);
select test.mk_vehicle('HEAT', 'ocl_o');
select test.mk_booking('HEAT-1', 'HEAT', 'heat_ren', '2031-03-20 10:00', '2031-03-22 10:00', 'requested');
update bookings set requested_at = '2031-03-04 19:57+00' where id = test.oclb('HEAT-1');
select test.eq('heat: sent a request 3 minutes ago', (test.heat('req')).sig, '335|false|Sent a request 3 min ago');
select test.eq('heat: a waiting request cools down, and it stays above a visit', (select h.heat || '|' || h.hot from app.lead_heat(array[test.id('lead:heat_req')], '2031-03-04 23:00+00') h), '40|false');

-- 2. the list and the row read the same heat
update leads set created_at = now() - interval '40 days' where id::text in (select test.id('lead:heat_' || x)::text from unnest(array['live', 'cold', 'today']) x);
update visitor_sessions set last_seen_at = now() where id = test.id('ses:heat_live');
create function test.heat_list(p_user text) returns jsonb language sql as $$ select test.ocl(p_user, 'ops_read', 'sales_leads', '{"sort": "priority", "q": "heat ", "limit": 200}') -> 'rows' $$;
select test.eq('list: Hottest first opens with the live lead, its badge and its reason', (select x ->> 'name' || '|' || (x ->> 'live') || '|' || (x ->> 'hot') || '|' || (x #>> '{reasons,0,label}') from (select test.heat_list('ocl_admin') -> 0 x) y),
  'Heat Live|true|true|On the site now: booking request form');
select test.ok('list: every row is in the order of its own priority', (select bool_and(coalesce(p <= before, true)) from (select (x ->> 'priority')::int p, lag((x ->> 'priority')::int) over (order by i) before
  from jsonb_array_elements(test.heat_list('ocl_admin')) with ordinality t(x, i)) z));
select test.eq('lead page: the same reason', test.ocl('ocl_admin', 'ops_read', 'sales_lead', jsonb_build_object('id', test.id('lead:heat_live'))) #>> '{reasons,0,label}', 'On the site now: booking request form');

-- 3. the alert. Everybody else is off shift.
select test.mk_user('heat_s1', 'va', 'sales');
select test.mk_user('heat_s2', 'va', 'sales');
select test.mk_user('heat_off', 'va', 'sales');
select test.mk_user('heat_lock', 'va', 'sales');
update chat_staff_prefs set last_seen_at = null where last_seen_at is not null;
update staff_clock_entries set ended_at = now() where ended_at is null;
create function test.heat_seen(variadic p text[]) returns void language sql as $$
  update chat_staff_prefs set last_seen_at = null where user_id in (test.id('heat_s1'), test.id('heat_s2'), test.id('heat_off'), test.id('heat_lock'));
  insert into chat_staff_prefs (user_id, last_seen_at) select test.id(x), now() from unnest(p) x on conflict (user_id) do update set last_seen_at = now() $$;
create function test.heat_told(p_lead text) returns text language plpgsql as $$
begin
  perform app.process_events(500);
  return (select string_agg(u.email, ',' order by u.email) from notifications n join users u on u.id = n.user_id join app_events e on e.id = n.event_id
           where e.payload ->> 'rule' = 'lead_hot' and n.entity_id = test.id('lead:heat_' || p_lead));
end $$;
-- a lead of its own that turns hot: the customer comes back to the site
create function test.heat_turn(p text, p_age interval default '40 days') returns void language sql as $$
  insert into leads (id, kind, name, email, source, status, payload, created_at) values (test.id('lead:heat_' || p), 'contact', 'Heat ' || p, 'heat_' || p || '@example.com', 'text_in', 'contacted', '{}', now() - p_age);
  insert into visitor_sessions (id, visitor_id, known_email, consent, started_at, last_seen_at, current_path) values (test.id('ses:heat_' || p), test.id('vis:heat_' || p), 'heat_' || p || '@example.com', 'analytics', now(), now(), '/cars/some-car'); $$;
update leads set handled_at = now() where name like 'Heat %';
-- the leads other files made in the last minutes are hot too, and one run tells of 20 at most: they have had their turn
select app.job_lead_hot();
update app.lead_hot set due = false;
select test.heat_seen('heat_s1', 'heat_s2');
select test.heat_turn('a1');
select app.job_lead_hot();
select test.eq('alert: nobody has the lead, so Sales on shift hear it, not the one off shift', test.heat_told('a1'), 'heat_s1@example.test,heat_s2@example.test');
select test.eq('alert: it says who and why, with no phone or email', (select payload ->> 'alert_title' || '|' || (payload ->> 'alert_body') from app_events where payload ->> 'rule' = 'lead_hot' and entity_id = test.id('lead:heat_a1')),
  'Hot lead: Heat a1|On the site now: car page. Sent to Sales on shift.');
select app.job_lead_hot(now() + interval '10 minutes');
select test.eq('alert: once in the period, although it turned hot again', (select count(*)::int from app_events where payload ->> 'rule' = 'lead_hot' and entity_id = test.id('lead:heat_a1')), 1);
update visitor_sessions set last_seen_at = now() + interval '3 hours' where id = test.id('ses:heat_a1');
select app.job_lead_hot(now() + interval '3 hours');
select test.eq('alert: again once the period of the Sales settings is over', (select count(*)::int from app_events where payload ->> 'rule' = 'lead_hot' and entity_id = test.id('lead:heat_a1')), 2);
update app.lead_hot set due = false;
select test.heat_turn('a2');
update leads set assigned_to = test.id('heat_s2') where id = test.id('lead:heat_a2');
select app.job_lead_hot();
select test.eq('alert: the salesperson who has it, on shift, alone', test.heat_told('a2'), 'heat_s2@example.test');
select test.heat_seen('heat_s1');
select test.heat_turn('a3');
update leads set assigned_to = test.id('heat_s2') where id = test.id('lead:heat_a3');
select app.job_lead_hot();
select test.eq('alert: who has it is off shift, so the others on shift', test.heat_told('a3'), 'heat_s1@example.test');
select test.heat_turn('a4');
insert into lead_claims (lead_id, claimed_by, expires_at, cap_at) values (test.id('lead:heat_a4'), test.id('heat_s2'), now() + interval '15 minutes', now() + interval '1 hour');
select app.job_lead_hot();
select test.ok('alert: claimed by somebody off shift, nobody else in Sales may take it: the Admins', test.heat_told('a4') like '%ocl_admin@example.test%' and test.heat_told('a4') not like '%heat_%');
select test.heat_seen(variadic '{}');
select test.heat_turn('a5');
select app.job_lead_hot();
select test.ok('alert: nobody on shift, so the Admins, in their quiet hours rules', test.heat_told('a5') like '%ocl_admin@example.test%' and test.heat_told('a5') not like '%heat_%'
  and (select payload ->> 'topic' from app_events where payload ->> 'rule' = 'lead_hot' and entity_id = test.id('lead:heat_a5')) = 'visitors');
-- REQ-773: a new lead is with the salaried staff first; Sales hear nothing until it is open to them
select test.heat_seen('heat_s1');
select test.heat_turn('a6', '2 minutes');
select app.job_lead_hot();
select test.ok('alert: a lead not open to Sales yet waits', test.heat_told('a6') is null and (select due from app.lead_hot where lead_id = test.id('lead:heat_a6')));
update leads set created_at = now() - interval '20 minutes' where id = test.id('lead:heat_a6');
select app.job_lead_hot();
select test.eq('alert: and goes out once it is', test.heat_told('a6'), 'heat_s1@example.test');
-- no second alert for the same moment
select test.heat_turn('a7');
insert into notifications (user_id, code, title, entity, entity_id, dedupe_key) values (test.id('heat_s1'), 'staff_hot_visitor', 'Hot visitor: Heat a7', 'visitor', test.id('vis:heat_a7'), 'heat:a7');
select app.job_lead_hot();
select test.ok('alert: not to a person who just got the hot visitor alert about them', test.heat_told('a7') is null);
select test.ok('alert: and no hot visitor alert to a person who just got the hot lead', not exists (select 1 from app.lead_alert_users('staff_hot_visitor', jsonb_build_object('session_id', test.id('ses:heat_a6'))) x where x.user_id = test.id('heat_s1'))
  and exists (select 1 from app.lead_alert_users('staff_hot_visitor', jsonb_build_object('session_id', test.id('ses:heat_visit'))) x where x.user_id = test.id('heat_s1')));
-- who has it is on shift, and the alert would leave them out: the others hear it, not nobody
select test.heat_seen('heat_s1', 'heat_s2');
select test.heat_turn('a9');
update leads set assigned_to = test.id('heat_s2') where id = test.id('lead:heat_a9');
insert into notifications (user_id, code, title, entity, entity_id, dedupe_key) values (test.id('heat_s2'), 'staff_hot_visitor', 'Hot visitor: Heat a9', 'visitor', test.id('vis:heat_a9'), 'heat:a9');
select app.job_lead_hot();
select test.eq('alert: who has it is left out by the alert, so the others on shift', test.heat_told('a9'), 'heat_s1@example.test');
-- a pickup day alone: at midnight it waits for business hours, and a stop of the job makes nothing new (March 4 2031, Toronto)
select test.heat_seen(variadic '{}');
insert into leads (id, kind, name, email, source, status, payload, created_at) values
  (test.id('lead:heat_mid'), 'buyer', 'Heat Mid', 'heat_mid@example.com', 'web', 'new', '{"pickup_at": "2031-03-05T18:00:00-05:00"}', now() - interval '40 days');
create function test.heat_events(p text) returns integer language sql as $$ select count(*)::int from app_events where payload ->> 'rule' = 'lead_hot' and entity_id = test.id('lead:heat_' || p) $$;
select app.job_lead_hot('2031-03-04 05:01+00');
select test.ok('alert: a pickup that became tomorrow at midnight waits, still due', test.heat_events('mid') = 0 and (select due from app.lead_hot where lead_id = test.id('lead:heat_mid')));
insert into visitor_sessions (id, visitor_id, known_email, consent, started_at, last_seen_at, current_path) values
  (test.id('ses:heat_night'), test.id('vis:heat_night'), 'heat_night@example.com', 'analytics', '2031-03-04 05:01+00', '2031-03-04 05:02+00', '/cars/some-car');
insert into leads (id, kind, name, email, source, status, payload, created_at) values
  (test.id('lead:heat_night'), 'contact', 'Heat Night', 'heat_night@example.com', 'text_in', 'contacted', '{}', now() - interval '40 days');
select app.job_lead_hot('2031-03-04 05:02+00');
select test.eq('alert: a customer on the site at night does not wait', test.heat_events('night') || '|' || test.heat_events('mid'), '1|0');
select app.job_lead_hot('2031-03-04 13:00+00');
select test.eq('alert: and the pickup goes out at 8 in the morning', test.heat_events('mid'), 1);
select app.job_lead_hot('2031-03-04 23:00+00');
select test.eq('alert: the job stood still for 10 hours, and a lead that was hot then is not new', test.heat_events('mid'), 1);
delete from app.lead_hot where lead_id in (test.id('lead:heat_mid'), test.id('lead:heat_night'));
update leads set handled_at = now() where id in (test.id('lead:heat_mid'), test.id('lead:heat_night'));
-- suspended and academy-locked people, and test addresses
update users set status = 'suspended' where id = test.id('heat_s1');
update staff_profiles set onboarding_exempt = false where user_id = test.id('heat_lock');
select test.heat_seen('heat_s1', 'heat_lock');
select test.heat_turn('a8');
insert into leads (id, kind, name, email, source, status, created_at) values (test.id('lead:heat_t'), 'contact', 'Heat Test', 'sample.heat@example.test', 'web', 'new', now() - interval '20 minutes');
select app.job_lead_hot();
select test.ok('alert: a suspended salesperson gets none', coalesce(test.heat_told('a8'), '') not like '%heat_s1%');
select test.ok('alert: nor one locked until the academy is done', not app.staff_leads_ok(test.id('heat_lock')) and coalesce(test.heat_told('a8'), '') not like '%heat_lock%');
select test.ok('alert: never an email or a text to the customer', not exists (select 1 from notification_outbox o where o.to_address like 'heat\_a%') and not exists (select 1 from phone_outbox o where o.to_number = '+14165550911'));
update users set status = 'active' where id = test.id('heat_s1');
-- 7654 (REQ-1375): one follow-up per person, none after they book, no job alarm beside the pickup or return To do.
insert into tasks (id, task_type, queue, title, detail, status, priority, created_at) values
  (test.id('task:p1'), 'visitor_follow_up', 'sales', 'tp99 person car A', 'Contact: no phone, tp99@example.com. x', 'open', 'normal', now() - interval '2 hours'),
  (test.id('task:p2'), 'capture_follow_up', 'sales', 'tp99 person car B', 'Contact: +14165550299, TP99@example.com. x', 'open', 'normal', now() - interval '1 hour'),
  (test.id('task:p3'), 'visitor_follow_up', 'sales', 'tp99 someone else', 'Contact: no phone, tp99b@example.com. x', 'open', 'normal', now());
select test.eq('one person: the newest follow-up stays, the other person is untouched',
  (select string_agg(title, ',' order by title) from tasks where title like 'tp99 %' and status = 'open'), 'tp99 person car B,tp99 someone else');
select test.eq('one person: the kept To do lists the merged one', (select position('Also: tp99 person car A' in detail) > 0 from tasks where id = test.id('task:p2')), true);
insert into tasks (task_type, queue, title, detail, status, priority) values
  ('auto_reply_handoff', 'cs', 'tp99 mail snoozed', 'From tp99c@example.com. x', 'waiting', 'normal'),
  ('auto_reply_handoff', 'cs', 'tp99 mail new', 'From tp99c@example.com. y', 'open', 'normal');
select test.eq('one person: a snoozed To do neither takes in nor is merged with a new message',
  (select string_agg(status::text, ',' order by title) from tasks where title like 'tp99 mail%'), 'open,waiting');
select test.mk_booking('TP2099', 'TP20V', 'tp20_ren', (now() - interval '3 days')::text, (now() - interval '2 days')::text, 'on_rent');
insert into tasks (id, task_type, queue, title, status, priority, renter_id, created_at) values
  (test.id('task:p4'), 'visitor_follow_up', 'sales', 'tp99 booked', 'open', 'normal', test.id('renter:tp20_ren'), now() - interval '1 hour');
select test.eq('they booked: the follow-up resolves', (select why from app.dh_resolved_tasks() where task_id = test.id('task:p4')), 'They booked');
insert into tasks (task_type, queue, title, status, priority, booking_id, due_at)
select 'late_return', 'fleet', 'tp99 late', 'open', 'urgent', id, now() - interval '2 days' from bookings where booking_number = 'TP2099';
insert into tasks (task_type, queue, title, status, priority, booking_id, due_at)
select 'job_unacknowledged', 'fleet', 'tp99 alarm ' || x.k, 'open', 'high', b.id, now() + x.d
  from bookings b, (values ('past', interval '-3 hours'), ('soon', interval '1 hour'), ('nobody is assigned', interval '-3 hours')) x(k, d) where b.booking_number = 'TP2099';
select test.eq('a past job alarm is not raised beside the late To do; a coming one is',
  (select string_agg(title, ',' order by title) from tasks where title like 'tp99 alarm%'), 'tp99 alarm nobody is assigned,tp99 alarm soon');
-- 7767 (REQ-1405): a To do closes by itself once nothing is left to do, and stays while money or a check is open.
select test.mk_booking('TP2101', 'OCLH', 'tp20_ren', '2026-01-05 10:00', '2026-01-07 10:00', 'returned');
select test.mk_booking('TP2102', 'OCLH', 'tp20_ren', '2026-01-10 10:00', '2026-01-12 10:00', 'returned');
update bookings set handed_over_at = pickup_at, checked_in_at = return_at where booking_number in ('TP2101', 'TP2102');
update tasks set status = 'done', completed_at = now() where booking_id in (test.id('booking:TP2101'), test.id('booking:TP2102')) and status in ('open', 'in_progress', 'waiting');
insert into leads (id, kind, name, email, source, status, payload) values
  (test.id('lead:tp7a'), 'sample_car', 'tp7', 'tp7a@example.test', 'web', 'new', '{"return_at": "2026-01-02T15:00:00Z"}'),
  (test.id('lead:tp7b'), 'sample_car', 'tp7', 'tp7b@example.test', 'web', 'new', '{"return_at": "2099-01-02T15:00:00Z"}');
insert into contact_captures (id, visitor_id, form, email, first_at) select test.id('capture:tp7' || x.k), gen_random_uuid(), 'booking_request', x.e, now() - interval '1 day'
  from (values ('a', (select lower(email) from renters where id = test.id('renter:tp20_ren'))), ('b', 'tp7c@example.test')) x(k, e);
insert into tasks (task_type, queue, title, status, booking_id, vehicle_id, related_table, related_id)
select x.t, 'fleet', 'tp7 ' || x.k, 'open', b.id, b.vehicle_id, x.tab, x.rel
  from (values ('schedule_detail', 'detail old', 'TP2101', null, null::uuid), ('schedule_detail', 'detail new', 'TP2102', null, null),
               ('renter_waiting_pickup', 'waiting has car', 'TP2102', null, null), ('safety_certificate_window', 'certificate', 'TP2102', null, null),
               ('ssc_renewal', 'renewal', 'TP2102', null, null), ('pickup_not_recorded', 'late pickup', 'TP2102', null, null),
               ('sample_car_enquiry', 'sample past', 'TP2102', 'leads', test.id('lead:tp7a')), ('sample_car_enquiry', 'sample coming', 'TP2102', 'leads', test.id('lead:tp7b')),
               ('capture_follow_up', 'capture sent', 'TP2102', 'contact_captures', test.id('capture:tp7a')),
               ('capture_follow_up', 'capture not sent', 'TP2102', 'contact_captures', test.id('capture:tp7b'))) x(t, k, bn, tab, rel)
  join bookings b on b.booking_number = x.bn;
insert into booking_extensions (id, booking_id, seq, previous_return_at, new_return_at, previous_days, new_days, status,
  previous_rental_charge_cents, new_rental_charge_cents, rental_difference_cents)
select test.id('ext:tp7' || x.k), test.id('booking:TP2099'), x.n, b.return_at, b.return_at + x.d, 1, 3, x.s, 10000, 20000, 10000
  from bookings b, (values ('a', 91, interval '2 days', 'declined'), ('b', 92, interval '3 days', 'requested')) x(k, n, d, s) where b.booking_number = 'TP2099';
insert into tasks (task_type, queue, title, status, booking_id, related_table, related_id)
select 'review_extension', 'cs', 'tp7 extension ' || x.k, 'open', test.id('booking:TP2099'), 'booking_extensions', test.id('ext:tp7' || x.r)
  from (values ('settled', 'a'), ('waiting', 'b')) x(k, r);
create function test.tp7_closing() returns text language sql stable as $$
  select string_agg(distinct substr(t.title, 5), ',' order by substr(t.title, 5)) from app.dh_resolved_tasks_7767() d join tasks t on t.id = d.task_id where t.title like 'tp7 %' $$;
select test.eq('To dos with nothing left close; the last return, a deposit or signature owed, coming dates and an unsent form stay', test.tp7_closing(),
  'capture sent,certificate,detail old,extension settled,sample past,waiting has car');
select test.ok('the late pickup had something left besides the licence', exists (select 1 from unnest(app.pickup_outstanding(test.id('booking:TP2102'))) x where x not like '%licence%'));
set session_replication_role = replica;  -- a returned booking with nothing owed and no deposit to take
update bookings set booking_type = 'owner', rental_charge_cents = 0, deposit_cents = 0, company_share_bps = 0 where id = test.id('booking:TP2102');
set session_replication_role = origin;
insert into tasks (task_type, queue, title, status, booking_id) values ('docs_review_after_return', 'cs', 'tp7 papers', 'open', test.id('booking:TP2102'));
select test.eq('the late pickup closes once nothing is owed and the licence has its own To do', app.booking_owed_cents(test.id('booking:TP2102')) || '/' || (position('late pickup' in test.tp7_closing()) > 0), '0/true');
select test.ok('the sweep reads these rules', exists (select 1 from app.dh_resolved_tasks() d join tasks t on t.id = d.task_id where t.title = 'tp7 detail old'));
insert into vehicle_onboardings (vehicle_id, safety_certificate_expires_on) values (test.id('vehicle:OCLH'), app.today() + 1), (test.id('vehicle:OCLG'), app.today() + 1);
update tasks set status = 'done', completed_at = now() where title = 'tp7 certificate';
select app.job_expiry_watch((app.today() + time '10:00') at time zone 'America/Toronto');  -- the job waits for 6 am
select test.eq('the certificate window is not raised beside the renewal To do, and is for another car',
  (select string_agg(v.id::text, ',') from tasks t join vehicles v on v.id = t.vehicle_id where t.task_type = 'safety_certificate_window' and t.status = 'open'
     and v.id in (test.id('vehicle:OCLH'), test.id('vehicle:OCLG'))), test.id('vehicle:OCLG')::text);
