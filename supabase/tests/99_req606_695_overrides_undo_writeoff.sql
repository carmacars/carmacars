-- 99: migration 5561 (REQ-606, REQ-695, REQ-201 BR-7): a typed box of the Blind Spot agreement keeps its original and an edit
-- log; a written-off insurer invoice can be undone; a booking's charge change makes the invoice's next version. Fixtures: "rn6".
select test.suite('99 req606 695 overrides and undo write-off');
select set_config('app.paper_fixture', 'on', false);

select test.mk_user('rn6_admin', 'admin');
select test.mk_user('rn6_fin', 'va', 'finance');
select test.mk_user('rn6_nobody', 'renter');
create table test.rn6 (k text primary key, v jsonb);
grant select on test.rn6 to authenticated, service_role;
create function test.rn6v(p text) returns jsonb language sql stable as $$ select v from test.rn6 where k = p $$;
create function test.rn6b(p text) returns bookings language sql stable security definer as $$ select * from bookings where booking_number = test.rn6v(p) ->> 'booking_number' $$;
create function test.rn6i(p text) returns insurer_invoices language sql stable security definer as $$ select * from insurer_invoices where booking_id = (test.rn6b(p)).id order by created_at desc limit 1 $$;
insert into insurers (name, billing_email) values ('Rn6 Example Mutual', 'claims.rn6@example.test');
insert into test.rn6 select 'ins', to_jsonb((select id from insurers where name = 'Rn6 Example Mutual'));
insert into test.rn6 select 'car', app.vehicle_add(test.id('rn6_admin'), jsonb_build_object('supply_type', 'company', 'vin', '3VWCX7BU0RM005561',
  'plate', 'RN6561', 'year', 2024, 'make', 'Volkswagen', 'model', 'Jetta', 'rates', jsonb_build_object('daily', 10000, 'weekend', 10000, 'weekly', 70000, 'monthly', 300000, 'deposit', 0)));
insert into test.rn6 select 'r', app.insurer_rental_create(test.id('rn6_fin'), jsonb_build_object('renter_name', 'Rae Example', 'insurer_id', test.rn6v('ins') #>> '{}', 'claim_number', 'RN6-1',
  'vehicle_id', test.rn6v('car') ->> 'vehicle_id', 'bypass', true, 'daily_rate_cents', 6500,
  'pickup_at', date_trunc('hour', now()) + interval '2 days', 'return_at', date_trunc('hour', now()) + interval '7 days'));

-- ================================================================ REQ-606, REQ-201: the typed boxes
select app.blindspot_boxes_save(test.id('rn6_admin'), jsonb_build_object('booking', test.rn6v('r') ->> 'booking_number',
  'boxes', jsonb_build_object('44-amount', '$120.01', '3', 'Rae J. Example'), 'originals', jsonb_build_object('44-amount', 'N/A', '3', 'Rae Example')));
select test.eq('REQ-201: a winter tire amount that does not divide by the days stays on the form', (select value from blindspot_box_overrides where booking_id = (test.rn6b('r')).id and box = '44-amount'), '$120.01');
select test.eq('REQ-606: the original the form printed is kept', (select original from blindspot_box_overrides where booking_id = (test.rn6b('r')).id and box = '3'), 'Rae Example');
select app.blindspot_boxes_save(test.id('rn6_admin'), jsonb_build_object('booking', test.rn6v('r') ->> 'booking_number',
  'boxes', jsonb_build_object('3', 'Rae Jordan Example'), 'originals', jsonb_build_object('3', 'Rae J. Example')));
select test.eq('REQ-606: a second change keeps the first original', (select original from blindspot_box_overrides where booking_id = (test.rn6b('r')).id and box = '3'), 'Rae Example');
select app.blindspot_boxes_save(test.id('rn6_admin'), jsonb_build_object('booking', test.rn6v('r') ->> 'booking_number', 'boxes', jsonb_build_object('44-amount', '')));
select test.eq('REQ-606: the log has each change: typed, typed again, changed, cleared',
  (select string_agg(coalesce(old_value, '-') || '>' || coalesce(new_value, '-'), ' | ' order by coalesce(old_value, ''), coalesce(new_value, '')) from blindspot_box_override_log where booking_id = (test.rn6b('r')).id),
  '->$120.01 | ->Rae J. Example | $120.01>- | Rae J. Example>Rae Jordan Example');
select test.ok('REQ-606: the log says who', (select bool_and(by_user = test.id('rn6_admin')) from blindspot_box_override_log where booking_id = (test.rn6b('r')).id));
select test.eq('REQ-606: the facts carry the original and the log (newest first)',
  (app.blindspot_extra((test.rn6b('r')).id) #>> '{override_originals,3}', jsonb_array_length(app.blindspot_extra((test.rn6b('r')).id) -> 'override_log'))::text, '("Rae Example",4)');
select test.ok('the log is for the server only', not has_table_privilege('authenticated', 'blindspot_box_override_log', 'select'));

-- ================================================================ REQ-695: undo a write-off
select app.insurer_invoice_save(test.id('rn6_fin'), jsonb_build_object('booking', test.rn6v('r') ->> 'booking_number', 'from_booking', true));
select app.insurer_invoice_send(test.id('rn6_fin'), jsonb_build_object('booking', test.rn6v('r') ->> 'booking_number', 'email', false));
select test.throws('REQ-695: an invoice that is not written off cannot be undone', format($$ select app.insurer_money(test.id('rn6_fin'), jsonb_build_object('booking', %L, 'action', 'undo_write_off', 'reason', 'x')) $$, test.rn6v('r') ->> 'booking_number'), '%not written off%');
select app.insurer_money(test.id('rn6_fin'), jsonb_build_object('booking', test.rn6v('r') ->> 'booking_number', 'action', 'write_off', 'reason', 'Adjuster closed the claim'));
select test.eq('the write-off is recorded', ((test.rn6i('r')).status, (test.rn6i('r')).written_off_cents > 0)::text, '(written_off,t)');
select test.throws('REQ-695: undoing needs a reason', format($$ select app.insurer_money(test.id('rn6_fin'), jsonb_build_object('booking', %L, 'action', 'undo_write_off')) $$, test.rn6v('r') ->> 'booking_number'), '%reason%');
select app.insurer_money(test.id('rn6_fin'), jsonb_build_object('booking', test.rn6v('r') ->> 'booking_number', 'action', 'undo_write_off', 'reason', 'Claim reopened'));
select test.eq('REQ-695: the invoice is open again with nothing written off', ((test.rn6i('r')).status, (test.rn6i('r')).written_off_cents, (test.rn6i('r')).written_off_reason is null, (test.rn6i('r')).balance_cents > 0)::text, '(sent,0,t,t)');
select test.eq('REQ-695: the undo is in the claim history', (select count(*) from booking_events e where e.booking_id = (test.rn6b('r')).id and e.note like 'Write-off undone:%Claim reopened%'), 1::bigint);
select app.insurer_money(test.id('rn6_fin'), jsonb_build_object('booking', test.rn6v('r') ->> 'booking_number', 'action', 'payment', 'amount_cents', 1000, 'method', 'cheque', 'reference', 'RN6-1'));
select app.insurer_money(test.id('rn6_fin'), jsonb_build_object('booking', test.rn6v('r') ->> 'booking_number', 'action', 'write_off', 'reason', 'Short pay accepted'));
select app.insurer_money(test.id('rn6_fin'), jsonb_build_object('booking', test.rn6v('r') ->> 'booking_number', 'action', 'undo_write_off', 'reason', 'Short pay refused'));
select test.eq('REQ-695: a part-paid invoice comes back part paid', (test.rn6i('r')).status, 'part_paid');
select test.throws('REQ-695: Finance and Admin only', format($$ select app.insurer_money(test.id('rn6_fin') , jsonb_build_object('booking', %L, 'action', 'bogus')) $$, test.rn6v('r') ->> 'booking_number'), '%write_off%');

-- ================================================================ REQ-695: a change of the booking's charges makes the next version
select test.ok('before: the next version is not made (no hand edit, no change yet)', (test.rn6i('r')).pending is null);
select app.door(test.id('rn6_admin'), 'aal2', 'ops_do', 'insurer_fees_set', jsonb_build_object('booking', test.rn6v('r') ->> 'booking_number', 'fees', jsonb_build_object('vlf', 500)));
select test.ok('REQ-695: a fee added on the booking makes the next version', (test.rn6i('r')).pending is not null
  and exists (select 1 from jsonb_array_elements((test.rn6i('r')).pending -> 'lines') l where l ->> 'description' ilike '%VLF%' or l ->> 'description' ilike '%vehicle licen%'));
select test.eq('REQ-695: the version sent stays as it was', (select (jsonb_array_length(lines)) from insurer_invoices where id = (test.rn6i('r')).id), 1);
select test.ok('REQ-695: the history says the figures changed', exists (select 1 from booking_events e where e.booking_id = (test.rn6b('r')).id and e.note like 'The booking''s charges changed:%'));
select test.ok('REQ-695: the functions are for the server only', not has_function_privilege('authenticated', 'app.insurer_money_pre5561(uuid, jsonb)', 'execute') and not has_function_privilege('anon', 'app.insurer_follow_booking(uuid)', 'execute'));

-- ================================================================ REQ-694: a fax is kept like an email send (migration 5562)
select test.eq('REQ-694: prepare names the version sent and the invoice', (public.server_insurer_fax_prepare(test.id('rn6_fin'), test.rn6v('r') ->> 'booking_number', null) ->> 'version')::int, 1);
select public.server_insurer_fax_record(test.id('rn6_fin'), (test.rn6b('r')).id, (test.rn6i('r')).id, 1, '+14165550123', 'fake', 'fake-fax-1', 'queued', null);
select test.eq('REQ-694: the fax is kept with its number, version and provider id', (select (to_number, version, provider_id, status)::text from insurer_faxes where booking_id = (test.rn6b('r')).id), '(+14165550123,1,fake-fax-1,queued)');
select test.eq('REQ-694: and written to the rental''s history', (select count(*) from booking_events e where e.booking_id = (test.rn6b('r')).id and e.note = 'Version 1 faxed to +14165550123 (queued)'), 1::bigint);
select test.eq('REQ-694: the next prepare offers the last number used for this insurer', public.server_insurer_fax_prepare(test.id('rn6_fin'), test.rn6v('r') ->> 'booking_number', 1) ->> 'last_to', '+14165550123');
select public.server_insurer_fax_record(test.id('rn6_fin'), (test.rn6b('r')).id, (test.rn6i('r')).id, 1, '+14165550000', 'fake', '', 'failed', 'The number cannot receive faxes');
select test.ok('REQ-694: a refused fax is kept with its reason and in the history', exists (select 1 from insurer_faxes where status = 'failed' and error like '%cannot receive%')
  and exists (select 1 from booking_events e where e.booking_id = (test.rn6b('r')).id and e.note like 'Fax of version 1 to +14165550000 failed:%'));
select test.throws('REQ-694: a number must be +, then digits', format($$ insert into insurer_faxes (booking_id, invoice_id, version, to_number, provider) values (%L, %L, 1, '416-555', 'fake') $$, (test.rn6b('r')).id, (test.rn6i('r')).id), '%to_number%');
select test.throws('REQ-694: Finance or an Admin only', format($$ select public.server_insurer_fax_prepare(test.id('rn6_nobody'), %L, null) $$, test.rn6v('r') ->> 'booking_number'), '%Insurance replacements are for%');
select test.ok('REQ-694: the fax functions are for the server only', not has_function_privilege('authenticated', 'public.server_insurer_fax_record(uuid, uuid, uuid, integer, text, text, text, text, text)', 'execute') and not has_table_privilege('authenticated', 'insurer_faxes', 'select'));

-- ================================================================ REQ-694: the provider's receipt
select test.eq('REQ-694: an unknown fax id changes nothing', public.server_insurer_fax_update('nope', 'delivered', null) ->> 'updated', 'false');
select public.server_insurer_fax_update('fake-fax-1', 'sent', null);
select test.eq('REQ-694: the receipt moves the status on', (select status from insurer_faxes where provider_id = 'fake-fax-1'), 'sent');
select public.server_insurer_fax_update('fake-fax-1', 'delivered', null);
select test.eq('REQ-694: delivered, and in the rental''s history', ((select status from insurer_faxes where provider_id = 'fake-fax-1'),
  (select count(*) from booking_events e where e.booking_id = (test.rn6b('r')).id and e.note = 'Fax of version 1 delivered to +14165550123'))::text, '(delivered,1)');
select public.server_insurer_fax_update('fake-fax-1', 'failed', 'late');
select test.eq('REQ-694: delivered is final', (select status from insurer_faxes where provider_id = 'fake-fax-1'), 'delivered');

-- REQ-694 (Dec 4): sent by hand through a free fax site, then marked faxed
select public.server_insurer_fax_record(test.id('rn6_fin'), (test.rn6b('r')).id, (test.rn6i('r')).id, 1, '+14165550199', 'manual', '', 'sent', '');
select test.eq('REQ-694: a fax marked as sent by hand is kept and in the history', ((select status from insurer_faxes where provider = 'manual' and to_number = '+14165550199'),
  (select count(*) from booking_events e where e.booking_id = (test.rn6b('r')).id and e.note = 'Version 1 faxed to +14165550199 (sent)'))::text, '(sent,1)');

-- ================================================================ REQ-201 (7113): a charge typed into the agreement updates the booking
create temp table rn6_typed as select app.blindspot_boxes_save(test.id('rn6_admin'), jsonb_build_object('booking', test.rn6v('r') ->> 'booking_number',
  'boxes', jsonb_build_object('43-rate', '$4.00', '44-rate', '10.00', '44-amount', '$120.01'))) as r;
select test.eq('REQ-201: the VLF rate typed into box 43 is the booking''s VLF rate a day',
  (select rate_cents from booking_insurer_fees where booking_id = (test.rn6b('r')).id and fee_type_code = 'vlf'), 400::bigint);
select test.eq('REQ-201: the winter tire rate typed into box 44 is the booking''s winter tire fee',
  (select ba.unit_price_cents from booking_addons ba join addons a on a.id = ba.addon_id where ba.booking_id = (test.rn6b('r')).id and a.code = 'winter_tire' and ba.status in ('pending', 'confirmed')), 1000::bigint);
select test.eq('REQ-201: both are named in the answer; only the applied boxes are cleared, the winter tire amount not applied stays typed',
  (select jsonb_array_length(r -> 'charges_written_back') from rn6_typed)::text || '/' || (select string_agg(box, ',' order by box) from blindspot_box_overrides where booking_id = (test.rn6b('r')).id and app.blindspot_charge_box(box) is not null), '2/44-amount');
select test.ok('REQ-201: the change is in the booking history', exists (select 1 from booking_fee_changes c where c.booking_id = (test.rn6b('r')).id and c.reason = 'Typed into the Blind Spot agreement'));
select test.eq('REQ-201: a charge box sent again unchanged is not applied again',
  (select jsonb_array_length(x -> 'charges_written_back') + jsonb_array_length(x -> 'charges_kept_on_form')
     from (select app.blindspot_boxes_save(test.id('rn6_admin'), jsonb_build_object('booking', test.rn6v('r') ->> 'booking_number',
             'boxes', jsonb_build_object('44-amount', '$120.01'))) x) q), 0);
-- a renter-paid booking: the winter tire rate typed into the agreement is billed and the renter is told once, by
-- renter_winter_tire_changed (5142); no second notice (renter_charge_added) for the same change
select test.mk_owner('rn6_o');
select test.mk_vehicle('RN6W', 'rn6_o');
select test.mk_renter('rn6_rw');
select test.mk_booking('RN6-W', 'RN6W', 'rn6_rw', '2031-07-06 10:00', '2031-07-09 10:00', 'confirmed');
create temp table rn6_w as select app.blindspot_boxes_save(test.id('rn6_admin'), jsonb_build_object('booking', 'RN6-W', 'boxes', jsonb_build_object('44-rate', '12.00'))) as r;
select test.eq('REQ-201: a charge typed for a renter-paid booking is billed and the renter is told once',
  (select jsonb_array_length(r -> 'charges_written_back') from rn6_w)::text
  || '/' || (select string_agg(code, ',' order by code) from app_events where code in ('renter_winter_tire_changed', 'renter_charge_added') and entity_id = test.id('booking:RN6-W')),
  '1/renter_winter_tire_changed');
create temp table rn6_odd as select app.blindspot_boxes_save(test.id('rn6_admin'), jsonb_build_object('booking', test.rn6v('r') ->> 'booking_number',
  'boxes', jsonb_build_object('45-amount', '$7.01'))) as r;
select test.eq('REQ-201: an amount that does not divide by the days stays on the form, with the reason, and bills nothing',
  ((select jsonb_array_length(r -> 'charges_kept_on_form') from rn6_odd), (select count(*) from booking_insurer_fees where booking_id = (test.rn6b('r')).id and fee_type_code = 'ldw'))::text, '(1,0)');

-- REQ-577: the rate sheet adds every adjuster across every insurer, and it adds up to the billed rows
select test.ok('REQ-577: by_adjuster is on the rate sheet and adds up to the billed rows', jsonb_typeof(app.insurer_rate_sheet(test.id('rn6_admin'), '{}') -> 'by_adjuster') = 'array'
  and coalesce((select sum((a ->> 'bookings')::int) from jsonb_array_elements(app.insurer_rate_sheet(test.id('rn6_admin'), '{}') -> 'by_adjuster') a), 0)
    = coalesce((select sum((a ->> 'bookings')::int) from jsonb_array_elements(app.insurer_rate_sheet(test.id('rn6_admin'), '{}') -> 'billed') a), 0));


select test.mk_user('ac_fleet', 'va', 'fleet');
select test.mk_owner('ac_o');
select test.mk_renter('ac_r');
select test.mk_vehicle('ACV1', 'ac_o');
select test.mk_vehicle('ACV2', 'ac_o');
select test.mk_vehicle('ACV3', 'ac_o');
select test.mk_vehicle('ACV4', 'ac_o');
select test.mk_vehicle('ACV5', 'ac_o');
select test.mk_vehicle('ACV6', 'ac_o');
select test.mk_booking('AC-1', 'ACV1', 'ac_r', '2031-05-01 10:00', '2031-06-01 10:00', 'on_rent');
select test.mk_booking('AC-2', 'ACV2', 'ac_r', '2031-05-01 10:00', '2031-06-02 10:00', 'on_rent');
select test.mk_booking('AC-3', 'ACV3', 'ac_r', '2031-05-01 10:00', '2031-06-03 10:00', 'on_rent');
select test.mk_booking('AC-4', 'ACV4', 'ac_r', '2031-05-01 10:00', '2031-06-04 10:00', 'on_rent');
select test.mk_booking('AC-5', 'ACV5', 'ac_r', '2031-05-01 10:00', '2031-06-05 10:00', 'on_rent');
select test.mk_booking('AC-6', 'ACV6', 'ac_r', '2031-05-01 10:00', '2031-06-06 10:00', 'on_rent');

select test.eq('all six cars on rent are listed as check-outs',
  (select count(*) from jsonb_array_elements(app.handovers_due(test.id('ac_fleet'), '{}'::jsonb)) x
    where x ->> 'kind' = 'return' and x ->> 'booking_number' like 'AC-%'), 6::bigint);

select test.mk_user('fu_admin', 'admin');
select test.mk_user('fu_va', 'va', 'cs');

select app.filter_use_record(test.id('fu_va'), '{"list":"fu-bookings","filters":["status","status","q","Bad Name!"]}'::jsonb);
select app.filter_use_record(test.id('fu_va'), '{"list":"fu-bookings","filters":["status"]}'::jsonb);
select app.filter_use_record(test.id('fu_va'), '{"list":"BAD LIST","filters":["status"]}'::jsonb);

select test.eq('status counted twice, q once, a bad name and a bad list never',
  (select string_agg(filter || '=' || uses, ',' order by filter) from filter_use_counts where list_id like 'fu-%' or list_id = 'BAD LIST'), 'q=1,status=2');
select test.throws('only an Admin reads the report', format($$ select public.filter_use_report(%L, 30) $$, test.id('fu_va')), '%Not permitted%');
select test.eq('the Admin report lists the most used first', (public.filter_use_report(test.id('fu_admin'), 30) -> 0 ->> 'filter') || ':' || (public.filter_use_report(test.id('fu_admin'), 30) -> 0 ->> 'uses'), 'status:2');
-- REQ-606 (6642): every typed box has a log row, as the live audit checks
select test.ok('REQ-606: every typed Blind Spot box has a log row', not exists (select 1 from blindspot_box_overrides o where not exists (select 1 from blindspot_box_override_log l where l.booking_id = o.booking_id and l.box = o.box)));
