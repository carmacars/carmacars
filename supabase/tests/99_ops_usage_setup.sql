-- 99: the usage figures match where things run (5234, REQ-159): the website on the company server, email through Amazon SES
-- first. Fixtures start with "opsu".
select test.suite('99 ops: usage figures match the setup (5234)');
select test.mk_user('opsu_admin', 'admin');

select test.eq('REQ-159: no Worker CPU figure (the website runs on the company server) and no Cloudflare Email figure while it is off',
  (select string_agg(service || ':' || enabled, ',' order by service) from usage_services where service in ('workers_cpu', 'cf_email')), 'cf_email:false,workers_cpu:false');
select test.ok('REQ-159: the Worker requests say what still runs on Workers',
  (select enabled and label like '%inbound email forwarder%company server%' from usage_services where service = 'workers_requests'));
select test.ok('REQ-159: Resend''s figures say they are the fallback, marketing and sign-in emails',
  (select bool_and(label like '%fallback, marketing, sign-in%') from usage_services where service in ('resend_day', 'resend_month')));

select test.ok('REQ-159: Settings > Usage leaves out the retired figures and shows SES and the server disk',
  (select not bool_or(e ->> 'service' in ('workers_cpu', 'cf_email')) and bool_or(e ->> 'service' = 'ses_day') and bool_or(e ->> 'service' = 'server_disk')
     from jsonb_array_elements(app.usage_page(test.id('opsu_admin')) -> 'services') e));

-- a lot of Worker CPU time: no banner line and no card (the figure is off)
select app.usage_put('workers_cpu', app.today(), 'cloudflare', 3000000000);
select app.usage_refresh_service('workers_cpu');
select test.ok('REQ-159: Worker CPU time far over: no banner line, no alert',
  not exists (select 1 from jsonb_array_elements(app.usage_banner(test.id('opsu_admin'))) b where b ->> 'service' = 'workers_cpu')
  and not exists (select 1 from usage_alerts where service = 'workers_cpu' and dismissed_at is null));
select app.usage_put('workers_cpu', app.today(), 'cloudflare', 0);

-- Amazon SES: today's sends against email_ses_daily_max
create temp table opsu_code as select code from notification_catalogue where audience = 'renter' and has_email and is_enabled and category = 'transactional' limit 1;
create temp table opsu_before as select coalesce((app.usage_refresh_service('ses_day') ->> 'used')::numeric, 0) v;
insert into notification_outbox (code, category, priority, audience, to_address, to_name, payload, dedupe_key, status, sent_at, provider_id, send_after)
select code, 'transactional', 1, 'renter', 'opsu@example.test', 'Opsu', '{}'::jsonb, 'opsu-' || n, 'sent', now(), 'ses:opsu-' || n, now() from opsu_code, generate_series(1, 3) n;
select test.eq('REQ-159: the SES figure counts today''s SES sends',
  (app.usage_refresh_service('ses_day') ->> 'used')::numeric - (select v from opsu_before), 3::numeric);
select test.eq('REQ-159: against the day''s maximum of Program settings',
  (select included from usage_services where service = 'ses_day'), (select email_ses_daily_max::numeric from app.settings()));

-- the company server's disk, from the heal agent's report
create temp table opsu_srv as select disk_pct, reported_at from heal_server_state;
update heal_server_state set disk_pct = 87, reported_at = now() where id;
select test.eq('REQ-159: the server disk figure is the heal agent''s report', (app.usage_refresh_service('server_disk') ->> 'used')::numeric, 87::numeric);
select test.ok('REQ-159: past 80% it is on the banner, in percent',
  exists (select 1 from jsonb_array_elements(app.usage_banner(test.id('opsu_admin'))) b where b ->> 'service' = 'server_disk' and b ->> 'used_text' = '87%'));
update heal_server_state h set disk_pct = o.disk_pct, reported_at = o.reported_at from opsu_srv o where h.id;
delete from usage_readings where service = 'server_disk';
update usage_services set used = 0, state = 'ok' where service = 'server_disk';
delete from usage_alerts where service = 'server_disk';

select test.ok('REQ-159: a closed alert keeps its reason', exists (select 1 from information_schema.columns where table_name = 'usage_alerts' and column_name = 'dismissed_reason'));
delete from notification_outbox where dedupe_key like 'opsu-%';
