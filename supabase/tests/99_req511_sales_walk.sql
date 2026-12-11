-- REQ-511 (owner Nov 9: "sales people should be able to request payment, edit offers, and verify id and basically do everything
-- to make sure a renter is good to go"). One Sales user walks one renter through: the offer goes out, is edited, extended,
-- a payment is requested, the licence is verified, then the offer is withdrawn. Fixtures start with "s5".
select test.suite('99 req511 a Sales user walks one renter to ready');
grant usage on schema test to service_role;
grant execute on all functions in schema test to authenticated, anon, service_role;

select test.mk_user('s5_admin', 'admin');
select test.mk_user('s5_sales', 'va', 'sales');
select test.mk_owner('s5_o');
select test.mk_vehicle('S5A', 's5_o');
select test.mk_renter('s5_r');
create function test.s5_day(p_days integer) returns text language sql stable as $$
  select to_char((now() at time zone 'America/Toronto')::date + p_days, 'YYYY-MM-DD') || ' 10:00' $$;
create function test.s5b() returns uuid language sql stable as $$ select test.id('booking:S5-1') $$;
create function test.s5_try(p_call text, p_name text, p jsonb) returns text language plpgsql as $$
begin
  perform app.door(test.id('s5_sales'), 'aal2', p_call, p_name, p || '{"_va": "sales"}'::jsonb);
  return 'ok';
exception when others then return sqlerrm;
end $$;

select test.mk_booking('S5-1', 'S5A', 's5_r', test.s5_day(9), test.s5_day(11), 'requested');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, licence_number, licence_class, licence_expiry, age_at_pickup, age_band)
select test.s5b(), test.id('driver:s5_r'), 'renter', 'S5 R', date '1990-05-05', 'L1', 'G', date '2031-01-01', 36, '26_plus';
select app.register_verification_upload(test.s5b(), test.id('s5_sales'), 'licence_front', test.id('driver:s5_r'), 'renters/s5/l1.jpg', md5('s5-l1'), 'image/jpeg', null, 'identity');

-- REQ-583 (5770): the first offer goes after one call that connects (or two calls to them)
insert into phone_activity (thread_id, kind, direction, status, duration_seconds, sent_by, renter_id)
select (app.phone_thread_for('+14165550511')).id, 'call', 'out', 'completed', 60, test.id('s5_sales'), test.id('renter:s5_r');
select app.request_claim(test.id('s5_sales'), test.s5b());   -- 6400 (REQ-870): Sales claims the request first
select test.eq('send: Sales send the offer', test.s5_try('va_do', 'send_offer', jsonb_build_object('booking', 'S5-1', 'sales_choice', 'for_carmacars')), 'ok');
select test.eq('send: it is out', (select status::text || '/' || current_offer_version from bookings where id = test.s5b()), 'offered/1');
select test.eq('edit: Sales edit the offer in place', test.s5_try('ops_do', 'offer_revise', jsonb_build_object('booking', test.s5b(), 'changes', '{}'::jsonb)), 'ok');
select test.eq('extend: Sales extend it with a later expiry', test.s5_try('va_do', 'resend_offer', jsonb_build_object('booking', test.s5b(), 'sales_choice', 'for_carmacars',
  'expected_version', (select current_offer_version from bookings where id = test.s5b()), 'expires_at', (now() + interval '40 hours')::text)), 'ok');
select test.ok('extend: the new expiry holds', (select offer_expires_at > now() + interval '39 hours' from bookings where id = test.s5b()));
select test.eq('payment: Sales request a card payment from the renter', test.s5_try('ops_do', 'payreq_create', jsonb_build_object('booking', 'S5-1', 'kind', 'setup', 'token_sha256', md5('s5-payreq') || md5('s5-payreq-2'))), 'ok');
select test.ok('payment: the request is stored for the booking', exists (select 1 from payment_requests where booking_id = test.s5b()));
select test.eq('id: Sales verify the licence', test.s5_try('ops_do', 'doc_review_upload', jsonb_build_object('upload', (select id from verification_uploads where booking_id = test.s5b() and kind = 'licence_front'), 'approve', true)), 'ok');
select test.ok('id: the review is recorded against the Sales person', exists (select 1 from verification_uploads where booking_id = test.s5b() and kind = 'licence_front' and reviewed_by = test.id('s5_sales')));
select test.eq('withdraw: Sales withdraw the offer', test.s5_try('va_do', 'withdraw_offer', jsonb_build_object('booking', test.s5b(),
  'expected_version', (select current_offer_version from bookings where id = test.s5b()))), 'ok');
select test.eq('withdraw: back to a request', (select status::text from bookings where id = test.s5b()), 'requested');
