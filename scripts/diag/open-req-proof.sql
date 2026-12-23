\set QUIET on
\pset format unaligned
\pset tuples_only on
\pset fieldsep ' | '
\echo '== 121 to dos for unmatched e-Transfers older than 3 days (receipts, with an open To do)'
begin transaction read only;
set local statement_timeout = '40s';
select count(*), count(*) filter (where exists (select 1 from tasks t where t.status in ('open','in_progress','waiting') and (t.id = any(r.todo_task_ids) or t.related_id = r.id))) from etransfer_receipts r where status = 'unmatched' and sent_at < now() - interval '3 days';
rollback;
\echo '== 551 live cars (no oil due, no odometer, all) and roll-up open'
begin transaction read only;
set local statement_timeout = '40s';
with v as (select v.* from vehicles v where v.status in ('available','on_rent') and not coalesce(v.is_sample,false) and v.supply_type is distinct from 'partner') select count(*) filter (where not exists (select 1 from vehicle_service_items i where i.vehicle_id = v.id and i.item_code = 'oil_filter' and (i.stated_next_due_km is not null or i.next_due_km is not null or i.next_due_on is not null))), count(*) filter (where odometer_km is null), count(*), (select count(*) from tasks where task_type = 'car_readings_missing' and status = 'open'), count(*) filter (where odometer_km is null and created_at < now() - interval '7 days') from v;
rollback;
\echo '== 785 google 5xx by hour, last 48 h (hour, e5xx, busy, down, app, hits)'
begin transaction read only;
set local statement_timeout = '40s';
select to_char(date_trunc('hour', minute),'MM-DD HH24'), sum(e5xx), sum(busy), sum(down), sum(app), sum(hits) from crawler_minutes where engine ilike 'google%' and minute > now() - interval '48 hours' group by 1 having sum(e5xx) > 0 order by 1;
rollback;
\echo '== 785 paths'
begin transaction read only;
set local statement_timeout = '40s';
select left(paths::text, 200) from crawler_minutes where engine ilike 'google%' and e5xx > 0 and minute > now() - interval '48 hours' limit 5;
rollback;
\echo '== 1022 open: people with more than one open conversation To do (subjects, To dos)'
begin transaction read only;
set local statement_timeout = '40s';
select count(*), coalesce(sum(n), 0) from (select coalesce(t.renter_id::text, t.booking_id::text, t.related_id::text) k, count(*) n from tasks t where t.status = 'open' and t.task_type in ('agent_handback','auto_reply_handoff','visitor_follow_up','chat_contact','renter_message','capture_follow_up','expiring_booking_lead','offer_pickup_passed','expired_offer_lead','reoffer_booking','request_open_to_sales') group by 1 having count(*) > 1) x;
rollback;
\echo '== 1022 open by age (total, 2 days, 3-14 days, older)'
begin transaction read only;
set local statement_timeout = '40s';
select count(*), count(*) filter (where created_at > now() - interval '2 days'), count(*) filter (where created_at between now() - interval '14 days' and now() - interval '2 days'), count(*) filter (where created_at < now() - interval '14 days') from tasks where status = 'open';
rollback;
\echo '== 1022 closed per day by who (day, person, system)'
begin transaction read only;
set local statement_timeout = '40s';
select completed_at::date::text, count(*) filter (where completed_by is not null), count(*) filter (where completed_by is null) from tasks where completed_at > now() - interval '7 days' group by 1 order by 1;
rollback;
\echo '== 063 interviews by week (week, sent, submitted, reminded, expired)'
begin transaction read only;
set local statement_timeout = '40s';
select date_trunc('week', sent_at)::date::text, count(*), count(submitted_at), count(*) filter (where reminders_sent > 0), count(*) filter (where state = 'expired') from ai_interviews where sent_at is not null group by 1 order by 1 desc limit 10;
rollback;
\echo '== 063 referrals to Sales (referred, prefilled)'
begin transaction read only;
set local statement_timeout = '40s';
select count(*), count(*) filter (where nullif(full_name,'') is not null and nullif(email,'') is not null) from job_applications where referred_from is not null;
rollback;
\echo '== 503 settings newest first (from, auto hire sales, mark)'
begin transaction read only;
set local statement_timeout = '40s';
select effective_from::date::text, hiring_auto_hire_sales, hiring_auto_hire_mark from program_settings order by effective_from desc limit 4;
rollback;
\echo '== 503 interviews scored by recommendation since Dec 1 (rec, n, live call)'
begin transaction read only;
set local statement_timeout = '40s';
select recommendation::text, count(*), count(live_call_at) from ai_interviews where scored_at > '2026-12-01' group by 1;
rollback;
\echo '== 503 roles with a finished interview'
begin transaction read only;
set local statement_timeout = '40s';
select count(distinct role_id), (select count(*) from hiring_roles) from ai_interviews where submitted_at is not null;
rollback;
\echo '== 079 url inspection by bucket and state'
begin transaction read only;
set local statement_timeout = '40s';
select bucket, state, count(*), max(inspected_at)::date::text from app.gsc_url_inspection group by 1, 2 order by 3 desc limit 20;
rollback;
\echo '== 079 errors per day (day, inspected, errors)'
begin transaction read only;
set local statement_timeout = '40s';
select at::date::text, max(inspected), max(errors) from app.gsc_coverage_log where at > now() - interval '32 days' group by 1 order by 1;
rollback;
\echo '== 211 turo pages in Search Console'
begin transaction read only;
set local statement_timeout = '40s';
select path, impressions, clicks, round(position::numeric, 1) from app.gsc_page_totals where path like '%turo%' order by impressions desc limit 12;
rollback;
\echo '== 211 share of requests of the most requested car by month (month, requests, top car share pct)'
begin transaction read only;
set local statement_timeout = '40s';
select m, sum(n), round(100.0 * max(n) / sum(n), 1) from (select to_char(created_at, 'YYYY-MM') m, vehicle_id, count(*) n from bookings where created_at > '2026-08-01' and vehicle_id is not null group by 1, 2) x group by 1 order by 1;
rollback;
\echo '== 235 cash deposits at handover; any deposit kind'
begin transaction read only;
set local statement_timeout = '40s';
select count(*) filter (where kind = 'deposit_offline' and details ->> 'method' = 'cash'), count(*) filter (where kind = 'deposit_offline'), count(*) from handover_resolutions;
rollback;
\echo '== 367 photo shrink levels (level, n, MB)'
begin transaction read only;
set local statement_timeout = '40s';
select shrink_level, count(*), round(sum(byte_size) / 1e6) from vehicle_photos where replaced_at is null group by 1 order by 1;
rollback;
\echo '== 367 stored files by bucket (n, MB)'
begin transaction read only;
set local statement_timeout = '40s';
select bucket_id, count(*), round(sum((metadata ->> 'size')::numeric) / 1e6) from storage.objects group by 1 order by 3 desc nulls last limit 12;
rollback;
\echo '== 367 WAL since stats reset (GB a day)'
begin transaction read only;
set local statement_timeout = '40s';
select round((wal_bytes / 1e9 / greatest(extract(epoch from now() - stats_reset) / 86400, 0.01))::numeric, 2), stats_reset::date::text from pg_stat_wal;
rollback;
\echo '== 402 alert rules on; Admins with 2 or more devices'
begin transaction read only;
set local statement_timeout = '40s';
select (select count(*) from staff_alert_rules where enabled), (select count(*) from (select s.user_id from push_subscriptions s join user_roles r on r.user_id = s.user_id and r.role = 'admin' where s.refusals = 0 group by 1 having count(distinct s.device) >= 2) x), (select count(distinct s.user_id) from push_subscriptions s join user_roles r on r.user_id = s.user_id and r.role = 'admin');
rollback;
\echo '== 523 unanswered now by channel and age (channel, n, over a day)'
begin transaction read only;
set local statement_timeout = '40s';
select channel, count(*), count(*) filter (where at < now() - interval '1 day') from (select to_jsonb(u) ->> 'channel' channel, coalesce(to_jsonb(u) ->> 'at', to_jsonb(u) ->> 'since', to_jsonb(u) ->> 'last_at')::timestamptz at from app.unanswered_rows(now()) u) x group by 1;
rollback;
\echo '== 523 text threads whose last message is theirs, never answered (all, last 30 days)'
begin transaction read only;
set local statement_timeout = '40s';
select count(*), count(*) filter (where last_at > now() - interval '30 days') from phone_threads where last_direction = 'in' and not coalesce(automated, false) and staff_user_id is null and opted_out_at is null and answered_mark_at is null;
rollback;
\echo '== 715 site calls by day (day, calls, failed)'
begin transaction read only;
set local statement_timeout = '40s';
select created_at::date::text, count(*), count(*) filter (where status::text ~ '(fail|error)') from outbound_calls where created_at > now() - interval '8 days' group by 1 order by 1;
rollback;
\echo '== 784 staff not in the team chat'
begin transaction read only;
set local statement_timeout = '40s';
select count(*) from users u where exists (select 1 from user_roles r where r.user_id = u.id and r.role::text in ('va','field','staff')) and app.team_chat_missing(u.id);
rollback;
\echo '== 811 disputes by status'
begin transaction read only;
set local statement_timeout = '40s';
select status::text, count(*) from disputes group by 1;
rollback;
\echo '== 931 AI calls last 48 h (purpose, model, ok, reason, n)'
begin transaction read only;
set local statement_timeout = '40s';
select purpose, model, ok, left(coalesce(reason, ''), 70), count(*) from app.ai_served where at > now() - interval '48 hours' group by 1, 2, 3, 4 order by 5 desc limit 25;
rollback;
\echo '== 978 general invoices; claims'
begin transaction read only;
set local statement_timeout = '40s';
select (select count(*) from partner_invoices where kind = 'general'), (select count(*) from company_claims);
rollback;
\echo '== 987 booking files by role; views'
begin transaction read only;
set local statement_timeout = '40s';
select coalesce(uploaded_role::text, 'none'), count(*), count(distinct booking_id), (select count(*) from booking_file_views) from booking_files group by 1;
rollback;
\echo '== 1038 demo previews in the audit log (action, n, last)'
begin transaction read only;
set local statement_timeout = '40s';
select action, count(*), max(at)::date::text from audit_log where action ~ 'view_as' and at > '2026-12-12' group by 1;
rollback;
\echo '== 1041 cars with no plate (n, over 7 days old) and by supply'
begin transaction read only;
set local statement_timeout = '40s';
select v.supply_type::text, v.status::text, count(*), count(*) filter (where v.created_at < now() - interval '7 days') from vehicles v where app.plate_needed(v) group by 1, 2;
rollback;
\echo '== 1145 leads unanswered over 15 min by channel (n, over 2 h)'
begin transaction read only;
set local statement_timeout = '40s';
select channel, count(*), count(*) filter (where received_at < now() - interval '2 hours') from app.lead_unanswered(now(), 15) group by 1;
rollback;
\echo '== 1145 texts: reply after a lead text, last 3 days (inbound threads, any reply, within a minute)'
begin transaction read only;
set local statement_timeout = '40s';
select count(*), count(r.at), count(*) filter (where r.at < x.at + interval '70 seconds') from (select distinct on (a.thread_id) a.thread_id, a.started_at at from phone_activity a join phone_threads t on t.id = a.thread_id where a.kind = 'text' and a.direction = 'in' and a.started_at > now() - interval '3 days' and t.staff_user_id is null and not coalesce(t.automated, false) order by a.thread_id, a.started_at) x left join lateral (select min(o.started_at) at from phone_activity o where o.thread_id = x.thread_id and o.direction = 'out' and o.started_at > x.at) r on true;
rollback;
\echo '== 1202 photos: AI views live by status'
begin transaction read only;
set local statement_timeout = '40s';
select status::text, count(*), count(distinct vehicle_id) from vehicle_photos where ai_generated and replaced_at is null group by 1;
rollback;
\echo '== 447 interior photos on published cars (cars, with 3 or more interior shots)'
begin transaction read only;
set local statement_timeout = '40s';
select count(*), count(*) filter (where n >= 3) from (select v.id, count(p.id) filter (where not app.photo_is_exterior(p.shot_type)) n from vehicles v left join vehicle_photos p on p.vehicle_id = v.id and p.is_public and p.replaced_at is null and p.status::text = 'approved' where v.status in ('available','on_rent') and not coalesce(v.is_sample,false) group by 1) x;
rollback;
\echo '== 324 published cars (all, with a cover, with a cutout)'
begin transaction read only;
set local statement_timeout = '40s';
select count(*), count(*) filter (where exists (select 1 from vehicle_photos p where p.vehicle_id = v.id and p.replaced_at is null and p.is_public)), count(*) filter (where exists (select 1 from vehicle_photos p where p.vehicle_id = v.id and p.replaced_at is null and p.cutout is not null)) from vehicles v where v.status in ('available','on_rent') and not coalesce(v.is_sample,false);
rollback;
\echo '== 1220 agent is an owner name'
begin transaction read only;
set local statement_timeout = '40s';
select 'agent' = any(app.owner_names()), exists (select 1 from phone_outbox where created_at > '2026-12-19' and body ~* '\magent\M'), app.without_owner_names('Your agent will call you', 'our team');
rollback;
\echo '== 1227 connector reopens (ok, n)'
begin transaction read only;
set local statement_timeout = '40s';
select ok, count(*) from api_calls where tool = 'reopen_offer' and created_at > '2026-12-20' group by 1;
rollback;
\echo '== 1228 staff texts queued over 15 min; texts sent last 24 h; failed'
begin transaction read only;
set local statement_timeout = '40s';
select count(*) filter (where status = 'queued' and kind = 'staff' and created_at < now() - interval '15 minutes'), count(*) filter (where status = 'sent' and sent_at > now() - interval '24 hours'), count(*) filter (where status = 'failed' and created_at > now() - interval '24 hours') from phone_outbox;
rollback;
\echo '== 1236 partner files by kind; partners that answered availability'
begin transaction read only;
set local statement_timeout = '40s';
select (select count(*) from partner_files where removed_at is null), (select count(*) from partners where availability_method is not null), (select count(*) from partners where status::text = 'active');
rollback;
\echo '== 1275 confirmed pickups since Dec 22 (all, unsigned at 2 h before)'
begin transaction read only;
set local statement_timeout = '40s';
select count(*), (select count(*) from tasks where task_type = 'renter_unsigned_pickup'), (select count(*) from tasks where task_type = 'rental_out_unsigned' and created_at > '2026-12-22') from bookings where pickup_at between '2026-12-22' and now() and status::text in ('confirmed','on_rent','returned') and booking_type::text not in ('insurance');
rollback;
\echo '== 1280 emails to leads by staff (status, n)'
begin transaction read only;
set local statement_timeout = '40s';
select status::text, count(*) from notification_outbox where code in ('lead_reply', 'sales_lead_reply') and created_at > '2026-12-22' group by 1;
rollback;
\echo '== 1283 pay statement emails (code, status, n, last)'
begin transaction read only;
set local statement_timeout = '40s';
select code, status::text, count(*), max(created_at)::date::text from notification_outbox where code = 'staff_pay_statement' group by 1, 2;
rollback;
\echo '== 1283 runs (period, status, people)'
begin transaction read only;
set local statement_timeout = '40s';
select r.period_start::text, r.status::text, count(l.*) from field_pay_runs r left join field_pay_lines l on l.run_id = r.id group by 1, 2 order by 1 desc limit 5;
rollback;
\echo '== 100 fee charge emails'
begin transaction read only;
set local statement_timeout = '40s';
select status::text, count(*) from notification_outbox where code = 'renter_charge_added' group by 1;
rollback;
\echo '== 311 investor library kinds'
begin transaction read only;
set local statement_timeout = '40s';
select kind::text, count(*), max(current_version) from investor_library_items where archived_at is null group by 1;
rollback;
\echo '== 542 open bug reports by status'
begin transaction read only;
set local statement_timeout = '40s';
select status::text, count(*) from bug_reports where status::text in ('new','triaged') group by 1;
rollback;
