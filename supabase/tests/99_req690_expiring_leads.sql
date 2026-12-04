-- 99: 5602 extensions and expiring bookings are leads (REQ-690). Fixtures start with "ex6" and "EX6".
select test.suite('99 req690 expiring booking leads');

select test.mk_user('ex6_admin', 'admin');
select test.mk_user('ex6_s1', 'va', 'sales');
select test.mk_user('ex6_s2', 'va', 'sales');
select test.mk_owner('ex6_o');
select test.mk_vehicle('EX6V', 'ex6_o');
select test.mk_vehicle('EX6W', 'ex6_o');
select test.mk_renter('ex6_r');
select test.mk_renter('ex6_q');

create function test.ex6_leads(p_booking text) returns bigint language sql as $$
  select count(*) from leads where source = 'expiring_booking' and payload ->> 'booking_id' = test.id('booking:' || p_booking)::text $$;

select test.mk_booking('EX6-1', 'EX6V', 'ex6_r', to_char(now() - interval '3 days', 'YYYY-MM-DD HH24:MI'), to_char(now() + interval '20 hours', 'YYYY-MM-DD HH24:MI'), 'on_rent');
select test.mk_booking('EX6-2', 'EX6W', 'ex6_q', to_char(now() - interval '3 days', 'YYYY-MM-DD HH24:MI'), to_char(now() + interval '5 days', 'YYYY-MM-DD HH24:MI'), 'on_rent');
update bookings set sales_staff_id = test.id('ex6_s1'), sales_source = 'offer', sales_attributed_at = now() where id in (test.id('booking:EX6-1'), test.id('booking:EX6-2'));
select app.job_expiring_booking_leads();
select test.eq('a rental ending within 48 hours is a lead; one ending in 5 days is not', test.ex6_leads('EX6-1') || '/' || test.ex6_leads('EX6-2'), '1/0');
select app.job_expiring_booking_leads();
select test.eq('once, however often the job runs', test.ex6_leads('EX6-1'), 1::bigint);
select test.eq('it stays with the salesperson who sold it, and they get a To do',
  (select (assigned_to = test.id('ex6_s1'))::text from leads where source = 'expiring_booking' and payload ->> 'booking_id' = test.id('booking:EX6-1')::text) || '/'
  || (select count(*) from tasks where task_type = 'expiring_booking_lead' and booking_id = test.id('booking:EX6-1')), 'true/1');
select test.eq('another salesperson does not see it before the last 2 hours; the seller, customer service and the Admin do',
  (select app.sl_sees(test.id('ex6_s2'), l)::text || '/' || app.sl_sees(test.id('ex6_s1'), l) || '/' || app.sl_sees(test.id('ex6_admin'), l) from leads l where l.source = 'expiring_booking' and l.payload ->> 'booking_id' = test.id('booking:EX6-1')::text), 'false/true/true');
update leads set created_at = now() - interval '1 hour' where source = 'expiring_booking';
select test.ok('still hidden from the other salesperson an hour after the lead was made', not (select app.sl_sees(test.id('ex6_s2'), l) from leads l where l.source = 'expiring_booking' and l.payload ->> 'booking_id' = test.id('booking:EX6-1')::text));
-- 2 hours before the end
update bookings set pickup_at = now() - interval '3 days', return_at = now() + interval '90 minutes', billable_days = 4, km_allowance_total = km_allowance_per_day * 4 where id = test.id('booking:EX6-1');
update leads set payload = payload || jsonb_build_object('return_at', (select return_at::text from bookings where id = test.id('booking:EX6-1')), 'opens_at', (now() - interval '30 minutes')::text) where source = 'expiring_booking';
select app.job_expiring_booking_leads();
select test.eq('2 hours before the end it opens to every salesperson (the assignment is cleared)',
  (select (assigned_to is null)::text || '/' || app.sl_sees(test.id('ex6_s2'), l) from leads l where l.source = 'expiring_booking' and l.payload ->> 'booking_id' = test.id('booking:EX6-1')::text), 'true/true');
-- an extension moves the end: the lead closes, and a new one is made when the new end nears
update bookings set return_at = now() + interval '30 hours', billable_days = 5, km_allowance_total = km_allowance_per_day * 5 where id = test.id('booking:EX6-1');
select app.job_expiring_booking_leads();
select test.eq('an extended rental: the old lead closed, a new one made for the new end',
  (select count(*) filter (where handled_at is not null) || '/' || count(*) filter (where handled_at is null) from leads where source = 'expiring_booking' and payload ->> 'booking_id' = test.id('booking:EX6-1')::text), '1/1');
set session_replication_role = replica;
update bookings set status = 'returned' where id = test.id('booking:EX6-1');
reset session_replication_role;
select app.job_expiring_booking_leads();
select test.eq('a rental no longer on rent: no open lead is left', (select count(*) from leads where source = 'expiring_booking' and handled_at is null and payload ->> 'booking_id' = test.id('booking:EX6-1')::text), 0::bigint);
select test.eq('no new-lead alert for these leads', (select count(*) from app_events where code in ('staff_lead_new') and entity_id in (select id from leads where source = 'expiring_booking'))::int, 0);
