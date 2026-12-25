-- 99: wallet passes follow the booking (5845, REQ-351). Issue a pass, a booking change marks it changed and wakes the
-- wallet job, the Apple web service checks the token, registers a device and lists changed serials, and pushed clears it.
-- Service role only. Fixtures start with "w351"; no real names.
select test.suite('99 Wallet passes (5845)');

select test.mk_owner('w351_owner');
select test.mk_vehicle('w351V', 'w351_owner');
select test.mk_renter('w351_renter');
select test.mk_booking('W351-1', 'w351V', 'w351_renter', '2047-05-10 10:00', '2047-05-12 10:00', 'confirmed', 20000);
create temp table w351 as select public.server_booking_wallet_issue(test.id('booking:W351-1'), 'apple') a, public.server_booking_wallet_issue(test.id('booking:W351-1'), 'google') g;

select test.eq('one pass per booking and wallet, the serial is the booking number', (select count(*)::int || '/' || min(serial) from wallet_passes where booking_id = test.id('booking:W351-1')), '2/W351-1');
select test.ok('a new pass is not waiting to be pushed', not exists (select 1 from wallet_passes where booking_id = test.id('booking:W351-1') and pushed_at is null));
select test.eq('issuing again keeps the same token', (select public.server_booking_wallet_issue(test.id('booking:W351-1'), 'apple') ->> 'auth_token'), (select a ->> 'auth_token' from w351));
select test.ok('the token is long and random', (select length(a ->> 'auth_token') >= 64 and a ->> 'auth_token' <> g ->> 'auth_token' from w351));

-- the Apple web service
select test.ok('a wrong token is refused', public.server_booking_wallet_check('W351-1', 'wrong') is null);
select test.ok('the right token finds the pass', public.server_booking_wallet_check('W351-1', (select a ->> 'auth_token' from w351)) ->> 'booking_id' = test.id('booking:W351-1')::text);
select test.eq('a Google token does not open the Apple pass', public.server_booking_wallet_check('W351-1', (select g ->> 'auth_token' from w351)), null::jsonb);
select test.eq('register with a wrong token: unauthorized', public.server_booking_wallet_register('W351-1', 'wrong', 'w351dev', 'w351push'), 'unauthorized');
select test.eq('register: created', public.server_booking_wallet_register('W351-1', (select a ->> 'auth_token' from w351), 'w351dev', 'w351push'), 'created');
select test.eq('register again: exists', public.server_booking_wallet_register('W351-1', (select a ->> 'auth_token' from w351), 'w351dev', 'w351push2'), 'exists');
select test.eq('no changed serials before a change', public.server_booking_wallet_serials('w351dev', now()) -> 'serials', '[]'::jsonb);

-- a booking change
create temp table w351_t as select now() t;
update bookings set pickup_place = 'W351 new place' where id = test.id('booking:W351-1');
select test.eq('the change marks both passes waiting', (select count(*)::int from wallet_passes where booking_id = test.id('booking:W351-1') and pushed_at is null), 2);
select test.ok('the wallet job is due', (app.server_jobs_due() ->> 'wallet')::boolean);
select test.ok('the device sees the serial changed', public.server_booking_wallet_serials('w351dev', (select t - interval '1 second' from w351_t)) -> 'serials' ? 'W351-1');
select test.ok('the due list carries the push token of the Apple pass',
  (select bool_or(x ->> 'platform' = 'apple' and x -> 'push_tokens' ? 'w351push2') from jsonb_array_elements(public.server_booking_wallet_due()) x));
select test.eq('the facts show the new place', public.server_booking_wallet_facts(test.id('booking:W351-1')) ->> 'place', 'W351 new place');
select test.eq('pushed clears both', public.server_booking_wallet_pushed(array(select id from wallet_passes where booking_id = test.id('booking:W351-1'))), 2);
update bookings set notes = coalesce(notes, '') || ' ' where id = test.id('booking:W351-1');
select test.ok('a change the pass does not show leaves it pushed', not exists (select 1 from wallet_passes where booking_id = test.id('booking:W351-1') and pushed_at is null));
-- a pass whose push keeps failing is given up after 5 tries, so it never blocks the queue; a new change tries again
update bookings set pickup_place = 'W351 third place' where id = test.id('booking:W351-1');
create temp table w351_apple as select id from wallet_passes where booking_id = test.id('booking:W351-1') and platform = 'apple';
select test.eq('four failures: still waiting, counted', (select string_agg(public.server_booking_wallet_failed(array(select id from w351_apple))::text, ',') from generate_series(1, 4)), '0,0,0,0');
select test.ok('the failed pass goes after a fresh one in the due list',
  (select (x ->> 'platform') = 'google' from jsonb_array_elements(public.server_booking_wallet_due()) with ordinality q(x, n) where x ->> 'booking_id' = test.id('booking:W351-1')::text order by n limit 1));
select test.eq('the fifth failure gives it up', public.server_booking_wallet_failed(array(select id from w351_apple)), 1);
select test.ok('given up: no longer waiting', (select pushed_at is not null and push_gave_up_at is not null and push_attempts = 5 from wallet_passes where id = (select id from w351_apple)));
update bookings set pickup_place = 'W351 fourth place' where id = test.id('booking:W351-1');
select test.ok('a new change of the booking tries it again from zero', (select pushed_at is null and push_gave_up_at is null and push_attempts = 0 from wallet_passes where id = (select id from w351_apple)));
select test.eq('unregister', public.server_booking_wallet_unregister('W351-1', (select a ->> 'auth_token' from w351), 'w351dev'), 'ok');
select test.ok('the server functions are not open to signed-in users', not has_function_privilege('authenticated', 'public.server_booking_wallet_check(text, text)', 'execute'));

-- the confirmation email's Wallet line (5846): only when a wallet is set up (the vault holds its keys). The test database
-- has no vault: a stand-in view holds one key name and is dropped at the end.
create function test.w351_payload() returns jsonb language sql as $$
  select app.notification_payload('renter_booking_confirmed', jsonb_populate_record(null::app_events, jsonb_build_object('id', 1, 'code', 'renter_booking_confirmed', 'entity', 'booking',
    'entity_id', test.id('booking:W351-1'), 'payload', jsonb_build_object('booking_id', test.id('booking:W351-1')))), '{}'::jsonb) $$;
select test.ok('no wallet set up: the email has no Wallet line', coalesce(test.w351_payload() ->> 'wallet_url', '') = '');  -- 5846: the key is always there, empty without a wallet
do $$ begin
  if to_regclass('vault.decrypted_secrets') is null then
    create schema vault;
    create view vault.decrypted_secrets as select 'deploy_google_wallet_issuer_id'::text as name, 'w351-issuer'::text as decrypted_secret;
  end if;
end $$;
select test.ok('a wallet set up: the email links the booking page with the Wallet buttons',
  app.wallet_set_up() and test.w351_payload() ->> 'wallet_url' like '%/account/bookings/W351-1');
do $$ begin
  if exists (select 1 from pg_views where schemaname = 'vault' and viewname = 'decrypted_secrets' and definition like '%w351-issuer%') then drop schema vault cascade; end if;
end $$;

-- REQ-1180, REQ-1191 (7232 to 7234): tracker customers and Live Activity tokens. Fixtures start with "tc".
select test.mk_user('tc_admin', 'admin');
select test.mk_user('tc_ann', 'renter');
select test.mk_user('tc_bob', 'renter');
insert into tracker_devices (serial_number, imei, status) values ('TC-SN-1', '860000000123456', 'in_stock'), ('TC-SN-2', '860000000654321', 'in_stock');
create temp table s99c as select now() as t0; -- date-safe: the ingest takes only points within 7 days of the real clock

select test.throws('a wrong IMEI ending is refused', $$select public.server_tracker_customer_join(test.id('tc_ann'), 'TC-SN-1', '000000', 'Civic')$$, 'No tracker matches those numbers');
select test.ok('the right pair claims it', (public.server_tracker_customer_join(test.id('tc_ann'), 'TC-SN-1', '123456', 'Civic') ->> 'device_id') is not null);
select test.throws('a tracker already taken gives the same answer', $$select public.server_tracker_customer_join(test.id('tc_bob'), 'TC-SN-1', '123456', 'Mine')$$, 'No tracker matches those numbers');
select test.eq('the account is a Rewards member now', app.rewards_renter_of(test.id('tc_ann')) is not null, true);

-- a friend's referral code: points to both, once
select public.server_tracker_customer_join(test.id('tc_bob'), 'TC-SN-2', '654321', 'Van', (app.rewards_account(app.rewards_renter_of(test.id('tc_ann')))).referral_code);
select test.eq('a friend''s code pays both accounts, 500 and 250', app.rewards_balance(app.rewards_renter_of(test.id('tc_ann'))) || '/' || app.rewards_balance(app.rewards_renter_of(test.id('tc_bob'))), '500/250');

-- the ingest: a trip with speeding, a low battery and an unplugged tracker
select app.tracker_ingest(jsonb_build_object('points', jsonb_build_array(
  jsonb_build_object('device', 'TC-SN-1', 'at', (select t0 - interval '1 hour' from s99c), 'lat', 43.7, 'lng', -79.4, 'speed', 50, 'ignition', true, 'battery', 80, 'power', true),
  jsonb_build_object('device', 'TC-SN-1', 'at', (select t0 - interval '1 hour' + interval '30 seconds' from s99c), 'lat', 43.71, 'lng', -79.41, 'speed', 60, 'ignition', true))));
select app.tracker_ingest(jsonb_build_object('points', jsonb_build_array(
  jsonb_build_object('device', 'TC-SN-1', 'at', (select t0 - interval '55 minutes' from s99c), 'lat', 43.75, 'lng', -79.45, 'speed', 170, 'ignition', true, 'battery', 10, 'power', false))));
select app.tracker_ingest(jsonb_build_object('points', jsonb_build_array(
  jsonb_build_object('device', 'TC-SN-1', 'at', (select t0 - interval '40 minutes' from s99c), 'lat', 43.8, 'lng', -79.5, 'speed', 0, 'ignition', false))));
select test.eq('three alerts, one each', (select string_agg(kind, ',' order by kind) from tracker_customer_alerts), 'battery_low,speeding,unplugged');
select test.eq('one trip with the top speed', (select count(*) || '/' || max(max_speed_kmh) from tracker_customer_trips), '1/170');
select test.eq('the customer sees them', (public.server_tracker_customer_view(test.id('tc_ann')) -> 'alerts' -> 0 ->> 'device') || '/' || jsonb_array_length(public.server_tracker_customer_view(test.id('tc_ann')) -> 'trips'), 'Civic/1');
select test.eq('Bob sees none of Ann''s', jsonb_array_length(public.server_tracker_customer_view(test.id('tc_bob')) -> 'alerts'), 0);

-- the same batch again changes nothing: one event per alert
select app.process_events(500);
select test.eq('one email and one notice per alert', (select count(*) from notification_outbox where code = 'renter_tracker_alert')::text || '/' || (select count(*) from notifications where code = 'renter_tracker_alert'), '3/3');

-- no signal for the fleet's offline hours
select test.eq('the job names the silent tracker, twice', (app.job_tracker((select t0 + interval '10 hours' from s99c)) ->> 'customer_offline') || '/' || (app.job_tracker((select t0 + interval '10 hours' from s99c)) ->> 'customer_offline'), '1/1');
select test.eq('one offline alert, not two', (select count(*) from tracker_customer_alerts where kind = 'offline'), 1::bigint);

-- Admin
select test.eq('Admin sees both customers', jsonb_array_length(public.server_tracker_customers_admin(test.id('tc_admin'))), 2);
select test.eq('a renter sees no list', public.server_tracker_customers_admin(test.id('tc_ann')), '[]'::jsonb);
select test.throws('a renter cannot free a tracker', format($$select public.server_tracker_customer_release(%L, (select id from tracker_devices where serial_number = 'TC-SN-1'))$$, test.id('tc_ann')), 'Admins only');
select test.ok('Admin frees it', public.server_tracker_customer_release(test.id('tc_admin'), (select id from tracker_devices where serial_number = 'TC-SN-1')));
select test.eq('it is back in stock', (select status from tracker_devices where serial_number = 'TC-SN-1'), 'in_stock');

-- Live Activity tokens (7234)
select public.server_live_activity_register(test.id('tc_ann'), 'trip', 'act-1', repeat('ab', 32));
select test.eq('a token is due', jsonb_array_length(public.server_live_activity_due(10)), 1);
select test.eq('and turns the job on', (app.server_jobs_due() ->> 'wallet')::boolean, true);
select public.server_live_activity_done((select id from live_activity_tokens limit 1), 'h1');
select test.eq('after a send it waits 5 minutes', jsonb_array_length(public.server_live_activity_due(10)), 0);
select public.server_live_activity_done((select id from live_activity_tokens limit 1), 'end', true);
select test.eq('a refused token is dropped', (select count(*) from live_activity_tokens), 0::bigint);

-- the roadside help Live Activity (7347, REQ-1191): the renter's open accident or breakdown with its report still owed
select test.eq('no incident: nothing to show', public.server_renter_open_incident(test.id('w351_renter')), null::jsonb);
insert into incidents (id, kind, vehicle_id, booking_id, renter_report_due_at) values (test.id('inc:w351'), 'breakdown', test.id('vehicle:w351V'), test.id('booking:W351-1'), now() + interval '40 hours');
select test.eq('an open breakdown with its report owed shows its number and deadline',
  public.server_renter_open_incident(test.id('w351_renter')) ->> 'number', (select incident_number from incidents where id = test.id('inc:w351')));
select test.ok('and nothing else of it', not (public.server_renter_open_incident(test.id('w351_renter')) ?| array['place', 'description', 'other_party']));
update incidents set renter_report_received_at = now() where id = test.id('inc:w351');
select test.eq('once the report is in, it is gone', public.server_renter_open_incident(test.id('w351_renter')), null::jsonb);

-- push-to-start (7347, REQ-1191): a phone's start token, looked at every 10 minutes, with the kinds already running
select public.server_live_activity_start_register(test.id('tc_ann'), repeat('cd', 32));
select test.eq('a start token is due', jsonb_array_length(public.server_live_activity_start_due(10)), 1);
select test.ok('and turns the wallet job on', (app.server_jobs_due() ->> 'wallet')::boolean);
select test.eq('no running activity: the running list is empty', public.server_live_activity_start_due(10) -> 0 -> 'running', '[]'::jsonb);
select public.server_live_activity_register(test.id('tc_ann'), 'trip', 'act-2', repeat('ef', 32));
select test.eq('a running trip activity is listed', public.server_live_activity_start_due(10) -> 0 -> 'running', '["trip"]'::jsonb);
select public.server_live_activity_start_done((select id from live_activity_starts limit 1), 'h-trip', '', false);
select test.eq('once looked at it waits 10 minutes', jsonb_array_length(public.server_live_activity_start_due(10)), 0);
select test.eq('and keeps the state it started', (select trip_hash from live_activity_starts), 'h-trip');
select public.server_live_activity_start_register(test.id('w351_renter'), repeat('cd', 32));
select test.eq('the same token for another person moves to them', (select user_id from live_activity_starts), test.id('w351_renter'));
-- REQ-1364 (7583): the phone's app version and Firebase address come with it, and a notice makes the card due at once
select public.server_live_activity_start_register(test.id('w351_renter'), repeat('cd', 32), '1.0.38 ios');
insert into push_subscriptions (user_id, endpoint, kind, platform) values (test.id('w351_renter'), 'fcm:w351-phone-token-0123456789', 'fcm', 'ios');
select public.server_live_activity_start_done((select id from live_activity_starts limit 1), 'h', '', false);
select test.eq('REQ-1364: looked at just now, it waits', jsonb_array_length(public.server_live_activity_start_due(10)), 0);
insert into notifications (user_id, code, title, dedupe_key) values (test.id('w351_renter'), 'renter_offer_ready', 'Your offer', 'w351:offer');
select test.eq('REQ-1364: a notice makes it due, with the app version and the phone', (select concat_ws(' ', x ->> 'app', x ->> 'fcm') from jsonb_array_elements(public.server_live_activity_start_due(10)) x), '1.0.38 ios w351-phone-token-0123456789');
select public.server_live_activity_start_done((select id from live_activity_starts limit 1), '', '', true);
select test.eq('a refused token is dropped', (select count(*) from live_activity_starts), 0::bigint);
delete from push_subscriptions where endpoint = 'fcm:w351-phone-token-0123456789';

-- REQ-1364 (7583): what the cards count down to: no name, phone number, address or amount in it
select test.eq('REQ-1364: a person with nothing on has no facts', app.live_facts(gen_random_uuid()) - 'roles' - 'handovers', '{"job": null, "pay": null, "claim": null, "offer": null, "shift": null}'::jsonb);
insert into field_jobs (id, kind, vehicle_id, assigned_to, scheduled_at, place, instructions) values (test.id('job:w351'), 'tracker_install', test.id('vehicle:w351V'), test.id('w351_renter'), now() + interval '2 hours', '1 Private Road', 'Call Ann');
select test.ok('REQ-1364: a job shows its kind, car and time, never its place or words',
  app.live_facts(test.id('w351_renter')) -> 'job' ->> 'kind' = 'tracker_install' and app.live_facts(test.id('w351_renter'))::text !~ 'Private|Ann');
delete from field_jobs where id = test.id('job:w351');
select test.eq('REQ-1364: a renter is no staff member and gets no handover list', (select concat_ws(' ', x -> 'roles' ->> 'renter', x -> 'roles' ->> 'staff', x -> 'handovers') from app.live_facts(test.id('w351_renter')) x), 'true false []');
select test.ok('REQ-1364: only the server reads the facts', not has_function_privilege('authenticated', 'public.server_live_facts(uuid)', 'execute') and not has_function_privilege('anon', 'app.live_facts(uuid)', 'execute'));
