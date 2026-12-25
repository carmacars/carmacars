-- REQ-570 (owner Dec 3: "the short notice fee just keeps disappearing"; Nov 30: "it works and then it sends as a
-- different price"; "I can't click waive because it says there's a current offer"). A CC-10686-like booking: a short-notice
-- request, offered, then edited with a typed rental charge, a deposit and a waiver while the offer is out. Fixtures: "q5".
select test.suite('99 req570 offer edits keep the short-notice fee');
grant usage on schema test to service_role;
grant execute on all functions in schema test to authenticated, anon, service_role;

select test.mk_user('q5_admin', 'admin');
select test.mk_user('q5_cs', 'va', 'cs');
select test.mk_owner('q5_o');
select test.mk_vehicle('Q5V', 'q5_o');
select test.mk_renter('q5_r');
select test.mk_booking('Q5-1', 'Q5V', 'q5_r', to_char(app.today() + 1, 'YYYY-MM-DD') || ' 10:00', to_char(app.today() + 4, 'YYYY-MM-DD') || ' 10:00', 'requested', 30000);
update bookings set requested_at = now() - interval '1 hour', lead_time_bps = 1500, lead_time_source = 'auto', lead_time_hours = 20, lead_time_locked_at = now() where booking_number = 'Q5-1';
select app.sync_booking_price(test.id('booking:Q5-1'));
create function test.q5_line(p_type text) returns bigint language sql stable as $$
  select coalesce(sum(amount_cents), 0) from booking_line_items where booking_id = test.id('booking:Q5-1') and stage = 'booking' and voided_at is null and charge_type = p_type $$;
create function test.q5_total() returns bigint language sql stable as $$ select total_due_at_booking_cents from bookings where booking_number = 'Q5-1' $$;
create function test.q5_offer_total() returns bigint language sql stable as $$
  select o.total_cents from booking_offers o join bookings b on b.id = o.booking_id and o.version = b.current_offer_version where b.booking_number = 'Q5-1' $$;
create function test.q5_revise(p jsonb) returns jsonb language sql as $$
  select app.door(test.id('q5_admin'), 'aal2', 'ops_do', 'offer_revise', jsonb_build_object('booking', test.id('booking:Q5-1'), 'notify', false) || p) $$;

select test.eq('the request carries the short-notice fee', test.q5_line('lead_time'), 4500::bigint);
select test.eq('offer v1 goes out', (app.door(test.id('q5_cs'), 'aal2', 'va_do', 'send_offer', jsonb_build_object('booking', test.id('booking:Q5-1'), 'sales_choice', 'for_carmacars')) ->> 'version'), '1');

-- 1. a rental charge typed by hand keeps the fee, as 15% of that charge; the screen's preview is the price sent
select test.eq('the preview of a typed rental charge keeps the fee in its total',
  (app.admin_booking_preview(test.id('q5_admin'), test.id('booking:Q5-1'), jsonb_build_object('changes', jsonb_build_object('rental_charge_cents', 40000, 'price_tax', 'plus', 'price_reason', 'Agreed on the phone'))) -> 'booking' ->> 'total_due_at_booking_cents')::bigint,
  51980::bigint);
select test.eq('typed rental charge saved: version 2', (test.q5_revise(jsonb_build_object('expected_version', 1, 'changes', jsonb_build_object('rental_charge_cents', 40000, 'price_tax', 'plus', 'price_reason', 'Agreed on the phone'))) ->> 'version'), '2');
select test.eq('the typed charge stays', test.q5_line('rental_charge'), 40000::bigint);
select test.eq('the short-notice fee stays, 15% of the typed charge', test.q5_line('lead_time'), 6000::bigint);
select test.eq('the offer sent equals the booking', test.q5_offer_total(), test.q5_total());
select test.eq('the total is the screen total', test.q5_total(), 51980::bigint);

-- 2. an edit of something else (the deposit) keeps both
select test.eq('deposit edit: version 3', (test.q5_revise(jsonb_build_object('expected_version', 2, 'changes', jsonb_build_object('deposit_cents', 40000))) ->> 'version'), '3');
select test.eq('the typed charge and the fee survive the deposit edit', test.q5_line('rental_charge') || '|' || test.q5_line('lead_time'), '40000|6000');
select test.eq('the offer sent equals the booking again', test.q5_offer_total(), test.q5_total());

-- 3. waive while the offer is out: a new version without the fee; taking it back puts it again
select test.eq('waive with an offer out: version 4', (app.door(test.id('q5_admin'), 'aal2', 'ops_do', 'short_notice_waive', jsonb_build_object('booking', test.id('booking:Q5-1'), 'waive', true, 'reason', 'Customer called in')) ->> 'offer_version'), '4');
select test.eq('waived: no short-notice fee, the offer is out again', test.q5_line('lead_time') || '|' || (select status::text from bookings where booking_number = 'Q5-1'), '0|offered');
select test.eq('waived: the offer sent equals the booking', test.q5_offer_total(), test.q5_total());
select test.eq('waiver taken back: version 5', (app.door(test.id('q5_admin'), 'aal2', 'ops_do', 'short_notice_waive', jsonb_build_object('booking', test.id('booking:Q5-1'), 'waive', false, 'reason', 'Put it back')) ->> 'offer_version'), '5');
select test.eq('the fee is back', test.q5_line('lead_time'), 6000::bigint);
select test.eq('and the offer equals the booking', test.q5_offer_total(), test.q5_total());

-- 4. the checks come first: no reason, nothing opened
select test.throws('a waiver without a reason is refused and the offer stays out', $$select app.door(test.id('q5_admin'), 'aal2', 'ops_do', 'short_notice_waive', jsonb_build_object('booking', test.id('booking:Q5-1'), 'waive', true, 'reason', 'x'))$$);
select test.eq('the offer is still out at version 5', (select status::text || current_offer_version from bookings where booking_number = 'Q5-1'), 'offered5');

-- 5. REQ-571 (7010): delivery removed on an offer edit: the place is our location, never the old delivery address
select test.mk_booking('Q5-2', 'Q5V', 'q5_r', to_char(app.today() + 10, 'YYYY-MM-DD') || ' 10:00', to_char(app.today() + 13, 'YYYY-MM-DD') || ' 10:00', 'requested', 30000);
select app.set_booking_places(test.id('booking:Q5-2'), test.id('q5_admin'), '{"pickup_location": {"kind": "delivery", "address": "12 Example Ave, Toronto", "distance_km": 10}}');
select test.eq('REQ-571: the request is delivered to the customer''s address', (select pickup_location_kind || '|' || pickup_place from bookings where booking_number = 'Q5-2'), 'delivery|12 Example Ave, Toronto');
select test.eq('REQ-571: offer v1 goes out', (app.door(test.id('q5_cs'), 'aal2', 'va_do', 'send_offer', jsonb_build_object('booking', test.id('booking:Q5-2'), 'sales_choice', 'for_carmacars')) ->> 'version'), '1');
-- the review screen sends the address box as it was with the new kind
select test.eq('REQ-571: delivery removed: version 2', (app.door(test.id('q5_admin'), 'aal2', 'ops_do', 'offer_revise', jsonb_build_object('booking', test.id('booking:Q5-2'), 'notify', false, 'expected_version', 1, 'changes', '{}'::jsonb,
  'places', jsonb_build_object('pickup_location', jsonb_build_object('kind', 'our_location', 'address', '12 Example Ave, Toronto')))) ->> 'version'), '2');
select test.eq('REQ-571: our location keeps no address of its own', (select pickup_location_kind || '|' || pickup_method || '|' || coalesce(pickup_place, 'none') from bookings where booking_number = 'Q5-2'), 'our_location|collected|none');
select test.eq('REQ-571: the offer email and pages show the CarmaCars address', app.booking_leg_place(test.id('booking:Q5-2'), 'pickup'),
  coalesce(nullif(btrim((app.settings()).company_address), ''), 'Our location'));

-- 6. REQ-1347: the message staff type with an offer is in its email, also when the dates are the request's own
select test.mk_booking('Q5-3', 'Q5V', 'q5_r', to_char(app.today() + 20, 'YYYY-MM-DD') || ' 10:00', to_char(app.today() + 23, 'YYYY-MM-DD') || ' 10:00', 'requested', 30000);
select test.eq('REQ-1347: an offer goes out with a message', (app.door(test.id('q5_cs'), 'aal2', 'va_do', 'send_offer', jsonb_build_object('booking', test.id('booking:Q5-3'), 'sales_choice', 'for_carmacars', 'message', 'Bring the child seat form with you')) ->> 'version'), '1');
select test.flush();
select test.eq('REQ-1347: the email carries the message and shows it by itself',
  (select (o.payload ->> 'has_note') || '|' || (o.payload ->> 'offer_note') || '|' || (o.missing_variables = '{}')
     from notification_outbox o where o.code = 'renter_offer_ready' and o.booking_id = test.id('booking:Q5-3')), 'true|Bring the child seat form with you|true');

-- 7. REQ-1335: add-ons and winter tires on an offer that is out send its next version (they asked for a withdrawal before)
select test.eq('REQ-1335: winter tires on an offer that is out: version 2',
  (app.door(test.id('q5_admin'), 'aal2', 'ops_do', 'winter_tire_set', jsonb_build_object('booking', 'Q5-3', 'rate_cents', 1000, 'reason', 'Agreed on the phone')) ->> 'offer_version'), '2');
select test.eq('REQ-1335: the same rate saved again leaves the offer alone',
  (app.door(test.id('q5_admin'), 'aal2', 'ops_do', 'winter_tire_set', jsonb_build_object('booking', 'Q5-3', 'rate_cents', 1000, 'reason', 'Again')) ->> 'offer_version') is null
  and (select current_offer_version = 2 and status = 'offered' from bookings where booking_number = 'Q5-3'), true);
select test.eq('REQ-1335: the add-on taken off: version 3',
  (app.booking_addon_remove(test.id('q5_admin'), (select id from booking_addons where booking_id = test.id('booking:Q5-3') and status = 'confirmed'), 'Not needed') ->> 'offer_version'), '3');
create function test.q5_same(p_number text) returns text language sql stable as $$
  select (o.total_cents = b.total_due_at_booking_cents) || '|' || b.status from bookings b join booking_offers o on o.booking_id = b.id and o.version = b.current_offer_version where b.booking_number = p_number $$;
select test.eq('REQ-1335: the offer that is out equals the booking', test.q5_same('Q5-3'), 'true|offered');

-- 8. REQ-1335: on a confirmed, paid booking a dearer charge is a balance and a lower one a credit; the renter is told each time
create function test.q5_events(p_code text) returns bigint language sql stable as $$ select count(*) from app_events where code = p_code and entity_id = test.id('booking:Q5-4') $$;
create function test.q5_money() returns text language sql stable as $$
  select app.booking_part_open(test.id('booking:Q5-4'), 'balance') || '|' || app.booking_credit_cents(test.id('booking:Q5-4')) || '|'
    || (select count(*) from tasks where task_type = 'change_refund' and booking_id = test.id('booking:Q5-4') and status in ('open', 'in_progress', 'waiting')) $$;
create function test.q5_fee(p jsonb) returns jsonb language sql as $$
  select app.door(test.id('q5_admin'), 'aal2', 'ops_do', 'booking_custom_fee', jsonb_build_object('booking', 'Q5-4', 'hst', false) || p) $$;
select test.mk_booking('Q5-4', 'Q5V', 'q5_r', to_char(app.today() + 30, 'YYYY-MM-DD') || ' 10:00', to_char(app.today() + 33, 'YYYY-MM-DD') || ' 10:00', 'confirmed', 30000);
select app.sync_booking_price(test.id('booking:Q5-4'));
select test.eq('paid in full: nothing owed either way', test.q5_money(), '0|0|0');
select test.eq('a dearer charge: the renter is told', test.q5_fee('{"label": "Second key", "amount_cents": 5000}') ->> 'told', 'true');
select test.eq('and owes it', test.q5_money() || ' ' || test.q5_events('renter_charge_added'), '5000|0|0 1');
select app.booking_fees_change(test.id('q5_admin'), '{"booking": "Q5-4", "lines": {"custom_fee": 0}, "reason": "Key found", "tell_renter": false}');
select test.eq('taken off again, quietly: nothing owed and no email', test.q5_money() || ' ' || test.q5_events('renter_price_changed'), '0|0|0 0');
select test.q5_fee('{"label": "Second key", "amount_cents": 5000}');
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
select id, renter_id, 'booking_total', 'charge', 'card', 5000, 'succeeded', now() from bookings where booking_number = 'Q5-4';
select test.eq('added again and paid', test.q5_money(), '0|0|0');
select test.eq('a charge taken off after it was paid: the renter is told',
  app.booking_fees_change(test.id('q5_admin'), '{"booking": "Q5-4", "lines": {"custom_fee": 0}, "reason": "Key found"}') ->> 'told', 'true');
select test.eq('and has a credit that waits for approval, with its To do', test.q5_money() || ' ' || test.q5_events('renter_price_changed'), '0|5000|1 1');
select test.eq('money out only waits: nothing is refunded', (select string_agg(status::text || ':' || refund_of, ',') from refunds where booking_id = test.id('booking:Q5-4')), 'pending_approval:booking_change');
select test.q5_fee('{"label": "Car seat", "amount_cents": 2000}');
select test.eq('a charge after it takes the credit down', test.q5_money(), '0|3000|1');
select test.q5_fee('{"label": "Second key", "amount_cents": 6000}');
select test.eq('and past it: the credit is gone and the rest is owed', test.q5_money(), '3000|0|0');
select test.flush();
select test.eq('the price changed email is built with every variable', (select count(*) filter (where missing_variables = '{}') || '/' || count(*) from notification_outbox where code = 'renter_price_changed' and booking_id = test.id('booking:Q5-4')), '2/2');

-- a paid add-on taken off has its own refund; the next change of price never makes a second one for it
select test.mk_booking('Q5-5', 'Q5V', 'q5_r', to_char(app.today() + 40, 'YYYY-MM-DD') || ' 10:00', to_char(app.today() + 43, 'YYYY-MM-DD') || ' 10:00', 'confirmed', 30000);
select app.sync_booking_price(test.id('booking:Q5-5'));
select app.door(test.id('q5_admin'), 'aal2', 'ops_do', 'winter_tire_set', jsonb_build_object('booking', 'Q5-5', 'rate_cents', 1000, 'reason', 'Asked for them'));
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
select id, renter_id, 'booking_total', 'charge', 'card', app.booking_part_open(id, 'balance'), 'succeeded', now() from bookings where booking_number = 'Q5-5';
select app.booking_addon_remove(test.id('q5_admin'), (select id from booking_addons where booking_id = test.id('booking:Q5-5') and status = 'confirmed'), 'Not needed');
select test.eq('the add-on has its refund', (select count(*) || ' ' || min(reason::text) from refunds where booking_id = test.id('booking:Q5-5')), '1 addon_removed');
select app.booking_custom_fee(test.id('q5_admin'), '{"booking": "Q5-5", "label": "Map", "amount_cents": 1000, "hst": false}');
select test.eq('a fee after it makes no second refund', (select count(*) from refunds where booking_id = test.id('booking:Q5-5') and status <> 'rejected'), 1::bigint);

-- 9. REQ-1335 (7529): a fee change on a paid booking leaves the Protection Plan at the price the renter agreed to
select test.mk_booking('Q5-6', 'Q5V', 'q5_r', to_char(app.today() + 50, 'YYYY-MM-DD') || ' 10:00', to_char(app.today() + 52, 'YYYY-MM-DD') || ' 10:00', 'confirmed', 20000);
update bookings set coverage_option = 3, request_details = coalesce(request_details, '{}'::jsonb) where booking_number = 'Q5-6';
select app.sync_booking_price(test.id('booking:Q5-6'));
create function test.q5_plan() returns bigint language sql stable as $$ select app.booking_line_key_cents(test.id('booking:Q5-6'), 'coverage_sold') $$;
create temp table q5_plan_was as select test.q5_plan() as cents;
select test.eq('the booking has a plan with a price', (select cents > 0 from q5_plan_was), true);
insert into coverage_prices (vehicle_id, amount_cents, per_day, effective_from) select vehicle_id, 9900, true, app.today() from bookings where booking_number = 'Q5-6';
select test.eq('the price table asks more today', (app.coverage_plan_line(test.id('booking:Q5-6')) ->> 'amount_cents')::bigint > (select cents from q5_plan_was), true);
select app.booking_custom_fee(test.id('q5_admin'), '{"booking": "Q5-6", "label": "Map", "amount_cents": 1000, "hst": false}');
select app.booking_fees_change(test.id('q5_admin'), '{"booking": "Q5-6", "lines": {"custom_fee": 0}, "reason": "Not needed", "tell_renter": false}');
select test.eq('another fee changed: the plan keeps its price', test.q5_plan(), (select cents from q5_plan_was));
select app.door(test.id('q5_admin'), 'aal2', 'ops_do', 'winter_tire_set', jsonb_build_object('booking', 'Q5-6', 'rate_cents', 1000, 'reason', 'Asked for them'));
select test.eq('winter tires added: the plan keeps its price', test.q5_plan(), (select cents from q5_plan_was));
select app.booking_addon_remove(test.id('q5_admin'), (select id from booking_addons where booking_id = test.id('booking:Q5-6') and status = 'confirmed'), 'Not needed');
select test.eq('and taken off: still its price', test.q5_plan(), (select cents from q5_plan_was));
select test.eq('nothing is left behind that would freeze the plan', (select count(*) from booking_line_overrides where booking_id = test.id('booking:Q5-6') and line_key = 'coverage_sold'), 0::bigint);
select test.eq('new dates price the plan afresh',
  (select l ->> 'amount_cents' from jsonb_array_elements(app.price_lines(app.booking_price_spec(test.id('booking:Q5-6'),
     jsonb_build_object('return_at', (select return_at + interval '2 days' from bookings where booking_number = 'Q5-6')))) -> 'lines') l where l ->> 'charge_type' = 'coverage_sold'), '39600');
select app.booking_fees_change(test.id('q5_admin'), '{"booking": "Q5-6", "lines": {"coverage_sold": null}, "reason": "Back to the table", "tell_renter": false}');
select test.eq('asked for: the plan goes to the price table', test.q5_plan(), 19800::bigint);
