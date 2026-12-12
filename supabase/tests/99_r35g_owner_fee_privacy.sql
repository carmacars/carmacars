-- r35 gaps, item 1 (owner, 2624): an owner never sees the young driver fee or the Protection Plan, in any owner portal read.
select test.suite('99 r35g owner fee privacy');
grant usage on schema test to service_role;
grant execute on all functions in schema test to authenticated, anon, service_role;

select test.mk_owner('g1_olga');
select test.mk_vehicle('G1V', 'g1_olga');
select test.mk_renter('g1_ren', false);
select test.mk_booking('G1B', 'G1V', 'g1_ren', '2026-10-02 10:00', '2026-10-06 10:00', 'closed', 40000);
select test.mk_line('G1B', 'young_driver_21_25', 7000);
select test.mk_line('G1B', 'coverage_sold', 9900);
select test.mk_line('G1B', 'delivery', 7500);

-- the redactor on its own
select test.eq('redact: young driver and Protection Plan keys go, at any depth',
  app.owner_redact('{"a":1,"young_driver_cents":7000,"x":{"protection_plan_cents":9900,"rentalcover_price_cents":5,"keep":2}}'::jsonb),
  '{"a":1,"x":{"keep":2}}'::jsonb);
select test.eq('redact: a charge line of a hidden kind is dropped from a list, others stay',
  app.owner_redact('[{"charge_type":"young_driver_18_20","amount_cents":1},{"code":"coverage_sold"},{"fee_type_code":"delivery","amount_cents":3}]'::jsonb),
  '[{"fee_type_code":"delivery","amount_cents":3}]'::jsonb);
select test.eq('redact: scalars and null pass through', app.owner_redact('5'::jsonb)::text || coalesce(app.owner_redact(null)::text, '-'), '5-');

-- every owner read goes through it (enforced in the database, not the screens)
select test.ok('every owner_portal read redacts: ' || p.proname, pg_get_functiondef(p.oid) like '%app.owner_redact_for(%')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('owner_portal_home', 'owner_portal_invoice', 'owner_portal_statement', 'owner_portal_bookings', 'owner_portal_month_to_date');

-- end to end: the owner's views of a booking that carried both charges
set role service_role;
select test.ok('bookings view: no young driver or Protection Plan',
  public.owner_portal_bookings(test.id('g1_olga'))::text !~* 'young|protection|coverage_sold|rentalcover');
select test.ok('bookings view: the rental itself is still there',
  jsonb_array_length(public.owner_portal_bookings(test.id('g1_olga'))) = 1);
select test.ok('month to date: no young driver or Protection Plan',
  coalesce(public.owner_portal_month_to_date(test.id('g1_olga'), date '2026-10-01')::text, '') !~* 'young|protection|coverage_sold|rentalcover');
select test.ok('home: no young driver or Protection Plan',
  coalesce(public.owner_portal_home(test.id('g1_olga'))::text, '') !~* 'young|protection|coverage_sold|rentalcover');
-- REQ-973: a shareholder owner sees every charge
reset role;
select test.mk_owner('g1_sam');
update owners set is_shareholder = true where id = test.id('owner:g1_sam');
select test.eq('shareholder: the redactor leaves every charge in',
  app.owner_redact_for(test.id('g1_sam'), '{"protection_plan_cents":9900,"a":1}'::jsonb), '{"protection_plan_cents":9900,"a":1}'::jsonb);
select test.eq('regular owner: the same payload is redacted',
  app.owner_redact_for(test.id('g1_olga'), '{"protection_plan_cents":9900,"a":1}'::jsonb), '{"a":1}'::jsonb);
select test.mk_user('g1_admin', 'admin');
select app.build_owner_statement(test.id('owner:g1_olga'), date '2026-10-01');
select app.approve_owner_statement((select id from owner_statements where owner_id = test.id('owner:g1_olga') limit 1), test.id('g1_admin'));
set role service_role;
select test.ok('statement: the approved statement is readable and has the rental',
  (select public.owner_portal_statement(test.id('g1_olga'), s.id)::text like '%G1B%' from owner_statements s where s.owner_id = test.id('owner:g1_olga') limit 1));
select test.ok('statement: no young driver or Protection Plan',
  (select public.owner_portal_statement(test.id('g1_olga'), s.id)::text !~* 'young|protection|coverage_sold|rentalcover'
     from owner_statements s where s.owner_id = test.id('owner:g1_olga') limit 1));
reset role;

-- the owner emails about that booking carry neither charge
select app.ntf_emit('owner_new_booking', 'booking', test.id('booking:G1B'), 'g1-mail', jsonb_build_object('booking_id', test.id('booking:G1B'), 'owner_id', test.id('owner:g1_olga')));
select test.ok('email: the owner booking payload has no young driver or Protection Plan',
  (select z.y::text !~* 'young|protection|coverage_sold|rentalcover' and z.y::text like '%G1B%'
     from app_events e, lateral (select app.notification_payload('owner_new_booking', e, jsonb_build_object('audience', 'owner', 'owner_id', test.id('owner:g1_olga'), 'user_id', test.id('g1_olga'))) y) z
    where e.code = 'owner_new_booking' and e.entity_id = test.id('booking:G1B') limit 1));

-- ================================================================ REQ-973 (6570): every fee, per booking, car and statement
-- A shareholder (90% of everything charged before tax, 3100) with fees and a toll; every figure ties to the booking and the statement.
select test.mk_owner('f73_sam', p_shareholder => true);
select test.mk_vehicle('F73S', 'f73_sam', p_shareholder => true);
select test.mk_renter('f73_ren', false);
select test.mk_booking('F73B', 'F73S', 'f73_ren', '2026-10-02 10:00', '2026-10-06 10:00', 'closed', 40000);
select test.mk_line('F73B', 'coverage_sold', 9900);
select test.mk_line('F73B', 'delivery', 7500);
select test.mk_line('F73B', 'toll_amount', 1500);
-- a booking that does not count for the owner (an insurer rental off the calendar) never shows
select test.mk_booking('F73X', 'F73S', 'f73_ren', '2026-10-10 10:00', '2026-10-12 10:00', 'closed', 20000);
update bookings set owner_revenue_excluded = true where id = test.id('booking:F73X');
select app.compute_booking_split(test.id('booking:F73B'));
select app.compute_booking_split(test.id('booking:F73X'));
select app.build_owner_statement(test.id('owner:f73_sam'), date '2026-10-01');
select app.approve_owner_statement((select id from owner_statements where owner_id = test.id('owner:f73_sam') limit 1), test.id('g1_admin'));
create temp table f73 as select id as st from owner_statements where owner_id = test.id('owner:f73_sam') limit 1;
grant select on f73 to service_role;

create temp table f73v as select app.fee_breakdown_view(p_statement => (select st from f73)) as v;
create temp table f73r as select (v -> 'cars' -> 0 -> 'bookings' -> 0) as r from f73v;
select test.eq('statement: one car, one booking (the insurer rental is left out)',
  (select jsonb_array_length(v -> 'cars')::text || '/' || jsonb_array_length(v -> 'cars' -> 0 -> 'bookings')::text || '/' || (r ->> 'booking_number') from f73v, f73r), '1/1/F73B');
select test.eq('fees by group: rental, Protection Plan, delivery, tolls',
  (select r -> 'buckets' from f73r), '{"rental": 40000, "protection": 9900, "delivery": 7500, "tolls_fines": 1500}'::jsonb);
select test.ok('every fee line is listed with its label',
  (select r -> 'fees' @> '[{"code":"coverage_sold","label":"Protection Plan","amount_cents":9900}]'::jsonb from f73r));
select test.eq('charged before tax, the HST and the total tie to the booking''s lines',
  (select (r ->> 'charged_cents')::bigint || '/' || (r ->> 'hst_cents')::bigint || '/' || (r ->> 'total_cents')::bigint from f73r),
  (select sum(amount_cents) || '/' || sum(hst_cents) || '/' || sum(amount_cents + hst_cents) from booking_line_items
    where booking_id = test.id('booking:F73B') and voided_at is null and charged_to_renter));
select test.eq('paid from the payments, nothing owing; the payment is listed',
  (select (r ->> 'paid_cents')::bigint = app.booking_paid_cents(test.id('booking:F73B')) and (r ->> 'owing_cents')::bigint = 0
          and jsonb_array_length(r -> 'payments') = 1 from f73r), true);
select test.eq('shareholder split: Owner Revenue is everything before tax, nothing kept before the share, 10% to CarmaCars',
  (select (r ->> 'owner_revenue_cents') || '/' || (r ->> 'kept_before_share_cents') || '/' || (r ->> 'company_share_cents') || '/' || (r ->> 'owner_payout_cents') from f73r),
  '58900/0/5890/53010');
select test.eq('on this statement: the amount of its rental line',
  (select (r ->> 'on_statement_cents')::bigint from f73r),
  (select sum(l.amount_cents) from owner_statement_lines l join f73 on l.owner_statement_id = f73.st where l.booking_id = test.id('booking:F73B') and l.line_type = 'rental'));
select test.eq('car totals and all cars add up from the bookings',
  (select (v -> 'cars' -> 0 -> 'totals' ->> 'total_cents') || '/' || (v -> 'totals' ->> 'owner_payout_cents') || '/' || (v -> 'totals' -> 'buckets' ->> 'protection') from f73v),
  (select (r ->> 'total_cents') || '/' || (r ->> 'owner_payout_cents') || '/9900' from f73r));

-- a regular owner's booking, as Admin sees it: the company's fees come off before the owner's share
select test.eq('regular owner: Owner Revenue is the rental, the fees are kept before the share',
  (select (x.r ->> 'owner_revenue_cents') || '/' || (x.r ->> 'kept_before_share_cents') from (select app.fee_breakdown_view(p_booking => test.id('booking:G1B')) -> 'cars' -> 0 -> 'bookings' -> 0 as r) x),
  '40000/24400');
select test.eq('by date range and car: the booking returned in the range, the insurer rental left out',
  (select string_agg(b ->> 'booking_number', ',') from jsonb_array_elements(app.fee_breakdown_view(date '2026-10-01', date '2026-10-31', p_vehicle => test.id('vehicle:F73S')) -> 'cars' -> 0 -> 'bookings') b), 'F73B');

-- who reads it: the shareholder their own approved statement; a regular owner never (1830); Admin any owner
set role service_role;
select test.ok('owner portal: the shareholder reads every fee on their statement',
  (select public.owner_portal_fee_breakdown(test.id('f73_sam'), f73.st)::text like '%coverage_sold%' from f73));
select test.throws('owner portal: a regular owner is refused', $$select public.owner_portal_fee_breakdown(test.id('g1_olga'), (select st from f73))$$, 'shareholder');
reset role;
select test.throws('owner portal: another owner''s statement is not found',
  $$select app.owner_fee_breakdown(test.id('f73_sam'), (select id from owner_statements where owner_id = test.id('owner:g1_olga') limit 1))$$, 'not found');
select test.ok('Admin: any owner''s statement through the door',
  (select app.door(test.id('g1_admin'), 'aal2', 'ops_read', 'fee_breakdown', jsonb_build_object('statement', f73.st)) -> 'cars' -> 0 ->> 'vehicle_id' = test.id('vehicle:F73S')::text from f73));
select test.throws('Admin read: an owner account is refused',
  $$select app.door(test.id('f73_sam'), 'aal2', 'ops_read', 'fee_breakdown', jsonb_build_object('statement', (select st from f73)))$$);
select test.eq('CSV and PDF access: the shareholder yes, a regular owner no, Admin yes',
  (select app.file_access(test.id('f73_sam'), 'owner_fee_breakdown', f73.st::text)::text || '/' || app.file_access(test.id('g1_olga'), 'owner_fee_breakdown', f73.st::text)::text
          || '/' || app.file_access(test.id('g1_admin'), 'owner_fee_breakdown', f73.st::text)::text from f73), 'true/false/true');
select test.ok('PDF facts: rendered each time, never stored, with the breakdown',
  (select f ->> 'store' = 'false' and f -> 'breakdown' -> 'cars' -> 0 -> 'bookings' -> 0 ->> 'booking_number' = 'F73B'
     from (select app.pdf_facts('owner_fee_breakdown', f73.st::text) f from f73) x));
