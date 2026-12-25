-- REQ-288 (5833): database-busy errors right after a deploy never queue a rollback; real errors still do.
select test.suite('99 req288 no blip rollback');

create function test.blip_errors(p_msg text, p_n int) returns void language sql as $$
  insert into client_errors (path, message, kind, ua, created_at) select '/blip', p_msg, 'server', 'blip-test', now() from generate_series(1, p_n) $$;
create function test.deploy_errors_rows() returns bigint language sql as $$
  select count(*) from app.heal_signals(now() + interval '1 minute') where source = 'server' and key = 'deploy_errors' $$;

select app.heal_agent_tick(jsonb_build_object('web_tag', 'newbuild1', 'previous_tag', 'oldbuild1', 'web_health', 'healthy',
  'deployed_at', to_char(now() at time zone 'UTC' - interval '5 minutes', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'problems', '[]'::jsonb));
update heal_settings set error_spike_count = 12;
delete from client_errors where ua = 'blip-test';

select test.eq('no errors: no deploy incident', test.deploy_errors_rows(), 0::bigint);
select test.blip_errors('This socket has been closed', 8);
select test.blip_errors('Timed out acquiring connection from the pool', 8);
select test.eq('16 database-busy errors after a deploy are a blip: no deploy incident, so no rollback', test.deploy_errors_rows(), 0::bigint);
select test.blip_errors('TypeError: x is undefined', 12);
select test.eq('12 real errors after the deploy still queue the rollback incident', test.deploy_errors_rows(), 1::bigint);
select test.eq('and its fix is still the rollback', (select p.action from heal_playbooks p where p.key = 'server.deploy-rollback'), 'rollback_web');
delete from client_errors where ua = 'blip-test';
select test.eq('the database-busy words are a setting, not a constant', (select count(*) from information_schema.columns where table_name = 'heal_settings' and column_name = 'db_busy_pattern'), 1::bigint);
select test.ok('no browser role runs the signals', not has_function_privilege('anon', 'app.heal_signals(timestamptz)', 'execute') and not has_function_privilege('authenticated', 'app.heal_signals(timestamptz)', 'execute'));

-- REQ-847 (6290): a spike of database-busy errors is never fixed by a restart of the website; other spikes still are
create function test.site_error_fixes(p_text text) returns text[] language sql as $$
  select array_agg(pb.key order by pb.key) from heal_playbooks pb
   where pb.enabled and pb.source = 'site_error' and pb.action in ('restart_web', 'reset_db_connections')
     and (pb.match_pattern is null or p_text ~* pb.match_pattern) $$;
select test.eq('the app''s busy text goes to the database fix, never a restart',
  test.site_error_fixes('GET render /: Database call fleet gave up: the database is busy'), array['site-error.db-busy']);
select test.eq('the staff page''s busy text too',
  test.site_error_fixes('GET render /staff/sales-leads: The system was busy and nothing was changed. Try again in a moment.'), array['site-error.db-busy']);
select test.eq('a real error spike still restarts the website', test.site_error_fixes('TypeError: x is undefined'), array['site-error.restart-web']);
select test.blip_errors('GET render /: Database call fleet gave up: the database is busy', 16);
select test.eq('16 "database is busy" errors after a deploy are a blip, not a bad build', test.deploy_errors_rows(), 0::bigint);
delete from client_errors where ua = 'blip-test';
select test.ok('REQ-847 (6291): a photo''s render jobs are found by index (Gemini studio, photo jobs)',
  exists (select 1 from pg_indexes where tablename = 'listing_jobs' and indexname = 'listing_jobs_photo_kind_idx'));
-- REQ-1059: the connector's photo_standard reads the kept listing row, not the live one (21.6 s for the fleet, Bad Gateway)
select test.ok('REQ-1059: photo_standard reads the kept listing row for each car',
  position('public_listing_row_live(' in pg_get_functiondef('app.photo_standard_car(uuid)'::regprocedure)) = 0
  and position('public_listing_row_live(' in pg_get_functiondef('app.photo_standard_car_pre3030(uuid)'::regprocedure)) = 0);
select test.ok('REQ-1059: one car''s photo_standard still answers its cover',
  app.photo_standard_car((select id from vehicles order by id limit 1)) ? 'cover' or not exists (select 1 from vehicles));
-- REQ-1059 (7742): the fleet read answers in parts (4 connector calls ran into the 8 s limit); the parts hold each car once, in order
select test.mk_user('ps7742', 'admin') as ps7742 \gset
begin;
update vehicles set is_sample = false where id in (select id from vehicles where retired_at is null order by id limit 5);
insert into vehicle_photos (vehicle_id, angle, original_path) select id, 'front', 'vehicles/' || id || '/original/ps7742.jpg' from vehicles where not is_sample and retired_at is null order by id limit 5;
insert into api_keys (user_id, name, prefix, key_hash, scopes) values (:'ps7742', 'ps7742', 'ccak_ps7742', md5('ps7742') || md5('ps7742 b'), array['admin:read']);
create temp table ps7742_all as select app.photo_standard_read(:'ps7742', '{"limit": 500}') j;
create temp table ps7742_a as select app.photo_standard_read(:'ps7742', '{"limit": 2}') j;
create temp table ps7742_b as select app.api_call(md5('ps7742') || md5('ps7742 b'), 'photo_standard', jsonb_build_object('limit', 500, 'offset', (select (j ->> 'next_offset')::integer from ps7742_a)), 'test') -> 'result' j;
-- the values are kept, then checked after the rollback: a result written before it would be rolled back too
select (a.j ->> 'next_offset') || '/' || (jsonb_array_length(x.j -> 'cars') - 2 - (a.j ->> 'cars_left')::integer) || '/' || (b.j ? 'next_offset')::text as ps7742_next,
  jsonb_array_length(x.j -> 'cars') >= 5 and (a.j -> 'cars') || (b.j -> 'cars') = x.j -> 'cars' and not (x.j -> 'cars' -> 0 ? 'cover_generated') as ps7742_whole
from ps7742_a a, ps7742_b b, ps7742_all x \gset
rollback;
select test.eq('REQ-1059: a part says where to go on and how many cars are left', :'ps7742_next', '2/0/false');
select test.ok('REQ-1059: the parts together are the whole read, and no helper field shows', nullif(:'ps7742_whole', '')::boolean);
select test.eq('REQ-1059: each car''s listing row is built once',
  (select count(*) from pg_proc where proname in ('photo_standard_car', 'photo_standard_car_pre3700', 'photo_standard_car_pre3030') and prosrc like '%public_listing_row(%'), 1);
-- REQ-1059 (7743): after a car or photo edit, place and landing pages still read the kept car list (they rebuilt every car
-- themselves, 2 to 5 s a page), without a car that is no longer listed
begin;
select app.seo_snapshot_refresh() is not null as ps7743_refreshed \gset
update place_terms set cars_snapshot = jsonb_set(cars_snapshot, '{cars,0,kept7743}', 'true') where slug = 'car-rental' and vertical = 'rental';
update seo_pages set cars_snapshot = jsonb_set(jsonb_set(cars_snapshot, '{cars,0,kept7743}', 'true'), '{counts,kept7743}', 'true') where slug = (select slug from seo_pages where is_active and copy <> '{}'::jsonb and jsonb_array_length(cars_snapshot -> 'cars') > 0 order by slug limit 1);
update vehicles set updated_at = now() + interval '1 minute' where id = (select id from vehicles order by id limit 1);
select app.public_place_hub('rental', 'car-rental', 'gta') #> '{cars,0}' ->> 'kept7743' as ps7743_hub, app.public_place_hub('rental', 'car-rental', 'gta') #>> '{cars,0,slug}' as ps7743_slug,
  (select count(*) from seo_pages p where app.seo_page_snapshot(p) #> '{cars,0}' ? 'kept7743') as ps7743_page,
  (select count(*) from jsonb_array_elements(app.public_seo_pages()) e where e ? 'kept7743') as ps7743_list \gset
update vehicle_listings set status = 'paused' where slug = :'ps7743_slug';
select (app.public_place_hub('rental', 'car-rental', 'gta') -> 'cars') @> jsonb_build_array(jsonb_build_object('slug', :'ps7743_slug')) as ps7743_gone \gset
rollback;
select test.eq('REQ-1059: a place page reads the kept car list after a car changed', :'ps7743_hub', 'true');
select test.eq('REQ-1059: a landing page reads the kept car list after a car changed', :ps7743_page, 1);
select test.eq('REQ-1059: the list of landing pages reads the kept counts after a car changed', :ps7743_list, 1);
select test.eq('REQ-1059: a car that is no longer listed leaves the kept list at once', :'ps7743_gone', 'f');
-- REQ-1059 (7746): a read built in layers reads its inner answer once (a renter's booking page ran it 60 times, and timed out)
select test.eq('REQ-1059: every layer over an older read keeps it apart: from (select app.older(...) as x offset 0) q',
  (select string_agg(fn::text || ' reads ' || inner_fn || ' ' || uses || ' times', ', ') from app.folded_layers()), null);
-- REQ-1059: partner website cars that match two cars on file are one Admin To do, updated each run, closed when none is left
select public.server_partner_site_ambiguous('00000000-0000-4000-8000-000000001059', '["BMW M4", "Audi Q7"]'::jsonb);
select public.server_partner_site_ambiguous('00000000-0000-4000-8000-000000001059', '["BMW M4"]'::jsonb);
select test.eq('one open To do for the partner''s tied cars, naming the cars of the last run',
  (select count(*) || ':' || bool_and(detail like '%1 car(s)%BMW M4.') from tasks
    where dedupe_key = 'partner_site_ambiguous:00000000-0000-4000-8000-000000001059' and status = 'open'), '1:true');
select public.server_partner_site_ambiguous('00000000-0000-4000-8000-000000001059', '[]'::jsonb);
select test.eq('it closes by itself once no car is tied',
  (select count(*) from tasks where dedupe_key = 'partner_site_ambiguous:00000000-0000-4000-8000-000000001059' and status = 'open'), 0::bigint);

-- REQ-1059 (6771): the heal job's pg_cron part reads the last 24 hours of run history once (it scanned the whole history
-- twice per job, 5 to 13 s every minute live). The test database has no pg_cron, so a stand-in cron schema holds the runs;
-- a mistake in the job's query would be swallowed by its exception handler, so the signal itself is checked.
create schema if not exists cron;
create table cron.job (jobid bigint primary key, jobname text, command text);
create table cron.job_run_details (runid bigserial primary key, jobid bigint, status text, return_message text, start_time timestamptz, end_time timestamptz);
insert into cron.job values (91059, 'carmacars-test1059', 'select 1'), (91060, 'carmacars-ok1059', 'select 2');
insert into cron.job_run_details (jobid, status, return_message, start_time) values
  (91059, 'succeeded', null, now() - interval '5 hours'),
  (91059, 'failed', 'ERROR:  old failure', now() - interval '3 hours'),
  (91059, 'failed', 'ERROR:  boom', now() - interval '10 minutes'),
  (91059, 'failed', 'ERROR:  last week', now() - interval '3 days'),
  (91060, 'failed', 'ERROR:  once', now() - interval '20 minutes'),
  (91060, 'succeeded', null, now() - interval '5 minutes');
select test.eq('6771: a job whose latest run failed is one signal, with its failures of the last 24 hours',
  (select string_agg(key || ' ' || state || ' ' || (evidence ->> 'failures_24h') || ' ' || detail, '; ') from app.heal_signals(now()) where source = 'cron' and key like '%1059'),
  'carmacars-test1059 failed 2 ERROR:  boom');
select test.ok('6771: the job reads the run history once, not per job', position('join lateral (select * from cron.job_run_details' in pg_get_functiondef('app.heal_signals_pre5101(timestamptz)'::regprocedure)) = 0);
-- REQ-1059 (7345): '*/N' jobs start 1 to 4 minutes into their period, never all on minute 0; other schedules stay
select test.ok('7345: a five-minute job starts at minute 1 to 4 of its period',
  (select bool_and(app.cron_spread('carmacars-job' || i, '*/5 * * * *') ~ '^[1-4]-59/5 \* \* \* \*$') from generate_series(1, 40) i)
  and (select count(distinct app.cron_spread('carmacars-job' || i, '*/15 * * * *')) from generate_series(1, 40) i) = 4
  and (select bool_and(app.cron_spread('carmacars-job' || i, '*/3 * * * *') ~ '^[12]-59/3 ') from generate_series(1, 40) i)
  and app.cron_spread('carmacars-a', '* * * * *') = '* * * * *' and app.cron_spread('carmacars-a', '7 * * * *') = '7 * * * *'
  and app.cron_spread('carmacars-a', '2-59/5 * * * *') = '2-59/5 * * * *'
  and app.spread_cron_schedules() = 0);
select test.eq('7626: the heavy ten-minute jobs never start together', app.cron_spread('carmacars-seo-snapshots', '3,13,23,33,43,53 * * * *') || ' ' || app.cron_spread('carmacars-sitemap-rows', '3,13,23,33,43,53 * * * *'),
  '5-59/10 * * * * 8-59/10 * * * *');
-- REQ-1059 (7626): a connector call that reads never waits on its key; calls that change something still take turns
select test.eq('7626: only the turn-taking helper notes when a key was used', (select string_agg(p.proname, ',') from pg_proc p where p.prosrc ~ 'update api_keys set last_used_at'), 'api_key_touch');
do $t$
declare v_key uuid; v_used timestamptz; n_read integer; n_change integer;
  v_locks constant text := $q$select count(*) from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()$q$;
begin
  insert into api_keys (user_id, name, scopes, key_hash, prefix, last_used_at) select u.id, 'req1059', array['admin:read', 'admin:write'], repeat('a', 64), 'cc_test_', now() - interval '20 seconds'
    from users u limit 1 returning id, last_used_at into v_key, v_used;
  execute v_locks into n_read;
  perform app.api_key_touch(v_key, 'admin:read', '{}'); perform app.api_key_touch(v_key, 'any', '{"confirm": false}');
  execute v_locks into n_change;
  perform test.ok('7626: a read inside the minute writes nothing and takes no turn', n_change = n_read and (select last_used_at = v_used from api_keys where id = v_key));
  perform app.api_key_touch(v_key, 'admin:write', '{}');
  execute v_locks into n_change;
  perform test.eq('7626: a call that changes something takes the key''s turn', n_change - n_read, 1);
  update api_keys set last_used_at = now() - interval '2 minutes' where id = v_key;
  perform app.api_key_touch(v_key, 'admin:read', '{}');
  perform test.ok('7626: after a minute the time is noted again', (select last_used_at = now() from api_keys where id = v_key));
  delete from api_keys where id = v_key;
end $t$;
-- REQ-1059 (7346): only a stalled connect (handshake 5 s or more) is asked again, and only once
select test.ok('7346: the site check asks again only after a stalled connect, once',
  app.uptime_should_retry(true, 'Timeout of 15000 ms reached. Total time: 15001.5 ms (DNS time: 1.8 ms, TCP/SSL handshake time: 14999.7 ms', false)
  and not app.uptime_should_retry(true, 'Timeout of 15000 ms reached. Total time: 15001.5 ms (DNS time: 1.8 ms, TCP/SSL handshake time: 14999.7 ms', true)
  and not app.uptime_should_retry(true, 'Timeout of 15000 ms reached. Total time: 15001.5 ms (DNS time: 1.8 ms, TCP/SSL handshake time: 80.1 ms', false)
  and not app.uptime_should_retry(false, null, false)
  and position('uptime_should_retry' in pg_get_functiondef('app.job_uptime(timestamptz)'::regprocedure)) > 0);
drop schema cron cascade;
-- REQ-1059 (Dec 23): the deploy clears the live settings table's column defaults (the database API's reload read them for
-- 4.6 s); no value changes, and a new dated settings row is still saved whole
select test.mk_user('sd_admin', 'admin');
begin;
create temp table sd on commit drop as select (select jsonb_agg(to_jsonb(s) order by s.id) from program_settings s) as rows,
  (select count(*) from pg_attrdef where adrelid = 'public.program_settings'::regclass) as defaults;
\ir ../../scripts/deploy/settings-defaults.sql
\ir ../../scripts/deploy/settings-defaults.sql
\ir ../../scripts/deploy/settings-defaults.sql
\ir ../../scripts/deploy/settings-defaults.sql
\ir ../../scripts/deploy/settings-defaults.sql
\ir ../../scripts/deploy/settings-defaults.sql
\ir ../../scripts/deploy/settings-defaults.sql
\ir ../../scripts/deploy/settings-defaults.sql
\ir ../../scripts/deploy/settings-defaults.sql
\ir ../../scripts/deploy/settings-defaults.sql
\ir ../../scripts/deploy/settings-defaults.sql
\ir ../../scripts/deploy/settings-defaults.sql
select (select defaults > 900 from sd) and (select array_agg(a.attname::text order by a.attname) from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
    where d.adrelid = 'public.program_settings'::regclass) = array['created_at', 'id'] as sd_cleared,
  (select rows from sd) = (select jsonb_agg(to_jsonb(s) order by s.id) from program_settings s) as sd_same \gset
select public.admin_save(test.id('sd_admin'), 'program_settings', jsonb_build_object('effective_from', '2098-05-01', 'values', jsonb_build_object('fleet_warning_count', 77)));
select coalesce(string_agg(n.key, ',' order by n.key), 'none') as sd_changed from jsonb_each((select to_jsonb(s) from program_settings s where s.effective_from = date '2098-05-01')) n
  join jsonb_each(to_jsonb(app.settings(date '2098-04-30'))) o on o.key = n.key where n.value is distinct from o.value and n.key not in ('id', 'effective_from', 'created_by', 'created_at') \gset
rollback;
-- recorded after the rollback: a result written inside it would be lost
select test.ok('settings defaults: many before, only id and created_at after', :'sd_cleared'::boolean);
select test.ok('settings defaults: every value of every row is the same', :'sd_same'::boolean);
select test.eq('settings defaults: a new dated row copies every other setting', :'sd_changed', 'fleet_warning_count');
