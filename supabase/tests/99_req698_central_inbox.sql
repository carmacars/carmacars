-- 99: migration 5692 (REQ-698): the central inbox is filtered by role: field staff see confirmed bookings, Sales their leads (claimed, or
-- open and unclaimed), assistants and Admins everything. Fixtures "r698".
select test.suite('99 req698 central inbox (5692)');
select test.mk_user('r698_admin', 'admin');
select test.mk_user('r698_cs', 'va', 'cs');
select test.mk_user('r698_ana', 'va', 'sales');
select test.mk_user('r698_ben', 'va', 'sales');
select test.mk_user('r698_field', 'field');
select test.mk_owner('r698_olive');
select test.mk_vehicle('R698A', 'r698_olive');
select test.mk_renter('r698_r1', false); select test.mk_renter('r698_r2', false);
select test.mk_booking('R698-C', 'R698A', 'r698_r1', '2026-12-20 10:00', '2026-12-22 10:00', 'confirmed', 10000);
select test.mk_booking('R698-C2', 'R698A', 'r698_r2', '2026-12-26 10:00', '2026-12-28 10:00', 'confirmed', 10000);
select test.mk_booking('R698-Q', 'R698A', 'r698_r2', '2027-01-20 10:00', '2027-01-22 10:00', 'requested', 10000);
insert into messages (direction, channel, subject, body, booking_id, renter_id, status) values
  ('inbound', 'email', 'Pickup', 'r698 pickup question confirmed', test.id('booking:R698-C'), test.id('renter:r698_r1'), 'received'),
  ('inbound', 'sms', null, 'r698 confirmed but not my job', test.id('booking:R698-C2'), test.id('renter:r698_r2'), 'received'),
  ('inbound', 'sms', null, 'r698 question on a request', test.id('booking:R698-Q'), test.id('renter:r698_r2'), 'received');
-- a new lead arrives unassigned (1152); the claim is an Admin move or a claim, set here the Admin way
select set_config('app.lead_admin_move', 'on', false);
insert into field_jobs (kind, booking_id, vehicle_id, assigned_to, scheduled_at) values ('handover', test.id('booking:R698-C'), test.id('vehicle:R698A'), test.id('r698_field'), now() + interval '1 day');
insert into leads (id, kind, name, email, message, assigned_to) values
  (test.id('lead:ana'), 'contact', 'Ana lead', 'r698a@example.test', 'r698 claimed by Ana', test.id('r698_ana')),
  (test.id('lead:ben'), 'contact', 'Ben lead', 'r698b@example.test', 'r698 claimed by Ben', test.id('r698_ben')),
  (test.id('lead:open'), 'contact', 'Open lead', 'r698o@example.test', 'r698 unclaimed open', null);
insert into leads (id, kind, name, email, message, assigned_to, status) values (test.id('lead:closed'), 'contact', 'Closed lead', 'r698c@example.test', 'r698 closed', test.id('r698_ana'), 'closed');
update leads set assigned_to = test.id('r698_ana') where id in (test.id('lead:ana'), test.id('lead:closed'));
update leads set assigned_to = test.id('r698_ben') where id = test.id('lead:ben');
select set_config('app.lead_admin_move', 'off', false);
select test.ok('the claims took (the fixture is real)', (select count(*) from leads where message like 'r698%' and assigned_to is not null) = 3);
create function pg_temp.seen(p_who text) returns text language sql as $$
  select coalesce(string_agg(x ->> 'preview', ' | ' order by x ->> 'preview'), '-') from jsonb_array_elements(public.server_inbox(test.id(p_who)) -> 'rows') x where x ->> 'preview' like 'r698%' $$;

select test.eq('Admin: everything open', pg_temp.seen('r698_admin'), 'r698 claimed by Ana | r698 claimed by Ben | r698 confirmed but not my job | r698 pickup question confirmed | r698 question on a request | r698 unclaimed open');
select test.eq('an assistant: everyone''s', pg_temp.seen('r698_cs'), pg_temp.seen('r698_admin'));
select test.eq('Sales (Ana): her leads (closed too) and the open unclaimed one, not Ben''s, no renter messages', pg_temp.seen('r698_ana'), 'r698 claimed by Ana | r698 closed | r698 unclaimed open');
select test.eq('Sales (Ben): his claimed lead and the open one', pg_temp.seen('r698_ben'), 'r698 claimed by Ben | r698 unclaimed open');
select test.eq('field staff: the message of the booking of their own job only (not another confirmed booking)', pg_temp.seen('r698_field'), 'r698 pickup question confirmed');
select test.eq('the scope word is returned', public.server_inbox(test.id('r698_field')) ->> 'scope', 'field');
select test.throws('a renter has no inbox', $$select public.server_inbox(test.id('renter:r698_r1'))$$, 'Not permitted');
select test.ok('Sales (Ben) do not see Ana''s closed lead', not exists (select 1 from jsonb_array_elements(public.server_inbox(test.id('r698_ben')) -> 'rows') x where x ->> 'preview' = 'r698 closed'));
select test.ok('the blocked-contact log is Admin only', (select jsonb_typeof(public.server_contact_blocks(test.id('r698_admin')) -> 'rows') = 'array'));
select test.throws('staff cannot read the blocked-contact log', $$select public.server_contact_blocks(test.id('r698_cs'))$$, 'Not permitted');
