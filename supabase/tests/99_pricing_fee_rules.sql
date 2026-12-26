-- 99: the pricing pass of 5720 (REQ-421 short-notice tiers, REQ-696 young driver $5 lower, REQ-702 extra km 0.75% of the
-- daily rate, REQ-612 Protection Plan 10% lower). Every value is pinned. Fixtures start with "pf".
-- REQ-1424: the bookings here are card coverage paid by e-Transfer, arranged before that was refused (7796); the rule
-- itself is tested in 99_r33i_sign_pay.sql. What is tested here still has to work for those bookings.
alter table public.bookings disable trigger bookings_card_coverage_pay_guard;
select test.suite('99 pricing and fee rules (5720)');
select test.mk_user('prf_admin', 'admin');

-- ================================================================ REQ-421: 15% under 12 hours, 10% from 12 to 48, none from 48 hours to 14 days, -5% after
select test.eq('the Program settings tiers',
  (select lead_time_tiers::text from app.settings()),
  '[{"bps": 1500, "from_hours": 0}, {"bps": 1000, "from_hours": 12}, {"bps": 0, "from_hours": 48}, {"bps": -500, "from_hours": 336}]');
select test.eq('each tier boundary',
  (select string_agg((app.lead_time_tier((select lead_time_tiers from app.settings()), h) ->> 'bps'), ' ' order by h)
     from unnest(array[0, 11.99, 12, 47.99, 48, 335.99, 336]::numeric[]) h),
  '1500 1500 1000 1000 0 0 -500');
select test.ok('a new install starts with the same tiers',
  (select pg_get_expr(d.adbin, d.adrelid) from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
    where d.adrelid = 'public.program_settings'::regclass and a.attname = 'lead_time_tiers') like '%"from_hours": 12%' and (select pg_get_expr(d.adbin, d.adrelid) from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
    where d.adrelid = 'public.program_settings'::regclass and a.attname = 'lead_time_tiers') like '%"from_hours": 48%');

-- ================================================================ REQ-696: young driver fee tiers $5 lower
select test.eq('young driver 18 to 20 and 21 to 25 per day',
  (select string_agg(amount_cents::text, ' ' order by fee_type_code) from fee_defaults
    where fee_type_code in ('young_driver_18_20', 'young_driver_21_25') and effective_from <= app.today() and (effective_to is null or effective_to > app.today())),
  '3000 1500');

-- ================================================================ REQ-702: extra km is 0.75% of the daily rate on every car
select test.eq('the price of a kilometre by daily rate', (select app.overage_cents_for(10000) || ' ' || app.overage_cents_for(6000) || ' ' || app.overage_cents_for(15500)), '75 45 116');
create temp table prf_car as select app.vehicle_add(test.id('prf_admin'), jsonb_build_object('supply_type', 'company', 'vin', '1PFCXMM0000000001',
  'plate', 'PFC001', 'year', 2024, 'make', 'Kia', 'model', 'K5', 'rates', jsonb_build_object('daily', 10000, 'weekend', 10000, 'weekly', 70000, 'monthly', 300000, 'deposit', 30000,
  'overage', 99))) as v;
select test.eq('a new car: 0.75% of $100.00 whatever was typed',
  (select overage_cents_per_km from rate_cards where vehicle_id = ((select v from prf_car) ->> 'vehicle_id')::uuid and effective_to is null), 75);
select test.eq('no rate card in force is off the rule',
  (select count(*) from rate_cards where (effective_to is null or effective_to > now()) and overage_cents_per_km <> app.overage_cents_for(daily_rate_cents)), 0::bigint);

-- ================================================================ REQ-612: Protection Plan 10% lower
select test.eq('the class prices are 90% of the defaults of 0079',
  (select string_agg(c.class_code || ':' || c.age_band || ':' || c.amount_cents, ' ' order by c.class_code, c.age_band) from coverage_prices c
    where c.vehicle_id is null and c.class_code in ('economy', 'exotic') and c.effective_from <= app.today() and (c.effective_to is null or c.effective_to > app.today())),
  'economy:18_to_20:5400 economy:21_to_25:3150 economy:26_plus:2250 exotic:18_to_20:17100 exotic:21_to_25:9900 exotic:26_plus:7200');

-- ================================================================ REQ-612: holiday pricing (5721), on fixed dates
create temp table prf_prog as select id, lead_time_enabled, lead_time_tiers from program_settings;
update program_settings set lead_time_enabled = true;
update reward_holidays set uplift_bps = case code when 'thanksgiving' then 1500 when 'family_day' then 1000 when 'christmas_eve' then 1000 when 'new_years_eve' then 1000 when 'valentines_day' then 1000 else 0 end;
select test.eq('Thanksgiving weekend 2031 (Saturday 11 to Monday 13 October): 15%, named',
  (select string_agg(app.holiday_uplift_for((d + time '10:00') at time zone 'America/Toronto') ->> 'bps', ' ' order by d) from unnest(array[date '2031-10-10', date '2031-10-11', date '2031-10-13', date '2031-10-14']) d), '0 1500 1500 0');
select test.eq('Family Day 2031 (Monday 17 February): the weekend before it, 10%, named',
  app.holiday_uplift_for((date '2031-02-15' + time '10:00') at time zone 'America/Toronto') ->> 'name', 'Family Day');
select test.eq('Christmas Eve, New Year''s Eve and Valentine''s Day: 10% each, named',
  (select string_agg(app.holiday_uplift_for((d + time '10:00') at time zone 'America/Toronto') ->> 'name' || ' ' || (app.holiday_uplift_for((d + time '10:00') at time zone 'America/Toronto') ->> 'bps'), ', ' order by d)
     from unnest(array[date '2031-12-24', date '2031-12-31', date '2033-02-14']) d), 'Christmas Eve 1000, New Year''s Eve 1000, Valentine''s Day 1000');
select test.eq('those days carry no rewards discount or notice (the rewards calendar skips them)',
  (select count(*) from app.reward_holidays_between(date '2031-12-24', date '2032-02-16') where code in ('christmas_eve', 'new_years_eve', 'valentines_day')), 0::bigint);
select test.eq('an ordinary day has none', app.holiday_uplift_for((date '2031-06-10' + time '10:00') at time zone 'America/Toronto') ->> 'bps', '0');
select test.eq('lead time for a Thanksgiving pickup asked a year ahead: booked ahead -5% plus 15%',
  (select (r ->> 'bps') || ' ' || (r ->> 'holiday_bps') from (select app.lead_time_for((select (v ->> 'vehicle_id')::uuid from prf_car), (date '2031-10-12' + time '10:00') at time zone 'America/Toronto', timestamptz '2030-10-01 12:00+00') r) q), '1000 1500');
update vehicles set lead_time_mode = 'off' where id = ((select v from prf_car) ->> 'vehicle_id')::uuid;
select test.eq('a car with lead-time pricing off gets no holiday pricing',
  (select (r ->> 'bps') || ' ' || (r ->> 'holiday_bps') from (select app.lead_time_for((select (v ->> 'vehicle_id')::uuid from prf_car), (date '2031-10-12' + time '10:00') at time zone 'America/Toronto', timestamptz '2030-10-01 12:00+00') r) q), '0 0');
update vehicles set lead_time_mode = 'program' where id = ((select v from prf_car) ->> 'vehicle_id')::uuid;
select test.eq('the words', app.lead_time_text(1500, 1500) || ' / ' || app.lead_time_text(2500, 1500) || ' / ' || app.lead_time_text(500, 0), 'Holiday pricing +15% / Short-notice and holiday pricing +25% / Short-notice pricing +5%');
update reward_holidays set uplift_bps = 0;
update program_settings p set lead_time_enabled = o.lead_time_enabled from prf_prog o where o.id = p.id;

-- ================================================================ REQ-820 (6170): changing coverage or fees never makes the price jump
-- Owner Dec 6: switching or adding fees, or Change coverage on the Money tab, made prices skyrocket. A daily, a weekly and
-- a monthly booking (rates $100 a day, $600 a week, $2,000 a month; the renter is 19) go between card, OPCF 27 and the
-- Protection Plan and get fees changed and reset: totals are always the sum of the lines, the same choice always gives the
-- same price, and per-day fees are the daily price every day (the owner kept it, Dec 6). Fixed dates in 2031 at 10:00 Toronto.
select set_config('app.paper_fixture', 'on', false);   -- the agreement is on paper: payment confirms the booking
select test.mk_user('prf_cs', 'va', 'cs');
update staff_profiles set single_limit_cents = 9900000 where user_id = test.id('prf_cs');
create temp table prf_prog2 as select id, weekend_premium_bps, staff_may_edit_fees from program_settings;
update program_settings set weekend_premium_bps = 0, staff_may_edit_fees = true;
create table test.pf8 (k text primary key, v jsonb);
grant select on test.pf8 to authenticated, service_role;
insert into test.pf8 select 'car' || i, app.vehicle_add(test.id('prf_admin'), jsonb_build_object('supply_type', 'company', 'vin', '1PFCXPD000000000' || i,
  'plate', 'PF8C0' || i, 'year', 2024, 'make', 'Kia', 'model', 'K5', 'rates', jsonb_build_object('daily', 10000, 'weekend', 10000, 'weekly', 60000, 'monthly', 200000, 'deposit', 30000)))
  from generate_series(1, 3) i;
update vehicles set estimated_value_cents = 3000000 where id in (select (v ->> 'vehicle_id')::uuid from test.pf8 where k like 'car%');
create function test.pf8b(p text) returns bookings language sql stable security definer as $$
  select * from public.bookings where id = (select (v ->> 'booking_id')::uuid from test.pf8 where k = p) $$;
create function test.pf8line(p text, p_type text) returns bigint language sql stable security definer as $$
  select coalesce(sum(amount_cents), 0) from public.booking_line_items where booking_id = (test.pf8b(p)).id and stage = 'booking' and voided_at is null and charge_type = p_type $$;
-- the booking's total is the sum of its lines, and what is open is the total less what was paid
create function test.pf8ok(p text) returns boolean language sql stable security definer as $$
  select b.total_due_at_booking_cents = (select sum(l.amount_cents + l.hst_cents) from public.booking_line_items l where l.booking_id = b.id and l.stage = 'booking' and l.voided_at is null and l.charged_to_renter)
     and app.booking_part_open(b.id, 'balance') = b.total_due_at_booking_cents - 30000
    from public.bookings b where b.id = (test.pf8b(p)).id $$;
create function test.pf8do(p_name text, p text, p_args jsonb) returns jsonb language sql as $$
  select app.door(test.id('prf_admin'), 'aal2', 'ops_do', p_name, jsonb_build_object('booking', (test.pf8b(p)).booking_number) || p_args) $$;
do $$
declare k text; i integer := 0; v_back date; u uuid; v jsonb;
begin
  foreach k in array array['day', 'week', 'month'] loop
    i := i + 1;
    v_back := date '2031-06-10' + case k when 'day' then 3 when 'week' then 7 else 30 end;
    v := app.door(test.id('prf_cs'), 'aal2', 'ops_do', 'offer_create', jsonb_build_object(
      'vehicle_id', (select (x.v ->> 'vehicle_id')::uuid from test.pf8 x where x.k = 'car' || i),
      'pickup_at', (date '2031-06-10' + time '10:00') at time zone 'America/Toronto', 'return_at', (v_back + time '10:00') at time zone 'America/Toronto',
      'renter', jsonb_build_object('full_name', 'Pat Fee' || i, 'email', 'pat.fee' || i || '@example.test', 'mobile', '(289) 555-081' || i, 'date_of_birth', '2012-01-15'),
      'coverage_option', 2, 'sales_choice', 'sourced', 'channels', jsonb_build_object('email', true, 'text', false),
      'rental_pay_method', 'e_transfer', 'deposit_pay_method', 'cash'));
    insert into test.pf8 values (k, v);
    -- the renter (19) approves and pays $300 of it
    u := (select r.user_id from renters r where r.id = (test.pf8b(k)).renter_id);
    perform public.renter_approve_offer((test.pf8b(k)).id, (test.pf8b(k)).current_offer_version, u);
    perform app.door(test.id('prf_cs'), 'aal2', 'ops_do', 'record_booking_payment', jsonb_build_object('booking', (test.pf8b(k)).booking_number, 'covers', 'rental',
      'method', 'e_transfer', 'reference', 'PF8-' || k, 'amount_cents', 30000));
    perform set_config('app.confirm_offline', (test.pf8b(k)).id::text, true);
    update bookings set status = 'confirmed' where id = (test.pf8b(k)).id and status <> 'confirmed';
  end loop;
end $$;
select test.eq('rental at the daily, weekly and monthly rate; the young driver fee $30 every day',
  (select string_agg(k || ' ' || (test.pf8b(k)).status || ' ' || test.pf8line(k, 'rental_charge') || ' ' || test.pf8line(k, 'young_driver_18_20'), ', ' order by k) from test.pf8 where k not like 'car%'),
  'day confirmed 30000 9000, month confirmed 200000 90000, week confirmed 60000 21000');
create function test.pf8all(p_type text) returns text language sql stable as $$
  select string_agg(k || ' ' || test.pf8line(k, p_type) || ' ' || test.pf8ok(k), ', ' order by k) from test.pf8 where k not like 'car%' $$;
create function test.pf8plan() returns text language sql stable as $$
  select string_agg(k || ' ' || (r -> 'options' -> 2 ->> 'change_cents'), ', ' order by k)
    from (select k, app.door(test.id('prf_admin'), 'aal2', 'ops_read', 'protection_options', jsonb_build_object('booking', (test.pf8b(k)).booking_number)) r from test.pf8 where k not like 'car%') x $$;
select test.eq('Change protection shows the plan''s price with HST before the change', test.pf8plan(), 'day 20442, month 204417, week 47697');
select test.pf8do('protection_change', k, '{"to": 3, "reason": "Renter wants the plan"}') from test.pf8 where k not like 'car%';
select test.eq('to the Protection Plan ($60.30 a day at 19, every day); totals are the lines',
  test.pf8all('coverage_sold'), 'day 18090 true, month 180900 true, week 42210 true');
select test.pf8do('protection_change', k, '{"to": 1, "reason": "Own policy", "opcf27_ack": true}') from test.pf8 where k not like 'car%';
select test.eq('to OPCF 27: the plan goes, the totals are back',
  (select string_agg(k || ' ' || test.pf8line(k, 'coverage_sold') || ' ' || (test.pf8b(k)).total_due_at_booking_cents || ' ' || test.pf8ok(k), ', ' order by k) from test.pf8 where k not like 'car%'),
  'day 0 44070 true, month 0 327700 true, week 0 91530 true');
select test.pf8do('protection_change', k, '{"to": 3, "reason": "Back to the plan"}') from test.pf8 where k not like 'car%';
select test.pf8do('protection_change', k, '{"to": 2, "reason": "Card covers it", "override": true}') from test.pf8 where k not like 'car%';
select test.pf8do('protection_change', k, '{"to": 3, "reason": "Plan once more"}') from test.pf8 where k not like 'car%';
select test.eq('switching back and forth never adds up: the same plan each time', test.pf8all('coverage_sold'), 'day 18090 true, month 180900 true, week 42210 true');
select test.eq('the young driver fee offered is $30 every day',
  (select string_agg(k || ' ' || app.booking_fee_suggestion((test.pf8b(k)).id, 'young_driver_18_20'), ', ' order by k) from test.pf8 where k not like 'car%'),
  'day 9000, month 90000, week 21000');
select test.pf8do('booking_fees_change', k, '{"lines": {"young_driver_18_20": 8000, "coverage_sold": 5000}, "reason": "Agreed"}') from test.pf8 where k not like 'car%';
select test.eq('fees changed: typed amounts stay as typed, the total moves by them and their HST only',
  test.pf8all('young_driver_18_20') || ' / ' || test.pf8all('coverage_sold'),
  'day 8000 true, month 8000 true, week 8000 true / day 5000 true, month 5000 true, week 5000 true');
select test.pf8do('booking_fees_change', k, '{"lines": {"young_driver_18_20": null}, "reason": "Back to the computed amount"}') from test.pf8 where k not like 'car%';
select test.eq('back to computed: the rate amount again', test.pf8all('young_driver_18_20'), 'day 9000 true, month 90000 true, week 21000 true');
select test.throws('a fee the booking cannot carry is refused, not ignored',
  $$select test.pf8do('booking_fees_change', 'week', '{"lines": {"delivery": 7500}, "reason": "Delivered"}')$$, 'cannot be added to this booking');
update program_settings p set weekend_premium_bps = o.weekend_premium_bps, staff_may_edit_fees = o.staff_may_edit_fees from prf_prog2 o where o.id = p.id;
select set_config('app.paper_fixture', '', false);
-- the cars above were made with the weekend premium off: put their weekend rate back above daily (0271), so no later file sees a card that breaks the rule
update rate_cards set daily_rate_cents = daily_rate_cents where effective_to is null and weekend_rate_cents <= daily_rate_cents;
