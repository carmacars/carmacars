-- 99: partner sign-ups from the website (migration 6190, REQ-825): the public form, the Admin gate, approve and decline.
select test.suite('99 partner sign-ups (REQ-825)');
select test.mk_user('zzps_admin', 'admin');
select test.mk_user('zzps_cs', 'va', 'cs');
create function test.ps_do(p_who text, p jsonb) returns jsonb language sql as $$ select public.door(test.id(p_who), 'aal2', 'admin_do', 'partner_signup_decide', p) $$;

select test.eq('a valid application is taken', (public.submit_partner_signup('{"company":"Ps Lone Star Rentals","contact_name":"Dana Lee","email":"dana.ps@example.test","country":"US","region":"TX","city":"Austin","fleet_size":12,"wants":["listing"]}'::jsonb) ->> 'ok'), 'true');
select test.eq('the same company again is one application', (select count(*)::int from partner_signups where company = 'Ps Lone Star Rentals'), 1);
select test.eq('...with a Sales task', (select count(*)::int from tasks where task_type = 'partner_signup' and related_id = (select id from partner_signups where company = 'Ps Lone Star Rentals')), 1);
select test.throws('a bad region is refused', $$select public.submit_partner_signup('{"company":"Ps B","contact_name":"Bo Ba","email":"bo.ps@example.test","country":"US","region":"ZZ","city":"Austin","fleet_size":3}'::jsonb)$$, '%province or state%');
select test.throws('a missing email is refused', $$select public.submit_partner_signup('{"company":"Ps B","contact_name":"Bo Ba","email":"nope","country":"CA","region":"ON","city":"Toronto","fleet_size":3}'::jsonb)$$, '%email%');
select test.throws('staff cannot read the sign-ups', $$select public.door(test.id('zzps_cs'), 'aal2', 'admin_read', 'partner_signups', '{}')$$, '%');
select test.throws('staff cannot approve', $$select test.ps_do('zzps_cs', jsonb_build_object('id', (select id from partner_signups where company = 'Ps Lone Star Rentals'), 'action', 'approve'))$$, '%');
select test.eq('an Admin approves: the partner exists', (test.ps_do('zzps_admin', jsonb_build_object('id', (select id from partner_signups where company = 'Ps Lone Star Rentals'), 'action', 'approve')) ->> 'status'), 'approved');
select test.eq('...as an active partner linked to the application', (select p.status from partners p join partner_signups s on s.partner_id = p.id where s.company = 'Ps Lone Star Rentals'), 'active');
select test.eq('...the task is closed', (select status from tasks where task_type = 'partner_signup' and related_id = (select id from partner_signups where company = 'Ps Lone Star Rentals')), 'done');
select test.throws('a decided application cannot be decided again', $$select test.ps_do('zzps_admin', jsonb_build_object('id', (select id from partner_signups where company = 'Ps Lone Star Rentals'), 'action', 'decline'))$$, '%already%');
select test.eq('the received and the approved email are queued', (select string_agg(code, ',' order by code) from notification_outbox where entity = 'partner_signup' and to_address = 'dana.ps@example.test'), 'partner_signup_approved,partner_signup_received');
select test.eq('the three emails are in the catalogue', (select count(*)::int from notification_catalogue where code in ('partner_signup_received', 'partner_signup_approved', 'partner_signup_declined') and has_email), 3);
select test.eq('a place with fewer than 10,000 people has no US page', app.partner_place('nowhere-tx') is null, true);
