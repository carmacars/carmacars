-- REQ-572: the other names of a place. Fixtures use the slug prefix "pan".
select test.suite('99 place alternative names');
insert into place_regions (code, name, country, is_enabled, sort_order) values ('ZZ-PAN', 'Pan Ontario', 'CA', true, 999) on conflict (code) do update set is_enabled = true;
insert into places (kind, flags, lat, lng, src_id, slug, name, country, is_active, region_id) values
  (5, 0, 43.6, -79.5, 990000001, 'pan-etobicoke-on', 'Etobicoke', 'CA', true, (select id from place_regions where code = 'ZZ-PAN'));
select test.eq('apply: a place gets its other names', public.server_places_alt_names_apply('[{"src_id": 990000001, "names": ["Etobicoke Township", "Étobicoke"]}]'::jsonb), 1);
select test.eq('apply: the same names again change nothing', public.server_places_alt_names_apply('[{"src_id": 990000001, "names": ["Etobicoke Township", "Étobicoke"]}]'::jsonb), 0);
select test.eq('apply: an unknown source id changes nothing', public.server_places_alt_names_apply('[{"src_id": 990000002, "names": ["X"]}]'::jsonb), 0);
select test.eq('apply: an empty call is fine', public.server_places_alt_names_apply(null), 0);
select test.eq('the names of a place page', public.place_alt_names('pan-etobicoke-on'), array['Etobicoke Township', 'Étobicoke']);
select test.eq('a place with no pages has none', public.place_alt_names('pan-nowhere'), '{}'::text[]);
select test.ok('the search index lists the place', public.place_alt_name_index() @> '[{"slug": "pan-etobicoke-on"}]'::jsonb);
select test.eq('the workflow function is not open to the public', has_function_privilege('anon', 'public.server_places_alt_names_apply(jsonb)', 'execute'), false);
