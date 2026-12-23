\set QUIET on
\pset format unaligned
\pset tuples_only on
\pset fieldsep ' | '
\echo '== 1227 reopened offers: offered or later after the reopen, and an offer email after it'
begin transaction read only;
set local statement_timeout = '40s';
with r as (select c.created_at, b.id, b.status::text s from api_calls c join bookings b on b.booking_number = coalesce(c.target, c.args ->> 'booking') or b.id::text = c.target where c.tool = 'reopen_offer' and c.ok and c.created_at > '2026-12-20') select count(distinct id), count(distinct id) filter (where exists (select 1 from notification_outbox n where n.booking_id = r.id and n.created_at >= r.created_at - interval '1 minute' and n.code ~ 'offer' and n.status::text = 'sent')), string_agg(distinct s, ',') from r;
rollback;
\echo '== 1038 previews by portal and function'
begin transaction read only;
set local statement_timeout = '40s';
select after ->> 'portal', after ->> 'function', count(*), max(at)::date::text from audit_log where action = 'view_as_start' and at > '2026-12-12' group by 1, 2;
rollback;
\echo '== 1038 previews ended'
begin transaction read only;
set local statement_timeout = '40s';
select action, count(*) from audit_log where action like 'view_as%' and at > '2026-12-12' group by 1;
rollback;
\echo '== 561 pool incident of the load test'
begin transaction read only;
set local statement_timeout = '40s';
select key, first_seen::text, status::text, (alerted_at is not null)::text from (select key, first_seen, status, coalesce(escalated_at, healed_at) alerted_at from heal_incidents where key ~ 'pool|busy' order by first_seen desc limit 6) x;
rollback;
\echo '== 715 last 15 site calls in order'
begin transaction read only;
set local statement_timeout = '40s';
select string_agg(status::text || ':' || coalesce(outcome::text, ''), ' ' order by created_at desc) from (select * from outbound_calls order by created_at desc limit 15) x;
rollback;
\echo '== 715 who called since Dec 15 (people, admins)'
begin transaction read only;
set local statement_timeout = '40s';
select count(distinct staff_user_id), count(distinct staff_user_id) filter (where exists (select 1 from user_roles r where r.user_id = o.staff_user_id and r.role = 'admin')) from outbound_calls o where created_at > '2026-12-15';
rollback;
\echo '== 716 pool and busy errors since Dec 22 22:14 by day'
begin transaction read only;
set local statement_timeout = '40s';
select date_trunc('hour', created_at)::text, kind, count(*) from client_errors where (message ~* 'acquiring connection|system was busy|database is busy|statement timeout') and created_at > '2026-12-22 08:30' group by 1, 2 order by 1;
rollback;
\echo '== 211 turo pages with impressions'
begin transaction read only;
set local statement_timeout = '40s';
select kind, key, impressions, clicks, round(position::numeric, 1), window_end::text from app.gsc_page_query where key ilike '%turo%' order by impressions desc limit 12;
rollback;
\echo '== 211 page query rows'
begin transaction read only;
set local statement_timeout = '40s';
select kind, count(*), max(window_end)::text, max(stored_at)::text from app.gsc_page_query group by 1;
rollback;
\echo '== 079 pings of pages with errors'
begin transaction read only;
set local statement_timeout = '40s';
select count(*), sum(pings), count(next_ping_at), count(live_ok_at), min(next_ping_at)::text from app.gsc_url_inspection where state ~* '5xx|not found';
rollback;
\echo '== 079 pings of all'
begin transaction read only;
set local statement_timeout = '40s';
select bucket, count(*), sum(pings), count(live_ok_at) from app.gsc_url_inspection group by 1;
rollback;
\echo '== 367 audit_log rows of the last day by table and action'
begin transaction read only;
set local statement_timeout = '40s';
select entity_table, action, count(*), round(sum(pg_column_size(a.*)) / 1e6) from audit_log a where at > now() - interval '1 day' group by 1, 2 order by 3 desc limit 15;
rollback;
\echo '== 367 audit_log rows by week'
begin transaction read only;
set local statement_timeout = '40s';
select date_trunc('week', at)::date::text, count(*) from audit_log where at > now() - interval '40 days' group by 1 order by 1;
rollback;
\echo '== 367 cookie_consents by day'
begin transaction read only;
set local statement_timeout = '40s';
select recorded_at::date::text, count(*), count(distinct visitor_id) from cookie_consents where recorded_at > now() - interval '7 days' group by 1 order by 1;
rollback;
\echo '== 367 cookie_consents by choice, last 2 days'
begin transaction read only;
set local statement_timeout = '40s';
select choice::text, analytics::text, count(*), count(distinct user_agent) from cookie_consents where recorded_at > now() - interval '2 days' group by 1, 2 order by 3 desc limit 8;
rollback;
\echo '== 367 cookie_consents columns'
begin transaction read only;
set local statement_timeout = '40s';
select string_agg(column_name, ',') from information_schema.columns where table_name = 'cookie_consents';
rollback;
\echo '== 367 WAL by function or table: biggest tables now'
begin transaction read only;
set local statement_timeout = '40s';
select relname, pg_total_relation_size(relid) / 1000000, n_live_tup from pg_stat_user_tables order by 2 desc limit 15;
rollback;
\echo '== 402 alerts by code pushed to an Admin in 2 days'
begin transaction read only;
set local statement_timeout = '40s';
select count(distinct n.code), count(*) from notifications n join user_roles r on r.user_id = n.user_id and r.role = 'admin' where n.created_at > now() - interval '2 days';
rollback;
\echo '== 1228 quo check and backlog signal'
begin transaction read only;
set local statement_timeout = '40s';
select name || ' ' || status::text from (select coalesce(to_jsonb(u) ->> 'key', to_jsonb(u) ->> 'path', to_jsonb(u) ->> 'name') as name, coalesce(to_jsonb(u) ->> 'status', to_jsonb(u) ->> 'state') status from uptime_checks u) x where name ~ 'quo' limit 5;
rollback;
\echo '== 551 owner cars added since Dec 5 without both readings'
begin transaction read only;
set local statement_timeout = '40s';
select count(*), count(*) filter (where odometer_km is null or not exists (select 1 from vehicle_service_items i where i.vehicle_id = v.id and i.item_code = 'oil_filter' and (i.stated_next_due_km is not null or i.next_due_km is not null or i.next_due_on is not null))) from vehicles v where v.created_at > '2026-12-05' and v.supply_type::text = 'program_owner' and not coalesce(v.is_sample, false);
rollback;
\echo '== 551 those by status'
begin transaction read only;
set local statement_timeout = '40s';
select v.status::text, v.created_at::date::text, (v.odometer_km is null)::text from vehicles v where v.created_at > '2026-12-05' and v.supply_type::text = 'program_owner' and not coalesce(v.is_sample, false) and (odometer_km is null or not exists (select 1 from vehicle_service_items i where i.vehicle_id = v.id and i.item_code = 'oil_filter' and (i.stated_next_due_km is not null or i.next_due_km is not null or i.next_due_on is not null)));
rollback;
\echo '== 1145 chat facts read, ms (twice)'
begin transaction read only;
set local statement_timeout = '40s';
select round(extract(epoch from clock_timestamp() - s) * 1000) from (select clock_timestamp() s, length(app.server_chat_facts()::text) l) x where l > 0;
rollback;
\echo '== 367 archive per day last 7 days'
begin transaction read only;
set local statement_timeout = '40s';
select 1;
rollback;
