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
