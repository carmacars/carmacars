-- 99: the pricing pass of 5720 (REQ-421 short-notice tiers, REQ-696 young driver $5 lower, REQ-702 extra km 0.75% of the
-- daily rate, REQ-612 Protection Plan 10% lower). Every value is pinned. Fixtures start with "pf".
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
