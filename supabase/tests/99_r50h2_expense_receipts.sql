-- R50 hotfix 2 (5143): an expense logged from its receipt photos: several photos per expense, stored as receipts; the car's
-- program owner pays by default (REQ-1018, 6520: a company expense plus our own charge with the markup on a draft owner invoice;
-- the receipt never on the owner's portal, the owner never told), or CarmaCars pays; what the photo read is kept;
-- refused for the wrong person, without a photo, a tax above the amount, a date ahead, or an owner bill on a car with no
-- program owner. The vision model reads receipts within its allowance. Fixtures start with "ex5".
select test.suite('99 r50h2 expense receipts');
select test.mk_user('ex5_admin', 'admin');
select test.mk_user('ex5_fin', 'va', 'finance');
select test.mk_user('ex5_fleet', 'va', 'fleet');
select test.mk_user('ex5_cs', 'va', 'cs');
select test.mk_owner('ex5_otto');
select test.mk_vehicle('EX5A', 'ex5_otto');
create table test.ex5 (k text primary key, v jsonb);
create function test.ex5v(p text) returns jsonb language sql stable as $$ select v from test.ex5 where k = p $$;
-- the receipt keys the server builds: expenses/<this year>/<the uploader's id>/<uuid>.jpg, a new one for each tag
create function test.ex5p(n integer, who text, tag text) returns jsonb language sql stable as $$
  select jsonb_agg(jsonb_build_object('path', 'expenses/' || extract(year from app.today())::int || '/' || test.id(who) || '/' || md5('ex5' || tag || i)::uuid || '.jpg',
         'mime', 'image/jpeg', 'sha256', md5('p' || tag || i))) from generate_series(1, n) i $$;
create function test.ex5c(tag text) returns uuid language sql immutable as $$ select md5('ex5 entry ' || tag)::uuid $$;

select test.throws('who: customer service does not log expenses', format('select app.expense_log(%L, %L)', test.id('ex5_cs'), jsonb_build_object('client_entry_id', test.ex5c('t1'), 'amount_cents', 1000, 'category', 'maint_oil', 'photos', test.ex5p(1, 'ex5_cs', 't1'))), 'Admin, Finance or Fleet');
select test.throws('photos: at least one', format('select app.expense_log(%L, %L)', test.id('ex5_fleet'), jsonb_build_object('client_entry_id', test.ex5c('t2'), 'amount_cents', 1000, 'category', 'maint_oil', 'photos', '[]'::jsonb)), 'at least one photo');
select test.throws('photos: a key the server built', format('select app.expense_log(%L, %L)', test.id('ex5_fleet'), jsonb_build_object('client_entry_id', test.ex5c('t3'), 'amount_cents', 1000, 'category', 'maint_oil', 'photos', jsonb_build_array(jsonb_build_object('path', '../x.jpg')))), 'Unknown receipt file');
select test.throws('tax: never more than the amount', format('select app.expense_log(%L, %L)', test.id('ex5_fleet'), jsonb_build_object('client_entry_id', test.ex5c('t4'), 'amount_cents', 1000, 'hst_cents', 2000, 'category', 'maint_oil', 'photos', test.ex5p(1, 'ex5_fleet', 't4'))), 'tax is more');
select test.throws('date: not ahead', format('select app.expense_log(%L, %L)', test.id('ex5_fleet'), jsonb_build_object('client_entry_id', test.ex5c('t5'), 'amount_cents', 1000, 'category', 'maint_oil', 'expense_on', (app.today() + 3)::text, 'photos', test.ex5p(1, 'ex5_fleet', 't5'))), 'future');
select test.throws('owner: only a car with a program owner', format('select app.expense_log(%L, %L)', test.id('ex5_fleet'), jsonb_build_object('client_entry_id', test.ex5c('t6'), 'amount_cents', 1000, 'category', 'maint_oil', 'payer', 'owner', 'photos', test.ex5p(1, 'ex5_fleet', 't6'))), 'program owner');

-- an oil change on the owner's car, two photos: REQ-1018 (6520) the owner pays through our own charge, never the receipt
insert into test.ex5 select 'a', app.expense_log(test.id('ex5_fleet'), jsonb_build_object('client_entry_id', test.ex5c('a'), 'vehicle_id', test.id('vehicle:EX5A'), 'expense_on', app.today()::text, 'vendor', 'Quick Lube',
  'category', 'maint_oil', 'description', 'Quick Lube oil and filter change', 'amount_cents', 8500, 'hst_cents', 1105, 'photos', test.ex5p(2, 'ex5_fleet', 'a'), 'read', jsonb_build_object('model', 'test-vision', 'total', 96.05, 'confidence', 90)));
select test.eq('owner pays (1018): CarmaCars pays the vendor (a company expense on the car, not on the owner); no owner deduction',
  (select x.amount_cents || '/' || x.hst_cents || '/' || (x.vehicle_id = test.id('vehicle:EX5A')) || '/' || (x.owner_id is null) from company_expenses x where x.id = (test.ex5v('a') ->> 'company_expense_id')::uuid) || '/' ||
  (select count(*) from owner_deductions d where d.vehicle_id = test.id('vehicle:EX5A')), '8500/1105/true/true/0');
select test.eq('owner pays (1018): the owner is charged on a DRAFT Car costs invoice: 8500 + 15% = 9775, HST 13% on it; the line never names the vendor',
  (select i.status || '/' || i.kind || '/' || i.title || '/' || l.amount_cents || '/' || l.hst_cents || '/' || (l.description not ilike '%quick lube%') || '/' || (i.owner_id = test.id('owner:ex5_otto'))
     from owner_invoices i join owner_invoice_lines l on l.owner_invoice_id = i.id where i.invoice_number = test.ex5v('a') #>> '{owner_charge,invoice_number}'), 'draft/custom/Car costs/9775/1271/true/true');
select test.eq('owner pays (1018): the receipts are on no car and no owner; the owner''s portal lists none; the owner is not told',
  (select string_agg(ph.sort || ':' || (d.vehicle_id is null) || ':' || (d.owner_id is null), ' ' order by ph.sort) from expense_entry_photos ph join documents d on d.id = ph.document_id where ph.entry_id = (test.ex5v('a') ->> 'id')::uuid) || '/' ||
  (select count(*) from jsonb_array_elements(app.owner_portal_documents((select user_id from owners where id = test.id('owner:ex5_otto')))) x where x ->> 'kind' = 'receipt') || '/' ||
  (select count(*) from app_events e where e.code = 'owner_car_cost_added' and e.payload ->> 'owner_id' = test.id('owner:ex5_otto')::text), '1:true:true 2:true:true/0/0');

-- review fixes: a double tap or a retry logs the expense once; only the caller's own fresh upload, never a file filed already
select test.eq('again: the same entry id from the same person returns the expense already logged; one owner line, no email',
  (select (x ->> 'id' = test.ex5v('a') ->> 'id') || '/' || (x ->> 'replayed') from app.expense_log(test.id('ex5_fleet'), jsonb_build_object('client_entry_id', test.ex5c('a'), 'vehicle_id', test.id('vehicle:EX5A'),
     'category', 'maint_oil', 'amount_cents', 8500, 'hst_cents', 1105, 'photos', test.ex5p(2, 'ex5_fleet', 'a-again'))) x) || '/' ||
  (select count(*) from expense_entries where created_by = test.id('ex5_fleet') and client_entry_id = test.ex5c('a')) || '/' ||
  (select count(*) from vendor_invoices v where v.vehicle_id = test.id('vehicle:EX5A')) || '/' ||
  (select count(*) from app_events e where e.code = 'owner_car_cost_added' and e.payload ->> 'owner_id' = test.id('owner:ex5_otto')::text), 'true/true/1/1/0');
select test.throws('entry id: required', format('select app.expense_log(%L, %L)', test.id('ex5_fleet'), jsonb_build_object('amount_cents', 1000, 'category', 'maint_oil', 'photos', test.ex5p(1, 'ex5_fleet', 't7'))), 'no entry id');
select test.throws('photos: not another person''s upload', format('select app.expense_log(%L, %L)', test.id('ex5_fleet'), jsonb_build_object('client_entry_id', test.ex5c('t8'), 'amount_cents', 1000, 'category', 'maint_oil', 'photos', test.ex5p(1, 'ex5_fin', 't8'))), 'Unknown receipt file');
select test.throws('photos: not an old year''s key', format('select app.expense_log(%L, %L)', test.id('ex5_fleet'), jsonb_build_object('client_entry_id', test.ex5c('t9'), 'amount_cents', 1000, 'category', 'maint_oil',
  'photos', jsonb_build_array(jsonb_build_object('path', 'expenses/2019/' || test.id('ex5_fleet') || '/' || md5('t9')::uuid || '.jpg')))), 'Unknown receipt file');
select test.throws('photos: not a file already attached to another entry', format('select app.expense_log(%L, %L)', test.id('ex5_fleet'), jsonb_build_object('client_entry_id', test.ex5c('t10'), 'amount_cents', 1000, 'category', 'maint_oil', 'photos', test.ex5p(1, 'ex5_fleet', 'a'))), 'already filed');

-- the same car, CarmaCars pays: a company expense on the car; the owner does not see the receipt
insert into test.ex5 select 'b', app.expense_log(test.id('ex5_fin'), jsonb_build_object('client_entry_id', test.ex5c('b'), 'vehicle_id', test.id('vehicle:EX5A'), 'vendor', 'Car Spa', 'category', 'field_cleaning', 'payer', 'company',
  'amount_cents', 2500, 'hst_cents', 325, 'photos', test.ex5p(1, 'ex5_fin', 'b')));
select test.eq('company pays: a company expense on the car with its receipt, the owner on it, no deduction',
  (select x.category || '/' || x.amount_cents || '/' || x.hst_cents || '/' || (x.vehicle_id = test.id('vehicle:EX5A')) || '/' || (x.document_id is not null) || '/' || x.description
     from company_expenses x where x.id = (test.ex5v('b') ->> 'company_expense_id')::uuid), 'field_cleaning/2500/325/true/true/Car wash and cleaning supplies: Car Spa');
select test.eq('company pays: the owner''s documents do not list it; no notice to the owner',
  (select count(*) from jsonb_array_elements(app.owner_portal_documents((select user_id from owners where id = test.id('owner:ex5_otto')))) x where x ->> 'kind' = 'receipt')::text || '/' ||
  (select count(*) from app_events e where e.code = 'owner_car_cost_added' and e.entity_id = test.id('owner:ex5_otto')), '0/0');
-- no car, paid with a staff member's own money: owed back to them
insert into test.ex5 select 'c', app.expense_log(test.id('ex5_fleet'), jsonb_build_object('client_entry_id', test.ex5c('c'), 'category', 'field_parts', 'paid_with', 'own', 'amount_cents', 1999, 'photos', test.ex5p(1, 'ex5_fleet', 'c')));
select test.eq('own money: a company expense paid with the staff member''s own money', (select x.paid_with || '/' || (x.staff_user_id = test.id('ex5_fleet')) from company_expenses x where x.id = (test.ex5v('c') ->> 'company_expense_id')::uuid), 'own/true');

select test.eq('list: the last entries with their photos', (select jsonb_array_length(app.expense_entries_json(test.id('ex5_admin'))) >= 3 and
  (select jsonb_array_length(x -> 'photos') from jsonb_array_elements(app.expense_entries_json(test.id('ex5_admin'))) x where x ->> 'id' = test.ex5v('a') ->> 'id') = 2), true);
select test.ok('context: the owner''s car says its owner pays', (select (c ->> 'owner_pays')::boolean from jsonb_array_elements(app.expense_context(test.id('ex5_fleet')) -> 'cars') c where (c ->> 'id')::uuid = test.id('vehicle:EX5A')));
select test.eq('door: through ops_read expense_context', (select jsonb_typeof(app.door(test.id('ex5_fin'), 'aal2', 'ops_read', 'expense_context', '{}') -> 'categories')), 'array');

-- the vision model reads receipts, for the same people, counted in its allowance
-- a day of its own: no neurons or readings an earlier file left (the live share can be used up by then), the vision switch on
-- for every dated Program settings row (REQ-117: a 99_ file never needs what another leaves)
delete from provider_calls where unit = 'neurons' and created_at >= app.local_midnight(app.today());
delete from usage_readings where service = 'workers_ai';
create temp table ex5_vis as select id, ai_vision_enabled v from program_settings;
update program_settings set ai_vision_enabled = true;
select test.eq('vision: receipts are read by those who log expenses, a live vision feature', (select (app.ai_vision_gate(test.id('ex5_fleet'), 'receipt_read') ->> 'allowed') || '/' || app.ai_tier('receipt_read') || '/' || app.ai_kind('receipt_read')), 'true/live/vision');
select test.throws('vision: not for customer service', format('select app.ai_vision_gate(%L, %L)', test.id('ex5_cs'), 'receipt_read'), 'Admin, Finance or Fleet');
select app.ai_call_record(test.id('ex5_fleet'), jsonb_build_object('purpose', 'receipt_read', 'model', 'test-vision', 'ok', true, 'neurons', 120));
select test.ok('vision: a receipt read counts in the day''s allowance', (app.ai_vision_budget() ->> 'used')::bigint >= 120);
select test.ok('vision: the toll and plate purposes still pass through', (select (app.ai_vision_gate(test.id('ex5_admin'), 'toll_read') ->> 'allowed')::boolean));

select app.process_events(100000);
update program_settings p set ai_vision_enabled = x.v from ex5_vis x where x.id = p.id;

-- REQ-1018 (6520): vendor invoices we paid, sorted to the car and owner, charged with the markup on our own draft; never shown to the owner
-- REQ-117: vendor invoices another file left waiting for review keep the one review To do open; set them aside here, back at the end
create temp table ex5_vrev as select id from vendor_invoices where status = 'review';
update vendor_invoices set status = 'discarded' where id in (select id from ex5_vrev);
select test.mk_vehicle('EX5B', 'ex5_otto');
select test.mk_vehicle('EX5S', 'ex5_otto', 'managed', 45000, 2500, 3500, date '2026-09-01', true);
create function test.ex5f(tag text) returns jsonb language sql immutable as $$
  select jsonb_build_object('path', 'vendor-invoices/2026/' || md5('ex5f' || tag)::uuid || '.jpg', 'mime', 'image/jpeg', 'sha256', encode(sha256(convert_to('ex5f' || tag, 'UTF8')), 'hex')) $$;
select test.throws('vendor: customer service does not send vendor invoices', format('select app.vendor_invoice_take(%L, %L)', test.id('ex5_cs'), jsonb_build_object('amount_cents', 100)), 'Admin, Finance or Fleet');
insert into test.ex5 select 'v1', app.vendor_invoice_take(test.id('ex5_fin'), jsonb_build_object('source', 'whatsapp', 'vendor', 'Brake Shop', 'invoice_number', 'B-1', 'category', 'maint_brakes',
  'description', 'Brake Shop front pads', 'text', 'brakes ' || (select plate from vehicles where id = test.id('vehicle:EX5A')), 'amount_cents', 20000, 'hst_cents', 2600, 'file', test.ex5f('v1')));
select test.eq('vendor: a plate in the caption finds the car; filed; 20000 + 15% on the same draft as the oil change; the file on no car or owner',
  (test.ex5v('v1') ->> 'status') || '/' || (test.ex5v('v1') ->> 'matched_by') || '/' || (test.ex5v('v1') ->> 'charge_cents') || '/' || (test.ex5v('v1') ->> 'owner_invoice_number' = test.ex5v('a') #>> '{owner_charge,invoice_number}') || '/' ||
  (select count(*) from owner_invoice_lines l where l.owner_invoice_id = (test.ex5v('v1') ->> 'owner_invoice_id')::uuid) || '/' ||
  (select (d.vehicle_id is null and d.owner_id is null)::text from documents d where d.id = (test.ex5v('v1') ->> 'document_id')::uuid) || '/' ||
  (select l.description not ilike '%brake shop%' from owner_invoice_lines l join vendor_invoices v on v.owner_invoice_line_id = l.id where v.id = (test.ex5v('v1') ->> 'id')::uuid),
  'filed/text/23000/true/2/true/true');
select test.eq('vendor: the same vendor and invoice number again adds nothing', (app.vendor_invoice_take(test.id('ex5_fin'), jsonb_build_object('vendor', 'brake shop', 'invoice_number', 'b-1', 'amount_cents', 20000)) ->> 'duplicate'), 'true');
select test.eq('vendor: a government fee is charged at cost with no HST; a shareholder''s own car at cost',
  (select (x ->> 'markup_bps') || '/' || (x ->> 'charge_cents') || '/' || (x ->> 'charge_hst_cents') from app.vendor_invoice_take(test.id('ex5_fin'), jsonb_build_object('category', 'maint_registration',
     'plate', (select plate from vehicles where id = test.id('vehicle:EX5A')), 'amount_cents', 5900)) x) || ' ' ||
  (select (x ->> 'markup_bps') || '/' || (x ->> 'charge_cents') from app.vendor_invoice_take(test.id('ex5_fin'), jsonb_build_object('category', 'maint_tires',
     'vin', (select vin from vehicles where id = test.id('vehicle:EX5S')), 'amount_cents', 40000, 'hst_cents', 5200)) x), '0/5900/0 0/40000');
-- a 99_ file never depends on another's data: an invoice another file left waiting for review (99_airwallex_payouts) is set aside here
update vendor_invoices set status = 'discarded' where status = 'review';
insert into test.ex5 select 'v2', app.vendor_invoice_take(test.id('ex5_fleet'), jsonb_build_object('car', 'the grey van', 'amount_cents', 1000, 'category', 'field_towing'));
select test.eq('vendor: no single car: it waits for review with one To do', (test.ex5v('v2') ->> 'status') || '/' ||
  (select count(*) from tasks t where t.dedupe_key = 'vendor_invoice_review' and t.status in ('open', 'in_progress', 'waiting')), 'review/1');
-- each write is its own statement: a check in the same statement reads the rows as they were before it
insert into test.ex5 select 's2', app.door(test.id('ex5_fin'), 'aal2', 'ops_do', 'vendor_invoice_sort',
  jsonb_build_object('id', test.ex5v('v2') ->> 'id', 'vehicle_id', test.id('vehicle:EX5B'), 'markup_bps', 2000));
select test.eq('vendor: sorted through the door to a car with a 20% markup; the To do closes',
  (test.ex5v('s2') ->> 'status') || '/' || (test.ex5v('s2') ->> 'charge_cents') || '/' ||
  (select count(*) from tasks t where t.dedupe_key = 'vendor_invoice_review' and t.status in ('open', 'in_progress', 'waiting')), 'filed/1200/0');
insert into test.ex5 select 'm2', app.vendor_invoice_sort(test.id('ex5_fin'), jsonb_build_object('id', test.ex5v('v2') ->> 'id', 'vehicle_id', test.id('vehicle:EX5A')));
select test.eq('vendor: moved to another car while the draft is open: its line leaves the old draft',
  (test.ex5v('m2') ->> 'vehicle_id' = test.id('vehicle:EX5A')::text) || '/' || (test.ex5v('m2') ->> 'owner_invoice_number' = test.ex5v('v1') ->> 'owner_invoice_number') || '/' ||
  (select count(*) from owner_invoices i where i.vehicle_id = test.id('vehicle:EX5B') and i.status = 'draft'), 'true/true/0');
select app.owner_invoice_issue(test.id('ex5_admin'), jsonb_build_object('id', test.ex5v('v1') ->> 'owner_invoice_id', 'quiet', true));
select test.throws('vendor: once the owner was invoiced it is not moved', format('select app.vendor_invoice_sort(%L, %L)', test.id('ex5_fin'),
  jsonb_build_object('id', test.ex5v('v1') ->> 'id', 'vehicle_id', test.id('vehicle:EX5B'))), 'already invoiced');
insert into test.ex5 select 'v3', app.vendor_invoice_take(test.id('ex5_fin'), jsonb_build_object('plate', (select plate from vehicles where id = test.id('vehicle:EX5A')), 'amount_cents', 3000, 'category', 'maint_oil'));
select test.eq('vendor: after the issue a new draft opens for the next cost', (test.ex5v('v3') ->> 'owner_invoice_status') || '/' || (test.ex5v('v3') ->> 'owner_invoice_id' <> test.ex5v('v1') ->> 'owner_invoice_id'), 'draft/true');
select test.eq('vendor: the owner''s portal lists no vendor file', (select count(*) from jsonb_array_elements(app.owner_portal_documents((select user_id from owners where id = test.id('owner:ex5_otto')))) x
  where (x ->> 'id')::uuid in (select document_id from vendor_invoices where document_id is not null)), 0::bigint);

-- the connector: preview then confirm, an expense already logged sorted to its owner
create temp table ex5_ps as select id, api_access_enabled e, api_calls_per_minute n from program_settings;
update program_settings set api_access_enabled = true, api_calls_per_minute = 600 where id is not null;
select app.api_key_create(test.id('ex5_admin'), test.id('ex5_admin'), 'the co-owner', array['admin:read', 'admin:write'], encode(sha256(convert_to('cc_live_ex5_key', 'UTF8')), 'hex'), 'cc_live_ex5_');
insert into company_expenses (id, expense_on, category, description, amount_cents, hst_cents, vehicle_id, paid_with, created_by)
values (test.id('ex5_ce'), date '2026-12-01', 'maint_tires', 'Tire repair', 10000, 1300, test.id('vehicle:EX5B'), 'company', test.id('ex5_admin'));
create function test.ex5k(p_tool text, a jsonb) returns jsonb language sql as $$ select app.api_call(encode(sha256(convert_to('cc_live_ex5_key', 'UTF8')), 'hex'), p_tool, a, 'test') $$;
select test.eq('connector: a submit needs a file or an expense', (test.ex5k('submit_vendor_invoice', jsonb_build_object('amount_cents', 100)) ->> 'ok'), 'false');
insert into test.ex5 select 'k1', test.ex5k('submit_vendor_invoice', jsonb_build_object('expense_id', test.id('ex5_ce'), 'markup_pct', 10));
select test.eq('connector: the preview says the car, the owner charge on a draft, and changes nothing', (test.ex5v('k1') #>> '{result,preview}') || '/' || (test.ex5v('k1') #>> '{result,will_do}' like '%DRAFT%') || '/' ||
  (test.ex5v('k1') #>> '{result,charge,charge_cents}') || '/' || (select count(*) from vendor_invoices where company_expense_id = test.id('ex5_ce')), 'true/true/11000/0');
insert into test.ex5 select 'k2', test.ex5k('submit_vendor_invoice', jsonb_build_object('expense_id', test.id('ex5_ce'), 'markup_pct', 10, 'confirm', true, 'preview_id', test.ex5v('k1') #>> '{result,preview_id}'));
insert into test.ex5 select 'k3', test.ex5k('submit_vendor_invoice', jsonb_build_object('expense_id', test.id('ex5_ce'), 'markup_pct', 10, 'confirm', true, 'preview_id', test.ex5v('k1') #>> '{result,preview_id}'));
select test.eq('connector: confirmed, the expense is sorted to its owner once',
  (test.ex5v('k2') #>> '{result,result,status}') || '/' || (select count(*) from vendor_invoices where company_expense_id = test.id('ex5_ce')) || '/' || (test.ex5v('k3') ->> 'ok'), 'filed/1/false');
select test.ok('connector: list_vendor_invoices reads the filed ones', jsonb_array_length(test.ex5k('list_vendor_invoices', jsonb_build_object('status', 'filed')) #> '{result,items}') >= 4);
select test.ok('vendor: the functions are for the server only', not has_function_privilege('authenticated', 'app.vendor_invoice_take(uuid, jsonb, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.server_whatsapp_vendor_invoice(jsonb)', 'execute') and not has_function_privilege('authenticated', 'public.server_api_vendor_invoice_record(text, uuid, text, text, text, text)', 'execute'));
-- ================================================================ REQ-1340 (7555): supplier quotes compared by product
create function test.sqs(p_name text, p jsonb, who text default 'ex5_admin') returns jsonb language sql as $$ select app.door(test.id(who), 'aal2', 'admin_do', p_name, p) $$;
create function test.sqb(p_title text) returns jsonb language sql as $$
  select x from jsonb_array_elements(app.door(test.id('ex5_admin'), 'aal2', 'admin_read', 'supplier_quotes', '{}') -> 'items') x where x ->> 'title' = p_title $$;
create function test.sqq(p_title text, p_supplier text) returns jsonb language sql as $$ select q from jsonb_array_elements(test.sqb(p_title) -> 'quotes') q where q ->> 'supplier' = p_supplier limit 1 $$;
select test.throws('quotes: Finance does not see them', format($q$select app.door(%L, 'aal2', 'admin_read', 'supplier_quotes', '{}')$q$, test.id('ex5_fin')), '');
select test.throws('quotes: Finance does not add one', format($q$select app.supplier_quote_save(%L, '{"item": "x1", "supplier": "x2"}')$q$, test.id('ex5_fin')), 'Only an Admin');
select test.ok('quotes: the tables and functions are for the server only', not has_table_privilege('anon', 'public.supplier_quotes', 'select') and not has_table_privilege('authenticated', 'public.suppliers', 'select')
  and not has_function_privilege('authenticated', 'app.supplier_quote_save(uuid, jsonb, text)', 'execute'));
insert into test.ex5 select 'q_item', test.sqs('sourcing_item_save', '{"title": "Ex5 frames", "requested": true, "quantity": 500}');
select test.sqs('sourcing_item_save', '{"title": "Ex5 aaa closed", "requested": true, "closed": true}');
select test.eq('quotes: a product we asked for with no quote is a gap; a closed one is not', (test.sqb('Ex5 frames') ->> 'needs_quote') || '/' || (test.sqb('Ex5 aaa closed') ->> 'needs_quote'), 'true/false');
select test.eq('quotes: the gaps are listed first', (app.supplier_quotes_board(test.id('ex5_admin')) #>> '{items,0,needs_quote}'), 'true');
select test.throws('quotes: no price and not asked is no quote', $q$select test.sqs('supplier_quote_save', '{"item": "Ex5 frames", "supplier": "Ex5 Alpha"}')$q$, 'Give the unit price');
select test.throws('quotes: the currency is never assumed', $q$select test.sqs('supplier_quote_save', '{"item": "Ex5 frames", "supplier": "Ex5 Alpha", "unit_price": 1.25}')$q$, 'Choose the currency');
-- asked and waiting: still a gap, each missing field said as it is
select test.sqs('supplier_quote_save', '{"item": "Ex5 frames", "supplier": "Ex5 Alpha", "platform": "alibaba", "asked": ["unit_price", "moq"], "alipay": "no_answer"}');
select test.eq('quotes: waiting on a price is still a gap; missing is "no answer" when asked, else "not asked"',
  (test.sqb('Ex5 frames') ->> 'needs_quote') || '/' || (test.sqq('Ex5 frames', 'Ex5 Alpha') #>> '{gaps,moq}') || '/' || (test.sqq('Ex5 frames', 'Ex5 Alpha') #>> '{gaps,lead_time}') || '/' ||
  (test.sqq('Ex5 frames', 'Ex5 Alpha') ->> 'alipay') || '/' || (test.sqq('Ex5 frames', 'Ex5 Alpha') ->> 'credit_card'), 'true/no answer/not asked/no_answer/not_asked');
select test.sqs('supplier_quote_save', '{"item": "ex5 FRAMES", "supplier": "ex5 alpha", "unit_price": 1.255, "currency": "usd", "price_terms": "exw", "moq": 500, "quoted_on": "2026-12-01"}');
select test.eq('quotes: the price fills the row that waited, kept as quoted, unverified and not the best yet',
  jsonb_array_length(test.sqb('Ex5 frames') -> 'quotes') || '/' || (test.sqb('Ex5 frames') ->> 'needs_quote') || '/' || (select concat_ws('/', q ->> 'unit_price', q ->> 'currency', q ->> 'verified', q ->> 'best') from test.sqq('Ex5 frames', 'Ex5 Alpha') q), '1/false/1.255/USD/false/false');
select test.throws('quotes: the same quote twice is refused', $q$select test.sqs('supplier_quote_save', '{"item": "Ex5 frames", "supplier": "Ex5 Alpha", "unit_price": 1.255, "currency": "USD", "price_terms": "exw", "moq": 500}')$q$, 'already recorded');
select test.sqs('supplier_quote_save', '{"item": "Ex5 frames", "supplier": "Ex5 Beta", "unit_price": 1.1, "currency": "USD", "price_terms": "exw"}');
select test.sqs('supplier_quote_save', '{"item": "Ex5 frames", "supplier": "Ex5 Gamma", "unit_price": 0.9, "currency": "USD", "price_terms": "fob"}');
select test.sqs('supplier_quote_save', '{"item": "Ex5 frames", "supplier": "Ex5 Delta", "unit_price": 8, "currency": "CNY", "price_terms": "exw"}');
select test.throws('quotes: a price that changed since it was shown is not confirmed', $q$select test.sqs('supplier_quote_confirm', test.sqq('Ex5 frames', 'Ex5 Alpha') || '{"unit_price": 1.2}')$q$, 'price changed');
select test.sqs('supplier_quote_confirm', test.sqq('Ex5 frames', x)) from unnest(array['Ex5 Alpha', 'Ex5 Gamma', 'Ex5 Delta']) x;
select test.eq('quotes: best is the lowest confirmed EXW price in each currency: not an unverified one, not FOB, no conversion',
  (select string_agg(q ->> 'supplier', ',' order by q ->> 'supplier') from jsonb_array_elements(test.sqb('Ex5 frames') -> 'quotes') q where (q ->> 'best')::boolean), 'Ex5 Alpha,Ex5 Delta');
select test.sqs('supplier_quote_confirm', test.sqq('Ex5 frames', 'Ex5 Beta'));
select test.eq('quotes: a lower one confirmed takes the mark', (test.sqq('Ex5 frames', 'Ex5 Alpha') ->> 'best') || '/' || (test.sqq('Ex5 frames', 'Ex5 Beta') ->> 'best'), 'false/true');
select test.sqs('supplier_quote_save', '{"item": "Ex5 frames", "supplier": "Ex5 Eta", "unit_price": 0.5, "currency": "USD", "price_terms": "exw", "moq": 5000}');
select test.sqs('supplier_quote_confirm', test.sqq('Ex5 frames', 'Ex5 Eta'));
select test.eq('quotes: a lower price whose MOQ is above the 500 we want is not the lowest quote', (test.sqq('Ex5 frames', 'Ex5 Eta') ->> 'best') || '/' || (test.sqq('Ex5 frames', 'Ex5 Beta') ->> 'best'), 'false/true');
select test.sqs('sourcing_item_save', '{"title": "Ex5 frames", "quantity": null}'::jsonb || jsonb_build_object('id', test.sqb('Ex5 frames') ->> 'id'));
select test.eq('quotes: with no quantity set, no MOQ is left out', test.sqq('Ex5 frames', 'Ex5 Eta') ->> 'best', 'true');
select test.sqs('sourcing_item_save', '{"title": "Ex5 frames", "quantity": 500}'::jsonb || jsonb_build_object('id', test.sqb('Ex5 frames') ->> 'id'));
select test.sqs('supplier_quote_save', jsonb_build_object('id', test.sqq('Ex5 frames', 'Ex5 Beta') ->> 'id', 'notes', 'n', 'alipay', 'yes'));
select test.eq('quotes: a note keeps the confirmation, the payment answer is on the supplier', (test.sqq('Ex5 frames', 'Ex5 Beta') ->> 'verified') || '/' || (select alipay from suppliers where name = 'Ex5 Beta'), 'true/yes');
select test.sqs('supplier_quote_save', jsonb_build_object('id', test.sqq('Ex5 frames', 'Ex5 Beta') ->> 'id', 'unit_price', 1.05));
select test.eq('quotes: a changed price is unverified again', test.sqq('Ex5 frames', 'Ex5 Beta') ->> 'verified', 'false');
select test.sqs('supplier_quote_discard', jsonb_build_object('id', test.sqq('Ex5 frames', 'Ex5 Beta') ->> 'id', 'reason', 'sent twice'));
select test.ok('quotes: set aside, it leaves the comparison', test.sqq('Ex5 frames', 'Ex5 Beta') is null);
select test.throws('quotes: a file key the server did not build for this person', format($q$select test.sqs('supplier_quote_save', '{"item": "Ex5 frames", "supplier": "Ex5 Beta", "unit_price": 2, "currency": "USD", "file": {"path": "quotes/2026/%s/%s.pdf", "mime": "application/pdf"}}')$q$, test.id('ex5_fin'), test.id('ex5_fin')), 'Unknown quote file');
-- the connector: a preview that adds nothing, then the quote of a product nobody asked for, unverified and apart
insert into test.ex5 select 'q1', test.ex5k('save_supplier_quote', '{"item": "Ex5 mats", "supplier": "Ex5 Epsilon", "platform": "made_in_china", "unit_price": 3.5, "currency": "USD", "price_terms": "exw", "credit_card": "no"}');
select test.eq('quotes connector: the preview shows the new product and supplier and adds nothing',
  concat_ws('/', test.ex5v('q1') #>> '{result,preview}', test.ex5v('q1') #>> '{result,would_return,new_item}', test.ex5v('q1') #>> '{result,would_return,new_supplier}', (select count(*) from sourcing_items where title = 'Ex5 mats')), 'true/true/true/0');
insert into test.ex5 select 'q2', test.ex5k('save_supplier_quote', '{"item": "Ex5 mats", "supplier": "Ex5 Epsilon", "platform": "made_in_china", "unit_price": 3.5, "currency": "USD", "price_terms": "exw", "credit_card": "no", "confirm": true}'::jsonb
  || jsonb_build_object('preview_id', test.ex5v('q1') #>> '{result,preview_id}'));
select test.eq('quotes connector: confirmed, it is recorded as unverified on a product nobody asked for',
  (test.ex5v('q2') #>> '{result,done}') || '/' || (select concat_ws('/', i ->> 'requested', i ->> 'needs_quote', i #>> '{quotes,0,source}', i #>> '{quotes,0,verified}', i #>> '{quotes,0,credit_card}') from test.sqb('Ex5 mats') i), 'true/false/false/connector/false/no');
select test.eq('quotes connector: products and suppliers are previewed too', (test.ex5k('save_sourcing_item', '{"title": "Ex5 lamp", "requested": true}') #>> '{result,would_return,title}') || '/' ||
  (test.ex5k('save_supplier', '{"name": "Ex5 Epsilon", "platform": "made_in_china", "alipay": "yes"}') #>> '{result,will_change,alipay,after}'), 'Ex5 lamp/yes');
select test.ok('quotes connector: the list reads the same comparison', exists (select 1 from jsonb_array_elements(test.ex5k('list_supplier_quotes', '{}') #> '{result,items}') x where x ->> 'title' = 'Ex5 mats'));
select test.sqs('supplier_quote_save', '{"item": "Ex5 lamp two", "supplier": "ex5 epsilon", "platform": "made_in_china", "unit_price": 4, "currency": "USD", "alipay": "not_asked", "credit_card": "not_asked"}');
select test.eq('quotes: a supplier named again keeps the payment answer on file; "not asked" never wipes it', (select credit_card from suppliers where name = 'Ex5 Epsilon'), 'no');
-- an email on file becomes a quote's source; a customer's email is never offered
insert into inbound_emails (id, message_id, from_address, subject, body, received_at, renter_id) values
  (test.id('ex5_mail'), 'ex5-mail-1', 'sales@ex5-epsilon.test', 'Quotation', 'EXW USD 2.10 per piece, MOQ 100', now(), null),
  (test.id('ex5_mail2'), 'ex5-mail-2', 'renter@ex5.example.test', 'Quotation', 'the MOQ of my rental', now(), test.mk_renter('ex5_rita'));
select test.eq('quotes: the emails that read like a quote, no customer''s', (select string_agg(x ->> 'id', ',') from jsonb_array_elements(app.supplier_quote_emails(test.id('ex5_admin'))) x
  where x ->> 'id' in (test.id('ex5_mail')::text, test.id('ex5_mail2')::text)), test.id('ex5_mail')::text);
select test.sqs('supplier_quote_save', jsonb_build_object('_source', 'email', 'item', 'Ex5 mats', 'supplier', 'Ex5 Zeta', 'unit_price', 2.1, 'currency', 'USD', 'inbound_email_id', test.id('ex5_mail')));
select test.eq('quotes: the email is linked to its quote', (test.sqq('Ex5 mats', 'Ex5 Zeta') ->> 'source') || '/' || (app.supplier_quote_emails(test.id('ex5_admin'), jsonb_build_object('id', test.id('ex5_mail'))) #>> '{0,quotes}'), 'email/1');

update program_settings p set api_access_enabled = s.e, api_calls_per_minute = s.n from ex5_ps s where p.id = s.id;
update vendor_invoices set status = 'review' where id in (select id from ex5_vrev);
select app.vendor_invoice_task_sync();

-- REQ-1552 (8034): a ticket or camera notice sent to tickets@ or photographed at the return is kept once, read once and
-- confirmed only by the checks of every other read. Fixtures start with "nt4".
create temp table nt4_ps as select id, ticket_intake_enabled e, ticket_intake_senders s from program_settings;
select test.mk_user('nt4_fleet', 'va', 'fleet');
select test.mk_owner('nt4_olive');
select test.mk_vehicle('NT4A', 'nt4_olive');
select test.mk_vehicle('NT4B', 'nt4_olive');
select test.mk_renter('nt4_rana');
select test.mk_booking('NT4-1', 'NT4A', 'nt4_rana', to_char(now() - interval '3 days', 'YYYY-MM-DD HH24:MI'), to_char(now() + interval '1 day', 'YYYY-MM-DD HH24:MI'), 'on_rent');
create function test.nt4f(n int) returns jsonb language sql immutable as $$
  select jsonb_build_array(jsonb_build_object('path', 'tolls/2026/00000000-0000-4000-8000-' || lpad(n::text, 12, '0') || '.jpg', 'mime', 'image/jpeg', 'sha256', lpad(n::text, 64, '4'))) $$;
create function test.nt4(p_from text, n int) returns text language sql as $$
  select concat_ws('/', r ->> 'ok', r ->> 'reason', r ->> 'added') from public.server_ticket_intake_add(jsonb_build_object('source', 'email', 'from', p_from, 'files', test.nt4f(n))) r $$;
create function test.nt4r(n int) returns text language sql as $$
  select concat_ws('/', r ->> 'ok', r ->> 'reason', r ->> 'added') from public.server_ticket_intake_add(jsonb_build_object('source', 'return', 'token', (select return_link_token from bookings where id = test.id('booking:NT4-1')), 'files', test.nt4f(n))) r $$;
-- the job's two steps for the one file that waits, with what a model would have read
create function test.nt4s(p_notice text, p_plate text, p_at text default '10:00') returns text language sql as $$
  select r ->> 'result' from public.server_ticket_intake_save((public.server_ticket_intake_next() ->> 'id')::uuid, jsonb_build_object('method', 'vision', 'authority', 'City of Nt4', 'kind', 'parking', 'problems', '[]'::jsonb,
    'lines', jsonb_build_array(jsonb_build_object('kind', 'parking', 'notice_number', p_notice, 'plate', p_plate, 'occurred_at', to_char((now() - interval '1 day') at time zone 'America/Toronto', 'YYYY-MM-DD') || 'T' || p_at || ':00', 'amount_cents', 4500, 'confidence', 90)))) r $$;
create function test.nt4p(p text) returns text language sql stable as $$ select plate from vehicles where id = test.id('vehicle:' || p) $$;
update users set email = 'nt4.fleet@staff.example.test' where id = test.id('nt4_fleet');

select test.eq('tickets: off as shipped, with nobody listed, and nothing of anybody is kept',
  (select bool_or(e) || '/' || count(s) from nt4_ps) || '/' || test.nt4('nt4.fleet@staff.example.test', 1) || '/' || test.nt4r(2) || '/' || (select count(*) from ticket_intake), 'false/0/false/off/false/off/0');
select test.eq('tickets: off, the return page has no ticket line', public.server_return_claim_read((select return_link_token from bookings where id = test.id('booking:NT4-1'))) ->> 'ticket_line', 'false');
select test.throws('tickets: a public mailbox domain is never a listed sender', $$update program_settings set ticket_intake_senders = 'a@scan.example.test, @gmail.com' where true$$, 'violates check');
update program_settings set ticket_intake_enabled = true, ticket_intake_senders = 'notices@city.example.test, @scan.example.test' where true;
select test.eq('tickets: a stranger, a near miss of a listed domain and a former staff member are not taken',
  test.nt4('stranger@example.test', 1) || ' ' || test.nt4('x@notscan.example.test', 1) || ' ' || test.nt4('x@scan.example.test.evil.test', 1) || ' ' || (select count(*) from ticket_intake), 'false/unknown_sender false/unknown_sender false/unknown_sender 0');
select test.eq('tickets: staff, a listed address and a listed domain (its bounce host too) are taken',
  test.nt4('NT4.Fleet@staff.example.test', 1) || ' ' || test.nt4('notices@city.example.test', 2) || ' ' || test.nt4('b-1@mail.scan.example.test', 3), 'true/1 true/1 true/1');
select test.eq('tickets: the same file again makes nothing', test.nt4('notices@city.example.test', 1) || ' ' || (select count(*) from documents where sha256 = lpad('1', 64, '4')), 'true/0 1');
select test.eq('tickets: the job is due', public.server_jobs_due() ->> 'notices', 'true');
select test.eq('tickets: one notice photographed twice is one read; a plate that is not ours is read and waits',
  test.nt4s('NT4-77 01', test.nt4p('NT4A')) || ' ' || test.nt4s('nt4-7701', test.nt4p('NT4A')) || ' ' || test.nt4s('NT4-7702', 'ZZNT4X'), 'read duplicate read');
select test.ok('tickets: nothing waits for the job', public.server_ticket_intake_next() is null);
-- the renter's photo at the return: their car, then the ticket of another car of ours
select test.eq('tickets: the return page has the line, and its photos are taken', (public.server_return_claim_read((select return_link_token from bookings where id = test.id('booking:NT4-1'))) ->> 'ticket_line') || ' ' || test.nt4r(4) || ' ' || test.nt4r(5), 'true true/1 true/1');
select test.eq('tickets: both are read', test.nt4s('NT4-7703', test.nt4p('NT4A'), '11:30') || ' ' || test.nt4s('NT4-7704', test.nt4p('NT4B')), 'read read');
update toll_notice_reads set created_at = now() - interval '1 hour' where id in (select read_id from ticket_intake);
select app.toll_reads_auto_confirm(now());
select test.eq('tickets: the automatic confirm takes our plates; a foreign plate and another car''s ticket stay with Finance, each with its To do',
  (select string_agg(l.notice_number || ':' || r.status || ':' || (select count(*) from toll_tickets t where t.id = l.toll_ticket_id) || ':' || (select count(*) from tasks k where k.dedupe_key = 'toll_read_review:' || r.id and k.status in ('open', 'in_progress', 'waiting')), ' ' order by l.notice_number)
     from ticket_intake i join toll_notice_reads r on r.id = i.read_id join toll_notice_read_lines l on l.read_id = r.id),
  'NT4-77 01:confirmed:1:0 NT4-7702:in_review:0:1 NT4-7703:confirmed:1:0 NT4-7704:in_review:0:1');
select test.eq('tickets: a new scan of a notice that is logged makes no second ticket',
  test.nt4('notices@city.example.test', 6) || ' ' || test.nt4s('NT4-7703', test.nt4p('NT4A'), '11:30') || ' ' || (select count(*) from toll_tickets where notice_number = 'NT4-7703'), 'true/1 duplicate 1');
-- what the automatic confirm never decides (8034): each is read, waits, and bills nobody
create function test.nt4w(p_over jsonb, p_line jsonb) returns text language plpgsql as $$
declare i jsonb := public.server_ticket_intake_next(); begin
  perform public.server_ticket_intake_save((i ->> 'id')::uuid, jsonb_build_object('method', 'vision', 'authority', 'City of Nt4', 'kind', 'parking', 'problems', '[]'::jsonb, 'agreed', true) || p_over || jsonb_build_object('lines', jsonb_build_array(
    jsonb_build_object('kind', coalesce(p_over ->> 'kind', 'parking'), 'plate', test.nt4p('NT4A'), 'occurred_at', to_char((now() - interval '1 day') at time zone 'America/Toronto', 'YYYY-MM-DD') || 'T16:00:00', 'amount_cents', 4500, 'confidence', 90) || p_line)));
  return (select r.problems[1] || ':' || x.agreed from ticket_intake x join toll_notice_reads r on r.id = x.read_id where x.id = (i ->> 'id')::uuid); end $$;
select test.eq('tickets: a renter''s photo of a notice from before their pickup', test.nt4r(7) || ' ' || test.nt4w('{}', jsonb_build_object('notice_number', 'NT4-7710', 'occurred_at', to_char(now() - interval '9 days', 'YYYY-MM-DD') || 'T10:00:00')),
  'true/1 The notice is not of this rental: another car, or a time before the pickup or after the return:true');
select test.eq('tickets: a reminder of a notice we have, with a late fee and the issuer written another way', test.nt4('notices@city.example.test', 8) || ' ' || test.nt4w('{"authority": "Nt4"}', '{"notice_number": "nt4 7703", "amount_cents": 6000}'), 'true/1 It looks like a notice we already have:true');
select test.eq('tickets: a 407 bill by email waits for a person and is not the newest statement to pay', test.nt4('notices@city.example.test', 9) || ' '
  || test.nt4w('{"kind": "toll_invoice", "authority": "407 ETR", "method": "pdf_text", "statement_date": "2045-01-01", "statement_number": "NT4-S"}', '{"amount_cents": 4501}') || ' ' || coalesce((app.bill_pay_newest()).statement_number = 'NT4-S', false),
  'true/1 A 407 bill that came this way is confirmed by a person:true false');
update toll_notice_reads set status = 'confirmed' where statement_number = 'NT4-S';
select test.eq('tickets: nor once it is confirmed (a file whose trips are all logged confirms at once)', coalesce((app.bill_pay_newest()).statement_number = 'NT4-S', false), false);
select test.nt4('notices@city.example.test', 10);
update ticket_intake set tries = 4, next_at = now() where sha256 = lpad('10', 64, '4');
select test.ok('tickets: one that cannot be saved is not tried a fifth time', public.server_ticket_intake_next() is null);
select test.eq('tickets: it goes to a person', (select count(*) from tasks where task_type = 'ticket_intake_stuck') || ' ' || (select next_at = 'infinity' from ticket_intake where sha256 = lpad('10', 64, '4')), '1 true');
insert into ticket_intake (source, sha256) select 'email', md5('nt4' || g) || md5(g::text) from generate_series(1, 40) g;
select test.eq('tickets: more than 40 files in a day are not taken', test.nt4('notices@city.example.test', 11) || ' ' || test.nt4('notices@city.example.test', 12), 'false/too_many false/too_many');
select test.eq('tickets: Finance is told once', (select count(*) from tasks where task_type = 'ticket_intake_full'), 1::bigint);
delete from ticket_intake where document_id is null;
update program_settings p set ticket_intake_enabled = x.e, ticket_intake_senders = x.s from nt4_ps x where x.id = p.id;
