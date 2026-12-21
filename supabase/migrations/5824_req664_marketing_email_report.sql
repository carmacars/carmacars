-- 5824 (REQ-664, Nov 29): every automated marketing email is checked as sending.
-- The owner: "all of the automated emails for like the rewards program and for leads expiring and offers expiring and
-- discounts expiring and offering them further discounts when they're been on this for a while ... they're all going out
-- properly, right?" Done when: a report shows each marketing email type sent in the last 7 days, or names why not.
--   1. notification_catalogue.in_marketing_report: the marketing emails (category marketing) and the automated nudges
--      the owner named that are sent as transactional (offer reminders and expiry, code and reward expiry, the booking
--      recovery offers).
--   2. app.marketing_email_report: per email type, the last 7 days: made, sent, waiting, not sent and the commonest
--      reason, the last send (an email to someone unsubscribed or suppressed is never a fault); a red flag, with why, on a type that should have sent and did not: switched off, made but
--      none sent, campaign emails waiting with none sent, the weekly email on with none this week, or sent in the 30
--      days before and nothing in the last 7.
--   3. Admin > Marketing > Email campaigns and Sales > Marketing > Email campaigns show it (public.server_marketing_emails,
--      patched from its live definition; campaign titles name the new kinds of 5822). A daily check keeps one Admin To do
--      naming the flagged types and closes it when none is flagged.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '5824: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $f$;

-- ================================================================ 1. which emails the report covers
alter table notification_catalogue add column if not exists in_marketing_report boolean not null default false;
comment on column notification_catalogue.in_marketing_report is 'REQ-664 (5824): an automated nudge sent as transactional that the marketing email report checks too (every category marketing email is in it anyway).';
update notification_catalogue set in_marketing_report = true
 where code in ('renter_offer_reminder', 'renter_offer_expired', 'renter_game_code_reminder', 'renter_game_code_reminder_3d',
                'renter_rewards_expiring', 'renter_rewards_expiring_7d', 'renter_rewards_free_day_ending',
                'renter_recovery_offer', 'renter_recovery_pay', 'renter_recovery_change');

-- ================================================================ 2. the report
create function app.marketing_email_report(p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with o as (
    select x.code, x.status, x.status_reason, x.created_at, x.sent_at
      from notification_outbox x
     where coalesce(x.channel, 'email') = 'email' and (x.created_at > p_now - interval '37 days' or x.sent_at > p_now - interval '37 days')
  ), c as (
    select c.code, c.subject, c.is_enabled, c.emitted_by, c.timing,
           (select count(*) from o where o.code = c.code and o.created_at > p_now - interval '7 days') as made_7d,
           (select count(*) from o where o.code = c.code and o.status = 'sent' and o.sent_at > p_now - interval '7 days') as sent_7d,
           (select count(*) from o where o.code = c.code and o.status in ('queued', 'delayed', 'sending')) as waiting,
           (select count(*) from o where o.code = c.code and o.created_at > p_now - interval '7 days' and o.status in ('skipped', 'suppressed', 'failed')) as not_sent_7d,
           (select count(*) from o where o.code = c.code and o.created_at > p_now - interval '7 days'
               and (o.status = 'suppressed' or (o.status = 'skipped' and coalesce(o.status_reason, '') ~* 'unsubscrib|suppress'))) as opted_out_7d,
           (select o.status_reason from o where o.code = c.code and o.created_at > p_now - interval '7 days' and o.status in ('skipped', 'failed')
               and coalesce(o.status_reason, '') !~* 'unsubscrib|suppress'
             group by o.status_reason order by count(*) desc, o.status_reason limit 1) as top_reason,
           (select count(*) from o where o.code = c.code and o.status = 'sent' and o.sent_at <= p_now - interval '7 days') as sent_before,
           (select max(o.sent_at) from o where o.code = c.code and o.status = 'sent') as last_sent_at,
           (select count(*) from marketing_campaign_sends w join marketing_campaigns m on m.id = w.campaign_id and m.status = 'sending'
             where m.code = c.code and w.status = 'waiting') as campaign_waiting
      from notification_catalogue c
     where c.has_email and (c.category = 'marketing' or c.in_marketing_report)
  ), f as (
    select c.*,
           case when not c.is_enabled then 'Switched off in the email catalogue.'
                when c.made_7d > c.opted_out_7d and c.sent_7d = 0 and c.waiting = 0
                  then format('Made %s in the last 7 days, none sent: %s.', c.made_7d, coalesce(c.top_reason, 'no reason recorded'))
                when c.campaign_waiting > 0 and c.sent_7d = 0 then format('%s campaign emails waiting, none sent in 7 days.', c.campaign_waiting)
                when c.code = 'marketing_weekly' and (app.settings()).marketing_weekly_enabled and c.sent_7d = 0 then 'The weekly email is on and sent none this week.'
                when c.made_7d = 0 and c.sent_before > 0 then 'Sent in the 30 days before, nothing made in the last 7: check what sends it.' end as flag
      from c
  )
  select coalesce(jsonb_agg(jsonb_build_object('code', f.code, 'subject', f.subject, 'enabled', f.is_enabled, 'emitted_by', f.emitted_by, 'timing', f.timing,
           'made_7d', f.made_7d, 'opted_out_7d', f.opted_out_7d, 'sent_7d', f.sent_7d, 'waiting', f.waiting + f.campaign_waiting, 'not_sent_7d', f.not_sent_7d, 'top_reason', f.top_reason,
           'last_sent_at', f.last_sent_at, 'flag', f.flag,
           'why', coalesce(f.flag, case when f.sent_7d > 0 then null
                                        when f.waiting + f.campaign_waiting > 0 then 'Waiting to send within the day''s email budget.'
                                        when f.made_7d > 0 then format('Made %s, all to people who unsubscribed or are suppressed.', f.made_7d)
                                        else 'Nothing triggered it in the last 7 days.' end))
         order by f.flag is null, f.sent_7d desc, f.code), '[]'::jsonb)
    from f
$$;

-- the daily check: one Admin To do while a type is flagged
create function app.marketing_email_check(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_list text;
  n integer;
begin
  select count(*), string_agg(format('%s: %s', x ->> 'code', x ->> 'flag'), '; ')
    into n, v_list
    from jsonb_array_elements(app.marketing_email_report(p_now)) x where x ->> 'flag' is not null;
  if n > 0 then
    insert into tasks (queue, task_type, title, detail, priority, status, dedupe_key)
    values ('admin', 'marketing_email_flags', format('%s marketing email type(s) not sending', n),
            left('Admin > Marketing > Email campaigns, Sent in the last 7 days: ' || v_list, 2000), 'normal', 'open', 'marketing_email_flags')
    on conflict do nothing;
  else
    update tasks set status = 'done', completed_at = p_now, completion_note = 'Every marketing email type is sending.'
     where dedupe_key = 'marketing_email_flags' and status in ('open', 'in_progress', 'waiting');
  end if;
  return n;
end $$;

-- ================================================================ 3. the page
select pg_temp.patch_fn('public.server_marketing_emails(uuid)'::regprocedure,
  $o$'title', case m.kind when 'weekly' then 'Week of ' || app.fmt_day(m.week_of) else 'New car: ' || coalesce(app.vehicle_name(m.vehicle_id), 'a car') end,$o$,
  $n$'title', case m.kind when 'weekly' then 'Week of ' || app.fmt_day(m.week_of)
                                   when 'new_vehicles' then coalesce(m.payload ->> 'headline', 'New cars') || ', ' || app.fmt_day(m.batch_day)
                                   when 'promo' then coalesce((select pc.name from promo_calendar pc where pc.id = m.promo_id), 'Promo') || ', ' || app.fmt_day(m.promo_on)
                                   else 'New car: ' || coalesce(app.vehicle_name(m.vehicle_id), 'a car') end,$n$);
select pg_temp.patch_fn('public.server_marketing_emails(uuid)'::regprocedure,
  $o$from marketing_campaigns m order by m.created_at desc limit 12) q));$o$,
  $n$from marketing_campaigns m order by m.created_at desc limit 12) q),
    'report', app.marketing_email_report(now()));$n$);

revoke all on function app.marketing_email_report(timestamptz), app.marketing_email_check(timestamptz) from public, anon, authenticated;
grant execute on function app.marketing_email_report(timestamptz), app.marketing_email_check(timestamptz) to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('carmacars-marketing-email-check', '20 13 * * *', $q$select app.marketing_email_check()$q$);
  end if;
end $$;
