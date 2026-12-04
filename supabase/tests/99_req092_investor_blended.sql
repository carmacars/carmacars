-- 99: investor blended payments (5844, REQ-092). The schedule (12 equal payments, interest on the balance, the last
-- clears it), the switch (Admin only, before any Return), no monthly Return on a blended investment, and each investor
-- reads only their own schedule. Computed and shown only: nothing pays. Fixtures start with "b092_"; no real names.
select test.suite('99 Investor blended payments (5844)');

select test.mk_user('b092_admin', 'admin');
select test.mk_user('b092_inv', 'renter');
select test.mk_user('b092_inv2', 'renter');
select test.mk_user('b092_fin', 'va', 'finance');
insert into investors (id, user_id, legal_name, investor_type, status, email) values
  (test.id('b092:i1'), test.id('b092_inv'), 'B092 Investor', 'individual', 'active', 'b092_inv@example.test'),
  (test.id('b092:i2'), test.id('b092_inv2'), 'B092 Other', 'individual', 'active', 'b092_inv2@example.test');
insert into documents (id, kind, storage_bucket, storage_path) values (test.id('b092:dc'), 'other', 'documents', 'x/b092c.pdf'), (test.id('b092:dd'), 'other', 'documents', 'x/b092d.pdf');
insert into investment_agreements (id, investor_id, agreement_number, status, schedule_c_document_id, schedule_d_document_id, exemption_category, legal_advice_choice)
values (test.id('b092:a1'), test.id('b092:i1'), 'IA-B092-1', 'signed', test.id('b092:dc'), test.id('b092:dd'), 'accredited_investor', 'declined'),
       (test.id('b092:a2'), test.id('b092:i2'), 'IA-B092-2', 'signed', test.id('b092:dc'), test.id('b092:dd'), 'accredited_investor', 'declined');
insert into investments (id, investor_id, agreement_id, is_initial, principal_cents, yearly_bps, investment_date, lockup_end_date) values
  (test.id('b092:v1'), test.id('b092:i1'), test.id('b092:a1'), true, 2400000, 1200, date '2027-01-05', date '2027-07-05'),
  (test.id('b092:v2'), test.id('b092:i2'), test.id('b092:a2'), true, 2400000, 1200, date '2027-01-05', date '2027-07-05');

-- the schedule itself: $24,000 at 12% a year over 12 months
create temp table b092_s as select app.investment_blended_schedule(2400000, 1200, 12, date '2027-01-05') s;
select test.eq('twelve payments', (select jsonb_array_length(s) from b092_s), 12);
select test.eq('the first payment: $2,132.37, of it $240.00 interest', (select (s -> 0 ->> 'payment_cents') || '/' || (s -> 0 ->> 'interest_cents') from b092_s), '213237/24000');
select test.eq('the principal repaid adds up to the principal', (select sum((x ->> 'principal_cents')::bigint) from b092_s, jsonb_array_elements(s) x), 2400000::numeric);
select test.eq('the last payment clears the balance', (select (s -> 11 ->> 'balance_cents')::bigint from b092_s), 0::bigint);
select test.eq('the first is due on the 15th of the next month', (select s -> 0 ->> 'due_on' from b092_s), '2027-02-15');
select test.eq('no interest: the principal in equal parts', (select (app.investment_blended_schedule(1200000, 0, 12, date '2027-01-05') -> 0 ->> 'payment_cents')::bigint), 100000::bigint);
select test.eq('the number of payments is a Program setting (12)', (select investor_blended_months from program_settings limit 1), 12);

-- the switch
select test.throws('Finance cannot switch an investment to blended', format($$select app.door(%L, 'aal2', 'admin_do', 'investment_repayment_set', '{"id": "%s", "repayment": "blended"}')$$,
  test.id('b092_fin'), test.id('b092:v1')), '%');
select test.lives('an Admin switches it to blended', format($$select app.door(%L, 'aal2', 'admin_do', 'investment_repayment_set', '{"id": "%s", "repayment": "blended"}')$$,
  test.id('b092_admin'), test.id('b092:v1')));
select test.eq('blended over 12 months', (select repayment || '/' || blended_months from investments where id = test.id('b092:v1')), 'blended/12');
select test.ok('a blended investment earns no monthly Return', app.accrue_investment_return(test.id('b092:v1'), date '2027-02-01') is null);
select test.eq('and no Return row is written', (select count(*)::int from investment_returns where investment_id = test.id('b092:v1')), 0);
insert into investment_returns (investment_id, return_month, opening_invested_cents, yearly_bps, days_earning, days_in_month, return_cents, disposition, payment_date, closing_invested_cents)
values (test.id('b092:v2'), date '2027-01-01', 2400000, 1200, 27, 31, 21305, 'pay', date '2027-02-15', 2400000);
select test.throws('once a Return is recorded the repayment cannot change', format($$select app.door(%L, 'aal2', 'admin_do', 'investment_repayment_set', '{"id": "%s", "repayment": "blended"}')$$,
  test.id('b092_admin'), test.id('b092:v2')), '%already recorded%');

-- who reads it
select test.eq('the investor reads their own schedule', (select jsonb_array_length(public.door(test.id('b092_inv'), null, 'investor_read', 'investment_schedules') -> 0 -> 'schedule')), 12);
select test.eq('another investor reads none of it', jsonb_array_length(public.door(test.id('b092_inv2'), null, 'investor_read', 'investment_schedules',
  jsonb_build_object('investor', test.id('b092:i1')))), 0);
select test.eq('an Admin reads it by investor', jsonb_array_length(app.door(test.id('b092_admin'), 'aal2', 'admin_read', 'investment_schedules', jsonb_build_object('investor', test.id('b092:i1')))), 1);
select test.throws('someone who is not an investor is refused', format($$select app.investment_schedules(%L, '{}')$$, test.id('b092_fin')), '%Not permitted%');
