-- 99 (REQ-1464, 7860): a milestone of visitors at once or of requests in a day is told to Admin once.
select test.suite('99 milestones');
delete from milestone_hits where true;
select test.mk_user('ms_admin', 'admin');
-- a day of its own, far from any other test's sessions
create function pg_temp.t(p_after interval default '0') returns timestamptz language sql as $$ select timestamptz '2028-03-07 14:00 America/Toronto' + p_after $$;
create function pg_temp.visitors(p_n integer, p_tag text, p_exclude text default null) returns void language sql as $$
  insert into visitor_sessions (id, visitor_id, started_at, last_seen_at, exclude_reason)
  select gen_random_uuid(), test.id('vis:' || p_tag || g), pg_temp.t('-1 minute'), pg_temp.t(), p_exclude from generate_series(1, p_n) g $$;
create function pg_temp.told() returns text language sql as $$ select coalesce(string_agg(metric || ':' || step, ' ' order by metric, step), '') from milestone_hits where day = date '2028-03-07' $$;

select pg_temp.visitors(9, 'a'); select pg_temp.visitors(5, 'bot', 'bot');
select test.eq('bots are not visitors', (app.counts_now(pg_temp.t()) ->> 'live_now')::integer, 9);
select test.eq('below the first step nobody is told', app.job_milestones(pg_temp.t()), 0);
select pg_temp.visitors(1, 'b');
select test.eq('the tenth is told', app.job_milestones(pg_temp.t()), 1);
select test.eq('once', app.job_milestones(pg_temp.t('30 seconds')), 0);
select pg_temp.visitors(45, 'c');
select test.eq('a jump past 25 and 50 is one message', app.job_milestones(pg_temp.t('1 minute')), 1);
select test.eq('at the highest step', pg_temp.told(), 'live:10 live:50');
select test.ok('the words', exists (select 1 from app_events where payload ->> 'rule' = 'win_visitors_live' and payload ->> 'alert_title' = 'Milestone: 50 visitors on the site at once' and payload ->> 'alert_body' = '55 people are on the site now.'));
update visitor_sessions set ended_at = pg_temp.t() where visitor_id in (select test.id('vis:c' || g) from generate_series(1, 45) g);
select test.eq('a smaller crowd later the same day is not told again', app.job_milestones(pg_temp.t('2 minutes')), 0);

select test.mk_owner('ms_own'); select test.mk_vehicle('ms_car', 'ms_own'); select test.mk_renter('ms_ren');
do $$ begin
  for i in 1..10 loop
    perform test.mk_booking('CC-MS' || i, 'ms_car', 'ms_ren', '2028-04-' || lpad((i * 2)::text, 2, '0') || ' 10:00', '2028-04-' || lpad((i * 2 + 1)::text, 2, '0') || ' 10:00',
      'cancelled', null, 'standard', null, '2028-03-07 09:00');
  end loop;
end $$;
select test.eq('ten requests made today', (app.counts_now(pg_temp.t('3 minutes')) ->> 'requests_today')::integer, 10);
select test.eq('are told', app.job_milestones(pg_temp.t('3 minutes')), 1);
select test.eq('and yesterday''s do not count tomorrow', (app.counts_now(pg_temp.t('1 day')) ->> 'requests_today')::integer, 0);
select test.ok('signed-in people cannot call it', not has_function_privilege('authenticated', 'public.business_counts()', 'execute') and not has_function_privilege('anon', 'public.business_counts()', 'execute'));
