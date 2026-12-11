-- 99: the tip step with card payments off (migration 5255, REQ-163, REQ-161). The renter chooses a tip at the end of the
-- booking whatever the method: it is pledged, sent with the e-Transfer (Finance's Confirm received records it as the tip,
-- not as rental), or recorded by staff (cash at handover, an e-Transfer on its own); it is split as every tip (3053).
-- 5256: the review fixes (a tip part with no pledge left, no tip recorded twice). Fixtures start with "tpw"; example.test only.
select test.suite('99 r50 hotfix 2 tips without card (5255)');

select test.mk_user('tpw_admin', 'admin');
select test.mk_user('tpw_fin', 'va', 'finance');
select test.mk_user('tpw_sales', 'va', 'sales');
update staff_profiles set single_limit_cents = 100000000 where user_id = test.id('tpw_fin');
update program_settings set card_payments = false;
select set_config('app.settings_gen', gen_random_uuid()::text, false);

create table test.tpw (k text primary key, v jsonb);
grant select on test.tpw to authenticated, service_role;
create function test.tpwv(p text) returns jsonb language sql stable as $$ select v from test.tpw where k = p $$;
create function test.tpwb(p text) returns bookings language sql stable security definer as $$
  select * from public.bookings where id = coalesce((test.tpwv(p) ->> 'booking_id')::uuid, (test.tpwv(p) ->> 'id')::uuid) $$;
create function test.tpwu(p text) returns uuid language sql stable security definer as $$
  select r.user_id from public.renters r where r.id = (test.tpwb(p)).renter_id $$;
create function test.tpw_state(p_key text) returns jsonb language sql as $$
  select public.server_renter_etransfer_state((test.tpwb(p_key)).id, test.tpwu(p_key)) $$;
create function test.tpw_report(p_key text, p_amount bigint, p_covers text) returns jsonb language sql as $$
  select public.server_renter_etransfer_report(test.tpwu(p_key), jsonb_build_object('booking', (test.tpwb(p_key)).booking_number,
    'amount_cents', p_amount, 'covers', p_covers, 'sender_name', 'Tina Tip',
    'proof', jsonb_build_object('path', 'etransfer/' || (test.tpwb(p_key)).id || '/' || gen_random_uuid() || '.png', 'sha256', repeat('b', 64), 'mime', 'image/png'))) $$;
create function test.tpw_tips(p_key text) returns text language sql stable as $$
  select coalesce(string_agg(t.status || ':' || t.method || ':' || t.amount_cents, ',' order by t.created_at), 'none') from tips t where t.booking_id = (test.tpwb(p_key)).id $$;
create function test.tpw_shares(p_key text) returns text language sql stable as $$
  select coalesce(string_agg(s.role || ':' || s.amount_cents, ',' order by s.role), 'none') from tip_shares s join tips t on t.id = s.tip_id
   where t.booking_id = (test.tpwb(p_key)).id and t.status = 'paid' $$;

do $$
begin
  insert into test.tpw select 'car1', app.vehicle_add(test.id('tpw_admin'), jsonb_build_object('supply_type', 'company', 'vin', '1XFCXCF0000005255',
    'plate', 'TPW525', 'year', 2024, 'make', 'Kia', 'model', 'K5', 'rates', jsonb_build_object('daily', 10000, 'weekend', 10000, 'weekly', 70000, 'monthly', 300000, 'deposit', 30000)));
end $$;
create function test.tpw_offer(p_key text, p_email text, p_from interval) returns void language plpgsql as $$
declare v_driver uuid; k text;
begin
  insert into test.tpw select p_key, app.door(test.id('tpw_admin'), 'aal2', 'ops_do', 'offer_create', jsonb_build_object(
    'vehicle_id', (test.tpwv('car1') ->> 'vehicle_id')::uuid, 'pickup_at', date_trunc('hour', now()) + p_from, 'return_at', date_trunc('hour', now()) + p_from + interval '3 days',
    'renter', jsonb_build_object('full_name', 'Tina Tip', 'email', p_email, 'mobile', '(289) 555-09' || (10 + length(p_key))::text, 'date_of_birth', (now() - interval '30 years')::date),
    'coverage_option', 1, 'channels', jsonb_build_object('email', false, 'text', false)));
  v_driver := (select bd.driver_id from booking_drivers bd where bd.booking_id = (test.tpwb(p_key)).id and bd.role = 'renter');
  foreach k in array array['licence_front', 'licence_back', 'selfie'] loop
    perform app.register_verification_upload((test.tpwb(p_key)).id, test.tpwu(p_key), k, v_driver, 'renters/tpw/' || p_key || '-' || k || '-' || gen_random_uuid() || '.jpg', repeat('e', 64), 'image/jpeg', null, 'identity');
  end loop;
  perform public.renter_save_details(test.tpwu(p_key), jsonb_build_object('licence_number', 'T1234-12345-12345', 'licence_issuer', 'ON', 'licence_class', 'G',
    'licence_expiry', (now() + interval '3 years')::date), (test.tpwb(p_key)).id);
  perform public.renter_approve_offer((test.tpwb(p_key)).id, (test.tpwb(p_key)).current_offer_version, test.tpwu(p_key));
end $$;

select test.ok('card payments are off for this suite', not app.card_payments_on());
select test.tpw_offer('b1', 'tina.tip1@example.test', interval '6 days');
update bookings set sales_staff_id = test.id('tpw_sales'), sales_source = 'offer', sales_attributed_at = now() where id = (test.tpwb('b1')).id;

-- ================================================================ 1. the tip step shows with cards off: by e-Transfer
create temp table tpw_o as select public.server_tip_options((test.tpwb('b1')).id) o;
select test.eq('the tip step is on with cards off: by e-Transfer, with the email',
  (select (o ->> 'on') || '/' || (o ->> 'card') || '/' || (o ->> 'method') || '/' || ((o ->> 'e_transfer_email') like '%@%')::text from tpw_o), 'true/false/e_transfer/true');
select test.throws('another renter cannot add a tip to it', format($$select public.server_tip_pledge(%L, %L, 1500, 0, 'checkout')$$, (test.tpwb('b1')).id, test.id('tpw_sales')), null);
select test.throws('a tip is $1 or more', format($$select public.server_tip_pledge(%L, %L, 50, 0, 'checkout')$$, (test.tpwb('b1')).id, test.tpwu('b1')), '%$1 or more%');
select public.server_tip_pledge((test.tpwb('b1')).id, test.tpwu('b1'), 1500, 0, 'checkout');
select public.server_tip_pledge((test.tpwb('b1')).id, test.tpwu('b1'), 2001, 0, 'checkout');
select test.eq('a second choice replaces the first: one pledged tip, by e-Transfer', test.tpw_tips('b1'), 'cancelled:e_transfer:1500,pending:e_transfer:2001');
select test.eq('Finance has one To do to record it', (select count(*)::int from tasks t join tips x on x.id = t.related_id where t.related_table = 'tips' and x.booking_id = (test.tpwb('b1')).id
  and t.task_type = 'tip_pledged' and t.queue = 'finance' and t.status = 'open'), 1);
select test.eq('the renter sees the tip with the e-Transfer to send', (test.tpw_state('b1') ->> 'tip_cents'), '2001');
select test.eq('the Money tab shows the pledged tip', (select m #>> '{tip_pledged,amount_cents}' from (select app.door(test.id('tpw_fin'), 'aal2', 'ops_read', 'booking_money',
  jsonb_build_object('booking', (test.tpwb('b1')).booking_number)) m) x), '2001');

-- ================================================================ 2. sent with the rental and the deposit: the rest is the tip
insert into test.tpw select 's1', test.tpw_state('b1');
insert into test.tpw select 'r1', test.tpw_report('b1', (test.tpwv('s1') ->> 'rental_cents')::bigint + (test.tpwv('s1') ->> 'deposit_cents')::bigint + 2001, 'both');
select test.eq('the report keeps the tip part', (select tip_cents from etransfer_reports where id = (test.tpwv('r1') ->> 'id')::uuid), 2001::bigint);
select test.eq('the plan leaves the tip out of the rental and the deposit',
  (select (p ->> 'rental_cents') || '/' || (p ->> 'deposit_cents') || '/' || (p ->> 'tip_cents') || '/' || coalesce(p ->> 'problem', 'ok') from (select app.etransfer_plan((test.tpwv('r1') ->> 'id')::uuid) p) x),
  (test.tpwv('s1') ->> 'rental_cents') || '/' || (test.tpwv('s1') ->> 'deposit_cents') || '/2001/ok');
select app.door(test.id('tpw_fin'), 'aal2', 'ops_do', 'etransfer_decide', jsonb_build_object('id', test.tpwv('r1') ->> 'id', 'decision', 'confirm'));
select test.eq('confirmed: the booking confirmed, the tip paid by e-Transfer', (test.tpwb('b1')).status::text || '/' || test.tpw_tips('b1'), 'confirmed/cancelled:e_transfer:1500,paid:e_transfer:2001');
select test.eq('the rental is not overpaid by the tip', (select app.booking_part_open((test.tpwb('b1')).id, 'rental') + app.booking_part_open((test.tpwb('b1')).id, 'fees'))::text
  || '/' || (select coalesce(sum(m.amount_cents), 0) from manual_payments m where m.booking_id = (test.tpwb('b1')).id and m.covers = 'tip' and m.voided_at is null)::text, '0/2001');
-- REQ-161: half to the salesperson (the odd cent too), CarmaCars keeps the half with no staff handover yet
select test.eq('split as every tip: the salesperson''s half, CarmaCars'' half with no handover', test.tpw_shares('b1'), 'company:1000,sales:1001');
select test.eq('the To do is done', (select string_agg(t.status, ',' order by t.created_at) from tasks t join tips x on x.id = t.related_id where t.related_table = 'tips' and x.booking_id = (test.tpwb('b1')).id), 'cancelled,done');
select test.eq('the report lists the tip payment', (select cardinality(payment_ids) >= 2 from etransfer_reports where id = (test.tpwv('r1') ->> 'id')::uuid), true);

-- 5256 C: staff cannot record the same e-Transfer tip again by hand, unless it is a second tip
select test.throws('the tip from the renter''s e-Transfer is not recorded twice by staff', format($$select app.record_booking_payment(%L, jsonb_build_object('booking', %L, 'covers', 'tip', 'method', 'e_transfer', 'amount_cents', 2001, 'reference', 'TPWDUP1'))$$,
  test.id('tpw_admin'), (test.tpwb('b1')).booking_number), '%already has a tip of $20.01%');
select app.record_booking_payment(test.id('tpw_admin'), jsonb_build_object('booking', (test.tpwb('b1')).booking_number, 'covers', 'tip', 'method', 'e_transfer', 'amount_cents', 2001, 'reference', 'TPWDUP2', 'second', true));
select test.eq('a second tip of the same amount is recorded when staff say so', test.tpw_tips('b1'), 'cancelled:e_transfer:1500,paid:e_transfer:2001,paid:e_transfer:2001');

-- 5256 A: the pledge was cancelled by a staff tip before Finance confirmed: the tip part is still recorded
select test.tpw_offer('b3', 'tina.tip3@example.test', interval '18 days');
select public.server_tip_pledge((test.tpwb('b3')).id, test.tpwu('b3'), 1500, 0, 'checkout');
insert into test.tpw select 's3', test.tpw_state('b3');
insert into test.tpw select 'r3', test.tpw_report('b3', (test.tpwv('s3') ->> 'rental_cents')::bigint + (test.tpwv('s3') ->> 'deposit_cents')::bigint + 1500, 'both');
select app.record_booking_payment(test.id('tpw_admin'), jsonb_build_object('booking', (test.tpwb('b3')).booking_number, 'covers', 'tip', 'method', 'cash', 'amount_cents', 700));
select app.door(test.id('tpw_fin'), 'aal2', 'ops_do', 'etransfer_decide', jsonb_build_object('id', test.tpwv('r3') ->> 'id', 'decision', 'confirm'));
select test.eq('the cash tip and the e-Transfer tip part are both recorded, nothing left out', test.tpw_tips('b3'), 'cancelled:e_transfer:1500,paid:cash:700,paid:e_transfer:1500');
select test.eq('the rental is not overpaid', (app.booking_part_open((test.tpwb('b3')).id, 'rental') + app.booking_part_open((test.tpwb('b3')).id, 'fees'))::text
  || '/' || (select sum(m.amount_cents) from manual_payments m where m.booking_id = (test.tpwb('b3')).id and m.covers = 'tip' and m.voided_at is null)::text, '0/2200');
-- the same e-Transfer tip already recorded by staff: not recorded again
select test.tpw_offer('b4', 'tina.tip4@example.test', interval '24 days');
select public.server_tip_pledge((test.tpwb('b4')).id, test.tpwu('b4'), 1500, 0, 'checkout');
insert into test.tpw select 's4', test.tpw_state('b4');
insert into test.tpw select 'r4', test.tpw_report('b4', (test.tpwv('s4') ->> 'rental_cents')::bigint + (test.tpwv('s4') ->> 'deposit_cents')::bigint + 1500, 'both');
select app.record_booking_payment(test.id('tpw_admin'), jsonb_build_object('booking', (test.tpwb('b4')).booking_number, 'covers', 'tip', 'method', 'e_transfer', 'amount_cents', 1500, 'reference', 'TPWREF4'));
insert into test.tpw select 'd4', app.door(test.id('tpw_fin'), 'aal2', 'ops_do', 'etransfer_decide', jsonb_build_object('id', test.tpwv('r4') ->> 'id', 'decision', 'confirm'));
select test.eq('staff already recorded that e-Transfer tip: one tip, the history says so',
  test.tpw_tips('b4') || '/' || (test.tpwv('d4') ->> 'tip_already_recorded'), 'cancelled:e_transfer:1500,paid:e_transfer:1500/true');

-- ================================================================ 3. cash: pledged, then recorded by staff at handover (never twice)
select test.tpw_offer('b2', 'tina.tip2@example.test', interval '12 days');
update bookings set rental_pay_method = 'cash' where id = (test.tpwb('b2')).id;
select test.eq('a booking paid in cash: the tip is in cash at handover', (public.server_tip_options((test.tpwb('b2')).id) ->> 'method'), 'cash');
select public.server_tip_pledge((test.tpwb('b2')).id, test.tpwu('b2'), 1000, 1000, 'checkout');
select test.eq('the renter sees no tip in an e-Transfer (cash)', coalesce(test.tpw_state('b2') ->> 'tip_cents', '0'), '0');
select app.record_booking_payment(test.id('tpw_admin'), jsonb_build_object('booking', (test.tpwb('b2')).booking_number, 'covers', 'tip', 'method', 'cash', 'amount_cents', 1000));
select test.eq('staff record the cash tip: it is the tip, the pledge is settled, not counted twice', test.tpw_tips('b2'), 'cancelled:cash:1000,paid:cash:1000');
select test.eq('and its To do is done', (select string_agg(t.status, ',') from tasks t join tips x on x.id = t.related_id where t.related_table = 'tips' and x.booking_id = (test.tpwb('b2')).id), 'done');

-- ================================================================ 4. cards on: the card path, as before
update program_settings set card_payments = true;
select set_config('app.settings_gen', gen_random_uuid()::text, false);
select test.eq('cards on: the tip is by card', (public.server_tip_options((test.tpwb('b2')).id) ->> 'method'), 'card');
select test.throws('cards on: no pledge, the card form', format($$select public.server_tip_pledge(%L, %L, 1500, 0, 'receipt')$$, (test.tpwb('b2')).id, test.tpwu('b2')), '%add the tip by card%');
