-- 99: REQ-741 (migration 5730): Airwallex takes the cards. The website reads the payment at Airwallex (mocked here as its
-- answer, "verified"); the database labels an int_ payment as Airwallex, links one taken in Airwallex (a payment link or
-- the dashboard) to its booking exactly as a Stripe one, raises a To do for one no booking knows (REQ-580), records
-- refunds and disputes from the webhook, imports a settlement into payout reconciliation, and the connector checks its
-- arguments. Fixtures start with "xa"; every address is example.test.
select test.suite('99 req741 airwallex');
select test.mk_user('xa_admin', 'admin');
select test.mk_user('xa_fin', 'va', 'finance');
select test.mk_user('xa_cs', 'va', 'cs');
select test.mk_owner('xa_o');
select test.mk_vehicle('XAA', 'xa_o');
select test.mk_vehicle('XAB', 'xa_o');
select test.mk_vehicle('XAC', 'xa_o');
select test.mk_renter('xa_r');
select test.mk_booking('XA-1', 'XAA', 'xa_r', '2026-12-05 10:00', '2026-12-08 10:00', 'confirmed', 30000);
select test.mk_line('XA-1', 'rental_charge', 20000, false);
select test.mk_booking('XA-2', 'XAB', 'xa_r', '2026-12-05 10:00', '2026-12-08 10:00', 'confirmed', 30000);
select test.mk_line('XA-2', 'rental_charge', 20000, false);
select test.mk_booking('XA-3', 'XAC', 'xa_r', '2026-12-05 10:00', '2026-12-08 10:00', 'confirmed', 30000);
select test.mk_line('XA-3', 'rental_charge', 20000, false);
create function test.xa_v(p_id text, p_cents bigint, p_status text default 'succeeded') returns jsonb language sql immutable as $$
  select jsonb_build_object('intent_id', 'int_' || p_id, 'charge_id', 'att_' || p_id, 'status', p_status, 'amount_cents', p_cents, 'capturable_cents', 0,
                            'currency', 'cad', 'last4', '4242', 'brand', 'visa', 'fingerprint', 'airwallex:fp' || p_id) $$;

-- ================================================================ 1. the switch
select test.eq('Airwallex is the card processor in force',
  (select card_provider from program_settings where effective_from <= now() order by effective_from desc limit 1), 'airwallex');
-- 5730 keeps stripe and helcim as names a dated history row may hold (the migration moves only the row in force and later ones)
select test.ok('stripe and helcim stay valid names for history rows',
  (select pg_get_constraintdef(oid) from pg_constraint where conname = 'program_settings_card_provider_check') ~ 'stripe.*helcim|helcim.*stripe');
select test.throws('another processor name is refused', $$update program_settings set card_provider = 'square'$$, 'check');

-- ================================================================ 2. a payment link paid in Airwallex, linked to its booking
select test.eq('the plan takes an Airwallex id',
  public.server_stripe_untied_plan(test.id('booking:XA-1'), 22600, 'cad', 'int_xapay0001', 'att_xapay0001') ->> 'as', 'rental');
select test.lives('linked by the connector path', $$select public.server_stripe_link_untied(test.id('xa_admin'), test.id('booking:XA-1'), test.xa_v('xapay0001', 22600))$$);
select test.eq('recorded as an Airwallex card payment',
  (select p.method || '/' || p.card_last4 || '/' || p.amount_cents || '/' || x.processor || '/' || coalesce(p.provider, '-')
     from payments p join payment_processor_details x on x.payment_id = p.id
    where p.booking_id = test.id('booking:XA-1') and x.processor_payment_id = 'int_xapay0001' limit 1), 'card/4242/22600/airwallex/airwallex');
select test.ok('the note says Airwallex',
  exists (select 1 from manual_payments m join payments p on p.id = m.payment_id where p.booking_id = test.id('booking:XA-1') and m.note like 'Card taken in Airwallex%'));
select test.eq('nothing open on XA-1', app.booking_part_open(test.id('booking:XA-1'), 'balance'), 0::bigint);
select test.throws('the same payment on another booking is refused', $$select public.server_stripe_link_untied(test.id('xa_admin'), test.id('booking:XA-2'), test.xa_v('xapay0001', 22600))$$, 'already');
select test.eq('server_airwallex_known says where', (public.server_airwallex_known(array['int_xapay0001', 'int_nobody001']) -> 'int_xapay0001') ->> 'booking_number', 'XA-1');
select test.eq('and leaves out what it does not know', public.server_airwallex_known(array['int_nobody001']), '{}'::jsonb);

-- ================================================================ 3. Link a payment on the booking page (Admin), and Record card payment
select test.lives('an Admin links an Airwallex payment as the rental', $$select app.link_stripe_payment(test.id('xa_admin'), jsonb_build_object('booking', 'XA-2', 'as', 'rental', 'verified', test.xa_v('xapay0002', 22600)))$$);
select test.eq('XA-2 paid, labelled Airwallex', app.booking_part_open(test.id('booking:XA-2'), 'balance') || '/' ||
  (select x.processor from payment_processor_details x where x.processor_payment_id = 'int_xapay0002' limit 1), '0/airwallex');
select test.throws('a wrong id shape is still refused', $$select app.link_stripe_payment(test.id('xa_admin'), jsonb_build_object('booking', 'XA-3', 'as', 'rental',
  'verified', test.xa_v('xapay0003', 22600) || '{"intent_id": "xyz_1234567"}'))$$, 'no payment for this id');
-- REQ-1088 (7534): a payment first raised as "on no booking" closes its To do once it is recorded
select public.server_airwallex_untied('{"intent_id": "int_xapay0003", "amount_cents": 22600}'::jsonb);
select test.lives('Record card payment takes an Airwallex id', $$select app.record_card_payment(test.id('xa_admin'), jsonb_build_object('booking', 'XA-3', 'covers', 'both',
  'amount_cents', 22600, 'last4', '4242', 'brand', 'visa', 'source', 'dashboard', 'stripe_id', 'int_xapay0003', 'verified', test.xa_v('xapay0003', 22600)))$$);
select test.throws('and refuses it twice', $$select app.record_card_payment(test.id('xa_admin'), jsonb_build_object('booking', 'XA-3', 'covers', 'deposit',
  'amount_cents', 100000, 'last4', '4242', 'brand', 'visa', 'source', 'dashboard', 'stripe_id', 'int_xapay0003', 'verified', test.xa_v('xapay0003', 100000)))$$, 'already');
select test.eq('REQ-1088: its "on no booking" To do closed by itself once recorded',
  (select t.status::text from tasks t where t.dedupe_key = 'airwallex_untied:int_xapay0003'), 'done');

-- ================================================================ 4. a payment no booking knows (REQ-580)
select test.ok('a To do for Finance', (public.server_airwallex_untied('{"intent_id": "int_xaloose01", "amount_cents": 41298, "card": "Apple Pay visa 1234"}'::jsonb) ->> 'task') is not null);
select test.eq('once per payment',
  (select count(*) from tasks t where t.task_type = 'airwallex_untied' and t.title like '%$412.98%'), 1::bigint);
select test.lives('raised again: no second To do', $$select public.server_airwallex_untied('{"intent_id": "int_xaloose01", "amount_cents": 41298}'::jsonb)$$);
select test.eq('still one', (select count(*) from tasks t where t.task_type = 'airwallex_untied' and t.title like '%$412.98%'), 1::bigint);
select test.eq('a recorded payment raises nothing', public.server_airwallex_untied('{"intent_id": "int_xapay0001", "amount_cents": 22600}'::jsonb) ->> 'already_recorded', 'true');

-- ================================================================ 5. refunds and disputes from the webhook
select test.eq('a refund made in Airwallex is recorded on the booking',
  public.server_airwallex_refund_event('{"refund_id": "rfd_xa0001", "intent_id": "int_xapay0001", "amount_cents": 5000, "status": "succeeded"}'::jsonb) ->> 'recorded', 'true');
select test.eq('as a refund of 50 dollars, labelled Airwallex, with a To do',
  (select p.kind || '/' || p.amount_cents || '/' || x.processor from payments p join payment_processor_details x on x.payment_id = p.id where x.processor_refund_id = 'rfd_xa0001')
  || '/' || (select count(*) from tasks t where t.task_type = 'airwallex_refund_outside' and t.booking_id = test.id('booking:XA-1')), 'refund/5000/airwallex/1');
select test.eq('the same event again changes nothing',
  public.server_airwallex_refund_event('{"refund_id": "rfd_xa0001", "intent_id": "int_xapay0001", "amount_cents": 5000, "status": "succeeded"}'::jsonb) ->> 'unchanged', 'true');
select test.eq('a refund of a payment that is not ours is ignored',
  public.server_airwallex_refund_event('{"refund_id": "rfd_xa0002", "intent_id": "int_nobody001", "amount_cents": 5000}'::jsonb) ->> 'ignored', 'no payment of ours');
select test.eq('a dispute is recorded',
  public.server_airwallex_dispute_event('{"dispute_id": "dsp_xa0001", "intent_id": "int_xapay0002", "amount_cents": 22600, "reason": "fraudulent", "status": "open", "evidence_due_at": "2026-12-20T00:00:00Z"}'::jsonb) ->> 'recorded', 'true');
select test.eq('with To dos for the Admin and Finance',
  (select count(*) from tasks t where t.task_type in ('airwallex_dispute', 'airwallex_dispute_finance') and t.booking_id = test.id('booking:XA-2')), 2::bigint);
select test.lives('then won', $$select public.server_airwallex_dispute_event('{"dispute_id": "dsp_xa0001", "intent_id": "int_xapay0002", "status": "won"}'::jsonb)$$);
select test.eq('the dispute is won and resolved', (select d.status || '/' || (d.resolved_at is not null) from disputes d where d.processor_dispute_ref = 'dsp_xa0001'), 'won/true');
select test.lives('a late event arrives out of order', $$select public.server_airwallex_dispute_event('{"dispute_id": "dsp_xa0001", "intent_id": "int_xapay0002", "status": "evidence_submitted"}'::jsonb)$$);
select test.eq('the decision stays', (select d.status from disputes d where d.processor_dispute_ref = 'dsp_xa0001'), 'won');

-- ================================================================ 6. payouts
select test.throws('customer service may not import payouts', $$select public.server_airwallex_payout_record(test.id('xa_cs'), '{"ref": "stl_xa1", "paid_on": "2026-12-05", "amount_cents": 1000, "items": []}'::jsonb)$$, 'Finance or an Admin');
select test.eq('Finance imports a settlement: the payment is matched',
  (select (r ->> 'ref') || '/' || (r ->> 'amount_cents') from public.server_airwallex_payout_record(test.id('xa_fin'),
     jsonb_build_object('ref', 'stl_xa1', 'paid_on', '2026-12-05', 'amount_cents', 22000, 'items', jsonb_build_array(
       jsonb_build_object('ref', 't1', 'payment_ref', 'int_xapay0001', 'kind', 'charge', 'amount_cents', 22600, 'fee_cents', 600, 'occurred_at', '2026-12-04T10:00:00Z')))) r),
  'stl_xa1/22000');
select test.eq('kept as an Airwallex payout', (select processor from payout_reconciliations where processor_payout_ref = 'stl_xa1'), 'airwallex');

-- ================================================================ 7. the connector
select app.api_key_create(test.id('xa_admin'), test.id('xa_admin'), 'xa key', array['admin:read', 'admin:write'], encode(sha256('xa-key-r5730'::bytea), 'hex'), 'cc_live_xa_');
create function test.xa_call(p_tool text, p_args jsonb) returns jsonb language sql as $$ select app.api_call(encode(sha256('xa-key-r5730'::bytea), 'hex'), p_tool, p_args) $$;
select test.eq('a bad key is refused', app.api_call(repeat('0', 64), 'airwallex_account', '{}'::jsonb) ->> 'status', '401');
select test.eq('airwallex_account hands over to the website', test.xa_call('airwallex_account', '{}'::jsonb) #>> '{result,run}', 'airwallex_account');
select test.eq('find: the last 24 hours by default', test.xa_call('airwallex_find_payments', '{}'::jsonb) #>> '{result,run}', 'airwallex_find');
select test.eq('find: more than 90 days is refused', test.xa_call('airwallex_find_payments', '{"hours": 3000}'::jsonb) ->> 'error', 'hours: from 1 to 2160 (90 days)');
select test.eq('record: an id that is not Airwallex is refused', test.xa_call('airwallex_record_paid', '{"booking": "XA-3", "payment_intent": "pi_123456789"}'::jsonb) ->> 'status', '400');
select test.eq('record: one already recorded is refused', test.xa_call('airwallex_record_paid', '{"booking": "XA-2", "payment_intent": "int_xapay0001"}'::jsonb) ->> 'error',
  'Airwallex payment int_xapay0001 is already recorded');
select test.eq('record: a new one is previewed first', test.xa_call('airwallex_record_paid', '{"booking": "XA-3", "payment_intent": "int_xanew0001"}'::jsonb) #>> '{result,run}', 'airwallex_record_preview');
select test.eq('link: previewed first', test.xa_call('airwallex_payment_link', '{"booking": "XA-3", "amount_cents": 10000}'::jsonb) #>> '{result,run}', 'airwallex_link_preview');
select test.eq('link: an amount over 50,000 dollars is refused', test.xa_call('airwallex_payment_link', '{"booking": "XA-3", "amount_cents": 6000000}'::jsonb) ->> 'status', '400');
select test.eq('payouts: previewed first', test.xa_call('airwallex_import_payouts', '{}'::jsonb) #>> '{result,run}', 'airwallex_payouts_preview');
-- REQ-811 (7313): dispute evidence to Airwallex, previewed, an Admin only, the pack built and the dispute open
select test.eq('dispute submit: a booking with no pack is refused', test.xa_call('airwallex_dispute_submit', '{"booking": "XA-3"}'::jsonb) ->> 'error', 'Booking XA-3 has no dispute pack: prepare it first');
select test.lives('a second dispute on XA-2', $$select public.server_airwallex_dispute_event('{"dispute_id": "dsp_xa0002", "intent_id": "int_xapay0002", "amount_cents": 22600, "reason": "fraudulent", "status": "open"}'::jsonb)$$);
insert into dispute_packs (booking_id, dispute_id, status) values (test.id('booking:XA-2'), (select id from disputes where processor_dispute_ref = 'dsp_xa0002'), 'queued');
select test.eq('dispute submit: a pack not built yet is refused', test.xa_call('airwallex_dispute_submit', '{"booking": "XA-2"}'::jsonb) ->> 'error', 'The pack is not built yet: wait a minute');
select test.throws('dispute submit: customer service may not', $$select public.server_dispute_airwallex_target(test.id('xa_cs'), 'XA-2')$$, 'An Admin sends dispute evidence');
select test.ok('dispute submit: only the server records it', not has_function_privilege('authenticated', 'public.server_dispute_airwallex_sent(uuid, uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.server_dispute_airwallex_target(uuid, text)', 'execute'));
-- REQ-1486 (7981): the Finance agent sends it, with a complete file only
select test.mk_user('xa_agent', 'admin'), test.mk_user('xa_agent2', 'admin');
update agent_roles set user_id = null where role in ('finance', 'sales');
update agent_roles set user_id = test.id('xa_agent'), enabled = true where role = 'finance';
update agent_roles set user_id = test.id('xa_agent2'), enabled = true where role = 'sales';
select app.api_key_create(test.id('xa_admin'), test.id('xa_agent'), 'xa agent', array['admin:read', 'admin:write'], encode(sha256('xa-agent'::bytea), 'hex'), 'cc_live_xb_');
select app.api_key_create(test.id('xa_admin'), test.id('xa_agent2'), 'xa agent 2', array['admin:read', 'admin:write'], encode(sha256('xa-agent2'::bytea), 'hex'), 'cc_live_xc_');
select public.server_dispute_pack_built(k.id, '{"path": "disputes/xa2.pdf", "sha256": "0000000000000000000000000000000000000000000000000000000000000000", "size": 10}'::jsonb) from dispute_packs k where k.booking_id = test.id('booking:XA-2') and k.dispute_id = (select id from disputes where processor_dispute_ref = 'dsp_xa0002');
select test.eq('REQ-1486: the built file of an Airwallex dispute is a To do for Finance', (select t.queue || ':' || t.title from tasks t where t.task_type = 'dispute_pack_ready' and t.booking_id = test.id('booking:XA-2') order by t.created_at desc limit 1), 'finance:Card dispute: check the evidence pack and send it to Airwallex');
select test.ok('REQ-1486: an incomplete file is not sent by the agent, and it hears what is missing', (app.api_call(encode(sha256('xa-agent'::bytea), 'hex'), 'airwallex_dispute_submit', '{"booking": "XA-2"}') ->> 'error') like 'The file of XA-2 is not complete: the renter''s licence, front, the renter''s licence, back, the renter''s selfie, the signed rental agreement.%');
set session_replication_role = replica;
insert into documents (id, kind, title, storage_bucket, storage_path, booking_id) values (test.id('xa_doc'), 'rental_agreement', 'Signed agreement XA-2', 'documents', 'x/xa2', test.id('booking:XA-2'));
insert into verification_uploads (booking_id, kind, document_id, driver_id) select test.id('booking:XA-2'), k, test.id('xa_doc'), test.id('xa_drv2') from unnest(array['licence_front', 'licence_back', 'selfie']) k;
insert into booking_drivers (booking_id, driver_id, role, full_name) values (test.id('booking:XA-2'), test.id('xa_drv2'), 'additional', 'Second Driver'), (test.id('booking:XA-2'), test.id('xa_drv1'), 'renter', 'The Renter');
select test.throws('REQ-1486: the second driver''s licence and selfie are not the renter''s', $$select app.dispute_airwallex_target(test.id('xa_agent'), 'XA-2')$$, 'not complete: the renter''s licence, front, the renter''s licence, back, the renter''s selfie');
insert into verification_uploads (booking_id, kind, document_id, driver_id, status) select test.id('booking:XA-2'), k, test.id('xa_doc'), test.id('xa_drv1'), case when k like '%pickup' then 'at_pickup' else 'submitted' end from unnest(array['licence_front', 'licence_back_pickup', 'selfie']) k;
set session_replication_role = origin;
select test.eq('REQ-1486: a complete file: the Finance agent gets the preview, another agent is refused', (app.api_call(encode(sha256('xa-agent'::bytea), 'hex'), 'airwallex_dispute_submit', '{"booking": "XA-2"}') #>> '{result,run}') || ':' ||
  (app.api_call(encode(sha256('xa-agent2'::bytea), 'hex'), 'airwallex_dispute_submit', '{"booking": "XA-2"}') ->> 'error'), 'airwallex_dispute_preview:Only the Finance agent sends dispute evidence');
select test.eq('REQ-1486: the guard lets Finance through and nobody else', coalesce(app.agent_guard(encode(sha256('xa-agent'::bytea), 'hex'), 'airwallex_dispute_submit', true), 'yes') || ':' || coalesce(app.agent_guard(encode(sha256('xa-agent2'::bytea), 'hex'), 'airwallex_dispute_submit', true), 'yes'),
  'yes:This tool is not allowed for an agent: a person does it in Admin.');
select test.throws('REQ-1486: no other agent, whatever the way in', $$select app.dispute_airwallex_target(test.id('xa_agent2'), 'XA-2')$$, 'Only the Finance agent');
update disputes set evidence_due_at = now() - interval '1 hour' where processor_dispute_ref = 'dsp_xa0002';
select test.throws('REQ-1486: not after the deadline', $$select app.dispute_airwallex_target(test.id('xa_agent'), 'XA-2')$$, 'deadline of this dispute has passed');
update disputes set evidence_due_at = now() + interval '5 days' where processor_dispute_ref = 'dsp_xa0002';
select test.eq('REQ-1486: only the renter''s three images go with it', (select string_agg(x ->> 'kind', ',' order by x ->> 'kind') from jsonb_array_elements(app.dispute_airwallex_target(test.id('xa_agent'), 'XA-2') -> 'renter_files') x), 'licence_back,licence_front,selfie');
create function test.xa_pack() returns uuid language sql as $$ select (app.dispute_airwallex_target(test.id('xa_agent'), 'XA-2') ->> 'pack_id')::uuid $$;
create temp table xa_p as select test.xa_pack() as first;
select test.lives('REQ-1486: the first one to send it may', $$select public.server_dispute_airwallex_claim((select first from xa_p))$$);
select test.throws('REQ-1486: a second one at the same time may not', $$select public.server_dispute_airwallex_claim((select first from xa_p))$$, 'is being sent now');
select public.server_dispute_airwallex_sent(test.id('xa_agent'), (select first from xa_p), '{"dispute": "dsp_xa0002", "files": 3, "status": "CHALLENGED"}');
update disputes set evidence_claimed_at = null where processor_dispute_ref = 'dsp_xa0002';
select test.throws('REQ-1486: sent once, the way out is closed', $$select public.server_dispute_airwallex_claim((select first from xa_p))$$, 'was sent');
-- the card company asks again: a fresh pack is built and may be sent, the old one never
select public.server_airwallex_dispute_event(jsonb_build_object('dispute_id', 'dsp_xa0002', 'intent_id', 'int_xapay0002', 'status', 'open', 'evidence_due_at', now() + interval '9 days'));
create temp table xa_p2 as select k.id from dispute_packs k join disputes d on d.id = k.dispute_id where d.processor_dispute_ref = 'dsp_xa0002' and k.status <> 'submitted' and k.created_at >= d.reopened_at and k.document_id is null order by k.created_at desc limit 1;
select public.server_dispute_pack_built((select id from xa_p2), '{"path": "disputes/xa2b.pdf", "sha256": "0000000000000000000000000000000000000000000000000000000000000000", "size": 10}');
select test.eq('REQ-1486: asked again by the card company: the new pack may be sent', (select (test.xa_pack() = id)::text from xa_p2), 'true');
select test.lives('REQ-1486: and its way out is open', $$select public.server_dispute_airwallex_claim((select id from xa_p2))$$);
update disputes set evidence_submitted_at = now() where processor_dispute_ref = 'dsp_xa0002';
select test.throws('REQ-1486: one answer per dispute, also with a newer pack', $$select app.dispute_airwallex_target(test.id('xa_agent'), 'XA-2')$$, 'takes one answer');
select test.eq('the Stripe tools still answer (history)', test.xa_call('stripe_find_payments', '{}'::jsonb) #>> '{result,run}', 'stripe_find');

-- ================================================================ 8. the pairing sweep (REQ-580)
select test.eq('the first run is due and reads from Nov 1 2026',
  (select (d ->> 'due') || '/' || ((d ->> 'since')::timestamptz = '2026-11-01 00:00 America/Toronto'::timestamptz) from public.server_airwallex_sweep_due() d), 'true/true');
select test.lives('a failed run is saved', $$select public.server_airwallex_sweep_save('{"ok": false, "since": "2026-11-01T04:00:00Z", "until": "2026-12-04T20:00:00Z", "error": "401"}'::jsonb)$$);
select test.eq('and tried again after an hour, from the same start', (select (d ->> 'due') || '/' || ((d ->> 'since')::timestamptz = '2026-11-01 00:00 America/Toronto'::timestamptz) from public.server_airwallex_sweep_due() d), 'false/true');
update airwallex_sweeps set ran_at = now() - interval '61 minutes';
select test.eq('an hour later it is due again', public.server_airwallex_sweep_due() ->> 'due', 'true');
select test.lives('a good run is saved', $$select public.server_airwallex_sweep_save('{"ok": true, "since": "2026-11-01T04:00:00Z", "until": "2026-12-04T20:00:00Z", "checked": 3, "recorded": 1, "flagged": 2}'::jsonb)$$);
select test.eq('not due for 6 hours; the next reads from 3 days before its end',
  (select (d ->> 'due') || '/' || ((d ->> 'since')::timestamptz = '2026-12-01T20:00:00Z'::timestamptz) from public.server_airwallex_sweep_due() d), 'false/true');
select test.ok('only the server reads the runs', not has_table_privilege('authenticated', 'airwallex_sweeps', 'select')
  and not has_function_privilege('authenticated', 'public.server_airwallex_sweep_save(jsonb)', 'execute'));

-- ================================================================ REQ-812 (6130): the booking facts sent with each intent
select test.eq('risk data: a car rental with the booking number, the driver and the dates; only the server reads it',
  (select (r #>> '{order,type}') || '/' || (r #>> '{order,products,0,code}') || '/' || (r ? 'additional_info')::text
     from (select public.server_airwallex_risk((select id from bookings where booking_number = 'XA-1')) r) x)
  || '/' || has_function_privilege('authenticated', 'public.server_airwallex_risk(uuid)', 'execute')::text,
  'car_rental/XA-1/true/false');
select test.eq('risk data: no booking, nothing sent', public.server_airwallex_risk(gen_random_uuid()), null::jsonb);

-- REQ-1028 (6549): the leftovers of the retired card processors are gone; past payments stay in payments
select test.ok('no Stripe list, Helcim store or retired card setting is left',
  to_regclass('public.stripe_unlinked') is null and to_regclass('public.stripe_unlinked_checks') is null
  and to_regclass('public.helcim_intents') is null and to_regclass('public.helcim_calls') is null
  and not exists (select 1 from information_schema.columns where table_name = 'program_settings' and column_name in ('stripe_moto_enabled', 'uptime_stripe_alert_minutes'))
  and not exists (select 1 from uptime_checks where key = 'stripe')
  and not (app.server_jobs_due() ? 'stripe_unlinked'));
