\set QUIET on
\pset format unaligned
\pset tuples_only on
\pset fieldsep ' | '
\echo '== 1145 chats unanswered: minutes waiting, status, last body length, sender before it, messages so far, ends in a question'
begin transaction read only;
set local statement_timeout = '40s';
select round(extract(epoch from now() - u.received_at) / 60), to_jsonb(c) ->> 'status', length(u.body), (select m.sender from chat_messages m where m.conversation_id = c.id order by m.id desc offset 1 limit 1), (select count(*) from chat_messages m where m.conversation_id = c.id), u.body ~ '\?' from app.lead_unanswered(now(), 15) u join chat_conversations c on c.id = u.entity_id where u.channel = 'chat';
rollback;
\echo '== 1145 chats of the last 7 days: last word is the visitors (n of all)'
begin transaction read only;
set local statement_timeout = '40s';
select count(*) filter (where s = 'visitor'), count(*) from (select (select m.sender from chat_messages m where m.conversation_id = c.id order by m.id desc limit 1) s from chat_conversations c where c.created_at > now() - interval '7 days') x;
rollback;
\echo '== 1145 texts unanswered: minutes waiting, length, question'
begin transaction read only;
set local statement_timeout = '40s';
select round(extract(epoch from now() - received_at) / 60), length(body), body ~ '\?' from app.lead_unanswered(now(), 15) where channel = 'text';
rollback;
\echo '== 367 WAL by day, from the archive'
begin transaction read only;
set local statement_timeout = '40s';
select date_trunc('day', last_archived_time)::date::text, archived_count, failed_count, stats_reset::date::text from pg_stat_archiver;
rollback;
\echo '== 367 WAL bytes now and settings'
begin transaction read only;
set local statement_timeout = '40s';
select pg_current_wal_lsn()::text, (select string_agg(name || '=' || setting, ', ') from pg_settings where name in ('wal_compression', 'checkpoint_timeout', 'max_wal_size', 'full_page_writes', 'archive_timeout', 'wal_level')), (select wal_fpi::text || ' fpi of ' || wal_records::text || ' records' from pg_stat_wal);
rollback;
\echo '== 367 tables by rows written since reset (table, ins, upd, del, MB)'
begin transaction read only;
set local statement_timeout = '40s';
select relname, n_tup_ins, n_tup_upd, n_tup_del, pg_total_relation_size(relid) / 1000000 from pg_stat_user_tables order by n_tup_ins + n_tup_upd + n_tup_del desc limit 25;
rollback;
\echo '== 211 turo pages inspected'
begin transaction read only;
set local statement_timeout = '40s';
select path, state, last_crawl::date::text from app.gsc_url_inspection where path like '%turo%' limit 20;
rollback;
\echo '== 211 page totals rows and window'
begin transaction read only;
set local statement_timeout = '40s';
select count(*), min(window_start)::text, max(window_end)::text, (select count(*) from app.gsc_page_queries where page like '%turo%') from app.gsc_page_totals;
rollback;
\echo '== 211 the 2015 CTS share of requests by month'
begin transaction read only;
set local statement_timeout = '40s';
select to_char(b.created_at, 'YYYY-MM'), count(*), count(*) filter (where v.model ilike '%cts%') from bookings b join vehicles v on v.id = b.vehicle_id where b.created_at > '2026-08-01' group by 1 order by 1;
rollback;
\echo '== 079 the 5xx pages: found on day, pinged, checked since'
begin transaction read only;
set local statement_timeout = '40s';
select inspected_at::date::text, count(*), count(live_ok_at), count(*) filter (where last_crawl > now() - interval '7 days') from app.gsc_url_inspection where state ~* '5xx' group by 1 order by 1;
rollback;
\echo '== 079 the 5xx pages by last crawl day'
begin transaction read only;
set local statement_timeout = '40s';
select last_crawl::date::text, count(*) from app.gsc_url_inspection where state ~* '5xx' group by 1 order by 1 desc limit 12;
rollback;
\echo '== 402 Admin devices that got a push in the last 2 days (person rank, devices)'
begin transaction read only;
set local statement_timeout = '40s';
select dense_rank() over (order by s.user_id), count(distinct s.device), count(*) from push_subscriptions s join user_roles r on r.user_id = s.user_id and r.role = 'admin' where s.last_sent_at > now() - interval '2 days' and s.refusals = 0 group by s.user_id;
rollback;
\echo '== 715 site calls statuses (status, outcome, n, last)'
begin transaction read only;
set local statement_timeout = '40s';
select status::text, outcome::text, count(*), max(created_at)::date::text from outbound_calls where created_at > now() - interval '14 days' group by 1, 2 order by 3 desc;
rollback;
\echo '== 715 calls out by day in Quo or the site (day, out, in)'
begin transaction read only;
set local statement_timeout = '40s';
select started_at::date::text, count(*) filter (where direction = 'out'), count(*) filter (where direction = 'in') from phone_activity where kind = 'call' and started_at > now() - interval '7 days' group by 1 order by 1;
rollback;
\echo '== 1038 demo accounts previewed (n accounts, starts, by people)'
begin transaction read only;
set local statement_timeout = '40s';
select count(distinct after ->> 'target_user_id'), count(*), count(distinct actor_user_id) from audit_log where action = 'view_as_start' and at > '2026-12-12';
rollback;
\echo '== 1038 keys'
begin transaction read only;
set local statement_timeout = '40s';
select string_agg(distinct k, ',') from audit_log a, jsonb_object_keys(coalesce(a.after, '{}'::jsonb)) k where a.action = 'view_as_start' and at > '2026-12-12';
rollback;
\echo '== 1228 failed texts by reason, 24 h'
begin transaction read only;
set local statement_timeout = '40s';
select left(coalesce(status_reason, last_error, ''), 80), count(*) from phone_outbox where status = 'failed' and created_at > now() - interval '24 hours' group by 1 order by 2 desc limit 8;
rollback;
\echo '== 1228 oldest wait of a sent text since Quo came back'
begin transaction read only;
set local statement_timeout = '40s';
select count(*), round(max(extract(epoch from sent_at - created_at)) / 60) from phone_outbox where status = 'sent' and created_at > now() - interval '2 days';
rollback;
\echo '== 1280 lead_reply by code and by a person'
begin transaction read only;
set local statement_timeout = '40s';
select code, status::text, count(*), max(created_at)::text from notification_outbox where code in ('lead_reply', 'sales_lead_reply') and created_at > '2026-12-22 21:00' group by 1, 2;
rollback;
\echo '== 1041 open Plate needed To dos for cars that no longer need one'
begin transaction read only;
set local statement_timeout = '40s';
select count(*), count(*) filter (where not exists (select 1 from vehicles v where v.id = t.vehicle_id and app.plate_needed(v))) from tasks t where task_type = 'plate_needed' and status = 'open';
rollback;
\echo '== 551 cars missing an oil change by owner kind'
begin transaction read only;
set local statement_timeout = '40s';
select v.supply_type::text, count(*), count(*) filter (where v.created_at < now() - interval '14 days') from vehicles v where v.status in ('available','on_rent') and not coalesce(v.is_sample,false) and v.supply_type is distinct from 'partner' and not exists (select 1 from vehicle_service_items i where i.vehicle_id = v.id and i.item_code = 'oil_filter' and (i.stated_next_due_km is not null or i.next_due_km is not null or i.next_due_on is not null)) group by 1;
rollback;
\echo '== 551 which fields exist on those cars (km interval set, last service)'
begin transaction read only;
set local statement_timeout = '40s';
select item_code, count(*), count(*) filter (where next_due_km is not null), count(*) filter (where stated_next_due_km is not null) from vehicle_service_items group by 1 order by 2 desc limit 6;
rollback;
\echo '== 551 a renter or handover odometer on the 15'
begin transaction read only;
set local statement_timeout = '40s';
select count(*) from vehicles v where v.status in ('available','on_rent') and not coalesce(v.is_sample,false) and v.supply_type is distinct from 'partner' and exists (select 1 from vehicle_service_items i where i.vehicle_id = v.id);
rollback;
\echo '== 1022 open older than 14 days by type'
begin transaction read only;
set local statement_timeout = '40s';
select task_type, count(*) from tasks where status = 'open' and created_at < now() - interval '14 days' group by 1 order by 2 desc limit 40;
rollback;
\echo '== 1022 To dos per person with more than one conversation To do (types together)'
begin transaction read only;
set local statement_timeout = '40s';
select string_agg(distinct task_type, '+'), count(*) from tasks t where t.status = 'open' and coalesce(t.renter_id, t.booking_id) in (select coalesce(renter_id, booking_id) from tasks where status = 'open' and task_type in ('agent_handback','auto_reply_handoff','visitor_follow_up','chat_contact') and coalesce(renter_id, booking_id) is not null group by 1 having count(*) > 1) group by coalesce(t.renter_id, t.booking_id) limit 15;
rollback;
