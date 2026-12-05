-- 62: car page costs and value (REQ-678, migration 5971): recorded maintenance costs by make and model (median, count, latest
-- date), rims by their text, Admin-entered prices with source and date, the Canadian Black Book value of our cars; nothing
-- where there is no row; only an Admin edits. Fixtures start with "rcx".
select test.suite('62 car page costs and value');
select test.mk_user('rcx_admin', 'admin');
select test.mk_user('rcx_cs', 'va', 'cs');
select test.mk_owner('rcx_owner');
select test.mk_vehicle('rcx1', 'rcx_owner');
update vehicles set make = 'Cfmake', model = 'Cfmodel', year = 2023, black_book_value_cents = 3000000 where id = test.id('vehicle:rcx1');
select test.eq('facts: no rows, no figures', public.vehicle_cost_facts('Cfmake', 'Cfmodel', 2023) -> 'costs', '[]'::jsonb);
insert into company_expenses (expense_on, category, description, amount_cents, hst_cents, vehicle_id, created_by) values
  (date '2026-10-01', 'maint_oil', 'Oil and filter', 10000, 1300, test.id('vehicle:rcx1'), test.id('rcx_admin')),
  (date '2026-11-01', 'maint_oil', 'Oil and filter', 14000, 1820, test.id('vehicle:rcx1'), test.id('rcx_admin')),
  (date '2026-11-02', 'maint_oil', 'Oil and filter', 18000, 2340, test.id('vehicle:rcx1'), test.id('rcx_admin')),
  (date '2026-11-05', 'maint_tires', 'Four winter tires', 80000, 10400, test.id('vehicle:rcx1'), test.id('rcx_admin')),
  (date '2026-11-06', 'maint_tires', 'Bent wheel rim replaced', 25000, 3250, test.id('vehicle:rcx1'), test.id('rcx_admin')),
  (date '2026-11-07', 'maint_tire_service', 'Wheel alignment', 9000, 1170, test.id('vehicle:rcx1'), test.id('rcx_admin'));
select test.eq('facts: oil is the median of three, with the count and the latest date',
  (select x->>'amount_cents' || '/' || (x->>'n') || '/' || (x->>'dated_on') from jsonb_array_elements(public.vehicle_cost_facts('Cfmake', 'Cfmodel', 2023) -> 'costs') x where x->>'kind' = 'oil'), '14000/3/2026-11-02');
select test.eq('facts: tires are the tire job, not the rim', (select x->>'amount_cents' from jsonb_array_elements(public.vehicle_cost_facts('cfmake', 'CFMODEL', 2023) -> 'costs') x where x->>'kind' = 'tires'), '80000');
select test.eq('facts: a rim job counts as rims; an alignment counts as nothing', (select string_agg(x->>'kind' || ':' || (x->>'amount_cents'), ',' order by x->>'kind') from jsonb_array_elements(public.vehicle_cost_facts('Cfmake', 'Cfmodel', 2023) -> 'costs') x), 'oil:14000,rims:25000,tires:80000');
select test.eq('facts: the value is our Black Book average', public.vehicle_cost_facts('Cfmake', 'Cfmodel', 2023) #>> '{value,black_book_cents}', '3000000');
select test.eq('facts: a model year with no car has no value', public.vehicle_cost_facts('Cfmake', 'Cfmodel', 2019) -> 'value', 'null'::jsonb);
select app.door(test.id('rcx_admin'), '', 'admin_do', 'seo_cost_save', '{"kind": "oil", "make": "Cfmake", "model": "Cfmodel", "year_from": 2020, "year_to": 2024, "label": "Synthetic oil change", "amount": "119.99", "source_name": "Example Shop list price", "source_url": "https://example.test/oil", "dated_on": "2026-12-01"}');
select test.eq('entered: an Admin entry shows with its source and date', (select x->>'amount_cents' || '/' || (x->>'source_name') || '/' || (x->>'dated_on') from jsonb_array_elements(public.vehicle_cost_facts('Cfmake', 'Cfmodel', 2023) -> 'costs') x where x->>'basis' = 'entered'), '11999/Example Shop list price/2026-12-01');
select test.eq('entered: outside its model years it is not shown', (select count(*)::int from jsonb_array_elements(public.vehicle_cost_facts('Cfmake', 'Cfmodel', 2018) -> 'costs') x where x->>'basis' = 'entered'), 0);
select test.eq('entered: the Admin list holds it', jsonb_array_length(app.door(test.id('rcx_admin'), '', 'admin_read', 'seo_costs', '{}')), 1);
select test.throws('entered: customer service cannot save', $$select app.door(test.id('rcx_cs'), '', 'ops_do', 'seo_cost_save', '{"kind": "oil"}')$$, '');
select test.throws('entered: a source must be https', $$select app.seo_cost_save(test.id('rcx_admin'), '{"kind": "oil", "make": "A", "model": "B", "label": "Oil change", "amount": "10", "source_name": "Shop", "source_url": "http://x.test", "dated_on": "2026-12-01"}')$$, 'source_url');
select test.ok('entered: only the service role reads the facts', not has_function_privilege('anon', 'public.vehicle_cost_facts(text, text, integer)', 'execute') and has_function_privilege('service_role', 'public.vehicle_cost_facts(text, text, integer)', 'execute'));
-- 5972: what we paid
select app.door(test.id('rcx_admin'), '', 'admin_do', 'vehicle_purchase_set', jsonb_build_object('vehicle_id', test.id('vehicle:rcx1'), 'purchase_price_cents', 4000000, 'purchased_on', '2025-03-01'));
select test.eq('purchase: the average and the Black Book of the same cars', (public.vehicle_cost_facts('Cfmake', 'Cfmodel', 2023) #>> '{value,purchase_cents}') || '/' || (public.vehicle_cost_facts('Cfmake', 'Cfmodel', 2023) #>> '{value,black_book_of_bought_cents}'), '4000000/3000000');
select test.throws('purchase: customer service cannot set it', format($$select app.door(%L, '', 'ops_do', 'vehicle_purchase_set', '{}')$$, test.id('rcx_cs')), '');
select test.throws('purchase: zero is refused', format($$select app.vehicle_purchase_set(%L, jsonb_build_object('vehicle_id', %L, 'purchase_price_cents', 0))$$, test.id('rcx_admin'), test.id('vehicle:rcx1')), 'more than zero');
-- 5973: the new spec fields are accepted, with a source
insert into vehicle_specs (make, model, year, field, value, source, source_url, fetched_at) values ('Cfmake', 'Cfmodel', 2023, 'generation', 'Cfmake Cfmodel (X1)', 'wikidata', 'https://www.wikidata.org/wiki/Q1', now());
select test.eq('specs: a generation is stored', (select count(*)::int from vehicle_specs where make = 'Cfmake' and field = 'generation'), 1);
select test.throws('specs: an unknown field is still refused', $$insert into vehicle_specs (make, model, year, field, value, source, source_url, fetched_at) values ('Cfmake', 'Cfmodel', 2023, 'invented', 'x', 'oem', 'https://example.test', now())$$, 'vehicle_specs_field_check');
-- 5974: an Admin enters a figure with its source
select app.door(test.id('rcx_admin'), '', 'admin_do', 'vehicle_spec_save', '{"make": "Cfmake", "model": "Cfmodel", "year": 2023, "field": "oil_grade", "value": "0W-20", "source": "oem", "source_url": "https://example.test/manual"}');
select app.door(test.id('rcx_admin'), '', 'admin_do', 'vehicle_spec_save', '{"make": "Cfmake", "model": "Cfmodel", "year": 2023, "field": "oil_grade", "value": "0W-16", "source": "oem", "source_url": "https://example.test/manual2"}');
select test.eq('spec entry: one row per figure, the later entry replaces the earlier', (select string_agg(value || '@' || source_url, ',') from vehicle_specs where make = 'Cfmake' and field = 'oil_grade'), '0W-16@https://example.test/manual2');
select test.eq('spec entry: the Admin list holds it', (select count(*)::int from jsonb_array_elements(app.door(test.id('rcx_admin'), '', 'admin_read', 'vehicle_specs_entered', '{}')) x where x->>'field' = 'oil_grade'), 1);
select test.throws('spec entry: a source page is required', $$select app.vehicle_spec_save(test.id('rcx_admin'), '{"make": "A", "model": "B", "year": 2023, "field": "oil_grade", "value": "0W-20", "source_url": "http://x"}')$$, 'https');
select test.throws('spec entry: a number is a number', $$select app.vehicle_spec_save(test.id('rcx_admin'), '{"make": "A", "model": "B", "year": 2023, "field": "zero_60_mph", "value": "fast", "source_url": "https://x.test"}')$$, 'number');
select test.throws('spec entry: only these four figures', $$select app.vehicle_spec_save(test.id('rcx_admin'), '{"make": "A", "model": "B", "year": 2023, "field": "hp", "value": "1", "source_url": "https://x.test"}')$$, 'cannot be entered');
select test.throws('spec entry: not customer service', $$select app.door(test.id('rcx_cs'), '', 'ops_do', 'vehicle_spec_save', '{}')$$, '');
