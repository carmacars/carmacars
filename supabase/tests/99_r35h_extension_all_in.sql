-- 99: an extension costs the booking's all-in price a day (migration 1201): the total charged for the booked period
-- (rental after discounts, every fee, one-time fees included, HST) over its days, times the added days; hours under a
-- day at the hourly rule, never more than a day; no discount; one line, HST included, with the booking's HST share;
-- staff edits that make a live booking longer reach the same total. Fixtures "hz"; example.test only.
select test.suite('99 r35h extension all-in');

select test.mk_user('hz_admin', 'admin');
select test.mk_owner('hz_o');
select test.mk_vehicle('HZA', 'hz_o');
select test.mk_vehicle('HZB', 'hz_o');
select test.mk_renter('hz_r');
-- an extension discount set in Program settings is not applied any more
update program_settings set extension_discount_bps = 500, extension_short_discount_bps = 1000 where id = (app.settings()).id;

-- a 4-day booking: $400 rental, a $60 Protection Plan for the trip, $50 delivery (one-time), HST on each
select test.mk_booking('CC-HZ1', 'HZA', 'hz_r', to_char(now() at time zone 'America/Toronto' + interval '10 days', 'YYYY-MM-DD 10:00'),
  to_char(now() at time zone 'America/Toronto' + interval '14 days', 'YYYY-MM-DD 10:00'), 'confirmed', 40000);
update booking_line_items set payment_id = null where booking_id = test.id('booking:CC-HZ1');
select test.mk_line('CC-HZ1', 'coverage_sold', 6000, false);
select test.mk_line('CC-HZ1', 'delivery', 5000, false);
-- hz: what an added day is worked out from: everything but the delivery, which happens once (7925)
create temp table hz as select sum(amount_cents + hst_cents)::bigint as total, sum(hst_cents)::bigint as hst
  from booking_line_items where booking_id = test.id('booking:CC-HZ1') and stage = 'booking' and voided_at is null and charged_to_renter and charge_type <> 'delivery';
grant select on hz to public;
create or replace function test.hz_prev(p_number text, p_span interval) returns jsonb language sql stable as $$
  select app.preview_extension(b.id, b.return_at + p_span) from bookings b where b.booking_number = p_number $$;

select test.eq('the booked period''s all-in price: the lines with HST, 4 days, the price a day',
  (select (a ->> 'total_cents') || '/' || (a ->> 'days') || '/' || (a ->> 'per_day_cents') from app.booking_day_price(test.id('booking:CC-HZ1')) a),
  (select total || '/4/' || round(total / 4.0) from hz));
select test.eq('1 day: the all-in price a day, one line', (select (v ->> 'total_cents') || '/' || jsonb_array_length(v -> 'lines') from test.hz_prev('CC-HZ1', interval '1 day') v),
  (select round(total / 4.0) || '/1' from hz));
select test.eq('3 days: 3 x the all-in price a day', (test.hz_prev('CC-HZ1', interval '3 days') ->> 'total_cents')::bigint, (select round(total * 3 / 4.0)::bigint from hz));
select test.eq('10 days: 10 x the all-in price a day (the delivery is not charged again: REQ-1474)', (test.hz_prev('CC-HZ1', interval '10 days') ->> 'total_cents')::bigint, (select round(total * 10 / 4.0)::bigint from hz));
select test.ok('the price grows with the length (1 to 20 days)',
  not exists (select 1 from generate_series(2, 20) n where (test.hz_prev('CC-HZ1', make_interval(days => n)) ->> 'total_cents')::bigint
                                                        < (test.hz_prev('CC-HZ1', make_interval(days => n - 1)) ->> 'total_cents')::bigint));
select test.eq('the line says it: "Extension: 3 days at $X/day (all-in)"', test.hz_prev('CC-HZ1', interval '3 days') -> 'lines' -> 0 ->> 'description',
  (select 'Extension: 3 days at ' || app.fmt_money(round(total / 4.0)) || '/day (all-in)' from hz));
select test.eq('its HST is the booked period''s share, so amount and HST add up to the all-in price (never HST on top)',
  (select ((l ->> 'amount_cents')::bigint + (l ->> 'hst_cents')::bigint) || '/' || (l ->> 'hst_cents') from jsonb_array_elements(test.hz_prev('CC-HZ1', interval '3 days') -> 'lines') l),
  (select round(total * 3 / 4.0) || '/' || round(round(total * 3 / 4.0) * hst::numeric / total) from hz));
select test.eq('no discount and no saving shown', (select (v ->> 'discount_bps') || '/' || (v ->> 'save_cents') || '/' || ((v ->> 'regular_total_cents') = (v ->> 'total_cents')) from test.hz_prev('CC-HZ1', interval '1 day') v), '0/0/true');
select test.eq('the price a day is given for the screen', (test.hz_prev('CC-HZ1', interval '2 days') ->> 'per_day_cents')::bigint, (select round(total / 4.0)::bigint from hz));
select test.eq('the six offers carry it too', (app.extension_offers(test.id('booking:CC-HZ1')) ->> 'per_day_cents')::bigint, (select round(total / 4.0)::bigint from hz));

-- hours: the hourly late fee with HST, never more than a day
select test.eq('2 hours: the hourly late fee for 2 hours with HST (under a day)',
  (test.hz_prev('CC-HZ1', interval '2 hours') ->> 'total_cents')::bigint,
  least(2 * app.late_fee_hourly_cents(test.id('booking:CC-HZ1')) + public.calc_hst(2 * app.late_fee_hourly_cents(test.id('booking:CC-HZ1'))), (select round(total / 4.0)::bigint from hz)));
select test.eq('2 hours: priced as hours (no 10% off any more)', test.hz_prev('CC-HZ1', interval '2 hours') ->> 'pricing', 'short');
select test.eq('20 hours: never more than one all-in day', (test.hz_prev('CC-HZ1', interval '20 hours') ->> 'total_cents')::bigint, (select round(total / 4.0)::bigint from hz));
select test.eq('1 day and 2 hours: a day plus the hours, never more than two days',
  (test.hz_prev('CC-HZ1', interval '26 hours') ->> 'total_cents')::bigint,
  (select round(total / 4.0)::bigint + least(2 * app.late_fee_hourly_cents(test.id('booking:CC-HZ1')) + public.calc_hst(2 * app.late_fee_hourly_cents(test.id('booking:CC-HZ1'))), round(total / 4.0)::bigint) from hz));

-- asked, approved and paid: one stored line, the rental grows by its amount before tax
select app.request_extension(test.id('booking:CC-HZ1'), test.id('hz_admin'), (select return_at + interval '3 days' from bookings where booking_number = 'CC-HZ1'));
select app.approve_extension((select id from booking_extensions where booking_id = test.id('booking:CC-HZ1') and status in ('requested', 'approved') limit 1), test.id('hz_admin'))
 where exists (select 1 from booking_extensions where booking_id = test.id('booking:CC-HZ1') and status = 'requested');
create temp table hz_before as select rental_charge_cents r from bookings where id = test.id('booking:CC-HZ1');
grant select on hz_before to public;
select test.eq('paid: confirmed',
  (select r ->> 'ok' from bookings b, app.confirm_extension_payment((select id from booking_extensions where booking_id = b.id and status = 'approved'),
     '{"processor": "stripe", "payment_id": "pi_test_hz1"}'::jsonb, (select total_cents from booking_extensions where booking_id = b.id and status = 'approved'), now(), test.id('hz_admin')) r
    where b.booking_number = 'CC-HZ1'), 'true');
select test.eq('one extension line, its amount and HST adding up to what was paid',
  (select count(*) || '/' || (sum(amount_cents + hst_cents) = (select total_cents from booking_extensions where booking_id = test.id('booking:CC-HZ1') and status = 'confirmed'))
     from booking_line_items where booking_id = test.id('booking:CC-HZ1') and stage = 'extension' and voided_at is null), '1/true');
-- 7703: the rental charge gains the rental alone; what a commission counts still gains the whole line
select test.ok('the booking''s rental charge gains only the rental in the line',
  (select rental_charge_cents - (select r from hz_before) = (select rental_part_cents from booking_extensions where booking_id = test.id('booking:CC-HZ1') and status = 'confirmed') from bookings where id = test.id('booking:CC-HZ1')));
select test.eq('the revenue a commission is worked out on grows by the line''s amount before tax',
  (select rental_charge_cents + app.extensions_other(id) - (select r from hz_before) from bookings where id = test.id('booking:CC-HZ1')),
  (select amount_cents from booking_line_items where booking_id = test.id('booking:CC-HZ1') and stage = 'extension' and voided_at is null));
select test.eq('a second extension keeps the booked period''s price a day (the extension is not counted twice)',
  (test.hz_prev('CC-HZ1', interval '1 day') ->> 'per_day_cents')::bigint, (select round(total / 4.0)::bigint from hz));

-- staff: Edit on the booking makes it 4 days longer: the booking's total becomes 2 x the all-in 4 days
select test.mk_booking('CC-HZ2', 'HZB', 'hz_r', to_char(now() at time zone 'America/Toronto' + interval '30 days', 'YYYY-MM-DD 10:00'),
  to_char(now() at time zone 'America/Toronto' + interval '34 days', 'YYYY-MM-DD 10:00'), 'confirmed', 40000);
update bookings set request_details = '{}'::jsonb, coverage_option = 3, coverage_confirmed_at = now() where id = test.id('booking:CC-HZ2');
insert into booking_fee_terms (booking_id, fee_type_code, amount_cents, source, override_by, override_reason) values (test.id('booking:CC-HZ2'), 'coverage_sold', 6000, 'booking', test.id('hz_admin'), 'Priced on the offer');
select app.sync_booking_price(test.id('booking:CC-HZ2'));
create temp table hz2 as select total_due_at_booking_cents t from bookings where id = test.id('booking:CC-HZ2');
grant select on hz2 to public;
-- the co-owner doc 2 edit 33 (6585): Show the effect runs the same edit and undoes it: the after total is what Save gives, nothing kept
create temp table hz_ev as select count(*) n from app_events;
grant select on hz_ev to public;
create temp table hz_pv as select public.door(test.id('hz_admin'), null, 'ops_read', 'booking_edit_preview', jsonb_build_object('booking', 'CC-HZ2', 'tell_renter', true, 'changes', jsonb_build_object('return_at',
  (select return_at + interval '4 days' from bookings where booking_number = 'CC-HZ2')))) v;
grant select on hz_pv to public;
select test.eq('preview: before and after totals, 4 to 8 days', (select (v -> 'before' ->> 'total_cents') || '/' || (v -> 'after' ->> 'total_cents') || '/' || (v -> 'before' ->> 'billable_days') || '/' || (v -> 'after' ->> 'billable_days') from hz_pv),
  (select t || '/' || 2 * t || '/4/8' from hz2));
select test.eq('preview: nothing kept (return, total, no edit recorded, no renter notice)',
  (select (b.total_due_at_booking_cents = (select t from hz2)) || '/' || (b.return_at = (v -> 'before' ->> 'return_at')::timestamptz) || '/'
       || (select count(*) from booking_staff_edits e where e.booking_id = b.id) || '/' || ((select count(*) from app_events) - (select n from hz_ev))
     from bookings b, hz_pv where b.id = test.id('booking:CC-HZ2')), 'true/true/0/0');
select test.throws('preview: a refusal is the edit''s own refusal (a renter may not)',
  $q$ select public.door(test.id('hz_r'), null, 'ops_read', 'booking_edit_preview', jsonb_build_object('booking', 'CC-HZ2', 'changes', jsonb_build_object('notes', 'x'))) $q$);
-- REQ-1397 (7753): a pay link for exactly the added days, paid before they are saved, pays them; another amount stays apart
create or replace function test.hz_ahead(p_cents bigint) returns void language plpgsql as $$
declare v uuid;
begin
  insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
  select id, renter_id, 'post_rental', 'charge', 'card', p_cents, 'succeeded', now() from bookings where id = test.id('booking:CC-HZ2') returning id into v;
  insert into payment_requests (booking_id, kind, covers, amount_cents, status, token_sha256, payment_id, reason, channel, created_by, expires_at)
  values (test.id('booking:CC-HZ2'), 'charge', 'later', p_cents, 'paid', encode(sha256(convert_to('hz' || p_cents, 'UTF8')), 'hex'), v, 'Extension', 'link', test.id('hz_admin'), now() + interval '3 days');
end $$;
select test.hz_ahead(1234);
select test.hz_ahead((select (v -> 'result' ->> 'open_cents')::bigint from hz_pv));
select public.door(test.id('hz_admin'), null, 'ops_do', 'booking_staff_edit', jsonb_build_object('booking', 'CC-HZ2', 'changes', jsonb_build_object('return_at',
  (select return_at + interval '4 days' from bookings where booking_number = 'CC-HZ2'))));
select test.eq('staff Edit: 4 days more cost the all-in 4 days again (the total doubles)',
  (select total_due_at_booking_cents from bookings where id = test.id('booking:CC-HZ2')), (select 2 * t from hz2));
select test.eq('paid ahead: the exact link pays the added days (nothing open), the other payment stays apart',
  app.booking_part_open(test.id('booking:CC-HZ2'), 'balance') || '/' || app.booking_amount_owed(test.id('booking:CC-HZ2')) || '/'
    || (select count(*) from payments where booking_id = test.id('booking:CC-HZ2') and purpose = 'post_rental'), '0/0/1');
select test.eq('staff Edit: the per-trip Protection Plan stays as booked (the price a day carries it)',
  (select sum(amount_cents) from booking_line_items where booking_id = test.id('booking:CC-HZ2') and charge_type = 'coverage_sold' and voided_at is null), 6000::bigint);

-- an insurer-billed booking keeps its pricing
select test.mk_vehicle('HZD', 'hz_o');
select test.mk_booking('CC-HZ4', 'HZD', 'hz_r', to_char(now() at time zone 'America/Toronto' + interval '70 days', 'YYYY-MM-DD 10:00'),
  to_char(now() at time zone 'America/Toronto' + interval '73 days', 'YYYY-MM-DD 10:00'), 'confirmed', 30000);
insert into insurers (id, name, billing_email) values (test.id('insurer:hz'), 'Example Insurance HZ', 'claims-hz@example.test');
update bookings set bill_to = 'insurer', insurer_id = test.id('insurer:hz'), insurer_claim_number = 'CLM-HZ-1' where booking_number = 'CC-HZ4';
select test.eq('insurer-billed: priced as before (regular)', test.hz_prev('CC-HZ4', interval '1 day') ->> 'pricing', 'regular');

update program_settings set extension_discount_bps = 0, extension_short_discount_bps = 0 where id = (app.settings()).id;

-- REQ-1474 (8017): an extra for the whole trip or by the hour, and a delivery or pickup typed in as "Other charge", happen once; what is priced by the day stays
create function test.hz_day() returns bigint language sql as $$ select (app.booking_day_price(test.id('booking:CC-HZ1')) ->> 'total_cents')::bigint $$;
create function test.hz_add(p_type text, p_cents bigint, p_text text, p_unit text default null) returns void language plpgsql as $$
declare v uuid := test.mk_line('CC-HZ1', p_type, p_cents, false);
begin
  update booking_line_items set description = p_text where id = v;
  if p_unit is not null then
    insert into booking_addons (booking_id, addon_id, name, fee_type_code, quantity, pricing_unit, unit_price_cents, hst_applies, status, added_via, line_item_id)
      select test.id('booking:CC-HZ1'), a.id, p_text, 'addon', 1, p_unit, p_cents, true, 'confirmed', 'staff', v from addons a where not exists (select 1 from booking_addons x where x.booking_id = test.id('booking:CC-HZ1') and x.addon_id = a.id) order by a.code limit 1;
    update booking_line_items set booking_addon_id = (select id from booking_addons where line_item_id = v) where id = v;
  end if;
end $$;
create temp table hz_once as select test.hz_day() as total;
select test.eq('without extras the price a day is the booked one', (select total from hz_once), (select total from hz));
select test.hz_add('addon', 15000, 'Flowers', 'per_trip');
select test.eq('an extra for the trip is not charged again', test.hz_day(), (select total from hz_once));
select test.hz_add('addon', 13500, 'Chauffeur, 3 hours', 'per_hour');
select test.eq('an extra by the hour is not charged again', test.hz_day(), (select total from hz_once));
select test.hz_add('custom_fee', 13274, 'Picking the car up from where you are on Jan 1');
select test.hz_add('custom_fee', 5000, 'Delivery to the airport');
select test.hz_add('custom_fee', 4000, 'Drop-off in Hamilton');
select test.hz_add('custom_fee', 3000, 'Collection from the airport');
select test.eq('a delivery, pickup or drop-off typed in as "Other charge" is not charged again', test.hz_day(), (select total from hz_once));
select test.hz_add('custom_fee', 1000, 'Rate adjustment: pickup Jan 1');
select test.eq('another "Other charge" stays in the price of a day', test.hz_day(), (select total + 1130 from hz_once));
select test.hz_add('custom_fee', 500, 'Delivery use, $5 a week');
select test.hz_add('custom_fee', 500, 'Rideshare and delivery driving');
select test.hz_add('custom_fee', 1000, 'Pickup truck upgrade');
select test.eq('a typed charge for a period, for delivery driving or for a pickup truck stays in', test.hz_day(), (select total + 1130 + 2 * 565 + 1130 from hz_once));
-- the seat covers the 4 booked days and the 3 added ones above, so 4 of 7 parts of its $67.80 belong to the booked days
select test.hz_add('addon', 6000, 'Child seat', 'per_day');
select test.eq('an extra by the day stays in', test.hz_day(), (select total + 1130 + 2 * 565 + 1130 + round(6780 * 4 / 7.0)::bigint from hz_once));
