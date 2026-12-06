-- 99: the summer and post-trip Rewards emails (migration 5980, queue 240). Fixtures start with "rsp"; addresses are example.test.
select test.suite('99 rewards summer and post trip');
update rewards_settings set notices_enabled = true;
update program_settings set notify_merge_window_minutes = 0, notify_repeat_window_minutes = 0 where id = (app.settings()).id;
select test.mk_owner('rsp_o');
select test.mk_vehicle('RSPA', 'rsp_o');
select test.mk_renter('rsp_r');
select test.mk_booking('CC-RSP01', 'RSPA', 'rsp_r', to_char(now() - interval '45 days', 'YYYY-MM-DD 10:00'), to_char(now() - interval '42 days', 'YYYY-MM-DD 10:00'), 'closed', 30000);
select test.eq('both emails are in the catalogue and in the Rewards notice list',
  (select count(*) from notification_catalogue where code in ('renter_rewards_summer', 'renter_rewards_post_trip') and category = 'marketing')::text || ':' ||
  (app.rewards_notice_codes() @> array['renter_rewards_summer', 'renter_rewards_post_trip'])::text, '2:true');
-- post trip: a rental earn puts one email, a day later; a second earn for the same booking sends no second one
insert into reward_ledger (renter_id, booking_id, points, kind, action, source_key, reason)
  values (test.id('renter:rsp_r'), test.id('booking:CC-RSP01'), 300, 'earn', 'rental', 'rsp:1', 'Rental');
select test.eq('post trip: one event for the closed rental', (select count(*)::int from app_events where code = 'renter_rewards_post_trip' and entity_id = test.id('renter:rsp_r')), 1);
select test.eq('post trip: it waits a day',
  (select ((payload ->> '_send_after')::timestamptz > now() + interval '23 hours')::text from app_events where code = 'renter_rewards_post_trip' and entity_id = test.id('renter:rsp_r') limit 1), 'true');
update bookings set do_not_email = true where id = test.id('booking:CC-RSP01');
insert into reward_ledger (renter_id, booking_id, points, kind, action, source_key, reason)
  values (test.id('renter:rsp_r'), test.id('booking:CC-RSP01'), 50, 'earn', 'rental', 'rsp:2', 'Rental again');
select test.eq('post trip: a booking marked Do not email sends nothing more', (select count(*)::int from app_events where code = 'renter_rewards_post_trip' and entity_id = test.id('renter:rsp_r')), 1);
-- summer: only from May 31 to June 20, once a year, to a renter with a finished rental
select app.job_rewards_notices(make_timestamptz(extract(year from now())::int, 5, 15, 15, 0, 0, 'America/Toronto'));
select test.eq('summer: nothing in mid May', (select count(*)::int from app_events where code = 'renter_rewards_summer' and entity_id = test.id('renter:rsp_r')), 0);
select app.job_rewards_notices(make_timestamptz(extract(year from now())::int, 6, 1, 15, 0, 0, 'America/Toronto'));
select test.eq('summer: one on June 1', (select count(*)::int from app_events where code = 'renter_rewards_summer' and entity_id = test.id('renter:rsp_r')), 1);
select app.job_rewards_notices(make_timestamptz(extract(year from now())::int, 6, 2, 15, 0, 0, 'America/Toronto'));
select test.eq('summer: once a year', (select count(*)::int from app_events where code = 'renter_rewards_summer' and entity_id = test.id('renter:rsp_r')), 1);

-- ================================================================ the stamp card in the wallets (migration 5981)
select test.mk_user('rsp_w', 'renter');
select public.server_wallet_register('dev1', 'pass.test', 'loyalty-' || test.id('rsp_w'), 'abcdef0123456789abcd');
select test.eq('a registered phone: the card is listed as changed since 0',
  (public.server_wallet_serials('dev1', 'pass.test', 0) -> 'serialNumbers' ->> 0), 'loyalty-' || test.id('rsp_w'));
select test.eq('nothing since the newest tag',
  (public.server_wallet_serials('dev1', 'pass.test', extract(epoch from now())::bigint + 10)) is null, true);
select test.throws('a serial that is not a stamp card is refused', $$select public.server_wallet_register('dev1', 'pass.test', 'booking-1', 'abcdef0123456789abcd')$$, 'Unknown pass');
select test.eq('pending: the new card waits for its push', jsonb_array_length(public.server_wallet_pending())::text, '1');
select public.server_wallet_pushed(array['loyalty-' || test.id('rsp_w')]);
select test.eq('pending: nothing after the push', jsonb_array_length(public.server_wallet_pending())::text, '0');
update wallet_pass_state set updated_at = now() + interval '1 second' where serial = 'loyalty-' || test.id('rsp_w');
select test.eq('pending: a new stamp makes it wait again', jsonb_array_length(public.server_wallet_pending())::text, '1');
select public.server_wallet_unregister('dev1', 'pass.test', 'loyalty-' || test.id('rsp_w'));
select test.eq('pending: a phone that removed the card is not pushed', jsonb_array_length(public.server_wallet_pending())::text, '0');
