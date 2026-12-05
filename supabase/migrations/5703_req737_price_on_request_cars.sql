-- 5703 (REQ-737, the owner Dec 4 9:06 PM: "every single one of both of those company's cars are available to us and should be added"):
-- the four Sauga City vehicles whose site shows no daily price (the sprinter, the Suburban, the S63 convertible and the Maybach at $300 an hour)
-- are added as partner cars marked "price on request". Sales sees "Price on request" (and the Maybach's $300 an hour) in the car list and on the
-- offer screen; staff set the price on the offer. They have no rate card and no public listing, so the site never shows a price for them.
-- 5701 and 5702 are not edited: this file only adds. Same car record as the price sheet import (app.partner_fleet_import_0093), without its rates.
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
comment on column vehicles.price_on_request is '5703 (REQ-737): a partner car whose site shows no daily price; Sales shows Price on request and sets the price on the offer';
comment on column vehicles.price_note is '5703: what the partner''s site says about its price when it has no daily price (for example $300 an hour)';

create function app.partner_cars_on_request_add(p_partner text, p jsonb) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $f$
declare pr partners; c jsonb; v_id uuid; v_added integer := 0;
begin
  select * into pr from partners where lower(business_name) = lower(p_partner);
  if pr.id is null then raise exception '5703: partner % is not on file', p_partner; end if;
  for c in select value from jsonb_array_elements(p) loop
    if exists (select 1 from vehicles v where v.partner_id = pr.id and lower(v.partner_sheet_name) = lower(c ->> 'sheet')) then continue; end if;
    v_id := gen_random_uuid();
    insert into vehicles (id, owner_id, supply_type, partner_id, year, make, model, class, status, management_mode, enrollment_date, body_type, fuel,
                          allows_18_to_20, title_brand_clear, year_approximate, partner_sheet_name, price_on_request, price_note)
    values (v_id, pr.owner_id, 'partner', pr.id, (c ->> 'year')::smallint, c ->> 'make', c ->> 'model', (c ->> 'class')::vehicle_class, 'available', 'managed',
            app.today(), c ->> 'body', 'gasoline', false, true, not (c ->> 'year_known')::boolean, c ->> 'sheet', true, c ->> 'note');
    perform app.vehicle_after_add(v_id, null, jsonb_build_object('class', c ->> 'class'));
    v_added := v_added + 1;
  end loop;
  return v_added;
end $f$;
revoke all on function app.partner_cars_on_request_add(text, jsonb) from public, anon, authenticated;
grant execute on function app.partner_cars_on_request_add(text, jsonb) to service_role;

select app.partner_cars_on_request_add('Sauga City Rentals', '[
  {"sheet":"sprinter","make":"Mercedes-Benz","model":"Sprinter","body":"Van","class":"standard","year":2024,"year_known":false,"note":"Chauffeur van on the site. No price listed."},
  {"sheet":"Suburban Premier","make":"Chevrolet","model":"Suburban","body":"Premier SUV","class":"suv","year":2026,"year_known":true,"note":"Chauffeur SUV on the site. No price listed."},
  {"sheet":"Mercedes benz S63 convertible","make":"Mercedes-Benz","model":"S63","body":"Convertible","class":"luxury","year":2024,"year_known":false,"note":"No price listed."},
  {"sheet":"maybach","make":"Mercedes-Maybach","model":"Maybach","body":"Sedan","class":"luxury","year":2024,"year_known":false,"note":"$300 an hour (chauffeur)."}
]'::jsonb);

insert into partner_photo_sources (vehicle_id, url)
select v.id, 'https://uvjvaayrunjybgrvixss.supabase.co/storage/v1/object/public/car-images/' || m.file
  from (values
('sprinter', 'ba2a5283-0fbc-4fe7-8244-aad89ab64968.JPG'),
('sprinter', 'c53f868d-595c-408c-9110-10b4d9428a58.JPG'),
('sprinter', '95cd71e2-3ec5-4e50-b14d-e0e56f78df8d.JPG'),
('sprinter', '7a65e9d6-1a5f-4c88-bb37-8493f8a965c2.JPG'),
('sprinter', '600976a1-dba7-4837-b818-a0d8348fa63f.JPG'),
('sprinter', 'dab68a6e-623d-4dba-b3ec-bffa287facfb.JPG'),
('sprinter', 'ff0471c0-b9a6-433c-9a03-84ae89b9b2ab.JPG'),
('Suburban Premier', '93621c63-3b73-4193-8f5c-1202e2a7ff32.JPG'),
('Suburban Premier', 'c13ae7ec-bd9a-439f-849b-8d998004767f.JPG'),
('Suburban Premier', '65092a08-13de-497e-a8a3-22f73bc0a460.JPG'),
('Suburban Premier', 'aad1e00c-87ce-438c-b6e7-2c062a7a9465.JPG'),
('Suburban Premier', 'a4eafcbe-80e9-4c77-9b73-085df196e03a.JPG'),
('Suburban Premier', 'd0d08941-c7eb-497c-b74d-4751263fe3a5.JPG'),
('Suburban Premier', '0194b9c5-8591-4c39-b767-4c77a95989b1.JPG'),
('Mercedes benz S63 convertible', '1f8eba0a-e0f4-4fcc-b80f-426756f46034.JPG'),
('Mercedes benz S63 convertible', 'd5bd80dc-9e06-42e9-a2d3-0f44269dfcbe.JPG'),
('Mercedes benz S63 convertible', 'ad080a68-9d42-49e4-929e-9ac9a1aabf7f.JPG'),
('Mercedes benz S63 convertible', 'bc6b3f71-1ae7-49b4-9bd6-3d9f7fcd9b8a.JPG'),
('Mercedes benz S63 convertible', '4f088581-92af-4b7d-9dfb-590fd206741f.JPG'),
('Mercedes benz S63 convertible', '3b2e3c1a-73a9-48d1-86cb-41828ee6f27c.JPG'),
('Mercedes benz S63 convertible', '67d49e30-8f44-4ca1-9ea0-c36c4b25992a.JPG'),
('Mercedes benz S63 convertible', '658fba77-c7bc-4b2a-8111-71c7e148ec74.JPG'),
('Mercedes benz S63 convertible', 'c4d4b0e6-a517-4fd3-93c2-36f3ed94a3b2.JPG'),
('maybach', '2da0e16a-1f9d-4c9a-826b-5fb9508a5b72.jpg'),
('maybach', '49b5e524-f136-4b5c-aa2d-e1940353bca4.jpg'),
('maybach', 'ace2bc87-8e35-4d51-af1e-6301672c7a46.jpg'),
('maybach', '6c0c9ab1-2df8-4a85-be3c-c65f4fcbd59b.jpg'),
('maybach', '598ec0f3-2a02-40b8-81c0-1301a96b80e6.jpg')) m(sheet, file)
  join vehicles v on lower(v.partner_sheet_name) = lower(m.sheet)
  join partners p on p.id = v.partner_id and lower(p.business_name) = 'sauga city rentals'
on conflict do nothing;

-- Sales' car list and the offer screen carry the flag
alter function app.staff_offer_form(uuid, jsonb) rename to staff_offer_form_pre5703;
create function app.staff_offer_form(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.staff_offer_form_pre5703(p_by, p);
begin
  return v || jsonb_build_object('cars', coalesce((select jsonb_agg(c || jsonb_build_object(
      'price_on_request', coalesce(vv.price_on_request, false), 'price_note', vv.price_note) order by n)
    from jsonb_array_elements(coalesce(v -> 'cars', '[]'::jsonb)) with ordinality x(c, n)
    left join vehicles vv on vv.id = (c ->> 'id')::uuid), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('app.staff_offer_form(uuid, jsonb)'::regprocedure, 'app.staff_offer_form_pre5703(uuid, jsonb)'::regprocedure);
