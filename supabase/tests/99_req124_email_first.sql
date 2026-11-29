-- 99: email first, texts only where speed matters (5340, REQ-124). Lists which message types still text by default; every
-- other type that can go by text goes by email. Fixtures start with "ef124"; addresses are example.test, numbers 555.
select test.suite('99 req124 email first');
update program_settings set notify_merge_window_minutes = 0, notify_repeat_window_minutes = 0, phone_enabled = true, sms_alerts_enabled = true,
  email_production_ready = true where id = (app.settings()).id;
select test.mk_owner('ef124_o');
select test.mk_vehicle('EF124A', 'ef124_o');
select test.mk_renter('ef124_r');
update users set phone = '+16475550143', phone_verified_at = now(), notify_channel = 'both' where id = test.id('ef124_r');
select test.mk_booking('CC-EF1201', 'EF124A', 'ef124_r', to_char((now() + interval '30 hours') at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'),
  to_char((now() + interval '80 hours') at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), 'confirmed');
create function test.ef124_put(p_code text, p_key text) returns notification_outbox language sql as $$
  insert into notification_outbox (code, category, priority, audience, to_address, to_name, booking_id, renter_id, payload, dedupe_key, status)
  values (p_code, 'transactional', 1, 'renter', 'ef124_r@example.test', 'Ef124', test.id('booking:CC-EF1201'), test.id('renter:ef124_r'),
          jsonb_build_object('booking_id', test.id('booking:CC-EF1201')), 'ef124:' || p_key, 'queued')
  returning * $$;
create function test.ef124_text(p_key text) returns boolean language sql as $$
  select n.sms_planned from notification_outbox n where n.dedupe_key = 'ef124:' || p_key $$;

-- the short list of types that still text by default (no Admin choice in force for them)
delete from message_channel_policy;
select test.eq('the types that still text by default', (select string_agg(t.code, ', ' order by t.code)
    from (select s.code from sms_templates s join notification_catalogue c on c.code = s.code
           where c.audience in ('renter', 'owner', 'investor') and not c.no_text and app.channel_policy_for(s.code) <> 'email') t),
  'renter_late_return_final, renter_late_return_first, renter_pickup_details, renter_pickup_soon');
select test.ok('every other type that can go by text defaults to email', not exists (select 1 from sms_templates s join notification_catalogue c on c.code = s.code
    where c.audience in ('renter', 'owner', 'investor') and not c.no_text and s.code <> all (app.channel_urgent_codes()) and app.channel_policy_for(s.code) <> 'email'));
select test.eq('a failed payment and a declined deposit go by email now', app.channel_policy_for('renter_payment_failed') || '/' || app.channel_policy_for('owner_payment_failed') || '/' || app.channel_policy_for('renter_deposit_declined'), 'email/email/email');

-- routing, with a renter who chose "both"
select test.ef124_put('renter_payment_failed', 'pay');
select test.eq('a failed payment: email only, no text', test.ef124_text('pay')::text, 'false');
select test.ef124_put('renter_pickup_soon', 'soon');
select test.eq('the pickup reminder keeps its text', test.ef124_text('soon')::text, 'true');
select test.ef124_put('renter_late_return_first', 'late');
select test.eq('the late return keeps its text', test.ef124_text('late')::text, 'true');
select test.ef124_put('renter_booking_confirmed', 'conf');
select test.eq('a confirmation: email only', test.ef124_text('conf')::text, 'false');
