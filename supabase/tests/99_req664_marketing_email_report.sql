-- 99: REQ-664 (migration 5824): the report of each automated marketing email type, the last 7 days, with a red flag and the
-- reason on a type that should have sent and did not. A week of its own far ahead, so no other file's email counts.
-- Fixtures start with "rq664"; every address is example.test.
select test.suite('99 req664 marketing email report: sent in 7 days, or why not');

select test.mk_user('rq664_admin', 'admin');
select test.mk_user('rq664_sales', 'va', 'sales');
select test.mk_renter('rq664_r');
create temp table rq664_t as select (date '2031-03-10' + time '12:00') at time zone 'America/Toronto' as t0;
create function pg_temp.row(p_code text, p_status text, p_reason text, p_created interval, p_n integer) returns void language sql as $$
  insert into notification_outbox (code, category, priority, audience, to_address, to_name, payload, dedupe_key, status, status_reason, send_after, created_at, sent_at)
  select p_code, c.category, 5, 'renter', 'rq664.' || p_code || g || '@example.test', 'Rq', '{}'::jsonb, 'rq664-' || p_code || '-' || p_status || g,
         p_status, p_reason, (select t0 from rq664_t) + p_created, (select t0 from rq664_t) + p_created,
         case when p_status = 'sent' then (select t0 from rq664_t) + p_created end
    from notification_catalogue c, generate_series(1, p_n) g where c.code = p_code $$;
select pg_temp.row('renter_comeback_1w', 'skipped', 'rq664 template broken', interval '-2 days', 2);
select pg_temp.row('renter_comeback_1m', 'suppressed', 'unsubscribed', interval '-2 days', 2);
select pg_temp.row('renter_promo_expiry_1d', 'sent', null, interval '-1 day', 1);
select pg_temp.row('renter_promo_expiry_3d', 'sent', null, interval '-20 days', 1);
select pg_temp.row('renter_offer_reminder', 'sent', null, interval '-3 days', 3);
update notification_catalogue set is_enabled = false where code = 'renter_review_final';
update program_settings set marketing_weekly_enabled = true;
create temp table rq664_r as select x from jsonb_array_elements(app.marketing_email_report((select t0 from rq664_t))) x;
create function pg_temp.r(p_code text) returns jsonb language sql as $$ select x from rq664_r where x ->> 'code' = p_code $$;

select test.ok('every marketing email type is in it', (select count(*) = (select count(*) from notification_catalogue where has_email and category = 'marketing') from rq664_r x
  join notification_catalogue c on c.code = x ->> 'code' where c.category = 'marketing'));
select test.ok('and the automated nudges sent as transactional (offers, codes and rewards ending, the recovery offers)',
  (select count(*) = 10 from rq664_r x join notification_catalogue c on c.code = x ->> 'code' where c.category <> 'marketing'));
select test.eq('sent: counted, no flag, no reason needed', (select (r ->> 'sent_7d') || ':' || coalesce(r ->> 'flag', 'ok') || ':' || coalesce(r ->> 'why', '') from pg_temp.r('renter_promo_expiry_1d') r), '1:ok:');
select test.eq('a nudge sent as transactional is counted too', (pg_temp.r('renter_offer_reminder') ->> 'sent_7d')::int, 3);
select test.eq('made but none sent: flagged with the commonest reason', pg_temp.r('renter_comeback_1w') ->> 'flag', 'Made 2 in the last 7 days, none sent: rq664 template broken.');
select test.eq('made only for people who unsubscribed: not a fault, said why', (select coalesce(r ->> 'flag', 'ok') || ':' || (r ->> 'why') from pg_temp.r('renter_comeback_1m') r),
  'ok:Made 2, all to people who unsubscribed or are suppressed.');
select test.eq('sent before and nothing this week: flagged', pg_temp.r('renter_promo_expiry_3d') ->> 'flag', 'Sent in the 30 days before, nothing made in the last 7: check what sends it.');
select test.eq('switched off: flagged', pg_temp.r('renter_review_final') ->> 'flag', 'Switched off in the email catalogue.');
select test.eq('the weekly email on and none this week: flagged', pg_temp.r('marketing_weekly') ->> 'flag', 'The weekly email is on and sent none this week.');
select test.ok('nothing triggered and nothing before: named, not flagged',
  (select count(*) > 0 from rq664_r where x ->> 'flag' is null and x ->> 'why' = 'Nothing triggered it in the last 7 days.'));
select test.eq('flagged types come first', (select x ->> 'flag' is not null from rq664_r limit 1), true);

-- the daily check: one Admin To do while a type is flagged
select test.ok('the check counts the flagged types', app.marketing_email_check((select t0 from rq664_t)) >= 4);
select test.ok('one Admin To do names them', (select detail like '%renter_comeback_1w%' from tasks where dedupe_key = 'marketing_email_flags' and status = 'open'));

-- the pages: Admin and Sales read it
select test.ok('Admin > Marketing > Email campaigns carries the report', jsonb_array_length(public.server_marketing_emails(test.id('rq664_admin')) -> 'report') > 0);
select test.ok('Sales > Marketing > Email campaigns too', jsonb_array_length(public.server_marketing_emails(test.id('rq664_sales')) -> 'report') > 0);
select test.throws('customer service may not', $$select public.server_marketing_emails(test.id('rq664_cs'))$$, '%Admin or Sales only%');

update notification_catalogue set is_enabled = true where code = 'renter_review_final';
delete from notification_outbox where dedupe_key like 'rq664-%';
update tasks set status = 'cancelled' where dedupe_key = 'marketing_email_flags' and status = 'open';
select test.eq('grants: the browser roles run neither function',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and p.proname in ('marketing_email_report', 'marketing_email_check')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0::bigint);
