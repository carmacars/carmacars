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
-- REQ-1534 (8041): the release itself greets nobody, nor does the job on a day that is no approved holiday, with a current owner in a group
select test.mk_owner('hg_group'); select test.mk_vehicle('HGCARG', 'hg_group');
update owners set whatsapp_group_name = 'Hg Group' where id = test.id('owner:hg_group');
create function test.hg_team() returns integer language sql stable as $$
  select (select count(*) from agent_wa_outbox where to_group is not null)::integer + (select count(*) from app_events where dedupe_key like 'greeting_team:%')::integer $$;
select test.eq('REQ-1534: nothing goes out at the release, on the day after it, or on a holiday without approved words',
  app.job_holiday_greetings(test.hg_at('2027-01-02 10:16')) || ' ' || app.holiday_team_greet('valentines_day', '2027-02-14', test.hg_at('2027-02-14 10:16')) || ' ' || test.hg_team(), 'no holiday today 0 0');
select test.ok('REQ-1534: the next holiday with approved words is Family Day 2027', (select min(d.on_date) from holiday_greeting_dates d join holiday_greetings g using (code) where g.team_message is not null and d.on_date > '2027-01-02') = '2027-02-15');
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

-- REQ-1543 to 1544 (7978): holiday points for owners and staff, and two days between marketing emails
select test.mk_user('hg_staff', 'va', 'sales');
select test.mk_owner('hg_owner'); select test.mk_vehicle('HGCAR', 'hg_owner');
select app.job_holiday_greetings(test.hg_at('2031-10-13 10:16'));
select app.job_holiday_greetings(test.hg_at('2031-10-13 10:31'));
create function test.hg_user_points(p text) returns integer language sql stable as $$
  select coalesce(sum(l.points), 0)::integer from reward_ledger l join renters r on r.id = l.renter_id join users u on u.id = r.user_id
   where u.email = p || '@example.test' and l.action = 'holiday' and l.source_key like 'holiday:thanksgiving:2031-10-13:%' $$;
select test.eq('an owner and a staff member get the holiday points once, an Admin none',
  array[test.hg_user_points('hg_owner'), test.hg_user_points('hg_staff'), test.hg_user_points('mf_admin')], array[100, 100, 0]);
select test.ok('a staff member''s points record does not put them on the customer list',
  not exists (select 1 from marketing_contacts where email = 'hg_staff@example.test' and 'renter' = any (sources)));
select test.ok('the renter rewards read says the day they were given', (app.comms_renter_rewards(test.id('mf_admin'), '{"renter": "hg_staff@example.test"}') ->> 'holiday_points_on') is not null);
-- REQ-1534 (8041): on the day each owner and staff member gets one greeting: the owner's group, or the email without a code
create function test.hg_posts(p_at text) returns jsonb language sql as $$ select app.greeting_wa_pending(test.hg_at(p_at)) $$;
create function test.hg_team_mail(p_day text) returns text language sql stable as $$
  select string_agg(split_part(split_part(e.dedupe_key, ':', 4), '@', 1) || ' ' || (e.payload ->> 'points_text') || ' ' || (e.payload ->> 'has_offer'), ', ' order by e.dedupe_key)
    from app_events e where e.dedupe_key like 'greeting_team:%:' || p_day || ':hg%' $$;
select test.mk_owner('hg_twin'); select test.mk_vehicle('HGCARH', 'hg_twin');
select test.mk_owner('hg_rents'); select test.mk_vehicle('HGCARI', 'hg_rents');
select test.mk_renter('hg_rents', false); update renters set user_id = test.id('hg_rents') where id = test.id('renter:hg_rents');
select test.mk_booking('HG-R', 'mf_car', 'hg_rents', '2029-03-04 10:00', '2029-03-06 10:00', 'closed');
update bookings set created_at = now() - interval '3 years' where booking_number = 'HG-R';
update owners set whatsapp_group_name = ' hg group ' where id = test.id('owner:hg_twin');
update holiday_greetings set message = 'our family sale is on, 10% off.' where code = 'family_day';   -- a sale in the renters' words
select app.marketing_audience_refresh(test.hg_at('2032-02-16 09:00'));
update holiday_greeting_settings set email_owners = true;
select test.ok('REQ-1534: an owner who also rents could get the renter greeting', app.greeting_may_email('hg_rents@example.test') and exists (select 1 from marketing_contacts where email = 'hg_rents@example.test'));
select app.job_holiday_greetings(test.hg_at('2032-02-16 10:01'));
select app.job_holiday_greetings(test.hg_at('2032-02-16 10:16'));
select test.eq('REQ-1534: one post to a group two owners share, in the approved words with their points and no offer', (select string_agg(lower(m ->> 'group') || '|' || (m ->> 'text'), '#') from jsonb_array_elements(test.hg_posts('2032-02-16 10:20')) m where lower(btrim(m ->> 'group')) = 'hg group'),
  'hg group|Happy Family Day! The best seats in any car are filled with the people you love. Enjoy the day together.' || E'\n\nWe added 100 points to your CarmaCars account.');
select test.eq('REQ-1534, REQ-1542: an owner without a group and staff get one email with their points and no code', test.hg_team_mail('2032-02-16'), 'hg_owner 100 points false, hg_rents 100 points false, hg_staff 100 points false, hg_va 100 points false');
select test.ok('REQ-1534: ...and not the renter greeting with a code, which a renter still gets', test.hg_send('family_day', 'hg_rents') is null and test.hg_send('family_day', 'hg_amy') is not null);
select test.ok('REQ-1534: the agents'' messages to a phone never carry it', not exists (select 1 from jsonb_array_elements(app.agent_wa_pending(test.hg_at('2032-02-16 10:20'))) m where m ->> 'text' like '%Family Day%'));
select public.server_wa_relay_linked(true, test.hg_at('2032-02-16 12:00'));
select test.eq('REQ-1534: WhatsApp linked again on the day: it still waits; after the day''s last post time and the next day it is not handed out',
  array[jsonb_array_length(test.hg_posts('2032-02-16 12:05')), jsonb_array_length(test.hg_posts('2032-02-16 14:46')), jsonb_array_length(test.hg_posts('2032-02-17 10:20'))], array[1, 0, 0]);
select app.job_holiday_greetings(test.hg_at('2032-02-16 15:01'));
select app.job_holiday_greetings(test.hg_at('2032-02-16 15:16'));
select test.eq('REQ-1534: not posted by then: the email the same day, once each', test.hg_team_mail('2032-02-16') || ' ' || (select count(*) from agent_wa_outbox where to_group is not null and failed_at is null),
  'hg_group 100 points false, hg_owner 100 points false, hg_rents 100 points false, hg_staff 100 points false, hg_twin 100 points false, hg_va 100 points false 0');
select app.process_events(500);
select test.eq('REQ-1534: the email as it is written', (select o.status || '|' || app.render_text(c.subject, o.payload) || '|' || (o.payload ->> 'message') from notification_outbox o join notification_catalogue c on c.code = o.code
   where o.code = 'marketing_greeting' and o.to_address = 'hg_twin@example.test' order by o.created_at desc limit 1), 'queued|Happy Family Day|the best seats in any car are filled with the people you love. Enjoy the day together.');
-- posted: no email; the group's name wrong three times: the email
update holiday_greeting_settings set email_owners = false;
select app.job_holiday_greetings(test.hg_at('2032-07-01 10:01'));
select test.ok('REQ-1534: an owner without a group gets no email until that is switched on; staff do', test.hg_team_mail('2032-07-01') !~ 'hg_(owner|rents)' and test.hg_team_mail('2032-07-01') ~ 'hg_staff');
update holiday_greeting_settings set email_owners = true;
select public.server_partner_wa_done(id, true) from agent_wa_outbox where ref like 'greet:canada_day:2032-07-01:%';
select app.job_holiday_greetings(test.hg_at('2032-07-01 15:01'));
select test.ok('REQ-1534: posted in the group, so no email to either owner', test.hg_team_mail('2032-07-01') !~ 'hg_(group|twin)');
update owners set whatsapp_group_name = null where id = test.id('owner:hg_twin');
select app.job_holiday_greetings(test.hg_at('2032-09-06 10:01'));
select public.server_partner_wa_done(o.id, false, 'no group') from agent_wa_outbox o where o.ref like 'greet:labour_day:2032-09-06:%';
select public.server_partner_wa_done(o.id, false, 'no group') from agent_wa_outbox o where o.ref like 'greet:labour_day:2032-09-06:%';
select public.server_partner_wa_done(o.id, false, 'no group') from agent_wa_outbox o where o.ref like 'greet:labour_day:2032-09-06:%';
select app.job_holiday_greetings(test.hg_at('2032-09-06 10:31'));
select test.ok('REQ-1534: a group that cannot be found becomes the email at the next run', test.hg_team_mail('2032-09-06') ~ 'hg_group' and test.hg_team_mail('2032-09-06') ~ 'hg_twin');
insert into notification_outbox (code, category, priority, audience, to_address, dedupe_key, status, sent_at)
values ('marketing_promo', 'marketing', 5, 'renter', 'hg_two@example.test', 'hg2a', 'sent', test.hg_at('2032-06-01 10:00'));
insert into notification_outbox (code, category, priority, audience, to_address, dedupe_key, send_after)
values ('renter_recovery_request', 'marketing', 5, 'renter', 'hg_three@example.test', 'hg2r', test.hg_at('2032-06-02 10:00'));
insert into notification_outbox (code, category, priority, audience, to_address, dedupe_key, status, sent_at)
values ('marketing_promo', 'marketing', 5, 'renter', 'hg_three@example.test', 'hg3a', 'sent', test.hg_at('2032-06-01 10:00'));
insert into notification_outbox (code, category, priority, audience, to_address, dedupe_key, send_after)
values ('marketing_promo', 'marketing', 5, 'renter', 'hg_two@example.test', 'hg2b', test.hg_at('2032-06-02 10:00'));
insert into notification_outbox (code, category, priority, audience, to_address, dedupe_key, send_after)
values ('renter_promo_expiry_1d', 'marketing', 5, 'renter', 'hg_four@example.test', 'hg2e', test.hg_at('2032-06-02 10:00'));
insert into notification_outbox (code, category, priority, audience, to_address, dedupe_key, status, sent_at)
values ('marketing_promo', 'marketing', 5, 'renter', 'hg_four@example.test', 'hg4a', 'sent', test.hg_at('2032-06-01 10:00'));
select count(*) from app.outbox_claim(200, test.hg_at('2032-06-02 11:00'));
select test.ok('an answer to somebody who asked us for a car does not wait', (select status from notification_outbox where dedupe_key = 'hg2r') = 'sending');
select test.eq('a code''s ending warning inside the two days is dropped, not sent late (7984)', (select status || ' ' || coalesce(status_reason, '') from notification_outbox where dedupe_key = 'hg2e'), 'skipped another marketing email in the last 2 days');
select test.eq('a second marketing email within two days waits',
  (select status || ' ' || status_reason from notification_outbox where dedupe_key = 'hg2b'), 'delayed another marketing email in the last 2 days');
insert into notification_outbox (code, category, priority, audience, to_address, dedupe_key, send_after)
values ('marketing_promo', 'marketing', 5, 'renter', 'hg_two@example.test', 'hg2c', test.hg_at('2032-06-03 11:00'));
update notification_outbox set status = 'skipped' where dedupe_key = 'hg2b';
select count(*) from app.outbox_claim(200, test.hg_at('2032-06-03 11:00'));
select test.eq('after two days it is', (select status from notification_outbox where dedupe_key = 'hg2c'), 'sending');
update notification_outbox set status = 'skipped' where status = 'sending';

-- REQ-1446 (7846, 7847): money that releases itself only when every item on its checklist passes
select test.suite('money checklist');
create function test.mc_statement(p text) returns uuid language sql as $$ insert into booking_statements (id, booking_id, statement_number, kind, issued_at) values (gen_random_uuid(), test.id('booking:'||p), 'RS-'||p, 'check_in', now() - interval '1 hour') returning id $$;
select test.mk_user('mc_admin', 'admin');
select test.mk_user('mc_admin2', 'admin');
select test.mk_user('mc_fin', 'va', 'finance');
select test.mk_owner('mc_o'); select test.mk_vehicle('MCA', 'mc_o'); select test.mk_vehicle('MCB', 'mc_o'); select test.mk_vehicle('MCC', 'mc_o'); select test.mk_vehicle('MCD','mc_o');
select test.mk_renter('mc_card'); select test.mk_renter('mc_bank'); select test.mk_renter('mc_dep'); select test.mk_renter('mc_depb');
-- each item of a checklist stops the money on its own: break one fact, look, and put it back
create function test.stops(p_break text, p_checks text, p_key text) returns boolean language plpgsql as $$
declare v boolean := false;
begin
  begin
    set local session_replication_role = replica;
    execute p_break;
    set local session_replication_role = origin;
    execute format('select exists (select 1 from jsonb_array_elements((%s) -> ''checks'') c where c ->> ''k'' = %L and not (c ->> ''ok'')::boolean)', p_checks, p_key) into v;
    raise exception 'undo' using errcode = 'RB447';
  exception when sqlstate 'RB447' then null;
  end;
  return v;
end $$;
select test.eq('a deploy sends nothing: it arrives in report only', (select mode from money_auto), 'report');
create function test.ml(p text) returns text language sql stable as $$ select outcome || ':' || passed from money_auto_log where item_id = (select test.id(p)) order by id desc limit 1 $$;
create function test.failed(e jsonb) returns text language sql stable as $$ select coalesce(app.money_auto_failed(e -> 'checks'), 'none') $$;
create function test.mkpay(p_label text, p_booking text, p_method text, p_amount bigint, p_status text default 'succeeded', p_purpose text default 'booking_total') returns uuid language plpgsql as $$
declare v uuid := test.id('pay:' || p_label);
begin
  insert into payments (id, booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at, created_at)
  select v, b.id, b.renter_id, p_purpose, 'charge', p_method, p_amount, p_status, now() - interval '3 days', now() - interval '3 days' from bookings b where b.id = test.id('booking:' || p_booking);
  return v;
end $$;
create function test.cancel(p_booking text, p_refund bigint, p_label text, p_pay uuid) returns uuid language plpgsql as $$
declare v uuid := test.id('refund:' || p_label);
begin
  insert into refunds (id, booking_id, payment_id, reason, amount_cents, status, created_at) values (v, test.id('booking:' || p_booking), p_pay, 'cancellation', p_refund, 'pending_approval', now() - interval '2 hours');
  insert into booking_cancellations (booking_id, booked_at, received_at, start_at, cancelled_by, reason, tier, refund_bps, total_paid_cents, refund_cents, retained_cents, refund_id)
  values (test.id('booking:' || p_booking), now() - interval '9 days', now() - interval '2 hours', now() + interval '9 days', 'renter', 'renter_request', 'full', 10000, p_refund, p_refund, 0, v);
  update refunds set amount_cents = (select refund_cents from booking_cancellations where refund_id = v) where id = v;
  return v;
end $$;

-- card refund of a cancelled booking
select test.mk_booking('MC-1', 'MCA', 'mc_card', '2026-12-30 10:00', '2027-01-02 10:00', 'cancelled');
delete from booking_line_items where booking_id = test.id('booking:MC-1');
select test.cancel('MC-1', 38036, 'r1', test.mkpay('p1', 'MC-1', 'card', 38036));
insert into payment_processor_details (payment_id, processor, processor_payment_id) values (test.id('pay:p1'), 'airwallex', 'int_test_1');

select test.eq('refund: passes', test.failed(app.money_auto_refund_checks(test.id('refund:r1'))), 'none');
select test.ok('card refund: no_note stops it', test.stops($b$update bookings set notes = 'refunded by hand' where id = test.id('booking:MC-1')$b$, $e$select app.money_auto_refund_checks(test.id('refund:r1'))$e$, 'no_note'), null);
select test.ok('card refund: waiting stops it', test.stops($b$update refunds set status = 'rejected' where id = test.id('refund:r1')$b$, $e$select app.money_auto_refund_checks(test.id('refund:r1'))$e$, 'waiting'), null);
select test.ok('card refund: not_test stops it', test.stops($b$update bookings set is_test = true where id = test.id('booking:MC-1')$b$, $e$select app.money_auto_refund_checks(test.id('refund:r1'))$e$, 'not_test'), null);
select test.ok('card refund: site_amount stops it', test.stops($b$update refunds set reason = 'goodwill' where id = test.id('refund:r1')$b$, $e$select app.money_auto_refund_checks(test.id('refund:r1'))$e$, 'site_amount'), null);
select test.ok('card refund: within_paid stops it', test.stops($b$update payments set amount_cents = 1 where booking_id = test.id('booking:MC-1')$b$, $e$select app.money_auto_refund_checks(test.id('refund:r1'))$e$, 'within_paid'), null);
select test.ok('card refund: payment stops it', test.stops($b$update payments set status = 'failed' where id = test.id('pay:p1')$b$, $e$select app.money_auto_refund_checks(test.id('refund:r1'))$e$, 'payment'), null);
select test.ok('card refund: no_dispute stops it', test.stops($b$insert into disputes (payment_id, booking_id, amount_cents, status) values (test.id('pay:p1'), test.id('booking:MC-1'), 1, 'open')$b$, $e$select app.money_auto_refund_checks(test.id('refund:r1'))$e$, 'no_dispute'), null);
select test.ok('card refund: nothing_owed stops it', test.stops($b$insert into booking_line_items (booking_id, charge_type, unit_amount_cents, amount_cents, hst_applies, revenue_class, stage, statement_id) values (test.id('booking:MC-1'), 'rental', 9900000, 9900000, false, 'owner_revenue', 'after_return', gen_random_uuid()); update bookings set status = 'returned' where id = test.id('booking:MC-1')$b$, $e$select app.money_auto_refund_checks(test.id('refund:r1'))$e$, 'nothing_owed'), null);
select test.ok('card refund: an unpaid rental stops it', test.stops($b$update bookings set status = 'returned' where id = test.id('booking:MC-1'); insert into booking_line_items (booking_id, charge_type, unit_amount_cents, amount_cents, hst_applies, revenue_class, stage) values (test.id('booking:MC-1'), 'rental_charge', 9900000, 9900000, false, 'owner_revenue', 'booking')$b$, $e$select app.money_auto_refund_checks(test.id('refund:r1'))$e$, 'rental_paid'), null);
select test.ok('card refund: no_agent stops it', test.stops($b$insert into agent_roles (role, label, queue, user_id) values ('finance', 'Probe', 'finance', test.id('mc_admin2')) on conflict (role) do update set user_id = excluded.user_id; insert into booking_events (booking_id, kind, actor_type, actor_user_id) values (test.id('booking:MC-1'), 'adjusted', 'staff', test.id('mc_admin2'))$b$, $e$select app.money_auto_refund_checks(test.id('refund:r1'))$e$, 'no_agent'), null);
select test.ok('card refund: settled stops it', test.stops($b$update refunds set created_at = now() where id = test.id('refund:r1')$b$, $e$select app.money_auto_refund_checks(test.id('refund:r1'))$e$, 'settled'), null);
select test.ok('card refund: once stops it', test.stops($b$insert into money_auto_sends (kind, item_id, booking_id, amount_cents, rail) values ('refund', test.id('refund:r1'), test.id('booking:MC-1'), 1, 'card_refund')$b$, $e$select app.money_auto_refund_checks(test.id('refund:r1'))$e$, 'once'), null);
select test.ok('card refund: processor stops it', test.stops($b$update payment_processor_details set processor = 'stripe' where payment_id = test.id('pay:p1')$b$, $e$select app.money_auto_refund_checks(test.id('refund:r1'))$e$, 'processor'), null);
select test.ok('the trial holds nothing for being already there', not test.stops($b$update money_auto set on_since = now() + interval '1 minute'$b$, $e$select app.money_auto_refund_checks(test.id('refund:r1'))$e$, 'new_since_on'), null);
select test.ok('card refund: day_limit stops it', test.stops($b$update money_auto set renter_day_cap_cents = 1$b$, $e$select app.money_auto_refund_checks(test.id('refund:r1'))$e$, 'day_limit'), null);
select test.eq('report mode: nothing claimed', (public.server_money_auto_claim('refund', test.id('refund:r1')) ->> 'ok'), 'false');
-- the run stops inside the database's time limit: with no time left each call still does one item, says there is more,
-- and the calls after it finish the round
set session_replication_role = replica;
insert into refunds select (jsonb_populate_record(r, jsonb_build_object('id', test.id('mc_r2')))).* from refunds r where r.id = test.id('refund:r1');
set session_replication_role = default;
update money_auto set plan_budget_ms = 0, plan_cursor = null where id;
create temp table mb as select public.server_money_auto_plan() v;
select test.eq('budget: one item, more to do', (select (v ->> 'more') from mb) || ':' || ((select plan_cursor from money_auto) is not null)::text, 'true:true');
do $$ begin
  for i in 1..200 loop
    exit when (public.server_money_auto_plan() ->> 'more') = 'false';
  end loop;
end $$;
select test.eq('budget: the round ends and starts over', (select coalesce(plan_cursor, 'none') from money_auto), 'none');
update money_auto set plan_budget_ms = 3000 where id;
set session_replication_role = replica;
delete from refunds where id = test.id('mc_r2');
set session_replication_role = default;
select test.eq('plan returns it', (select jsonb_array_length(public.server_money_auto_plan() -> 'items')::text), '1');
select public.server_money_auto_report('refund', test.id('refund:r1'), true, null);
select test.eq('report: would send', test.ml('refund:r1'), 'would_send:true');
select test.eq('report: refund untouched', (select status::text from refunds where id = test.id('refund:r1')), 'pending_approval');
select test.eq('report: no To do', (select count(*)::int from tasks where task_type = 'money_auto_held' and booking_id in (test.id('booking:MC-1'), test.id('booking:MC-2'), test.id('booking:MC-3'), test.id('booking:MC-4'))), 0);

select test.throws('switch: finance cannot', $$select public.server_money_auto_set(test.id('mc_fin'), 'aal2', 'on')$$, 'Admin');
select test.throws('switch: needs two-step', $$select public.server_money_auto_set(test.id('mc_admin'), 'aal1', 'on')$$, '');
select public.server_money_auto_set(test.id('mc_admin'), 'aal2', 'on');
update money_auto set on_since = now() - interval '1 day';
select test.ok('card refund: one waiting at switch-on stays with a person', test.stops($b$update money_auto set on_since = now() + interval '1 minute'$b$, $e$select app.money_auto_refund_checks(test.id('refund:r1'))$e$, 'new_since_on'), null);
create temp table c1 as select public.server_money_auto_claim('refund', test.id('refund:r1')) v;
select test.eq('claim card refund', (select (v ->> 'ok') || ':' || (v ->> 'rail') from c1), 'true:card_refund');
select test.eq('claim: approved by the switching admin', (select status::text || ':' || (approved_by = test.id('mc_admin')) from refunds where id = test.id('refund:r1')), 'approved:true');
select test.eq('claim twice is refused', (public.server_money_auto_claim('refund', test.id('refund:r1')) ->> 'ok'), 'false');
create temp table b1 as select public.server_money_auto_refund_step((select (v ->> 'send_id')::uuid from c1), 'begin') v;
select test.eq('begin', (select v ->> 'idempotency_key' like 'refund:%' from b1)::text, 'true');
select public.server_money_auto_refund_step((select (v ->> 'send_id')::uuid from c1), 'finish', '{"status": "succeeded", "processor_refund_id": "rfd_1"}');
select public.server_money_auto_result((select (v ->> 'send_id')::uuid from c1), '{"status": "done"}');
select test.eq('card refund paid', (select status::text from refunds where id = test.id('refund:r1')), 'paid');

-- e-Transfer refund
select test.mk_booking('MC-2', 'MCB', 'mc_bank', '2027-01-05 10:00', '2027-01-08 10:00', 'cancelled');
delete from booking_line_items where booking_id = test.id('booking:MC-2');
delete from payment_processor_details where payment_id in (select id from payments where booking_id = test.id('booking:MC-2'));
delete from payments where booking_id = test.id('booking:MC-2');
select test.mkpay('p2', 'MC-2', 'e_transfer', 20000);
insert into etransfer_receipts (source, ref, sender_name, amount_cents, verified, status, booking_id, recorded_payment_ids)
values ('bank_email', 'mc-ref-2', 'MC BANK', 20000, true, 'recorded', test.id('booking:MC-2'), array[test.id('pay:p2')]);
update money_auto set on_since = now() - interval '1 day';
select test.cancel('MC-2', 20000, 'r2', null);
select test.eq('interac refund passes', test.failed(app.money_auto_refund_checks(test.id('refund:r2'))), 'none');
select test.ok('e-Transfer refund: bank stops it', test.stops($b$update etransfer_receipts set verified = false where ref = 'mc-ref-2'$b$, $e$select app.money_auto_refund_checks(test.id('refund:r2'))$e$, 'bank'), null);
select test.ok('e-Transfer refund: email stops it', test.stops($b$update renters set email = 'nobody' where id = test.id('renter:mc_bank')$b$, $e$select app.money_auto_refund_checks(test.id('refund:r2'))$e$, 'email'), null);
select test.ok('e-Transfer refund: email_same stops it', test.stops($b$insert into audit_log (action, entity_table, entity_id, before, after) values ('UPDATE', 'renters', test.id('renter:mc_bank')::text, '{"email": "a@example.test"}', '{"email": "b@example.test"}')$b$, $e$select app.money_auto_refund_checks(test.id('refund:r2'))$e$, 'email_same'), null);
select test.ok('e-Transfer refund: phone stops it', test.stops($b$update renters set mobile = null where id = test.id('renter:mc_bank')$b$, $e$select app.money_auto_refund_checks(test.id('refund:r2'))$e$, 'phone'), null);
select test.ok('e-Transfer refund: new_since_on stops it', test.stops($b$update money_auto set on_since = now() + interval '1 minute'$b$, $e$select app.money_auto_refund_checks(test.id('refund:r2'))$e$, 'new_since_on'), null);
create temp table c2 as select public.server_money_auto_claim('refund', test.id('refund:r2')) v;
select test.throws('nobody records a refund as paid while it is being sent', $$update refunds set status = 'paid' where id = test.id('refund:r2')$$, 'do not send or record');
select test.eq('claim interac', (select (v ->> 'ok') || ':' || (v ->> 'rail') || ':' || (v ->> 'request_id' like 'cc_mauto_%') from c2), 'true:interac:true');
select test.eq('processing', (select status::text from refunds where id = test.id('refund:r2')), 'processing');
select public.server_money_auto_result((select (v ->> 'send_id')::uuid from c2), '{"status": "sent", "transfer_id": "tr_1"}');
select public.server_money_auto_result((select (v ->> 'send_id')::uuid from c2), '{"status": "done"}');
select test.eq('interac refund paid', (select status::text || ':' || (refund_payment_id is not null) from refunds where id = test.id('refund:r2')), 'paid:true');
update renters set email = 'other@example.test' where id = test.id('renter:mc_bank');
select test.ok('email changed since payment is caught', test.failed(app.money_auto_refund_checks(test.id('refund:r2'))) like '%email has not changed%', test.failed(app.money_auto_refund_checks(test.id('refund:r2'))));

-- held: a hand-made goodwill refund of the same amount as another
insert into refunds (id, booking_id, payment_id, reason, amount_cents, status, created_at) values (test.id('refund:r3'), test.id('booking:MC-1'), test.id('pay:p1'), 'goodwill', (select amount_cents from refunds where id = test.id('refund:r1')), 'pending_approval', now() - interval '2 hours');
select test.ok('a second ask is held', test.failed(app.money_auto_refund_checks(test.id('refund:r3'))) like '%No other refund of the same amount%', test.failed(app.money_auto_refund_checks(test.id('refund:r3'))));
select public.server_money_auto_plan();
select test.eq('held item gets one To do naming it', (select count(*)::int from tasks where task_type = 'money_auto_held' and booking_id in (test.id('booking:MC-1'), test.id('booking:MC-2'), test.id('booking:MC-3'), test.id('booking:MC-4')) and detail like 'Failed:%'), 1);
select test.eq('the count does not grow', (select count(*)::int from (select public.server_money_auto_plan()) x), 1);
select test.eq('still one To do', (select count(*)::int from tasks where task_type = 'money_auto_held' and booking_id in (test.id('booking:MC-1'), test.id('booking:MC-2'), test.id('booking:MC-3'), test.id('booking:MC-4'))), 1);

-- deposit on a card hold
select test.mk_booking('MC-3', 'MCC', 'mc_dep', '2026-11-01 10:00', '2026-11-04 10:00', 'returned');
delete from booking_line_items where booking_id = test.id('booking:MC-3');
select test.mkpay('h3', 'MC-3', 'card', 100000, 'authorized', 'deposit');
update payments set kind = 'hold' where id = test.id('pay:h3');
insert into payment_processor_details (payment_id, processor, processor_payment_id) values (test.id('pay:h3'), 'airwallex', 'int_dep_3');
insert into deposits (booking_id, amount_cents, method, status, hold_payment_id, taken_at, hold_expires_at)
values (test.id('booking:MC-3'), 100000, 'card_hold', 'held', test.id('pay:h3'), now() - interval '40 days', now() + interval '5 days');
select test.ok('deposit: missing records are named', test.failed(app.money_auto_deposit_checks(test.id('booking:MC-3'))) like '%Staff recorded%', null);
insert into condition_reports (id, vehicle_id, booking_id, kind, performed_by_role, odometer_km, fuel_pct) values (test.id('cr3'), test.id('vehicle:MCC'), test.id('booking:MC-3'), 'return', 'field', 100, 50);
insert into condition_report_photos (condition_report_id, seq, shot, storage_path) values (test.id('cr3'), 1, 'rear', 'x/1.jpg');
insert into deposit_reviews (booking_id, vehicle_id, places) values (test.id('booking:MC-3'), test.id('vehicle:MCC'), '[{"key":"toronto","name":"Toronto","url":"https://x.test"}]')
on conflict (booking_id) do update set places = excluded.places;
insert into deposit_review_ticket_checks (booking_id, place_key, place_name, result, checked_by) values (test.id('booking:MC-3'), 'toronto', 'Toronto', 'none_found', test.id('mc_fin'));
insert into deposit_review_ticket_checks (booking_id, place_key, place_name, result, checked_by) select test.id('booking:MC-3'), pl ->> 'key', pl ->> 'name', 'none_found', test.id('mc_fin') from jsonb_array_elements((app.settings()).deposit_review_ticket_places) pl on conflict (booking_id, place_key) do nothing;
select test.mc_statement('MC-3');
insert into deposit_review_items (booking_id, item, fleet_result) values (test.id('booking:MC-3'), 'damage', 'ok') on conflict (booking_id, item) do update set fleet_result = 'ok';
select test.ok('no 407 statement up to the return holds it', test.failed(app.money_auto_deposit_checks(test.id('booking:MC-3'))) like '%407 trips are known%', test.failed(app.money_auto_deposit_checks(test.id('booking:MC-3'))));
create or replace function app.tolls_checked_until() returns date language sql as $$ select date '2026-12-15' $$;
select test.eq('deposit passes', test.failed(app.money_auto_deposit_checks(test.id('booking:MC-3'))), 'none');
select test.ok('deposit: a taken one already waiting at switch-on stays with a person', test.stops($b$update deposits set status = 'captured' where booking_id = test.id('booking:MC-3'); update money_auto set on_since = now() + interval '1 minute'$b$, $e$select app.money_auto_deposit_checks(test.id('booking:MC-3'))$e$, 'new_since_on'), null);
select test.ok('deposit: a hold is released whenever it was taken', not test.stops($b$update money_auto set on_since = now() + interval '1 minute'$b$, $e$select app.money_auto_deposit_checks(test.id('booking:MC-3'))$e$, 'new_since_on'), null);
select test.ok('deposit: held stops it', test.stops($b$update deposits set status = 'failed' where booking_id = test.id('booking:MC-3')$b$, $e$select app.money_auto_deposit_checks(test.id('booking:MC-3'))$e$, 'held'), null);
select test.ok('deposit: returned stops it', test.stops($b$update bookings set checked_in_at = null where id = test.id('booking:MC-3')$b$, $e$select app.money_auto_deposit_checks(test.id('booking:MC-3'))$e$, 'returned'), null);
select test.ok('deposit: an unpaid rental stops it', test.stops($b$update bookings set status = 'returned' where id = test.id('booking:MC-3'); insert into booking_line_items (booking_id, charge_type, unit_amount_cents, amount_cents, hst_applies, revenue_class, stage) values (test.id('booking:MC-3'), 'rental_charge', 9900000, 9900000, false, 'owner_revenue', 'booking')$b$, $e$select app.money_auto_deposit_checks(test.id('booking:MC-3'))$e$, 'rental_paid'), null);
select test.ok('deposit: return_record stops it', test.stops($b$delete from condition_report_photos where condition_report_id = test.id('cr3')$b$, $e$select app.money_auto_deposit_checks(test.id('booking:MC-3'))$e$, 'return_record'), null);
select test.ok('deposit: statement stops it', test.stops($b$delete from booking_statements where booking_id = test.id('booking:MC-3')$b$, $e$select app.money_auto_deposit_checks(test.id('booking:MC-3'))$e$, 'statement'), null);
select test.ok('deposit: no_issue stops it', test.stops($b$update deposit_review_items set fleet_result = 'issue', fleet_note = 'scratch' where booking_id = test.id('booking:MC-3') and item = 'damage'$b$, $e$select app.money_auto_deposit_checks(test.id('booking:MC-3'))$e$, 'no_issue'), null);
select test.ok('deposit: damage stops it', test.stops($b$delete from deposit_review_items where booking_id = test.id('booking:MC-3') and item = 'damage'$b$, $e$select app.money_auto_deposit_checks(test.id('booking:MC-3'))$e$, 'damage'), null);
select test.ok('deposit: clear stops it', test.stops($b$insert into disputes (payment_id, booking_id, amount_cents, status) values (test.id('pay:h3'), test.id('booking:MC-3'), 1, 'open')$b$, $e$select app.money_auto_deposit_checks(test.id('booking:MC-3'))$e$, 'clear'), null);
select test.ok('deposit: five_days stops it', test.stops($b$update bookings set checked_in_at = now() where id = test.id('booking:MC-3')$b$, $e$select app.money_auto_deposit_checks(test.id('booking:MC-3'))$e$, 'five_days'), null);
select test.ok('deposit: not_moved stops it', test.stops($b$insert into audit_log (action, entity_table, entity_id, after) select 'deposit_move', 'bookings', x.id::text, jsonb_build_object('to', test.id('booking:MC-3')) from bookings x where x.renter_id = (select renter_id from bookings where id = test.id('booking:MC-3')) limit 1$b$, $e$select app.money_auto_deposit_checks(test.id('booking:MC-3'))$e$, 'not_moved'), null);
-- 7887: the payment a move writes says it too, and the whole audit log is never read for one deposit
select test.ok('deposit: a payment moved here stops it', test.stops($b$insert into manual_payments (payment_id, target, booking_id, renter_id, method, amount_cents, received_on, note, recorded_by, covers) select p.id, 'booking', p.booking_id, p.renter_id, 'e_transfer', p.amount_cents, date '2026-12-01', 'Moved from CC-1: test', (select id from users limit 1), 'deposit' from payments p where p.booking_id = test.id('booking:MC-3') and p.purpose = 'deposit' limit 1$b$, $e$select app.money_auto_deposit_checks(test.id('booking:MC-3'))$e$, 'not_moved'), null);
select test.ok('the audit log is asked by its index (7887)', pg_get_functiondef('app.money_auto_deposit_checks(uuid)'::regprocedure) ~ 'audit_log al where al.entity_table = .bookings. and al.entity_id = any', null);
select test.ok('deposit: a place nobody could search does not count as searched', test.stops($b$alter table deposit_review_ticket_checks drop constraint deposit_review_ticket_checks_result_check, drop constraint deposit_review_ticket_checks_check; update deposit_review_ticket_checks set result = 'number_only' where booking_id = test.id('booking:MC-3')$b$, $e$select app.money_auto_deposit_checks(test.id('booking:MC-3'))$e$, 'tickets'), null);
select test.ok('deposit: tickets stops it', test.stops($b$update program_settings set deposit_review_ticket_places = '[]'$b$, $e$select app.money_auto_deposit_checks(test.id('booking:MC-3'))$e$, 'tickets'), null);
select test.ok('deposit: tolls stops it', test.stops($b$create or replace function app.tolls_checked_until() returns date language sql stable as $x$ select null::date $x$$b$, $e$select app.money_auto_deposit_checks(test.id('booking:MC-3'))$e$, 'tolls'), null);
select test.ok('deposit: way_back stops it', test.stops($b$update payments set method = 'cash' where booking_id = test.id('booking:MC-3') and purpose = 'deposit'$b$, $e$select app.money_auto_deposit_checks(test.id('booking:MC-3'))$e$, 'way_back'), null);
select test.ok('card refund: once_asked stops it', test.stops($b$insert into refunds select (jsonb_populate_record(null::refunds, to_jsonb(r) || jsonb_build_object('id', gen_random_uuid(), 'awx_request_id', gen_random_uuid()::text))).* from refunds r where r.id = test.id('refund:r1')$b$, $e$select app.money_auto_refund_checks(test.id('refund:r1'))$e$, 'once_asked'), null);
create temp table mc_places as select id, deposit_review_ticket_places p from program_settings;
update program_settings set deposit_review_ticket_places = '[]';
select test.ok('an empty list of places holds it, never passes it', test.failed(app.money_auto_deposit_checks(test.id('booking:MC-3'))) like '%Every city that can be searched%', null);
update program_settings s set deposit_review_ticket_places = m.p from mc_places m where m.id = s.id;
delete from deposit_review_ticket_checks where booking_id = test.id('booking:MC-3') and place_key not in ('toronto', 'burlington', 'richmond_hill');
select test.ok('a city nobody has looked up yet is not clear by waiting (7871)', not app.tickets_clear(test.id('booking:MC-3')), null);
update program_settings s set deposit_review_ticket_places = (select jsonb_agg(case when x ->> 'key' in ('toronto', 'burlington', 'richmond_hill') then x else x || '{"lookup": "number"}' end) from jsonb_array_elements(s.deposit_review_ticket_places) x);
select test.ok('a city with no search is clear when no notice has come', app.tickets_clear(test.id('booking:MC-3')), null);
select test.ok('Richmond Hill is searched by plate, so it needs its own check (REQ-1231, 7854)', test.stops($b$delete from deposit_review_ticket_checks where booking_id = test.id('booking:MC-3') and place_key = 'richmond_hill'$b$, $e$select jsonb_build_object('checks', jsonb_build_array(jsonb_build_object('k', 'tickets', 'ok', app.tickets_clear(test.id('booking:MC-3')))))$e$, 'tickets'), null);
delete from deposit_review_ticket_checks where booking_id = test.id('booking:MC-3') and place_key = 'toronto';
select test.ok('Toronto needs its own check', not app.tickets_clear(test.id('booking:MC-3')), null);
-- 7887: a run that keeps failing tells an Admin once, and the next good run closes it
select public.server_money_auto_run(100, 'canceling statement due to statement timeout');
select test.ok('one failed run raises nothing', not exists (select 1 from tasks where dedupe_key = 'money_auto_run'), null);
select public.server_money_auto_run(100, 'canceling statement due to statement timeout');
select public.server_money_auto_run(100, 'canceling statement due to statement timeout');
select test.eq('two in a row raise one To do', (select count(*)::int from tasks where dedupe_key = 'money_auto_run' and status = 'open'), 1);
select public.server_money_auto_run(100);
select test.eq('a good run closes it', (select count(*)::int from tasks where dedupe_key = 'money_auto_run' and status = 'open'), 0);
-- 7881: a person cannot release it either, and money held makes the review even with the deposit waived on the booking
do $$
declare v_kind boolean; v_review boolean;
begin
  begin
    update program_settings set deposit_review_required = true;
    v_kind := exists (select 1 from jsonb_array_elements(app.deposit_blockers(test.id('booking:MC-3'))) x where x ->> 'kind' = 'ticket_check' and x ->> 'label' like '%Toronto%');
    update bookings set status = 'returned', deposit_cents = 0 where id = test.id('booking:MC-3');
    delete from deposit_review_ticket_checks where booking_id = test.id('booking:MC-3');
    delete from deposit_review_items where booking_id = test.id('booking:MC-3');
    delete from deposit_reviews where booking_id = test.id('booking:MC-3');
    update deposits set amount_cents = amount_cents where booking_id = test.id('booking:MC-3');
    v_review := exists (select 1 from deposit_reviews where booking_id = test.id('booking:MC-3'));
    raise exception 'undo';
  exception when others then if sqlerrm <> 'undo' then raise; end if;
  end;
  perform test.ok('an unsearched city holds a release by a person', v_kind, null);
  perform test.ok('held money makes the review when the booking says no deposit', v_review, null);
end $$;
insert into deposit_review_ticket_checks (booking_id, place_key, place_name, result, checked_by) values (test.id('booking:MC-3'), 'toronto', 'Toronto', 'none_found', test.id('mc_fin'));
update money_auto set renter_item_cap_cents = 50000;
select test.ok('over the limit is held', test.failed(app.money_auto_deposit_checks(test.id('booking:MC-3'))) like '%within the limit%', null);
update money_auto set renter_item_cap_cents = 200000;
create temp table c3 as select public.server_money_auto_claim('deposit', test.id('booking:MC-3')) v;
select test.eq('claim deposit', (select (v ->> 'ok') || ':' || (v ->> 'rail') || ':' || coalesce(v ->> 'reason', '') || ':' || jsonb_array_length(coalesce(v -> 'server_actions','[]')) from c3), 'true:card_hold::1');
select test.eq('sent once', (public.server_money_auto_claim('deposit', test.id('booking:MC-3')) ->> 'ok'), 'false');
-- a card that refuses: the deposits job tries again, and nobody is told to send it another way until that ends
update payments set server_attempts = 1 where booking_id = test.id('booking:MC-3') and server_action = 'release_hold';
select public.server_money_auto_plan();
select test.eq('a refused card release stays with the job', (select status from money_auto_sends where item_id = test.id('booking:MC-3')), 'claimed');
select test.eq('and no To do sends a person after it', (select count(*)::int from tasks where dedupe_key = 'money_auto_held:deposit:' || test.id('booking:MC-3') and status = 'open' and detail like 'Failed:%the card%'), 0);
update payments set status = 'failed' where booking_id = test.id('booking:MC-3') and server_action = 'release_hold';
select public.server_money_auto_plan();
select test.eq('when the job gives up, a person gets it', (select status from money_auto_sends where item_id = test.id('booking:MC-3')), 'failed');
-- 7849: a hold release not done in three days: nobody is told to send money, and it is not cancelled
update money_auto_sends set status = 'claimed', created_at = now() - interval '4 days' where item_id = test.id('booking:MC-3');
set session_replication_role = replica;
update payments set status = 'pending', server_attempts = 0, server_attempted_at = null, created_at = now() - interval '4 days' where booking_id = test.id('booking:MC-3') and server_action = 'release_hold';
set session_replication_role = default;
select public.server_money_auto_plan();
select test.eq('a stuck hold release stays with the job', (select string_agg(distinct status::text, ',') from payments where booking_id = test.id('booking:MC-3') and server_action = 'release_hold'), 'pending');
select test.ok('and the To do says send no money', exists (select 1 from tasks where dedupe_key = 'money_auto_held:deposit:' || test.id('booking:MC-3') and status = 'open' and detail like '%send no money%'), null);
select public.server_money_auto_result((select id from money_auto_sends where item_id = test.id('booking:MC-3')), '{"status": "failed", "error": "the card refused it"}');
select test.ok('a hold release refused to the end asks for no money', exists (select 1 from tasks where dedupe_key = 'money_auto_held:deposit:' || test.id('booking:MC-3') and status = 'open' and detail like '%send no money%' and detail not like '%sending it another way%'), null);
update money_auto_sends set status = 'claimed' where item_id = test.id('booking:MC-3');
-- a deposit refund: never cancelled while asked with no answer, cancelled and held again once answered
set session_replication_role = replica;
update payments set server_action = 'refund_deposit', amount_cents = 100000, server_asked_at = now() - interval '1 hour' where booking_id = test.id('booking:MC-3') and server_action = 'release_hold';
update deposits set status = 'settled', released_cents = amount_cents where booking_id = test.id('booking:MC-3');
update money_auto_sends set rail = 'card_refund' where item_id = test.id('booking:MC-3');
set session_replication_role = default;
select public.server_money_auto_plan();
select test.eq('a refund being asked is not cancelled', (select string_agg(distinct status::text, ',') from payments where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit'), 'pending');
select test.ok('and the To do says not to send it by hand', exists (select 1 from tasks where dedupe_key = 'money_auto_held:deposit:' || test.id('booking:MC-3') and status = 'open' and detail like '%Do not send it by hand%'), null);
update booking_statements set deposit_returned_cents = 100000 where booking_id = test.id('booking:MC-3');
set session_replication_role = replica;
update payments set server_attempts = 1, server_attempted_at = server_asked_at where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit';
set session_replication_role = default;
select public.server_money_auto_plan();
select test.eq('a refused refund left three days is cancelled', (select string_agg(distinct status::text, ',') from payments where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit'), 'cancelled');
select test.eq('and the deposit is held again', (select status || ':' || released_cents from deposits where booking_id = test.id('booking:MC-3')), 'captured:0');
select test.eq('and the statement no longer says returned', (select sum(deposit_returned_cents)::int from booking_statements where booking_id = test.id('booking:MC-3')), 0);
select test.eq('and then a person has it', (select status from money_auto_sends where item_id = test.id('booking:MC-3')), 'failed');
select public.server_money_action((select id from payments where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit'));
select test.eq('a cancelled step is not marked as asked again', (select count(*)::int from payments where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit' and server_asked_at > now() - interval '5 minutes'), 0);
update payments set status = 'pending' where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit';
select public.server_money_action((select id from payments where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit'));
select test.eq('a step is marked before the processor is called', (select count(*)::int from payments where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit' and server_asked_at > now() - interval '5 minutes'), 1);
update payments set status = 'cancelled' where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit';

-- 7852: a timeout is not an answer; a clear refusal is; a refund confirmed late is shown as returned again
set session_replication_role = replica;
update payments set status = 'pending', server_attempts = 0, server_put_back = false, server_unclear = false, server_asked_at = null, server_attempted_at = null, created_at = now() - interval '4 days'
 where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit';
update deposits set status = 'settled', released_cents = amount_cents where booking_id = test.id('booking:MC-3');
update booking_statements set deposit_returned_cents = 100000 where booking_id = test.id('booking:MC-3');
set session_replication_role = default;
select public.server_money_action_finish((select id from payments where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit'), '{"ok": false, "error": "timed out"}');
update money_auto_sends set status = 'claimed' where item_id = test.id('booking:MC-3');
set session_replication_role = replica;
update payments set server_asked_at = now() - interval '1 hour', server_attempted_at = now() - interval '1 hour' where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit';
set session_replication_role = default;
select public.server_money_auto_plan();
select test.eq('a refund that timed out is never cancelled', (select string_agg(distinct status::text, ',') from payments where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit'), 'pending');
set session_replication_role = replica;
update payments set server_unclear = false, server_attempts = 4 where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit';
set session_replication_role = default;
select public.server_money_action_finish((select id from payments where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit'), '{"ok": false, "refused": true, "error": "refused"}');
select test.eq('after five refusals the deposit and statement are held again', (select d.status || ':' || d.released_cents || ':' || (select sum(deposit_returned_cents) from booking_statements where booking_id = d.booking_id) from deposits d where d.booking_id = test.id('booking:MC-3')), 'captured:0:0');
update payments set status = 'succeeded' where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit';
select test.eq('confirmed late: returned again', (select d.status || ':' || d.released_cents || ':' || (select sum(deposit_returned_cents) from booking_statements where booking_id = d.booking_id) from deposits d where d.booking_id = test.id('booking:MC-3')), 'settled:100000:100000');
select test.eq('and a person is told to check', (select count(*)::int from tasks where booking_id = test.id('booking:MC-3') and dedupe_key like 'deposit_refund_late:%'), 1);
set session_replication_role = replica;
update payments set status = 'cancelled' where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit';
update deposits set status = 'captured', released_cents = 0 where booking_id = test.id('booking:MC-3');
set session_replication_role = default;
-- an approver who has left does not block a late confirmation; an unanswered try stays unclear; a failure the processor reports puts it back
set session_replication_role = replica;
update payments set server_put_back = true, server_unclear = false where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit';
update deposits set release_approved_by = null where booking_id = test.id('booking:MC-3');
set session_replication_role = default;
update payments set status = 'succeeded' where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit';
select test.eq('late success with no active approver is still recorded', (select status || ':' || released_cents from deposits where booking_id = test.id('booking:MC-3')), 'settled:100000');
set session_replication_role = replica;
update payments set kind = 'refund', status = 'pending', server_put_back = false, server_unclear = false, server_asked_at = now() - interval '1 hour', server_attempted_at = null where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit';
set session_replication_role = default;
select public.server_money_action((select id from payments where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit'));
select test.eq('a try with no answer stays unclear', (select count(*)::int from payments where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit' and server_unclear), 1);
select public.server_airwallex_refund_event(jsonb_build_object('refund_id', 'rfd_mc3', 'status', 'failed', 'site_refund_id', (select id::text from payments where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit')));
select test.eq('a failure the processor reports first holds the deposit again', (select status || ':' || released_cents from deposits where booking_id = test.id('booking:MC-3')), 'captured:0');
select test.ok('a failed card refund is for a person, never taken again', test.failed(app.money_auto_deposit_checks(test.id('booking:MC-3'))) like '%a person finishes%', test.failed(app.money_auto_deposit_checks(test.id('booking:MC-3'))));
-- marked failed after no answer, still shown as returned: the processor's "failed" holds it again
set session_replication_role = replica;
update deposits set released_cents = amount_cents - applied_cents, status = 'settled' where booking_id = test.id('booking:MC-3');
update payments set status = 'failed', server_put_back = false where booking_id = test.id('booking:MC-3') and server_action = 'refund_deposit';
set session_replication_role = default;
select public.server_airwallex_refund_event(jsonb_build_object('refund_id', 'rfd_mc3', 'status', 'failed'));
select test.eq('a late failure report on a failed refund holds the deposit', (select status || ':' || released_cents from deposits where booking_id = test.id('booking:MC-3')), 'captured:0');

-- deposit by e-Transfer
select test.mk_booking('MC-4', 'MCD', 'mc_depb', '2026-11-05 10:00', '2026-11-08 10:00', 'returned');
delete from booking_line_items where booking_id = test.id('booking:MC-4');
select test.mkpay('p4', 'MC-4', 'e_transfer', 100000, 'succeeded', 'deposit');
insert into etransfer_receipts (source, ref, sender_name, amount_cents, verified, status, booking_id, recorded_payment_ids)
values ('bank_email', 'mc-ref-4', 'Mc Depb', 100000, true, 'recorded', test.id('booking:MC-4'), array[test.id('pay:p4')]);
insert into deposits (booking_id, amount_cents, method, paid_method, status, taken_at) values (test.id('booking:MC-4'), 100000, 'offline', 'e_transfer', 'held', now() - interval '40 days');
insert into condition_reports (id, vehicle_id, booking_id, kind, performed_by_role, odometer_km, fuel_pct) values (test.id('cr4'), test.id('vehicle:MCD'), test.id('booking:MC-4'), 'return', 'staff', 100, 50);
insert into condition_report_photos (condition_report_id, seq, shot, storage_path) values (test.id('cr4'), 1, 'rear', 'x/4.jpg');
insert into deposit_reviews (booking_id, vehicle_id, places) values (test.id('booking:MC-4'), test.id('vehicle:MCD'), '[{"key":"toronto","name":"Toronto","url":"https://x.test"}]')
on conflict (booking_id) do update set places = excluded.places;
insert into deposit_review_ticket_checks (booking_id, place_key, place_name, result, checked_by) values (test.id('booking:MC-4'), 'toronto', 'Toronto', 'none_found', test.id('mc_fin'));
insert into deposit_review_ticket_checks (booking_id, place_key, place_name, result, checked_by) select test.id('booking:MC-4'), pl ->> 'key', pl ->> 'name', 'none_found', test.id('mc_fin') from jsonb_array_elements((app.settings()).deposit_review_ticket_places) pl on conflict (booking_id, place_key) do nothing;
update deposits set status = 'captured' where booking_id = test.id('booking:MC-4');
update bookings set notes = 'Deposit: do not send again' where id = test.id('booking:MC-4');
select test.ok('a note about the deposit holds it', test.failed(app.money_auto_deposit_checks(test.id('booking:MC-4'))) like '%written on the booking%', null);
update bookings set notes = null where id = test.id('booking:MC-4');
update money_auto set on_since = now() - interval '60 days';
select test.mc_statement('MC-4');
insert into deposit_review_items (booking_id, item, fleet_result) values (test.id('booking:MC-4'), 'damage', 'ok') on conflict (booking_id, item) do update set fleet_result = 'ok';
select test.eq('interac deposit passes', test.failed(app.money_auto_deposit_checks(test.id('booking:MC-4'))), 'none');
select test.mkpay('p4c', 'MC-4', 'card', 1000, 'succeeded', 'deposit');
select test.ok('a card payment on the deposit stops an e-Transfer back', test.failed(app.money_auto_deposit_checks(test.id('booking:MC-4'))) like '%goes back the way it was paid%', test.failed(app.money_auto_deposit_checks(test.id('booking:MC-4'))));
update payments set status = 'failed' where id = test.id('pay:p4c');
create temp table c4 as select public.server_money_auto_claim('deposit', test.id('booking:MC-4')) v;
select test.eq('claim interac deposit', (select (v ->> 'ok') || ':' || (v ->> 'rail') || ':' || coalesce(v ->> 'reason', '') from c4), 'true:interac:');
select test.throws('nobody records a deposit back by hand while it is being sent', $$select app.deposit_return_offline(test.id('mc_admin'), jsonb_build_object('payment', (select payment_id from money_auto_sends where kind = 'deposit' and item_id = test.id('booking:MC-4')), 'reference', 'BY-HAND-1'))$$, 'do not send or record');
select public.server_money_auto_result((select (v ->> 'send_id')::uuid from c4), '{"status": "done", "transfer_id": "tr_4abc"}');
select test.eq('deposit returned', (select status::text || ':' || released_cents from deposits where booking_id = test.id('booking:MC-4')), 'settled:100000');
select test.eq('pending to do closed', (select count(*)::int from tasks where related_table = 'payments' and status = 'open' and booking_id = test.id('booking:MC-4')), 0);

-- view and switch off
select test.ok('view', jsonb_array_length(public.server_money_auto_view(test.id('mc_admin')) -> 'items') >= 3, null);
select public.server_money_auto_set(test.id('mc_admin'), 'aal1', 'off');
select test.eq('off: nothing planned', jsonb_array_length(public.server_money_auto_plan() -> 'items'), 0);
select test.throws('log is append only', $$delete from money_auto_log$$, 'never changed');
-- payout: a staff pay line
update program_settings set payouts_airwallex_on = true where id is not null;
select test.mk_user('mc_staff', 'field');
select public.server_money_auto_set(test.id('mc_admin'), 'aal2', 'on');
update money_auto set on_since = now() - interval '1 day';
set session_replication_role = replica;
insert into field_pay_runs (id, period_start, period_end, status, approved_by, approved_at) values (test.id('mc_run'), date '2026-12-01', date '2026-12-14', 'approved', test.id('mc_admin'), now());
insert into field_pay_lines (id, run_id, staff_id, rate_cents, gross_cents, wage_cents, deductions_cents, net_cents, statement_number) values (test.id('mc_line'), test.id('mc_run'), test.id('mc_staff'), 2000, 70000, 70000, 6000, 64000, 'PS-MC-1');
set session_replication_role = default;
insert into staff_payout_accounts (user_id, method, account_holder, institution_no, transit_no, account_no, account_last4, is_current, verified_at, verified_by)
values (test.id('mc_staff'), 'bank_transfer', 'Mc Staff', '003', '54321', 'v1.cccc.dddd', '5678', true, now(), test.id('mc_admin'));
select public.door(test.id('mc_admin'), 'aal2', 'admin_do', 'payouts_build', '{}');
create temp table mp as select id, status, scheduled_for from payouts where field_pay_line_id = test.id('mc_line');
select test.eq('payout built', (select status from mp), 'pending_approval');
update payouts set scheduled_for = app.today() where id = (select id from mp);
select test.eq('payout passes', test.failed(app.money_auto_payout_checks((select id from mp))), 'none');
select test.ok('payout: waiting stops it', test.stops($b$update payouts set awx_transfer_id = 'tr_x' where id = (select id from mp)$b$, $e$select app.money_auto_payout_checks((select id from mp))$e$, 'waiting'), null);
select test.ok('payout: one_admin stops it', test.stops($b$update payouts set requires_both_principals = true where id = (select id from mp)$b$, $e$select app.money_auto_payout_checks((select id from mp))$e$, 'one_admin'), null);
select test.ok('payout: recent stops it', test.stops($b$update payouts set created_at = now() - interval '46 days' where id = (select id from mp)$b$, $e$select app.money_auto_payout_checks((select id from mp))$e$, 'recent'), null);
select test.ok('payout: sources stops it', test.stops($b$update payouts set amount_cents = amount_cents + 1 where id = (select id from mp)$b$, $e$select app.money_auto_payout_checks((select id from mp))$e$, 'sources'), null);
select test.ok('payout: bank stops it', test.stops($b$delete from staff_payout_accounts where user_id = test.id('mc_staff')$b$, $e$select app.money_auto_payout_checks((select id from mp))$e$, 'bank'), null);
select test.ok('payout: due stops it', test.stops($b$update payouts set scheduled_for = app.today() + 1 where id = (select id from mp)$b$, $e$select app.money_auto_payout_checks((select id from mp))$e$, 'due'), null);
select test.ok('payout: pay_line stops it', test.stops($b$update field_pay_lines set net_cents = 1 where id = test.id('mc_line')$b$, $e$select app.money_auto_payout_checks((select id from mp))$e$, 'pay_line'), null);
select test.ok('payout: one waiting at switch-on stays with a person', test.stops($b$update money_auto set on_since = now() + interval '1 minute'$b$, $e$select app.money_auto_payout_checks((select id from mp))$e$, 'new_since_on'), null);
select test.ok('payout: an account nobody verified is not paid', test.stops($b$update staff_payout_accounts set verified_at = null where user_id = test.id('mc_staff')$b$, $e$select app.money_auto_payout_checks((select id from mp))$e$, 'bank_verified'), null);
select test.ok('payout: an account no person verified is not paid', test.stops($b$update staff_payout_accounts set verified_by = null where user_id = test.id('mc_staff')$b$, $e$select app.money_auto_payout_checks((select id from mp))$e$, 'bank_verified'), null);
select test.ok('payout: an account newer than the payout is not paid', test.stops($b$update staff_payout_accounts set created_at = now() + interval '1 day' where user_id = test.id('mc_staff')$b$, $e$select app.money_auto_payout_checks((select id from mp))$e$, 'bank_older'), null);
select test.ok('payout: an allowance does not lift the day limit', test.stops($b$insert into money_auto_allow (kind, item_id, amount_cents, allowed_by, reason) values ('payout', (select id from mp), 99999999, test.id('mc_admin'), 'checked by hand today'); update money_auto set payout_day_cap_cents = 1000$b$, $e$select app.money_auto_payout_checks((select id from mp))$e$, 'day_limit'), null);
select test.ok('payout: payee stops it', test.stops($b$update payouts set staff_user_id = test.id('mc_admin2') where id = (select id from mp)$b$, $e$select app.money_auto_payout_checks((select id from mp))$e$, 'payee'), null);
select test.ok('payout: not_twice stops it', test.stops($b$insert into payouts select (jsonb_populate_record(null::payouts, to_jsonb(q) || jsonb_build_object('id', gen_random_uuid(), 'status', 'draft', 'awx_request_id', gen_random_uuid()::text))).* from payouts q where q.id = (select id from mp)$b$, $e$select app.money_auto_payout_checks((select id from mp))$e$, 'not_twice'), null);
select test.ok('payout: owner_ready stops it', test.stops($b$update payouts set payee_type = 'owner', kind = 'other', owner_id = (select id from owners limit 1), staff_user_id = null, field_pay_line_id = null where id = (select id from mp)$b$, $e$select app.money_auto_payout_checks((select id from mp))$e$, 'owner_ready'), null);
update money_auto set payout_item_cap_cents = 1000;
select test.ok('payout over the limit', test.failed(app.money_auto_payout_checks((select id from mp))) like '%within the limit%', null);
select test.eq('claim refuses over the limit', (public.server_money_auto_claim('payout', (select id from mp)) ->> 'ok'), 'false');
update money_auto set payout_item_cap_cents = 1000000;
select test.eq('claim payout', (public.server_money_auto_claim('payout', (select id from mp)) ->> 'ok'), 'true');
select test.eq('approved', (select status from payouts where id = (select id from mp)), 'approved');
update money_auto set payout_item_cap_cents = 1000;
select public.server_money_auto_plan();
select test.eq('an approved payout over the limit is named on a To do', (select count(*)::int from tasks where dedupe_key = 'money_auto_held:payout:' || (select id from mp) and status = 'open'), 1);
update tasks set status = 'done', completed_at = now(), completion_note = 'seen' where dedupe_key = 'money_auto_held:payout:' || (select id from mp);
select public.server_money_auto_plan();
select test.eq('a To do a person closed is not raised again', (select count(*)::int from tasks where dedupe_key = 'money_auto_held:payout:' || (select id from mp) and status = 'open'), 0);
update tasks set status = 'open', completion_note = null where dedupe_key = 'money_auto_held:payout:' || (select id from mp);
select test.ok('it closes when the payout goes', test.stops($b$set local session_replication_role = origin; update payouts set status = 'cancelled' where id = (select id from mp)$b$, $e$select jsonb_build_object('checks', jsonb_build_array(jsonb_build_object('k', 'open', 'ok', exists (select 1 from tasks where dedupe_key = 'money_auto_held:payout:' || (select id from mp) and status = 'open'))))$e$, 'open'), null);
update money_auto set payout_item_cap_cents = 1000000;
update money_auto set payout_day_cap_cents = 1000;
select test.eq('the payouts job keeps the day limit', (public.server_payout_claim((select id from mp)) ->> 'ok'), 'false');
update money_auto set payout_day_cap_cents = 2500000;
select test.eq('within the limits it is claimed', (public.server_payout_claim((select id from mp)) ->> 'ok'), 'true');
update payouts set awx_claimed_at = null where id = (select id from mp);
select test.ok('a payout asked and not answered still counts for the day', app.money_auto_limits('payout', gen_random_uuid(), 1) -> 1 ->> 'label' like '%(' || app.fmt_money((select amount_cents from payouts where id = (select id from mp))) || ' sent%', app.money_auto_limits('payout', gen_random_uuid(), 1) -> 1 ->> 'label');
select test.eq('jobs due knows the switch', (app.server_jobs_due() ? 'money')::text, (extract(minute from now())::int % 15 < 5)::text);

-- 7847: a statement brought forward names the statement that carries it
select test.mk_owner('mc_bf');
insert into owner_statements (id, owner_id, statement_month, period_starts_on, period_ends_on, payout_date, status, payout_cents, statement_number)
values (test.id('st:old'), test.id('owner:mc_bf'), '2026-10-01', '2026-10-08', '2026-11-07', '2026-11-10', 'draft', 5000, 'ST-TBF1'),
       (test.id('st:new'), test.id('owner:mc_bf'), '2026-11-01', '2026-11-08', '2026-12-07', '2026-12-10', 'draft', 5000, 'ST-TBF2');
insert into payouts (owner_id, owner_statement_id, merged_into_statement_id, payee_type, kind, amount_cents, status, method, scheduled_for)
values (test.id('owner:mc_bf'), test.id('st:old'), test.id('st:new'), 'owner', 'owner_statement', 5000, 'merged', 'bank_transfer', '2026-11-10');
select test.eq('a moved statement says where it went', app.api_row_pre6560('list_owner_statements', test.id('st:old')) ->> 'brought_forward_to', 'ST-TBF2');
select test.eq('the other one says nothing', app.api_row_pre6560('list_owner_statements', test.id('st:new')) ->> 'brought_forward_to', null);
-- switched off after the checklist approved a payout: it does not go
select public.server_money_auto_set(test.id('mc_admin'), 'aal1', 'off');
insert into payouts (id, owner_id, payee_type, kind, amount_cents, status, method, scheduled_for)
values (test.id('po:off'), test.id('owner:mc_bf'), 'owner', 'owner_statement', 100, 'draft', 'bank_transfer', '2026-11-10');
insert into money_auto_log (mode, kind, item_id, amount_cents, rail, passed, outcome, checks) values ('on', 'payout', test.id('po:off'), 100, 'payout', true, 'approved', '[]');
select test.ok('switched off, a checklist approval does not send', (public.server_payout_claim(test.id('po:off')) ->> 'reason') like '%switched off%', null);
select public.server_money_auto_set(test.id('mc_admin'), 'aal2', 'on');
update money_auto set on_since = now() + interval '1 minute';
select test.ok('nor does it after the switch is turned on again', (public.server_payout_claim(test.id('po:off')) ->> 'reason') like '%switched off since%', null);
select test.ok('and the payouts job is not offered it', not (app.server_payouts_due() -> 'send') ? test.id('po:off')::text, null);
select public.server_money_auto_set(test.id('mc_admin'), 'aal1', 'off');
-- an e-Transfer that comes back after it was recorded is heard once; an allowance is for that amount only
insert into money_auto_sends (id, kind, item_id, booking_id, amount_cents, rail, status)
values (test.id('mas:back'), 'refund', test.id('refund:bf-back'), test.id('booking:MC-1'), 100, 'interac', 'done');
select test.eq('a transfer that came back is taken', public.server_money_auto_result(test.id('mas:back'), '{"status":"failed"}') ->> 'ok', 'true');
select test.eq('and only once', public.server_money_auto_result(test.id('mas:back'), '{"status":"failed"}') ->> 'ok', 'false');
-- 7849: an account an owner typed in is asked of an Admin until a person confirms it
insert into owner_payout_accounts (owner_id, method, account_holder, institution_no, transit_no, account_no, account_last4, is_current, verified_at)
values (test.id('owner:mc_bf'), 'bank_transfer', 'Mc Bf', '003', '54321', 'v1.cccc.eeee', '9999', true, now());
select test.eq('an account nobody confirmed is named to the Admin', public.server_money_auto_unconfirmed(test.id('mc_admin'), test.id('owner:mc_bf')) ->> 'last4', '9999');
select app.verify_payout_account((public.server_money_auto_unconfirmed(test.id('mc_admin'), test.id('owner:mc_bf')) ->> 'id')::uuid, test.id('mc_admin'), 'a call');
select test.ok('and no longer once confirmed', public.server_money_auto_unconfirmed(test.id('mc_admin'), test.id('owner:mc_bf')) is null, null);
insert into owner_payout_accounts (owner_id, method, account_holder, institution_no, transit_no, account_no, account_last4, is_current, verified_at, created_at)
values (test.id('owner:mc_bf'), 'bank_transfer', 'Mc Bf', '003', '54321', 'v1.dddd.eeee', '1111', false, now(), now() - interval '2 days');
do $$ begin
  perform app.verify_payout_account((select id from owner_payout_accounts where account_last4 = '1111'), test.id('mc_admin'), 'a call');
  perform test.ok('a replaced account cannot be confirmed', false, 'it was');
exception when others then
  perform test.ok('a replaced account cannot be confirmed', sqlerrm like '%saved another account%', sqlerrm);
end $$;
select test.eq('and payouts stay on the new one', (select account_last4 from owner_payout_accounts where owner_id = test.id('owner:mc_bf') and is_current), '9999');

-- ================================================================ REQ-1539 (7963): the Finance agent asks for what is owed
select test.mk_user('mf_agent', 'admin');
select test.mk_user('mf_cs', 'admin');
select test.mk_user('mf_sales', 'admin');
update agent_roles set user_id = test.id('mf_agent'), enabled = true where role = 'finance';
update agent_roles set user_id = test.id('mf_cs'), enabled = true where role = 'cs';
update agent_roles set user_id = test.id('mf_sales'), enabled = true where role = 'sales';
select test.mk_renter(n) from unnest(array['mf_o1', 'mf_o2', 'mf_o3', 'mf_o4', 'mf_o5', 'mf_o6', 'mf_o7', 'mf_o8']) n;
update renters set mobile = '+1416555' || (1300 + substr(email, 5, 1)::integer) where email ~ '^mf_o[0-9]';
-- nothing paid: the rental is owed in full
create function test.mf_open(p_n text, p_r text, p_status booking_status) returns void language plpgsql as $$
begin
  perform test.mk_booking(p_n, 'car_' || p_r, p_r, '2031-06-02 10:00', '2031-06-05 10:00', p_status);
  update payments set status = 'failed' where booking_id = test.id('booking:' || p_n);
  update booking_line_items set payment_id = null where booking_id = test.id('booking:' || p_n);
end $$;
select test.mk_vehicle('car_mf_o' || i, 'mf_owner') from generate_series(1, 8) i;
select test.mf_open('MF-O1', 'mf_o1', 'on_rent'), test.mf_open('MF-O2', 'mf_o2', 'confirmed'), test.mf_open('MF-O3', 'mf_o3', 'returned'), test.mf_open('MF-O4', 'mf_o4', 'returned'),
       test.mf_open('MF-O5', 'mf_o5', 'returned'), test.mf_open('MF-O6', 'mf_o6', 'returned'), test.mf_open('MF-O7', 'mf_o7', 'closed'), test.mf_open('MF-O8', 'mf_o8', 'returned');
update bookings set notes = 'Do not chase: the owner dropped it' where booking_number = 'MF-O3';
update bookings set notes = 'ONLY A PERSON WRITES TO THIS RENTER' where booking_number = 'MF-O4';
update bookings set insurer_claim_number = 'C-1' where booking_number = 'MF-O5';
set session_replication_role = replica;
insert into etransfer_reports (booking_id, amount_cents, covers, status, reported_by, proof_document_id) values (test.id('booking:MF-O6'), 1000, 'rental', 'open', test.id('mf_cs'), gen_random_uuid());
insert into deposits (booking_id, amount_cents, status, method, captured_cents) values (test.id('booking:MF-O8'), 30000, 'captured', 'card_hold', 30000);
set session_replication_role = origin;
create function test.mf_row1(p timestamptz) returns text language sql as $$ select r.state || ':' || r.asks || ':' || r.via from app.collect_rows(p) r where r.refs = 'MF-O1' $$;
create function test.mf_rows(p timestamptz) returns text language sql as $$ select coalesce(string_agg(r.refs || ':' || r.state || ':' || r.asks || ':' || r.via, ' ' order by r.refs), 'nobody') from app.collect_rows(p) r where r.refs like 'MF-O%' $$;
select test.eq('REQ-1539: asked are a renter with the car, one whose pickup nobody recorded; not a note, a person''s renter, an insurer''s, one who says they paid, a closed rental, one with a deposit to settle',
  test.mf_rows('2031-06-04 12:00 America/Toronto'), 'MF-O1:due:0:sms MF-O2:due:0:sms');
select test.eq('REQ-1539: the amount is the one sum of REQ-1517, and before the pickup nothing is due',
  (select (sum(o.rental_cents) = sum(app.booking_amount_owed(o.booking_id))) || ':' || (select count(*) from app.collect_owed('2031-06-01 12:00 America/Toronto') c where c.booking_number like 'MF-O%')
     from app.collect_owed('2031-06-04 12:00 America/Toronto') o where o.booking_number in ('MF-O1', 'MF-O2')), 'true:0');
select test.eq('REQ-1539: why the others are not asked',
  (select string_agg(o.booking_number || '=' || o.hold, ', ' order by o.booking_number) from app.collect_owed('2031-06-06 12:00 America/Toronto') o where o.booking_number like 'MF-O%' and o.hold is not null),
  'MF-O3=a note says: do not chase, MF-O4=only a person writes to this renter, MF-O6=they say they paid: being checked, MF-O8=the deposit is not settled yet');
-- the items: once a day, for Finance, in the day
select test.eq('REQ-1539: nothing at night', app.agent_collect('2031-06-04 22:00 America/Toronto'), 0);
create temp table mf_n as select app.agent_collect('2031-06-04 12:00 America/Toronto') as a, 0 as b;
update agent_escalations set created_at = '2031-06-04 12:00 America/Toronto' where source_ref like 'chase:%';
update mf_n set b = app.agent_collect('2031-06-04 12:20 America/Toronto');
select test.eq('REQ-1539: Sales'' follow-up list knows who owes from the last round', (select count(*) filter (where o.hold is null) || ':' || count(p.renter_id) from (select distinct on (renter_id) renter_id, hold from app.collect_owed('2031-06-04 12:20 America/Toronto') order by renter_id, hold nulls first) o left join app.collect_people p using (renter_id)),
  (select count(*) || ':' || count(*) from app.collect_people));
select test.eq('REQ-1539: one item a person a day, with the amount and the car in it', (select a || ':' || b from mf_n) || ':' ||
  (select count(*) from agent_escalations e where e.role = 'finance' and e.title = 'Ask for what is owed: MF-O1' and position(app.fmt_money(app.booking_amount_owed(test.id('booking:MF-O1'))) in e.detail) > 0 and e.detail like '%request 1 of 6%'), '2:0:1');
-- asked on June 4: next on June 6; their answer waits for us; a promised day is waited for; after six a person calls
update agent_escalations set status = 'done', finished_at = '2031-06-04 12:05 America/Toronto', actions = '[{"tool": "reply_message", "ok": true}]' where source_ref like 'chase:%';
create function test.mf_said(p_r text, p_dir text, p_body text, p_at timestamptz) returns void language sql as $$
  insert into messages (renter_id, channel, direction, body, sent_by, occurred_at) values (test.id('renter:' || p_r), 'portal', p_dir, p_body, case when p_dir = 'outbound' then test.id('mf_agent') end, p_at) $$;
select test.mf_said('mf_o1', 'outbound', 'Hi, $339.00 for your rental is still open. Pay here: carmacars.ca/pay/x', '2031-06-04 12:05 America/Toronto');
create temp table mf_s (n serial, got text);
insert into mf_s (got) select test.mf_row1(t::timestamptz) from unnest(array['2031-06-05 07:30 America/Toronto', '2031-06-05 12:10 America/Toronto']) t;
select test.mf_said('mf_o1', 'inbound', 'I can pay on Monday', '2031-06-06 13:00 America/Toronto');
insert into mf_s (got) select test.mf_row1('2031-06-06 14:30 America/Toronto');
insert into agent_escalations (role, source, source_ref, title, status, created_at, finished_at, outcome) values ('cs', 'inbox', 'r:' || test.id('renter:mf_o1') || '@1', 'mf answer', 'done', '2031-06-06 13:10 America/Toronto', '2031-06-06 13:15 America/Toronto', 'Thanked them. PROMISED 2031-06-09');
insert into mf_s (got) select test.mf_row1(t::timestamptz) from unnest(array['2031-06-07 12:00 America/Toronto', '2031-06-09 12:00 America/Toronto', '2031-06-10 10:30 America/Toronto']) t;
select test.eq('REQ-1539: the next request waits a day, their answer comes first, and a day they named is waited for',
  (select string_agg(got, ', ' order by n) from mf_s), 'resting:1:sms, due:1:sms, waits for our answer:0:sms, promised:0:sms, promised:0:sms, due:0:sms');
select test.mf_said('mf_o1', 'outbound', 'Your rental still has $339.00 owing, number ' || i, ('2031-06-10 12:00 America/Toronto'::timestamptz + i * interval '3 days')) from generate_series(1, 6) i;
select app.collect_watch('2031-07-02 12:00 America/Toronto');
select test.eq('REQ-1539: six without an answer: no more, and one To do for a call',
  test.mf_row1('2031-07-02 12:00 America/Toronto') || ' ' || (select count(*) || ':' || bool_and(t.detail like '%MF-O1: %asked 6 times%') from tasks t where t.task_type = 'collect_no_answer' and t.status = 'open'), 'no answer:6:sms 1:true');
-- REQ-1548: a car still out with money more than 5 days late is one To do for the owners, never a word to the renter
create function test.mf_out() returns text language sql as $$ select coalesce(string_agg(t.status || ':' || t.queue || ':' || t.title, ' ' order by t.created_at, t.status), 'none') from tasks t where t.task_type = 'collect_car_out' and t.title like 'MF-O1:%' $$;
create temp table mf_c (n serial, got text);
delete from tasks where task_type = 'collect_car_out';
do $$ declare m bigint := (select count(*) from messages) + (select count(*) from phone_outbox); s timestamptz := (select o.since from app.collect_owed('2031-07-02 12:00 America/Toronto') o where o.booking_number = 'MF-O1'); begin
  perform app.collect_cars_out(s + interval '4 days 23 hours'); insert into mf_c (got) values (test.mf_out());
  perform app.collect_cars_out(s + interval '5 days 1 hour'), app.collect_cars_out(s + interval '6 days 1 hour'); insert into mf_c (got) values (test.mf_out());
  insert into mf_c (got) select 'unrecorded ' || count(*) from tasks t where t.task_type = 'collect_car_out' and t.title like 'MF-O2:%' and t.detail like '%pickup was never recorded%';
  insert into mf_c (got) values ('sent ' || (select count(*) from messages) + (select count(*) from phone_outbox) - m);
  update tasks set status = 'done', completed_at = s + interval '6 days 2 hours', completion_note = 'They keep it' where task_type = 'collect_car_out';
  perform app.collect_cars_out(s + interval '8 days'); insert into mf_c (got) values (test.mf_out());
  perform app.collect_cars_out(s + interval '14 days'); insert into mf_c (got) values (test.mf_out());
  set local session_replication_role = replica;
  insert into booking_extensions (booking_id, seq, status, previous_return_at, new_return_at, previous_days, new_days, previous_rental_charge_cents, new_rental_charge_cents, rental_difference_cents, total_cents, requested_at, approved_at)
  select b.id, 1, 'approved', b.return_at, b.return_at + interval '1 day', 3, 4, 0, 100, 100, 100, s + interval '13 days', s + interval '13 days' from bookings b where b.booking_number = 'MF-O1';
  perform app.collect_cars_out(s + interval '14 days 1 hour'); insert into mf_c (got) values ('extended ' || (select string_agg(t.title, '') from tasks t where t.task_type = 'collect_car_out' and t.status = 'open' and t.title like 'MF-O1:%'));
  delete from booking_extensions where booking_id = test.id('booking:MF-O1');
  update bookings set notes = 'Do not chase' where booking_number = 'MF-O1'; perform app.collect_cars_out(s + interval '14 days 2 hours'); insert into mf_c (got) values ('held ' || (select count(*) from tasks t where t.task_type = 'collect_car_out' and t.status = 'open' and t.title like 'MF-O1:%'));
  update bookings set notes = null where booking_number = 'MF-O1'; perform app.collect_cars_out(s + interval '14 days 3 hours'); delete from tasks where task_type = 'collect_car_out' and status <> 'open';
  update bookings set status = 'returned' where booking_number = 'MF-O1'; set local session_replication_role = origin; perform app.collect_cars_out(s + interval '14 days'); insert into mf_c (got) values (test.mf_out());
  set local session_replication_role = replica; update bookings set status = 'on_rent' where booking_number = 'MF-O1'; set local session_replication_role = origin;
end $$;
select test.eq('REQ-1548: not at 5 days, one To do after it, nothing to the renter, a week of rest after a person closed it, an extension does not restart the count, a hold closes it, and so does the car coming back', (select string_agg(got, ' | ' order by n) from mf_c), (select replace(
  'none | open:admin:MF-O1: car still out, $ is 6 days late | unrecorded 1 | sent 0 | done:admin:MF-O1: car still out, $ is 6 days late | done:admin:MF-O1: car still out, $ is 6 days late open:admin:MF-O1: car still out, $ is 14 days late | extended MF-O1: car still out, $ is 14 days late | held 0 | done:admin:MF-O1: car still out, $ is 14 days late',
  '$', app.fmt_money(o.rental_cents)) from app.collect_owed('2031-07-02 12:00 America/Toronto') o where o.booking_number = 'MF-O1'));
-- the site's own pay link: the agent waits a day, and it counts as no request of the agent
insert into messages (renter_id, channel, direction, subject, body, occurred_at) values (test.id('renter:mf_o2'), 'portal', 'outbound', 'Payment for booking MF-O2', 'Hi, $77.97 is owed for charges after your rental. Please pay with this secure link', '2031-06-20 22:00 America/Toronto');
select test.eq('REQ-1548: the round waits a day after the site''s own pay link', (select string_agg(r.state || ':' || r.asks, ' ' order by p) from unnest(array['2031-06-21 15:25 America/Toronto', '2031-06-21 22:05 America/Toronto']::timestamptz[]) p cross join lateral app.collect_rows(p) r where r.refs = 'MF-O2'), 'resting:0 due:0');
-- one person with two accounts: what one was asked today counts for the other; a hand-back waits for the person; nothing at 8 pm
update renters set mobile = (select mobile from renters where email like 'mf_o1@%') where email like 'mf_o7@%';
set session_replication_role = replica;
update bookings set status = 'on_rent', renter_id = test.id('renter:mf_o7') where booking_number = 'MF-O7';
set session_replication_role = origin;
insert into agent_escalations (role, source, source_ref, title, status, created_at) values ('finance', 'routine', 'chase:r:' || test.id('renter:mf_o7') || '@twin', 'mf twin', 'queued', '2031-07-20 10:00 America/Toronto');
select test.eq('REQ-1539: two accounts with one phone are one person: one line, done today', (select count(*) || ':' || min(r.state) from app.collect_rows('2031-07-20 12:00 America/Toronto') r where r.refs in ('MF-O1', 'MF-O7')), '1:done today');
select app.agent_collect('2031-07-20 20:05 America/Toronto');
select test.eq('REQ-1539: what was not sent by 8 pm is not sent at night', (select status from agent_escalations where title = 'mf twin'), 'cancelled');
insert into tasks (queue, task_type, title, related_table, related_id) select 'finance', 'agent_handback', 'mf question', 'agent_escalations', e.id from agent_escalations e where e.title = 'mf twin';
select test.eq('REQ-1539: a question handed to a person stops the requests until it is closed', (select min(r.state) from app.collect_rows('2031-07-21 12:00 America/Toronto') r where r.refs in ('MF-O1', 'MF-O7')), 'a person looks at it');
update tasks set status = 'cancelled', completed_at = now() where title = 'mf question';
set session_replication_role = replica;
update bookings set status = 'closed' where booking_number = 'MF-O7';
update renters set mobile = null where email like 'mf_o7@%';
set session_replication_role = origin;
-- the pay link: only Finance and customer service, only for the person of their item, never more than is owed, nobody on hold
update bookings set pickup_at = now() - interval '10 days', return_at = now() - interval '7 days' where booking_number in ('MF-O1', 'MF-O2', 'MF-O3');
update agent_escalations set status = 'cancelled' where status = 'running';
insert into agent_escalations (role, source, source_ref, title, status, claimed_by, claimed_at) values ('finance', 'routine', 'chase:r:' || test.id('renter:mf_o1') || '@x', 'mf ask', 'running', test.id('mf_agent'), now()),
  ('sales', 'inbox', 'r:' || test.id('renter:mf_o1') || '@y', 'mf sale', 'running', test.id('mf_sales'), now()), ('cs', 'staff', null, 'Answer about MF-O3', 'running', test.id('mf_cs'), now());
insert into api_keys (user_id, name, prefix, key_hash, scopes) select test.id(u), u, 'ccak_' || u, encode(sha256(convert_to(u, 'UTF8')), 'hex'), array['admin:read', 'admin:write'] from unnest(array['mf_agent', 'mf_cs', 'mf_sales']) u;
create function test.mf_link(p_u text, p_b text, p_c bigint) returns text language sql as $$
  select coalesce(public.server_agent_guard(encode(sha256(convert_to(p_u, 'UTF8')), 'hex'), 'airwallex_payment_link', false),
                  app.api_call(encode(sha256(convert_to(p_u, 'UTF8')), 'hex'), 'airwallex_payment_link', jsonb_build_object('booking', p_b, 'amount_cents', p_c)) ->> 'error', 'link') $$;
select test.eq('REQ-1539: a link for all of it, and for the part they offer', test.mf_link('mf_agent', 'MF-O1', app.booking_amount_owed(test.id('booking:MF-O1'))) || ' ' || test.mf_link('mf_agent', 'MF-O1', 10000), 'link link');
select test.ok('REQ-1539: never a cent more than is owed', test.mf_link('mf_agent', 'MF-O1', app.booking_amount_owed(test.id('booking:MF-O1')) + 1) like 'One pay link for booking MF-O1 is from%');
select test.ok('REQ-1539: not for another renter than the one of the item', test.mf_link('mf_agent', 'MF-O2', 10000) like '%not about the renter of booking MF-O2%');
select test.ok('REQ-1539: not for somebody we do not chase', test.mf_link('mf_cs', 'MF-O3', 10000) like 'No pay link for booking MF-O3%do not chase%');
select test.ok('REQ-1539: not by the Sales agent', test.mf_link('mf_sales', 'MF-O1', 10000) like '%not allowed for an agent%');
-- what the agents read, and the one line a person
select test.eq('REQ-1539: the conversation shows what is owed; for one on hold only that nobody asks', (app.convo_owes('r:' || test.id('renter:mf_o1')) #>> '{0,rental_cents}')::bigint || ':' || (app.convo_owes('r:' || test.id('renter:mf_o3')) -> 0)::text,
  app.booking_amount_owed(test.id('booking:MF-O1')) || ':{"booking": "MF-O3", "do_not_ask": "a note says: do not chase"}');
-- REQ-1401 (8026): what the sum is made of: on the pay page and in the agent's item; a part paid shows; never lines that do not add up
create temp table mf_l (n serial, got text);
create function test.mf_sum(p_b text, p_part text, p_ask bigint default null) returns text language sql as $$
  select coalesce((select case when sum((x ->> 'cents')::bigint) filter (where x ->> 'total' is null) = max((x ->> 'cents')::bigint) filter (where x ->> 'total' = 'true') then 'adds up' else 'wrong' end || ':' || (max((x ->> 'cents')::bigint) filter (where x ->> 'total' = 'true')) || ':' || coalesce(max((x ->> 'cents')) filter (where x ->> 'label' = 'Paid already'), '0')
    from jsonb_array_elements(app.owed_lines(test.id('booking:' || p_b), p_part, p_ask)) x having count(*) > 0), 'none') $$;
do $$ declare v_owed bigint := app.booking_amount_owed(test.id('booking:MF-O1')); begin
  insert into mf_l (got) values (test.mf_sum('MF-O1', 'balance') = 'adds up:' || v_owed || ':0'), (test.mf_sum('MF-O1', 'balance', v_owed + 1) = 'none'), (test.mf_sum('MF-O5', 'balance') = 'none');
  insert into payments (id, booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at) select test.id('mf_part'), b.id, b.renter_id, 'booking_total', 'charge', 'e_transfer', 10000, 'succeeded', now() from bookings b where b.booking_number = 'MF-O1';
  insert into mf_l (got) values (test.mf_sum('MF-O1', 'balance') = 'adds up:' || v_owed - 10000 || ':-10000'),
    (app.convo_owes('r:' || test.id('renter:mf_o1')) #>> '{0,rental_made_of}' like '%; Paid already -$100.00; Still open ' || app.fmt_money(v_owed - 10000));
  insert into payment_requests (booking_id, renter_id, kind, covers, amount_cents, channel, token_sha256, expires_at, created_by) select b.id, b.renter_id, 'charge', 'balance', 5000, 'link', repeat('ab', 32), now() + interval '1 day', test.id('mf_agent') from bookings b where b.booking_number = 'MF-O1';
  insert into mf_l (got) values (public.server_payreq_facts(repeat('ab', 32)) -> 'lines' -> -2 ->> 'cents' = (v_owed - 10000)::text and public.server_payreq_facts(repeat('ab', 32)) #>> '{lines,-1,label}' = 'This payment' and public.server_payreq_facts(repeat('ab', 32)) #>> '{lines,-1,cents}' = '5000');
  delete from payment_requests where token_sha256 = repeat('ab', 32); delete from payments where id = test.id('mf_part');
end $$;
select test.eq('REQ-1401: the lines add up to what is open, not shown when more is asked or an insurer pays, a part payment shows, the agent and the pay page have them', (select string_agg(got, ' ' order by n) from mf_l), 'true true true true true true');
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
select b.id, b.renter_id, 'booking_total', 'charge', 'card', app.booking_amount_owed(b.id), 'succeeded', now() from bookings b where b.booking_number = 'MF-O1';
select app.collect_watch();
select test.eq('REQ-1539: paid: no request, no link, and the To do for the call closes', (select count(*) from app.collect_owed() o where o.booking_number = 'MF-O1') || ':' || (test.mf_link('mf_agent', 'MF-O1', 10000) like 'Nothing is due%') || ':' ||
  (select count(*) from tasks t where t.task_type = 'collect_no_answer' and t.status = 'open'), '0:true:0');
-- charges after the rental on a closed booking: asked too, without the rental part that closed with it
set session_replication_role = replica;
insert into booking_statements (id, booking_id, statement_number, kind, issued_at) values (test.id('mf_st7'), test.id('booking:MF-O7'), 'RS-MFO7', 'check_in', '2031-06-06 12:00 America/Toronto');
insert into booking_line_items (booking_id, charge_type, description, quantity, unit_amount_cents, amount_cents, hst_applies, hst_cents, revenue_class, stage, statement_id)
select test.id('booking:MF-O7'), f.code, 'Deep cleaning', 1, 20000, 20000, true, 2600, f.revenue_class, f.stage, test.id('mf_st7') from fee_types f where f.stage <> 'booking' order by f.code limit 1;
set session_replication_role = origin;
select test.eq('REQ-1539: a closed rental with a charge after it is asked for that charge alone', (select o.rental_cents || ':' || o.later_cents || ':' || o.pay_max || ':' || coalesce(o.hold, 'ask') from app.collect_owed('2031-06-08 12:00 America/Toronto') o where o.booking_number = 'MF-O7'), '0:22600:22600:ask');
select test.eq('REQ-1404: a charge after the rental by name and amount', app.owed_words(test.id('booking:MF-O7'), 'later'), 'Deep cleaning $226.00; Still open $226.00');
do $$ begin   -- a part taken from the deposit: the charge keeps its price, and the deposit is named
  set local session_replication_role = replica;
  insert into deposits (id, booking_id, amount_cents, status, method) values (test.id('mf_dep7'), test.id('booking:MF-O7'), 20000, 'captured', 'card_hold');
  insert into deposit_events (deposit_id, kind, amount_cents, line_item_id) select test.id('mf_dep7'), 'applied', 20000, l.id from booking_line_items l where l.statement_id = test.id('mf_st7');
  create temp table mf_dw as select app.owed_words(test.id('booking:MF-O7'), 'later') as w;
  delete from deposit_events where deposit_id = test.id('mf_dep7'); delete from deposits where id = test.id('mf_dep7');
end $$;
select test.eq('REQ-1404: what the deposit paid is named', (select w from mf_dw), 'Deep cleaning $226.00; Paid from your deposit -$200.00; Still open $26.00');
-- REQ-1548: a charge whose card was declined is not paid on the invoice
set session_replication_role = replica;
insert into payments (id, booking_id, renter_id, purpose, kind, method, amount_cents, status) values (test.id('mf_dec'), test.id('booking:MF-O7'), test.id('renter:mf_o7'), 'post_rental', 'charge', 'card', 22600, 'failed');
create temp table mf_inv (n serial, got text);
update booking_line_items set payment_id = test.id('mf_dec') where statement_id = test.id('mf_st7');
insert into mf_inv (got) select (select j ->> 'paid' from jsonb_array_elements(app.comms_booking_invoice('{"booking": "MF-O7"}') -> 'lines') j where j ->> 'description' = 'Deep cleaning');
update payments set status = 'succeeded' where id = test.id('mf_dec');
insert into mf_inv (got) select (select j ->> 'paid' from jsonb_array_elements(app.comms_booking_invoice('{"booking": "MF-O7"}') -> 'lines') j where j ->> 'description' = 'Deep cleaning');
update payments set status = 'failed' where id = test.id('mf_dec');
set session_replication_role = origin;
select test.eq('REQ-1548: a declined card does not make a later charge paid; a payment that went through does', (select string_agg(got, ' ' order by n) from mf_inv), 'false true');
-- rental money that we gave back is no debt until a person has looked
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at, parent_payment_id)
select b.id, b.renter_id, 'booking_total', 'refund', 'card', 5000, 'succeeded', now(), (select p.id from payments p where p.booking_id = b.id and p.kind = 'charge' and p.status = 'succeeded' limit 1) from bookings b where b.booking_number = 'MF-O1';
select app.collect_watch();
select test.eq('REQ-1539: money we gave back is not asked for again: one To do for Finance', (select o.rental_cents || ':' || o.hold from app.collect_owed() o where o.booking_number = 'MF-O1') || ':' || (select count(*) from tasks t where t.task_type = 'collect_check' and t.status = 'open' and t.detail like '%MF-O1%'), '5000:we gave money back: the total may be too high:1');

-- ================================================================ REQ-1476 (7964): cash and a switched car are written down
select test.eq('REQ-1476: a sentence that says it happened, not a question, a wish, a condition or a not', (select string_agg(case when app.says_it_happened(b, w) is null then '0' else '1' end, '' order by n) from (values
  (1, 'cash', 'Hi. I gave Jamal the cash on Friday'), (2, 'cash', 'paid $320 cash when I picked it up'), (3, 'cash', 'J''ai payé comptant hier'), (4, 'cash', 'Can I pay cash?'), (5, 'cash', 'He didn''t pay cash'), (6, 'cash', 'if paid by cash the deposit is doubled'),
  (7, 'switch', 'We swapped the car to the Jetta'), (8, 'switch', 'The car was switched on Monday'), (9, 'switch', 'Can we switch cars?'),
  (10, 'cash', 'I have not received the refund, I paid cash'), (11, 'cash', 'I paid cash yesterday, not e-transfer'), (12, 'cash', 'I paid the parking ticket in cash'), (13, 'cash', 'The renter asked whether the cash was received')) v(n, w, b)), '1110001101100');
insert into phone_threads (number, match_kind, renter_id) values ('+14165551304', 'renter', test.id('renter:mf_o4')) on conflict (number) do update set renter_id = excluded.renter_id;
insert into phone_activity (thread_id, renter_id, kind, direction, body, started_at)
select t.id, test.id('renter:mf_o4'), 'text', 'in', 'Hello. I already paid cash to the guy at the lot', '2031-06-07 10:00 America/Toronto' from phone_threads t where t.number = '+14165551304';
update bookings set notes = null where booking_number = 'MF-O4';
update deposits set status = 'released' where booking_id = test.id('booking:MF-O4') and status::text in ('held', 'captured');
select app.unrecorded_watch('2031-06-07 11:00 America/Toronto'), app.unrecorded_watch('2031-06-07 12:00 America/Toronto');
select test.eq('REQ-1476: cash that was said and not recorded is one To do for Finance, once',
  (select string_agg(t.queue || ' ' || t.title, ',') from tasks t where t.task_type = 'cash_not_recorded'), 'finance MF-O4: cash was paid and is not recorded');
select test.eq('REQ-1476: nobody asks for the money meanwhile', (select o.hold from app.collect_owed('2031-06-07 12:00 America/Toronto') o where o.booking_number = 'MF-O4'), 'they say they paid cash: being checked');
select test.mk_user('mf_field', 'field');
update users set full_name = 'Zoltan Taker' where id = test.id('mf_field');
select test.throws('REQ-1476: cash taken by a name that is nobody of ours is refused', format($$select app.record_booking_payment(%L, '{"booking": "MF-O4", "covers": "rental", "method": "cash", "amount_cents": 1000, "taken_by": "Nobody Here"}')$$, test.id('mf_agent')), 'no member of staff');
select app.record_booking_payment(test.id('mf_agent'), jsonb_build_object('booking', 'MF-O4', 'covers', 'rental', 'method', 'cash', 'amount_cents', 1000, 'taken_by', 'zoltan'));
select app.record_booking_payment(test.id('mf_agent'), jsonb_build_object('booking', 'MF-O5', 'covers', 'rental', 'method', 'cash', 'amount_cents', 1000));
select test.eq('REQ-1476: the payment keeps who took it, and who recorded it when nobody else is named', (select string_agg(b.booking_number || ' ' || u.id, ',' order by b.booking_number) from manual_payments m join bookings b on b.id = m.booking_id join users u on u.id = m.taken_by where b.booking_number in ('MF-O4', 'MF-O5')),
  'MF-O4 ' || test.id('mf_field') || ',MF-O5 ' || test.id('mf_agent'));
select test.ok('REQ-1476: a tool that records cash must say who took it', (app.api_call('none', 'record_payment', '{"booking": "MF-O4", "method": "cash", "amount_cents": 1000}') ->> 'error') like 'Cash: say who took it%');
select app.unrecorded_watch('2031-06-07 13:00 America/Toronto');
select test.eq('REQ-1476: recorded: the To do closes', (select string_agg(t.status, ',') from tasks t where t.task_type = 'cash_not_recorded'), 'done');
-- a person closed it: a note is not asked about again when the booking is edited later
update bookings set notes = 'He paid cash at the lot' where booking_number = 'MF-O4';
select app.unrecorded_watch(now());
select test.eq('REQ-1476: a To do that was closed stays closed', (select count(*)::integer from tasks t where t.task_type = 'cash_not_recorded' and t.status = 'open' and t.booking_id = test.id('booking:MF-O4')), 0);
-- a note saved after it never hides words somebody wrote
insert into phone_threads (number, match_kind, renter_id) values ('+14165551302', 'renter', test.id('renter:mf_o2')) on conflict (number) do update set renter_id = excluded.renter_id;
insert into phone_activity (thread_id, renter_id, kind, direction, body, started_at) select t.id, test.id('renter:mf_o2'), 'text', 'in', 'MF-O2: I paid cash yesterday', '2031-06-20 10:00 America/Toronto' from phone_threads t where t.number = '+14165551302';
set session_replication_role = replica;
update bookings set notes = 'He paid cash at the lot', updated_at = '2031-06-20 11:00 America/Toronto' where booking_number = 'MF-O2';
set session_replication_role = origin;
select test.eq('REQ-1476: what a renter wrote wins over a note', (select string_agg(s.what || ' ' || s.in_note, ',') from app.unrecorded_said('2031-06-20 12:00 America/Toronto') s where s.booking_number = 'MF-O2'), 'cash false');
-- an e-Transfer received by somebody who left is matched as before
select test.lives('REQ-1476: only cash asks who took it', format($$select app.record_booking_payment(%L, '{"booking": "MF-O8", "covers": "rental", "method": "e_transfer", "reference": "MFO6ET", "amount_cents": 1000, "taken_by": "Nobody Here"}')$$, test.id('mf_agent')));
-- the car
insert into phone_threads (number, match_kind, renter_id) values ('+14165551301', 'renter', test.id('renter:mf_o1')) on conflict (number) do update set renter_id = excluded.renter_id;
insert into phone_activity (thread_id, renter_id, kind, direction, body, started_at)
select t.id, test.id('renter:mf_o1'), 'text', 'in', 'They switched the car yesterday and this one is fine', '2031-06-04 10:00 America/Toronto' from phone_threads t where t.number = '+14165551301';
select app.unrecorded_watch('2031-06-04 11:00 America/Toronto');
select test.eq('REQ-1476: a switch that was said and not recorded is a To do for Fleet', (select string_agg(t.queue || ':' || t.status || ':' || t.booking_id, ',') from tasks t where t.task_type = 'switch_not_recorded'), 'fleet:open:' || test.id('booking:MF-O1'));
update bookings set vehicle_id = test.id('vehicle:car_mf_o7') where booking_number = 'MF-O1';
set constraints all immediate;
set constraints all deferred;
select test.eq('REQ-1476: a car changed during a rental is written down, whatever changed it', (select string_agg(s.from_vehicle_id || '>' || s.to_vehicle_id, ',') from booking_vehicle_swaps s where s.booking_id = test.id('booking:MF-O1')), test.id('vehicle:car_mf_o1') || '>' || test.id('vehicle:car_mf_o7'));
select app.unrecorded_watch('2031-06-04 12:00 America/Toronto');
select test.eq('REQ-1476: recorded: that To do closes too', (select string_agg(t.status, ',') from tasks t where t.task_type = 'switch_not_recorded'), 'done');
-- the insurance car put right from the pickup on is a correction: no switch row, so every day goes to the owner of the car they drove
select test.mk_renter('mf_o9'), test.mk_vehicle('car_mf_o9', 'mf_owner'), test.mk_vehicle('car_mf_o9b', 'mf_owner');
select test.mf_open('MF-O9', 'mf_o9', 'on_rent');
select app.insurer_car_driven_set(test.id('mf_cs'), test.id('booking:MF-O9'), jsonb_build_object('vehicle_id', test.id('vehicle:car_mf_o9b')));
select test.eq('REQ-1476: an insurance car put right from the pickup on is no switch', (select (b.vehicle_id = test.id('vehicle:car_mf_o9b')) || ':' || (select count(*) from booking_vehicle_swaps s where s.booking_id = b.id) from bookings b where b.booking_number = 'MF-O9'), 'true:0');

-- REQ-1529 (8002): marketing goes to people only, and a planned hold is not counted as slow
insert into email_senders (pattern, name, kind) values ('mp-office.example', 'Mp Office', 'service');
select test.mk_renter('mp_worker');
update renters set email = 'mia@mp-office.example' where id = test.id('renter:mp_worker');
select test.mk_booking('MP-1', 'mf_car', 'mp_worker', '2030-04-04 10:00', '2030-04-06 10:00', 'closed');
select test.eq('REQ-1529: an office, a payment notice, a no-reply and our own mailbox are no customers; a person, and a renter at that office, are',
  (select string_agg(app.not_a_customer_mailbox(x)::text, ',' order by o) from unnest(array['desk@mp-office.example', '010d01a267c91109-a090f5c9-5756-4099-8d7a-077649c6d6b3@mail.payments.interac.ca',
    'no-reply@shop.example', 'rent@carmacars.ca', 'hg_amy@example.test', 'MIA@mp-office.example']) with ordinality u(x, o)), 'true,true,true,true,false,false');
select test.ok('REQ-1529: no campaign picks an office mailbox', not app.marketing_can_email('desk@mp-office.example'));
insert into notification_outbox (code, audience, category, to_address, payload, priority, dedupe_key, send_after) values
  ('marketing_weekly', 'renter', 'marketing', 'desk@mp-office.example', '{"mp":1}', 5, 'mp-1', now() - interval '1 minute'), ('marketing_weekly', 'renter', 'marketing', 'mp_person@example.test', '{"mp":2}', 5, 'mp-2', now());
select test.eq('REQ-1529: one written for an office is not sent, a person''s is',
  (select string_agg(status, ',' order by payload ->> 'mp') from notification_outbox where payload ? 'mp'), 'suppressed,queued');
update notification_outbox set status = 'delayed', status_reason = 'outside the marketing hours', send_after = now() + interval '10 hours' where payload ->> 'mp' = '2';
update notification_outbox set status = 'sent', sent_at = now() + interval '10 hours 2 seconds' where payload ->> 'mp' = '2';
insert into notification_outbox (code, audience, category, to_address, payload, priority, dedupe_key, send_after) values ('marketing_weekly', 'renter', 'marketing', 'mp_late@example.test', '{"mp":3}', 5, 'mp-3', now());
update notification_outbox set status = 'delayed', status_reason = 'the email provider''s daily limit', send_after = now() + interval '1 hour' where payload ->> 'mp' = '3';
-- an hour later the provider takes mail again, but the day's marketing hours are over: 10 more hours, on purpose
update notification_outbox set status = 'delayed', status_reason = 'outside the marketing hours', send_after = now() + interval '11 hours' where payload ->> 'mp' = '3';
update notification_outbox set status = 'sent', sent_at = now() + interval '11 hours' where payload ->> 'mp' = '3';
select test.eq('REQ-1529: held until the marketing hours is not slow, an hour held by the provider before that is',
  (select string_agg(round(send_ms / 1000.0)::text, ',' order by payload ->> 'mp') from notification_outbox where payload ->> 'mp' in ('2', '3')), '2,3600');
