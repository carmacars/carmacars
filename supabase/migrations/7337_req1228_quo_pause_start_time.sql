-- 7337 (REQ-1228; test: supabase/tests/99_r50h2_texts_recover.sql): the site check "Texts: Quo account" said
-- "since <time>" with the time of the latest refused probe (quo_failed_at moves every 30 minutes), so an outage of
-- days read as minutes old. It now says when the check started failing, or the refusal time on the first round.
create or replace function app.quo_credits_detail(p_now timestamptz default now()) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select format('Quo refuses every text since %s: %s. %s texts wait (the oldest since %s); the next probe text goes within %s minutes.',
           to_char(coalesce((select c.failing_since from uptime_checks c where c.key = 'quo_credits'), q.quo_failed_at) at time zone 'America/Toronto', 'Mon DD HH24:MI'),
           coalesce(q.quo_error, 'its account'),
           (select count(*) from phone_outbox o where o.status = 'queued' and o.send_after <= p_now),
           coalesce((select to_char(min(o.send_after) at time zone 'America/Toronto', 'Mon DD HH24:MI') from phone_outbox o where o.status = 'queued'), 'none'),
           (app.settings()).text_retry_paused_minutes)
    from phone_provider_state q where q.id
$$;
revoke all on function app.quo_credits_detail(timestamptz) from public, anon, authenticated;
grant execute on function app.quo_credits_detail(timestamptz) to service_role;
