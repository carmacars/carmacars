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
update coverage_prices set amount_cents = 12000 where amount_cents = 9900 and vehicle_id = (select vehicle_id from bookings where booking_number = 'Q5-6');
select test.eq('7684: the price table goes up again', app.coverage_plan_line(test.id('booking:Q5-6')) ->> 'amount_cents', '24000');
update bookings set lead_time_bps = 1000 where booking_number = 'Q5-6';
select app.short_notice_waive(test.id('q5_admin'), '{"booking": "Q5-6", "waive": true, "reason": "Our mistake", "tell_renter": false}');
select test.eq('7684: the short-notice charge waived: the plan keeps its price', test.q5_plan(), 19800::bigint);
select app.booking_insurer_fees_set(test.id('q5_admin'), test.id('booking:Q5-6'), '{"vlf": 0}');
select test.eq('7684: insurer charges saved: the plan keeps its price', test.q5_plan(), 19800::bigint);

-- 10. REQ-1335 (7684): a paid extension is not billed again by a later fee change
create function test.q5_own(p text) returns text language sql stable as $$
  select b.total_due_at_booking_cents || '|' || app.booking_part_open(b.id, 'balance') || '|' || app.booking_credit_cents(b.id) from bookings b where b.booking_number = p $$;
create function test.q5_line(p text, p_code text) returns bigint language sql stable as $$ select app.booking_line_key_cents(test.id('booking:' || p), p_code) $$;
select test.mk_booking('Q5-7', 'Q5V', 'q5_r', to_char(app.today() + 60, 'YYYY-MM-DD') || ' 10:00', to_char(app.today() + 64, 'YYYY-MM-DD') || ' 10:00', 'confirmed', 40000);
update bookings set coverage_option = 3, request_details = coalesce(request_details, '{}'::jsonb) where booking_number = 'Q5-7';
select app.sync_booking_price(test.id('booking:Q5-7'));
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
select id, renter_id, 'booking_total', 'charge', 'card', app.booking_part_open(id, 'balance'), 'succeeded', now() from bookings where booking_number = 'Q5-7' and app.booking_part_open(id, 'balance') > 0;
create temp table q5_ext as select total_due_at_booking_cents as total, test.q5_line('Q5-7', 'coverage_sold') as plan, test.q5_own('Q5-7') as own from bookings where booking_number = 'Q5-7';
select app.request_extension(test.id('booking:Q5-7'), test.id('q5_admin'), (select return_at + interval '3 days' from bookings where booking_number = 'Q5-7'));
select app.approve_extension(id, test.id('q5_admin')) from booking_extensions where booking_id = test.id('booking:Q5-7') and status = 'requested';
select app.confirm_extension_payment(id, '{"processor": "airwallex", "payment_id": "pi_test_q57"}'::jsonb, total_cents, now(), test.id('q5_admin'))
  from booking_extensions where booking_id = test.id('booking:Q5-7') and status = 'approved';
select test.eq('the extension is paid and on its own line', (select count(*) || '|' || (sum(amount_cents) > 0) from booking_line_items where booking_id = test.id('booking:Q5-7') and stage = 'extension' and voided_at is null), '1|true');
select app.booking_custom_fee(test.id('q5_admin'), '{"booking": "Q5-7", "label": "Map", "amount_cents": 1000, "hst": false}');
select test.eq('a $10 fee after a paid extension: the renter owes $10', test.q5_own('Q5-7'), (select total + 1000 || '|1000|0' from q5_ext));
select app.booking_fees_change(test.id('q5_admin'), '{"booking": "Q5-7", "lines": {"custom_fee": 0}, "reason": "Not needed", "tell_renter": false}');
select test.eq('and taken off: the booking as it was', test.q5_own('Q5-7'), (select own from q5_ext));
select app.sync_booking_price(test.id('booking:Q5-7'));
select test.eq('priced again with nothing changed: the same, the plan for its 4 days', test.q5_own('Q5-7') || '|' || test.q5_line('Q5-7', 'coverage_sold'), (select own || '|' || plan from q5_ext));
select app.door(test.id('q5_admin'), 'aal2', 'ops_do', 'winter_tire_set', jsonb_build_object('booking', 'Q5-7', 'rate_cents', 1000, 'reason', 'Asked for them'));
select test.eq('a charge a day put on after the extension covers all 7 days',
  (select sum(amount_cents) from booking_line_items where booking_id = test.id('booking:Q5-7') and charge_type in ('winter_tire', 'addon') and stage = 'booking' and voided_at is null), 7000::bigint);
select app.request_extension(test.id('booking:Q5-7'), test.id('q5_admin'), (select return_at + interval '3 days' from bookings where booking_number = 'Q5-7'));
select app.approve_extension(id, test.id('q5_admin')) from booking_extensions where booking_id = test.id('booking:Q5-7') and status = 'requested';
select test.eq('a second extension: 3 days of the plan, the rental and the tires at their price a day',
  (select total_cents from booking_extensions where booking_id = test.id('booking:Q5-7') and status = 'approved'), (select round((total + 4000 * 1.13) * 3 / 4) from q5_ext)::bigint);
select app.confirm_extension_payment(id, '{"processor": "airwallex", "payment_id": "pi_test_q57b"}'::jsonb, total_cents, now(), test.id('q5_admin'))
  from booking_extensions where booking_id = test.id('booking:Q5-7') and status = 'approved';
select app.booking_custom_fee(test.id('q5_admin'), '{"booking": "Q5-7", "label": "Map", "amount_cents": 1000, "hst": false}');
select test.eq('a fee after both: the tires stay at the 7 days they were charged for', test.q5_own('Q5-7'), (select total + 7910 + 1000 || '|' || 7910 + 1000 || '|0' from q5_ext));

-- a non-refundable booking: the paid extension is confirmed (it was refused after the money was taken)
select test.mk_booking('Q5-9', 'Q5V', 'q5_r', to_char(app.today() + 100, 'YYYY-MM-DD') || ' 10:00', to_char(app.today() + 104, 'YYYY-MM-DD') || ' 10:00', 'confirmed', 40000);
update bookings set booking_type = 'non_refundable', discount_cents = 4000 where booking_number = 'Q5-9';
select app.sync_booking_price(test.id('booking:Q5-9'));
create temp table q5_nr as select total_due_at_booking_cents as total from bookings where booking_number = 'Q5-9';
select app.request_extension(test.id('booking:Q5-9'), test.id('q5_admin'), (select return_at + interval '3 days' from bookings where booking_number = 'Q5-9'));
select app.approve_extension(id, test.id('q5_admin')) from booking_extensions where booking_id = test.id('booking:Q5-9') and status = 'requested';
select test.eq('non-refundable: the paid extension is confirmed', (select app.confirm_extension_payment(id, '{"processor": "airwallex", "payment_id": "pi_test_q59"}'::jsonb, total_cents, now(), test.id('q5_admin')) ->> 'ok'
  from booking_extensions where booking_id = test.id('booking:Q5-9') and status = 'approved'), 'true');
select app.booking_custom_fee(test.id('q5_admin'), '{"booking": "Q5-9", "label": "Map", "amount_cents": 1000, "hst": false}');
select test.eq('and a fee after it adds only the fee', (select total_due_at_booking_cents from bookings where booking_number = 'Q5-9'), (select total + 1000 from q5_nr)::bigint);
select test.eq('its discount is that of its own rental, not of the extension sold with the discount already in it', (select discount_cents from bookings where booking_number = 'Q5-9'), 4000::bigint);
-- a daily charge put on between the approval and the payment is not in the price paid: it covers all the days itself
select test.mk_booking('Q5-10', 'Q5V', 'q5_r', to_char(app.today() + 120, 'YYYY-MM-DD') || ' 10:00', to_char(app.today() + 124, 'YYYY-MM-DD') || ' 10:00', 'confirmed', 40000);
select app.sync_booking_price(test.id('booking:Q5-10'));
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
select id, renter_id, 'booking_total', 'charge', 'card', app.booking_part_open(id, 'balance'), 'succeeded', now() from bookings where booking_number = 'Q5-10' and app.booking_part_open(id, 'balance') > 0;
select app.request_extension(test.id('booking:Q5-10'), test.id('q5_admin'), (select return_at + interval '3 days' from bookings where booking_number = 'Q5-10'));
select app.approve_extension(id, test.id('q5_admin')) from booking_extensions where booking_id = test.id('booking:Q5-10') and status = 'requested';
select pg_sleep(0.05);
select app.door(test.id('q5_admin'), 'aal2', 'ops_do', 'winter_tire_set', jsonb_build_object('booking', 'Q5-10', 'rate_cents', 1000, 'reason', 'Asked for them'));
select app.confirm_extension_payment(id, '{"processor": "airwallex", "payment_id": "pi_test_q510"}'::jsonb, total_cents, now(), test.id('q5_admin'))
  from booking_extensions where booking_id = test.id('booking:Q5-10') and status = 'approved';
select app.booking_custom_fee(test.id('q5_admin'), '{"booking": "Q5-10", "label": "Map", "amount_cents": 1000, "hst": false}');
select test.eq('tires put on before the extension was paid: 7 days of them are owed', test.q5_own('Q5-10') , (select 45200 + 7910 + 1000 || '|' || 7910 + 1000 || '|0'));
-- the insurer's extension line holds the rental alone: the daily fees keep all days
select test.mk_booking('Q5-8', 'Q5V', 'q5_r', to_char(app.today() + 80, 'YYYY-MM-DD') || ' 10:00', to_char(app.today() + 84, 'YYYY-MM-DD') || ' 10:00', 'confirmed', 40000);
insert into insurers (id, name, billing_email) values (test.id('insurer:q5'), 'Example Insurance Q5', 'claims-q5@example.test');
update bookings set bill_to = 'insurer', insurer_id = test.id('insurer:q5'), insurer_claim_number = 'CLM-Q5-1', request_details = coalesce(request_details, '{}'::jsonb) where booking_number = 'Q5-8';
select app.booking_insurer_fees_set(test.id('q5_admin'), test.id('booking:Q5-8'), '{"vlf": 400}');
create temp table q5_ins as select rental_charge_cents as rental, test.q5_line('Q5-8', 'rental_charge') as line from bookings where booking_number = 'Q5-8';
select app.insurer_rental_extend(test.id('q5_admin'), jsonb_build_object('booking', 'Q5-8', 'return_at', (select return_at + interval '3 days' from bookings where booking_number = 'Q5-8'), 'reason', 'Repair runs late'));
select app.booking_insurer_fees_set(test.id('q5_admin'), test.id('booking:Q5-8'), '{"vlf": 500}');
select test.eq('insurer: the rental is billed once, the daily fee for 7 days',
  (select (rental_charge_cents > (select rental from q5_ins)) || '|' || (test.q5_line('Q5-8', 'rental_charge') = (select line from q5_ins)) || '|' || test.q5_line('Q5-8', 'vlf') from bookings where booking_number = 'Q5-8'), 'true|true|3500');
-- an insurer's rental made longer through a paid extension: it is sold charge by charge, without the add-ons, so a child seat covers all days
select test.mk_booking('Q5-11', 'Q5V', 'q5_r', to_char(app.today() + 140, 'YYYY-MM-DD') || ' 10:00', to_char(app.today() + 144, 'YYYY-MM-DD') || ' 10:00', 'confirmed', 40000);
insert into booking_addons (booking_id, addon_id, quantity, name, fee_type_code, pricing_unit, unit_price_cents, hst_applies, status, added_via, added_by, confirmed_at)
select test.id('booking:Q5-11'), id, 1, name, fee_type_code, pricing_unit, price_cents, true, 'confirmed', 'offer', test.id('q5_admin'), now() from addons where code = 'child_seat';
update bookings set bill_to = 'insurer', insurer_id = test.id('insurer:q5'), insurer_claim_number = 'CLM-Q5-2', request_details = coalesce(request_details, '{}'::jsonb) where booking_number = 'Q5-11';
select app.sync_booking_price(test.id('booking:Q5-11'));
select app.door(test.id('q5_admin'), 'aal2', 'ops_do', 'winter_tire_set', jsonb_build_object('booking', 'Q5-11', 'rate_cents', 1000, 'reason', 'Asked for them'));
create function test.q5_part(p text, p_code text, p_stage text) returns bigint language sql stable as $$
  select coalesce(sum(amount_cents), 0)::bigint from booking_line_items where booking_id = test.id('booking:' || p) and charge_type = p_code and stage::text = p_stage and voided_at is null $$;
select app.request_extension(test.id('booking:Q5-11'), test.id('q5_admin'), (select return_at + interval '3 days' from bookings where booking_number = 'Q5-11'));
select app.approve_extension(id, test.id('q5_admin')) from booking_extensions where booking_id = test.id('booking:Q5-11') and status = 'requested';
select app.confirm_extension_payment(id, '{"processor": "airwallex", "payment_id": "pi_test_q511"}'::jsonb, total_cents, now(), test.id('q5_admin'))
  from booking_extensions where booking_id = test.id('booking:Q5-11') and status = 'approved';
select app.sync_booking_price(test.id('booking:Q5-11'));
select test.eq('insurer: the seat was not in the extension, so it covers 7 days', test.q5_part('Q5-11', 'addon', 'booking') || '|' || test.q5_part('Q5-11', 'addon', 'extension'), 7 * (select price_cents from addons where code = 'child_seat') || '|0');
-- the next extension costs the same a day as the first one
select test.eq('insurer: a second extension keeps the booked rate', (app.preview_extension(b.id, b.return_at + interval '3 days') ->> 'rental_difference_cents')::bigint,
  test.q5_part('Q5-11', 'rental_charge', 'extension')) from bookings b where booking_number = 'Q5-11';
-- a daily charge taken off and put back after an extension that held it: the next extension keeps its price a day
create temp table q5_day as select app.booking_all_in(test.id('booking:Q5-7')) ->> 'per_day_cents' as cents;
select app.booking_addon_remove(test.id('q5_admin'), (select id from booking_addons where booking_id = test.id('booking:Q5-7') and status = 'confirmed'), 'Taken off');
select app.door(test.id('q5_admin'), 'aal2', 'ops_do', 'winter_tire_set', jsonb_build_object('booking', 'Q5-7', 'rate_cents', 1000, 'reason', 'Put back'));
select test.eq('tires off and on again: the price a day of the next extension stays', app.booking_all_in(test.id('booking:Q5-7')) ->> 'per_day_cents', (select cents from q5_day));

-- ================================================================ 11. 7703: a later change of what an extension sold
-- 4 days at $100 with the Protection Plan, extended 10 days at the all-in price a day
create function test.q5_long(p text, p_start integer, p_plan boolean, p_type text default 'standard') returns void language plpgsql as $$
begin
  perform test.mk_booking(p, 'Q5V', 'q5_r', to_char(app.today() + p_start, 'YYYY-MM-DD') || ' 10:00', to_char(app.today() + p_start + 4, 'YYYY-MM-DD') || ' 10:00', 'confirmed', 40000, p_type => p_type::booking_type);
  update bookings set coverage_option = case when p_plan then 3 else coverage_option end, request_details = coalesce(request_details, '{}'::jsonb) where booking_number = p;
  perform app.sync_booking_price(test.id('booking:' || p));
  insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
  select id, renter_id, 'booking_total', 'charge', 'card', app.booking_part_open(id, 'balance'), 'succeeded', now() from bookings where booking_number = p and app.booking_part_open(id, 'balance') > 0;
  perform app.request_extension(b.id, test.id('q5_admin'), b.return_at + interval '10 days') from bookings b where b.booking_number = p;
  perform app.approve_extension(id, test.id('q5_admin')) from booking_extensions where booking_id = test.id('booking:' || p) and status = 'requested';
  perform app.confirm_extension_payment(id, jsonb_build_object('processor', 'airwallex', 'payment_id', 'pi_test_' || p), total_cents, now(), test.id('q5_admin'))
    from booking_extensions where booking_id = test.id('booking:' || p) and status = 'approved';
end $$;
-- own total | open | refund waiting on the booking | refund waiting on the extension | the extension's own total
create function test.q5_long_is(p text) returns text language sql stable as $$
  select b.total_due_at_booking_cents || '|' || app.booking_part_open(b.id, 'balance') || '|'
    || coalesce((select sum(r.amount_cents) from refunds r left join booking_extensions e on e.payment_id = r.payment_id where r.booking_id = b.id and r.status = 'pending_approval' and e.id is null), 0) || '|'
    || coalesce((select sum(r.amount_cents) from refunds r join booking_extensions e on e.payment_id = r.payment_id where r.booking_id = b.id and r.status = 'pending_approval'), 0) || '|'
    || (select coalesce(sum(l.amount_cents + l.hst_cents), 0) from booking_line_items l where l.booking_id = b.id and l.stage = 'extension' and l.voided_at is null)
    from bookings b where b.booking_number = p $$;
create function test.q5_edit(p text, p_changes jsonb) returns jsonb language sql as $$
  select app.booking_staff_edit(test.id('q5_admin'), jsonb_build_object('booking', p, 'changes', p_changes, 'reason', 'Test')) $$;

select test.q5_long('Q5-12', 160, false);
create temp table q5_l as select b.total_due_at_booking_cents as own, (select sum(total_cents) from booking_extensions e where e.booking_id = b.id and e.status = 'confirmed') as ext, 0::bigint as plan from bookings b where booking_number = 'Q5-12';
select test.eq('10 more days at the same price a day', (select ext * 4 = own * 10 from q5_l), true);
select test.eq('nothing changed: priced again it is the same', test.q5_long_is('Q5-12'), (select own || '|0|0|0|' || ext from q5_l));
select test.q5_edit('Q5-12', jsonb_build_object('return_at', (select pickup_at + interval '5 days' from bookings where booking_number = 'Q5-12')));
select test.eq('cut from 14 to 5 days: 9 of the 10 extended days are owed back, the first 4 stay', test.q5_long_is('Q5-12'), (select own || '|0|0|' || (ext * 9 / 10)::bigint || '|' || (ext / 10)::bigint from q5_l));
select app.sync_booking_price(test.id('booking:Q5-12'));
select test.eq('priced again: no second refund', test.q5_long_is('Q5-12'), (select own || '|0|0|' || (ext * 9 / 10)::bigint || '|' || (ext / 10)::bigint from q5_l));
-- put back before the refund is approved: no bill beside a refund; cut again it is owed back again
select test.q5_edit('Q5-12', jsonb_build_object('return_at', (select pickup_at + interval '9 days' from bookings where booking_number = 'Q5-12')));
select test.eq('put back to 9 days: 5 of the 10 are owed back', test.q5_long_is('Q5-12'), (select own || '|0|0|' || (ext / 2)::bigint || '|' || (ext / 2)::bigint from q5_l));
select test.q5_edit('Q5-12', jsonb_build_object('return_at', (select pickup_at + interval '14 days' from bookings where booking_number = 'Q5-12')));
select test.eq('all put back: nothing owed, no refund', test.q5_long_is('Q5-12'), (select own || '|0|0|0|' || ext from q5_l));
select test.q5_edit('Q5-12', jsonb_build_object('return_at', (select pickup_at + interval '5 days' from bookings where booking_number = 'Q5-12')));
select test.eq('and cut again', test.q5_long_is('Q5-12'), (select own || '|0|0|' || (ext * 9 / 10)::bigint || '|' || (ext / 10)::bigint from q5_l));
select test.eq('a cancellation counts the credit that waits once', (app.preview_cancellation(b.id) ->> 'total_paid_cents')::bigint, app.booking_paid_cents(b.id) - (select (ext * 9 / 10)::bigint from q5_l))
  from bookings b where booking_number = 'Q5-12';
select test.q5_edit('Q5-12', jsonb_build_object('return_at', (select pickup_at + interval '3 days' from bookings where booking_number = 'Q5-12')));
select test.eq('and to 3 days: all of the extension and one first day', test.q5_long_is('Q5-12'), (select own * 3 / 4 || '|0|' || own / 4 || '|' || ext || '|0' from q5_l));

select test.q5_long('Q5-13', 180, true);
truncate q5_l; insert into q5_l select b.total_due_at_booking_cents, (select sum(total_cents) from booking_extensions e where e.booking_id = b.id and e.status = 'confirmed'),
  (select amount_cents + hst_cents from booking_line_items l where l.booking_id = b.id and l.charge_type = 'coverage_sold' and l.stage = 'booking' and l.voided_at is null) from bookings b where booking_number = 'Q5-13';
select test.q5_edit('Q5-13', '{"daily_rate_cents": 11000}');
select test.eq('a new daily rate, $10 more: 14 days of it are owed, the plan stays paid', test.q5_long_is('Q5-13'), (select own + 14 * 1130 || '|' || 14 * 1130 || '|0|0|' || ext from q5_l));
select test.q5_edit('Q5-13', '{"daily_rate_cents": 10000}');
select test.eq('and back: nothing owed, nothing to refund', test.q5_long_is('Q5-13'), (select own || '|0|0|0|' || ext from q5_l));
update bookings set coverage_option = 1 where booking_number = 'Q5-13';
create temp table q5_t0 as select total_due_at_booking_cents as t from bookings where booking_number = 'Q5-13';
select app.sync_booking_price(test.id('booking:Q5-13'));
select app.booking_price_told(test.id('q5_admin'), test.id('booking:Q5-13'), (select t from q5_t0), 0, 'The plan was taken off', false);
select test.ok('the plan taken off: its 14 days are given back, 4 on the booking and 10 on the extension',
  (select abs(split_part(v, '|', 3)::bigint - plan) <= 1 and abs(split_part(v, '|', 4)::bigint - plan * 10 / 4) <= 2 and split_part(v, '|', 2) = '0'
          and split_part(v, '|', 4)::bigint + split_part(v, '|', 5)::bigint = ext from q5_l, test.q5_long_is('Q5-13') v), (select test.q5_long_is('Q5-13') || ' of ' || own || '|' || ext || '|' || plan from q5_l));
-- cut, then extended again and paid: the new days are the new extension's, the refund of the first one stays
select test.q5_long('Q5-15', 220, false);
truncate q5_l; insert into q5_l select b.total_due_at_booking_cents, (select sum(total_cents) from booking_extensions e where e.booking_id = b.id and e.status = 'confirmed'), 0 from bookings b where booking_number = 'Q5-15';
select test.q5_edit('Q5-15', jsonb_build_object('return_at', (select pickup_at + interval '5 days' from bookings where booking_number = 'Q5-15')));
select app.request_extension(b.id, test.id('q5_admin'), b.return_at + interval '2 days') from bookings b where b.booking_number = 'Q5-15';
select app.approve_extension(id, test.id('q5_admin')) from booking_extensions where booking_id = test.id('booking:Q5-15') and status = 'requested';
select app.confirm_extension_payment(id, '{"processor": "airwallex", "payment_id": "pi_test_q515"}'::jsonb, total_cents, now(), test.id('q5_admin'))
  from booking_extensions where booking_id = test.id('booking:Q5-15') and status = 'approved';
select app.sync_booking_price(test.id('booking:Q5-15'));
select test.eq('cut, then extended again: 1 and 2 days on the extensions, the refund stays', test.q5_long_is('Q5-15'), (select own || '|0|0|' || (ext * 9 / 10)::bigint || '|' || (ext * 3 / 10)::bigint from q5_l));
select test.q5_edit('Q5-15', jsonb_build_object('return_at', (select pickup_at + interval '9 days' from bookings where booking_number = 'Q5-15')));
select test.eq('and made longer by staff: 2 more days are owed on the booking', test.q5_long_is('Q5-15'), (select own + own / 2 || '|' || own / 2 || '|0|' || (ext * 9 / 10)::bigint || '|' || (ext * 3 / 10)::bigint from q5_l));
-- with the plan: a cut keeps the plan of the first 4 days whole, and a cut to those days owes back the extension alone
select test.q5_long('Q5-16', 240, true);
truncate q5_l; insert into q5_l select b.total_due_at_booking_cents, (select sum(total_cents) from booking_extensions e where e.booking_id = b.id and e.status = 'confirmed'), 0 from bookings b where booking_number = 'Q5-16';
select test.q5_edit('Q5-16', jsonb_build_object('return_at', (select pickup_at + interval '5 days' from bookings where booking_number = 'Q5-16')));
select test.ok('with the plan, cut from 14 to 5 days: 9 of the 10 extended days are owed back, nothing on the first 4',
  (select v like own || '|0|0|%' and abs(split_part(v, '|', 4)::bigint - ext * 9 / 10) <= 1 from q5_l, test.q5_long_is('Q5-16') v), test.q5_long_is('Q5-16'));
select test.q5_edit('Q5-16', jsonb_build_object('return_at', (select pickup_at + interval '4 days' from bookings where booking_number = 'Q5-16')));
select test.eq('with the plan, cut to the first 4 days: the whole extension is owed back', test.q5_long_is('Q5-16'), (select own || '|0|0|' || ext || '|0' from q5_l));
-- put back past what the refund still holds: part of the days come back, the rest are owed as new days
-- (the other 7 days were paid back)
update refunds set amount_cents = (select ext * 3 / 10 from q5_l) where booking_id = test.id('booking:Q5-16') and status = 'pending_approval';
insert into refunds (booking_id, payment_id, reason, refund_of, amount_cents, status, approved_by, approved_at, note)
select r.booking_id, r.payment_id, 'other', 'booking_change', ext - r.amount_cents, 'paid', test.id('q5_admin'), now(), 'Test' from refunds r, q5_l where r.booking_id = test.id('booking:Q5-16') and r.status = 'pending_approval';
select test.q5_edit('Q5-16', jsonb_build_object('return_at', (select pickup_at + interval '9 days' from bookings where booking_number = 'Q5-16')));
select test.ok('put back 5 days with a refund of 3 days waiting: 2 are owed, almost nothing is left to refund',
  (select abs(split_part(v, '|', 2)::bigint - ext * 2 / 10) <= 2 and split_part(v, '|', 4)::bigint <= 2 and abs(split_part(v, '|', 5)::bigint - ext * 3 / 10) <= 2 from q5_l, test.q5_long_is('Q5-16') v), test.q5_long_is('Q5-16') || (select ' of ' || own || '|' || ext from q5_l));
update refunds set status = 'processing', approved_by = test.id('q5_admin'), approved_at = now() where booking_id = test.id('booking:Q5-15') and status = 'pending_approval';
select test.ok('a cancellation counts a credit on its way out once', (app.preview_cancellation(b.id) ->> 'total_paid_cents')::bigint < app.booking_paid_cents(b.id)) from bookings b where booking_number = 'Q5-15';
select test.q5_long('Q5-17', 280, true);
select test.q5_edit('Q5-17', jsonb_build_object('return_at', (select pickup_at + interval '5 days' from bookings where booking_number = 'Q5-17')));
select test.eq('the plan, days going back to a cut extension: the first 4 days'' price stays', app.trip_fee_ratio(b.id, 'coverage_sold', 14), 1::numeric)
  from bookings b where booking_number = 'Q5-17';
-- 7728: the refund of a cut is declined and the days are then put back: they were paid for and never given back, so nothing is owed again
select test.q5_long('Q5-19', date '2035-06-04' - app.today(), true);
truncate q5_l; insert into q5_l select b.total_due_at_booking_cents, (select sum(total_cents) from booking_extensions e where e.booking_id = b.id and e.status = 'confirmed'), 0 from bookings b where booking_number = 'Q5-19';
select test.q5_edit('Q5-19', jsonb_build_object('return_at', (select pickup_at + interval '5 days' from bookings where booking_number = 'Q5-19')));
select app.refund_decide(test.id('q5_admin'), jsonb_build_object('id', id, 'approve', false, 'reason', 'The renter keeps the car')) from refunds where booking_id = test.id('booking:Q5-19') and status = 'pending_approval';
select test.eq('declined: 9 of the 10 days can come back', (select app.extension_days_back(id) from booking_extensions where booking_id = test.id('booking:Q5-19')), 9);
select test.q5_edit('Q5-19', jsonb_build_object('return_at', (select pickup_at + interval '9 days' from bookings where booking_number = 'Q5-19')));
select test.ok('declined, then 4 of the days put back: nothing is owed, nothing is refunded',
  (select v like own || '|0|0|0|%' and abs(split_part(v, '|', 5)::bigint - ext * 5 / 10) <= 2 from q5_l, test.q5_long_is('Q5-19') v), test.q5_long_is('Q5-19') || (select ' of ' || own || '|' || ext from q5_l));
select test.q5_edit('Q5-19', jsonb_build_object('return_at', (select pickup_at + interval '7 days' from bookings where booking_number = 'Q5-19')));
select test.ok('cut again by 2 days: those 2 are owed back', (select v like own || '|0|0|%' and abs(split_part(v, '|', 4)::bigint - ext * 2 / 10) <= 2 from q5_l, test.q5_long_is('Q5-19') v), test.q5_long_is('Q5-19'));
select test.q5_edit('Q5-19', jsonb_build_object('return_at', (select pickup_at + interval '14 days' from bookings where booking_number = 'Q5-19')));
select test.eq('all of them put back: the waiting refund first, then the declined one, and it is as it was sold', test.q5_long_is('Q5-19'), (select own || '|0|0|0|' || ext from q5_l));
select test.q5_edit('Q5-19', jsonb_build_object('return_at', (select pickup_at + interval '16 days' from bookings where booking_number = 'Q5-19')));
select test.ok('2 days past those sold are new days, billed once', (select split_part(v, '|', 2)::bigint between ext * 2 / 10 - 2 and ext * 2 / 10 + 2 and split_part(v, '|', 5)::bigint = ext from q5_l, test.q5_long_is('Q5-19') v), test.q5_long_is('Q5-19') || (select ' of ' || own || '|' || ext from q5_l));
-- declined, but the money is not ours to use: charged back, or a later extension took the place of the days
create function test.q5_back(p text) returns text language sql stable as $$
  select string_agg(app.extension_days_back(e.id) || ':' || (app.extension_held(e.id) > 0), ' ' order by e.seq) from booking_extensions e where e.booking_id = test.id('booking:' || p) and e.status = 'confirmed' $$;
select test.q5_long('Q5-21', date '2035-08-04' - app.today(), true);
select test.q5_edit('Q5-21', jsonb_build_object('return_at', (select pickup_at + interval '5 days' from bookings where booking_number = 'Q5-21')));
select app.refund_decide(test.id('q5_admin'), jsonb_build_object('id', id, 'approve', false, 'reason', 'The renter keeps the car')) from refunds where booking_id = test.id('booking:Q5-21') and status = 'pending_approval';
insert into disputes (payment_id, booking_id, amount_cents, status) select payment_id, booking_id, total_cents, 'lost' from booking_extensions where booking_id = test.id('booking:Q5-21');
select test.eq('charged back: no day comes back without a charge', test.q5_back('Q5-21'), '0:false');
update disputes set status = 'won' where booking_id = test.id('booking:Q5-21');
select test.eq('the dispute won: they do', test.q5_back('Q5-21'), '9:true');
select app.request_extension(b.id, test.id('q5_admin'), b.return_at + interval '3 days') from bookings b where b.booking_number = 'Q5-21';
select app.approve_extension(id, test.id('q5_admin')) from booking_extensions where booking_id = test.id('booking:Q5-21') and status = 'requested';
select app.confirm_extension_payment(id, '{"processor": "airwallex", "payment_id": "pi_test_q521"}'::jsonb, total_cents, now(), test.id('q5_admin')) from booking_extensions where booking_id = test.id('booking:Q5-21') and status = 'approved';
select test.eq('extended again: the days of the first extension do not come back beside the new ones', split_part(test.q5_back('Q5-21'), ':', 1), '0');
-- a gift card paid for the first days: the credit of the extension stays with the extension's own payment, and the days come back whole
select test.q5_long('Q5-22', date '2035-09-04' - app.today(), true);
truncate q5_l; insert into q5_l select b.total_due_at_booking_cents, (select sum(total_cents) from booking_extensions e where e.booking_id = b.id and e.status = 'confirmed'), 0 from bookings b where booking_number = 'Q5-22';
update payments set method = 'gift_card' where booking_id = test.id('booking:Q5-22') and purpose = 'booking_total' and id not in (select payment_id from booking_extensions where payment_id is not null);
create temp table q5_22 as select app.booking_part_open(test.id('booking:Q5-22'), 'balance') as owes;
select test.q5_edit('Q5-22', jsonb_build_object('return_at', (select pickup_at + interval '5 days' from bookings where booking_number = 'Q5-22')));
select test.eq('a gift card paid the first days: one refund, on the extension''s payment', (select string_agg((r.payment_id = e.payment_id)::text, ',') from refunds r join booking_extensions e on e.booking_id = r.booking_id where r.booking_id = test.id('booking:Q5-22')), 'true');
select test.q5_edit('Q5-22', jsonb_build_object('return_at', (select pickup_at + interval '14 days' from bookings where booking_number = 'Q5-22')));
select test.eq('put back whole: nothing more owed, nothing refunded', test.q5_long_is('Q5-22'), (select own || '|' || owes || '|0|0|' || ext from q5_l, q5_22));
-- the same with the refund paid: the money is gone, so the days are billed
select test.q5_long('Q5-20', date '2035-07-04' - app.today(), false);
truncate q5_l; insert into q5_l select b.total_due_at_booking_cents, (select sum(total_cents) from booking_extensions e where e.booking_id = b.id and e.status = 'confirmed'), 0 from bookings b where booking_number = 'Q5-20';
select test.q5_edit('Q5-20', jsonb_build_object('return_at', (select pickup_at + interval '5 days' from bookings where booking_number = 'Q5-20')));
update refunds set status = 'paid', approved_by = test.id('q5_admin'), approved_at = now() where booking_id = test.id('booking:Q5-20') and status = 'pending_approval';
select test.q5_edit('Q5-20', jsonb_build_object('return_at', (select pickup_at + interval '9 days' from bookings where booking_number = 'Q5-20')));
select test.ok('paid back, then 4 days put back: the 4 are owed', (select split_part(v, '|', 2)::bigint between ext * 4 / 10 - 2 and ext * 4 / 10 + 2 from q5_l, test.q5_long_is('Q5-20') v), test.q5_long_is('Q5-20') || (select ' of ' || own || '|' || ext from q5_l));
-- 7694: two paid extensions, the second longer and both with the plan: neither payment stands as rent paid, and every day of rental earns points
select test.mk_booking('Q5-18', 'Q5V', 'q5_r', to_char(app.today() + 320, 'YYYY-MM-DD') || ' 10:00', to_char(app.today() + 324, 'YYYY-MM-DD') || ' 10:00', 'confirmed', 40000);
update bookings set coverage_option = 3, request_details = coalesce(request_details, '{}'::jsonb) where booking_number = 'Q5-18';
select app.sync_booking_price(test.id('booking:Q5-18'));
create temp table q5_18 as select app.booking_rental_paid_cents(id) as paid, app.booking_part_open(id, 'balance') as owes from bookings where booking_number = 'Q5-18';
select test.ok('the rental is partly paid', (select paid > 0 and owes > 0 from q5_18), (select paid || '|' || owes from q5_18));
create function test.q5_ext18(p_days int) returns void language plpgsql as $$
declare b bookings;
begin
  select * into b from bookings where booking_number = 'Q5-18';
  perform app.request_extension(b.id, test.id('q5_admin'), b.return_at + make_interval(days => p_days));
  perform app.approve_extension(id, test.id('q5_admin')) from booking_extensions where booking_id = b.id and status = 'requested';
  perform app.confirm_extension_payment(id, jsonb_build_object('processor', 'airwallex', 'payment_id', 'pi_test_q518_' || p_days), total_cents, now(), test.id('q5_admin')) from booking_extensions where booking_id = b.id and status = 'approved';
  -- one transaction has one now(): the second extension's line is the later one
  update booking_line_items l set created_at = now() + make_interval(days => p_days) from booking_extensions e where e.id = l.extension_id and e.booking_id = b.id and e.new_return_at = b.return_at + make_interval(days => p_days);
end $$;
select test.q5_ext18(1);
select test.eq('one paid extension: the rent paid and the rent owed stay', (select app.booking_rental_paid_cents(id) || '|' || app.booking_part_open(id, 'balance') from bookings where booking_number = 'Q5-18'), (select paid || '|' || owes from q5_18));
select test.q5_ext18(14);
select test.eq('and a longer one after it: still the same', (select app.booking_rental_paid_cents(id) || '|' || app.booking_part_open(id, 'balance') from bookings where booking_number = 'Q5-18'), (select paid || '|' || owes from q5_18));
-- days given back: the refund that waits is not rent paid, so the rent still owed does not disappear (the edit is undone after it)
begin;
select test.q5_edit('Q5-18', jsonb_build_object('return_at', (select pickup_at + interval '9 days' from bookings where booking_number = 'Q5-18')));
create temp table q5_18c as select app.booking_rental_paid_cents(id) || '|' || app.booking_part_open(id, 'balance') as is_, exists (select 1 from refunds r where r.booking_id = bookings.id and r.status = 'pending_approval') as waits from bookings where booking_number = 'Q5-18';
select is_ as q5_18_is, waits as q5_18_waits from q5_18c \gset
rollback;
select test.ok('a cut of the extensions leaves a refund waiting', :'q5_18_waits'::boolean);
select test.eq('and the rent paid and owed stay', :'q5_18_is', (select paid || '|' || owes from q5_18));
set session_replication_role = replica; -- closed without the pickup and return steps
update bookings set status = 'closed' where booking_number = 'Q5-18';
reset session_replication_role;
select app.rewards_on_close_pre1305(test.id('booking:Q5-18'));
select test.ok('points count both extensions whole', exists (select 1 from reward_ledger v, bookings b where b.booking_number = 'Q5-18' and v.booking_id = b.id and v.reason like '%' || to_char((b.rental_charge_cents + app.extensions_other(b.id)) / 100.0, 'FM$999,999,990.00') || ' after discounts)'
  and app.extensions_other(b.id) > 0), (select string_agg(v::text, ' ') from reward_ledger v where v.booking_id = test.id('booking:Q5-18')));
-- a non-refundable rental keeps its fixed discount: its extension is confirmed, cut and loses its plan without an error
select test.q5_long('Q5-14', 200, true, 'non_refundable');
select test.ok('non-refundable: the extension is paid', exists (select 1 from booking_extensions where booking_id = test.id('booking:Q5-14') and status = 'confirmed' and rental_part_cents is null));
select test.q5_edit('Q5-14', jsonb_build_object('return_at', (select pickup_at + interval '5 days' from bookings where booking_number = 'Q5-14')));
select test.ok('non-refundable: cut to 5 days, nothing more is owed', split_part(test.q5_long_is('Q5-14'), '|', 2) = '0', test.q5_long_is('Q5-14'));
