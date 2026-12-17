-- 99: the owner's fleet lease terms (REQ-193, built in 0640 and 0710; this file adds no migration). With the terms the
-- owner gave as the Program settings defaults ($580 Regular, $200 Troubled, a 20% claim profit share, 100% of a write-off
-- under 18 months in service and 50% after), the statement pays each tier's amount and the claim and write-off credits
-- follow those shares; the agreement facts the document is generated from carry the same terms. Fixtures "f193".
select test.suite('99 REQ-193 fleet lease terms');
select test.mk_user('f193_admin', 'admin');
select test.mk_owner('f193_sup');
update owners set owner_type = 'corporation', corporation_name = 'Example Lease Holdings Inc.', signing_officer_name = 'Lee Example' where id = test.id('owner:f193_sup');
select test.mk_vehicle('F193A', 'f193_sup', 'managed', 45000, 2500, 3000, date '2025-01-01');
select test.mk_vehicle('F193B', 'f193_sup', 'managed', 45000, 2500, 3000, date '2025-01-01');
select test.mk_vehicle('F193C', 'f193_sup', 'managed', 45000, 2500, 3000, date '2025-01-01');
create function test.f193do(p_name text, p jsonb) returns jsonb language sql as $$ select app.door(test.id('f193_admin'), 'aal2', 'ops_do', p_name, p) $$;

select test.eq('the Program settings defaults are the owner''s terms',
  (select fleet_lease_default_regular_cents || '/' || fleet_lease_default_troubled_cents || '/' || fleet_lease_default_claim_profit_bps || '/'
          || fleet_lease_default_early_writeoff_bps || '/' || fleet_lease_default_writeoff_months || '/' || fleet_lease_default_later_writeoff_bps from program_settings limit 1),
  '58000/20000/2000/10000/18/5000');
select test.lives('Admin saves the supplier''s terms from those defaults', format($$select test.f193do('fleet_lease_terms_save', jsonb_build_object('owner_id', %L,
  'regular_cents', s.fleet_lease_default_regular_cents, 'troubled_cents', s.fleet_lease_default_troubled_cents, 'claim_profit_bps', s.fleet_lease_default_claim_profit_bps,
  'early_writeoff_bps', s.fleet_lease_default_early_writeoff_bps, 'writeoff_months', s.fleet_lease_default_writeoff_months, 'later_writeoff_bps', s.fleet_lease_default_later_writeoff_bps,
  'notice_days', s.fleet_lease_default_notice_days, 'from', '2025-01-01')) from program_settings s limit 1$$, test.id('owner:f193_sup')));
select test.f193do('fleet_lease_car_set', jsonb_build_object('vehicle_id', test.id('vehicle:F193A'), 'tier', 'regular', 'delivered_on', '2026-01-01', 'reason', 'Delivered'));
select test.f193do('fleet_lease_car_set', jsonb_build_object('vehicle_id', test.id('vehicle:F193B'), 'tier', 'troubled', 'delivered_on', '2026-01-01', 'reason', 'Delivered, needs work'));
select test.f193do('fleet_lease_car_set', jsonb_build_object('vehicle_id', test.id('vehicle:F193C'), 'tier', 'regular', 'delivered_on', '2025-01-01', 'reason', 'Delivered'));

-- the monthly payments (car C came in Jan 2025, so its write-off below is past 18 months)
select app.flat_credits_sync(test.id('owner:f193_sup'), date '2026-02-01');
select test.eq('a full month: $580 for a Regular car, $200 for a Troubled car',
  (select string_agg(k || '=' || amount_cents, ',' order by k) from (select case c.vehicle_id when test.id('vehicle:F193A') then 'A' when test.id('vehicle:F193B') then 'B' else 'C' end k, c.amount_cents
     from owner_credits c where c.owner_id = test.id('owner:f193_sup') and c.kind = 'flat_monthly' and c.flat_month = date '2026-02-01') x),
  'A=58000,B=20000,C=58000');
select app.build_owner_statement(test.id('owner:f193_sup'), date '2026-02-01');
select test.ok('the statement carries the lease lines', exists (select 1 from owner_statement_lines l join owner_statements s on s.id = l.owner_statement_id
               where s.owner_id = test.id('owner:f193_sup') and s.statement_month = date '2026-02-01' and l.line_type = 'flat_payment'));

-- a claim: 20% of the profit to him
insert into incidents (id, kind, vehicle_id, occurred_at) values (test.id('inc:f193a'), 'accident', test.id('vehicle:F193A'), timestamptz '2026-03-15 15:00:00+00');
insert into claims (id, incident_id, vehicle_id, owner_id, path) values (test.id('claim:f193a'), test.id('inc:f193a'), test.id('vehicle:F193A'), test.id('owner:f193_sup'), 'fleet_policy');
insert into claim_ledger_entries (claim_id, kind, amount_cents) values (test.id('claim:f193a'), 'insurer_payment', 500000), (test.id('claim:f193a'), 'repair', 300000);
select app.settle_claim(test.id('claim:f193a'), test.id('f193_admin'));
select test.eq('claim profit $2,000: 20% ($400) is his credit', (select amount_cents from owner_credits where claim_id = test.id('claim:f193a') and kind = 'claim_profit_share'), 40000::bigint);

-- write-offs: under 18 months in service 100% to him, after 18 months 50%
insert into incidents (id, kind, vehicle_id, occurred_at) values (test.id('inc:f193b'), 'accident', test.id('vehicle:F193B'), timestamptz '2026-11-20 15:00:00+00'),
  (test.id('inc:f193c'), 'accident', test.id('vehicle:F193C'), timestamptz '2026-09-20 15:00:00+00');
insert into claims (id, incident_id, vehicle_id, owner_id, path) values (test.id('claim:f193b'), test.id('inc:f193b'), test.id('vehicle:F193B'), test.id('owner:f193_sup'), 'total_loss'),
  (test.id('claim:f193c'), test.id('inc:f193c'), test.id('vehicle:F193C'), test.id('owner:f193_sup'), 'total_loss');
select app.record_total_loss_settlement(test.id('claim:f193b'), 1000000, date '2026-11-30', 0, test.id('f193_admin'));
select app.record_total_loss_settlement(test.id('claim:f193c'), 1000000, date '2026-10-10', 0, test.id('f193_admin'));
select test.eq('written off at 10 months: 100% of the payout to him', (select fleet_service_months || '/' || owner_balance_cents from claims where id = test.id('claim:f193b')), '10/1000000');
select test.eq('written off at 20 months: 50% of the payout to him', (select fleet_service_months || '/' || owner_balance_cents from claims where id = test.id('claim:f193c')), '20/500000');

-- the agreement is generated from the same terms
select test.eq('the agreement facts carry the terms',
  (select (f -> 'fleet_lease' ->> 'regular_cents') || '/' || (f -> 'fleet_lease' ->> 'troubled_cents') || '/' || (f -> 'fleet_lease' ->> 'claim_profit_bps') || '/'
          || (f -> 'fleet_lease' ->> 'early_writeoff_bps') || '/' || (f -> 'fleet_lease' ->> 'writeoff_months') || '/' || (f -> 'fleet_lease' ->> 'later_writeoff_bps')
     from (select app.owner_agreement_facts(test.id('owner:f193_sup'), test.id('f193_admin')) f) x), '58000/20000/2000/10000/18/5000');
select test.ok('a Fleet Supplier Lease Agreement waits for his signature',
  exists (select 1 from owner_agreements where owner_id = test.id('owner:f193_sup') and variant = 'fleet_lease' and status = 'draft'));
