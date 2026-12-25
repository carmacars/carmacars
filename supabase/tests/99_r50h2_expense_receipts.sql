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
update program_settings p set api_access_enabled = s.e, api_calls_per_minute = s.n from ex5_ps s where p.id = s.id;
update vendor_invoices set status = 'review' where id in (select id from ex5_vrev);
select app.vendor_invoice_task_sync();
