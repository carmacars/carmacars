-- 99: one due-back alert a return (5230, REQ-146), a To do raised by two jobs at once (5231, REQ-148), the ads job and the
-- marketing pages read each car's facts once (5232, REQ-148), the sitemap hubs build no photos (5233). Fixtures start with "opsq".
select test.suite('99 ops: return alerts, To do race, ads facts, sitemap hubs (5230 to 5233)');

select test.mk_owner('opsq_o');
select test.mk_vehicle('OPSQV1', 'opsq_o');
select test.mk_vehicle('OPSQV2', 'opsq_o');
select test.mk_vehicle('OPSQV3', 'opsq_o');
select test.mk_renter('opsq_r');

create function pg_temp.opsq_t(p interval) returns text language sql stable as $$
  select to_char((now() + p) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') $$;
create function pg_temp.opsq_ret(p_n text) returns timestamptz language sql as $$
  select return_at from bookings where id = test.id('booking:' || p_n) $$;
create function pg_temp.opsq_alerts(p_rule text, p_n text) returns bigint language sql as $$
  select count(*) from app_events e where e.entity = 'booking' and e.entity_id = test.id('booking:' || p_n) and e.code like 'staff\_alert\_%' and e.payload ->> 'rule' = p_rule $$;

-- ---------------------------------------------------------------- 5230: one due-back alert a return (REQ-146)
select test.mk_booking('OPSQ-1', 'OPSQV1', 'opsq_r', pg_temp.opsq_t(- interval '2 days'), pg_temp.opsq_t(interval '3 days'), 'on_rent');
select test.mk_booking('OPSQ-2', 'OPSQV2', 'opsq_r', pg_temp.opsq_t(- interval '2 days'), pg_temp.opsq_t(interval '4 days'), 'on_rent');
-- the jobs run every few minutes: 25 minutes before, 5 before, at the time, 5 after (as for CC-10075 on Nov 28)
select app.return_due_alerts(pg_temp.opsq_ret('OPSQ-1') - interval '25 minutes');
select app.return_due_alerts(pg_temp.opsq_ret('OPSQ-1') - interval '5 minutes');
select app.return_due_alerts(pg_temp.opsq_ret('OPSQ-1'));
select app.return_due_alerts(pg_temp.opsq_ret('OPSQ-1') + interval '5 minutes');
select test.eq('REQ-146: one return, one due-back alert ("due back at"), no "due back now" as well',
  pg_temp.opsq_alerts('booking_return_soon', 'OPSQ-1') || '|' || pg_temp.opsq_alerts('booking_return_due', 'OPSQ-1'), '1|0');
-- the job did not run before the return time: the "due back now" alert is the one alert
select app.return_due_alerts(pg_temp.opsq_ret('OPSQ-2'));
select app.return_due_alerts(pg_temp.opsq_ret('OPSQ-2') + interval '5 minutes');
select test.eq('REQ-146: no heads-up went: "due back now" is the one alert',
  pg_temp.opsq_alerts('booking_return_soon', 'OPSQ-2') || '|' || pg_temp.opsq_alerts('booking_return_due', 'OPSQ-2'), '0|1');
-- late: then "not back", once
select app.not_back_alerts(pg_temp.opsq_ret('OPSQ-1') + make_interval(mins => (app.settings()).notify_not_back_minutes + 1));
select app.not_back_alerts(pg_temp.opsq_ret('OPSQ-1') + make_interval(mins => (app.settings()).notify_not_back_minutes + 20));
select test.eq('REQ-146: a car that is late then gets one "not back" alert',
  pg_temp.opsq_alerts('booking_not_back', 'OPSQ-1'), 1::bigint);
select test.eq('REQ-146: a car on time gets no "not back" alert', pg_temp.opsq_alerts('booking_not_back', 'OPSQ-2'), 0::bigint);

-- ---------------------------------------------------------------- 5231: two jobs raise the same To do at once (REQ-148)
-- carmacars-ops-watch failed: duplicate key value violates unique constraint "tasks_one_open_per_key" (insurer_end_reached).
-- Two connections (dblink) raise it at the same time: the second waits for the first and then returns its To do.
select test.mk_booking('OPSQ-3', 'OPSQV3', 'opsq_r', pg_temp.opsq_t(- interval '3 days'), pg_temp.opsq_t(- interval '2 hours'), 'on_rent');
update bookings set insurer_claim_number = 'OPSQ-CLAIM', notes = 'Insurance replacement, end date not known' where id = test.id('booking:OPSQ-3');
update tasks set status = 'cancelled' where booking_id = test.id('booking:OPSQ-3') and status in ('open', 'in_progress', 'waiting');
create function pg_temp.opsq_race() returns text language plpgsql as $$
declare
  c text := format('host=%s port=%s dbname=%s user=%s', split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user);
  q text := format('select app.insurer_end_reached_raise(%L)::text', test.id('booking:OPSQ-3'));
  a text; b text;
begin
  begin
    create extension if not exists dblink with schema test;
    perform test.dblink_connect('opsq1', c);
    perform test.dblink_connect('opsq2', c);
  exception when others then return 'skipped';
  end;
  perform test.dblink_exec('opsq1', 'begin');
  select x into a from test.dblink('opsq1', q) as t(x text);
  -- the second job: its insert waits on the first one's uncommitted To do
  perform test.dblink_send_query('opsq2', q);
  perform pg_sleep(0.3);
  perform test.dblink_exec('opsq1', 'commit');
  begin
    select x into b from test.dblink_get_result('opsq2') as t(x text);
    perform * from test.dblink_get_result('opsq2') as t(x text);
  exception when others then b := 'error: ' || sqlerrm;
  end;
  perform test.dblink_disconnect('opsq1');
  perform test.dblink_disconnect('opsq2');
  return case when a is not null and a = b then 'same' else coalesce(a, 'none') || ' / ' || coalesce(b, 'none') end;
end $$;
create temp table opsq_race_res as select pg_temp.opsq_race() as r;
select test.ok('REQ-148: two jobs raising the same To do at once: no duplicate key error, both get the one To do',
  (select r in ('same', 'skipped') from opsq_race_res));
select test.eq('REQ-148: one open "extend or close" To do', (select count(*) from tasks where booking_id = test.id('booking:OPSQ-3')
  and task_type = 'insurer_end_reached' and status in ('open', 'in_progress', 'waiting')), 1::bigint);
select test.lives('REQ-148: ops-watch runs with the To do already open', $$select app.job_ops_watch(now() + interval '1 hour')$$);
select test.eq('REQ-148: raising it again returns the open one',
  app.insurer_end_reached_raise(test.id('booking:OPSQ-3')),
  (select id from tasks where booking_id = test.id('booking:OPSQ-3') and task_type = 'insurer_end_reached' and status = 'open'));

-- ---------------------------------------------------------------- 5232: each car's facts read once (REQ-148)
set track_functions = 'all';
create function pg_temp.opsq_calls() returns text language plpgsql as $$
declare f jsonb := app.ads_facts();
begin
  create temp table opsq_facts as select f;
  return (select calls from pg_stat_xact_user_functions where schemaname = 'app' and funcname = 'ad_snapshot') || '|'
      || (select calls from pg_stat_xact_user_functions where schemaname = 'app' and funcname = 'public_listing_photos') || '|' || jsonb_array_length(f -> 'cars');
end $$;
create temp table opsq_calls as select pg_temp.opsq_calls() as r;
select test.eq('REQ-148: the facts read each car''s snapshot and photos once (they ran 30 and 3 times a car)',
  (select r from opsq_calls), (select n || '|' || n || '|' || n from (select split_part(r, '|', 3) n from opsq_calls) x));
select test.ok('REQ-148: the facts have cars', (select split_part(r, '|', 3)::integer > 0 from opsq_calls));
select test.ok('REQ-148: a car''s facts still carry its prices and photos',
  (select bool_and(c ? 'daily' and c ? 'photos' and c ? 'free_this_weekend') from opsq_facts, jsonb_array_elements(f -> 'cars') c));
select test.ok('REQ-148: the photos of every car are the same as the public site''s',
  (select bool_and(coalesce(c -> 'photos', '[]'::jsonb) = coalesce((select jsonb_agg(jsonb_build_object('path', ph ->> 'path', 'label', ph ->> 'label', 'shot', ph ->> 'shot', 'alt', ph ->> 'alt',
      'sample', coalesce((ph ->> 'sample')::boolean, false))) from jsonb_array_elements(app.public_listing_photos((c ->> 'vehicle_id')::uuid)) ph), '[]'::jsonb))
     from opsq_facts, jsonb_array_elements(f -> 'cars') c));
-- 5233: the sitemap's model pages come without building any car's photos (sitemap_hubs read sitemap_all again before)
-- counted before and after the read: the backend's pending counts can still hold the ads facts' calls of the statement
-- before (statistics are flushed at most once a second), which failed this check with "164|array" (Nov 28)
create function pg_temp.opsq_hub_calls() returns text language plpgsql as $$
declare n0 bigint := coalesce((select calls from pg_stat_xact_user_functions where schemaname = 'app' and funcname = 'public_listing_photos'), 0);
        v jsonb := public.sitemap_hubs();
begin
  return coalesce((select calls from pg_stat_xact_user_functions where schemaname = 'app' and funcname = 'public_listing_photos'), 0) - n0 || '|' || jsonb_typeof(v);
end $$;
select test.eq('REQ-148: the sitemap hubs build no photo gallery', pg_temp.opsq_hub_calls(), '0|array');
select test.ok('REQ-148: the hubs file keeps every model page of the site''s own list that the vehicle sitemaps do not list',
  (select bool_and(exists (select 1 from jsonb_array_elements(public.sitemap_hubs()) h where h ->> 'path' = s.path))
     from app.public_sitemap() s where s.kind = 'model_hub' and not public.vehicle_sitemap_tree('')) is not false);

-- the job reads the facts only when it writes something with them (the settings are put back after)
create temp table opsq_set as select id, ads_social_drafts_enabled d, social_cal_enabled c from program_settings;
update program_settings set ads_social_drafts_enabled = false, social_cal_enabled = false where true;
update ads_job_state set last_run_at = now() - interval '7 hours' where true;
select test.ok('REQ-148: nothing to write: the ads job reads no facts', (select (v -> 'facts') = 'null'::jsonb from (select public.server_ads_job() v) x));
select test.ok('REQ-148: and records its run, so it is not due again at the next tick', (select last_run_at > now() - interval '1 minute' from ads_job_state limit 1) and not app.ads_job_due());
update program_settings set ads_social_drafts_enabled = true where true;
select test.ok('REQ-148: the week''s drafts on: the job gets the facts', (select jsonb_typeof(v -> 'facts') = 'object' and (v ->> 'drafts_enabled') = 'true' from (select public.server_ads_job() v) x));
select test.ok('REQ-148: the job is for the server only', not has_function_privilege('authenticated', 'public.server_ads_job()', 'execute')
  and not has_function_privilege('anon', 'app.ads_facts()', 'execute') and not has_function_privilege('authenticated', 'app.raise_task_pre0283(text, text, text, uuid, uuid, uuid, uuid, text, uuid, timestamptz, text, text, text, uuid, text)', 'execute'));
update program_settings p set ads_social_drafts_enabled = o.d, social_cal_enabled = o.c from opsq_set o where o.id = p.id;
