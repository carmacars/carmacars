-- 99: REQ-258 (migration 5821): a held backlog of 500 emails is released by priority, within the day's cap, and never more
-- than one backlog email an hour to one person. Fresh email is not held by the pace, nor booking, payment and sign-in email.
-- Fixtures start with "rq258"; every address is example.test.
select test.suite('99 req258 a held email backlog is paced');

create temp table rq258_code as select code from notification_catalogue where audience = 'renter' and has_email and is_enabled and category = 'transactional' order by code limit 1;
update program_settings set notify_daily_cap = 300, cf_email_daily_budget = 100, notify_resend_daily_budget = 100, cf_email_monthly_included = 3000,
       cf_email_enabled = false, email_cloudflare_enabled = false;
-- a day of its own (far ahead); every other email of the suite already gone
-- emails other files left as sent in the far future or stuck sending would count against this day's cap
update notification_outbox set sent_at = timestamptz '2020-01-01' where status = 'sent' and sent_at >= timestamptz '2031-01-01';
update notification_outbox set status = 'sent', sent_at = timestamptz '2020-01-01' where status = 'sending';
create temp table rq258_others as select id, send_after from notification_outbox where status in ('queued', 'delayed');
update notification_outbox o set send_after = timestamptz '2035-01-01' from rq258_others e where e.id = o.id;
create temp table rq258_t as select (date '2031-05-06' + time '09:00') at time zone 'America/Toronto' as t0;
-- 500 held staff notices and digests to 150 people (most have 3 or 4 waiting), priorities 3 to 5, held since the day before
insert into notification_outbox (code, category, priority, audience, to_address, to_name, payload, dedupe_key, status, status_reason, send_after, created_at)
select c.code, 'transactional', 3 + (g % 3), 'renter', 'rq258.p' || (g % 150) || '@example.test', 'Rq ' || g, '{}'::jsonb, 'rq258-' || g,
       'delayed', 'daily email limit', (select t0 from rq258_t) - interval '1 hour', (select t0 from rq258_t) - interval '1 day'
  from rq258_code c, generate_series(1, 500) g;

do $$
declare v_now timestamptz; v_ids uuid[];
begin
  -- the sender claims every 5 minutes for 4 hours
  for k in 0..47 loop
    v_now := (select t0 from rq258_t) + make_interval(mins => k * 5);
    select array_agg(c.id) into v_ids from app.outbox_claim(50, v_now) c;
    update notification_outbox o set status = 'sent', sent_at = v_now, provider_id = 're_rq258-' || o.id where o.id = any (coalesce(v_ids, '{}'));
  end loop;
end $$;

select test.ok('the day''s cap holds: never more than the day''s budget',
  (select count(*) from notification_outbox where dedupe_key like 'rq258-%' and status = 'sent') <= app.email_day_cap((select t0 from rq258_t)),
  (select count(*)::text from notification_outbox where dedupe_key like 'rq258-%' and status = 'sent'));
select test.ok('the backlog goes: some are sent', (select count(*) > 0 from notification_outbox where dedupe_key like 'rq258-%' and status = 'sent'));
select test.eq('paced: nobody gets two backlog emails within an hour',
  (select count(*) from notification_outbox a join notification_outbox b on lower(b.to_address) = lower(a.to_address) and b.id <> a.id
    where a.dedupe_key like 'rq258-%' and b.dedupe_key like 'rq258-%' and a.status = 'sent' and b.status = 'sent'
      and b.sent_at >= a.sent_at and b.sent_at < a.sent_at + interval '1 hour'), 0::bigint);
select test.ok('paced: the rest of a person''s backlog waits, with the reason',
  (select count(*) > 0 from notification_outbox where dedupe_key like 'rq258-%' and status_reason = 'paced: one held email an hour per person'));
select test.eq('priority order: each person''s first email is their most important one',
  (select count(*) from notification_outbox a where a.dedupe_key like 'rq258-%' and a.status = 'sent'
      and a.sent_at = (select min(x.sent_at) from notification_outbox x where x.dedupe_key like 'rq258-%' and x.status = 'sent' and x.to_address = a.to_address)
      and exists (select 1 from notification_outbox y where y.dedupe_key like 'rq258-%' and y.to_address = a.to_address and y.priority < a.priority
                   and (y.status <> 'sent' or y.sent_at > a.sent_at))), 0::bigint);
select test.ok('priority order: staff notices (priority 3) go before the lower classes',
  (select min(sent_at) from notification_outbox where dedupe_key like 'rq258-%' and priority = 3)
  <= (select coalesce(min(sent_at), 'infinity') from notification_outbox where dedupe_key like 'rq258-%' and priority = 5));
select test.eq('none failed', (select count(*) from notification_outbox where dedupe_key like 'rq258-%' and status = 'failed'), 0::bigint);

-- fresh email to someone who just got a backlog email is not held by the pace
insert into notification_outbox (code, category, priority, audience, to_address, to_name, payload, dedupe_key, status, send_after, created_at)
select c.code, 'transactional', 1, 'renter', 'rq258.p1@example.test', 'Rq', '{}'::jsonb, 'rq258f-1', 'queued',
       (select t0 from rq258_t) + interval '4 hours', (select t0 from rq258_t) + interval '4 hours' from rq258_code c;
select app.email_backlog_pace((select t0 from rq258_t) + interval '4 hours 1 minute');
select test.eq('a fresh email is never paced', (select status || ':' || coalesce(status_reason, '') from notification_outbox where dedupe_key = 'rq258f-1'), 'queued:');
-- a held backlog of booking, payment or sign-in email (transactional, priority 1 and 2) is never paced, even two to one person
insert into notification_outbox (code, category, priority, audience, to_address, to_name, payload, dedupe_key, status, status_reason, send_after, created_at)
select c.code, 'transactional', 1 + (g % 2), 'renter', 'rq258.p1@example.test', 'Rq', '{}'::jsonb, 'rq258b-' || g, 'delayed', 'daily email limit',
       (select t0 from rq258_t) + interval '4 hours', (select t0 from rq258_t) - interval '1 day' from rq258_code c, generate_series(1, 3) g;
select app.email_backlog_pace((select t0 from rq258_t) + interval '4 hours 2 minutes');
select test.eq('booking, payment and sign-in email is never paced', (select count(*) from notification_outbox where dedupe_key like 'rq258b-%' and status_reason like 'paced%'), 0::bigint);

update notification_outbox o set send_after = e.send_after from rq258_others e where e.id = o.id;
delete from notification_outbox where dedupe_key like 'rq258%';
select test.eq('grants: the browser roles cannot run the pace',
  has_function_privilege('anon', 'app.email_backlog_pace(timestamptz)', 'execute') or has_function_privilege('authenticated', 'app.email_backlog_pace(timestamptz)', 'execute'), false);
