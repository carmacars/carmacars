-- REQ-352 (7102): points only on a rental paid in full; a refund takes its share back.
-- REQ-560 (7101): an Airwallex dispute's To do closes once evidence is submitted.
-- REQ-297, REQ-580 (7103): an untied Airwallex payment's To do names the likely booking.
-- REQ-390 (7100): the Money tab knows whether the renter has an email, so links go by email first.
-- Fixtures start with "mf".
select test.suite('99 money follow-ups (REQ-352, REQ-560, REQ-297, REQ-390)');

select test.mk_user('mf_admin', 'admin');
select test.mk_owner('mf_owner');
select test.mk_vehicle('mf_car', 'mf_owner');
select test.mk_renter('mf_rita');
select test.mk_renter('mf_paul');
update rewards_settings set enabled = true;
update reward_actions set enabled = true where code in ('rental', 'rebook');

-- ================================================================ REQ-352: paid in full
select test.mk_booking('MF-A', 'mf_car', 'mf_rita', '2031-03-03 10:00', '2031-03-06 10:00', 'returned');
update bookings set status = 'closed' where id = test.id('booking:MF-A');
select test.ok('a rental paid in full earns its points when it closes',
  exists (select 1 from reward_ledger where source_key = 'rental:' || test.id('booking:MF-A') and kind = 'earn' and points > 0));

-- a rental closed with nothing paid earns nothing, then earns once the payment is recorded
create function test.mf_unpaid() returns void language plpgsql as $$
begin
  perform test.mk_booking('MF-B', 'mf_car', 'mf_paul', '2031-04-07 10:00', '2031-04-10 10:00', 'returned');
  update payments set status = 'failed' where booking_id = test.id('booking:MF-B');
  update booking_line_items set payment_id = null where booking_id = test.id('booking:MF-B');
end $$;
select test.mf_unpaid();
update bookings set status = 'closed' where id = test.id('booking:MF-B');
select test.ok('a closed rental with money owed earns nothing yet', app.booking_owed_cents(test.id('booking:MF-B')) > 0
  and not exists (select 1 from reward_ledger where source_key = 'rental:' || test.id('booking:MF-B')));
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
select b.id, b.renter_id, 'booking_total', 'charge', 'card', app.booking_owed_cents(b.id), 'succeeded', now() from bookings b where b.id = test.id('booking:MF-B');
select test.ok('the last payment of a closed rental earns its points', app.booking_owed_cents(test.id('booking:MF-B')) = 0
  and exists (select 1 from reward_ledger where source_key = 'rental:' || test.id('booking:MF-B') and kind = 'earn' and points > 0));

-- ================================================================ REQ-352: refunds
create table test.mf (k text primary key, v bigint);
insert into test.mf select 'earned', points from reward_ledger where source_key = 'rental:' || test.id('booking:MF-A');
insert into test.mf select 'paid', sum(amount_cents) from payments where booking_id = test.id('booking:MF-A') and status = 'succeeded' and kind = 'charge';
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, parent_payment_id, processed_at)
select b.id, b.renter_id, 'booking_total', 'refund', 'card', (select v from test.mf where k = 'paid') / 2, 'succeeded', test.id('payment:MF-A'), now()
  from bookings b where b.id = test.id('booking:MF-A');
select test.eq('half the rental refunded takes back half the points',
  (select -sum(points) from reward_ledger where booking_id = test.id('booking:MF-A') and kind = 'reverse')::bigint,
  round((select v from test.mf where k = 'earned') * ((select v from test.mf where k = 'paid') / 2)::numeric / (select v from test.mf where k = 'paid'))::bigint);
select test.ok('a part refund leaves the rental counted for the tier',
  (select reversed_at is null from reward_ledger where source_key = 'rental:' || test.id('booking:MF-A')));
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, parent_payment_id, processed_at)
select b.id, b.renter_id, 'booking_total', 'refund', 'card', (select v from test.mf where k = 'paid'), 'succeeded', test.id('payment:MF-A'), now()
  from bookings b where b.id = test.id('booking:MF-A');
select test.eq('never more than was earned is taken back',
  (select -sum(points) from reward_ledger where booking_id = test.id('booking:MF-A') and kind = 'reverse')::bigint, (select v from test.mf where k = 'earned'));
select test.ok('a rental refunded in full is marked reversed',
  (select reversed_at is not null from reward_ledger where source_key = 'rental:' || test.id('booking:MF-A')));
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, parent_payment_id, processed_at)
select b.id, b.renter_id, 'deposit', 'refund', 'card', 5000, 'succeeded', null, now() from bookings b where b.id = test.id('booking:MF-B');
select test.ok('a deposit refund takes no points', not exists (select 1 from reward_ledger where booking_id = test.id('booking:MF-B') and kind = 'reverse'));
-- a second rental earns rebook points too; a damage refund takes nothing; a part refund takes its share of both, rounded on
-- the total; an Admin's Reverse after it takes only what still stands (never more than earned)
select test.mk_booking('MF-C', 'mf_car', 'mf_rita', '2031-05-05 10:00', '2031-05-08 10:00', 'returned');
update bookings set status = 'closed' where id = test.id('booking:MF-C');
insert into test.mf select 'c_paid', sum(amount_cents) from payments where booking_id = test.id('booking:MF-C') and status = 'succeeded' and kind = 'charge';
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, parent_payment_id, processed_at)
select b.id, b.renter_id, 'damage', 'refund', 'card', 5000, 'succeeded', null, now() from bookings b where b.id = test.id('booking:MF-C');
select test.ok('a damage refund takes no points', not exists (select 1 from reward_ledger where booking_id = test.id('booking:MF-C') and kind = 'reverse'));
insert into test.mf select 'c_ref', (select v from test.mf where k = 'c_paid') / 3;
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, parent_payment_id, processed_at)
select b.id, b.renter_id, 'booking_total', 'refund', 'card', (select v from test.mf where k = 'c_ref'), 'succeeded', test.id('payment:MF-C'), now()
  from bookings b where b.id = test.id('booking:MF-C');
select test.eq('a third refunded takes a third of the rental and the rebook points, rounded on the total',
  (select string_agg(e.action || ':' || (app.rewards_reversed_of(e.id) = round(e.points * (select v from test.mf where k = 'c_ref')::numeric / (select v from test.mf where k = 'c_paid')))::text, ',' order by e.action)
     from reward_ledger e where e.booking_id = test.id('booking:MF-C') and e.kind = 'earn' and e.action in ('rental', 'rebook')),
  'rebook:true,rental:true');
select app.rewards_admin_do(test.id('mf_admin'), 'rewards_reverse', jsonb_build_object('id', (select id from reward_ledger where source_key = 'rental:' || test.id('booking:MF-C')), 'reason', 'mf check'));
select test.eq('an Admin''s Reverse after a part refund takes only the rest: the total taken back is what was earned',
  (select app.rewards_reversed_of(id) = points from reward_ledger where source_key = 'rental:' || test.id('booking:MF-C')), true);
select test.throws('a second Reverse is refused', $$select app.rewards_admin_do(test.id('mf_admin'), 'rewards_reverse', jsonb_build_object('id', (select id from reward_ledger where source_key = 'rental:' || test.id('booking:MF-C')), 'reason', 'again'))$$, '%Already reversed%');

-- ================================================================ REQ-560: the Airwallex dispute To do
create function test.mf_dispute() returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into disputes (payment_id, booking_id, processor_dispute_ref, amount_cents, reason, status, evidence_due_at)
  values (test.id('payment:MF-A'), test.id('booking:MF-A'), 'dst_mf_1', 10000, 'fraudulent', 'open', now() + interval '7 days') returning id into v;
  perform app.raise_task(p_type => 'airwallex_dispute', p_title => 'Card payment disputed: answer in Airwallex', p_booking => test.id('booking:MF-A'),
    p_related_table => 'disputes', p_related_id => v, p_dedupe => 'airwallex_dispute:dst_mf_1');
  return v;
end $$;
select test.mf_dispute();
select test.eq('an Airwallex dispute has its open To do',
  (select t.status::text from tasks t join disputes d on d.id = t.related_id where d.processor_dispute_ref = 'dst_mf_1' and t.task_type = 'airwallex_dispute'), 'open');
update disputes set evidence_submitted_at = now() where processor_dispute_ref = 'dst_mf_1';
select test.eq('evidence submitted closes the Airwallex dispute To do',
  (select t.status::text from tasks t join disputes d on d.id = t.related_id where d.processor_dispute_ref = 'dst_mf_1' and t.task_type = 'airwallex_dispute'), 'done');

-- ================================================================ REQ-297: likely booking of an untied payment
insert into payment_method_secrets (payment_method_id, processor, fingerprint) values (test.id('card:mf_paul'), 'airwallex', 'airwallex:mf_fp_1')
  on conflict (payment_method_id) do update set fingerprint = excluded.fingerprint;
select test.eq('the same saved card names the renter''s booking',
  app.airwallex_untied_suggest('airwallex:mf_fp_1', null, 12345) #>> '{0,booking_number}', 'MF-B');
select test.eq('no card and no name: no guess', app.airwallex_untied_suggest(null, null, 12345), '[]'::jsonb);
select public.server_airwallex_untied(jsonb_build_object('intent_id', 'int_mf_untied_1', 'amount_cents', 12345,
  'card', 'visa 4242', 'card_name', 'Paul Mf', 'fingerprint', 'airwallex:mf_fp_1'));
select test.ok('the To do names the cardholder and the likely booking',
  (select t.detail like '%cardholder Paul Mf%' and t.detail like '%Likely booking: MF-B%' from tasks t where t.dedupe_key = 'airwallex_untied:int_mf_untied_1'));

-- ================================================================ REQ-390: email first on the Money tab
select test.eq('the Money tab knows the renter has an email', app.booking_money(test.id('mf_admin'), '{"booking": "MF-B"}') ->> 'renter_has_email', 'true');
update renters set email = null where id = test.id('renter:mf_paul');
select test.eq('and when there is none', app.booking_money(test.id('mf_admin'), '{"booking": "MF-B"}') ->> 'renter_has_email', 'false');

-- ================================================================ REQ-1406 (7769): a greeting on every holiday, a small code and points
create function test.hg_at(p text) returns timestamptz language sql immutable as $$ select p::timestamp at time zone 'America/Toronto' $$;
create function test.hg_points(p text) returns integer language sql stable as $$
  select coalesce(sum(points), 0)::integer from reward_ledger where renter_id = test.id('renter:' || p) and action = 'holiday' $$;
create function test.hg_send(p_code text, p_email text) returns text language sql stable as $$
  select w.status from marketing_campaign_sends w join marketing_campaigns m on m.id = w.campaign_id where m.greeting_code = p_code and w.email = p_email || '@example.test' $$;
create function test.hg_payload(p_code text, p_email text) returns jsonb language sql stable as $$
  select e.payload from marketing_campaign_sends w join marketing_campaigns m on m.id = w.campaign_id join app_events e on e.id = w.event_id
   where m.greeting_code = p_code and w.email = p_email || '@example.test' $$;
select test.mk_user('hg_va', 'va', 'sales');
select test.mk_renter('hg_amy');
select test.mk_renter('hg_guest', false);
select test.mk_renter('hg_left');
select test.mk_renter('hg_quiet');
select test.mk_renter('hg_insurer');
insert into email_suppressions (email, scope, reason) values ('hg_left@example.test', 'marketing', 'unsubscribe');
select test.mk_booking('HG-Q', 'mf_car', 'hg_quiet', '2030-02-04 10:00', '2030-02-06 10:00', 'closed');
update bookings set do_not_email = true where id = test.id('booking:HG-Q');
insert into insurers (name) values ('Hg Mutual');
select test.mk_booking('HG-I', 'mf_car', 'hg_insurer', '2030-03-04 10:00', '2030-03-06 10:00', 'closed');
update bookings set bill_to = 'insurer', insurer_id = (select id from insurers where name = 'Hg Mutual') where id = test.id('booking:HG-I');

-- 18 months and more ago, so that the money of these two bookings does not hold them back by itself
update bookings set created_at = now() - interval '3 years' where booking_number in ('HG-Q', 'HG-I');
select test.eq('other marketing may reach the do-not-email and insurer renters, a greeting may not',
  array[app.marketing_can_email('hg_quiet@example.test'), app.marketing_can_email('hg_insurer@example.test'), app.greeting_may_email('hg_quiet@example.test'),
        app.greeting_may_email('hg_insurer@example.test'), app.greeting_may_email('hg_amy@example.test')], array[true, true, false, false, true]);
select test.eq('no greeting before the marketing hours', app.job_holiday_greetings(test.hg_at('2030-10-14 09:45')), 'outside the hours');
select test.eq('no greeting on an ordinary day', app.job_holiday_greetings(test.hg_at('2030-10-15 10:16')), 'no holiday today');
select app.job_holiday_greetings(test.hg_at('2030-10-14 10:16'));
select test.eq('a second run on the day opens nothing', app.job_holiday_greetings(test.hg_at('2030-10-14 10:31')), 'sent');
select app.job_marketing(test.hg_at('2030-10-14 15:48'));
select app.job_marketing(test.hg_at('2030-10-14 15:50'));
select test.eq('Thanksgiving greets a renter, and a customer without a login', test.hg_send('thanksgiving', 'hg_amy') || ',' || test.hg_send('thanksgiving', 'hg_guest'), 'queued,queued');
select test.ok('never one who unsubscribed, is marked do not email, or rented through an insurer only',
  test.hg_send('thanksgiving', 'hg_left') is null and test.hg_send('thanksgiving', 'hg_quiet') is null and test.hg_send('thanksgiving', 'hg_insurer') is null);
select test.eq('the points are added once, to a renter with a login', array[test.hg_points('hg_amy'), test.hg_points('hg_guest')], array[100, 0]);
select test.ok('and never count toward a tier, nor keep old points from lapsing', app.rewards_points_12m(test.id('renter:hg_amy')) = 0 and app.rewards_last_activity(test.id('renter:hg_amy')) is null);
select test.eq('the email says so only to the one who got them',
  array[test.hg_payload('thanksgiving', 'hg_amy') ->> 'points_text', test.hg_payload('thanksgiving', 'hg_guest') ->> 'has_points'], array['100 points', 'false']);
select test.ok('a small code of its own: 5%, capped, once a renter, 14 days',
  exists (select 1 from promo_codes where code = 'THANKSGIVINGGIFT30' and percent_bps = 500 and max_discount_cents = 5000 and once_per_renter
             and valid_until = test.hg_at('2030-10-29 00:00')) and test.hg_payload('thanksgiving', 'hg_amy') ->> 'promo_code' = 'THANKSGIVINGGIFT30');

-- a holiday whose promo code is running: that code is told, no second one is made
insert into promo_codes (code, description, percent_bps, valid_from, valid_until, is_active) values ('HGBOXING30', 'test', 1000, test.hg_at('2030-12-16 00:00'), test.hg_at('2030-12-27 00:00'), true);
update promo_calendar set is_active = true, discount_bps = 1000, promo_code_id = (select id from promo_codes where code = 'HGBOXING30') where holiday_code = 'boxing_day';
update holiday_greetings set enabled = false where code = 'ramadan';
select app.job_holiday_greetings(test.hg_at('2030-12-26 10:16'));
select app.job_marketing(test.hg_at('2030-12-26 15:48'));
select test.eq('the running promo code is the offer, also on its last day', test.hg_payload('boxing_day', 'hg_amy') ->> 'promo_code', 'HGBOXING30');
select test.ok('and no second code is made', not exists (select 1 from promo_codes where code like 'BOXINGDAYGIFT%'));

-- a day of remembrance: the words only
select app.job_holiday_greetings(test.hg_at('2030-11-11 10:16'));
select app.job_marketing(test.hg_at('2030-11-11 15:48'));
select test.eq('Remembrance Day has no code and no points', array[test.hg_payload('remembrance_day', 'hg_amy') ->> 'has_offer', test.hg_payload('remembrance_day', 'hg_amy') ->> 'has_points'], array['false', 'false']);
select test.eq('and adds none', test.hg_points('hg_amy'), 200);

-- switched off in the middle of the day: the rest are not sent
update marketing_campaign_sends set status = 'waiting', event_id = null, queued_at = null where email = 'hg_guest@example.test'
   and campaign_id = (select id from marketing_campaigns where greeting_code = 'remembrance_day');
update holiday_greeting_settings set enabled = false;
select app.job_holiday_greetings(test.hg_at('2030-11-11 11:01'));
select test.eq('greetings switched off: the waiting ones stop', test.hg_send('remembrance_day', 'hg_guest'), 'skipped');
update holiday_greeting_settings set enabled = true;

-- after the day's hours nothing more goes
update marketing_campaign_sends set status = 'waiting', event_id = null, queued_at = null where email = 'hg_guest@example.test'
   and campaign_id = (select id from marketing_campaigns where greeting_code = 'boxing_day');
select app.job_holiday_greetings(test.hg_at('2030-12-26 16:01'));
select test.eq('who was not reached in the hours is skipped, never greeted late', test.hg_send('boxing_day', 'hg_guest'), 'skipped');

select test.throws('Sales cannot change a greeting', format('select app.holiday_greetings_do(%L, ''holiday_greeting_settings_save'', ''{"discount_bps": 2000}'')', test.id('hg_va')));
select test.throws('nor a guest through the site', $q$select app.holiday_greetings_do(null, 'holiday_greeting_test', '{"code": "christmas"}')$q$);
select app.holiday_greetings_do(test.id('mf_admin'), 'holiday_greeting_test', '{"code": "christmas"}');
select test.eq('a test goes to the Admin who asks, and makes no code', (select payload ->> '_to_email' from app_events where dedupe_key like 'greeting_test:%'), 'mf_admin@example.test');
select test.ok('no code from a test', not exists (select 1 from promo_codes where code like 'CHRISTMASGIFT%'));

-- REQ-1406 (7789): a text STOP holds marketing email, by the renter's own mark, by the number of a thread, and by the number of a lead
create function test.hg_mail() returns text language sql as $$
  select app.marketing_can_email('hg_guest@example.test')::text || ' ' || app.greeting_may_email('hg_guest@example.test')::text || ' ' || app.email_suppressed('hg_guest@example.test', false)::text $$;
select test.eq('before STOP the guest may get a greeting', test.hg_mail(), 'true true false');
insert into leads (kind, name, email, phone, source) values ('contact', 'Hg Guest', 'hg_guest@example.test', '(416) 555-0177', 'website');
insert into phone_threads (number, opted_out_at, opt_out_source) values ('+14165550177', now(), 'stop')
  on conflict (number) do update set opted_out_at = now(), opt_out_source = 'stop';
select test.eq('after STOP no marketing email and no greeting, and booking emails still go', test.hg_mail(), 'false false false');
update phone_threads set opted_out_at = null where number = '+14165550177';
select test.eq('START brings them back', test.hg_mail(), 'true true false');
update renters set sms_opt_out_at = now() where lower(email) = 'hg_guest@example.test' or user_id = (select id from users where lower(email) = 'hg_guest@example.test');
select test.eq('the renter''s own mark counts too', test.hg_mail(), 'false false false');
