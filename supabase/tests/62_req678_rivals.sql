-- 62: competitors on vehicle pages (REQ-678, migration 5970): other makes' models of the same year and EPA class,
-- five at most, never the car's own make; the targets function covers every catalog model year. Fixtures start with "rv".
select test.suite('62 rivals and targets');
insert into vehicle_catalog_makes (slug, name) values ('rvaa', 'Rvaa'), ('rvbb', 'Rvbb') on conflict do nothing;
insert into vehicle_catalog_models (make_slug, slug, name, key, vclass) values ('rvaa', 'one', 'One', 'one', 'Rv Class'), ('rvbb', 'two', 'Two', 'two', 'Rv Class'), ('rvbb', 'three', 'Three', 'three', 'Other Class')
  on conflict do nothing;
insert into vehicle_catalog_years (make_slug, model_slug, year, vclass) values ('rvaa', 'one', 2023, 'Rv Class'), ('rvbb', 'two', 2023, 'Rv Class'), ('rvbb', 'three', 2023, 'Other Class'), ('rvbb', 'two', 2022, 'Rv Class')
  on conflict do nothing;
select test.eq('rivals: the same year and class of another make, nothing else',
  (select string_agg(x->>'name', ',') from jsonb_array_elements(public.vehicle_rivals('Rvaa', 'One', 2023)) x), 'Rvbb Two');
select test.eq('rivals: the other make sees the first, not its own make', (select string_agg(x->>'name', ',') from jsonb_array_elements(public.vehicle_rivals('Rvbb', 'Two', 2023)) x), 'Rvaa One');
select test.ok('rivals: the link is built from slugs, lower case', (select bool_and(x->>'path' = lower(x->>'path')) from jsonb_array_elements(public.vehicle_rivals('Rvaa', 'One', 2023)) x));
select test.eq('rivals: an unknown car has none', public.vehicle_rivals('Nomake', 'Nomodel', 2023), '[]'::jsonb);
select test.ok('targets: every catalog model year is a candidate', jsonb_array_length(app.server_seo_data_targets(12000)) >= 4);
select test.ok('rivals: the server call is the service role''s only', not has_function_privilege('anon', 'public.vehicle_rivals(text, text, integer)', 'execute') and has_function_privilege('service_role', 'public.vehicle_rivals(text, text, integer)', 'execute'));
