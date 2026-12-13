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
