-- 99: migrations 5674 and 5851 (REQ-552, REQ-627): an insurer-rentals partner at 60% with a Sales sourcer at 10%. Insurer rentals of
-- the partner's insurer carry the partner (new ones at once, past ones by "Attribute past rentals"); a rental of a known
-- amount gives the partner 60% and the sourcer 10% of the rental before tax, no tax on either; the sourcer sees every
-- referred rental with their commission, nobody else does; a refund after payment claws the sourcer's commission back.
-- Fixtures start with "s552"; example.test only.
select test.suite('99 req552 req627 partner sourcer (5674, 5851)');
select set_config('app.paper_fixture', 'on', false);

select test.mk_user('s552_admin', 'admin');
select test.mk_user('s552_src', 'va', 'sales');
select test.mk_user('s552_other', 'va', 'sales');
select test.mk_user('s552_cs', 'va', 'cs');
update staff_profiles set sales_work_mode = 'in_person' where user_id in (test.id('s552_src'), test.id('s552_other'));
create table test.s552 (k text primary key, v jsonb);
grant select on test.s552 to authenticated, service_role;
create function test.s552v(p text) returns jsonb language sql stable as $$ select v from test.s552 where k = p $$;
create function test.s552b(p text) returns bookings language sql stable security definer as $$ select * from bookings where booking_number = test.s552v(p) ->> 'booking_number' $$;
create function test.s552do(p_user text, p_call text, p_name text, p jsonb default '{}') returns jsonb language sql as $$ select app.door(test.id(p_user), 'aal2', p_call, p_name, p) $$;
-- the partner's earning and the sourcer's commission on a booking: status:amount:base
create function test.s552e(p text) returns text language sql stable security definer as $$
  select e.status || ':' || e.amount_cents || ':' || e.base_cents from referral_partner_earnings e where e.booking_id = (test.s552b(p)).id and e.kind = 'earning' $$;
create function test.s552c(p text) returns text language sql stable security definer as $$
  select c.status || ':' || c.amount_cents || ':' || c.base_cents from staff_commissions c where c.booking_id = (test.s552b(p)).id and c.kind = 'partner_sourced' and c.staff_id = test.id('s552_src') $$;

insert into insurers (name, billing_email) values ('S552 Example Mutual', 'claims.s552@example.test');
insert into test.s552 select 'ins', to_jsonb((select id from insurers where name = 'S552 Example Mutual'));
insert into test.s552 select 'car', app.vehicle_add(test.id('s552_admin'), jsonb_build_object('supply_type', 'company', 'vin', '3VWCX7BU0RM005520',
  'plate', 'SFF552', 'year', 2024, 'make', 'Volkswagen', 'model', 'Jetta', 'rates', jsonb_build_object('daily', 10000, 'weekend', 10000, 'weekly', 70000, 'monthly', 300000, 'deposit', 30000)));
-- a past rental of 10 days at $100 a day: $1,000.00 before tax
create function test.s552new(p_claim text, p_from interval, p_to interval) returns jsonb language sql as $$
  select jsonb_build_object('renter_name', 'Sam Example', 'insurer_id', test.s552v('ins') #>> '{}', 'claim_number', p_claim, 'vehicle_id', test.s552v('car') ->> 'vehicle_id',
    'pickup_at', date_trunc('hour', now()) + p_from, 'return_at', date_trunc('hour', now()) + p_to) $$;

-- ================================================================ 1. the partner and the sourcer (an Admin sets both)
insert into test.s552 select 'past', app.insurer_rental_create(test.id('s552_admin'), test.s552new('S552-PAST', interval '-40 days', interval '-30 days'));
set session_replication_role = replica; update bookings set status = 'closed', checked_in_at = return_at where id = (test.s552b('past')).id; set session_replication_role = origin;  -- (REQ-601) a rental already over stays open until staff close it
select test.eq('before the partner exists, an insurer rental carries no partner', (test.s552b('past')).referral_partner_id, null::uuid);
insert into test.s552 select 'p', test.s552do('s552_admin', 'admin_do', 'referral_partner_save', jsonb_build_object('kind', 'insurer_rentals', 'business_name', 'S552 Broker',
  'rate_kind', 'percent', 'rate_bps', 6000, 'sourced_by', test.id('s552_src'), 'sourced_by_bps', 1000));
select test.throws('only an Admin sets the insurer', format($$select app.referral_partner_save(%L, %L::jsonb)$$, test.id('s552_cs'),
  jsonb_build_object('id', test.s552v('p') ->> 'id', 'insurer_id', test.s552v('ins') #>> '{}')), '%dmin%');
select test.s552do('s552_admin', 'admin_do', 'referral_partner_save', jsonb_build_object('id', test.s552v('p') ->> 'id', 'insurer_id', test.s552v('ins') #>> '{}'));
select test.throws('one partner per insurer', format($$select app.referral_partner_save(%L, %L::jsonb)$$, test.id('s552_admin'),
  jsonb_build_object('kind', 'insurer_rentals', 'business_name', 'S552 Second', 'insurer_id', test.s552v('ins') #>> '{}')), '%already refers%');
select test.eq('Admin > Partners lists the partner at 60%, the sourcer at 10%, no HST, and the insurer',
  (select x ->> 'rate_text' || '|' || (x ->> 'sourced_by_text') || '|' || (x ->> 'hst_text') || '|' || (x ->> 'insurer_name')
     from jsonb_array_elements(test.s552do('s552_admin', 'admin_read', 'referral_partners') -> 'partners') x where x ->> 'id' = test.s552v('p') ->> 'id'),
  '60% of the rental charge|10% of each referred rental before tax, no HST|No HST on the commission|S552 Example Mutual');
select test.ok('the Edit lists the insurers to pick from',
  exists (select 1 from jsonb_array_elements(test.s552do('s552_admin', 'admin_read', 'referral_partners') -> 'settings' -> 'insurers') x where x ->> 1 = 'S552 Example Mutual'));

-- ================================================================ 2. past rentals: preview, then confirm
select test.eq('setting the insurer opens one Admin To do to review the past rental, linked to the partner',
  (select count(*) || '|' || min(t.title) || '|' || min(t.related_table) from tasks t where t.dedupe_key = 'referral_partner_past:' || (test.s552v('p') ->> 'id') and t.status = 'open' and t.queue = 'admin'
     and t.related_id = (test.s552v('p') ->> 'id')::uuid), '1|Review 1 past insurer rental for S552 Broker|referral_partners');
select test.eq('nothing is tied by itself: the past rental still has no partner', (test.s552b('past')).referral_partner_id, null::uuid);
select test.eq('the partner page lists the past rental to check (the preview)',
  (select string_agg(x ->> 'booking_number' || ':' || (x ->> 'claim_number'), ',') from jsonb_array_elements(test.s552do('s552_admin', 'admin_read', 'referral_partner', jsonb_build_object('id', test.s552v('p') ->> 'id')) -> 'past') x),
  (test.s552v('past') ->> 'booking_number') || ':S552-PAST');
select test.eq('the partner page counts the past rental', (test.s552do('s552_admin', 'admin_read', 'referral_partner', jsonb_build_object('id', test.s552v('p') ->> 'id')) ->> 'past_count')::int, 1);
select test.eq('preview: one rental, nothing changes',
  (test.s552do('s552_admin', 'admin_do', 'referral_partner_attribute_past', jsonb_build_object('id', test.s552v('p') ->> 'id')) ->> 'count') || '/' || ((test.s552b('past')).referral_partner_id is null), '1/true');
select test.throws('only an Admin attributes past rentals', format($$select app.referral_partner_attribute_past(%L, %L::jsonb)$$, test.id('s552_src'),
  jsonb_build_object('id', test.s552v('p') ->> 'id', 'confirm', true)), '%dmin%');
select test.s552do('s552_admin', 'admin_do', 'referral_partner_attribute_past', jsonb_build_object('id', test.s552v('p') ->> 'id', 'confirm', true));
select test.eq('confirm: the past rental carries the partner, nothing is left', ((test.s552b('past')).referral_partner_id::text = test.s552v('p') ->> 'id')::text || '/'
  || (test.s552do('s552_admin', 'admin_read', 'referral_partner', jsonb_build_object('id', test.s552v('p') ->> 'id')) ->> 'past_count'), 'true/0');
select test.eq('confirm closes the To do', (select status from tasks where dedupe_key = 'referral_partner_past:' || (test.s552v('p') ->> 'id')), 'done');
select test.eq('the insurer has not paid: both not earned yet, 60% and 10% of $1,000.00', test.s552e('past') || ' ' || test.s552c('past'), 'accruing:60000:100000 accruing:10000:100000');

-- ================================================================ 3. a new insurer rental carries the partner at once
insert into test.s552 select 'cs', test.s552do('s552_cs', 'ops_do', 'insurer_rental_create', test.s552new('S552-CS', interval '2 days', interval '9 days'));
select test.eq('a new rental of the insurer added by customer service carries the partner', (test.s552b('cs')).referral_partner_id::text, test.s552v('p') ->> 'id');
insert into test.s552 select 'none', app.insurer_rental_create(test.id('s552_cs'), test.s552new('S552-NONE', interval '20 days', interval '25 days') || '{"referral_partner": ""}');
select test.eq('staff may say it came from no partner', (test.s552b('none')).referral_partner_id, null::uuid);
insert into test.s552 select 'new', app.insurer_rental_create(test.id('s552_admin'), test.s552new('S552-NEW', interval '-20 days', interval '-10 days'));
set session_replication_role = replica; update bookings set status = 'closed', checked_in_at = return_at where id = (test.s552b('new')).id; set session_replication_role = origin;  -- (REQ-601) a rental already over stays open until staff close it
select test.eq('a past-dated rental added by an Admin carries the partner too', (test.s552b('new')).referral_partner_id::text, test.s552v('p') ->> 'id');
select test.eq('the rental charge is $1,000.00 before tax', (test.s552b('new')).rental_charge_cents, 100000::bigint);
select app.insurer_invoice_send(test.id('s552_admin'), jsonb_build_object('booking', test.s552v('new') ->> 'booking_number', 'email', false));
select test.eq('the insurer is billed $1,130.00 with HST', (select total_cents from insurer_invoices where booking_id = (test.s552b('new')).id), 113000::bigint);
select test.eq('not paid yet: not earned', test.s552e('new') || ' ' || test.s552c('new'), 'accruing:60000:100000 accruing:10000:100000');
select app.insurer_money(test.id('s552_admin'), jsonb_build_object('booking', test.s552v('new') ->> 'booking_number', 'action', 'payment', 'amount_cents', 113000,
  'method', 'cheque', 'reference', 'CHQ 552', 'received_on', app.today()));
select test.eq('paid in full: partner $600.00 and sourcer $100.00, both on $1,000.00 before tax, waiting for an Admin',
  test.s552e('new') || ' ' || test.s552c('new'), 'pending_approval:60000:100000 pending_approval:10000:100000');
select test.eq('no tax on either commission', (select app.referral_earning_hst_cents(e.partner_id, e.amount_cents) from referral_partner_earnings e where e.booking_id = (test.s552b('new')).id and e.kind = 'earning'), 0::bigint);

-- ================================================================ 4. the sourcer's view, and nobody else's
select test.eq('the sourcer sees the partner and every rental it referred with their commission',
  (select string_agg(r ->> 'booking_number' || ':' || (r ->> 'amount_cents') || ':' || (r ->> 'status'), ',' order by r ->> 'booking_number')
     from jsonb_array_elements(test.s552do('s552_src', 'va_read', 'my_sourced_partners') -> 'partners') x, jsonb_array_elements(x -> 'rows') r where x ->> 'business_name' = 'S552 Broker'),
  (select string_agg(n, ',' order by n) from (values (test.s552v('past') ->> 'booking_number' || ':10000:accruing'), (test.s552v('cs') ->> 'booking_number' || ':' || split_part(test.s552c('cs'), ':', 2) || ':accruing'),
     (test.s552v('new') ->> 'booking_number' || ':10000:pending_approval')) v(n)));
select test.ok('each row has the date of the rental', not exists (select 1 from jsonb_array_elements(test.s552do('s552_src', 'va_read', 'my_sourced_partners') -> 'partners') x, jsonb_array_elements(x -> 'rows') r
  where r ->> 'date' !~ '^\d{4}-\d{2}-\d{2}$'));
select test.eq('Admin sees the same rows on the partner''s page',
  (select string_agg(r ->> 'booking_number' || ':' || (r ->> 'base_cents') || ':' || (r ->> 'amount_cents'), ',' order by r ->> 'booking_number')
     from jsonb_array_elements(test.s552do('s552_admin', 'admin_read', 'referral_partner', jsonb_build_object('id', test.s552v('p') ->> 'id')) -> 'sourced') r),
  (select string_agg(r ->> 'booking_number' || ':' || (r ->> 'base_cents') || ':' || (r ->> 'amount_cents'), ',' order by r ->> 'booking_number')
     from jsonb_array_elements(test.s552do('s552_src', 'va_read', 'my_sourced_partners') -> 'partners') x, jsonb_array_elements(x -> 'rows') r));

-- ================================================================ 4b. the insurer rental page shows the partner; an Admin changes it per rental
select test.eq('the rental page names the partner', test.s552do('s552_cs', 'ops_read', 'insurer_rental', jsonb_build_object('booking', test.s552v('cs') ->> 'booking_number')) #>> '{referral_partner,name}', 'S552 Broker');
select test.eq('customer service gets no partner list to change it', test.s552do('s552_cs', 'ops_read', 'insurer_rental', jsonb_build_object('booking', test.s552v('cs') ->> 'booking_number')) -> 'partners', 'null'::jsonb);
select test.ok('an Admin gets the partners to change it to', exists (select 1 from jsonb_array_elements(test.s552do('s552_admin', 'ops_read', 'insurer_rental', jsonb_build_object('booking', test.s552v('cs') ->> 'booking_number')) -> 'partners') x where x ->> 'name' = 'S552 Broker'));
select test.throws('only an Admin changes the partner of a rental', format($$select app.referral_partner_credit(%L, %L::jsonb)$$, test.id('s552_cs'),
  jsonb_build_object('booking', test.s552v('cs') ->> 'booking_number', 'partner', '', 'reason', 'Test')), '%dmin%');
select test.s552do('s552_admin', 'admin_do', 'referral_partner_credit', jsonb_build_object('booking', test.s552v('none') ->> 'booking_number', 'partner', test.s552v('p') ->> 'id', 'reason', 'The broker sent this claim'));
select test.eq('an Admin ties a rental to the partner', (test.s552b('none')).referral_partner_id::text, test.s552v('p') ->> 'id');
select test.s552do('s552_admin', 'admin_do', 'referral_partner_credit', jsonb_build_object('booking', test.s552v('none') ->> 'booking_number', 'partner', '', 'reason', 'Not from the broker after all'));
select test.eq('and takes it off again', (test.s552b('none')).referral_partner_id, null::uuid);
select test.eq('another Sales person sees no partner', jsonb_array_length(test.s552do('s552_other', 'va_read', 'my_sourced_partners') -> 'partners'), 0);
select test.login(test.id('s552_other'));
select test.eq('another staff member cannot read the sourcer''s commission rows', test.visible('select * from staff_commissions where kind = ''partner_sourced'''), 0::bigint);
select test.logout();
select test.login(test.id('s552_src'));
select test.eq('the sourcer reads every row of their own', test.visible('select * from staff_commissions where kind = ''partner_sourced'''), (select count(*) from staff_commissions where kind = 'partner_sourced' and staff_id = test.id('s552_src')));
select test.logout();

-- ================================================================ 5. approved, paid, then refunded: clawed back
select app.commission_approve(test.id('s552_admin'), jsonb_build_object('ids', jsonb_build_array((select c.id from staff_commissions c where c.booking_id = (test.s552b('new')).id and c.kind = 'partner_sourced'))));
select app.commission_payout_record(test.id('s552_admin'), jsonb_build_object('staff', test.id('s552_src'), 'method', 'e_transfer', 'reference', 'ET-552', 'paid_on', app.today()));
select test.eq('the sourcer''s commission is paid', test.s552c('new'), 'paid:10000:100000');
insert into refunds (booking_id, payment_id, reason, amount_cents, status, requested_by, approved_by, note)
select b.id, (select p.id from payments p where p.booking_id = b.id and p.status = 'succeeded' limit 1), 'other', 113000, 'approved', test.id('s552_admin'), test.id('s552_admin'), 'Test: refunded in full'
  from test.s552b('new') b;
select test.eq('refunded: the partner''s earning is reversed', split_part(test.s552e('new'), ':', 1), 'reversed');
select test.eq('refunded after payment: a clawback of $100.00, approved, for the next payment',
  (select string_agg(c.status || ':' || c.amount_cents, ',') from staff_commissions c where c.booking_id = (test.s552b('new')).id and c.kind = 'clawback' and c.staff_id = test.id('s552_src')), 'approved:-10000');
select test.eq('the sourcer''s view nets it to $0.00',
  (select r ->> 'amount_cents' from jsonb_array_elements(test.s552do('s552_src', 'va_read', 'my_sourced_partners') -> 'partners') x, jsonb_array_elements(x -> 'rows') r
    where r ->> 'booking_number' = test.s552v('new') ->> 'booking_number'), '0');
select app.referral_partner_sync((test.s552b('new')).id);
select test.eq('a second sync adds no second clawback', (select count(*) from staff_commissions c where c.booking_id = (test.s552b('new')).id and c.kind = 'clawback'), 1::bigint);

-- ================================================================ 6. a cancelled rental leaves the sourcer's list
insert into test.s552 select 'canc', app.insurer_rental_create(test.id('s552_admin'), test.s552new('S552-CANC', interval '30 days', interval '35 days'));
select test.eq('the new rental carries the partner', (test.s552b('canc')).referral_partner_id::text, test.s552v('p') ->> 'id');
select test.ok('before it is cancelled the sourcer sees it', exists (select 1 from jsonb_array_elements(test.s552do('s552_src', 'va_read', 'my_sourced_partners') -> 'partners') x, jsonb_array_elements(x -> 'rows') r
  where r ->> 'booking_number' = test.s552v('canc') ->> 'booking_number'));
set session_replication_role = replica;   -- the status only; the cancellation flow is not under test here
update bookings set status = 'cancelled' where id = (test.s552b('canc')).id;
set session_replication_role = origin;
select test.ok('a cancelled rental is not in the sourcer''s list', not exists (select 1 from jsonb_array_elements(test.s552do('s552_src', 'va_read', 'my_sourced_partners') -> 'partners') x, jsonb_array_elements(x -> 'rows') r
  where r ->> 'booking_number' = test.s552v('canc') ->> 'booking_number'));
select test.ok('nor on the Admin''s partner page', not exists (select 1 from jsonb_array_elements(test.s552do('s552_admin', 'admin_read', 'referral_partner', jsonb_build_object('id', test.s552v('p') ->> 'id')) -> 'sourced') r
  where r ->> 'booking_number' = test.s552v('canc') ->> 'booking_number'));

-- ================================================================ 7. Finance opens the partner page without the sourcer's commission
select test.mk_user('s552_fin', 'va', 'finance');
select test.eq('Finance reads the partner page (the staff door)', test.s552do('s552_fin', 'va_read', 'referral_partner', jsonb_build_object('id', test.s552v('p') ->> 'id')) #>> '{partner,business_name}', 'S552 Broker');
select test.eq('Finance gets no sourcer rows', test.s552do('s552_fin', 'va_read', 'referral_partner', jsonb_build_object('id', test.s552v('p') ->> 'id')) -> 'sourced', 'null'::jsonb);
select test.ok('Finance gets no sourcer total on the partner', not (test.s552do('s552_fin', 'va_read', 'referral_partner', jsonb_build_object('id', test.s552v('p') ->> 'id')) -> 'partner' ? 'sourced_by_cents'));
select test.ok('Finance gets no sourcer total in the list', not exists (select 1 from jsonb_array_elements(test.s552do('s552_fin', 'va_read', 'referral_partners') -> 'partners') x where x ? 'sourced_by_cents'));
select test.ok('an Admin still gets the sourcer total', test.s552do('s552_admin', 'admin_read', 'referral_partner', jsonb_build_object('id', test.s552v('p') ->> 'id')) -> 'partner' ? 'sourced_by_cents');
