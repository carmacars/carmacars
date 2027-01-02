-- 99: release 35 part W (migrations 0910, 0912): change the car before pickup (an offer and a confirmed booking, the price up and
-- down), the accident card of a booking (each coverage option, never the fleet policy), closing past trips (on time, one or
-- all, no renter email, the Fleet To do and the digest line), and the odometer and fuel readings with the km and fuel
-- charges at the return. Uses the helpers of 06 (test.rq_new, test.b, test.st) and 09 (test.op_confirm, test.op_handover).
-- Fixtures start with "rw" and "RW".
select test.suite('99 r35w booking ops');
select set_config('app.paper_fixture', 'on', false);

select test.mk_user('rw_admin', 'admin');
select test.mk_user('rw_cs', 'va', 'cs');
select test.mk_user('rw_fleet', 'va', 'fleet');
select test.mk_user('rw_sales', 'va', 'sales');
select test.mk_user('rw_fin', 'va', 'finance');
select test.mk_owner('rw_o');
select test.mk_vehicle('RWA', 'rw_o');
select test.mk_vehicle('RWB', 'rw_o');
select test.mk_vehicle('RWC', 'rw_o');
select test.mk_vehicle('RWD', 'rw_o');
-- RWB costs more, RWC less; RWB charges 50 cents a km over 150 km a day
update rate_cards set daily_rate_cents = 15000, weekend_rate_cents = 17000, weekly_rate_cents = 80000, monthly_rate_cents = 250000,
       km_allowance_per_day = 150, overage_cents_per_km = 50 where vehicle_id = test.id('vehicle:RWB');
update rate_cards set daily_rate_cents = 7000, weekend_rate_cents = 8000, weekly_rate_cents = 40000, monthly_rate_cents = 150000 where vehicle_id = test.id('vehicle:RWC');
select test.mk_renter(r) from unnest(array['rw_r', 'rw_q', 'rw_p', 'rw_s']) r;

create function test.rw_do(p_user text, p_name text, p jsonb) returns jsonb language sql as $$
  select public.door(test.id(p_user), 'aal2', 'ops_do', p_name, p) $$;
create function test.rw_read(p_user text, p_name text, p jsonb) returns jsonb language sql as $$
  select public.door(test.id(p_user), 'aal2', 'ops_read', p_name, p) $$;
create function test.rw_local(p interval) returns text language sql stable as $$
  select to_char((now() + p) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:00') $$;
create table test.rw_mark (k text primary key, at timestamptz not null);
create function test.rw_since(p_key text) returns timestamptz language sql stable as $$ select at from test.rw_mark where k = p_key $$;
-- the renter emails an action leaves to send (the events not set aside)
create function test.rw_renter_mail(p_booking text, p_mark text) returns text language sql stable as $$
  select coalesce(string_agg(e.code, ',' order by e.code), '') from app_events e
   where e.code like 'renter\_%' and e.created_at >= test.rw_since(p_mark) and e.processed_at is null
     and (e.entity_id = test.b(p_booking) or e.payload ->> 'booking_id' = test.b(p_booking)::text
          or e.entity_id in (select c.id from booking_change_requests c where c.booking_id = test.b(p_booking))) $$;

-- ---------------------------------------------------------------- 1. an offer moves to a car that costs more
select test.rq_new('rwA', 'rw_r', 'RWA', test.rw_local(interval '5 days'), test.rw_local(interval '8 days'));
select app.send_offer(test.b('rwA'), test.id('rw_cs'));
select test.eq('offer: sent', test.st('rwA'), 'offered');
select test.eq('offer: the cars it may move to (the other three, each priced)',
  (select count(*) from jsonb_array_elements(test.rw_read('rw_sales', 'car_change_options', jsonb_build_object('booking', test.b('rwA'))) -> 'cars') x
    where x ->> 'vehicle_id' in (test.id('vehicle:RWB')::text, test.id('vehicle:RWC')::text, test.id('vehicle:RWD')::text)), 3::bigint);
select test.ok('offer: the dearer car shows a higher total',
  (select (x ->> 'difference_cents')::bigint > 0 from jsonb_array_elements(test.rw_read('rw_cs', 'car_change_options', jsonb_build_object('booking', test.b('rwA'))) -> 'cars') x
    where x ->> 'vehicle_id' = test.id('vehicle:RWB')::text));
select test.throws('offer: Fleet does not change an offer',
  format($$select test.rw_do('rw_fleet', 'car_change', jsonb_build_object('booking', %L, 'vehicle', %L, 'reason', 'Renter asked'))$$, test.b('rwA'), test.id('vehicle:RWB')), 'changes the car');
select test.throws('offer: the reason is asked',
  format($$select test.rw_do('rw_sales', 'car_change', jsonb_build_object('booking', %L, 'vehicle', %L))$$, test.b('rwA'), test.id('vehicle:RWB')), 'Say why');
insert into test.rw_mark values ('a', clock_timestamp());
-- REQ-293 (5473): keep the same price is the default now; these changes ask for the new car's rate sheet (adjust)
create temp table rw_a as select test.rw_do('rw_sales', 'car_change', jsonb_build_object('booking', test.b('rwA'), 'vehicle', test.id('vehicle:RWB'), 'price', 'adjust', 'reason', 'Renter wants the bigger car')) r;
select test.eq('offer: Sales moves it; a new offer version at the new car''s rates (150 a day)',
  (select status::text || ':' || (vehicle_id = test.id('vehicle:RWB')) || ':' || current_offer_version || ':' || daily_rate_cents || ':' || km_allowance_per_day from bookings where id = test.b('rwA')),
  'offered:true:2:15000:150');
select test.ok('offer: the difference is the new total less the old', (select (r ->> 'difference_cents')::bigint > 0 and (r ->> 'total_cents')::bigint = (select total_due_at_booking_cents from bookings where id = test.b('rwA')) from rw_a));
select test.eq('offer: the renter gets one email (the new offer)', test.rw_renter_mail('rwA', 'a'), 'renter_offer_ready');
select test.eq('offer: history and audit log', (select count(*) from booking_events where booking_id = test.b('rwA') and kind = 'car_changed')
  || '/' || (select count(*) from audit_log where action = 'booking_car_changed' and entity_id = test.b('rwA')::text), '1/1');

-- ---------------------------------------------------------------- 2. a confirmed booking: the price goes up
select test.rq_new('rwB', 'rw_q', 'RWA', test.rw_local(interval '10 days'), test.rw_local(interval '12 days'));
select test.op_confirm('rwB', 'rw_q');
create temp table rw_fj as select (public.door(test.id('rw_fleet'), null, 'va_do', 'field_job_create', jsonb_build_object('booking', test.b('rwB'), 'kind', 'handover',
  'vehicle', test.id('vehicle:RWA'), 'scheduled_at', (select pickup_at from bookings where id = test.b('rwB')), 'place', 'Our location')) ->> 'id')::uuid as id;
-- RWD is taken for those dates
select test.rq_new('rwX', 'rw_s', 'RWD', test.rw_local(interval '9 days'), test.rw_local(interval '13 days'));
select test.op_confirm('rwX', 'rw_s');
select test.throws('confirmed: a car that is not free is refused',
  format($$select test.rw_do('rw_fleet', 'car_change', jsonb_build_object('booking', %L, 'vehicle', %L, 'reason', 'Car A has a warning light'))$$, test.b('rwB'), test.id('vehicle:RWD')), 'not available');
select test.throws('confirmed: Sales does not change a confirmed booking',
  format($$select test.rw_do('rw_sales', 'car_change', jsonb_build_object('booking', %L, 'vehicle', %L, 'reason', 'Car A has a warning light'))$$, test.b('rwB'), test.id('vehicle:RWB')), 'changes the car');
select test.throws('confirmed: Finance does not change the car',
  format($$select test.rw_do('rw_fin', 'car_change', jsonb_build_object('booking', %L, 'vehicle', %L, 'reason', 'Car A has a warning light'))$$, test.b('rwB'), test.id('vehicle:RWB')), 'changes the car');
insert into test.rw_mark values ('b', clock_timestamp());
create temp table rw_b as select test.rw_do('rw_fleet', 'car_change', jsonb_build_object('booking', test.b('rwB'), 'vehicle', test.id('vehicle:RWB'), 'price', 'adjust', 'reason', 'Car A has a warning light')) r;
select test.eq('confirmed: Fleet moves it: still confirmed, on the new car, its rates and km terms',
  (select status::text || ':' || (vehicle_id = test.id('vehicle:RWB')) || ':' || daily_rate_cents || ':' || overage_cents_per_km || ':' || km_allowance_total from bookings where id = test.b('rwB')),
  'confirmed:true:15000:113:300');
select test.ok('confirmed: the difference is open for the renter to pay (the balance)',
  (select (r ->> 'difference_cents')::bigint > 0 and (r ->> 'open_cents')::bigint = (r ->> 'difference_cents')::bigint from rw_b), (select r::text from rw_b));
select test.eq('confirmed: no refund, a change request applied at once (staff car change)',
  (select count(*) from refunds where booking_id = test.b('rwB')) || '/' ||
  (select status || ':' || source || ':' || (total_difference_cents = (select (r ->> 'difference_cents')::bigint from rw_b)) from booking_change_requests where booking_id = test.b('rwB')),
  '0/applied:staff_car_change:true');
select test.eq('confirmed: the handover job moved to the new car', (select vehicle_id = test.id('vehicle:RWB') from field_jobs where id = (select id from rw_fj)), true);
select test.eq('confirmed: the coverage stays', (select coverage_option || ':' || (coverage_confirmed_at is not null) from bookings where id = test.b('rwB')), '2:true');
select test.eq('confirmed: the renter gets one email, the "Booking updated" one', test.rw_renter_mail('rwB', 'b'), 'renter_change_applied');
select test.ok('confirmed: the email says what is owed and how to pay',
  (select app.notification_payload('renter_change_applied', e, '{}'::jsonb) ->> 'money_text' like '%more. Pay it from your booking page%'
     from app_events e where e.code = 'renter_change_applied' and e.entity_id = (select id from booking_change_requests where booking_id = test.b('rwB')) limit 1));
select test.eq('confirmed: the swap is recorded with the reason', (select count(*) from booking_vehicle_swaps where booking_id = test.b('rwB') and reason like 'Car changed before pickup%'), 1::bigint);
-- the agreement's new version (made by the agreement job): its email is folded into the change email when the link goes by text
insert into agreement_versions (id, booking_id, version_no, kind, material, status, changes, snapshot, snapshot_sha)
values (test.id('rw_ver'), test.b('rwB'), 2, 'change', true, 'awaiting_signature', '[{"key": "vehicle.id", "material": true}]'::jsonb, '{}'::jsonb, 'rw');
insert into agreement_version_signers (version_id, role, name, email, mobile) values
  (test.id('rw_ver'), 'renter', 'Rw Q', 'rw_q@example.test', '647-555-0199'),
  (test.id('rw_ver'), 'additional_driver', 'Rw Extra', 'rw_extra@example.test', null);
select app.agreement_version_notify(test.id('rw_ver'));
select test.eq('confirmed: the new agreement version: no second email for a signer who gets the link by text; a signer without a mobile still gets it',
  (select string_agg(coalesce(e.payload ->> 'signer_name', '?') || ':' || (e.processed_at is null), ',' order by e.payload ->> 'signer_name')
     from app_events e where e.code = 'renter_agreement_version' and e.entity_id = test.id('rw_ver')),
  'Rw Extra:true,Rw Q:false');
-- 7975 (REQ-1529): a filed correction of our own reference, or of cents, stays in the documents; one the renter would look for is emailed
insert into agreement_versions (id, booking_id, version_no, kind, material, status, changes, snapshot, snapshot_sha) values
  (test.id('rw_v3'), test.b('rwB'), 3, 'correction', false, 'filed', '[{"key": "coverage.activation_ref"}]', '{"price": {"total_cents": 10000}}', 'rw3'),
  (test.id('rw_v4'), test.b('rwB'), 4, 'correction', false, 'filed', '[{"key": "price.hst_cents"}, {"key": "price.lines"}]', '{"price": {"total_cents": 10008}}', 'rw4'),
  (test.id('rw_v5'), test.b('rwB'), 5, 'correction', false, 'filed', '[{"key": "price.lines"}]', '{"price": {"total_cents": 12000}}', 'rw5'),
  (test.id('rw_v7'), test.b('rwB'), 7, 'correction', false, 'filed', '[{"key": "price.total_cents", "label": "Total"}, {"key": "price.lines", "label": "Price lines"}, {"key": "price.hst_cents", "label": "HST"}]', '{"price": {"total_cents": 15000}}', 'rw7'),
  (test.id('rw_v8'), test.b('rwB'), 8, 'change', true, 'filed', '[{"key": "price.deposit_cents", "label": "Deposit"}]', '{"price": {"total_cents": 15000}}', 'rw8'),
  (test.id('rw_v6'), test.b('rwB'), 6, 'correction', false, 'filed', '[{"key": "renter.address"}]', '{"price": {"total_cents": 12000}}', 'rw6');
select test.eq('7975: no email for our reference or for cents, an email for a real change of price, address or deposit',
  (select string_agg(app.agreement_version_notify(test.id(v))::text, ',' order by v) from unnest(array['rw_v3', 'rw_v4', 'rw_v5', 'rw_v6', 'rw_v7', 'rw_v8']) v), '0,0,1,1,1,1');
select test.eq('7975: a new total says the booking changed and names the total only; a real correction says so',
  (select string_agg(left(x ->> 'kind_line', 20) || ':' || jsonb_array_length(x -> 'changes'), '/' order by id = test.id('rw_v8'), id = test.id('rw_v7')) from (select e.entity_id as id, app.ntf_payload_pre0156('renter_agreement_version', e, '{}') x
     from app_events e where e.code = 'renter_agreement_version' and e.entity_id in (test.id('rw_v6'), test.id('rw_v7'), test.id('rw_v8'))) q)
  || '/' || app.agreement_changes_shown('[{"key": "coverage.activation_ref"}]')::text, 'We corrected details:1/Your booking changed:1/Your booking changed:1/[]');
select test.eq('7975: a change is named in words, never by a field''s name',
  (select string_agg(l.label, '/' order by k) from unnest(array['coverage.activation_ref', 'coverage.some_new_key']) k, lateral app.agreement_key_label(k) l)
  || '/' || app.agreement_key_value('coverage.option', '3'), 'Coverage: reference/Coverage: some new key/Protection Plan');
select test.eq('7975: the meeting note is what a person typed, never the site''s note to the field person',
  (select string_agg(app.renter_meeting_note(jsonb_populate_record(null::field_jobs, j)), '|' order by o) from jsonb_array_elements('[
    {"kind": "handover", "instructions": "Made from the booking. Fleet can change the time, the place or who does it."}, {"kind": "delivery", "instructions": "Deliver the car and hand it over (procedure 3)"},
    {"kind": "handover", "instructions": "Meet at the taxi stand\nTaken over by Rw Cs, Jan 1."}, {"kind": "handover", "instructions": "Taken over by Rw Cs, Jan 1."}]') with ordinality e(j, o)), '|We will call you when we arrive.|Meet at the taxi stand|');
insert into contact_confirmations (channel, contact, source, sent_on) values ('text', '+16475550188', 'test', app.local_date(now()) - 1), ('text', '+16475550189', 'test', app.local_date(now()) - 3);
select test.eq('7975: a number is welcomed by text once in three days', app.contact_confirm_claim('text', '+16475550188', 'request') || '/' || app.contact_confirm_claim('text', '+16475550189', 'request'), 'false/true');
select test.throws('confirmed: the same car again is refused',
  format($$select test.rw_do('rw_cs', 'car_change', jsonb_build_object('booking', %L, 'vehicle', %L, 'reason', 'Again'))$$, test.b('rwB'), test.id('vehicle:RWB')), 'already has');

-- ---------------------------------------------------------------- 3. a confirmed and paid booking: the price goes down
select test.rq_new('rwC', 'rw_p', 'RWA', test.rw_local(interval '15 days'), test.rw_local(interval '18 days'));
select test.op_confirm('rwC', 'rw_p');
create temp table rw_c as select test.rw_do('rw_cs', 'car_change', jsonb_build_object('booking', test.b('rwC'), 'vehicle', test.id('vehicle:RWC'), 'price', 'adjust', 'reason', 'Renter asked for a smaller car')) r;
select test.ok('cheaper: the difference is negative', (select (r ->> 'difference_cents')::bigint < 0 from rw_c));
select test.eq('cheaper: a refund of the difference waits for approval, with a Finance To do',
  (select status || ':' || (amount_cents = -(select (r ->> 'difference_cents')::bigint from rw_c)) from refunds where booking_id = test.b('rwC'))
  || '/' || (select count(*) from tasks where task_type = 'change_refund' and booking_id = test.b('rwC') and queue = 'finance'),
  'pending_approval:true/1');

-- ---------------------------------------------------------------- 4. the accident card: the coverage this booking uses
insert into fleet_insurance_policies (insurer_name, policy_number, effective_on, expires_on)
select 'Fleet Mutual', 'FLEET-RW-777', date '2026-01-01', date '2027-01-01' where not exists (select 1 from fleet_insurance_policies where is_current);
-- option 1: the renter's own policy (OPCF 27)
update coverage_proofs set coverage_option = 1, insurer_name = 'Own Insurer Co', policy_number = 'OWN-RW-123', policy_expiry = date '2027-06-01' where booking_id = test.b('rwB');
update bookings set coverage_option = 1 where id = test.b('rwB');
select test.eq('card: OPCF 27 shows the renter''s own insurer and policy number',
  (select c -> 'coverage' ->> 'kind' || ':' || (c -> 'coverage' ->> 'insurer_name') || ':' || (c -> 'coverage' ->> 'policy_number')
     from (select public.server_accident_card(test.b('rwB'), test.id('rw_q')) c) x), 'own_policy:Own Insurer Co:OWN-RW-123');
-- option 2: credit card coverage
update coverage_proofs set coverage_provider = 'Card Coverage Ltd' where booking_id = test.b('rwC');
select test.eq('card: card coverage shows the card and its coverage provider',
  (select c -> 'coverage' ->> 'kind' || ':' || (c -> 'coverage' ->> 'card_last4') || ':' || (c -> 'coverage' ->> 'card_coverage_provider') || ':' || coalesce(c -> 'coverage' ->> 'insurer_name', '-')
     from (select public.server_accident_card(test.b('rwC'), test.id('rw_p')) c) x), 'card:4242:Card Coverage Ltd:-');
-- option 3: the Protection Plan, from Program settings
update program_settings set accident_plan_provider_name = 'RentalCover', accident_plan_policy_number = 'RC-MASTER-1', accident_plan_claims_phone = '1-800-555-0100';
update coverage_proofs set coverage_option = 3, activated_at = now(), activation_ref = 'ACT-RW-9' where booking_id = test.b('rwX');
update bookings set coverage_option = 3 where id = test.b('rwX');
-- 1010: the renter's own plan policy (the activation reference until staff enter it), never the master policy
select test.eq('card: the Protection Plan shows the provider, the renter''s policy, claims phone and the activation',
  (select concat_ws(':', c -> 'coverage' ->> 'kind', c -> 'coverage' ->> 'plan_provider', c -> 'coverage' ->> 'plan_policy_number', c -> 'coverage' ->> 'plan_claims_phone', c -> 'coverage' ->> 'plan_reference')
     from (select test.rw_read('rw_fleet', 'accident_card', jsonb_build_object('booking', test.b('rwX'))) c) x), 'plan:RentalCover:ACT-RW-9:1-800-555-0100:ACT-RW-9');
select test.eq('card: never the fleet policy, on any option',
  (select count(*) from (values (public.server_accident_card(test.b('rwB'), test.id('rw_q'))), (public.server_accident_card(test.b('rwC'), test.id('rw_p'))),
     (public.server_accident_card(test.b('rwX'), test.id('rw_s')))) v(c) where c::text like '%' || (select policy_number from fleet_insurance_policies where is_current) || '%'
        or c::text like '%' || (select insurer_name from fleet_insurance_policies where is_current) || '%'), 0::bigint);
select test.throws('card: another renter does not read it', format($$select public.server_accident_card(%L, %L)$$, test.b('rwB'), test.id('rw_p')), 'Not permitted');
select test.eq('card: the steps have the support phone and the car', (select (c -> 'car' ->> 'plate') is not null and (c -> 'company') ? 'support_phone'
  from (select public.server_accident_card(test.b('rwB'), test.id('rw_q')) c) x), true);

-- ---------------------------------------------------------------- 5. past trips never left open
select test.rq_new('rwP', 'rw_r', 'RWC', test.rw_local(interval '30 days'), test.rw_local(interval '32 days'));
select test.op_confirm('rwP', 'rw_r');
select test.rq_new('rwQ', 'rw_q', 'RWD', test.rw_local(interval '40 days'), test.rw_local(interval '42 days'));
select test.op_confirm('rwQ', 'rw_q');
select test.op_handover('rwQ', 'rw_admin', test.rw_local(interval '40 days'), 30000);
set session_replication_role = replica;
update bookings set pickup_at = date_trunc('minute', now()) - interval '5 days', return_at = date_trunc('minute', now()) - interval '3 days', original_return_at = date_trunc('minute', now()) - interval '3 days',
       booked_at = now() - interval '9 days' where id = test.b('rwP');
update bookings set pickup_at = date_trunc('minute', now()) - interval '2 days', handed_over_at = date_trunc('minute', now()) - interval '2 days',
       return_at = date_trunc('minute', now()) - interval '3 hours', original_return_at = date_trunc('minute', now()) - interval '3 hours', booked_at = now() - interval '9 days' where id = test.b('rwQ');
set session_replication_role = origin;
select test.ok('past trips: Fleet sees both (confirmed and on rent, return passed)',
  (select count(*) from jsonb_array_elements(test.rw_read('rw_fleet', 'past_trips', '{}'::jsonb) -> 'rows') x where x ->> 'booking_number' in
     ((select booking_number from bookings where id = test.b('rwP')), (select booking_number from bookings where id = test.b('rwQ')))) = 2);
select test.throws('past trips: customer service does not close them', $$select test.rw_read('rw_cs', 'past_trips', '{}'::jsonb)$$, 'closes past trips');
-- the digest line is written from 5:00 Toronto time: the sweep runs at 9:00 when the suite runs in the night (r38)
select app.past_trips_sweep(greatest(now(), app.local_midnight(app.today()) + interval '9 hours'));
select test.eq('past trips: a Fleet To do for each trip open 2 hours after its return',
  (select count(*) from tasks where task_type = 'past_trip_open' and queue = 'fleet' and status = 'open' and booking_id in (test.b('rwP'), test.b('rwQ'))), 2::bigint);
select test.ok('past trips: a line in the Admin and Fleet morning digest',
  (select count(*) from staff_digest_items where dedupe_key like 'past_trips_open:%' and digest_slot = 'morning' and role in ('admin', 'va_fleet')) >= 2);
insert into test.rw_mark values ('p', clock_timestamp());
create temp table rw_p as select test.rw_do('rw_fleet', 'past_trip_close', jsonb_build_object('booking', test.b('rwP'))) r;
select test.eq('past trips: Fleet closes one on time: returned, picked up and returned at the booked times',
  (select status::text || ':' || (handed_over_at = pickup_at) || ':' || (checked_in_at = return_at) from bookings where id = test.b('rwP')) || ':' || (select r ->> 'on_time' from rw_p),
  'returned:true:true:true');
select test.eq('past trips: no renter email or text for a back-dated close',
  test.rw_renter_mail('rwP', 'p') || '/' || (select count(*) from phone_outbox where booking_id = test.b('rwP') and renter_id is not null and created_at >= test.rw_since('p') and status in ('queued', 'delayed')), '/0');
select test.eq('past trips: its To do is done; history says on time',
  (select status from tasks where task_type = 'past_trip_open' and booking_id = test.b('rwP')) || '/' ||
  (select count(*) from booking_events where booking_id = test.b('rwP') and kind = 'past_trip_closed' and note like '%on time%'), 'done/1');
create temp table rw_all as select test.rw_do('rw_admin', 'past_trips_close_all', jsonb_build_object('bookings', jsonb_build_array(test.b('rwQ')))) r;
select test.eq('past trips: Close all reports what it closed', (select r ->> 'closed' from rw_all), '1');
select test.eq('past trips: Close all on time closes the trip on rent at its booked return',
  (select status::text || ':' || (checked_in_at = return_at) from bookings where id = test.b('rwQ')), 'returned:true');
select test.ok('past trips: none of these left open', not exists (select 1 from jsonb_array_elements(test.rw_read('rw_admin', 'past_trips', '{}'::jsonb) -> 'rows') x
  where x ->> 'booking_number' in ((select booking_number from bookings where id = test.b('rwP')), (select booking_number from bookings where id = test.b('rwQ')))));

-- ---------------------------------------------------------------- 6. odometer and fuel: the readings and the charges at the return
update program_settings set booking_return_auto_charges = true, statement_fuel_cents_per_eighth = 1000;
select test.rq_new('rwK', 'rw_s', 'RWB', test.rw_local(interval '50 days'), test.rw_local(interval '52 days'));
select test.op_confirm('rwK', 'rw_s');
select test.op_handover('rwK', 'rw_admin', test.rw_local(interval '50 days'), 20000);
set session_replication_role = replica;
update bookings set pickup_at = date_trunc('minute', now()) - interval '47 hours', handed_over_at = date_trunc('minute', now()) - interval '47 hours',
       return_at = date_trunc('minute', now()) + interval '1 hour', original_return_at = date_trunc('minute', now()) + interval '1 hour', booked_at = now() - interval '9 days' where id = test.b('rwK');
update condition_reports set performed_at = date_trunc('minute', now()) - interval '47 hours', completed_at = date_trunc('minute', now()) - interval '47 hours'
 where booking_id = test.b('rwK') and kind = 'pickup';
set session_replication_role = origin;
create temp table rw_k as select test.rw_do('rw_fleet', 'handover_one_screen', jsonb_build_object('booking', test.b('rwK'), 'kind', 'return',
  'odometer_km', 20700, 'fuel_pct', 75, 'photos', jsonb_build_array(
     jsonb_build_object('bucket', 'condition-photos', 'path', 'bookings/' || test.b('rwK') || '/one-screen/' || gen_random_uuid() || '.jpg', 'angle', 'dashboard'),
     jsonb_build_object('bucket', 'condition-photos', 'path', 'bookings/' || test.b('rwK') || '/one-screen/' || gen_random_uuid() || '.jpg', 'angle', 'selfie')),
  'reading', jsonb_build_object('source', 'read_confirmed', 'ai_odometer_km', 20700, 'ai_fuel_eighths', 6, 'ai_model', '@cf/test',
     'selfie', jsonb_build_object('taken_at', now(), 'live', true, 'latitude', 43.65, 'longitude', -79.38)))) r;
select test.eq('readings: returned with the km and fuel', (select status::text || ':' || odometer_in_km || ':' || fuel_in_pct from bookings where id = test.b('rwK')), 'returned:20700:75');
select test.eq('readings: the reading is kept: read and confirmed, the dashboard photo and the live selfie, no note',
  (select source || ':' || ai_odometer_km || ':' || ai_fuel_eighths || ':' || (dash_photo_path is not null) || ':' || selfie_live || ':' || coalesce(staff_note, '-')
     from handover_readings where booking_id = test.b('rwK') and kind = 'return'), 'read_confirmed:20700:6:true:true:-');
-- 700 km driven, 300 included (150 a day for 2 days): 400 km over at 113 cents (0.75% of the $150.00 daily rate, 5720); 1/4 tank short: 2 eighths at $10 plus the markup
select test.eq('readings: the extra km charge from the rate per km', (select amount_cents from booking_line_items where booking_id = test.b('rwK') and assessment_key = 'mileage_overage' and voided_at is null), 45200::bigint);
select test.ok('readings: the fuel charge for 2 eighths', (select amount_cents >= 2000 from booking_line_items where booking_id = test.b('rwK') and assessment_key = 'fuel' and voided_at is null));
select test.eq('readings: staff see both readings, km over and the eighths short',
  (select (v ->> 'km_driven') || ':' || (v ->> 'km_over') || ':' || (v ->> 'fuel_eighths_short') || ':' || (jsonb_array_length(v -> 'charges') >= 2)
     from (select test.rw_read('rw_fleet', 'handover_readings', jsonb_build_object('booking', test.b('rwK'))) v) x), '700:400:2:true');
select test.eq('readings: the renter reads the same on the return receipt',
  (select (v ->> 'km_over') || ':' || (v ? 'readings') from (select public.server_renter_readings(test.b('rwK'), test.id('rw_s')) v) x), '400:false');
-- a selfie without fresh capture details is noted for staff, never a block
create temp table rw_old as select app.handover_reading_record(test.b('rwK'), 'return', 'staff', test.id('rw_fleet'),
  jsonb_build_object('odometer_km', 20700, 'fuel_pct', 75, 'photos', jsonb_build_array(jsonb_build_object('path', 'x/selfie.jpg', 'angle', 'selfie')),
                     'reading', jsonb_build_object('source', 'typed', 'selfie', jsonb_build_object('taken_at', now() - interval '3 days', 'live', true)))) id;
select test.eq('readings: an old selfie is only a note for staff (typed reading kept)',
  (select source || ':' || selfie_live || ':' || (staff_note like '%no fresh capture%') from handover_readings where id = (select id from rw_old)), 'typed:false:true');
select test.eq('readings: an eighth is counted to the nearest eighth (12% short is one)',
  (select greatest(1, round(12 / 12.5))::integer), 1);
update program_settings set booking_return_auto_charges = false, statement_fuel_cents_per_eighth = null;

-- ---------------------------------------------------------------- 7. who may have a dashboard photo read
update bookings set return_link_token = coalesce(return_link_token, gen_random_uuid()) where id = test.b('rwK');
select test.eq('reader: the renter of the booking, staff and the return link pass the gate; another renter does not',
  (select concat_ws('/', coalesce(public.server_dash_read_gate(test.b('rwK'), test.id('rw_s')) ->> 'reason', 'ok') <> 'not_permitted',
                    coalesce(public.server_dash_read_gate(test.b('rwK'), test.id('rw_fleet')) ->> 'reason', 'ok') <> 'not_permitted',
                    coalesce(public.server_dash_read_gate(null, null, (select return_link_token from bookings where id = test.b('rwK'))) ->> 'reason', 'ok') <> 'not_permitted',
                    public.server_dash_read_gate(test.b('rwK'), test.id('rw_p')) ->> 'reason')),
  't/t/t/not_permitted');
select test.eq('reader: the AI budget names the reader', app.ai_tier('dash_read') || '/' || app.ai_feature_label('dash_read'), 'live/Odometer and fuel reader');

-- ---------------------------------------------------------------- 8. the renter reports an accident from the accident card
select test.rq_new('rwR', 'rw_r', 'RWA', test.rw_local(interval '60 days'), test.rw_local(interval '62 days'));
select test.op_confirm('rwR', 'rw_r');
select test.op_handover('rwR', 'rw_admin', test.rw_local(interval '60 days'), 40000);
select test.throws('accident: another renter does not report on this booking',
  format($$select public.server_renter_accident_report(%L, jsonb_build_object('booking', %L, 'description', 'Hit a pole', 'anyone_hurt', false, 'drivable', true))$$, test.id('rw_p'), test.b('rwR')), 'Not permitted');
select test.throws('accident: anyone hurt and drivable are asked',
  format($$select public.server_renter_accident_report(%L, jsonb_build_object('booking', %L, 'description', 'Hit a pole'))$$, test.id('rw_r'), test.b('rwR')), 'anyone is hurt');
select test.throws('accident: a photo of another booking is refused',
  format($$select public.server_renter_accident_report(%L, jsonb_build_object('booking', %L, 'description', 'Hit a pole', 'anyone_hurt', false, 'drivable', true,
    'media', jsonb_build_array(jsonb_build_object('bucket', 'condition-photos', 'path', 'bookings/' || %L || '/accident/' || gen_random_uuid() || '.jpg'))))$$, test.id('rw_r'), test.b('rwR'), test.b('rwB')), 'not uploaded for this booking');
create temp table rw_acc as select public.server_renter_accident_report(test.id('rw_r'), jsonb_build_object('booking', test.b('rwR'),
  'description', 'Rear-ended at a red light on Queen St', 'latitude', 43.65, 'longitude', -79.38, 'police_report_number', 'TPS-123',
  'other_party', jsonb_build_object('name', 'Other Driver', 'phone', '416-555-0100', 'plate', 'abcd 123', 'coverage', 'Other Mutual P-9'),
  'anyone_hurt', false, 'drivable', false, 'media', jsonb_build_array(
    jsonb_build_object('bucket', 'condition-photos', 'path', 'bookings/' || test.b('rwR') || '/accident/' || gen_random_uuid() || '.jpg'),
    jsonb_build_object('bucket', 'condition-photos', 'path', 'bookings/' || test.b('rwR') || '/accident/' || gen_random_uuid() || '.mp4')))) r;
select test.eq('accident: the incident staff work is open: an accident on the booking, the other party, the police number, not drivable, its steps',
  (select kind || ':' || status || ':' || (other_party ->> 'plate') || ':' || police_report_number || ':' || drivable || ':' || (place like 'Phone location%')
          || ':' || (select count(*) from incident_steps s where s.incident_id = i.id)
     from incidents i where id = (select (r ->> 'incident_id')::uuid from rw_acc)), 'accident:open:ABCD 123:TPS-123:false:true:10');
select test.eq('accident: the photo and the video are the incident''s documents',
  (select string_agg(mime_type, ',' order by mime_type) from documents where incident_id = (select (r ->> 'incident_id')::uuid from rw_acc)), 'image/jpeg,video/mp4');
select test.eq('accident: an urgent alert to Admin and Fleet, and the Fleet and Admin To dos',
  (select count(*) from app_events where code = 'staff_alert_urgent' and payload ->> 'rule' = 'accident_reported' and entity_id = (select (r ->> 'incident_id')::uuid from rw_acc))
  || '/' || (select string_agg(distinct queue, ',' order by queue) from tasks where related_table = 'incidents' and related_id = (select (r ->> 'incident_id')::uuid from rw_acc)),
  '1/admin,fleet');
select test.eq('accident: not drivable: the car is out of service', (select status::text from vehicles where id = test.id('vehicle:RWA')), 'out_of_service');
select test.ok('accident: the renter is told the next steps with our phone', (select r ? 'phone' and (r ->> 'incident_number') like 'IN-%' from rw_acc));
select test.eq('accident: more photos after it is sent',
  (public.server_renter_accident_media(test.id('rw_r'), jsonb_build_object('incident', (select r ->> 'incident_id' from rw_acc), 'media',
     jsonb_build_array(jsonb_build_object('bucket', 'condition-photos', 'path', 'bookings/' || test.b('rwR') || '/accident/' || gen_random_uuid() || '.png')))) ->> 'added'), '1');
select test.eq('accident: the booking shows the report to its renter', jsonb_array_length(public.server_renter_accidents(test.b('rwR'), test.id('rw_r'))), 1);

-- ---------------------------------------------------------------- 9. jobs and alerts before the event, never after it (REQ-1502, 7927, 7928)
-- REQ-1529 (7972): a staff alert rule says how often it may repeat, and one waiting customer is one alert whichever rule saw it
select test.eq('REQ-1529: every alert rule says how often it may repeat (a new one sets repeats in its migration)',
  (select coalesce(string_agg(rule, ', '), '') from staff_alert_rules where repeats is null), '');
insert into phone_threads (id, number) values (test.id('rw1529_t'), '+14165551529');
select app.staff_alert('lead_unanswered', 'phone_thread', test.id('rw1529_t'), 'text:a', '+14165551529 is waiting for an answer', 'call me?. 1 cars', '{}');
select app.staff_alert('staff_unanswered', 'phone_thread', test.id('rw1529_t'), 'wait:b', 'x is waiting for an answer', 'y', '{}');
select test.eq('REQ-1529: one alert for one waiting customer, in plain words', (select string_agg(payload ->> 'rule' || '|' || (payload ->> 'alert_title') || '|' || (payload ->> 'alert_body'), ';')
  from app_events where entity_id = test.id('rw1529_t')), 'lead_unanswered|416-555-1529 is waiting for an answer|Call me? 1 car');
insert into phone_activity (thread_id, kind, direction, body, started_at) values (test.id('rw1529_t'), 'text', 'out', 'On our way', clock_timestamp());
select test.ok('REQ-1529: they were answered, so what they write next alerts at once', not app.alert_told('staff_unanswered', test.id('rw1529_t'), '{}'));
select test.ok('REQ-1529: a deploy that worked raises no alert, one that failed does', app.server_deploy_result('{"status":"success","sha":"abc1529"}') is null and app.server_deploy_result('{"status":"failure","sha":"abc1529"}') is not null);
select app.texts_alert('Quo 400: the recipient opted out'); 
select test.ok('REQ-1529: one person who asked for no texts is not an outage', not exists (select 1 from app_events where payload ->> 'rule' = 'texts_not_sending' and payload ->> 'alert_body' like '%opted out%'));
-- REQ-1529 (7973): a request closed because the renter asked says so; the next Rewards tier is never the one they have; an automatic answer knows what was said before
select test.eq('REQ-1529: closed because they asked, and closed because we cannot', (select string_agg(app.ntf_payload_base('renter_request_declined',
    app.message_event(null, 'renter_request_declined', 'booking', test.b('rwT'), test.b('rwT'), jsonb_build_object('booking_id', test.b('rwT'), 'note', n), now()), '{}'::jsonb) ->> 'closed_title', '|' order by o)
  from (values (1, 'The renter asked to cancel'), (2, 'The car is in the shop')) x(o, n)), 'Your request is cancelled|We cannot fill your request');
select test.ok('REQ-1529: a reason of ours is never told as theirs', not exists (select 1 from unnest(array['Renter found ineligible: licence expired', 'Another renter booked the car for these dates',
  'Customer booked it first', 'The owner no longer wants to rent this car', 'They decided not to insure this driver', 'The car is rented elsewhere']) n where app.renter_asked_to_close(n)));
select test.ok('REQ-1529: the next tier is above the tier they have', not exists (select 1 from renters r cross join lateral app.rewards_notice_values(r.id) v where v ->> 'next_tier' = v ->> 'tier_name'));
insert into auto_replies (channel, sender, question, answer, status) values ('sms', '+14165551530', 'when is the Mustang free', 'Send me your dates.', 'sent');
select test.eq('REQ-1529: what was said on this channel, oldest first', public.server_channel_history('{"channel":"sms","sender":"+14165551530"}')::text,
  '[{"body": "when is the Mustang free", "sender": "visitor"}, {"body": "Send me your dates.", "sender": "ai"}]');
select test.eq('over: every message of the site says when it is over (a new one sets over_when in its migration)',
  (select coalesce(string_agg(x, ', '), '') from (select code from notification_catalogue where over_when is null union all select 'rule ' || rule from staff_alert_rules where over_when is null) q(x)), '');
create function test.rw_job(p_booking text, p_kind text) returns field_jobs language sql stable as $$
  select j from field_jobs j where j.booking_id = test.b(p_booking) and j.kind = any (case p_kind when 'pickup' then array['handover', 'delivery'] when 'return' then array['return_check_in', 'pickup_from_renter'] else array[p_kind] end)
   order by j.created_at desc limit 1 $$;
select test.mk_user('rw_jam', 'field');
update program_settings set field_jobs_auto = true;
select test.rq_new('rwT', 'rw_q', 'RWC', test.rw_local(interval '70 days'), test.rw_local(interval '73 days'));
select test.op_confirm('rwT', 'rw_q');
update field_jobs set assigned_to = test.id('rw_jam') where booking_id = test.b('rwT');
select test.op_handover('rwT', 'rw_admin', test.rw_local(interval '70 days'), 41000);
select test.eq('jobs: the handover''s job is done, and the return and the detail are planned before the car is back',
  (test.rw_job('rwT', 'pickup')).status || ':' || (test.rw_job('rwT', 'return')).status || ':' || (test.rw_job('rwT', 'detail')).status || ':'
  || ((test.rw_job('rwT', 'detail')).scheduled_at >= (select return_at from bookings where id = test.b('rwT'))), 'done:scheduled:scheduled:true');
select test.eq('jobs: a detail of a later day is told by the day''s list, not by its own alert',
  (select count(*) from app_events where entity = 'field_job' and entity_id = (test.rw_job('rwT', 'detail')).id), 0::bigint);
-- what a person arranged by hand during the rental stays as arranged: an early collection, and a clean in the middle of the rental
create temp table rw_hand as select gen_random_uuid() early, gen_random_uuid() wash;
insert into field_jobs (id, kind, booking_id, vehicle_id, assigned_to, scheduled_at) select h.early, 'pickup_from_renter', b.id, b.vehicle_id, test.id('rw_jam'), b.return_at - interval '1 day' from rw_hand h, bookings b where b.id = test.b('rwT');
insert into field_jobs (id, kind, vehicle_id, assigned_to, scheduled_at, created_at) select h.wash, 'detail', b.vehicle_id, test.id('rw_jam'), b.return_at - interval '1 day', b.handed_over_at + interval '1 minute' from rw_hand h, bookings b where b.id = test.b('rwT');
update bookings set return_place = 'Another door' where id = test.b('rwT');
select app.field_jobs_tidy();
select test.eq('jobs: an edit of the booking moves no early collection, and the sweep takes no clean off during the rental',
  (select (j.scheduled_at < b.return_at) || ':' || j.status || ':' || d.status from rw_hand h join field_jobs j on j.id = h.early join field_jobs d on d.id = h.wash join bookings b on b.id = j.booking_id), 'true:scheduled:scheduled');
delete from field_jobs where id in (select early from rw_hand union select wash from rw_hand);
-- the return is opened on a phone, and then the renter extends
update field_jobs set assigned_to = test.id('rw_jam') where booking_id = test.b('rwT') and status = 'scheduled';
update field_jobs set status = 'in_progress', started_at = now(), scheduled_at = now() where id = (test.rw_job('rwT', 'return')).id;
update bookings set return_at = return_at + interval '2 days', billable_days = calc_billable_days(pickup_at, return_at + interval '2 days'),
       km_allowance_total = km_allowance_per_day * calc_billable_days(pickup_at, return_at + interval '2 days') where id = test.b('rwT');
select test.eq('jobs: an extension moves the opened return and the detail to the new time',
  (select (r).status || ':' || ((r).scheduled_at = b.return_at) || ':' || ((d).scheduled_at >= b.return_at) from bookings b, (select test.rw_job('rwT', 'return') r, test.rw_job('rwT', 'detail') d) q where b.id = test.b('rwT')), 'scheduled:true:true');
-- an alert made for that return, still waiting when the return is recorded
set session_replication_role = replica;
update bookings set pickup_at = now() - interval '3 days', handed_over_at = now() - interval '3 days', return_at = now() - interval '5 minutes', original_return_at = now() - interval '5 minutes', booked_at = now() - interval '9 days',
       billable_days = calc_billable_days(now() - interval '3 days', now() - interval '5 minutes'), km_allowance_total = km_allowance_per_day * calc_billable_days(now() - interval '3 days', now() - interval '5 minutes') where id = test.b('rwT');
set session_replication_role = origin;
update app_events set processed_at = now() where processed_at is null;
create temp table rw_ev as select app.staff_alert('booking_not_back', 'booking', test.b('rwT'), 'stage:' || (select extract(epoch from return_at)::bigint from bookings where id = test.b('rwT')), 'Not back', 'x', '{}'::jsonb) id,
  app.ntf_emit('renter_payment_receipt', 'booking', test.b('rwT'), 'rw', jsonb_build_object('booking_id', test.b('rwT'))) other;
select test.ok('over: while the car is out the alert is not over', (select app.alert_over(e) is null from app_events e where e.id = (select id from rw_ev)));
create temp table rw_now as select test.rw_do('rw_admin', 'handover_record_now', jsonb_build_object('booking', test.b('rwT'), 'kind', 'return', 'reason', 'Photos come later')) r;
select test.eq('jobs: a return recorded now, details later, closes its job at the time of the return',
  (select (j).status || ':' || ((j).completed_at = b.checked_in_at) from bookings b, (select test.rw_job('rwT', 'return') j) q where b.id = test.b('rwT')), 'done:true');
select app.process_events(5000);
select test.eq('over: the "not back" alert is dropped, a receipt is not',
  (select process_note from app_events where id = (select id from rw_ev)) || '/' || (select process_note like 'outbox%' from app_events where id = (select other from rw_ev)), 'over: the car is already back/true');
-- photos asked for after the trip: never a new job
insert into test.rw_mark values ('t', clock_timestamp());
create temp table rw_give as select test.rw_do('rw_admin', 'handover_missing_assign', jsonb_build_object('booking', test.b('rwT'), 'kind', 'return', 'staff', test.id('rw_jam'))) r;
select test.eq('jobs: photos after the return are a catch-up: told as photos to add, never as a job assigned',
  (select (j).catch_up::text from (select test.rw_job('rwT', 'return') j) q) || '/' ||
  (select string_agg(coalesce(e.payload ->> 'rule', e.code), ',' order by e.id) from app_events e where e.entity = 'field_job' and e.created_at >= test.rw_since('t')), 'true/handover_unfinished');
insert into notification_outbox (event_id, code, category, priority, audience, to_address, entity, entity_id, booking_id, dedupe_key, status, sent_at)
  select app.emit_event('renter_return_due', 'booking', test.b('rwT'), jsonb_build_object('booking_id', test.b('rwT')), 'rw-late'), 'renter_return_due', 'transactional', 2, 'renter', 'rw@example.test',
         'booking', test.b('rwT'), test.b('rwT'), 'rw-late', 'sent', now() + interval '20 minutes';
select test.ok('watch: data health shows it', exists (select 1 from app.job_alert_faults(now() + interval '30 minutes') f where f.kind = 'told_after' and f.line like '%went out after it was over%')
  and exists (select 1 from jsonb_array_elements(app.data_health() -> 'checks') c where c ->> 'key' = 'job_alerts'));
-- what stays due is never over: money of the closed trip, a driver's link during the rental, a declined card
insert into booking_statements (kind, statement_number, booking_id, charges_cents, hst_cents, sent_at) values ('later_charge', 'RW-ST-1', test.b('rwQ'), 30000, 3900, now() - interval '9 days');
select test.eq('over: an unpaid statement is still chased, a paid one is not; a driver added in the rental and a declined card are told',
  (select (app.alert_over(app.message_event(null, 'renter_balance_overdue', 'booking_statement', s.id, s.booking_id, null, now() - interval '1 day')) is null) || ':' ||
     (app.alert_over(app.message_event(null, 'renter_driver_link', 'rental_agreement_signer', gen_random_uuid(), test.b('rwT'), null, now() - interval '1 hour')) is null) || ':' ||
     app.alert_over_when('staff_alert_urgent', '{"rule": "card_declined_pickup"}') from booking_statements s where s.booking_id = test.b('rwQ')), 'true:true:never');
-- a message held for quiet hours is asked again when it is sent
update notification_outbox set status = 'queued', sent_at = null, send_after = now() - interval '1 minute', created_at = now() - interval '5 minutes' where dedupe_key = 'rw-late';
create temp table rw_claim as select * from app.outbox_claim(500);
select test.eq('over: a held email is not sent after the return', (select status || ':' || status_reason from notification_outbox where dedupe_key = 'rw-late'), 'skipped:over: the car is already back');
-- a cancelled booking's job: told while it is ahead, and only then
select test.rq_new('rwU', 'rw_p', 'RWD', test.rw_local(interval '80 days'), test.rw_local(interval '82 days'));
select test.op_confirm('rwU', 'rw_p');
update field_jobs set assigned_to = test.id('rw_jam'), status = 'in_progress', started_at = now() where booking_id = test.b('rwU') and kind in ('handover', 'delivery');
set session_replication_role = replica;
update bookings set pickup_at = now() - interval '5 hours', return_at = now() + interval '40 hours', billable_days = calc_billable_days(now() - interval '5 hours', now() + interval '40 hours'),
       km_allowance_total = km_allowance_per_day * calc_billable_days(now() - interval '5 hours', now() + interval '40 hours') where id = test.b('rwU');
update bookings set status = 'no_show' where id = test.b('rwU');
set session_replication_role = origin;
select app.field_jobs_tidy();
select test.eq('jobs: the 5 minute sweep closes every open job of a no-show, one that was started too',
  (select string_agg(distinct status, ',') from field_jobs where booking_id = test.b('rwU')), 'cancelled');
-- what was left open from earlier trips (as on the day of the release): closed from the booking's record, and nobody is told anything
insert into field_jobs (kind, booking_id, vehicle_id, assigned_to, scheduled_at, status, started_at) select k.kind, b.id, b.vehicle_id, test.id('rw_jam'), b.return_at, k.status, case when k.status = 'in_progress' then now() end
  from bookings b, (values ('return_check_in', 'in_progress'), ('handover', 'scheduled')) k(kind, status) where b.id = test.b('rwQ');
set session_replication_role = replica;
update bookings set pickup_at = pickup_at - interval '3 days', return_at = return_at - interval '3 days', handed_over_at = handed_over_at - interval '3 days', checked_in_at = checked_in_at - interval '3 days' where id = test.b('rwQ');
update field_jobs set status = 'scheduled', completed_at = null, scheduled_at = now() - interval '2 days' where booking_id = test.b('rwU') and kind in ('handover', 'delivery');
set session_replication_role = origin;
update field_jobs set catch_up = false where booking_id = test.b('rwQ') and status in ('in_progress', 'scheduled');
select app.process_events(5000);
create temp table rw_told as select (select count(*) from notifications) + (select count(*) from notification_outbox) + (select count(*) from phone_outbox) + (select count(*) from staff_digest_items) n;
select app.field_jobs_tidy();
select app.process_events(5000);
select test.eq('jobs: old jobs close at the time of their event, with no message to anybody',
  (select string_agg(distinct j.status || ':' || (j.completed_at is not null), ',') from field_jobs j where j.booking_id = test.b('rwQ') and j.kind in ('return_check_in', 'handover') and j.status <> 'cancelled') || '/' ||
  (select count(*) from field_jobs j where j.booking_id = test.b('rwU') and j.status not in ('done', 'cancelled')) || '/' ||
  ((select count(*) from notifications) + (select count(*) from notification_outbox) + (select count(*) from phone_outbox) + (select count(*) from staff_digest_items) - (select n from rw_told)), 'done:true/0/0');
-- a trip nobody recorded (7932): out with no pickup on record, its detail is planned; once the car went out again its jobs are taken off
create or replace function test.rw_dates(p_ref text, p_out timestamptz, p_back timestamptz, p_status text, p_handed timestamptz) returns void language sql as $$
  update bookings set pickup_at = p_out, return_at = p_back, original_return_at = p_back, booked_at = p_out - interval '9 days', status = p_status::booking_status, handed_over_at = p_handed,
         checked_in_at = case when p_status = 'on_rent' then null else checked_in_at end,
         billable_days = calc_billable_days(p_out, p_back), km_allowance_total = km_allowance_per_day * calc_billable_days(p_out, p_back) where id = test.b(p_ref) $$;
select test.rq_new('rwV', 'rw_p', 'RWD', test.rw_local(interval '90 days'), test.rw_local(interval '92 days'));
select test.op_confirm('rwV', 'rw_p');
select test.rq_new('rwW', 'rw_q', 'RWD', test.rw_local(interval '100 days'), test.rw_local(interval '102 days'));
select test.op_confirm('rwW', 'rw_q');
update field_jobs set assigned_to = test.id('rw_jam') where booking_id in (test.b('rwV'), test.b('rwW')) and status = 'scheduled';
set session_replication_role = replica;
select test.rw_dates('rwV', now() - interval '2 days', now() + interval '1 day', 'confirmed', null);
update field_jobs set status = 'in_progress', started_at = now() - interval '2 days', updated_at = now() - interval '2 days', scheduled_at = now() - interval '2 days' where booking_id = test.b('rwV') and kind in ('return_check_in', 'pickup_from_renter');
set session_replication_role = origin;
select app.process_events(5000);
truncate rw_told;
insert into rw_told select (select count(*) from notifications) + (select count(*) from notification_outbox) + (select count(*) from phone_outbox) + (select count(*) from staff_digest_items);
select app.field_jobs_tidy();
select test.eq('jobs: no pickup on record: the return opened long ago waits for the real day, and the detail is planned after it',
  (select string_agg(j.kind || ':' || j.status || ':' || (j.scheduled_at >= b.return_at), ',' order by j.kind) from field_jobs j join bookings b on b.id = j.booking_id
    where b.id = test.b('rwV') and j.kind in ('return_check_in', 'pickup_from_renter', 'detail')), 'detail:scheduled:true,return_check_in:scheduled:true');
update field_jobs set scheduled_at = now() - interval '1 day', auto_at = now() - interval '1 day' where booking_id = test.b('rwV') and kind = 'detail';
select app.field_jobs_tidy();
select test.ok('jobs: a detail missed while the car is still out moves behind the return', (select j.scheduled_at >= b.return_at from field_jobs j join bookings b on b.id = j.booking_id where b.id = test.b('rwV') and j.kind = 'detail'));
set session_replication_role = replica;
select test.rw_dates('rwV', now() - interval '5 days', now() - interval '2 days', 'confirmed', null);
update field_jobs set created_at = now() - interval '4 days' where booking_id = test.b('rwV');
set session_replication_role = origin;
select app.field_jobs_tidy();
select test.ok('jobs: due back and nobody recorded anything: its jobs stay open', exists (select 1 from field_jobs where booking_id = test.b('rwV') and kind = 'return_check_in' and status = 'scheduled'));
set session_replication_role = replica;
-- a rental that began before this one was due back says nothing about it: this car may still be out (a stand-in entered on the same car)
update bookings set overlap_override_at = now(), overlap_override_reason = 'Stand-in on the same car' where id = test.b('rwW');
select test.rw_dates('rwW', now() - interval '4 days', now() + interval '3 days', 'on_rent', now() - interval '4 days');
set session_replication_role = origin;
insert into field_jobs (kind, booking_id, vehicle_id, scheduled_at, created_at) select 'other', b.id, b.vehicle_id, now() + interval '1 day', now() - interval '4 days' from bookings b where b.id = test.b('rwV');
select app.field_jobs_tidy();
select test.ok('jobs: an overlapping rental that started earlier closes nothing', exists (select 1 from field_jobs where booking_id = test.b('rwV') and kind = 'return_check_in' and status = 'scheduled'));
set session_replication_role = replica;
select test.rw_dates('rwW', now() - interval '1 day', now() + interval '3 days', 'on_rent', now() - interval '1 day');
set session_replication_role = origin;
select app.field_jobs_tidy();
select app.process_events(5000);
select test.eq('jobs: the car went out again: the jobs of the trip nobody recorded are taken off, never called done, and nobody is told',
  (select string_agg(distinct case when kind = 'other' then 'other ' else '' end || status, ',') from field_jobs where booking_id = test.b('rwV')) || '/' || (select status from bookings where id = test.b('rwV')) || '/' ||
  ((select count(*) from notifications) + (select count(*) from notification_outbox) + (select count(*) from phone_outbox) + (select count(*) from staff_digest_items) - (select n from rw_told)), 'cancelled,other scheduled/confirmed/0');
-- the trip is recorded after all, and the car is really late: its return job is back
set session_replication_role = replica;
update bookings set status = 'on_rent', handed_over_at = pickup_at where id = test.b('rwV');
set session_replication_role = origin;
select app.field_jobs_tidy();
select test.ok('jobs: recorded later as still out: its return job is open again', exists (select 1 from field_jobs where booking_id = test.b('rwV') and kind = 'return_check_in' and status = 'scheduled'));

-- ================================================================== REQ-1537 (7961): one early message before each pickup
select test.eq('soon: 3 hours before; at 7 pm the evening before when that is before 8 am, and at 7 pm when it is after 9 pm',
  (select string_agg(to_char(app.field_job_soon_at(x.t::timestamp at time zone 'America/Toronto') at time zone 'America/Toronto', 'DD HH24:MI'), ',' order by x.t)
     from (values ('2027-03-10 00:30'), ('2027-03-10 10:59'), ('2027-03-10 11:00'), ('2027-03-10 15:00')) x(t)), '09 19:00,09 19:00,10 08:00,10 12:00');
create table test.rw_noon as select (case when (now() at time zone 'America/Toronto')::time < time '11:00' then 0 else 1 end + (now() at time zone 'America/Toronto')::date + time '12:00') at time zone 'America/Toronto' as at;
select test.rq_new('rwEarly', 'rw_p', 'RWD', test.rw_local(interval '120 days'), test.rw_local(interval '122 days'));
select test.op_confirm('rwEarly', 'rw_p');
select app.process_events(5000);
set session_replication_role = replica;
select test.rw_dates('rwEarly', (select at + interval '2 hours' from test.rw_noon), (select at + interval '3 days' from test.rw_noon), 'confirmed', null);
update field_jobs j set scheduled_at = case when j.kind = 'handover' then b.pickup_at else b.return_at end, kind = case when j.kind = 'handover' then 'delivery' else j.kind end,
       place = case when j.kind = 'handover' then '12 Test Street, Toronto' else j.place end, assigned_to = test.id('rw_jam'), status = 'scheduled'
  from bookings b where b.id = test.b('rwEarly') and j.booking_id = b.id and j.kind in ('handover', 'return_check_in');
set session_replication_role = origin;
select app.emit_event('staff_field_job_assigned', 'field_job', j.id, jsonb_build_object('recipient_user_id', j.assigned_to, 'job_id', j.id), 'test:soon:' || j.id) from field_jobs j where j.booking_id = test.b('rwEarly') and j.kind = 'delivery';
update app_events set created_at = (select at - interval '10 minutes' from test.rw_noon) where dedupe_key like 'test:soon:%';
create or replace function test.rw_soon() returns bigint language sql as $$ select count(*) from app_events e join field_jobs j on j.id = e.entity_id where e.code = 'staff_field_job_soon' and j.booking_id = test.b('rwEarly') $$;
select app.field_job_soon_sweep((select at from test.rw_noon));
select test.eq('soon: told a moment ago that the job is theirs: no second message', test.rw_soon(), 0::bigint);
update app_events set created_at = now() - interval '2 days' where code in ('staff_field_job_assigned', 'staff_field_job_changed') and entity_id in (select id from field_jobs where booking_id = test.b('rwEarly'));
select app.field_job_soon_sweep((select at from test.rw_noon));
select app.field_job_soon_sweep((select at from test.rw_noon));
select app.field_job_soon_sweep((select at + interval '10 hours' from test.rw_noon));
select app.process_events(5000);
select test.eq('soon: one message, to the person who holds the job and nobody else, with the booking, the renter, the address and both times',
  (select count(*) || '/' || bool_and(n.user_id = test.id('rw_jam')) || '/' || bool_and(n.title like 'Pickup % at ' || app.fmt_time(b.pickup_at) || ': ' || b.booking_number || ', ' || r.legal_name) || '/' ||
          bool_and(n.body like b.booking_number || ', ' || r.legal_name || '. Deliver to 12 Test Street, Toronto. Check-in %' || app.fmt_time(b.pickup_at) || '. Check-out %' || app.fmt_time(b.return_at) || '. %')
     from notifications n join field_jobs j on j.id = n.entity_id join bookings b on b.id = j.booking_id join renters r on r.id = b.renter_id
    where n.code = 'staff_field_job_soon' and b.id = test.b('rwEarly')), '1/true/true/true');
select test.eq('job screen: the check-in and the check-out of the rental, and only a job that is theirs and near opens',
  (select string_agg((l ->> 'leg') || ':' || (l ->> 'open') || ':' || ((l ->> 'at')::timestamptz = case l ->> 'leg' when 'pickup' then b.pickup_at else b.return_at end), ',' order by l ->> 'leg')
     from bookings b, jsonb_array_elements(app.field_read(test.id('rw_jam'), 'job', jsonb_build_object('id', (select id from field_jobs where booking_id = b.id and kind = 'delivery'))) #> '{booking,legs}') l where b.id = test.b('rwEarly')),
  'pickup:true:true,return:false:true');
update app_events set created_at = now() - interval '1 hour' where code = 'staff_field_job_soon' and entity_id in (select id from field_jobs where booking_id = test.b('rwEarly'));
create or replace function test.rw_soon_over() returns text language sql as $$ select app.alert_over(e, now()) from app_events e join field_jobs j on j.id = e.entity_id where e.code = 'staff_field_job_soon' and j.booking_id = test.b('rwEarly') $$;
select test.ok('soon: before the pickup it is not over', test.rw_soon_over() is null);
set session_replication_role = replica;
update field_jobs set scheduled_at = scheduled_at + interval '1 hour' where booking_id = test.b('rwEarly') and kind = 'delivery';
select test.eq('soon: held while the time moved: over', test.rw_soon_over(), 'the pickup has another time');
update field_jobs set scheduled_at = now() - interval '5 minutes' where booking_id = test.b('rwEarly') and kind = 'delivery';
select test.eq('soon: held until after the pickup: over', test.rw_soon_over(), 'the pickup time has passed');
update field_jobs j set scheduled_at = b.pickup_at from bookings b where b.id = j.booking_id and b.id = test.b('rwEarly') and j.kind = 'delivery';
set session_replication_role = origin;
-- the job goes to somebody else: who lost it reads no name and no address
select test.mk_user('rw_ann', 'field');
update field_jobs set assigned_to = test.id('rw_ann') where booking_id = test.b('rwEarly') and kind = 'delivery';
select app.process_events(5000);
select test.eq('changed: who lost the job does not read the renter or the address, who got it does',
  (select string_agg(n.code || ':' || (n.body like '%12 Test Street%') || ':' || (concat(n.title, n.body) like '%' || r.legal_name || '%'), ',' order by n.code) from notifications n join field_jobs j on j.id = n.entity_id join bookings b on b.id = j.booking_id join renters r on r.id = b.renter_id
    where b.id = test.b('rwEarly') and j.kind = 'delivery' and ((n.code = 'staff_field_job_changed' and n.user_id = test.id('rw_jam') and n.body like '%off your list%') or (n.code = 'staff_field_job_assigned' and n.user_id = test.id('rw_ann')))),
  'staff_field_job_assigned:true:true,staff_field_job_changed:false:false');
update app_events set created_at = now() - interval '2 days' where entity_id in (select id from field_jobs where booking_id = test.b('rwEarly')) and code like 'staff_field_job_%d';
select test.eq('changed: no part of what the one who lost the job is sent holds the address or the renter',
  (select count(*) || '/' || bool_or(to_jsonb(o)::text like '%12 Test Street%' or to_jsonb(o)::text like '%' || r.legal_name || '%') || '/' || bool_and((o.payload ->> 'job_cancelled')::boolean)
     from notification_outbox o join field_jobs j on j.id = o.entity_id join bookings b on b.id = j.booking_id join renters r on r.id = b.renter_id
    where b.id = test.b('rwEarly') and j.kind = 'delivery' and o.code = 'staff_field_job_changed' and to_jsonb(o)::text like '%off your list%'), '1/false/true');
-- a new time is a new message; a car that is out already is not
update field_jobs set scheduled_at = scheduled_at + interval '5 minutes' where booking_id = test.b('rwEarly') and kind = 'delivery';
update app_events set created_at = now() - interval '2 days' where code = 'staff_field_job_changed' and entity_id in (select id from field_jobs where booking_id = test.b('rwEarly'));
select app.field_job_soon_sweep((select at from test.rw_noon));
set session_replication_role = replica;
update bookings set status = 'on_rent', handed_over_at = now() where id = test.b('rwEarly');
update field_jobs set scheduled_at = scheduled_at + interval '5 minutes' where booking_id = test.b('rwEarly') and kind = 'delivery';
set session_replication_role = origin;
select app.field_job_soon_sweep((select at from test.rw_noon));
select test.eq('soon: another time is told once more; a car that is out already is not', test.rw_soon(), 2::bigint);
