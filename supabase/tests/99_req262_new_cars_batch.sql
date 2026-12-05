-- 99: REQ-262 (migration 5822): the new-car email batches the cars of one day into one email, the next day; a 01 Motors
-- car that already existed (re-imported or listed again) never triggers it; unsubscribed people are never on it.
-- Fixtures start with "rq262"; test data only.
select test.suite('99 req262 new cars in one email a day, never a partner''s existing fleet');
update app_events set processed_at = now() where processed_at is null;

create function pg_temp.at(p text) returns timestamptz language sql as $$ select (p::timestamp) at time zone 'America/Toronto' $$;
update program_settings set marketing_new_vehicle_enabled = true, marketing_everyone_enabled = true;
select test.mk_renter('rq262_r');
select test.mk_renter('rq262_out');
select app.marketing_audience_refresh(now());
select public.renter_set_marketing(test.id('rq262_out'), false);
-- the cars other files listed are announced first, on a day of their own
select app.marketing_new_cars_batch(pg_temp.at('2031-02-02 08:00'));

-- two cars listed the same day
select test.mk_owner('rq262_owner');
select test.mk_vehicle('rq262_a', 'rq262_owner');
select test.mk_vehicle('rq262_b', 'rq262_owner');
update vehicles set bookings_enabled = true where id in (test.id('vehicle:rq262_a'), test.id('vehicle:rq262_b'));
insert into vehicle_listings (vehicle_id, slug, status, published_at, first_published_at, seats, transmission) values
  (test.id('vehicle:rq262_a'), 'rq262-car-a', 'published', pg_temp.at('2031-02-02 10:00'), pg_temp.at('2031-02-02 10:00'), 5, 'automatic'),
  (test.id('vehicle:rq262_b'), 'rq262-car-b', 'published', pg_temp.at('2031-02-02 15:00'), pg_temp.at('2031-02-02 15:00'), 7, 'automatic');
-- an existing 01 Motors car listed again the same day (a re-import): it was always there
create temp table rq262_o1 as
  select v.id from vehicles v join partners p on p.id = v.partner_id join app.marketing_listed_cars() l on l.vehicle_id = v.id
   where lower(p.business_name) = '01 motors' and v.partner_sheet_name is not null order by v.partner_sheet_name limit 1;
update vehicle_listings set published_at = pg_temp.at('2031-02-02 11:00'), first_published_at = pg_temp.at('2031-02-02 11:00')
 where vehicle_id = (select id from rq262_o1);

select app.job_marketing(pg_temp.at('2031-02-02 20:00'));
select test.eq('the same day: nothing yet (the day''s cars wait for the next day)',
  (select count(*) from marketing_campaign_vehicles where vehicle_id in (test.id('vehicle:rq262_a'), test.id('vehicle:rq262_b'))), 0::bigint);

select app.job_marketing(pg_temp.at('2031-02-03 07:00'));
select test.eq('the next day: one email with both cars',
  (select count(distinct campaign_id) || ':' || count(*) from marketing_campaign_vehicles where vehicle_id in (test.id('vehicle:rq262_a'), test.id('vehicle:rq262_b'))), '1:2');
select test.eq('it is the day''s new-cars email, headed with the count',
  (select m.kind || ':' || (m.payload ->> 'headline') || ':' || jsonb_array_length(m.payload -> 'cars') from marketing_campaigns m
    where m.kind = 'new_vehicles' and m.batch_day = date '2031-02-03'), 'new_vehicles:2 new cars in the fleet:2');
select test.eq('the existing 01 Motors car is never announced',
  (select count(*) from marketing_campaign_vehicles where vehicle_id = (select id from rq262_o1))
  + (select count(*) from marketing_campaigns where kind = 'new_vehicle' and vehicle_id = (select id from rq262_o1)), 0::bigint);
select test.eq('and it is not in the list of new cars at all', (select count(*) from app.marketing_new_cars_due(pg_temp.at('2031-02-09 07:00')) where vehicle_id = (select id from rq262_o1)), 0::bigint);
select test.eq('the renter is on it', (select count(*) from marketing_campaign_sends s join marketing_campaigns m on m.id = s.campaign_id
    where m.kind = 'new_vehicles' and m.batch_day = date '2031-02-03' and s.email = 'rq262_r@example.test'), 1::bigint);
select test.eq('someone who unsubscribed is not', (select count(*) from marketing_campaign_sends s join marketing_campaigns m on m.id = s.campaign_id
    where m.kind = 'new_vehicles' and m.batch_day = date '2031-02-03' and s.email = 'rq262_out@example.test'), 0::bigint);

select app.job_marketing(pg_temp.at('2031-02-03 12:00'));
select test.eq('one new-cars email a day: running again starts no other',
  (select count(*) from marketing_campaigns where kind = 'new_vehicles' and batch_day = date '2031-02-03'), 1::bigint);
select test.eq('a car is announced once', (select count(*) from marketing_campaign_vehicles where vehicle_id = test.id('vehicle:rq262_a')), 1::bigint);

-- one car on a later day: an email of its own, headed with its name
select test.mk_vehicle('rq262_c', 'rq262_owner');
update vehicles set bookings_enabled = true where id = test.id('vehicle:rq262_c');
insert into vehicle_listings (vehicle_id, slug, status, published_at, first_published_at) values
  (test.id('vehicle:rq262_c'), 'rq262-car-c', 'published', pg_temp.at('2031-02-05 10:00'), pg_temp.at('2031-02-05 10:00'));
select app.job_marketing(pg_temp.at('2031-02-06 09:00'));
select test.ok('one car: the email names it',
  (select m.payload ->> 'headline' like 'New in the fleet: the %' from marketing_campaigns m where m.kind = 'new_vehicles' and m.batch_day = date '2031-02-06'));

select test.eq('the email is in the catalogue as marketing, email only',
  (select category || ':' || no_text || ':' || consent_rule from notification_catalogue where code = 'marketing_new_vehicles'), 'marketing:true:implied');
select test.eq('grants: the browser roles run none of the new functions',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and p.proname in ('marketing_car_preexisting', 'marketing_new_cars_due', 'marketing_campaign_open', 'marketing_new_cars_batch')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0::bigint);
