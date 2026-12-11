-- 5701: Sauga City Rentals' cars (REQ-706, REQ-737), read from saugacityrentals.com in Abbas's Chrome on Dec 5, 2026.
-- The owner (Dec 4, 9:06 PM): "every single one of both of those company's cars are available to us and should be added", and (11:52 PM)
-- "most of those cars are already in our inventory so its fine to just edit them. make sure u dont duplicate inventory. and its fine to have
-- multiple of the same cars if they are different in colour or year or something".
-- The site lists 29 vehicles. Sauga City had no cars on file before, and 01 Motors' cars are a different company's cars (Dec 5, 12:15 AM: "i dont think
-- i had any saugacity inventory before but make sure ur putting saugacity inventory AND 01 motors inventory"). So each site car is matched only to a car this
-- partner already has on file (app.partner_site_car_add): the same make and model, a trim, year and colour that do not conflict, taken by no other site car.
-- A match is edited, never added again (a second run of this file adds nothing); only a car with no match is added. Several cars of one model are fine
-- when they differ in colour or year (the Urus in grey, white, black and green). partner_site_cars records which car on file each site car is.
-- 25 of the 29 have a daily price ("From $X a day"); those are added on the price-sheet path (app.partner_fleet_import_0093) with markup 0. The 4 with no
-- daily price (the sprinter, the Suburban, the S63 convertible, the Maybach at $300 an hour) are added as "price on request": Sales sees that in its car
-- list and on the offer screen and sets the price on the offer, and they have no public listing. Years stated on the site: R8 V10 2017, Escalade 2026,
-- BMW X4 2022, C8 2025, Suburban 2026. The pages give no seats, doors, drive or gearbox: those stay empty. No markup or discount was agreed with this partner.
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;


alter table vehicles add column if not exists price_on_request boolean not null default false,
                     add column if not exists price_note text;
comment on column vehicles.price_on_request is '5701 (REQ-737): a partner car whose site shows no daily price; Sales shows Price on request and sets the price on the offer';
comment on column vehicles.price_note is '5701: what the partner''s site says about its price when it has no daily price (for example $300 an hour)';

-- Two cars of one make and model read as twins (so each page gets its colour or car code) also when one of their years is approximate: a
-- partner car without a year ("Mclaren 570s" and "McLaren 570S (Blue)") would otherwise get the same title and heading.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5701: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $f$;
select pg_temp.patch_fn('app.listing_seo_mark(uuid)'::regprocedure,
  'and o.year is not distinct from me.year', 'and (o.year is not distinct from me.year or o.year_approximate or me.year_approximate)');

-- Which car of a partner's site is which car on file (REQ-737): a car of the site that this partner already has on file is edited, not added again (a car of another company, 01 Motors for one, is a different car).
create table if not exists partner_site_cars (
  partner_id uuid not null references partners (id) on delete cascade,
  sheet text not null,
  vehicle_id uuid not null references vehicles (id) on delete cascade,
  matched boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (partner_id, sheet)
);
create unique index if not exists partner_site_cars_vehicle on partner_site_cars (vehicle_id);
alter table partner_site_cars enable row level security;
create policy admin_all on partner_site_cars for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_partner_site_cars after insert or update or delete on partner_site_cars for each row execute function app.audit_row();
comment on table partner_site_cars is '5701 (REQ-737): the car of a partner''s website (its sheet name) and the car on file it is; matched = the car was already in the inventory and was edited, not added';

create function app.partner_norm(p text) returns text language sql immutable as $$ select regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]', '', 'g') $$;

-- c: {sheet, make, model, trim, colour, body, class, year, year_known, base, multi, long (null = price on request), note}
create function app.partner_site_car_add(p_partner text, c jsonb) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $f$
declare
  pr partners; v_id uuid; v_match boolean := false; v_on_request boolean := (c ->> 'base') is null;
begin
  select * into pr from partners where lower(business_name) = lower(p_partner);
  if pr.id is null then raise exception '5701: partner % is not on file', p_partner; end if;
  select m.vehicle_id into v_id from partner_site_cars m where m.partner_id = pr.id and lower(m.sheet) = lower(c ->> 'sheet');
  if v_id is not null then return v_id; end if;
  select v.id into v_id from vehicles v
   where v.supply_type = 'partner' and v.partner_id = pr.id and v.retired_at is null
     and app.partner_norm(v.make) = app.partner_norm(c ->> 'make') and app.partner_norm(v.model) = app.partner_norm(c ->> 'model')
     and (app.partner_norm(v.trim) = app.partner_norm(c ->> 'trim')
          or (nullif(c ->> 'trim', '') is null and v.trim is not null and v.trim !~* 'spyder|spider|cabriolet|convertible|roadster|coupe')
          or v.trim is null)
     and (not (c ->> 'year_known')::boolean or v.year_approximate or v.year = (c ->> 'year')::smallint)
     and (nullif(c ->> 'colour', '') is null or v.colour is null or app.partner_norm(v.colour) = app.partner_norm(c ->> 'colour'))
     and not exists (select 1 from partner_site_cars m where m.vehicle_id = v.id)
   order by (app.partner_norm(v.colour) = app.partner_norm(c ->> 'colour')) desc nulls last, (v.partner_id = pr.id) desc,
            (app.partner_norm(v.trim) = app.partner_norm(c ->> 'trim')) desc nulls last, v.created_at, v.id
   limit 1;
  if v_id is not null then
    v_match := true;
    update vehicles set colour = coalesce(colour, nullif(c ->> 'colour', '')),
           year = case when (c ->> 'year_known')::boolean and year_approximate then (c ->> 'year')::smallint else year end,
           year_approximate = year_approximate and not (c ->> 'year_known')::boolean,
           trim = coalesce(trim, nullif(c ->> 'trim', ''))
     where id = v_id;
  elsif not v_on_request then
    perform app.partner_fleet_import_0093(jsonb_build_object('partner', jsonb_build_object('business_name', pr.business_name),
      'cars', jsonb_build_array(c - 'year_known' - 'note'), 'rentals', '[]'::jsonb));
    select v.id into v_id from vehicles v where v.partner_id = pr.id and lower(v.partner_sheet_name) = lower(c ->> 'sheet');
    if (c ->> 'year_known')::boolean then update vehicles set year_approximate = false where id = v_id; end if;
  else
    v_id := gen_random_uuid();
    insert into vehicles (id, owner_id, supply_type, partner_id, year, make, model, trim, colour, class, status, management_mode, enrollment_date, body_type, fuel,
                          allows_18_to_20, title_brand_clear, year_approximate, partner_sheet_name, price_on_request, price_note)
    values (v_id, pr.owner_id, 'partner', pr.id, (c ->> 'year')::smallint, c ->> 'make', c ->> 'model', nullif(c ->> 'trim', ''), nullif(c ->> 'colour', ''),
            (c ->> 'class')::vehicle_class, 'available', 'managed', app.today(), c ->> 'body', 'gasoline', false, true, not (c ->> 'year_known')::boolean,
            c ->> 'sheet', true, c ->> 'note');
    perform app.vehicle_after_add(v_id, null, jsonb_build_object('class', c ->> 'class'));
  end if;
  insert into partner_site_cars (partner_id, sheet, vehicle_id, matched) values (pr.id, c ->> 'sheet', v_id, v_match);
  return v_id;
end $f$;
revoke all on function app.partner_site_car_add(text, jsonb), app.partner_norm(text) from public, anon, authenticated;
grant execute on function app.partner_site_car_add(text, jsonb), app.partner_norm(text) to service_role;

update partners set markup_bps = 0, discount_bps = 0, payout_basis = 'partner_rate',
       notes = 'Referral agreement (REQ-706, REQ-737). Rates are the daily prices on saugacityrentals.com (read Dec 5 2026). Deposit 20% (30% on the $1,700 Urus), minimum 1 day, renter 21 or older with a G2 or full licence and their own insurance (BMW X4 page). Its cars were added from its site (partner_site_cars). 18 of its 29 vehicles are Media or Chauffeur bookings (priced for that use). The sprinter, Suburban, S63 and Maybach have no daily price: price on request. Commission is empty until its terms are set. Markup and discount are 0: renters pay its published rate.'
 where lower(business_name) = 'sauga city rentals' and markup_bps is null;

select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"GLE 63","make":"Mercedes-Benz","model":"GLE","trim":"63 AMG","colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"year_known":false,"included":false,"base":65000,"multi":65000,"long":65000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Porsche turbo s","make":"Porsche","model":"911","trim":"Turbo S","colour":null,"body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"year_known":false,"included":false,"base":145000,"multi":145000,"long":145000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Audi R8","make":"Audi","model":"R8","trim":null,"colour":null,"body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"year_known":false,"included":false,"base":130000,"multi":130000,"long":130000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"BMW X4","make":"BMW","model":"X4","trim":null,"colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"premium","year":2022,"year_known":true,"included":false,"base":30000,"multi":30000,"long":30000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Gwagon","make":"Mercedes-Benz","model":"G-Class","trim":null,"colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"year_known":false,"included":false,"base":90000,"multi":90000,"long":90000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Lamborghini Urus","make":"Lamborghini","model":"Urus","trim":null,"colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"year_known":false,"included":false,"base":170000,"multi":170000,"long":170000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Audi R8 V10 (2017)","make":"Audi","model":"R8","trim":"V10","colour":null,"body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2017,"year_known":true,"included":false,"base":150000,"multi":150000,"long":150000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Rolls-Royce Phantom","make":"Rolls-Royce","model":"Phantom","trim":null,"colour":null,"body":"Sedan","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"year_known":false,"included":false,"base":350000,"multi":350000,"long":350000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Rolls-Royce Culling Black Badge","make":"Rolls-Royce","model":"Cullinan","trim":"Black Badge","colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"year_known":false,"included":false,"base":300000,"multi":300000,"long":300000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Lamborghini Urus Performante","make":"Lamborghini","model":"Urus","trim":"Performante","colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"year_known":false,"included":false,"base":200000,"multi":200000,"long":200000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"BMW M4 Competition","make":"BMW","model":"M4","trim":"Competition","colour":null,"body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"year_known":false,"included":false,"base":55000,"multi":55000,"long":55000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Porsche Taycan Turbo","make":"Porsche","model":"Taycan","trim":"Turbo","colour":null,"body":"Sedan","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"year_known":false,"included":false,"base":60000,"multi":60000,"long":60000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Range Rover Sport","make":"Land Rover","model":"Range Rover Sport","trim":null,"colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"year_known":false,"included":false,"base":55000,"multi":55000,"long":55000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Cadillac Escalade (2026)","make":"Cadillac","model":"Escalade","trim":null,"colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2026,"year_known":true,"included":false,"base":75000,"multi":75000,"long":75000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Chevrolet Corvette Z06","make":"Chevrolet","model":"Corvette","trim":"Z06","colour":null,"body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"year_known":false,"included":false,"base":60000,"multi":60000,"long":60000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Lamborghini Huracan Evo","make":"Lamborghini","model":"Huracan","trim":"Evo","colour":null,"body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"year_known":false,"included":false,"base":200000,"multi":200000,"long":200000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Porsche 911 GT3RS","make":"Porsche","model":"911","trim":"GT3 RS","colour":null,"body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"year_known":false,"included":false,"base":110000,"multi":110000,"long":110000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"C8 corvette convertible","make":"Chevrolet","model":"Corvette","trim":"C8","colour":null,"body":"Convertible","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2025,"year_known":true,"included":false,"base":70000,"multi":70000,"long":70000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"sprinter","make":"Mercedes-Benz","model":"Sprinter","trim":null,"colour":null,"body":"Van","seats":null,"doors":null,"drive":null,"transmission":null,"class":"standard","year":2024,"year_known":false,"included":false,"base":null,"multi":null,"long":null,"note":"Chauffeur van on the site. No price listed."}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Suburban Premier","make":"Chevrolet","model":"Suburban","trim":"Premier","colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"suv","year":2026,"year_known":true,"included":false,"base":null,"multi":null,"long":null,"note":"Chauffeur SUV on the site. No price listed."}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Mercedes benz S63 convertible","make":"Mercedes-Benz","model":"S63","trim":"Convertible","colour":null,"body":"Convertible","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"year_known":false,"included":false,"base":null,"multi":null,"long":null,"note":"No price listed."}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"maybach","make":"Mercedes-Maybach","model":"Maybach","trim":null,"colour":null,"body":"Sedan","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"year_known":false,"included":false,"base":null,"multi":null,"long":null,"note":"$300 an hour (chauffeur)."}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Lamborghini Urus (Grey)","make":"Lamborghini","model":"Urus","trim":null,"colour":"Grey","body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"year_known":false,"included":false,"base":200000,"multi":200000,"long":200000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Lamborghini Urus (White)","make":"Lamborghini","model":"Urus","trim":null,"colour":"White","body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"year_known":false,"included":false,"base":200000,"multi":200000,"long":200000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Lamborghini Urus (Black)","make":"Lamborghini","model":"Urus","trim":null,"colour":"Black","body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"year_known":false,"included":false,"base":200000,"multi":200000,"long":200000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Lamborghini Urus (Green)","make":"Lamborghini","model":"Urus","trim":null,"colour":"Green","body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"year_known":false,"included":false,"base":200000,"multi":200000,"long":200000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"McLaren 720S (Orange)","make":"McLaren","model":"720S","trim":null,"colour":"Orange","body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"year_known":false,"included":false,"base":190000,"multi":190000,"long":190000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"Range Rover LWB (Black Gloss)","make":"Land Rover","model":"Range Rover","trim":"LWB","colour":"Black Gloss","body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"year_known":false,"included":false,"base":75000,"multi":75000,"long":75000,"note":null}$j$::jsonb);
select app.partner_site_car_add('Sauga City Rentals', $j${"sheet":"McLaren 570S (Blue)","make":"McLaren","model":"570S","trim":null,"colour":"Blue","body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"year_known":false,"included":false,"base":175000,"multi":175000,"long":175000,"note":null}$j$::jsonb);

update partner_rates set source = 'Sauga City Rentals public site, December 5, 2026 (migration 5701)'
 where vehicle_id in (select v.id from vehicles v join partners p on p.id = v.partner_id where lower(p.business_name) = 'sauga city rentals')
   and source like '%migration 0093%';

-- Sales' car list and the offer screen carry the price on request flag
alter function app.staff_offer_form(uuid, jsonb) rename to staff_offer_form_pre5701;
create function app.staff_offer_form(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.staff_offer_form_pre5701(p_by, p);
begin
  return v || jsonb_build_object('cars', coalesce((select jsonb_agg(c || jsonb_build_object(
      'price_on_request', coalesce(vv.price_on_request, false), 'price_note', vv.price_note) order by n)
    from jsonb_array_elements(coalesce(v -> 'cars', '[]'::jsonb)) with ordinality x(c, n)
    left join vehicles vv on vv.id = (c ->> 'id')::uuid), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('app.staff_offer_form(uuid, jsonb)'::regprocedure, 'app.staff_offer_form_pre5701(uuid, jsonb)'::regprocedure);
