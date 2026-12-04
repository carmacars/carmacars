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
