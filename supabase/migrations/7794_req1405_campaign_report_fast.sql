-- 7794 (REQ-1405, Dec 26 2026): Admin, Email campaigns still needed more than 10 seconds after 7791. Its report read every
-- email of the last 37 days nine times for each kind of email. It reads them once now; the figures are the same.
create or replace function app.marketing_email_report(p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'pg_temp'
AS $function$
  with o as (
    select x.code, x.status, x.status_reason, x.created_at, x.sent_at
      from notification_outbox x
     where coalesce(x.channel, 'email') = 'email' and (x.created_at > p_now - interval '37 days' or x.sent_at > p_now - interval '37 days')
  ), a as (
    -- one pass over the emails for every code (before: nine passes for each code)
    select o.code,
           count(*) filter (where o.created_at > p_now - interval '7 days') as made_7d,
           count(*) filter (where o.status = 'sent' and o.sent_at > p_now - interval '7 days') as sent_7d,
           count(*) filter (where o.status in ('queued', 'delayed', 'sending')) as waiting,
           count(*) filter (where o.created_at > p_now - interval '7 days' and o.status in ('skipped', 'suppressed', 'failed')) as not_sent_7d,
           count(*) filter (where o.created_at > p_now - interval '7 days'
                              and (o.status = 'suppressed' or (o.status = 'skipped' and coalesce(o.status_reason, '') ~* 'unsubscrib|suppress'))) as opted_out_7d,
           count(*) filter (where o.status = 'sent' and o.sent_at <= p_now - interval '7 days') as sent_before,
           max(o.sent_at) filter (where o.status = 'sent') as last_sent_at
      from o group by o.code
  ), y as (
    select distinct on (o.code) o.code, o.status_reason as top_reason
      from o where o.created_at > p_now - interval '7 days' and o.status in ('skipped', 'failed') and coalesce(o.status_reason, '') !~* 'unsubscrib|suppress'
     group by o.code, o.status_reason order by o.code, count(*) desc, o.status_reason
  ), w as (
    select m.code, count(*) as n from marketing_campaigns m join marketing_campaign_sends s on s.campaign_id = m.id and s.status = 'waiting'
     where m.status = 'sending' group by m.code
  ), c as (
    select c.code, c.subject, c.is_enabled, c.emitted_by, c.timing, coalesce(a.made_7d, 0) as made_7d, coalesce(a.sent_7d, 0) as sent_7d,
           coalesce(a.waiting, 0) as waiting, coalesce(a.not_sent_7d, 0) as not_sent_7d, coalesce(a.opted_out_7d, 0) as opted_out_7d, y.top_reason,
           coalesce(a.sent_before, 0) as sent_before, a.last_sent_at, coalesce(w.n, 0) as campaign_waiting
      from notification_catalogue c left join a on a.code = c.code left join y on y.code = c.code left join w on w.code = c.code
     where c.has_email and (c.category = 'marketing' or c.in_marketing_report)
  ), f as (
    select c.*,
           case when not c.is_enabled then 'Switched off in the email catalogue.'
                when c.made_7d > c.opted_out_7d and c.sent_7d = 0 and c.waiting = 0
                  then format('Made %s in the last 7 days, none sent: %s.', c.made_7d, coalesce(c.top_reason, 'no reason recorded'))
                when c.campaign_waiting > 0 and c.sent_7d = 0 then format('%s campaign emails waiting, none sent in 7 days.', c.campaign_waiting)
                when c.code = 'marketing_weekly' and (app.settings()).marketing_weekly_enabled and c.sent_7d = 0 then 'The weekly email is on and sent none this week.'
                when c.made_7d = 0 and c.sent_before > 0 and c.code <> 'marketing_greeting' then 'Sent in the 30 days before, nothing made in the last 7: check what sends it.' end as flag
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
$function$;
