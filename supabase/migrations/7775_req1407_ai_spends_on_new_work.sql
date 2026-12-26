-- REQ-1407 (owner, Dec 25): "make sure that the worker's AI is on the plan so that the AI is being used efficiently and it's not being
-- used with reckless spending".
-- Found: a car text, page or article whose answers never pass the checks was asked again every 6 hours, up to 3 calls each, without
-- end (48 calls a day in December, the same few cars). The daily stops in neurons count nothing since the paid API reports none. The only stop that
-- worked on the paid plan was the month's US$6 for background work.
--   1. After 3 failed runs on the same facts the text keeps its current version for 30 days. New facts, or an Admin's "Write again",
--      start it again at once. A run the AI never answered (used up, not reachable, out of time) is not counted.
--   2. The paid plan has a day's stop too: background work waits for tomorrow once the day has cost US$0.10. Cloudflare includes
--      10,000 neurons a day (US$0.11), so background work stays inside what the plan already pays for. People are never stopped.
--   3. Settings > Usage shows the month's AI spend by job, as the spend To do has always said.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7775: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- the AI did not answer: nothing is wrong with the text
create function app.seo_not_answered(p_error text) returns boolean
    language sql immutable set search_path to 'public', 'app', 'pg_temp'
    as $$ select coalesce(p_error, '') ~ '^(quota|unavailable|timeout):|^The job ran out of time' $$;
revoke all on function app.seo_not_answered(text) from public, anon, authenticated;
grant execute on function app.seo_not_answered(text) to service_role;

select pg_temp.patch_fn('app.server_seo_result_pre2640(jsonb)'::regprocedure, $o$attempts = attempts + 1$o$,
  $n$attempts = attempts + case when app.seo_not_answered(p ->> 'error') then 0 else 1 end$n$);
select pg_temp.patch_fn('app.server_seo_result_pre2640(jsonb)'::regprocedure, $o$next_attempt_at = now() + make_interval(hours => ps.seo_copy_retry_hours)$o$,
  $n$next_attempt_at = now() + case when attempts >= 2 and not app.seo_not_answered(p ->> 'error') then interval '30 days' else make_interval(hours => ps.seo_copy_retry_hours) end$n$);
-- the runs refused while the plan was off (Dec 21 to 25) were counted as failures: every waiting text starts again with 3 runs
update car_copy set attempts = 0 where status in ('failed', 'pending') and attempts > 0;
update seo_pages set attempts = 0 where status in ('failed', 'pending') and attempts > 0;
update articles set attempts = 0 where status in ('failed', 'pending') and attempts > 0;

select pg_temp.patch_fn('app.ai_spend(timestamptz)'::regprocedure, $o$'month', v_key);$o$,
  $n$'month', v_key,
    'day_usd_used', (select coalesce(sum(usd), 0) >= 0.10 from app.ai_served   -- 7775: the paid plan's included day (US$0.11), never past it for background work
                      where provider = 'workers_ai' and usd is not null and at >= date_trunc('day', p_now at time zone 'UTC') at time zone 'UTC' and at <= p_now));$n$);

create function app.ai_month(p_now timestamptz default now()) returns jsonb
    language sql stable security definer set search_path to 'public', 'app', 'pg_temp'
    as $$
  with m as (select (date_trunc('month', p_now at time zone 'America/Toronto')) at time zone 'America/Toronto' as t0),
       j as (select a.purpose, count(*) filter (where a.provider <> 'none' and coalesce(a.ms, 0) > 0) as calls, count(*) filter (where not a.ok and a.provider <> 'none' and coalesce(a.ms, 0) > 0) as failed,
                    coalesce(sum(a.usd), 0) as usd
               from app.ai_served a, m where a.at >= m.t0 and a.at <= p_now group by 1)
  select jsonb_build_object('usd', round(coalesce((select sum(usd) from j), 0), 2),
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('purpose', j.purpose, 'label', app.ai_feature_label(j.purpose), 'calls', j.calls, 'failed', j.failed, 'usd', round(j.usd, 3)) order by j.usd desc, j.calls desc)
                        from j where j.calls > 0), '[]'::jsonb))
$$;
revoke all on function app.ai_month(timestamptz) from public, anon, authenticated;
grant execute on function app.ai_month(timestamptz) to service_role;
select pg_temp.patch_fn('app.usage_page(uuid, timestamptz)'::regprocedure, $o$jsonb_build_object('maps', app.maps_usage(p_now))$o$,
  $n$jsonb_build_object('maps', app.maps_usage(p_now), 'ai_month', app.ai_month(p_now))$n$);
