-- 99: REQ-665 (migration 5825): the backlink and web presence job runs weekly, writes the week's work list and run, puts
-- the steps that need the owner's accounts on one Admin To do, and keeps a log of the links made each week.
-- Fixtures start with "rq665"; test data only.
select test.suite('99 req665 backlinks and web presence on a schedule');

select test.mk_user('rq665_admin', 'admin');
select test.mk_user('rq665_sales', 'va', 'sales');
select test.mk_renter('rq665_r');
select test.mk_owner('rq665_owner');
insert into partners (owner_id, business_name, status) values (test.id('owner:rq665_owner'), 'Rq665 Rentals', 'active');
-- a referral partner with the same business name: its own ask
insert into referral_partners (kind, business_name, referral_code) values ('body_shop', 'Rq665 Rentals', 'RQ665SAME');
create temp table rq665_t as select (date '2031-06-02' + time '09:00') at time zone 'America/Toronto' as t0;  -- a Monday

select test.ok('the work list starts with the business profiles and directories', (select count(*) >= 10 from web_presence_targets where kind in ('profile', 'directory')));
select test.ok('it runs', app.job_web_presence((select t0 from rq665_t)) like 'week 2031-06-02:%');
select test.eq('it adds a backlink ask for each active partner', (select kind || ':' || owner_step from web_presence_targets where name = 'Link from Rq665 Rentals' and source = 'partner'), 'backlink:false');
select test.eq('a referral partner with the same name gets its own ask (not dropped)',
  (select string_agg(source, ',' order by source) from web_presence_targets where name = 'Link from Rq665 Rentals'), 'partner,referral');
select test.eq('the week''s run is written', (select count(*) from web_presence_runs where week_of = date '2031-06-02'), 1::bigint);
select test.eq('the week''s work list is logged', (select count(*) from web_presence_log where week_of = date '2031-06-02' and outcome = 'work_list'),
  (select count(*) from web_presence_targets where status in ('todo', 'owner')));
select test.ok('the steps that need the owner''s accounts are on one Admin To do',
  (select detail like '%Google Business Profile%' from tasks where dedupe_key = 'web_presence_owner' and status = 'open' and queue = 'admin'));
select test.ok('the backlink asks are on a Sales To do for the week',
  (select detail like '%Rq665 Rentals%' from tasks where dedupe_key = 'web_presence_work:2031-06-02' and queue = 'sales'));
select test.eq('once a week: a second run that week does nothing', app.job_web_presence((select t0 from rq665_t) + interval '1 hour'), 'already ran this week');

-- outcomes: Sales records a live link, the Admin one that needs the owner
select app.door(test.id('rq665_sales'), 'aal1', 'va_do', 'web_presence_save',
  jsonb_build_object('id', (select id from web_presence_targets where name = 'Link from Rq665 Rentals' and source = 'partner'), 'outcome', 'live', 'live_url', 'https://rq665.example.test/partners'));
select test.eq('a live link is kept on the target', (select status || ':' || live_url from web_presence_targets where name = 'Link from Rq665 Rentals' and source = 'partner'), 'live:https://rq665.example.test/partners');
select test.eq('and logged for the week', (select count(*) from web_presence_log where outcome = 'live' and url = 'https://rq665.example.test/partners'), 1::bigint);
select test.throws('live needs the link', format($$select app.web_presence_save(%L, jsonb_build_object('id', %L, 'outcome', 'live'))$$,
  test.id('rq665_admin'), (select id from web_presence_targets where name = 'Bing Places for Business')), '%page with the link%');
select app.door(test.id('rq665_admin'), 'aal2', 'admin_do', 'web_presence_save', jsonb_build_object('name', 'Rq665 Directory', 'kind', 'directory', 'url', 'https://rq665dir.example.test/', 'steps', 'Add the free CarmaCars listing there.'));
select test.eq('Admin or Sales add a target', (select count(*) from web_presence_targets where name = 'Rq665 Directory'), 1::bigint);
select test.throws('a renter may not', format($$select app.web_presence_save(%L, '{"name": "x"}'::jsonb)$$, test.id('rq665_r')), '%Admin or Sales only%');

-- the weekly log the Admin reads: links made per week
update web_presence_log set week_of = date '2031-06-02' where url = 'https://rq665.example.test/partners';
select test.eq('the page lists the week with its links',
  (select w -> 'links' -> 0 ->> 'url' from jsonb_array_elements(app.door(test.id('rq665_admin'), 'aal2', 'admin_read', 'web_presence', '{}'::jsonb) -> 'weeks') w
    where w ->> 'week_of' = '2031-06-02'), 'https://rq665.example.test/partners');
select test.ok('Sales reads it too', jsonb_array_length(app.door(test.id('rq665_sales'), 'aal1', 'va_read', 'web_presence', '{}'::jsonb) -> 'targets') > 0);
select app.job_web_presence((select t0 from rq665_t) + interval '7 days');
select test.eq('the next week''s run counts the links made the week before', (select live_last_week from web_presence_runs where week_of = date '2031-06-09'), 1);

select test.eq('grants: the browser roles run none of the new functions',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and p.proname in ('job_web_presence', 'web_presence_read', 'web_presence_save')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0::bigint);
set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', test.id('rq665_r'), 'role', 'authenticated')::text, false);
select test.ok('a renter''s session reads none of the tables',
  test.visible($q$select 1 from web_presence_targets$q$) <= 0 and test.visible($q$select 1 from web_presence_log$q$) <= 0 and test.visible($q$select 1 from web_presence_runs$q$) <= 0);
reset role;
select set_config('request.jwt.claims', '', false);
