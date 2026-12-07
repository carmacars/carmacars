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
