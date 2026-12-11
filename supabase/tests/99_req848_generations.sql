-- 99 REQ-848 vehicle generations (migration 6300): consecutive model years with the same powertrains and trims are one
-- generation; its newest year is its page, the older years leave the sitemap lists. Fixtures "g843".
select test.suite('99 req848 generations');

insert into vehicle_catalog_makes (slug, name) values ('g843make', 'G843 Make') on conflict do nothing;
insert into vehicle_catalog_models (make_slug, slug, name, key) values ('g843make', 'cee', 'Cee', 'cee') on conflict do nothing;
-- 2018 differs; 2019, 2020 and 2021 are one run (EPA ids differ by year, the figures do not); 2022 differs; 2023 has no data
insert into vehicle_catalog_years (make_slug, model_slug, year, powertrains, variants) values
  ('g843make', 'cee', 2018, 1, '[{"id":1,"epa_model":"Cee","displ":2.0,"cyl":4,"turbo":false,"drive":"FWD","trans":"A6","fuel":"regular","l100_comb":8.1}]'),
  ('g843make', 'cee', 2019, 1, '[{"id":11,"epa_model":"Cee","displ":2.5,"cyl":4,"turbo":false,"drive":"FWD","trans":"A8","fuel":"regular","l100_comb":7.9}]'),
  ('g843make', 'cee', 2020, 1, '[{"id":12,"epa_model":"Cee","displ":2.5,"cyl":4,"turbo":false,"drive":"FWD","trans":"A8","fuel":"regular","l100_comb":7.9}]'),
  ('g843make', 'cee', 2021, 1, '[{"id":13,"epa_model":"Cee","displ":2.5,"cyl":4,"turbo":false,"drive":"FWD","trans":"A8","fuel":"regular","l100_comb":7.9}]'),
  ('g843make', 'cee', 2022, 1, '[{"id":14,"epa_model":"Cee","displ":2.5,"cyl":4,"turbo":true,"drive":"AWD","trans":"A8","fuel":"regular","l100_comb":8.4}]'),
  ('g843make', 'cee', 2023, 0, '[]');

select test.eq('2019 to 2021 are one generation', (select years from app.vpage_gen_all('g843make', 'cee') where year = 2020), array[2019, 2020, 2021]);
select test.eq('its page is the newest year', (select last_year from app.vpage_gen_all('g843make', 'cee') where year = 2019), 2021);
select test.eq('2022 (other engine and drive) is its own generation', (select years from app.vpage_gen_all('g843make', 'cee') where year = 2022), array[2022]);
select test.eq('a year with no data is its own generation', (select years from app.vpage_gen_all('g843make', 'cee') where year = 2023), array[2023]);
select test.eq('the public read lists the runs, newest first', (select string_agg((r ->> 'first') || '-' || (r ->> 'last'), ',') from jsonb_array_elements(public.vehicle_generations('g843make', 'cee')) r), '2023-2023,2022-2022,2019-2021,2018-2018');
select test.ok('the older years of a run leave the address list, the newest stays',
  not exists (select 1 from app.vpage_all('g843make') a where a.level = 'year' and a.path in ('/cars/g843make/cee/2019', '/cars/g843make/cee/2020') and a.indexable)
  and exists (select 1 from app.vpage_all('g843make') a where a.level = 'year' and a.path = '/cars/g843make/cee/2021' and a.indexable));
select test.ok('years of other generations stay listed', (select count(*) from app.vpage_all('g843make') a where a.level = 'year' and a.indexable) = 4);

-- the cars of a generation's page are those of every year of the run (no car here: the read runs and counts none); the language list reads
select test.eq('inventory of a run reads', (app.vpage_inventory('g843make', 'cee', 2021, null, 'car', false) ->> 'real_exact')::integer, 0);
select test.ok('the language address list reads', (select count(*) from app.vehicle_language_paths()) >= 0);
select test.ok('the year x place list leaves the older years of a run', not exists (select 1 from app.vpage_year_indexed(0, 2147483647) x where x.make_slug = 'g843make' and x.year in (2019, 2020))
  and exists (select 1 from app.vpage_year_indexed(0, 2147483647) x where x.make_slug = 'g843make' and x.year = 2021));
