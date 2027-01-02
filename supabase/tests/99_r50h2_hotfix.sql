-- 99: r50 hotfix2 (migrations 5110 to 5115; docs/changes/2026-11-27-r50-hotfix2.md): card payments off with e-Transfer and
-- direct deposit from Program settings, an ended booking never blocks a car, the connector's set_setting, Instant booking
-- for a complete profile (never a sample car or an owner kept off it), confirm pay later and start a rental already out,
-- and the incident card while the renter has the car. Fixtures start with "h2f"; every address is example.test.
select test.suite('99 r50 hotfix2: pay offline, ended bookings, set_setting, instant booking, pay later');
create temp table h2f_ps as select id, api_access_enabled e, api_calls_per_minute n, instant_book_repeat_enabled i, card_payments c, e_transfer_email t, cc_pay_institution_number pi, cc_pay_transit_number pt, cc_pay_account_number pa from program_settings;
update program_settings set api_access_enabled = true, api_calls_per_minute = 600, instant_book_repeat_enabled = true where id is not null;
-- as in production: cards off, and the deposit account an Admin typed in Settings (made-up numbers)
update program_settings set card_payments = false, e_transfer_email = 'rent@carmacars.ca', cc_pay_institution_number = '999', cc_pay_transit_number = '99999', cc_pay_account_number = '9999999'
 where id = (app.settings()).id;
select test.mk_user('h2f_admin', 'admin');
select test.mk_user('h2f_fin', 'va', 'finance');
select test.mk_owner('h2f');
select test.mk_owner('h2f01');
update owners set legal_name = '01 Motors', corporation_name = '01 Motors Inc.' where id = test.id('owner:h2f01');
select test.mk_vehicle('H2FA', 'h2f');
select test.mk_vehicle('H2FB', 'h2f');
select test.mk_vehicle('H2FM', 'h2f01');
select test.mk_renter('h2f_r');
select test.mk_renter('h2f_r2');
update renters set address_line1 = '1 Example Street', city = 'Toronto', postal_code = 'M5V 1A1' where id = test.id('renter:h2f_r');
create function test.h2ft(p interval) returns text language sql stable as $$ select to_char((now() + p) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') $$;

-- ---------------------------------------------------------------- 1. card payments off, e-Transfer and direct deposit (5110)
select test.eq('card payments are off from the Program setting, e-Transfer to rent@', (select (x ->> 'on') || ':' || (x ->> 'reason') || ':' || (x ->> 'e_transfer_email') from (select app.card_payments_state() x) z),
  'false:setting:rent@carmacars.ca');
select test.eq('direct deposit comes from the settings', (select (x #>> '{direct_deposit,institution}') || '/' || (x #>> '{direct_deposit,transit}') || '/' || (x #>> '{direct_deposit,account}') from (select app.card_payments_state() x) z),
  '999/99999/9999999');

-- ---------------------------------------------------------------- 2. an ended booking never blocks the car (5111)
select test.mk_booking('H2F-OLD', 'H2FB', 'h2f_r2', test.h2ft(interval '-6 days'), test.h2ft(interval '-2 days'), 'confirmed');
select test.eq('pickup never recorded, return passed: the car is free tonight', app.vehicle_is_available(test.id('vehicle:H2FB'), now() + interval '2 hours', now() + interval '2 days'), true);
select test.mk_booking('H2F-NEW', 'H2FB', 'h2f_r', test.h2ft(interval '3 hours'), test.h2ft(interval '2 days'), 'offered');
select test.eq('the new offer lists the ended booking as a note that does not hold it', (select (x ->> 'holds') || ':' || (x ->> 'blocks')
  from jsonb_array_elements(app.booking_date_conflicts(test.id('booking:H2F-NEW'))) x where x ->> 'kind' = 'presumed_out'), 'false:false');
select test.mk_booking('H2F-RET', 'H2FB', 'h2f_r2', test.h2ft(interval '4 days'), test.h2ft(interval '6 days'), 'returned');
select test.eq('a returned booking does not block its dates', app.vehicle_is_available(test.id('vehicle:H2FB'), now() + interval '4 days', now() + interval '5 days'), true);

-- ---------------------------------------------------------------- 3. set_setting through the connector (5112)
create function test.h2f_h(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;
select app.api_key_create(test.id('h2f_admin'), test.id('h2f_admin'), 'Laptop', array['admin:read', 'admin:write'], test.h2f_h('cc_live_h2f_full'), 'cc_live_h2f');
select app.api_key_create(test.id('h2f_admin'), test.id('h2f_admin'), 'Read', array['admin:read'], test.h2f_h('cc_live_h2f_read'), 'cc_live_h2r');
insert into api_keys (user_id, kind, name, prefix, key_hash, scopes, created_by)
select test.id('h2f_fin'), kind, 'Not allowed', 'cc_live_h2n', test.h2f_h('cc_live_h2f_fin'), scopes, test.id('h2f_admin') from api_keys where key_hash = test.h2f_h('cc_live_h2f_full');
create function test.h2f_api(p_key text, a jsonb) returns jsonb language sql as $$ select app.api_call(test.h2f_h(p_key), 'set_setting', a, 'test') $$;
create temp table h2f_oe as select id, offer_expiry_hours h from program_settings where id = (app.settings()).id;
update program_settings set offer_expiry_hours = 24 where id = (app.settings()).id;
select test.eq('a read key cannot change a setting', test.h2f_api('cc_live_h2f_read', '{"key": "offer_expiry_hours", "value": 30}') ->> 'status', '403');
select test.eq('a key whose person is not an Admin is refused', test.h2f_api('cc_live_h2f_fin', '{"key": "offer_expiry_hours", "value": 30}') ->> 'ok', 'false');
select test.eq('a secret key is refused', test.h2f_api('cc_live_h2f_full', '{"key": "google_drive_api_key", "value": "x"}') ->> 'status', '403');
select test.eq('a bank detail is refused', test.h2f_api('cc_live_h2f_full', '{"key": "cc_pay_account_number", "value": "1234567"}') ->> 'status', '403');
-- review: the payment settings stay screen-only for an Admin, and a refused secret or payment key is logged without its value
select test.eq('e_transfer_email, card_payments and card_provider are screen-only', (select string_agg(test.h2f_api('cc_live_h2f_full', jsonb_build_object('key', k, 'value', 'x')) ->> 'status', ',' order by k)
  from unnest(array['card_payments', 'card_provider', 'e_transfer_email']) k), '403,403,403');
select test.eq('a refused secret is logged by its key only, never the value', (select args::text from api_calls where tool = 'set_setting' and not ok and target = 'cc_pay_account_number' order by id desc limit 1), '{"key": "cc_pay_account_number"}');
-- review: an allowlist: an ordinary setting the connector does not need is refused too
select test.eq('a setting off the allowlist is refused', test.h2f_api('cc_live_h2f_full', '{"key": "api_calls_per_minute", "value": 100}') ->> 'status', '403');
select test.eq('every allowlisted key is a real Program setting', (select count(*) from unnest(app.setting_connector_keys()) k where app.setting_table(k) is distinct from 'program_settings'), 0::bigint);
select test.eq('a value the Settings page refuses is refused (not a true or false)', test.h2f_api('cc_live_h2f_full', '{"key": "instant_book_repeat_enabled", "value": "maybe"}') ->> 'ok', 'false');
create temp table h2f_pv as select test.h2f_api('cc_live_h2f_full', '{"key": "offer_expiry_hours", "value": 30}') r;
select test.eq('the preview shows before and after and changes nothing', (select (r #>> '{result,before}') || '>' || (r #>> '{result,after}') || ':' || (app.settings()).offer_expiry_hours from h2f_pv), '24>30:24');
select test.eq('a confirm with other arguments is refused', test.h2f_api('cc_live_h2f_full', jsonb_build_object('key', 'offer_expiry_hours', 'value', 31, 'confirm', true, 'preview_id', (select r #>> '{result,preview_id}' from h2f_pv))) ->> 'ok', 'false');
create temp table h2f_pv2 as select test.h2f_api('cc_live_h2f_full', '{"key": "offer_expiry_hours", "value": 30}') r;
select test.eq('the confirm changes it', (test.h2f_api('cc_live_h2f_full', jsonb_build_object('key', 'offer_expiry_hours', 'value', 30, 'confirm', true, 'preview_id', (select r #>> '{result,preview_id}' from h2f_pv2))) #>> '{result,after}') || ':' || (app.settings()).offer_expiry_hours,
  '30:30');
select test.eq('the log keeps the before and the after', (select (before ->> 'offer_expiry_hours') || '>' || (after ->> 'offer_expiry_hours') from api_calls where tool = 'set_setting' and ok order by id desc limit 1), '24>30');
select test.eq('a used preview cannot be used again', test.h2f_api('cc_live_h2f_full', jsonb_build_object('key', 'offer_expiry_hours', 'value', 30, 'confirm', true, 'preview_id', (select r #>> '{result,preview_id}' from h2f_pv2))) ->> 'ok', 'false');

-- ---------------------------------------------------------------- 4. Instant booking for a complete profile (5113)
select test.eq('a complete profile, verified licence, no rental closed: eligible, whatever the tier', app.instant_book_check(test.id('renter:h2f_r')) ->> 'eligible', 'true');
select test.eq('no home address: not eligible, and the reason says so', app.instant_book_check(test.id('renter:h2f_r2')) ->> 'reason', 'The profile is not complete (name, date of birth, home address, mobile and email)');
-- review: the owner flag is the only rule; an Admin sets it under Admin > Owners, with the reason in the audit log
select test.throws('staff cannot turn instant booking off for an owner', $$select app.door(test.id('h2f_fin'), 'aal2', 'admin_do', 'owner_instant_book_set', jsonb_build_object('owner_id', test.id('owner:h2f01'), 'off', true, 'reason', 'Partner fleet'))$$, '%Admin%');
select test.eq('an Admin turns it off for 01 Motors', app.door(test.id('h2f_admin'), 'aal2', 'admin_do', 'owner_instant_book_set', jsonb_build_object('owner_id', test.id('owner:h2f01'), 'off', 'true', 'reason', 'Partner fleet: request only')) ->> 'instant_book_off', 'true');
select test.eq('...the Admin page reads it, and the audit log has the reason', (app.door(test.id('h2f_admin'), 'aal2', 'admin_read', 'owner_instant_book', jsonb_build_object('owner_id', test.id('owner:h2f01'))) ->> 'instant_book_off')
  || ':' || (select after ->> 'reason' from audit_log where action = 'owner_instant_book_set' and entity_id = test.id('owner:h2f01')::text order by id desc limit 1), 'true:Partner fleet: request only');
select test.eq('a car of the owner: ok; of 01 Motors: no', app.vehicle_instant_ok(test.id('vehicle:H2FA')) || ':' || app.vehicle_instant_ok(test.id('vehicle:H2FM')), 'true:false');
update vehicles set is_sample = true where id = test.id('vehicle:H2FB');
select test.eq('a sample car: no', app.vehicle_instant_ok(test.id('vehicle:H2FB')), false);
update vehicles set is_sample = false where id = test.id('vehicle:H2FB');
-- REQ-1420 (7862): a car still onboarding is not ours to hand over yet, unless a renter already had it
select test.mk_vehicle('H2FO', 'h2f');
select test.eq('a new car we have: yes', app.vehicle_instant_ok(test.id('vehicle:H2FO')), true);
set session_replication_role = replica;
update vehicles set status = 'onboarding' where id in (test.id('vehicle:H2FO'), test.id('vehicle:H2FB'));
set session_replication_role = origin;
select test.eq('still onboarding: no; still onboarding but already rented out: yes', app.vehicle_instant_ok(test.id('vehicle:H2FO')) || ':' || app.vehicle_instant_ok(test.id('vehicle:H2FB')), 'false:true');
select test.mk_booking('H2F-ONB', 'H2FO', 'h2f_r', test.h2ft(interval '120 days'), test.h2ft(interval '122 days'), 'requested');
select test.eq('...and Book instantly on it stays a request', public.server_instant_book('H2F-ONB', test.id('h2f_r')) ->> 'reason', 'This car is booked by request');
set session_replication_role = replica;
update vehicles set status = 'available' where id = test.id('vehicle:H2FB');
set session_replication_role = origin;
select test.mk_booking('H2F-REQ', 'H2FM', 'h2f_r', test.h2ft(interval '5 days'), test.h2ft(interval '7 days'), 'requested');
select test.eq('Book instantly on a 01 Motors car stays a request', public.server_instant_book('H2F-REQ', test.id('h2f_r')) ->> 'reason', 'This car is booked by request');
-- every instant path reads vehicle_instant_ok: Book instantly (3900 book_choice) and the fleet and booking form reads (2430 Book now)
select test.mk_booking('H2F-RQ2', 'H2FM', 'h2f_r', test.h2ft(interval '8 days'), test.h2ft(interval '9 days'), 'requested');
select test.eq('Book instantly (book_choice) on a 01 Motors car stays a request', (public.server_book_choice('H2F-RQ2', 'instant', test.id('h2f_r')) ->> 'instant') || ':' || (select status::text from bookings where booking_number = 'H2F-RQ2'), 'false:requested');
insert into vehicle_listings (vehicle_id, slug, headline, status, home_area) values (test.id('vehicle:H2FM'), 'h2f-01-motors', 'Partner car', 'published', 'Leslieville'), (test.id('vehicle:H2FA'), 'h2f-own-car', 'Own car', 'published', 'Leslieville');
select test.eq('the booking form: the 01 Motors car is not instant, the other owner''s car is', (select string_agg(coalesce(x ->> 'instant_book', 'absent'), ':' order by x ->> 'vehicle_id' = test.id('vehicle:H2FA')::text)
  from jsonb_array_elements(app.booking_cars()) x where x ->> 'vehicle_id' in (test.id('vehicle:H2FM')::text, test.id('vehicle:H2FA')::text)), 'false:true');
select test.eq('Instant Book is a Gold perk again (6320, REQ-852: a verified complete profile is Gold)', (select enabled from reward_tier_perks where code = 'instant_book'), true);

-- ---------------------------------------------------------------- 5. confirm pay later, start a rental already out (5114)
select test.mk_booking('H2F-PAY', 'H2FA', 'h2f_r', test.h2ft(interval '1 day'), test.h2ft(interval '4 days'), 'pending_payment');
select test.throws('staff cannot confirm pay later', $$select app.door(test.id('h2f_fin'), 'aal2', 'admin_do', 'booking_pay_later', jsonb_build_object('booking', test.id('booking:H2F-PAY'), 'reason', 'No processor, pays tonight'))$$, '%Only an Admin%');
select test.throws('a reason is needed', $$select app.door(test.id('h2f_admin'), 'aal2', 'admin_do', 'booking_pay_later', jsonb_build_object('booking', test.id('booking:H2F-PAY'), 'reason', 'later'))$$, '%10 characters%');
select test.eq('an Admin confirms it pay later', app.door(test.id('h2f_admin'), 'aal2', 'admin_do', 'booking_pay_later', jsonb_build_object('booking', test.id('booking:H2F-PAY'), 'reason', 'No processor, pays tonight')) ->> 'status', 'confirmed');
select test.eq('...recorded on the booking, with a Finance To do to collect', (select (b.pay_later_reason) || ':' || (select t.queue from tasks t where t.dedupe_key = 'collect_pay_later:' || b.id) from bookings b where b.id = test.id('booking:H2F-PAY')),
  'No processor, pays tonight:finance');
select test.mk_booking('H2F-OUT', 'H2FB', 'h2f_r2', test.h2ft(interval '5 hours'), test.h2ft(interval '5 days'), 'pending_payment');
select test.throws('a pickup time in the future is refused', $$select app.door(test.id('h2f_admin'), 'aal2', 'admin_do', 'booking_start_pay_later', jsonb_build_object('booking', test.id('booking:H2F-OUT'), 'reason', 'Car went out last night', 'at', now() + interval '2 hours'))$$, '%future%');
select test.lives('an Admin records the car already out: confirmed pay later and picked up', $$select app.door(test.id('h2f_admin'), 'aal2', 'admin_do', 'booking_start_pay_later', jsonb_build_object('booking', test.id('booking:H2F-OUT'), 'reason', 'Car went out last night', 'at', now() - interval '10 hours'))$$);
select test.eq('...on rent from the real time, pay later kept', (select status::text || ':' || (handed_over_at is not null) || ':' || (pay_later_at is not null) || ':' || (handed_over_at <= now() - interval '9 hours') from bookings where id = test.id('booking:H2F-OUT')),
  'on_rent:true:true:true');
select test.lives('an Admin sets the coverage of the started booking to the renter''s own insurance (OPCF 27)',
  $$select app.door(test.id('h2f_admin'), 'aal2', 'admin_do', 'protection_change', jsonb_build_object('booking', test.id('booking:H2F-OUT'), 'to', 1, 'reason', 'Renter has OPCF 27 on his policy', 'notify', false, 'override', true, 'override_reason', 'Proof asked for by upload'))$$);
select test.eq('...the booking now asks for the policy and the OPCF 27', (select coverage_option from bookings where id = test.id('booking:H2F-OUT')), 1::smallint);
-- review: a booking already confirmed (not through pay later) gets the same lock, calendar check, pay_later_at and To do
select test.mk_vehicle('H2FC', 'h2f');
select test.mk_booking('H2F-CNF', 'H2FC', 'h2f_r2', test.h2ft(interval '-2 hours'), test.h2ft(interval '2 days'), 'confirmed');
select test.lives('a confirmed booking whose car is already out starts pay later', $$select app.door(test.id('h2f_admin'), 'aal2', 'admin_do', 'booking_start_pay_later', jsonb_build_object('booking', 'H2F-CNF', 'reason', 'Car went out before payment', 'at', now() - interval '1 hour'))$$);
select test.eq('...pay_later_at set, and the Finance To do to collect', (select (b.pay_later_at is not null) || ':' || (select t.queue from tasks t where t.dedupe_key = 'collect_pay_later:' || b.id) from bookings b where b.booking_number = 'H2F-CNF'), 'true:finance');
select test.mk_booking('H2F-CL2', 'H2FB', 'h2f_r2', test.h2ft(interval '31 days'), test.h2ft(interval '32 days'), 'offered');
-- a clash the calendar trigger would refuse today (made with triggers off, as old data can be)
select test.mk_booking('H2F-CL1', 'H2FB', 'h2f_r', test.h2ft(interval '40 days'), test.h2ft(interval '43 days'), 'confirmed');
set session_replication_role = replica;
update bookings set pickup_at = now() + interval '30 days', return_at = now() + interval '33 days' where booking_number = 'H2F-CL1';
set session_replication_role = origin;
select test.throws('a car that is not free for the dates is refused', $$select app.door(test.id('h2f_admin'), 'aal2', 'admin_do', 'booking_start_pay_later', jsonb_build_object('booking', 'H2F-CL2', 'reason', 'Car went out before payment', 'at', now()))$$, '%not available%');
select test.eq('the incident card is there while the renter has the car', app.booking_in_progress((select b from bookings b where b.id = test.id('booking:H2F-OUT'))), true);

-- ---------------------------------------------------------------- 5b. the connector's writes for it (5115)
select test.eq('the four tools are door actions', (select string_agg(app.api_action(t) ->> 'name', ',' order by t) from unnest(array['add_rental', 'change_coverage', 'confirm_pay_later', 'start_rental_pay_later']) t),
  'manual_rental_create,protection_change,booking_pay_later,booking_start_pay_later');
select test.mk_booking('H2F-PL2', 'H2FA', 'h2f_r', test.h2ft(interval '10 days'), test.h2ft(interval '12 days'), 'pending_payment');
select test.eq('confirm_pay_later through the connector: a preview that changes nothing', (select (r #>> '{result,preview}') || ':' || (select status::text from bookings where id = test.id('booking:H2F-PL2'))
  from (select app.api_call(test.h2f_h('cc_live_h2f_full'), 'confirm_pay_later', jsonb_build_object('booking', 'H2F-PL2', 'reason', 'No processor, pays by e-Transfer'), 'test') r) z), 'true:pending_payment');

-- ---------------------------------------------------------------- 6. the rules
select test.eq('the new functions are the server''s only', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app' and p.proname in ('booking_pay_later', 'booking_start_pay_later', 'pay_later_todo', 'owner_instant_book_set', 'setting_connector_keys', 'setting_screen_only', 'renter_profile_complete', 'vehicle_instant_ok', 'setting_table', 'setting_key_secret', 'api_call_pre5112')
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0::bigint);

-- ---------------------------------------------------------------- REQ-1118 (6722): Sauga City Rentals comparison terms, the 01 Motors set's twin
select test.eq('6722: both Sauga comparison terms are served and active', (select string_agg(slug, ',' order by slug) from place_terms where slug like '%sauga-city-rentals%' and is_active and served = 'yes'),
  'carmacars-vs-sauga-city-rentals,sauga-city-rentals-alternative');
select test.eq('6722: the alternative term has vehicle twins, the versus term has none (place pages only)', (select string_agg(slug, ',' order by slug) from app.vpage_terms() where slug like '%sauga-city-rentals%'), 'sauga-city-rentals-alternative');
-- ---------------------------------------------------------------- 6. a request turns into an instant booking when the profile is complete (7531, REQ-1106)
select test.mk_renter('h2f_r3');
select test.eq('the missing list names the home address, city and postal code, not the rest', (select string_agg(x ->> 'key', ',' order by n) from jsonb_array_elements(app.profile_missing(test.id('renter:h2f_r3')) -> 'items') with ordinality t(x, n) where x ->> 'done' = 'false'), 'address_line1,city,postal_code');
select test.mk_booking('H2F-RQ3', 'H2FA', 'h2f_r3', test.h2ft(interval '30 days'), test.h2ft(interval '32 days'), 'requested');
select test.eq('the profile page reads the open request', (select public.server_profile_missing((select user_id from renters where id = test.id('renter:h2f_r3'))) #>> '{requests,0,booking_number}'), 'H2F-RQ3');
select test.eq('an incomplete profile leaves the request a request', (select status::text from bookings where booking_number = 'H2F-RQ3'), 'requested');
update renters set address_line1 = '2 Example Street', city = 'Toronto', postal_code = 'M5V 1A1' where id = test.id('renter:h2f_r3');
select test.eq('the profile is complete: the request is now an offer the renter approves, flagged instant', (select status::text || ':' || instant_book from bookings where booking_number = 'H2F-RQ3'), 'offered:true');
select test.eq('...staff are alerted once and the booking shows why', (select count(*)::text from app_events where payload ->> 'rule' = 'request_turned_instant' and entity_id = test.id('booking:H2F-RQ3')) || ':' || (select count(*)::text from booking_events where booking_id = test.id('booking:H2F-RQ3') and details ->> 'request_to_instant' = 'true'), '1:1');
select test.mk_booking('H2F-RQ4', 'H2FB', 'h2f_r3', test.h2ft(interval '16 days'), test.h2ft(interval '18 days'), 'requested');
update rate_cards set daily_rate_cents = daily_rate_cents + 500 where vehicle_id = test.id('vehicle:H2FB');
select test.eq('a price that changed since the request stays a request', app.request_to_instant(test.id('booking:H2F-RQ4')) ->> 'reason', 'The price changed since the request');
update bookings set status = 'requested' where booking_number = 'H2F-RQ3';
update renters set postal_code = 'M5V 1A2' where id = test.id('renter:h2f_r3');
select test.eq('a later correction of the profile sends no second offer, and a request whose offer came back waits for a person',
  (select status::text from bookings where booking_number = 'H2F-RQ3') || ':' || (app.request_to_instant(test.id('booking:H2F-RQ3')) ->> 'reason'), 'requested:An offer was sent before');
select test.mk_booking('H2F-RQ5', 'H2FA', 'h2f_r3', test.h2ft(interval '50 days'), test.h2ft(interval '52 days'), 'requested');
update bookings set total_due_at_booking_cents = total_due_at_booking_cents + 100 where booking_number = 'H2F-RQ5';
select test.eq('a request whose total would change when it is sent waits for a person', (app.request_to_instant(test.id('booking:H2F-RQ5')) ->> 'reason') || ':' || (select status from bookings where booking_number = 'H2F-RQ5'), 'The price changed since the request:requested');

select test.ok('the text after a request keeps every point: a request, an estimate (REQ-822), then the next step for that request (REQ-1420)',
  (select body like '%not a booking%' and body like '%estimate%' and body like '%{{next_step}} {{link}}%' from sms_templates where code = 'renter_request_received'));

-- ---------------------------------------------------------------- 6a. code answers a new request with the offer (7875, REQ-1470)
create function test.h2f_new(b text, r text, d1 interval) returns void language plpgsql as $f$
begin
  perform test.mk_booking(b, 'H2FA', r, test.h2ft(d1), test.h2ft(d1 + interval '2 days'), 'requested');
  update bookings set created_at = now() - interval '2 minutes' where booking_number = b;
  insert into tasks (queue, task_type, title, booking_id) values ('cs', 'booking_request', b, test.id('booking:' || b));
end $f$;
create function test.h2f_got(b text) returns text language sql as $f$ select b1.status || ':' || b1.instant_book || ':' || (select count(*) from booking_offers o where o.booking_id = b1.id) || ':' || (select t.status from tasks t where t.booking_id = b1.id and t.task_type = 'booking_request')
  from bookings b1 where b1.booking_number = b $f$;
select test.mk_renter('h2f_r70');
select test.h2f_new('H2F-A1', 'h2f_r70', interval '70 days');
select app.job_request_offers(); select app.job_request_offers();
select test.eq('REQ-1470: a new request with an unfinished profile gets its offer from code, once, and the To do closes', test.h2f_got('H2F-A1'), 'offered:false:1:done');
select test.h2f_new('H2F-A2', 'h2f_r70', interval '80 days');
insert into tasks (queue, task_type, title, vehicle_id) values ('admin', 'offer_hold', 'h2f hold', test.id('vehicle:H2FA'));
select app.job_request_offers();
select test.eq('REQ-1470: a car on hold is offered by nobody but a person', test.h2f_got('H2F-A2'), 'requested:false:0:open');
create temp table h2f_role as select user_id from agent_roles where role = 'growth';
update agent_roles set user_id = test.id('h2f_fin') where role = 'growth';
select test.eq('REQ-1470: the car search still shows it, the chat''s list of cars to offer does not', (select string_agg((select count(*) from public.search_available(test.h2ft(interval '80 days')::timestamptz, test.h2ft(interval '82 days')::timestamptz, f) x where x.vehicle_id = test.id('vehicle:H2FA'))::text, '/' order by o)
  from (values (1, '{}'::jsonb), (2, '{"offerable": true}'::jsonb)) v(o, f)), '1/0');
select test.throws('REQ-1470: ...not by an agent', format('select app.send_offer(%L, test.id(''h2f_fin''), null, null)', test.id('booking:H2F-A2')), '%on hold%');
select test.throws('REQ-1470: ...and an agent cannot end the hold', 'update tasks set status = ''done'', completed_at = now(), completed_by = test.id(''h2f_fin'') where title = ''h2f hold''', '%a person ends the hold%');
update agent_roles set user_id = (select user_id from h2f_role) where role = 'growth';
update tasks set status = 'done', completed_at = now() where title = 'h2f hold';
update bookings set request_note = 'Can you deliver it?' where booking_number = 'H2F-A2';
select app.job_request_offers();
select test.eq('REQ-1470: a request with a question waits for an agent, who reads it', test.h2f_got('H2F-A2'), 'requested:false:0:open');
update bookings set request_note = null where booking_number = 'H2F-A2';
update bookings set source = 'phone' where booking_number = 'H2F-A2';
select app.job_request_offers();
select test.eq('REQ-1470: a request that staff typed is theirs to send', test.h2f_got('H2F-A2'), 'requested:false:0:open');
update bookings set source = 'web' where booking_number = 'H2F-A2';
update tasks set assigned_to = (select user_id from renters where id = test.id('renter:h2f_r70')) where booking_id = test.id('booking:H2F-A2');
select app.job_request_offers();
select test.eq('REQ-1470: a request somebody took is theirs', test.h2f_got('H2F-A2'), 'requested:false:0:open');
update tasks set assigned_to = null where booking_id = test.id('booking:H2F-A2');
update vehicles set rentalcover_mode = 'off' where id = test.id('vehicle:H2FA');
select app.job_request_offers();
select test.eq('REQ-1470: a car without the Protection Plan is not offered before the renter names their own coverage', test.h2f_got('H2F-A2'), 'requested:false:0:open');
update vehicles set rentalcover_mode = null where id = test.id('vehicle:H2FA');
update bookings set coverage_option = 3 where booking_number = 'H2F-A2';
update vehicles set rentalcover_mode = 'off' where id = test.id('vehicle:H2FA');
select test.throws('REQ-1470: ...nor by a person on the Protection Plan', format('select app.send_offer(%L, test.id(''h2f_admin''), null, null)', test.id('booking:H2F-A2')), '%own insurance%');
update vehicles set rentalcover_mode = null where id = test.id('vehicle:H2FA');
update bookings set coverage_option = null where booking_number = 'H2F-A2';
select app.job_request_offers();
select test.eq('REQ-1470: once the hold is closed the offer goes', test.h2f_got('H2F-A2'), 'offered:false:1:done');

-- the asked car cannot be offered: code offers another car; near dates only a car we can see (7889, REQ-1470)
create temp table h2f_s0 as select user_id, enabled from agent_roles where role = 'sales';
update agent_roles set user_id = test.id('h2f_admin') where role = 'sales';
create function test.h2f_car(b text) returns text language sql as $f$ select case b1.vehicle_id when test.id('vehicle:H2FA') then 'A' when test.id('vehicle:H2FD') then 'D' when test.id('vehicle:H2FM') then 'M' else 'other' end || ':' || b1.status from bookings b1 where b1.booking_number = b $f$;
select test.mk_vehicle('H2FD', 'h2f');
insert into vehicle_listings (vehicle_id, slug, headline, status, home_area) values (test.id('vehicle:H2FD'), 'h2f-other-car', 'Other car', 'published', 'Leslieville');
select test.mk_booking('H2F-LATE', 'H2FA', 'h2f_r2', test.h2ft(interval '-6 days'), test.h2ft(interval '3 hours'), 'confirmed');
set session_replication_role = replica;
update vehicles set status = 'available' where id in (test.id('vehicle:H2FA'), test.id('vehicle:H2FD'), test.id('vehicle:H2FM'));
update bookings set status = 'on_rent', handed_over_at = pickup_at, pickup_at = pickup_at - interval '9 hours', return_at = return_at - interval '9 hours' where booking_number = 'H2F-LATE';
set session_replication_role = origin;
select test.eq('REQ-1470: a car late coming back blocks near pickups, not a pickup in months', app.vehicle_is_available(test.id('vehicle:H2FA'), now() + interval '6 days', now() + interval '7 days') || ':' || app.vehicle_is_available(test.id('vehicle:H2FA'), now() + interval '300 days', now() + interval '302 days')
  || ':' || (app.vehicle_blocker(test.id('vehicle:H2FA'), now() + interval '300 days', now() + interval '302 days') is null), 'false:true:true');
select test.eq('REQ-1479: a free car of our own that nobody rented lately is offered', app.car_with_us(test.id('vehicle:H2FD'), now() + interval '1 day')::text, 'true');
-- ...one of our own still on rent and due back after the pickup is not
select test.mk_booking('H2F-79', 'H2FD', 'h2f_r2', test.h2ft(interval '-6 days'), test.h2ft(interval '2 days'), 'confirmed');
set session_replication_role = replica;
update bookings set status = 'on_rent', handed_over_at = pickup_at where booking_number = 'H2F-79';
set session_replication_role = origin;
select test.eq('REQ-1479: ...while it is on rent past the pickup it is not', app.car_with_us(test.id('vehicle:H2FD'), now() + interval '1 day')::text, 'false');
set session_replication_role = replica;
delete from bookings where booking_number = 'H2F-79';
set session_replication_role = origin;
-- REQ-1532 (8009): a car still onboarding that nobody rented is not ours to offer yet, however far the pickup is; one that was rented is
set session_replication_role = replica;
create temp table h2f_onb as select app.car_with_us(test.id('vehicle:H2FD'), now() + interval '20 days') as listed, null::boolean as onboarding, null::boolean as named, null::boolean as rented;
update vehicles set status = 'onboarding' where id = test.id('vehicle:H2FD');
update h2f_onb set onboarding = app.car_with_us(test.id('vehicle:H2FD'), now() + interval '20 days'),
  named = exists (select 1 from app.cars_to_offer(now() + interval '20 days', now() + interval '22 days', null, false) c where c.vehicle_id = test.id('vehicle:H2FD'));
set session_replication_role = origin;
select test.mk_booking('H2F-8009', 'H2FD', 'h2f_r2', test.h2ft(interval '-60 days'), test.h2ft(interval '-58 days'), 'closed');
set session_replication_role = replica;
update h2f_onb set rented = app.car_with_us(test.id('vehicle:H2FD'), now() + interval '20 days');
delete from bookings where booking_number = 'H2F-8009';
update vehicles set status = 'available' where id = test.id('vehicle:H2FD');
set session_replication_role = origin;
select test.eq('REQ-1532: a car in the fleet is offered for a far pickup; still onboarding and never rented it is not, nor named to an agent; once rented it is',
  (select concat_ws(':', listed, onboarding, named, rented) from h2f_onb), 't:f:f:t');
-- an agent refused a car is told the free cars with their prices, the nearest price first
select test.mk_renter('h2f_r72');
select test.h2f_new('H2F-O1', 'h2f_r72', interval '6 days');
create temp table h2f_rate as select id, daily_rate_cents d, weekend_rate_cents w from rate_cards where vehicle_id = test.id('vehicle:H2FM') and effective_to is null;
create function test.h2f_said() returns text language plpgsql as $f$ begin perform app.send_offer(test.id('booking:H2F-O1'), test.id('h2f_fin'), null, null); return 'sent'; exception when others then return sqlerrm; end $f$;
set session_replication_role = replica;
update rate_cards set daily_rate_cents = 90000, weekend_rate_cents = 90000 where id = (select id from h2f_rate);
set session_replication_role = origin;
update agent_roles set user_id = test.id('h2f_fin') where role = 'growth';
select test.eq('REQ-1479: the refusal names the free cars with prices, one of a similar price, never a far one (REQ-1483)', (select (m like '%with us for the pickup%') || ':' || (position(d in m) > 0) || ':' || (position(x in m) = 0) from (select test.h2f_said() m, (select app.fmt_money(c.total_cents) || ' in total' from bookings b, app.cars_to_offer(b.pickup_at, b.return_at) c where b.booking_number = 'H2F-O1' and c.vehicle_id = test.id('vehicle:H2FD')) d,
  (select app.fmt_money(c.total_cents) || ' in total' from bookings b, app.cars_to_offer(b.pickup_at, b.return_at) c where b.booking_number = 'H2F-O1' and c.vehicle_id = test.id('vehicle:H2FM')) x) t), 'true:true:true');
update agent_roles set user_id = (select user_id from h2f_role) where role = 'growth';
set session_replication_role = replica;
update rate_cards r set daily_rate_cents = h.d, weekend_rate_cents = h.w from h2f_rate h where r.id = h.id;
set session_replication_role = origin;
insert into partners (owner_id, business_name) select owner_id, 'H2F Partner' from vehicles where id = test.id('vehicle:H2FD');
set session_replication_role = replica;
update vehicles set supply_type = 'partner', partner_id = (select id from partners where business_name = 'H2F Partner') where id in (test.id('vehicle:H2FD'), test.id('vehicle:H2FM'));
set session_replication_role = origin;
select app.job_request_offers();
select test.eq('REQ-1470: ...a partner car nobody saw lately is not offered: the request waits as it was', test.h2f_car('H2F-O1') || ':' || test.h2f_got('H2F-O1'), 'A:requested:requested:false:0:open');
update agent_roles set user_id = test.id('h2f_fin') where role = 'growth';
select test.throws('REQ-1470: ...and an agent cannot offer a car we cannot see', format('select app.send_offer(%L, test.id(''h2f_fin''), null, null)', test.id('booking:H2F-O1')), '%with us for the pickup%hand back%');
update agent_roles set user_id = (select user_id from h2f_role) where role = 'growth';
select test.mk_booking('H2F-BACK', 'H2FD', 'h2f_r2', test.h2ft(interval '-9 days'), test.h2ft(interval '-3 days'), 'returned');
set session_replication_role = replica;
update bookings set checked_in_at = now() - interval '3 days' where booking_number = 'H2F-BACK';
set session_replication_role = origin;
select app.job_request_offers();
select test.eq('REQ-1513: ...a partner car that came back is still not the other car that code offers', test.h2f_car('H2F-O1') || ':' || test.h2f_got('H2F-O1'), 'A:requested:requested:false:0:open');
set session_replication_role = replica;
update vehicles set supply_type = 'program_owner', partner_id = null where id = test.id('vehicle:H2FD');
set session_replication_role = origin;
select app.job_request_offers(); select app.job_request_offers();
select test.eq('REQ-1470: the asked car is late: one offer goes out on the car that came back, at that car''s own price, and the To do closes', test.h2f_car('H2F-O1') || ':' || test.h2f_got('H2F-O1')
  || ':' || (select (b.daily_rate_cents = rc.daily_rate_cents) || ':' || (o.message like 'The % is not available for your dates. The %') from bookings b join booking_offers o on o.booking_id = b.id join rate_cards rc on rc.vehicle_id = b.vehicle_id and rc.effective_to is null where b.booking_number = 'H2F-O1'),
  'D:offered:offered:false:1:done:true:true');
update renters set address_line1 = '3 Example Street', city = 'Toronto', postal_code = 'M5V 1A1' where id = test.id('renter:h2f_r72');   -- a complete profile
select test.mk_booking('H2F-O2', 'H2FM', 'h2f_r72', test.h2ft(interval '90 days'), test.h2ft(interval '92 days'), 'requested');
update bookings set created_at = now() - interval '2 minutes' where booking_number = 'H2F-O2';
select test.eq('REQ-1470: the choice of car reads the renter''s age at the pickup', (select app.booking_young(id) from bookings where booking_number = 'H2F-O2')::text, ((select date_of_birth from renters where id = test.id('renter:h2f_r72')) > now() + interval '90 days' - interval '21 years')::text);
insert into tasks (queue, task_type, title, booking_id) values ('cs', 'booking_request', 'H2F-O2', test.id('booking:H2F-O2'));
-- REQ-1513 (7918): H2FM is a partner's car here. Its owner's switch is on, as it is for every new partner: the car decides, not the switch
update owners set instant_book_off = false where id = (select owner_id from vehicles where id = test.id('vehicle:H2FM'));
create temp table h2f_ro (n serial, got text);
create function test.h2f_ro(p_sql text) returns void language plpgsql as $f$ declare r text; begin execute p_sql into r; insert into h2f_ro (got) values (r); exception when others then insert into h2f_ro (got) values (sqlerrm); end $f$;
create function test.h2f_dh() returns text language sql as $f$ select c ->> 'count' from jsonb_array_elements(app.data_health(now()) -> 'checks') c where c ->> 'key' = 'instant_request_only' $f$;
select test.mk_booking('H2F-P1', 'H2FM', 'h2f_r', test.h2ft(interval '95 days'), test.h2ft(interval '97 days'), 'requested');
update bookings set created_at = now() - interval '2 minutes' where booking_number = 'H2F-P1';
select app.job_request_offers();
select test.h2f_ro(x) from unnest(array[
  $q$select app.vehicle_instant_ok(test.id('vehicle:H2FM'))::text$q$,
  $q$select public.server_instant_book('H2F-P1', test.id('h2f_r')) ->> 'instant'$q$,
  $q$select public.server_instant_book_pre5113('H2F-P1', test.id('h2f_r')) ->> 'reason'$q$,
  $q$select public.server_book_choice('H2F-P1', 'instant', test.id('h2f_r')) ->> 'instant'$q$,
  $q$select app.request_to_instant(test.id('booking:H2F-P1')) ->> 'reason'$q$,
  $q$select app.request_auto_offer(test.id('booking:H2F-P1')) ->> 'reason'$q$,
  $q$select app.request_instant_path(test.id('booking:H2F-P1')) ->> 'reason'$q$,
  $q$select b.status || ':' || b.instant_book || ':' || (select count(*) from booking_offers o where o.booking_id = b.id) from bookings b where b.booking_number = 'H2F-P1'$q$]) with ordinality u(x, o) order by o;
select test.eq('REQ-1513: a partner car with the owner''s switch on: every way to an instant booking or an offer by itself is refused, and the request stays a request', (select string_agg(got, ' ' order by n) from h2f_ro),
  'false false This car is booked by request: a person or an agent sends its offer (REQ-1513) false This car is booked by request This car is booked by request This car is booked by request requested:false:0');
select test.eq('REQ-1513: the car page says which car can be booked instantly: ours, never a partner''s', (public.car_page('h2f-own-car') ->> 'instant_book') || ':' || (public.car_page('h2f-01-motors') ->> 'instant_book'), 'true:false');
select test.throws('REQ-1513: the database refuses the instant flag on it, whoever writes it', $$update bookings set instant_book = true where booking_number = 'H2F-P1'$$, '%booked by request%');
select test.throws('REQ-1513: ...and a first offer that nobody sent', $$select app.issue_offer(test.id('booking:H2F-P1'), null, 'x', null)$$, '%booked by request%');
select test.eq('REQ-1513: the profile page is told that this request cannot turn into an instant booking', (select r ->> 'instant' from jsonb_array_elements(public.server_profile_missing(test.id('h2f_r')) -> 'requests') r where r ->> 'booking_number' = 'H2F-P1'), 'false');
update agent_roles set user_id = null where role = 'sales';   -- the Admin is a person here
select app.send_offer(test.id('booking:H2F-P1'), test.id('h2f_admin'), null, null);
update agent_roles set user_id = test.id('h2f_admin') where role = 'sales';
select app.issue_offer(test.id('booking:H2F-P1'), null, 'a promo code makes a new version', null);
select test.eq('REQ-1513: a person still sends its offer, a promo code still makes the next version, and the daily check counts neither', (select status::text || ':' || current_offer_version from bookings where booking_number = 'H2F-P1') || ':' || test.h2f_dh(), 'offered:2:0');
-- an instant booking made before the release stays as it is (none is cancelled), and the daily check names it
set session_replication_role = replica;
update bookings set instant_book = true where booking_number = 'H2F-P1';
set session_replication_role = origin;
update bookings set instant_book = true, return_place = return_place where booking_number = 'H2F-P1';
select test.eq('REQ-1513: an older instant booking on such a car is not changed, and the daily check names it', (select instant_book::text from bookings where booking_number = 'H2F-P1') || ':' || test.h2f_dh(), 'true:1');
-- an instant booking of our own car that a person moves to a partner's car
select test.mk_booking('H2F-P2', 'H2FB', 'h2f_r', test.h2ft(interval '98 days'), test.h2ft(interval '99 days'), 'requested');
create temp table h2f_own as select public.server_instant_book('H2F-P2', test.id('h2f_r')) ->> 'instant' as got;
select test.eq('REQ-1513: the same renter still books our own car instantly', (select got from h2f_own) || ':' || (select instant_book::text from bookings where booking_number = 'H2F-P2'), 'true:true');
set session_replication_role = replica;
update bookings set instant_book = false where booking_number = 'H2F-P1';
set session_replication_role = origin;
update bookings set status = 'requested' where booking_number = 'H2F-P2';
update bookings set vehicle_id = test.id('vehicle:H2FM') where booking_number = 'H2F-P2';
select test.eq('REQ-1513: ...moved to a partner car it is an ordinary booking', (select instant_book::text from bookings where booking_number = 'H2F-P2'), 'false');
-- a sample car, the same
update vehicles set is_sample = true, sample_bookable = true where id = test.id('vehicle:H2FB');
select test.mk_booking('H2F-P3', 'H2FB', 'h2f_r', test.h2ft(interval '100 days'), test.h2ft(interval '101 days'), 'requested');
select test.eq('REQ-1513: a sample car is refused by the same rule', app.vehicle_instant_ok(test.id('vehicle:H2FB')) || ':' || (public.server_instant_book_pre5113('H2F-P3', test.id('h2f_r')) ->> 'reason' like 'This car is booked by request%') || ':' || (select status::text from bookings where booking_number = 'H2F-P3'), 'false:true:requested');
select test.throws('REQ-1513: ...and by the table', $$update bookings set instant_book = true where booking_number = 'H2F-P3'$$, '%booked by request%');
set session_replication_role = replica;
delete from booking_offers where booking_id in (test.id('booking:H2F-P1'), test.id('booking:H2F-P2'));
delete from bookings where booking_number in ('H2F-P1', 'H2F-P2', 'H2F-P3');
update vehicles set is_sample = false where id = test.id('vehicle:H2FB');
update owners set instant_book_off = true where id = (select owner_id from vehicles where id = test.id('vehicle:H2FM'));
set session_replication_role = origin;
select app.job_request_offers();
select test.eq('REQ-1513: code sends no offer on a partner car with the switch off either (7889 did)', test.h2f_car('H2F-O2') || ':' || test.h2f_got('H2F-O2'), 'M:requested:requested:false:0:open');
-- REQ-1521 (7935): an agent offers a partner's car (H2FM) only after an Admin said that it is free for those dates
create temp table h2f_q_sales as select user_id, enabled from agent_roles where role = 'sales';
update agent_roles set user_id = test.id('h2f_fin'), enabled = true where role = 'sales';
create temp table h2f_t as select date_trunc('minute', now()) as t;   -- one moment for the whole part: the dates are compared between statements
create function test.h2fx(p interval) returns text language sql as $f$ select to_char((t + p) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') from h2f_t $f$;
create function test.h2fz(p interval) returns timestamptz language sql as $f$ select test.h2fx(p)::timestamp at time zone 'America/Toronto' $f$;
create function test.h2f_pq(p_days interval) returns partner_car_checks language sql as $f$ select * from partner_car_checks where pickup_at = test.h2fz(p_days) order by asked_at desc limit 1 $f$;
create function test.h2f_open(p_days interval) returns bigint language sql as $f$ select count(*) from tasks t join partner_car_checks c on c.id = t.related_id where t.task_type = 'partner_car_check' and t.queue = 'admin' and t.status = 'open' and c.pickup_at = test.h2fz(p_days) $f$;
create function test.h2f_send(p_no text, p_by text) returns text language plpgsql as $f$ begin perform app.send_offer(test.id('booking:' || p_no), test.id(p_by), null, null); return 'sent'; exception when others then return left(sqlerrm, 20); end $f$;
create function test.h2f_hold(p_key text, p_tool text, p jsonb) returns text language sql as $f$ select coalesce(left(public.server_agent_partner_hold(test.h2f_h(p_key), p_tool, p), 18), 'goes') $f$;
create function test.h2f_given(p_title text, p_detail text) returns bigint language sql as $f$ select count(*) from agent_escalations where role = 'sales' and title like p_title and detail like p_detail $f$;
create function test.h2f_say(p_by text, p_days interval, p_free boolean) returns jsonb language sql as $f$ select app.door(test.id(p_by), 'aal2', 'ops_do', 'partner_car_answer', jsonb_build_object('id', (test.h2f_pq(p_days)).id, 'free', p_free)) $f$;
-- REQ-1532: this part is about the question to the partner, so none of our own cars can be had here
set session_replication_role = replica;
create temp table h2f_own_cars as select id, status from vehicles where supply_type is distinct from 'partner';
update vehicles set status = 'out_of_service' where id in (select id from h2f_own_cars);
set session_replication_role = origin;
select test.mk_booking('H2F-Q1', 'H2FM', 'h2f_r', test.h2fx(interval '110 days'), test.h2fx(interval '112 days'), 'requested');
select test.mk_booking('H2F-Q2', 'H2FM', 'h2f_r2', test.h2fx(interval '110 days'), test.h2fx(interval '112 days'), 'requested');
select test.eq('REQ-1521: two requests for a partner''s car on the same dates ask the Admins once', test.h2f_open(interval '110 days'), 1);
select test.eq('REQ-1521: ...and alert them once', (select count(*) from app_events where payload ->> 'rule' = 'partner_car_check' and payload ->> 'task_id' is null and entity_id = (select id from tasks where related_id = (test.h2f_pq(interval '110 days')).id)), 1);
select test.eq('REQ-1521: until the answer an agent''s offer is refused by the database and by the connector, an Admin''s key is not held', test.h2f_send('H2F-Q1', 'h2f_fin') || ':' || test.h2f_hold('cc_live_h2f_fin', 'send_offer', '{"booking": "H2F-Q1"}') || ':' || test.h2f_hold('cc_live_h2f_full', 'send_offer', '{"booking": "H2F-Q1"}'), 'REQ-1521: nobody has:REQ-1521: not sent:goes');
select test.ok('REQ-1521: the agent is told what to write, never that it is a partner''s car', (select w like '%we are checking that the car is available%' and w like '%Never say partner%' and w not like '%H2F Partner%' from (select public.server_agent_partner_hold(test.h2f_h('cc_live_h2f_fin'), 'send_offer', '{"booking": "H2F-Q1"}') w) x));
select test.throws('REQ-1521: an offer by any other way is refused too', $$select app.issue_offer(test.id('booking:H2F-Q1'), test.id('h2f_fin'), 'x', null)$$, 'REQ-1521%');
select test.throws('REQ-1521: an agent does not answer', $$select test.h2f_say('h2f_fin', interval '110 days', true)$$, '%Only an Admin%');
select test.throws('REQ-1521: ...and nobody closes the To do without an answer', $$select app.complete_task((select id from tasks where related_id = (test.h2f_pq(interval '110 days')).id), test.id('h2f_admin'), 'done', true)$$, '%It''s available or It''s taken%');
select test.eq('REQ-1521: an Admin says it is free: the To do closes and the Sales agent gets both requests', (test.h2f_say('h2f_admin', interval '110 days', true) ->> 'agent_told') || ':' || test.h2f_open(interval '110 days') || ':' || test.h2f_given('H2F-Q_:%available, send the offer', '%'), '2:0:2');
select test.throws('REQ-1521: it is answered once', $$select test.h2f_say('h2f_admin', interval '110 days', false)$$, '%already answered%');
select test.eq('REQ-1521: ...and now its offer goes', test.h2f_hold('cc_live_h2f_fin', 'send_offer', '{"booking": "H2F-Q1"}') || ':' || test.h2f_send('H2F-Q1', 'h2f_fin'), 'goes:sent');
-- other dates, another car
select test.eq('REQ-1521: a yes is for those dates only', app.partner_car_confirmed(null, test.id('vehicle:H2FM'), test.h2fz(interval '110 days'), test.h2fz(interval '112 days')) || ':' || app.partner_car_confirmed(null, test.id('vehicle:H2FM'), test.h2fz(interval '110 days'), test.h2fz(interval '113 days')), 'true:false');
update bookings set pickup_at = test.h2fz(interval '120 days'), return_at = test.h2fz(interval '122 days') where booking_number = 'H2F-Q2';
select test.eq('REQ-1521: a request moved to other dates is asked again', test.h2f_open(interval '120 days') || ':' || test.h2f_send('H2F-Q2', 'h2f_fin'), '1:REQ-1521: nobody has');
select test.eq('REQ-1521: it is taken: the agent is told to offer another car, and no offer goes', (test.h2f_say('h2f_admin', interval '120 days', false) ->> 'agent_told') || ':' || test.h2f_given('H2F-Q2:%taken, offer another', '%') || ':' || test.h2f_send('H2F-Q2', 'h2f_fin'), '1:1:REQ-1521: nobody has');
-- an offer made from nothing, and a booking moved to such a car
select test.eq('REQ-1521: create_offer and a move to such a car are held and asked; our own car is not', test.h2f_hold('cc_live_h2f_fin', 'create_offer', jsonb_build_object('vehicle_id', test.id('vehicle:H2FM'), 'renter', '{"full_name": "Ann Lead"}'::jsonb, 'pickup_at', test.h2fz(interval '130 days'), 'return_at', test.h2fz(interval '131 days')))
  || ':' || test.h2f_open(interval '130 days') || ':' || (test.h2f_pq(interval '130 days')).renter_note || ':' || test.h2f_hold('cc_live_h2f_fin', 'create_offer', jsonb_build_object('vehicle_id', test.id('vehicle:H2FB'), 'pickup_at', test.h2fz(interval '130 days'), 'return_at', test.h2fz(interval '131 days')))
  || ':' || test.h2f_hold('cc_live_h2f_fin', 'send_offer', jsonb_build_object('booking', 'H2F-Q1', 'changes', jsonb_build_object('return_at', test.h2fz(interval '114 days')))), 'REQ-1521: not sent:1:Ann Lead:goes:REQ-1521: not sent');
select test.eq('REQ-1521: ...and the answer goes to the agent with the name', (test.h2f_say('h2f_admin', interval '130 days', true) ->> 'agent_told') || ':' || test.h2f_given('%', 'Ann Lead asked for%create_offer%'), '1:1');
-- a person's offer needs no answer and is one; a request that ends takes its question with it
select test.mk_booking('H2F-Q3', 'H2FM', 'h2f_r', test.h2fx(interval '140 days'), test.h2fx(interval '142 days'), 'requested');
select test.mk_booking('H2F-Q4', 'H2FM', 'h2f_r', test.h2fx(interval '150 days'), test.h2fx(interval '152 days'), 'requested');
select test.eq('REQ-1521: a person''s offer goes at once and closes the question', test.h2f_open(interval '140 days') || ':' || test.h2f_send('H2F-Q3', 'h2f_admin') || ':' || test.h2f_open(interval '140 days') || ':' || test.h2f_hold('cc_live_h2f_fin', 'revise_offer', '{"booking": "H2F-Q3"}'), '1:sent:0:goes');
update bookings set status = 'declined' where booking_number = 'H2F-Q4';
select test.eq('REQ-1521: a declined request closes its question', test.h2f_open(interval '150 days') || ':' || (select count(*) from partner_car_checks where pickup_at = test.h2fz(interval '150 days')), '0:0');
-- the partner said taken: not asked twice; other dates asked on a booking answer that booking; two people with no request both get the answer
select test.eq('REQ-1521: taken is not asked again, and the agent is told to offer another car', test.h2f_hold('cc_live_h2f_fin', 'send_offer', '{"booking": "H2F-Q2"}') || ':' || test.h2f_open(interval '120 days') || ':' || (public.server_agent_partner_hold(test.h2f_h('cc_live_h2f_fin'), 'send_offer', '{"booking": "H2F-Q2"}') like '%is taken%do not ask again%'), 'REQ-1521: not sent:0:true');
select test.eq('REQ-1521: an agent stopped on other dates gets the answer for that booking, with the dates, and never opens a second one', test.h2f_hold('cc_live_h2f_fin', 'revise_offer', jsonb_build_object('booking', 'H2F-Q1', 'changes', jsonb_build_object('pickup_at', test.h2fz(interval '160 days'), 'return_at', test.h2fz(interval '161 days'))))
  || ':' || test.h2f_open(interval '160 days') || ':' || (test.h2f_say('h2f_admin', interval '160 days', true) ->> 'agent_told') || ':' || test.h2f_given('H2F-Q1:%', '%make that change on H2F-Q1 itself%Never open a second booking%'), 'REQ-1521: not sent:1:1:1');
select test.h2f_hold('cc_live_h2f_fin', 'create_offer', jsonb_build_object('vehicle_id', test.id('vehicle:H2FM'), 'renter', jsonb_build_object('full_name', n), 'pickup_at', test.h2fz(interval '170 days'), 'return_at', test.h2fz(interval '171 days'))) from unnest(array['Lead One', 'Lead Two', 'Lead One']) n;
select test.eq('REQ-1521: two people who asked with no request are one question and one answer with both names', test.h2f_open(interval '170 days') || ':' || (test.h2f_pq(interval '170 days')).renter_note, '1:Lead One; Lead Two');
select app.partner_car_sweep(test.h2fz(interval '171 days'));
select test.eq('REQ-1521: a question whose pickup passed closes by itself', test.h2f_open(interval '170 days'), 0);
-- no offer written: a booking moved to other dates, and an offer booked for the renter
set session_replication_role = replica;
update bookings set status = 'confirmed' where booking_number = 'H2F-Q3';
set session_replication_role = origin;
create function test.h2f_move(p_by text, p_from interval, p_to interval) returns text language plpgsql as $f$ begin
  perform app.door_begin(test.id(p_by), 'aal2'); update bookings set pickup_at = test.h2fz(p_from), return_at = test.h2fz(p_to) where booking_number = 'H2F-Q3'; return 'moved'; exception when others then return left(sqlerrm, 20); end $f$;
select test.eq('REQ-1521: the database refuses an agent who moves a paid booking to dates nobody confirmed; the connector asks; less time and a person''s move go', test.h2f_move('h2f_fin', interval '180 days', interval '182 days')
  || ':' || test.h2f_hold('cc_live_h2f_fin', 'change_booking', jsonb_build_object('booking', 'H2F-Q3', 'return_at', test.h2fz(interval '145 days'))) || ':' || test.h2f_move('h2f_fin', interval '140 days 1 hour', interval '142 days') || ':' || test.h2f_move('h2f_admin', interval '140 days', interval '142 days'), 'REQ-1521: nobody has:REQ-1521: not sent:moved:moved');
select test.h2f_say('h2f_admin', interval '140 days', true);
insert into partner_car_checks (vehicle_id, pickup_at, return_at, free, answered_at) values (test.id('vehicle:H2FM'), test.h2fz(interval '110 days'), test.h2fz(interval '112 days'), false, clock_timestamp());
update agent_roles set user_id = test.id('h2f_admin') where role = 'sales';
select test.throws('REQ-1521: an offer that went out before the partner said taken is not booked by an agent', $$select app.offer_book_now(test.id('h2f_admin'), test.id('booking:H2F-Q1'), null)$$, 'REQ-1521%');
delete from partner_car_checks where vehicle_id = test.id('vehicle:H2FM') and not free and pickup_at = test.h2fz(interval '110 days');
update agent_roles set user_id = test.id('h2f_fin') where role = 'sales';
select set_config('request.jwt.claims', '', false), set_config('request.jwt.claim.sub', '', false);
-- an accepted offer nobody paid: "still free" only when somebody confirmed it
set session_replication_role = replica;
update bookings set status = 'pending_payment', rental_pay_method = 'card', offer_approved_at = now() - interval '9 days' where booking_number in ('H2F-Q1', 'H2F-Q3');
update booking_offers set status = 'approved' where booking_id in (test.id('booking:H2F-Q1'), test.id('booking:H2F-Q3'));
delete from payments where booking_id in (test.id('booking:H2F-Q1'), test.id('booking:H2F-Q3'));
set session_replication_role = origin;
insert into partner_car_checks (vehicle_id, pickup_at, return_at, free, answered_at) values (test.id('vehicle:H2FM'), test.h2fz(interval '140 days'), test.h2fz(interval '142 days'), false, now() + interval '1 minute');
select app.expire_unpaid(now() + interval '20 days');
select test.eq('REQ-1521: an unpaid booking is offered again on a confirmed car, never on one that is taken', (select string_agg(status::text, ':' order by booking_number) from bookings where booking_number in ('H2F-Q1', 'H2F-Q3')), 'offered:expired');
update agent_roles set user_id = (select user_id from h2f_q_sales), enabled = (select enabled from h2f_q_sales) where role = 'sales';
set session_replication_role = replica;
delete from booking_offers where booking_id in (select id from bookings where booking_number like 'H2F-Q_');
delete from bookings where booking_number like 'H2F-Q_';
set session_replication_role = origin;
-- REQ-1532 (7987): our own cars first; then four short lines to every partner that is turned on; one renter, one car
set session_replication_role = replica;
update vehicles v set status = o.status from h2f_own_cars o where o.id = v.id;
set session_replication_role = origin;
update agent_roles set user_id = test.id('h2f_fin'), enabled = true where role = 'sales';
create function test.h2w_lead(p_no text) returns partner_leads language sql as $f$ select * from partner_leads where test.id('booking:' || p_no) = any (booking_ids) order by created_at desc limit 1 $f$;
create function test.h2w_posts(p_no text) returns text language sql as $f$ select string_agg(p.business_name || '/' || w.kind || '/' || case when w.failed_at is not null then 'failed' when w.sent_at is not null then 'sent' else 'due' end, ' ' order by p.business_name, w.kind) from partner_wa_posts w join partners p on p.id = w.partner_id where w.lead_id = (test.h2w_lead(p_no)).id $f$;
create function test.h2w_todo(p_no text) returns bigint language sql as $f$ select count(*) from tasks t join partner_car_checks c on c.id = t.related_id where t.task_type = 'partner_car_check' and t.status = 'open' and c.lead_id = (test.h2w_lead(p_no)).id $f$;
create function test.h2w_sent(p_no text) returns void language sql as $f$ update partner_wa_posts set next_try_at = now() where lead_id = (test.h2w_lead(p_no)).id; select public.server_partner_wa_done((x ->> 'id')::uuid, true, null, 'g-' || (x ->> 'group'), 'm-' || (x ->> 'id')) from jsonb_array_elements(public.server_partner_wa_pending()) x $f$;
create function test.h2w_say(p_no text, p_partner text, p_text text, p_quoted boolean default true, p_phone text default '4165550977') returns text language sql as $f$ select public.server_partner_wa_answer((select w.id from partner_wa_posts w join partners p on p.id = w.partner_id where w.lead_id = (test.h2w_lead(p_no)).id and w.kind = 'ask' and p.business_name = p_partner), p_phone, p_text, p_quoted) ->> 'result' $f$;
set session_replication_role = replica;
insert into partners (id, owner_id, business_name, status, whatsapp_group_name) values (test.id('h2w_p2'), test.mk_owner('h2w'), 'H2W Second', 'active', 'H2W chat 2');
update partners set status = 'active', whatsapp_group_name = 'H2W chat 1' where id = (select partner_id from vehicles where id = test.id('vehicle:H2FM'));
update partners set whatsapp_ask = false;
update renters set legal_name = 'Pat Li' where id = test.id('renter:h2f_r');
update bookings set coverage_option = 3 where booking_number like 'H2F-%';
set session_replication_role = origin;
-- our own car fits: no partner is asked, no To do, the Sales agent offers ours; an agent's offer on the partner's car is held for it
select test.mk_booking('H2F-W1', 'H2FM', 'h2f_r', test.h2fx(interval '210 days'), test.h2fx(interval '212 days'), 'requested');
select test.eq('REQ-1532: a car of ours fits: it is offered and nobody is asked', (test.h2w_lead('H2F-W1')).state || ':' || ((test.h2w_lead('H2F-W1')).own_pick is not null) || ':' || (select count(*) from partner_car_checks where lead_id = (test.h2w_lead('H2F-W1')).id) || ':' || coalesce(test.h2w_posts('H2F-W1'), 'none') || ':' || test.h2f_given('H2F-W1: offer our %', '%create_offer%Toronto, with the coverage%'), 'ours:true:0:none:1');
select test.eq('REQ-1532: ...every car of ours is on the booking with its reason', (select (jsonb_array_length(details -> 'own_cars') = (select count(*) from vehicles where supply_type is distinct from 'partner' and not coalesce(is_sample, false) and retired_at is null and status not in ('exited', 'total_loss', 'declined')))::text from booking_events where booking_id = test.id('booking:H2F-W1') and details ? 'own_cars' limit 1), 'true');
select test.eq('REQ-1532: ...and the connector names it', test.h2f_hold('cc_live_h2f_fin', 'send_offer', '{"booking": "H2F-W1"}'), 'REQ-1532: not sent');
select test.eq('REQ-1532: ...no code can write to a partner while one of ours fits', app.partner_lead_send((test.h2w_lead('H2F-W1')).id) || ':' || coalesce(test.h2w_posts('H2F-W1'), 'none'), 'false:none');
-- REQ-1529: the offer for ours changes the request itself. They refuse it: the partner is asked from the same booking, for the car and days
-- they asked for, and a move back to ours ends that question
select test.mk_booking('H2F-WR', 'H2FM', 'h2f_r', test.h2fx(interval '260 days'), test.h2fx(interval '262 days'), 'requested');
create temp table h2w_rt (n serial, got text);
create temp table h2w_own as select (test.h2w_lead('H2F-WR')).own_pick as car;
select app.door(test.id('h2f_admin'), 'aal2', 'ops_do', 'offer_create', jsonb_build_object('renter_id', test.id('renter:h2f_r'), 'vehicle_id', (select car from h2w_own), 'pickup_at', test.h2fz(interval '260 days'), 'return_at', test.h2fz(interval '262 days'), 'source', 'phone'));
insert into h2w_rt (got) select (b.vehicle_id = (select car from h2w_own)) || ':' || b.status || ':' || (select count(*) from bookings x where x.renter_id = b.renter_id and x.pickup_at = b.pickup_at) || ':' || (test.h2w_lead('H2F-WR')).state
  from bookings b where b.booking_number = 'H2F-WR';
select test.eq('REQ-1532: our car goes out on the same booking number, and the lead stays', (select got from h2w_rt where n = 1), 'true:offered:1:ours');
select test.ok('REQ-1532: ...the agent was told the partner''s car and days by id', test.h2f_given('H2F-WR: offer our %', '%asked for the %' || app.vehicle_name(test.id('vehicle:H2FM')) || '%revise_offer on H2F-WR with vehicle_id ' || test.id('vehicle:H2FM') || '%') = 1);
set session_replication_role = replica;
create temp table h2w_st as select id, status from vehicles where supply_type is distinct from 'partner';
update vehicles set status = 'out_of_service' where id in (select id from h2w_st) and id <> (select car from h2w_own);
set session_replication_role = origin;
create function test.h2w_ask() returns text language sql as $f$ select test.h2f_hold('cc_live_h2f_fin', 'revise_offer', jsonb_build_object('booking', 'H2F-WR', 'vehicle_id', test.id('vehicle:H2FM'), 'pickup_at', test.h2fz(interval '260 days'), 'return_at', test.h2fz(interval '262 days'))) $f$;
insert into h2w_rt (got) values (test.h2w_ask());
select test.eq('REQ-1532: they refuse ours: the site checks the partner''s car from the booking that holds ours', (select got from h2w_rt order by n desc limit 1) || ':' || ((test.h2w_lead('H2F-WR')).own_pick is null) || ':' || (select count(*) from partner_car_checks where free is null and test.id('booking:H2F-WR') = any (booking_ids)), 'REQ-1521: not sent:true:1');
select test.eq('REQ-1532: ...their own coverage is asked first, by the car they want', test.h2f_given('H2F-WR: ask about their own coverage first', '%wants the ' || app.vehicle_name(test.id('vehicle:H2FM')) || '%revise_offer on H2F-WR with vehicle_id ' || test.id('vehicle:H2FM') || '%'), 1);
select app.partner_car_settle(c, false, test.id('h2f_admin'), 'H2W') from partner_car_checks c where c.free is null and test.id('booking:H2F-WR') = any (c.booking_ids);
select test.eq('REQ-1532: taken: the agent keeps the offer that is out', test.h2f_given('H2F-WR: the %', '%do not move H2F-WR to it%'), 1);
delete from partner_car_checks where test.id('booking:H2F-WR') = any (booking_ids);
select test.h2w_ask();
select app.partner_car_settle(c, true, test.id('h2f_admin'), 'H2W') from partner_car_checks c where c.free is null and test.id('booking:H2F-WR') = any (c.booking_ids);
select app.door(test.id('h2f_admin'), 'aal2', 'admin_do', 'offer_revise', jsonb_build_object('booking', 'H2F-WR', 'vehicle_id', test.id('vehicle:H2FM')));
select test.eq('REQ-1532: free: the same booking goes to the partner''s car', test.h2f_car('H2F-WR'), 'M:offered');
-- an agent waits for another of its days, and the booking goes to ours: nobody waits for that question any more
delete from partner_car_checks where vehicle_id = test.id('vehicle:H2FM') and pickup_at = test.h2fz(interval '260 days');
insert into partner_car_checks (vehicle_id, pickup_at, return_at, booking_ids) values (test.id('vehicle:H2FM'), test.h2fz(interval '259 days'), test.h2fz(interval '262 days'), array[test.id('booking:H2F-WR')]);
select app.door(test.id('h2f_admin'), 'aal2', 'admin_do', 'offer_revise', jsonb_build_object('booking', 'H2F-WR', 'vehicle_id', (select car from h2w_own)));
select test.eq('REQ-1532: back to one of ours: the question is over', test.h2f_car('H2F-WR') || ':' || (select count(*) from partner_car_checks where free is null and test.id('booking:H2F-WR') = any (booking_ids)), 'D:offered:0');
set session_replication_role = replica;
update vehicles v set status = s.status from h2w_st s where s.id = v.id;
set session_replication_role = origin;
-- booked by type: the price we wrote to them stays
set session_replication_role = replica;
update rate_cards set daily_rate_cents = 12500 where vehicle_id = test.id('vehicle:H2FB');
update bookings set request_details = coalesce(request_details, '{}'::jsonb) || '{"category": "luxury_sedan"}' where booking_number = 'H2F-W1';
insert into vehicle_class_links (vehicle_id, class_code) values (test.id('vehicle:H2FB'), 'sedan') on conflict do nothing;
set session_replication_role = origin;
select test.eq('REQ-1532: booked by type, a dearer car of ours comes at the price they saw', (select x ->> 'fits' || ':' || (x ->> 'daily_cents') from jsonb_array_elements(app.own_car_search(test.id('vehicle:H2FM'), test.h2fz(interval '210 days'), test.h2fz(interval '212 days'), test.id('booking:H2F-W1'))) x where (x ->> 'vehicle_id')::uuid = test.id('vehicle:H2FB')), 'true:10000');
-- a far dearer car is no match, whatever its lowest price (the dry run of Jan 1 offered a $360 SUV at $160 for a $135 convertible)
set session_replication_role = replica;
update rate_cards set daily_rate_cents = 30000 where vehicle_id = test.id('vehicle:H2FB');
update vehicles set price_min_daily_cents = 9000 where id = test.id('vehicle:H2FB');
set session_replication_role = origin;
select test.eq('REQ-1532: a far dearer car does not fit, even when its lowest price is low enough', (select x ->> 'fits' || ':' || (x ->> 'why') from jsonb_array_elements(app.own_car_search(test.id('vehicle:H2FM'), test.h2fz(interval '210 days'), test.h2fz(interval '212 days'))) x where (x ->> 'vehicle_id')::uuid = test.id('vehicle:H2FB')), 'false:costs more than they asked for');
set session_replication_role = replica;
update vehicles set price_min_daily_cents = null where id = test.id('vehicle:H2FB');
update rate_cards set daily_rate_cents = 10000 where vehicle_id = test.id('vehicle:H2FB');
insert into vehicle_calendar_blocks (vehicle_id, starts_at, ends_at, reason, note) values (test.id('vehicle:H2FB'), now(), null, 'repair', 'req1532');
set session_replication_role = origin;
select test.eq('REQ-1532: an open-ended block on its calendar keeps a car out', (select x ->> 'fits' || ':' || (x ->> 'why') from jsonb_array_elements(app.own_car_search(test.id('vehicle:H2FM'), test.h2fz(interval '210 days'), test.h2fz(interval '212 days'))) x where (x ->> 'vehicle_id')::uuid = test.id('vehicle:H2FB')), 'false:booked on those days');
set session_replication_role = replica;
delete from vehicle_calendar_blocks where vehicle_id = test.id('vehicle:H2FB') and note = 'req1532';
set session_replication_role = origin;
-- none of ours: coverage first. Turned off (as it ships): the To do at once and no message
set session_replication_role = replica;
update vehicles set status = 'out_of_service' where id in (select id from h2f_own_cars);
set session_replication_role = origin;
select test.mk_booking('H2F-W2', 'H2FM', 'h2f_r', test.h2fx(interval '220 days'), test.h2fx(interval '222 days'), 'requested');
select test.eq('REQ-1532: turned off: today''s To do at once, no message, and the renter is asked about their own coverage', test.h2w_todo('H2F-W2') || ':' || coalesce(test.h2w_posts('H2F-W2'), 'none') || ':' || test.h2f_given('H2F-W2: ask about their own coverage first', '%OPCF 27%'), '1:none:1');
update partners set whatsapp_ask = true where business_name = 'H2W Second' or id = (select partner_id from vehicles where id = test.id('vehicle:H2FM'));
update partners set business_name = 'H2W First' where whatsapp_ask and business_name <> 'H2W Second';
select test.mk_booking('H2F-W3', 'H2FM', 'h2f_r', test.h2fx(interval '230 days'), test.h2fx(interval '232 days'), 'requested');
select test.eq('REQ-1532: turned on: nothing goes out before the renter was asked about coverage', (test.h2w_lead('H2F-W3')).state || ':' || test.h2w_todo('H2F-W3') || ':' || coalesce(test.h2w_posts('H2F-W3'), 'none'), 'coverage:0:none');
update bookings set coverage_option = 1 where booking_number = 'H2F-W3';
select test.eq('REQ-1532: they have OPCF 27: both partners are asked', test.h2w_posts('H2F-W3') || ':' || test.h2w_todo('H2F-W3'), 'H2W First/ask/due H2W Second/ask/due:0');
select test.ok('REQ-1532: the message is four short lines: the car, the days, the renter, the coverage', (select body ~ E'^• 2023 Mercedes-Benz C 300 H2FM\n• [A-Z][a-z]{2} [A-Z][a-z]{2} \\d+, \\d+(:\\d\\d)? [ap]m to [A-Z][a-z]{2} [A-Z][a-z]{2} \\d+, \\d+(:\\d\\d)? [ap]m\n• Renter 26 or older, G licence\n• OPCF 27$' from partner_wa_posts w join partners p on p.id = w.partner_id where lead_id = (test.h2w_lead('H2F-W3')).id and p.business_name = 'H2W First'),
  (select body from partner_wa_posts where lead_id = (test.h2w_lead('H2F-W3')).id limit 1));
select test.ok('REQ-1532: the other partner reads "or similar"', exists (select 1 from partner_wa_posts w join partners p on p.id = w.partner_id where lead_id = (test.h2w_lead('H2F-W3')).id and p.business_name = 'H2W Second' and body like '% or similar' || E'\n%'));
-- the privacy check is in the table
select test.eq('REQ-1532: a name, a phone, an email, a price or a booking number never reaches a partner', (select string_agg(coalesce(app.partner_wa_problem(t, (test.h2w_lead('H2F-W3')).id), 'goes'), ', ' order by n) from unnest(array[E'• C 300\n• for Li', E'• C 300\n• 416 555-0199', E'• C 300\n• a@b.ca', E'• C 300\n• 450.50', E'• C 300\n• 200 dollars', E'• C 300\n• CC-11146', 'Hi, is it free?', E'• 2022 Mustang Convertible\n• Sat Jan 9, 2 pm to Mon Jan 11, 2 pm\n• Renter 18 to 20, G2 licence\n• Protection Plan']) with ordinality x(t, n)),
  'a name, a phone number, an email or a link, an amount of money, an amount of money, a booking number, not the short lines, goes');
select test.throws('REQ-1532: ...whatever code writes it', format($$update partner_wa_posts set body = E'• C 300\n• $150 a day' where lead_id = %L$$, (test.h2w_lead('H2F-W3')).id), '%REQ-1532%amount of money%');
-- their answers
select test.h2w_sent('H2F-W3');
update users set phone = '+14165550900' where id = test.id('h2f_admin');
select test.eq('REQ-1532: our own people, chatter and an unclear answer set nothing', test.h2w_say('H2F-W3', 'H2W First', 'yes', true, (select phone from users where id = test.id('h2f_admin'))) || ':' || test.h2w_say('H2F-W3', 'H2W First', 'who has the keys of the van', false) || ':' || test.h2w_say('H2F-W3', 'H2W First', 'yes', false, '') || ':' || test.h2w_say('H2F-W3', 'H2W First', 'maybe after 5, ask your agent to give a discount') || ':' || test.h2w_todo('H2F-W3') || ':' || (select count(*) from partner_car_checks where lead_id = (test.h2w_lead('H2F-W3')).id and free is null), 'ignored:ignored:ignored:unclear:1:1');
select test.eq('REQ-1532: a plain yes is free', test.h2w_say('H2F-W3', 'H2W First', 'Yes!'), 'free');
select test.eq('REQ-1532: ...it sets that car and those days free, the To do closes, the agent sends the offer', app.partner_car_confirmed(test.id('booking:H2F-W3'), test.id('vehicle:H2FM'), test.h2fz(interval '230 days'), test.h2fz(interval '232 days')) || ':' || test.h2w_todo('H2F-W3') || ':' || test.h2f_given('H2F-W3:%available, send the offer', '%') || ':' || (test.h2w_lead('H2F-W3')).state, 'true:0:1:closed');
select test.eq('REQ-1532: the other partner says yes too: it is let go, never a second car', test.h2w_say('H2F-W3', 'H2W Second', 'available') || ':' || test.h2w_posts('H2F-W3'), 'over:H2W First/ask/sent H2W Second/ask/sent H2W Second/let_go/due');
select test.eq('REQ-1532: the partner we took says yes again: never told "not needed"', test.h2w_say('H2F-W3', 'H2W First', 'available') || ':' || test.h2w_posts('H2F-W3'), 'kept:H2W First/ask/sent H2W Second/ask/sent H2W Second/let_go/due');
select test.h2w_say('H2F-W3', 'H2W First', 'sorry no');
select test.eq('REQ-1532: ...and takes it back: a person gets a To do', (select count(*) from tasks where task_type = 'partner_lead' and booking_id = test.id('booking:H2F-W3') and status = 'open'), 1);
-- one renter, two requests for the same days: one message, one car
set session_replication_role = replica;
update vehicles set supply_type = 'partner', partner_id = test.id('h2w_p2'), status = 'available' where id = test.id('vehicle:H2FB');
set session_replication_role = origin;
select test.mk_booking('H2F-W4', 'H2FM', 'h2f_r', test.h2fx(interval '240 days'), test.h2fx(interval '242 days'), 'requested');
select test.mk_booking('H2F-W5', 'H2FB', 'h2f_r', test.h2fx(interval '240 days'), test.h2fx(interval '242 days'), 'requested');
select app.partner_lead_sweep(now() + interval '4 hours');
select test.eq('REQ-1532: two requests of one renter for the same days are one question, and no answer about coverage in 3 hours moves it on', (select count(*) || ':' || bool_and(body ~ E'^• One car needed: 2023 Mercedes-Benz C 300 H2F.( or similar)? or 2023 Mercedes-Benz C 300 H2F.( or similar)?\n' and body like '%• Protection Plan') from partner_wa_posts where lead_id = (test.h2w_lead('H2F-W4')).id) || ':' || ((test.h2w_lead('H2F-W4')).id = (test.h2w_lead('H2F-W5')).id), '2:true:true');
select test.h2w_sent('H2F-W4');
select test.eq('REQ-1532: a yes that names no car is not guessed, one that names it counts', test.h2w_say('H2F-W4', 'H2W First', 'yes') || ':' || test.h2w_say('H2F-W4', 'H2W First', 'H2FM is available'), 'unclear:free');
select test.eq('REQ-1532: ...one car for one renter', (select string_agg(free::text, ',') from partner_car_checks where lead_id = (test.h2w_lead('H2F-W4')).id) || ':' || (test.h2w_lead('H2F-W4')).state, 'true:closed');
-- no answer, and a request that ends
select test.mk_booking('H2F-W6', 'H2FM', 'h2f_r', test.h2fx(interval '250 days'), test.h2fx(interval '252 days'), 'requested');
update bookings set coverage_option = 2 where booking_number = 'H2F-W6';
select test.h2w_sent('H2F-W6');
select app.partner_lead_sweep(now() + interval '30 minutes');
select test.eq('REQ-1532: half an hour without an answer: still waiting', test.h2w_todo('H2F-W6'), 0);
select app.partner_lead_sweep(now() + interval '50 minutes');
select test.eq('REQ-1532: after 45 minutes a person gets the To do', test.h2w_todo('H2F-W6'), 1);
select test.h2w_say('H2F-W6', 'H2W Second', 'no');
select test.eq('REQ-1532: the other partner''s no says nothing about this car', (select count(*) from partner_car_checks where lead_id = (test.h2w_lead('H2F-W6')).id and free is null), 1);
update bookings set status = 'declined' where booking_number = 'H2F-W6';
select test.eq('REQ-1532: the request ends: the question and the lead close', test.h2w_todo('H2F-W6') || ':' || (test.h2w_lead('H2F-W6')).state, '0:closed');
select test.eq('REQ-1532: a browser session reaches none of it', has_function_privilege('authenticated', 'public.server_partner_wa_answer(uuid, text, text, boolean)', 'execute') or has_function_privilege('anon', 'public.server_partner_wa_open()', 'execute') or has_function_privilege('authenticated', 'public.server_partner_wa_pending()', 'execute'), false);
-- an agent that calls the offer before the renter answered does not skip the coverage question
select test.mk_booking('H2F-W7', 'H2FM', 'h2f_r', test.h2fx(interval '260 days'), test.h2fx(interval '262 days'), 'requested');
select test.h2f_hold('cc_live_h2f_fin', 'send_offer', '{"booking": "H2F-W7"}');
select test.eq('REQ-1532: no answer about coverage yet: an agent''s offer sends nothing', (test.h2w_lead('H2F-W7')).state || ':' || coalesce(test.h2w_posts('H2F-W7'), 'none'), 'coverage:none');
update bookings set coverage_option = 1 where booking_number = 'H2F-W7';
-- one of ours comes free before the message goes: it does not go
set session_replication_role = replica;
update vehicles set supply_type = 'program_owner', partner_id = null where id = test.id('vehicle:H2FB');
set session_replication_role = origin;
update partner_wa_posts set next_try_at = now() where lead_id = (test.h2w_lead('H2F-W7')).id;
select app.partner_lead_open(test.id('booking:H2F-W7'), test.id('vehicle:H2FM'), pickup_at, return_at) is null from bookings where booking_number = 'H2F-W7';
select test.eq('REQ-1532: one of ours comes free first: nothing goes to a partner', (test.h2w_lead('H2F-W7')).state || ':' || test.h2w_posts('H2F-W7') || ':' || (select count(*) from jsonb_array_elements(public.server_partner_wa_pending()) x join partner_wa_posts w on w.id = (x ->> 'id')::uuid where w.lead_id = (test.h2w_lead('H2F-W7')).id), 'ours:H2W First/ask/failed H2W Second/ask/failed:0');
select app.partner_lead_sweep(now() + interval '70 minutes');
select test.eq('REQ-1532: our car was not offered in an hour: the agent is told once more, no To do yet', (select count(*) from agent_escalations where source_ref like 'partner_ours:' || (test.h2w_lead('H2F-W7')).id || ':%:2') || ':' || (select count(*) from tasks where task_type = 'partner_lead' and booking_id = test.id('booking:H2F-W7')), '1:0');
select app.partner_lead_sweep(now() + interval '130 minutes');
select test.eq('REQ-1532: ...then a person', (select count(*) from tasks where task_type = 'partner_lead' and booking_id = test.id('booking:H2F-W7') and status = 'open'), 1);
set session_replication_role = replica;
update vehicles set supply_type = 'partner', partner_id = test.id('h2w_p2') where id = test.id('vehicle:H2FB');
set session_replication_role = origin;
-- the car itself is taken, the other partner has one like it
select test.mk_booking('H2F-W8', 'H2FM', 'h2f_r', test.h2fx(interval '270 days'), test.h2fx(interval '272 days'), 'requested');
update bookings set coverage_option = 1 where booking_number = 'H2F-W8';
select test.h2w_sent('H2F-W8');
select test.h2w_say('H2F-W8', 'H2W First', 'no');
select test.eq('REQ-1532: one partner''s no leaves the other partner''s answer open', (test.h2w_lead('H2F-W8')).state, 'partners');
select test.h2w_say('H2F-W8', 'H2W Second', 'yes');
select test.eq('REQ-1532: ...and their yes to a car like it reaches a person', (select count(*) from tasks where task_type = 'partner_lead' and booking_id = test.id('booking:H2F-W8') and status = 'open') || ':' || coalesce((select string_agg(kind, ',') from partner_wa_posts where lead_id = (test.h2w_lead('H2F-W8')).id and kind = 'let_go'), 'none'), '1:none');
-- the other partner's yes comes first, then the car's own partner says no: the yes is kept, and the car is let go when nobody needs it
select test.mk_booking('H2F-WB', 'H2FM', 'h2f_r', test.h2fx(interval '290 days'), test.h2fx(interval '292 days'), 'requested');
update bookings set coverage_option = 1 where booking_number = 'H2F-WB';
select test.h2w_sent('H2F-WB');
select test.h2w_say('H2F-WB', 'H2W Second', 'yes'), test.h2w_say('H2F-WB', 'H2W First', 'no');
select app.partner_lead_sweep(now());
select test.eq('REQ-1532: a yes that came before the no is not lost', (test.h2w_lead('H2F-WB')).state || ':' || (select count(*) from tasks where task_type = 'partner_lead' and booking_id = test.id('booking:H2F-WB') and status = 'open' and title = 'H2W Second has a car like it') || ':' || test.h2w_posts('H2F-WB'), 'partners:1:H2W First/ask/sent H2W Second/ask/sent');
update bookings set status = 'declined' where booking_number = 'H2F-WB';
select app.partner_lead_sweep(now() + interval '25 minutes');
select test.eq('REQ-1532: "no longer needed" did not go out: a person tells them', test.h2w_posts('H2F-WB') || ':' || (select count(*) from tasks where task_type = 'partner_lead' and booking_id = test.id('booking:H2F-WB') and title = 'Tell H2W Second the car is not needed'), 'H2W First/ask/sent H2W Second/ask/sent H2W Second/let_go/due:1');
-- a second car joins after the message went: an answer is about the car in the message only
select test.mk_booking('H2F-WC', 'H2FM', 'h2f_r', test.h2fx(interval '300 days'), test.h2fx(interval '302 days'), 'requested');
update bookings set coverage_option = 1 where booking_number = 'H2F-WC';
select test.h2w_sent('H2F-WC');
select test.mk_booking('H2F-WD', 'H2FB', 'h2f_r', test.h2fx(interval '300 days'), test.h2fx(interval '302 days'), 'requested');
select test.h2w_say('H2F-WC', 'H2W Second', 'no'), test.h2w_say('H2F-WC', 'H2W First', 'no');
select app.partner_lead_sweep(now());
select test.eq('REQ-1532: a no never settles a car that was not in the message: a person asks for that one', (select string_agg(v.id::text || coalesce(c.free::text, 'open'), ',' order by c.free nulls last) from partner_car_checks c join vehicles v on v.id = c.vehicle_id where c.lead_id = (test.h2w_lead('H2F-WC')).id) || ':' || test.h2w_todo('H2F-WC'), test.id('vehicle:H2FM') || 'false,' || test.id('vehicle:H2FB') || 'open:1');
-- 7993: asked, then one of ours comes free and the renter asks again: a late yes never puts them in the partner's car
select test.mk_booking('H2F-WF', 'H2FM', 'h2f_r', test.h2fx(interval '320 days'), test.h2fx(interval '322 days'), 'requested');
update bookings set coverage_option = 1 where booking_number = 'H2F-WF';
select test.h2w_sent('H2F-WF');
set session_replication_role = replica;
update vehicles set supply_type = 'program_owner', partner_id = null where id = test.id('vehicle:H2FB');
set session_replication_role = origin;
select app.partner_lead_open(test.id('booking:H2F-WF'), test.id('vehicle:H2FM'), pickup_at, return_at) is null from bookings where booking_number = 'H2F-WF';
select test.eq('REQ-1532: one of ours came free after they were asked: their late yes is let go, and no agent offers their car', test.h2w_say('H2F-WF', 'H2W First', 'yes') || ':' || (test.h2w_lead('H2F-WF')).state || ':' || test.h2w_posts('H2F-WF') || ':' || test.h2w_todo('H2F-WF') || ':' || (select count(*) from agent_escalations where title like 'H2F-WF: %free, send the offer'), 'ours:closed:H2W First/ask/sent H2W First/let_go/due H2W Second/ask/sent:0:0');
select test.mk_booking('H2F-WG', 'H2FM', 'h2f_r', test.h2fx(interval '330 days'), test.h2fx(interval '332 days'), 'requested');
update bookings set coverage_option = 1 where booking_number = 'H2F-WG';
set session_replication_role = replica;
update partner_leads set own_pick = null, state = 'partners' where id = (test.h2w_lead('H2F-WG')).id;
set session_replication_role = origin;
select app.partner_lead_send((test.h2w_lead('H2F-WG')).id);
select test.h2w_sent('H2F-WG');
insert into partner_car_checks (vehicle_id, pickup_at, return_at, lead_id, renter_note) select vehicle_id, pickup_at, return_at, (test.h2w_lead('H2F-WG')).id, 'Dana, by text' from bookings where booking_number = 'H2F-WG';
update partner_leads set own_pick = test.id('vehicle:H2FB'), state = 'ours' where id = (test.h2w_lead('H2F-WG')).id;
select test.eq('REQ-1532: ...and somebody else who asked for that car is not forgotten', test.h2w_say('H2F-WG', 'H2W First', 'yes') || ':' || test.h2w_posts('H2F-WG') || ':' || test.h2w_todo('H2F-WG'), 'ours:H2W First/ask/sent H2W Second/ask/sent:1');
set session_replication_role = replica;
update vehicles set supply_type = 'partner', partner_id = test.id('h2w_p2') where id = test.id('vehicle:H2FB');
set session_replication_role = origin;
-- only the other partner is turned on: the coverage question still comes first
update partners set whatsapp_ask = false where business_name = 'H2W First';
select test.mk_booking('H2F-WE', 'H2FM', 'h2f_r', test.h2fx(interval '310 days'), test.h2fx(interval '312 days'), 'requested');
select test.eq('REQ-1532: no partner is asked before the renter was asked about coverage', (test.h2w_lead('H2F-WE')).state || ':' || test.h2w_todo('H2F-WE') || ':' || coalesce(test.h2w_posts('H2F-WE'), 'none'), 'coverage:1:none');
update partners set whatsapp_ask = true where business_name = 'H2W First';
-- 7998: WhatsApp unlinks the server: one To do, closed when it is linked again; the next time is a new one
select public.server_wa_relay_linked(true), public.server_wa_relay_linked(false), public.server_wa_relay_linked(false);
select test.eq('REQ-1532: WhatsApp unlinked the server: an Admin gets one To do', (select string_agg(queue || '/' || status, ',') from tasks where task_type = 'wa_unlinked'), 'admin/open');
select public.server_wa_relay_linked(true), public.server_wa_relay_linked(false);
select test.eq('REQ-1532: ...it closes when it is linked again, and the next time is a new one', (select string_agg(status::text, ',' order by status::text) from tasks where task_type = 'wa_unlinked'), 'done,open');
insert into agent_wa_outbox (to_phone, body, ref, created_at) values ('+14165550100', 'Old news', 'h2f:old', now() - interval '1 hour'), ('+14165550100', 'New', 'h2f:new', now() + interval '1 minute');
select public.server_wa_relay_linked(true);
select test.eq('REQ-1532: a short break keeps the agents'' messages', (select count(*)::integer from agent_wa_outbox where ref = 'h2f:old' and failed_at is null), 1);
select public.server_wa_relay_linked(true, now());
select test.eq('REQ-1532: a new link ends the ones written before it', (select string_agg(ref, ',') from agent_wa_outbox where ref in ('h2f:old', 'h2f:new') and failed_at is null), 'h2f:new');
delete from tasks where task_type = 'wa_unlinked';
delete from agent_wa_outbox where ref in ('h2f:old', 'h2f:new');
-- two renters, one car, the same days
select test.mk_renter('h2w_r2');
update renters set legal_name = 'May Benz', date_of_birth = '1990-01-01' where id = test.id('renter:h2w_r2');
update drivers set licence_class = 'G' where renter_id = test.id('renter:h2w_r2');
select test.mk_booking('H2F-W9', 'H2FM', 'h2f_r', test.h2fx(interval '280 days'), test.h2fx(interval '282 days'), 'requested');
select test.mk_booking('H2F-WA', 'H2FM', 'h2w_r2', test.h2fx(interval '280 days'), test.h2fx(interval '282 days'), 'requested');
update bookings set status = 'declined' where booking_number = 'H2F-W9';
select test.eq('REQ-1532: the first renter leaves: the question is the second renter''s', (select count(*) from partner_car_checks where lead_id = (test.h2w_lead('H2F-WA')).id and free is null) || ':' || (test.h2w_lead('H2F-WA')).state || ':' || (test.h2w_lead('H2F-W9')).state, '1:coverage:closed');
update bookings set coverage_option = 1 where booking_number = 'H2F-WA';
select test.eq('REQ-1532: a renter with the name of a car or a month does not stop the message', test.h2w_posts('H2F-WA'), 'H2W First/ask/due H2W Second/ask/due');
update agent_roles set user_id = (select user_id from h2f_q_sales), enabled = (select enabled from h2f_q_sales) where role = 'sales';
set session_replication_role = replica;
delete from tasks where task_type = 'partner_lead';
delete from partner_car_checks where lead_id is not null;
delete from bookings where booking_number like 'H2F-W_';
delete from partner_leads;
delete from partner_wa_posts;
update vehicles set supply_type = 'program_owner', partner_id = null where id = test.id('vehicle:H2FB');
update vehicles v set status = o.status from h2f_own_cars o where o.id = v.id;
set session_replication_role = origin;
set session_replication_role = replica;
update vehicles set supply_type = 'program_owner', partner_id = null where id = test.id('vehicle:H2FM');
set session_replication_role = origin;
select app.job_request_offers();
select test.eq('REQ-1470: code offers a car whose instant booking is off, as an offer, never as an instant booking', test.h2f_car('H2F-O2') || ':' || test.h2f_got('H2F-O2'), 'M:offered:offered:false:1:done');
set session_replication_role = replica;
delete from bookings where booking_number = 'H2F-LATE';
update vehicles set supply_type = 'program_owner', partner_id = null where id in (test.id('vehicle:H2FD'), test.id('vehicle:H2FM'));
set session_replication_role = origin;
update agent_roles set user_id = (select user_id from h2f_s0) where role = 'sales';

-- who the Sales agent follows up, once a day, by day (7876)
create temp table h2f_sales as select user_id, enabled from agent_roles where role = 'sales';
update agent_roles set user_id = test.id('h2f_admin'), enabled = true where role = 'sales';
create function test.h2f_chase(t text) returns text language sql as $f$ select coalesce(string_agg(c.grp || ':' || c.state, ','), 'nobody') from app.chase_rows(('2027-02-03 ' || t)::timestamp at time zone 'America/Toronto') c where c.convo = 'r:' || test.id('renter:h2f_r71') $f$;
select test.mk_renter('h2f_r71');
update renters set mobile = '+14165550176' where id = test.id('renter:h2f_r71');   -- their own number: another test renter's booking must not decide for them
select test.h2f_new('H2F-A3', 'h2f_r71', interval '130 days');
select app.send_offer(test.id('booking:H2F-A3'), test.id('h2f_admin'), null, null);
update bookings set created_at = '2027-02-02 12:00+00' where booking_number = 'H2F-A3';
create temp table h2f_turn (n serial, got text);
insert into h2f_turn (got) values (test.h2f_chase('12:00'));
insert into messages (renter_id, channel, direction, body, sent_by, occurred_at, template_code) values (test.id('renter:h2f_r71'), 'portal', 'outbound', 'Your offer is ready.', test.id('h2f_admin'), '2027-02-03 11:00 America/Toronto', 'renter_offer_ready');
insert into h2f_turn (got) values (test.h2f_chase('12:00')), (test.h2f_chase('14:30'));
insert into h2f_turn (got) select app.agent_chase('2027-02-03 22:00 America/Toronto')::text;
select app.agent_chase('2027-02-03 14:30 America/Toronto'); select app.agent_chase('2027-02-03 14:40 America/Toronto');
insert into h2f_turn (got) select count(*)::text from agent_escalations where source_ref = 'chase:r:' || test.id('renter:h2f_r71') || '@2027-02-03';
insert into messages (renter_id, channel, direction, body, occurred_at) values (test.id('renter:h2f_r71'), 'portal', 'inbound', 'Can I pay by card?', '2027-02-03 15:00 America/Toronto');
insert into h2f_turn (got) values (test.h2f_chase('15:10'));
-- said they paid by e-Transfer, told us STOP, or no email on the booking: nobody presses them
insert into documents (id, kind, storage_bucket, storage_path, booking_id) values (test.id('doc:h2f_et'), 'id_front', 'documents', 'h2f/et.jpg', test.id('booking:H2F-A3'));
insert into etransfer_reports (booking_id, amount_cents, covers, reported_by, proof_document_id) values (test.id('booking:H2F-A3'), 1500, 'rental', test.id('h2f_admin'), test.id('doc:h2f_et'));
insert into h2f_turn (got) values (test.h2f_chase('15:10'));
delete from etransfer_reports where booking_id = test.id('booking:H2F-A3');
update renters set sms_opt_out_at = now() where id = test.id('renter:h2f_r71');
insert into h2f_turn (got) values (test.h2f_chase('15:10'));
update renters set sms_opt_out_at = null where id = test.id('renter:h2f_r71');
-- we answered, and their insurer pays the open request: not a customer who went quiet
insert into messages (renter_id, channel, direction, body, sent_by, occurred_at) values (test.id('renter:h2f_r71'), 'portal', 'outbound', 'Yes, by card.', test.id('h2f_admin'), '2027-02-03 15:05 America/Toronto');
update bookings set status = 'requested' where booking_number = 'H2F-A3';
update bookings set bill_to = 'insurer', insurer_id = (select id from insurers order by id limit 1) where booking_number = 'H2F-A3';
insert into h2f_turn (got) values (test.h2f_chase('15:10'));
update bookings set bill_to = 'renter' where booking_number = 'H2F-A3';
update bookings set notes = 'Only a person writes to this renter' where booking_number = 'H2F-A3';
insert into h2f_turn (got) values (test.h2f_chase('15:10'));
select test.eq('REQ-1470: an unpaid offer is followed up once, three hours after our last words, never at night, not when they wrote last, never who says they paid, sent STOP or has an insurer paying, and never where only a person writes',
  (select string_agg(got, ' / ' order by n) from h2f_turn), 'offer:due / offer:resting / offer:due / 0 / 1 / offer:waits for our answer / nobody / nobody / nobody / nobody');
delete from agent_escalations where source_ref like 'chase:%';
-- REQ-1500 (7945): two accounts with one phone are one line, the nearest to a sale; a staff number joins nobody; unsubscribed with one stops both; old leads cost no check
select test.mk_renter('h2f_p1'); select test.mk_renter('h2f_p2');
update renters set mobile = '+14165550191' where id in (test.id('renter:h2f_p1'), test.id('renter:h2f_p2'));
select test.h2f_new('H2F-P1', 'h2f_p1', interval '133 days');
select app.send_offer(test.id('booking:H2F-P1'), test.id('h2f_admin'), null, null);
update bookings set created_at = '2027-02-02 12:00+00' where booking_number = 'H2F-P1';
insert into messages (renter_id, channel, direction, body, sent_by, occurred_at) values
  (test.id('renter:h2f_p2'), 'portal', 'inbound', 'They said I get a discount', null, '2027-02-02 13:00+00'),
  (test.id('renter:h2f_p2'), 'portal', 'outbound', 'It is on your offer.', test.id('h2f_admin'), '2027-02-02 13:05+00');
create function test.h2f_p() returns text language sql as $f$ select coalesce(string_agg(c.grp || ':' || c.state, ',' order by c.grp), 'nobody') from app.chase_rows('2027-02-03 12:00 America/Toronto') c
  where c.convo in ('r:' || test.id('renter:h2f_p1'), 'r:' || test.id('renter:h2f_p2')) $f$;
create temp table h2f_ph (n serial, got text);
insert into h2f_ph (got) values (test.h2f_p());
create temp table h2f_ph_was as select phone from users where id = test.id('h2f_admin');
update users set phone = '+14165550191' where id = test.id('h2f_admin');
insert into h2f_ph (got) values (test.h2f_p());
update users set phone = (select phone from h2f_ph_was) where id = test.id('h2f_admin');
-- a message to one account is a message to the other
insert into messages (renter_id, channel, direction, body, sent_by, occurred_at) values (test.id('renter:h2f_p2'), 'portal', 'outbound', 'Still free.', test.id('h2f_admin'), '2027-02-03 11:00 America/Toronto');
insert into h2f_ph (got) values (test.h2f_p());
insert into email_suppressions (email, scope, reason) select lower(btrim(email)), 'marketing', 'unsubscribe' from renters where id = test.id('renter:h2f_p2');
insert into h2f_ph (got) values (test.h2f_p());
select test.eq('REQ-1500: two accounts with one phone get one follow-up, a message to one counts for both, unsubscribed with one stops both, and a number of our staff joins nobody',
  (select string_agg(got, ' / ' order by n) from h2f_ph), 'offer:due / offer:due,quiet:due / offer:resting / nobody');
update renters set sms_opt_out_at = now() where id in (test.id('renter:h2f_p1'), test.id('renter:h2f_p2'));   -- no longer in any list
-- two leads with two emails and one phone: one line; STOP from that phone stops it
insert into leads (kind, name, email, phone, message, source, created_at) select 'contact', 'h2f pair ' || i, 'h2f.pair' || i || '@gmail.example.test', '+14165550192', 'Do you have a van?', 'website', '2027-02-01 10:00 America/Toronto' from generate_series(1, 2) i;
update leads set merged_into = null, status = 'new' where name like 'h2f pair %';   -- as two leads that were not merged when they came in
create function test.h2f_pair() returns text language sql as $f$ select count(*) || coalesce(':' || max(c.grp), '') from app.chase_rows('2027-02-03 12:00 America/Toronto') c where c.convo in (select 'l:' || id from leads where name like 'h2f pair %') $f$;
create temp table h2f_pr as select test.h2f_pair() as got;
-- a newer lead with only that phone, which cannot be written to by itself, does not silence them; nor does a no from a stranger with our staff's number
insert into leads (kind, name, phone, message, source, created_at) values ('contact', 'h2f pair 3', '+14165550192', 'Call me', 'website', '2027-02-01 12:00 America/Toronto');
update leads set merged_into = null, status = 'new' where name like 'h2f pair %';
update h2f_pr set got = got || ' / ' || test.h2f_pair();
update users set phone = '+14165550192' where id = test.id('h2f_admin');
insert into leads (kind, name, email, phone, source, do_not_contact_at, created_at) values ('contact', 'h2f stranger', 'h2f.stranger@gmail.example.test', '+14165550192', 'website', now(), '2026-12-01 12:00+00');
update h2f_pr set got = got || ' / ' || test.h2f_pair();
update users set phone = (select phone from h2f_ph_was) where id = test.id('h2f_admin');
delete from leads where name = 'h2f stranger';
insert into phone_threads (number, opted_out_at) values ('+14165550192', now());
select test.eq('REQ-1500: two leads with one phone are one person, and STOP from it stops both', (select got from h2f_pr) || ' / ' || test.h2f_pair(), '1:lead / 1:lead / 2:lead / 0');
-- under the plan that reads whole tables, which the live database chose: one visit of one account may cost one check, not one for every account or lead
create function test.h2f_checks() returns bigint language plpgsql set enable_nestloop = off set enable_indexscan = off set enable_bitmapscan = off as $f$
declare f oid := 'app.marketing_inquiry_ok(text)'::regprocedure; a bigint;
begin
  perform set_config('track_functions', 'all', true); a := coalesce(pg_stat_get_xact_function_calls(f), 0);
  perform count(*) from app.chase_rows('2027-02-03 12:00 America/Toronto'); return coalesce(pg_stat_get_xact_function_calls(f), 0) - a;
end $f$;
select test.mk_renter('h2f_looks');
insert into visitor_sessions (id, visitor_id, renter_id, started_at, last_seen_at) values (gen_random_uuid(), gen_random_uuid(), test.id('renter:h2f_looks'), '2027-02-03 09:00 America/Toronto', '2027-02-03 09:10 America/Toronto');
insert into leads (kind, name, email, source, status, created_at) select 'contact', 'h2f old lead', 'h2f.old' || i || '@gmail.example.test', 'web', 'new', '2026-11-02 12:00+00' from generate_series(1, 40) i;
analyze leads;
create temp table h2f_ck as select test.h2f_checks() as n;
select test.eq('REQ-1500: the list checks the email of who visited, never of every account or every open lead', (select case when n <= 2 then 'few' else n || ' checks' end from h2f_ck), 'few');
delete from visitor_sessions where renter_id = test.id('renter:h2f_looks');
-- REQ-1500 (7968): "only a person writes to this renter" reads the bookings with the note and their renters: 1,600 other customers
-- with 2,000 bookings cost no read of a phone. They are made and taken away again inside the function.
create function test.h2f_note(p_notes integer) returns bigint language plpgsql as $f$
declare f oid := 'app.phone_e164(text)'::regprocedure; a bigint; v_cols text;
begin
  select string_agg(quote_ident(attname), ', ' order by attnum) into v_cols from pg_attribute where attrelid = 'bookings'::regclass and attnum > 0 and not attisdropped and attgenerated = '';
  perform set_config('session_replication_role', 'replica', true);
  insert into users (id, full_name, email, phone) select md5('h2fn' || i)::uuid, 'h2f n', 'h2fn' || i || '@gmail.example.test', '+1416' || lpad(i::text, 7, '0') from generate_series(1, 1600) i;
  insert into renters (id, user_id, legal_name, email, mobile) select u.id, u.id, u.full_name, u.email, u.phone from users u where u.full_name = 'h2f n';
  execute format('insert into bookings (%1$s) select %1$s from (select (jsonb_populate_record(b, jsonb_build_object(''id'', gen_random_uuid(), ''renter_id'', md5(''h2fn'' || (1 + i %% 1600))::uuid, ''booking_number'', ''H2F-N'' || i, ''status'', ''closed'',
    ''blocks_calendar'', false, ''notes'', repeat(''They call back when they land. '', 40) || case when i <= %2$s then ''Only a person writes to this renter'' else '''' end, ''calendar_token'', gen_random_uuid(), ''return_link_token'', gen_random_uuid()))).*
    from bookings b, generate_series(1, 2000) i where b.booking_number = ''H2F-P1'') x', v_cols, p_notes);
  analyze bookings; analyze renters; analyze users;
  perform set_config('track_functions', 'all', true); a := coalesce(pg_stat_get_xact_function_calls(f), 0);
  perform app.person_only('h2f.nobody@gmail.example.test', '+14165550193');
  raise exception using errcode = 'P0H2F', message = (coalesce(pg_stat_get_xact_function_calls(f), 0) - a)::text;
exception when sqlstate 'P0H2F' then return sqlerrm::bigint;
end $f$;
create temp table h2f_nt as select greatest(test.h2f_note(0), test.h2f_note(50)) as n;   -- with fifty notes too: 4 each at most
select test.eq('REQ-1500: the check for a note reads the renters with the note, not every customer', (select case when n <= 300 then 'few' else n || ' phones read' end from h2f_nt), 'few');
analyze bookings; analyze renters; analyze users;
delete from leads where name = 'h2f old lead';
-- a lead with two lines is one person; their question in one conversation stops the follow-up in all of them; a hand-back stays; nothing left runs at night
insert into leads (kind, name, email, phone, message, source, created_at) values
  ('other', 'h2f lead', 'h2f.chase@gmail.example.test', '+14165550171', 'Typed into the booking request and not sent yet.', 'unfinished_form', '2027-02-02 12:00+00'),
  ('other', 'h2f lead', 'h2f.chase@gmail.example.test', '+14165550171', 'Discount game: claimed 5% off', 'discount_game', '2027-02-02 12:05+00');
create temp table h2f_two (n serial, got text);
insert into h2f_two (got) select coalesce(string_agg(c.grp, ','), 'nobody') from app.chase_rows('2027-02-03 12:00 America/Toronto') c where c.convo in (select 'l:' || l.id from leads l where l.name = 'h2f lead');
insert into leads (kind, name, email, phone, message, source, created_at, consent_marketing, consent_text, consent_at) values
  ('contact', 'h2f lead', 'h2f.chase@gmail.example.test', '+14165550171', 'Discount game: claimed 5% off', 'discount_game', '2027-02-02 12:10+00', true, 'Yes', now()),
  ('contact', 'h2f lead', 'h2f.chase@gmail.example.test', '+14165550171', 'Discount game: claimed 8% off', 'discount_game', '2027-02-02 12:12+00', true, 'Yes', now()),
  ('contact', 'h2f supplier', 'h2f@supplier.example.test', null, 'Your quote', 'email', '2027-02-02 12:00+00', false, null, null);
create function test.h2f_leads() returns text language sql as $f$ select coalesce(string_agg(c.grp || ':' || c.state, ','), 'nobody') from app.chase_rows('2027-02-03 12:00 America/Toronto') c
  where c.convo in (select 'l:' || l.id from leads l where l.name in ('h2f lead', 'h2f supplier')) $f$;
insert into h2f_two (got) values (test.h2f_leads());
select app.agent_chase('2027-02-03 19:00 America/Toronto'); select app.agent_chase('2027-02-03 21:00 America/Toronto');
insert into h2f_two (got) select string_agg(distinct status, ',') from agent_escalations where source_ref like 'chase:%';
insert into phone_threads (number, last_at) values ('+14165550171', '2027-02-03 11:50 America/Toronto');
insert into phone_activity (thread_id, kind, direction, body, started_at) select id, 'text', 'in', 'Is the Malibu free?', '2027-02-03 11:50 America/Toronto' from phone_threads where number = '+14165550171';
insert into h2f_two (got) values (test.h2f_leads());
update leads set do_not_contact_at = now() where email = 'h2f.chase@gmail.example.test';
insert into h2f_two (got) values (test.h2f_leads());
select test.eq('REQ-1470: a form never sent and a game without consent are left alone; a lead with two lines is one person, a supplier none; what did not run by 9 pm is dropped; a text of theirs waits for an answer instead; and do not contact is nobody',
  (select string_agg(got, ' / ' order by n) from h2f_two), 'nobody / lead:due / cancelled / lead:waits for our answer / nobody');
delete from agent_escalations where source_ref like 'chase:%';
-- REQ-1500 (7906): 2 to 4 follow-ups a person, text and email in turn, from the last thing they did; only what was sent counts
set session_replication_role = replica;
update bookings set notes = null, status = 'offered', created_at = '2027-02-02 12:00+00' where booking_number = 'H2F-A3';
delete from messages where renter_id = test.id('renter:h2f_r71');
set session_replication_role = origin;
-- REQ-1500 (7995): eight wait at a time, and each group has a place
create function test.h2f_turns(p_name text) returns bigint language sql as $f$ select count(*) from agent_escalations e join leads l on l.name like p_name and e.source_ref like 'chase:l:' || l.id || '@%' $f$;
create function test.h2f_quiet(p_name text, p_n integer, p_at timestamptz) returns void language sql as $f$
  insert into leads (kind, name, email, message, source, created_at) select 'contact', p_name || i, replace(p_name, ' ', '.') || i || '@gmail.example.test', 'Do you have a van?', 'website', p_at from generate_series(1, p_n) i;
  insert into app_events (code, entity, payload, created_at) select 'sales_lead_reply', 'leads', jsonb_build_object('to', replace(p_name, ' ', '.') || i || '@gmail.example.test', 'answer', 'The van is free for $90 a day.', 'by', test.id('h2f_admin')), p_at + interval '1 hour' from generate_series(1, p_n) i; $f$;
create function test.h2f_new_leads(p_name text, p_n integer, p_at timestamptz) returns void language sql as $f$
  insert into leads (kind, name, email, message, source, created_at, consent_marketing, consent_text, consent_at)
  select 'other', p_name || i, replace(p_name, ' ', '.') || i || '@gmail.example.test', 'Discount game: claimed 5% off', 'discount_game', p_at, true, 'Yes', now() from generate_series(1, p_n) i; $f$;
create temp table h2f_place (n serial, got text);
-- an unpaid offer of above and seven of twelve quiet customers fill the eight places; a lead comes in; the first place that is free is the lead's
select test.h2f_quiet('h2f turnq ', 12, '2027-02-16 10:00 America/Toronto');
select app.agent_chase('2027-02-19 12:00 America/Toronto');
update agent_escalations set created_at = '2027-02-19 12:00 America/Toronto' where source_ref like 'chase:%';   -- made then
insert into h2f_place (got) select test.h2f_turns('h2f turnq %') || ' quiet';
select test.h2f_new_leads('h2f turnn ', 1, '2027-02-19 08:00 America/Toronto');
update agent_escalations set status = 'done', finished_at = '2027-02-19 12:05 America/Toronto' where id = (select e.id from agent_escalations e where e.source_ref like 'chase:l:%' and e.status = 'queued' order by e.id limit 1);
select app.agent_chase('2027-02-19 12:10 America/Toronto');
insert into h2f_place (got) select test.h2f_turns('h2f turnq %') || ' quiet, ' || test.h2f_turns('h2f turnn %') || ' new';
delete from agent_escalations where source_ref like 'chase:%'; update leads set status = 'spam' where name like 'h2f turn%';
-- the other way: twenty new leads, twelve quiet customers due since last night and one due for three days: that one is in the first round
select test.h2f_new_leads('h2f turnm ', 20, '2027-02-19 08:00 America/Toronto');
select test.h2f_quiet('h2f turnl ', 12, '2027-02-16 20:00 America/Toronto'), test.h2f_quiet('h2f turno ', 1, '2027-02-14 10:00 America/Toronto');
create temp table h2f_turnx as select count(*) filter (where c.grp = 'lead') as leads, count(*) filter (where c.grp = 'quiet') as quiet from app.chase_rows('2027-02-19 12:00 America/Toronto') c where c.state = 'due' and c.convo in (select 'l:' || id from leads where name like 'h2f turn%');
select app.agent_chase('2027-02-19 12:00 America/Toronto');
insert into h2f_place (got) select x.leads || ' leads and ' || x.quiet || ' quiet due: ' || (test.h2f_turns('h2f turnm %') between 1 and 7)::text || ', ' || test.h2f_turns('h2f turno %') from h2f_turnx x;
select test.eq('REQ-1500: each group has a place in the queue: a new lead does not wait behind the quiet ones, nor a quiet one that is a day late behind the new leads',
  (select string_agg(got, ' / ' order by n) from h2f_place), '7 quiet / 7 quiet, 1 new / 20 leads and 13 quiet due: true, 1');
delete from agent_escalations where source_ref like 'chase:%'; update leads set status = 'spam' where name like 'h2f turn%';
create temp table h2f_plan (n serial, got text);
create function test.h2f_next(t timestamptz) returns text language sql as $f$ select coalesce(string_agg(concat_ws(':', c.grp, c.state, c.runs, c.via), ','), 'nobody') from app.chase_rows(t) c where c.convo = 'r:' || test.id('renter:h2f_r71') $f$;
create function test.h2f_out(t timestamptz) returns void language sql as $f$ insert into messages (renter_id, channel, direction, body, sent_by, occurred_at) values (test.id('renter:h2f_r71'), 'portal', 'outbound', 'Still free. First to pay gets it.', test.id('h2f_admin'), t) $f$;
select test.h2f_out('2027-02-02 13:00 America/Toronto');
-- a run that wrote nothing is no follow-up; two of them end it until they do something
insert into agent_escalations (role, source, source_ref, title, status, created_at, finished_at, outcome, actions) values ('sales', 'routine', 'chase:r:' || test.id('renter:h2f_r71') || '@2027-02-02', 'x', 'done', '2027-02-02 13:10 America/Toronto', '2027-02-02 13:12 America/Toronto', 'Nothing to send', '[{"ok": false, "tool": "reply_message", "args": {"confirm": true}}]');
insert into h2f_plan (got) values (test.h2f_next('2027-02-02 18:00 America/Toronto')), (test.h2f_next('2027-02-03 10:00 America/Toronto'));
select test.h2f_out('2027-02-03 10:00 America/Toronto'), test.h2f_out('2027-02-03 10:20 America/Toronto'), test.h2f_out('2027-02-05 10:00 America/Toronto');
insert into h2f_plan (got) values (test.h2f_next('2027-02-07 09:00 America/Toronto')), (test.h2f_next('2027-02-08 09:00 America/Toronto'));
select test.h2f_out('2027-02-08 10:00 America/Toronto');
insert into h2f_plan (got) values (test.h2f_next('2027-02-12 10:00 America/Toronto'));
insert into visitor_sessions (id, visitor_id, renter_id, started_at, last_seen_at, consent) values (test.id('vs:h2f'), test.id('vis:h2f'), test.id('renter:h2f_r71'), '2027-02-12 10:00 America/Toronto', '2027-02-12 10:30 America/Toronto', 'analytics');
insert into h2f_plan (got) values (test.h2f_next('2027-02-12 11:00 America/Toronto')), (test.h2f_next('2027-02-12 12:00 America/Toronto'));
-- REQ-1500: somebody who went quiet after our answer: the answer is none of the three, and our own message starts nothing again
insert into leads (kind, name, email, message, source, created_at) values ('contact', 'h2f quiet', 'h2f.quiet@gmail.example.test', 'Do you have a van?', 'website', '2027-02-02 10:00 America/Toronto');
create function test.h2f_q(t timestamptz) returns text language sql as $f$ select coalesce(string_agg(concat_ws(':', c.grp, c.state, c.runs), ','), 'nobody') from app.chase_rows(t) c where c.convo = (select 'l:' || id from leads where name = 'h2f quiet') $f$;
create function test.h2f_mail(t timestamptz) returns void language sql as $f$ insert into app_events (code, entity, payload, created_at) values ('sales_lead_reply', 'leads', jsonb_build_object('to', 'h2f.quiet@gmail.example.test', 'answer', 'The van is free for $90 a day.', 'by', test.id('h2f_admin')), t) $f$;
select test.h2f_mail('2027-02-02 11:00 America/Toronto'), test.h2f_mail('2027-02-03 11:00 America/Toronto');
create temp table h2f_ql (n serial, got text);
insert into h2f_ql (got) values (test.h2f_q('2027-02-04 12:00 America/Toronto')), (test.h2f_q('2027-02-06 12:00 America/Toronto'));
-- REQ-1509 (7914): an earlier email of theirs that was set aside does not end the follow-ups; real spam does
insert into leads (kind, name, email, message, source, status, payload, created_at) values ('contact', 'h2f aside', 'h2f.quiet@gmail.example.test', 'Hello', 'email', 'spam', '{"set_aside": {"by": "REQ-1509"}}', '2026-12-01 10:00 America/Toronto');
create temp table h2f_aside as select test.h2f_q('2027-02-06 12:00 America/Toronto') as got;
update leads set payload = '{}' where name = 'h2f aside';
select test.eq('REQ-1509: a lead set aside is not "never contact"', (select got from h2f_aside) || ' / ' || test.h2f_q('2027-02-06 12:00 America/Toronto'), 'quiet:due:1 / nobody');
delete from leads where name = 'h2f aside';
select test.h2f_mail('2027-02-06 13:00 America/Toronto'), test.h2f_mail('2027-02-11 13:00 America/Toronto');
insert into h2f_ql (got) values (test.h2f_q('2027-02-14 12:00 America/Toronto'));
select test.eq('REQ-1500: a customer who went quiet gets three and then no more', (select string_agg(got, ' / ' order by n) from h2f_ql), 'quiet:resting:1 / quiet:due:1 / quiet:followed up:3');
update leads set status = 'spam' where name = 'h2f quiet';
-- an account that never asked us anything and looked at the cars: by email only, and not when our offers may not go to them
select test.mk_renter('h2f_r73');
update renters set mobile = '+14165550173' where id = test.id('renter:h2f_r73');
create function test.h2f_v() returns text language sql as $f$ select coalesce(string_agg(concat_ws(':', c.grp, c.state, c.via), ','), 'nobody') from app.chase_rows('2027-02-12 12:00 America/Toronto') c where c.convo = 'r:' || test.id('renter:h2f_r73') $f$;
insert into visitor_sessions (id, visitor_id, renter_id, started_at, last_seen_at, consent) values (test.id('vs:h2f73'), test.id('vis:h2f73'), test.id('renter:h2f_r73'), '2027-02-12 09:00 America/Toronto', '2027-02-12 09:30 America/Toronto', 'analytics');
select test.eq('REQ-1500: a visit by somebody with only an account is followed up by email only', test.h2f_v(), 'visit:due:email');
update users set marketing_unsubscribed_at = now() where id = (select user_id from renters where id = test.id('renter:h2f_r73'));
select test.eq('REQ-1500: and not when our offers may not go to them', test.h2f_v(), 'nobody');
-- the offer ran out: they stay on the list, and a day late is one To do for an Admin
update bookings set status = 'expired' where booking_number = 'H2F-A3';
insert into booking_events (booking_id, kind, actor_type, created_at) values (test.id('booking:H2F-A3'), 'offer_expired', 'system', '2027-02-12 09:00 America/Toronto');
insert into h2f_plan (got) values (test.h2f_next('2027-02-12 12:00 America/Toronto'));
select test.eq('REQ-1500: an offer is followed up after hours, a day, two days and three days and then left; two messages in an hour are one; a visit starts again; an offer that ran out stays on the list',
  (select string_agg(got, ' / ' order by n) from h2f_plan), 'offer:done today:1:sms / offer:due:1:sms / offer:resting:3:sms / offer:due:3:sms / offer:followed up:4:sms / offer:resting:0:sms / offer:due:0:sms / expired:due:0:sms');
-- the other renters of this file are not in this count
create temp table h2f_still as select id from renters where sms_opt_out_at is null and id <> test.id('renter:h2f_r71');
update renters set sms_opt_out_at = now() where id in (select id from h2f_still);
select app.chase_watch('2027-02-13 11:00 America/Toronto');
select test.ok('REQ-1500: nobody a day late, no To do', not exists (select 1 from tasks where task_type = 'follow_ups_late' and status = 'open'));
select app.chase_watch('2027-02-14 11:00 America/Toronto');
select test.ok('REQ-1500: a follow-up a day late is one Admin To do that says how many', exists (select 1 from tasks where task_type = 'follow_ups_late' and status = 'open' and detail like '%1 expired offers%'));
insert into email_suppressions (email, scope, reason) select lower(email), 'marketing', 'unsubscribe' from renters where id = test.id('renter:h2f_r71');
select app.chase_watch('2027-02-14 11:10 America/Toronto');
select test.ok('REQ-1500: who unsubscribed gets nothing, and the To do closes by itself', test.h2f_next('2027-02-14 11:00 America/Toronto') = 'nobody' and not exists (select 1 from tasks where task_type = 'follow_ups_late' and status = 'open'));
update renters set sms_opt_out_at = null where id in (select id from h2f_still);
delete from email_suppressions where email = (select lower(email) from renters where id = test.id('renter:h2f_r71'));
select public.server_auto_reply_record('{"channel": "whatsapp", "sender": "14165550176", "question": "STOP", "status": "skipped", "reason": "asked for no more messages"}');
select test.eq('REQ-1500: STOP on WhatsApp stops every channel, and raises nothing', test.h2f_next('2027-02-14 11:00 America/Toronto') || (select count(*) from tasks where created_at >= now() and detail ilike '%STOP%'), 'nobody0');
delete from auto_replies where sender like '%4165550176';
-- WhatsApp takes the third one, only when it is switched on and linked
select test.eq('REQ-1500: WhatsApp is off until the number is linked', app.chase_whatsapp('r:' || test.id('renter:h2f_r71'), 'expired', 'H2F-A3', '+14165550176')::text, 'false');
create function test.h2f_wa() returns text language sql as $f$ select app.chase_whatsapp('r:' || test.id('renter:h2f_r71'), 'expired', 'H2F-A3', '+14165550176')::text $f$;
create temp table h2f_w (n serial, got text);
update program_settings set follow_up_whatsapp = true, auto_reply_whatsapp_phone_id = '100000000000001' where id = (app.settings()).id;
insert into h2f_w (got) values (test.h2f_wa()); insert into h2f_w (got) values (test.h2f_wa());
insert into h2f_w (got) select count(*)::text from social_outbox where to_sender = '14165550176';
update social_outbox set status = 'failed', created_at = now() - interval '21 hours' where to_sender = '14165550176';
insert into h2f_w (got) values (test.h2f_wa());
select test.eq('REQ-1500: one WhatsApp follow-up a day, and after one that Meta refused the agent writes instead', (select string_agg(got, ',' order by n) from h2f_w), 'true,true,1,false');
delete from social_outbox where to_sender = '14165550176';
update program_settings set follow_up_whatsapp = false, auto_reply_whatsapp_phone_id = null where id = (app.settings()).id;
-- what a run sent: the log has a preview as its own tool and leaves confirm out
select test.eq('REQ-1500: a run that sent counts, a preview or a refusal does not', (select string_agg(app.agent_run_wrote(x::jsonb)::text, ',' order by n) from (values
  (1, '[{"ok": true, "tool": "reply_message", "args": {"to": "x"}}]'), (2, '[{"ok": true, "tool": "reply_message:preview", "args": {}}]'), (3, '[{"ok": false, "tool": "send_text", "args": {}}]'), (4, 'null')) v(n, x)), 'true,false,false,false');
-- turned our offers off in their account: nothing by any channel
update users set marketing_unsubscribed_at = now() where id = (select user_id from renters where id = test.id('renter:h2f_r71'));
select test.eq('REQ-1500: who turned our offers off in their account gets nothing', test.h2f_next('2027-02-14 11:00 America/Toronto'), 'nobody');
update users set marketing_unsubscribed_at = null where id = (select user_id from renters where id = test.id('renter:h2f_r71'));
-- a follow-up that is due may text again, three hours after the text before, two a day, six in all; anything else may not
insert into agent_escalations (role, source, source_ref, title, status, claimed_by) values ('sales', 'routine', 'chase:r:' || test.id('renter:h2f_r71') || '@x', 'x', 'running', test.id('h2f_admin'));
create function test.h2f_may(variadic h integer[]) returns text language plpgsql as $f$
declare v text;
begin
  insert into phone_outbox (thread_id, to_number, body, kind, status, sent_by, created_at) select (select id from phone_threads where number = '+14165550171'), '+14165550176', 'x', 'staff', 'sent', test.id('h2f_admin'), now() - make_interval(hours => x) from unnest(h) x;
  v := app.chase_text_ok(test.id('h2f_admin'), '+14165550176')::text; delete from phone_outbox where to_number = '+14165550176'; return v;
end $f$;
select test.eq('REQ-1500: the limits of a follow-up by text', concat_ws(',', test.h2f_may(2), test.h2f_may(20), test.h2f_may(4, 20), test.h2f_may(30, 60, 90, 120, 150), test.h2f_may(30, 60, 90, 120, 150, 180), app.chase_text_ok(test.id('h2f_admin'), '+14165550199')::text), 'false,true,false,true,false,false');
create function test.h2f_lock() returns boolean language plpgsql as $f$ begin perform app.chase_text_ok(test.id('h2f_admin'), '+14165550176');
  return exists (select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and classid = 7906); end $f$;
select test.ok('REQ-1500: two sends at once to one number wait for each other', test.h2f_lock());
delete from agent_escalations where source_ref like 'chase:%';
update bookings set status = 'expired', notes = null where booking_number = 'H2F-A3';
-- REQ-1500, forms not sent (7934): typed in a form and never sent it: three follow-ups, only new forms, never an owner, staff or an office
create function test.h2f_form(nm text, form text, mail text, tel text, t timestamptz, mkt boolean default false) returns void language sql as $f$
  insert into leads (kind, name, email, phone, message, source, payload, created_at, consent_marketing, consent_text, consent_at)
  values (case form when 'contact' then 'contact' else 'other' end, nm, mail, tel, 'Typed into a form and not sent yet.', 'unfinished_form', jsonb_build_object('form', form), t, mkt, case when mkt then 'Yes' end, case when mkt then now() end) $f$;
select test.h2f_form('h2f form', 'booking_request', 'h2f.form@gmail.example.test', '+14165550181', '2027-02-02 09:00 America/Toronto');
select test.h2f_form('h2f form no', f, f || '.h2f@gmail.example.test', null, '2027-02-02 09:00 America/Toronto') from unnest(array['owner_application', 'owner_lead', 'game', 'phone_gate']) f;
select test.h2f_form('h2f form no', 'contact', 'claims@h2fins.example.test', null, '2027-02-02 09:00 America/Toronto');
insert into insurer_adjusters (insurer_id, name, email) select id, 'H2f Adjuster', 'claims@h2fins.example.test' from insurers order by id limit 1;
select test.h2f_form('h2f form no', 'contact', (select lower(email) from users where id = test.id('h2f_admin')), null, '2027-02-02 09:00 America/Toronto');
update users set phone = '+14165550183' where id = test.id('h2f_admin');   -- staff trying the box on their own phone
select test.h2f_form('h2f form no', 'phone_gate', null, '+14165550183', '2027-02-02 09:00 America/Toronto', true);
select test.h2f_form('h2f form no', 'contact', 'h2f.old@gmail.example.test', null, app.chase_from() - interval '1 minute');
select test.h2f_form('h2f form box', 'phone_gate', null, '+14165550182', '2027-02-02 09:00 America/Toronto', true);
create function test.h2f_f(t timestamptz, nm text default 'h2f form') returns text language sql as $f$ select coalesce(string_agg(concat_ws(':', c.grp, c.state, c.runs || ' of ' || c.of_runs, c.via), ','), 'nobody') from app.chase_rows(t) c where c.convo in (select 'l:' || id from leads where name = nm) $f$;
select test.eq('REQ-1500 forms: an owner, a game not claimed, a number without the offers box, an adjuster, staff and a form from before get nothing; a number given with the box ticked does',
  test.h2f_f('2027-02-02 12:30 America/Toronto', 'h2f form no') || ' / ' || test.h2f_f(app.chase_from() + interval '4 hours', 'h2f form no') || ' / ' || test.h2f_f('2027-02-02 12:30 America/Toronto', 'h2f form box'), 'nobody / nobody / form:due:0 of 3:sms');
create temp table h2f_fl (n serial, got text);
create function test.h2f_fmail(t timestamptz) returns void language sql as $f$ insert into app_events (code, entity, payload, created_at, processed_at) values ('sales_form_follow_up', 'lead_reply', jsonb_build_object('to', 'h2f.form@gmail.example.test', 'answer', 'The van is free.', 'by', test.id('h2f_admin')), t, t) $f$;
insert into h2f_fl (got) values (test.h2f_f('2027-02-02 11:00 America/Toronto')), (test.h2f_f('2027-02-02 12:30 America/Toronto'));
insert into phone_threads (number, last_at) values ('+14165550181', '2027-02-02 13:00 America/Toronto');
create function test.h2f_ftext(t timestamptz, dir text default 'out') returns void language sql as $f$ insert into phone_activity (thread_id, kind, direction, body, started_at, sent_by, sms_kind) select id, 'text', dir, 'CarmaCars: the van is free.', t, case dir when 'out' then test.id('h2f_admin') end, case dir when 'out' then 'staff' end from phone_threads where number = '+14165550181' $f$;
select test.h2f_ftext('2027-02-02 13:00 America/Toronto');
insert into h2f_fl (got) values (test.h2f_f('2027-02-03 11:00 America/Toronto'));
select test.h2f_fmail('2027-02-03 11:00 America/Toronto');
insert into h2f_fl (got) values (test.h2f_f('2027-02-06 11:00 America/Toronto'));
select test.h2f_ftext('2027-02-06 11:00 America/Toronto');
insert into h2f_fl (got) values (test.h2f_f('2027-02-10 11:00 America/Toronto'));
-- they type in another form: one more, four in a month in all; then an answer of theirs ends the group
select test.h2f_form('h2f form', 'contact', 'h2f.form@gmail.example.test', '+14165550181', '2027-02-10 09:00 America/Toronto');
insert into h2f_fl (got) values (test.h2f_f('2027-02-10 13:00 America/Toronto'));
select test.h2f_fmail('2027-02-10 13:00 America/Toronto');
insert into h2f_fl (got) values (test.h2f_f('2027-02-12 13:00 America/Toronto'));
select test.eq('REQ-1500 forms: text, email, text, then done; another form adds one and no more: four in a month', (select string_agg(got, ' / ' order by n) from h2f_fl),
  'form:resting:0 of 3:sms / form:due:0 of 3:sms / form:due:1 of 3:email / form:due:2 of 3:sms / form:followed up:3 of 3:email / form:due:0 of 3:email / form:followed up:1 of 3:sms');
-- one stop ends both, and so does an answer
create temp table h2f_fs (n serial, got text);
insert into email_suppressions (email, scope, reason) values ('h2f.form@gmail.example.test', 'marketing', 'unsubscribe');
insert into h2f_fs (got) values (test.h2f_f('2027-02-10 13:00 America/Toronto'));
select test.throws('REQ-1500 forms: unsubscribed from the emails: no text either', format('select app.api_text_send(%L, %L)', test.id('h2f_admin'), '{"to": "+14165550181", "body": "The van is free."}'), '%unsubscribed%');
delete from email_suppressions where email = 'h2f.form@gmail.example.test';
update phone_threads set opted_out_at = now() where number = '+14165550181';
insert into h2f_fs (got) values (test.h2f_f('2027-02-10 13:00 America/Toronto'));
delete from app_events where code = 'sales_form_follow_up' and payload ->> 'to' = 'h2f.form@gmail.example.test';
select test.throws('REQ-1500 forms: STOP by text: no email either', format('select app.email_answer_send(%L, %L, null, null, %L)', test.id('h2f_admin'), 'h2f.form@gmail.example.test', 'The van is free on Friday.'), '%may not go to this address%');
update phone_threads set opted_out_at = null where number = '+14165550181';
-- what they get: the unsubscribe link, never "you wrote to us"; the text says who, where and how to stop, once
select app.email_answer_send(test.id('h2f_admin'), 'h2f.form@gmail.example.test', 'Sam Test', null, 'The van is free on Friday.');
create temp table h2f_ev as select id from app_events where processed_at is null and code <> 'sales_form_follow_up';   -- only this one is turned into an email here
update app_events set processed_at = now() where id in (select id from h2f_ev);
select app.process_events(1000);
update app_events set processed_at = null where id in (select id from h2f_ev);
select test.eq('REQ-1500 forms: the email is an offer email with its unsubscribe link', (select string_agg(concat_ws(':', o.code, o.category, o.status, o.unsubscribe_token is not null, o.payload ->> 'unsubscribe_url' like '%' || o.unsubscribe_token || '%', o.payload ->> 'answer_text'), ',')
  from notification_outbox o where o.to_address = 'h2f.form@gmail.example.test' and o.payload ->> 'answer_text' like '%Friday%'), 'sales_form_follow_up:marketing:queued:t:t:The van is free on Friday.');
select test.eq('REQ-1500 forms: the text names us, our page and STOP, once', (app.api_text_send(test.id('h2f_admin'), '{"to": "+14165550181", "body": "The van is free: carmacars.ca/cars/van"}') ->> 'body') || ' | ' || app.text_with_stop(app.text_with_stop('It is CarmaCars. Hi.')),
  'CarmaCars: The van is free: carmacars.ca/cars/van Reply STOP to get no more texts. carmacars.ca/contact | It is CarmaCars. Hi. Reply STOP to get no more texts. carmacars.ca/contact');
-- an account that only looked gets the same email from an agent; a person who asked us gets a plain answer
create temp table h2f_by as select app.api_msg_reply(test.id('h2f_admin'), jsonb_build_object('convo', 'r:' || test.id('renter:h2f_r73'), 'by', 'portal', 'body', 'The Malibu is free this weekend.')) ->> 'by' as got;
insert into h2f_fs (got) values ((select got from h2f_by) || ':' || (select count(*) from app_events where code = 'sales_form_follow_up' and payload ->> 'answer' like 'The Malibu%') || ':' || (select count(*) from app.msg_items_raw('r:' || test.id('renter:h2f_r73'), 10) i where i.body like 'The Malibu%'));
select test.h2f_ftext('2027-02-10 12:00 America/Toronto', 'in');
insert into h2f_fs (got) values (app.asked_us_nothing('t:+14165550181')::text || ',' || app.asked_us_nothing('e:h2f.form@gmail.example.test')::text || ',' || app.asked_us_nothing('e:' || (select lower(email) from renters where id = test.id('renter:h2f_r71')))::text || ',' || app.asked_us_nothing('e:nobody.h2f@gmail.example.test')::text || ',' || split_part(test.h2f_f('2027-02-10 13:00 America/Toronto'), ':', 2));
select test.eq('REQ-1500 forms: one stop ends both; an account that only looked gets the offer email; who wrote or booked is answered as before', (select string_agg(got, ' / ' order by n) from h2f_fs), 'nobody / nobody / email:1:1 / false,false,false,false,waits for our answer');
insert into agent_escalations (role, source, source_ref, title, status, claimed_by) select 'sales', 'routine', 'chase:l:' || id || '@x', 'Follow up a form that was not sent', 'running', test.id('h2f_admin') from leads where name = 'h2f form' and merged_into is null limit 1;
select test.ok('REQ-1500 forms: the follow-up of a form carries the way to stop also when they wrote to us before, and only in that run',
  app.carries_stop(test.id('h2f_admin'), 't:+14165550181') and app.carries_stop(test.id('h2f_admin'), 'e:h2f.form@gmail.example.test') and not app.carries_stop(test.id('renter:h2f_r71'), 't:+14165550181'));
delete from agent_escalations where source_ref like 'chase:%';
update users set phone = null where id = test.id('h2f_admin');
delete from phone_outbox where to_number = '+14165550181';
update leads set status = 'closed', closed_reason = 'test' where name like 'h2f form%';
delete from insurer_adjusters where email = 'claims@h2fins.example.test';
-- REQ-1553 (8003): a call that a person answered gives an agent its steps, a car owner is followed up as an owner, and nobody is left without an answer
update agent_escalations set status = 'done', finished_at = now() where status in ('queued', 'running');
create function test.h2f_call(tel text, r text, dir text, t timestamptz, said text, steps jsonb default '[]', us text default 'Well, thank you.', mins integer default 4) returns void language plpgsql as $f$
declare v_t uuid;
begin
  insert into phone_threads (number, renter_id, match_kind, last_at) values (tel, test.id('renter:' || r), case when r is null then 'unknown' else 'renter' end, t) on conflict (number) do update set last_at = excluded.last_at returning id into v_t;
  insert into phone_activity (thread_id, renter_id, kind, direction, quo_id, started_at, answered_at, ended_at, duration_seconds, staff_user_id, quo_summary, next_steps, transcript)
  values (v_t, test.id('renter:' || r), 'call', dir, 'h2f' || md5(tel || t), t, t, t + make_interval(mins => mins), mins * 60, test.id('h2f_admin'), jsonb_build_array(said), steps, jsonb_build_array(jsonb_build_object('who', 'us', 'text', us)));
end $f$;
create function test.h2f_calls(t timestamptz) returns text language sql as $f$
  select app.call_steps_sweep(t); select coalesce(string_agg(concat_ws(':', right(h.number, 4), e.role, e.detail like 'AFTER A CALL%(an Admin)%What was said:%'), ',' order by h.number), 'none')
    from agent_escalations e join phone_threads h on split_part(substr(e.source_ref, 6), '@', 1) in ('r:' || h.renter_id, 'p:' || h.id) where e.source_ref like 'call:%' and e.status = 'queued' $f$;
select test.h2f_call('+14165550176', 'h2f_r71', 'in', '2031-05-06 18:50 America/Toronto', 'They take the Ram at the same price.', '["Change the booking to the Ram."]');
select test.h2f_call('+14165550191', null, 'in', '2031-05-06 18:40 America/Toronto', 'They asked which SUV is available on Friday.');
select test.h2f_call('+14165550192', null, 'out', '2031-05-06 18:40 America/Toronto', 'The officer said the car stays there.', '["Call the sergeant."]');
select test.h2f_call('+18885550193', null, 'in', '2031-05-06 18:40 America/Toronto', 'A company offered a service.', '["Call them back."]');
select test.h2f_call('+14165550194', 'h2f_r73', 'in', '2031-05-06 18:40 America/Toronto', 'They said thanks.');
select test.h2f_call('+14165550195', null, 'in', '2031-05-03 18:40 America/Toronto', 'They asked for a van.');
insert into phone_activity (thread_id, kind, direction, body, started_at, sent_by, sms_kind) select id, 'text', 'out', 'The van is $90 a day for your days.', '2031-05-04 10:00 America/Toronto', test.id('h2f_admin'), 'staff' from phone_threads where number = '+14165550195';
-- a short call after it hides nothing; after a person of ours texts, two hours are theirs
select test.h2f_call('+14165550176', 'h2f_r71', 'in', '2031-05-06 18:56 America/Toronto', 'They are outside.', mins => 1);
select test.h2f_call('+14165550197', null, 'in', '2031-05-06 18:40 America/Toronto', 'They asked for a truck.');
insert into phone_activity (thread_id, kind, direction, body, started_at) select id, 'text', 'out', 'The truck is $90 a day.', '2031-05-06 18:46 America/Toronto' from phone_threads where number = '+14165550197';
create temp table h2f_cs (n serial, got text);
insert into h2f_cs (got) values (test.h2f_calls('2031-05-06 18:55 America/Toronto')), (test.h2f_calls('2031-05-06 19:05 America/Toronto')), (test.h2f_calls('2031-05-06 23:05 America/Toronto'));
update agent_escalations set status = 'done', finished_at = now() where source_ref like 'call:%';
insert into h2f_cs (got) values (test.h2f_calls('2031-05-07 09:05 America/Toronto'));
select test.eq('REQ-1553: each answered call with something to do is one item, minutes later; not the police we called, a toll-free number, a plain thank you, or a call we wrote after',
  (select string_agg(got, ' / ' order by n) from h2f_cs), '0191:sales:t / 0176:sales:t,0191:sales:t / 0176:sales:t,0191:sales:t / none');
delete from agent_escalations where source_ref like 'call:%';
-- the call itself keeps agents away for two hours; the item that came of it may write, one made before the call may not
update phone_activity set started_at = now() - interval '20 minutes', answered_at = now() - interval '20 minutes', ended_at = now() - interval '15 minutes' where thread_id = (select id from phone_threads where number = '+14165550195') and kind = 'call';
create temp table h2f_cg (n serial, got boolean);
insert into h2f_cg (got) values (app.person_has_them('+14165550195'));
insert into agent_escalations (role, source, source_ref, title, status, claimed_by, claimed_at, created_at) values ('sales', 'routine', 'call:p:' || (select id from phone_threads where number = '+14165550195') || '@1', 'x', 'running', test.id('h2f_admin'), now(), now() - interval '10 minutes');
insert into h2f_cg (got) values (app.person_has_them('+14165550195')), (app.agent_person_asked(array['t:+14165550195'])), (app.agent_person_asked(array['t:+14165550176']));
update agent_escalations set created_at = now() - interval '1 hour' where source_ref like 'call:%';
insert into h2f_cg (got) values (app.person_has_them('+14165550195'));
select test.eq('REQ-1553: only the item of that call may write within two hours of it', (select string_agg(got::text, ',' order by n) from h2f_cg), 'true,false,true,false,true');
delete from agent_escalations where source_ref like 'call:%';
delete from phone_activity where thread_id in (select id from phone_threads where number in ('+14165550191', '+14165550176', '+14165550192', '+18885550193', '+14165550194', '+14165550195', '+14165550197'));
-- whose words are a car owner's
select test.eq('REQ-1553: whose words are a car owner''s', (select string_agg(left(app.owner_words(x)::text, 1), '' order by n) from unnest(array[
  'Hello, I recently came across your vehicle owner program.', 'I want to list my 2022 Honda car with you', 'Can you manage my vehicle for me?', 'I would like to put my Civic on your platform', 'I am planning to purchase a new vehicle for your business',
  'My car is in the shop, I need a rental', 'Do you have a van in your fleet?', 'I want to buy the car in your fleet', 'Can I rent a car for a week?', 'Who is the owner of this car?',
  'Can I purchase the extra insurance for the rental with your company?', 'I have trouble managing my booking for the car', 'Add a child seat to the car in your program', 'Please add my wife to the booking on the platform']) with ordinality u(x, n)), 'tttttfffffffff');
insert into leads (kind, name, email, message, source, created_at) values ('contact', 'h2f owner a', 'h2f.owner@gmail.example.test', 'I want to list my 2022 Honda car with you', 'email', '2027-02-02 09:00 America/Toronto');
insert into leads (kind, name, email, message, source, created_at) values ('contact', 'h2f owner b', 'h2f.owner@gmail.example.test', 'Thanks, and who pays for the tires?', 'email', '2027-02-02 09:30 America/Toronto'),
  ('contact', 'h2f owner c', 'h2f.ownerc@gmail.example.test', 'My car is in the shop, I need a rental', 'email', '2027-02-02 09:00 America/Toronto'),
  ('contact', 'h2f owner e', 'h2f.owner@gmail.example.test', 'How much is the Civic for Friday? I want to rent it', 'email', '2027-02-02 09:40 America/Toronto'),
  ('owner_program', 'h2f owner d', 'h2f.ownerd@gmail.example.test', 'I will not proceed without a guarantee.', 'web', '2027-02-02 09:00 America/Toronto');
select test.eq('REQ-1553: an email about their own car is an owner lead in any inbox, and so is the next one', (select string_agg(right(name, 1) || ':' || kind, ',' order by name) from leads where name like 'h2f owner%'), 'a:owner_program,b:owner_program,c:contact,d:owner_program,e:contact');
create function test.h2f_own(t timestamptz) returns text language sql as $f$ select coalesce(string_agg(concat_ws(':', right(l.name, 1), c.grp, c.state, c.runs || ' of ' || c.of_runs), ',' order by l.name), 'nobody') from app.chase_rows(t) c join leads l on c.convo = 'l:' || l.id where l.name like 'h2f owner%' and l.name <> 'h2f owner c' $f$;
create temp table h2f_ow (n serial, got text);
insert into app_events (code, entity, payload, created_at) values ('sales_lead_reply', 'leads', jsonb_build_object('to', 'h2f.owner@gmail.example.test', 'answer', 'You pay for tires.', 'by', test.id('h2f_admin')), '2027-02-02 10:00 America/Toronto');
insert into h2f_ow (got) values (regexp_replace(test.h2f_own('2027-02-02 12:30 America/Toronto'), '^.', 'x')), (regexp_replace(test.h2f_own('2027-02-04 12:30 America/Toronto'), '^.', 'x'));
select app.agent_chase('2027-02-04 12:30 America/Toronto');
insert into h2f_ow (got) select e.title || ':' || (e.detail like '%CAR OWNER%Never a rental car%') || ':' || (e.detail like '%we need them booked%') from agent_escalations e where e.source_ref in (select 'chase:l:' || id || '@2027-02-04' from leads where name like 'h2f owner%' and name <> 'h2f owner c');
update leads set pipeline_stage = 'applied' where name like 'h2f owner%';
insert into h2f_ow (got) values (test.h2f_own('2027-02-04 12:30 America/Toronto'));
select test.eq('REQ-1553: an owner lead gets up to four follow-ups, as an owner, never after a no or once they applied', (select string_agg(got, ' / ' order by n) from h2f_ow),
  'x:owner:resting:0 of 4 / x:owner:due:0 of 4 / Follow up a car owner:true:false / nobody');
delete from agent_escalations where source_ref like 'chase:%'; update leads set status = 'closed', closed_reason = 'test' where name like 'h2f owner%';
-- three hours after their words an agent read it and nobody answered: the other agent looks once
insert into phone_threads (number, last_at) values ('+14165550196', now());
insert into phone_activity (thread_id, kind, direction, quo_id, body, started_at) select id, 'text', 'in', 'h2f8003w', 'Is the Jetta still $60 a day?', '2031-05-06 09:00 America/Toronto' from phone_threads where number = '+14165550196';
create function test.h2f_wait(t timestamptz) returns text language sql as $f$ select app.no_answer_sweep(t); select coalesce(string_agg(e.role, ','), 'none') from agent_escalations e where e.source_ref like 'wait:p:' || (select id from phone_threads where number = '+14165550196') || '@%' $f$;
create temp table h2f_wt (n serial, got text);
insert into h2f_wt (got) values (test.h2f_wait('2031-05-06 13:00 America/Toronto'));
insert into agent_escalations (role, source, source_ref, title, status, created_at, finished_at, outcome) select 'sales', 'inbox', 'p:' || id || '@1', 'x', 'done', '2031-05-06 09:05 America/Toronto', '2031-05-06 09:06 America/Toronto', 'A person is on it' from phone_threads where number = '+14165550196';
insert into h2f_wt (got) values (test.h2f_wait('2031-05-06 11:00 America/Toronto')), (test.h2f_wait('2031-05-06 13:00 America/Toronto')), (test.h2f_wait('2031-05-06 14:00 America/Toronto'));
select test.eq('REQ-1553: still no answer after three hours and a finished run: one more, once (here only Sales is on)', (select string_agg(got, ' / ' order by n) from h2f_wt), 'none / none / sales / sales');
delete from agent_escalations where source_ref like 'wait:%' or title = 'x'; delete from phone_activity where quo_id = 'h2f8003w';
-- REQ-1501 (7907): the chat writes up to four times, each time something else, never on a payment page
select test.ok('REQ-1501: four different chat messages, a welcome back, and none on a payment page or after the fourth',
  (select count(distinct public.chat_greeting('/cars', i) ->> 'text') = 4 from generate_series(1, 4) i) and public.chat_greeting('/cars', 1, true) ->> 'text' ilike 'welcome back%'
  and public.chat_greeting('/cars', 5) ->> 'text' is null and public.chat_greeting('/pay/x', 2) ->> 'text' is null and public.chat_greeting('/cars') ->> 'text' is not null);
update agent_roles r set user_id = s.user_id, enabled = s.enabled from h2f_sales s where r.role = 'sales';

-- ---------------------------------------------------------------- 6b. "Book right away" for a first-time renter (7790, REQ-1420)
create function test.h2f_say(b text) returns text language sql as $f$ select (x ->> 'book_now') || '|' || (x ->> 'next_step') || '|' || (x ->> '_url')
  from app.notification_payload('renter_request_received', jsonb_populate_record(null::app_events, jsonb_build_object('id', 1, 'code', 'renter_request_received', 'entity', 'booking', 'entity_id', test.id('booking:' || b), 'payload', '{}'::jsonb)), '{"audience": "renter", "name": "Maya Test"}') x $f$;
create function test.h2f_left(b text) returns text language sql as $f$ select (w ->> 'state') || ':' || coalesce((select string_agg(i ->> 'key' || '=' || (i ->> 'state'), ',' order by n) from jsonb_array_elements(w -> 'items') with ordinality t(i, n) where i ->> 'state' <> 'done'), '')
  from app.request_instant_path(test.id('booking:' || b)) w $f$;
create function test.h2f_photo(b text, k text) returns void language plpgsql as $f$
declare d uuid := gen_random_uuid(); v_b uuid := test.id('booking:' || b);
begin
  insert into documents (id, kind, storage_bucket, storage_path, booking_id) values (d, (case k when 'licence_front' then 'id_front' when 'licence_back' then 'id_back' else 'face_photo' end)::document_kind, 'identity', 'h2f/' || d, v_b);
  insert into verification_uploads (booking_id, driver_id, kind, document_id) values (v_b, (select driver_id from booking_drivers where booking_id = v_b and role = 'renter'), k, d);
end $f$;
select test.mk_renter('h2f_r4');
update renters set identity_status = 'not_started' where id = test.id('renter:h2f_r4');
select test.mk_booking('H2F-RQ6', 'H2FA', 'h2f_r4', test.h2ft(interval '70 days'), test.h2ft(interval '72 days'), 'requested');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, licence_expiry, age_at_pickup, age_band) values (test.id('booking:H2F-RQ6'), test.id('driver:h2f_r4'), 'renter', 'H2f R4', date '1990-05-05', date '2035-01-01', 36, '26_plus');
select test.eq('a new renter: the address, the licence and the selfie are left', test.h2f_left('H2F-RQ6'), 'todo:address=missing,licence=missing,selfie=missing');
select test.eq('...and the notice says so and opens that step', test.h2f_say('H2F-RQ6'), 'true|Final step to book right away: finish your profile and your request turns into an offer by itself.|https://carmacars.ca/account/bookings/H2F-RQ6/verify');
update renters set address_line1 = '3 Example Street', city = 'Toronto', postal_code = 'M5V 1A1' where id = test.id('renter:h2f_r4');
select test.h2f_photo('H2F-RQ6', 'licence_front');
select test.h2f_photo('H2F-RQ6', 'licence_back');
select test.h2f_photo('H2F-RQ6', 'selfie');
select test.eq('all sent: the licence is being checked, and it stays a request', test.h2f_left('H2F-RQ6') || '/' || split_part(test.h2f_say('H2F-RQ6'), '.', 1) || '/' || (select status from bookings where booking_number = 'H2F-RQ6'), 'checking:licence=checking/false|We are checking your licence/requested');
select test.eq('another person reads nothing about it, and cannot turn it', coalesce(public.server_request_instant_path('H2F-RQ6', (select user_id from renters where id = test.id('renter:h2f_r3')))::text, 'nothing'), 'nothing');
select test.throws('...the button is for the renter of the booking', format('select public.renter_request_book_now(%L, %L)', test.id('booking:H2F-RQ6'), (select user_id from renters where id = test.id('renter:h2f_r3'))), '%for the renter of the booking%');
-- the ID a person must look at first: no offer by itself, and nothing promised (each is put back)
insert into id_reviews (booking_id, driver_id, front_upload, back_upload, selfie_upload, face, decision)
select u.booking_id, u.driver_id, u.id, u.id, u.id, 'different', 'person' from verification_uploads u where u.booking_id = test.id('booking:H2F-RQ6') and u.kind = 'selfie' and u.status = 'submitted';
create temp table h2f_doubt as select test.h2f_left('H2F-RQ6') as face;
delete from id_reviews where booking_id = test.id('booking:H2F-RQ6');
select test.mk_booking('H2F-RQA', 'H2FA', 'h2f_r4', test.h2ft(interval '110 days'), test.h2ft(interval '112 days'), 'requested');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, licence_expiry, age_at_pickup, age_band) values (test.id('booking:H2F-RQA'), test.id('driver:h2f_r4'), 'renter', 'H2f R4', date '1990-05-05', date '2035-01-01', 36, '26_plus');
select test.h2f_photo('H2F-RQA', 'selfie');
update verification_uploads set status = 'rejected', reject_reason = 'Another person', reviewed_by = test.id('h2f_admin'), reviewed_at = now() where booking_id = test.id('booking:H2F-RQA') and kind = 'selfie';
alter table h2f_doubt add refused text, add other text;
update h2f_doubt set refused = test.h2f_left('H2F-RQ6');
update verification_uploads set status = 'submitted', reject_reason = null, reviewed_by = null, reviewed_at = null where booking_id = test.id('booking:H2F-RQA') and kind = 'selfie';
update drivers set licence_number = 'A1234-56789-01234' where id = test.id('driver:h2f_r4');
update drivers set licence_number = 'a1234 56789 01234', is_account_holder = true where id = test.id('driver:h2f_r2');
update renters set is_blocked = true where id = test.id('renter:h2f_r2');
update h2f_doubt set other = test.h2f_left('H2F-RQ6');
update renters set is_blocked = false where id = test.id('renter:h2f_r2');
select test.eq('a selfie the face check doubts, one a person refused on another request, or the licence of a blocked renter: a person looks first',
  (select concat_ws('|', face, refused, other) from h2f_doubt), 'no:|no:|no:');
select test.ok('...and with the doubt gone the request goes on as before', test.h2f_left('H2F-RQ6') like 'checking:%');
update verification_uploads set status = 'approved', auto_approved_at = now(), reviewed_at = now() where booking_id = test.id('booking:H2F-RQ6') and kind <> 'selfie';
select test.eq('the website approved the licence: the request is an instant booking to approve, no person needed; the ID stays unverified for the handover',
  (select b.status::text || ':' || b.instant_book || ':' || r.identity_status from bookings b join renters r on r.id = b.renter_id where b.booking_number = 'H2F-RQ6'), 'offered:true:not_started');
select test.eq('...and Book instantly on a new car still asks for the verified ID', app.instant_book_check(test.id('renter:h2f_r4')) ->> 'reason', 'The licence is not verified');
select test.mk_booking('H2F-RQ9', 'H2FA', 'h2f_r3', test.h2ft(interval '100 days'), test.h2ft(interval '102 days'), 'requested');
insert into booking_info_requests (booking_id, question, asked_by, reply_by) select test.id('booking:H2F-RQ9'), 'Which airport?', (select user_id from user_roles where role = 'admin' limit 1), now() + interval '1 day';
select test.eq('our team waits for an answer: no offer goes by itself', (app.request_to_instant(test.id('booking:H2F-RQ9')) ->> 'reason') || ':' || (select status from bookings where booking_number = 'H2F-RQ9'), 'A person has to confirm something first:requested');
update booking_info_requests set status = 'closed', closed_reason = 'test' where booking_id = test.id('booking:H2F-RQ9');
update vehicles set exit_date = (test.h2ft(interval '101 days'))::date where id = (select vehicle_id from bookings where booking_number = 'H2F-RQ9');
select test.eq('...nor for a car that leaves before the return', app.request_to_instant(test.id('booking:H2F-RQ9')) ->> 'reason', 'This car is booked by request');
update vehicles set exit_date = null where id = (select vehicle_id from bookings where booking_number = 'H2F-RQ9');
select test.mk_booking('H2F-RQ7', 'H2FA', 'h2f_r3', test.h2ft(interval '80 days'), test.h2ft(interval '82 days'), 'requested');
select test.eq('a complete profile that chose Request: nothing left, one press', test.h2f_left('H2F-RQ7') || ':' || (select status from bookings where booking_number = 'H2F-RQ7'), 'ready::requested');
select test.mk_booking('H2F-ONC', 'H2FO', 'h2f_r3', test.h2ft(interval '80 days'), test.h2ft(interval '82 days'), 'requested');
select test.eq('...but nothing is promised, and no offer goes by itself, for a car still onboarding', test.h2f_left('H2F-ONC') || '/' || split_part(test.h2f_say('H2F-ONC'), '|', 1) || '/' || (app.request_to_instant(test.id('booking:H2F-ONC')) ->> 'reason'), 'no:/false/This car is booked by request');
select public.renter_request_book_now(test.id('booking:H2F-RQ7'), (select user_id from renters where id = test.id('renter:h2f_r3')));
select test.eq('...the press makes the offer; nothing is accepted for them', (select status::text || ':' || (offer_approved_version is null) from bookings where booking_number = 'H2F-RQ7'), 'offered:true');
select test.mk_booking('H2F-RQ8', 'H2FA', 'h2f_r3', test.h2ft(interval '90 days'), test.h2ft(interval '92 days'), 'requested');
update renters set is_blocked = true where id = test.id('renter:h2f_r3');
select test.eq('a renter who cannot: never promised, the page and the notice say a person answers', test.h2f_left('H2F-RQ8') || '|' || test.h2f_say('H2F-RQ8'), 'no:|false|A salesperson will send you an offer.|https://carmacars.ca/account/bookings/H2F-RQ8/request');
update renters set is_blocked = false where id = test.id('renter:h2f_r3');

-- a renter whose ID was verified before, and a licence that is not good any more: a new photo is asked for, and it is looked at first
select test.mk_booking('H2F-RQB', 'H2FA', 'h2f_r3', test.h2ft(interval '120 days'), test.h2ft(interval '122 days'), 'requested');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, licence_expiry, age_at_pickup, age_band) values (test.id('booking:H2F-RQB'), test.id('driver:h2f_r3'), 'renter', 'H2f R3', date '1990-05-05', date '2035-01-01', 36, '26_plus');
create temp table h2f_known (n serial, step text, got text);
insert into h2f_known (step, got) select 'valid', test.h2f_left('H2F-RQB');
insert into request_claims (booking_id, claimed_by, expires_at) values (test.id('booking:H2F-RQB'), test.id('h2f_admin'), now() + interval '10 minutes');
insert into h2f_known (step, got) select 'claimed', app.request_to_instant(test.id('booking:H2F-RQB')) ->> 'reason';
delete from request_claims where booking_id = test.id('booking:H2F-RQB');
update bookings set notes = concat_ws(E'\n', notes, 'Only a person writes to this renter') where booking_number = 'H2F-RQB';
insert into h2f_known (step, got) select 'person only', app.request_to_instant(test.id('booking:H2F-RQB')) ->> 'reason';
update bookings set notes = null where booking_number = 'H2F-RQB';
update booking_drivers set licence_expiry = date '2020-01-01' where booking_id = test.id('booking:H2F-RQB');
insert into h2f_known (step, got) select 'expired', test.h2f_left('H2F-RQB');
select test.h2f_photo('H2F-RQB', 'licence_front');
select test.h2f_photo('H2F-RQB', 'licence_back');
insert into h2f_known (step, got) select 'new photos, old date', test.h2f_left('H2F-RQB');
update booking_drivers set licence_expiry = date '2036-01-01' where booking_id = test.id('booking:H2F-RQB');
insert into h2f_known (step, got) select 'new photos, nobody looked', test.h2f_left('H2F-RQB') || ' ' || (select status from bookings where booking_number = 'H2F-RQB');
update verification_uploads set status = 'rejected', reject_reason = 'Blurred', reviewed_by = test.id('h2f_admin'), reviewed_at = now() where booking_id = test.id('booking:H2F-RQB') and kind = 'licence_front';
insert into h2f_known (step, got) select 'refused', test.h2f_left('H2F-RQB');
select test.eq('a verified renter: the licence on file counts only while it is valid, and a new photo of it waits until it is approved; a claimed request and a renter only a person writes to wait too',
  (select string_agg(step || ': ' || got, ' / ' order by n) from h2f_known),
  'valid: ready: / claimed: A salesperson is answering this request / person only: Only a person writes to this renter / expired: todo:licence=missing / new photos, old date: todo:licence=checking,licence_expiry=missing'
  || ' / new photos, nobody looked: checking:licence=checking requested / refused: todo:licence=again');
-- an older request: its photos were sent before this release, so an approval alone sends nothing; the date saved last does
update verification_uploads set status = 'submitted', reject_reason = null, reviewed_by = null, reviewed_at = null, uploaded_at = now() - interval '400 days' where booking_id = test.id('booking:H2F-RQB');
update verification_uploads set status = 'approved', auto_approved_at = now(), reviewed_at = now() where booking_id = test.id('booking:H2F-RQB');
select test.eq('an older request whose photos are approved now keeps its button and gets no offer by itself', test.h2f_left('H2F-RQB') || (select status from bookings where booking_number = 'H2F-RQB'), 'ready:requested');
update booking_drivers set licence_expiry = date '2036-02-01' where booking_id = test.id('booking:H2F-RQB');
select test.eq('...the expiry date saved last makes the offer, and a message made after it says the offer is ready', (select status from bookings where booking_number = 'H2F-RQB') || '|' || split_part(test.h2f_say('H2F-RQB'), '|', 2),
  'offered|Your offer is ready: approve it, sign and pay to book the car.');

-- ---------------------------------------------------------------- 7. the connector asks for a deposit release only when there is one to give (7533, REQ-1084)
select test.ok('a deposit release asked for on a booking with no deposit held is refused in the preview',
  app.api_call(test.h2f_h('cc_live_h2f_full'), 'prepare_money_action', '{"kind": "deposit_release", "booking": "H2F-RQ3", "amount_cents": 10000, "reason": "Rental is over"}', 'test')::text like '%No deposit is held%');

-- the dated Program settings row the connector's confirm made goes; the row before it is restored (no setting left for other files)
-- (an earlier file may have left more than one dated row: every row of the start is kept, the rows this file made go)
delete from program_settings where id not in (select id from h2f_ps) and created_by = test.id('h2f_admin');
update program_settings s set offer_expiry_hours = o.h from h2f_oe o where s.id = o.id;
update program_settings s set api_access_enabled = p.e, api_calls_per_minute = p.n, instant_book_repeat_enabled = p.i, card_payments = p.c, e_transfer_email = p.t, cc_pay_institution_number = p.pi, cc_pay_transit_number = p.pt, cc_pay_account_number = p.pa from h2f_ps p where s.id = p.id;
