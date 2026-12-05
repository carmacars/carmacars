-- REQ-288 (5833): a short database-busy blip never sends the site back to an older build.
-- The site's health answer and its pages read the database. When the database is busy for a minute, pages fail with
-- "socket closed", "too many clients" or "timed out acquiring connection". Right after a deploy that looked like a bad build:
-- the error spike rule (heal incident deploy_errors) queued rollback_web. Now those database-busy errors are left out of the
-- count; the rest of the count and the limits are unchanged. The server's own half is in infra/vps/bin/heal-agent (no local
-- rollback while the database is away); both have a test.

alter table heal_settings add column if not exists db_busy_pattern text not null
  default $p$(socket has been closed|too many clients|remaining connection slots|connection terminated|ECONNRESET|timed out acquiring connection|acquiring connection|canceling statement due to statement timeout)$p$;
comment on column heal_settings.db_busy_pattern is 'REQ-288 (5833): server error messages (a regular expression, any case) that mean the database was busy. They never count as a bad build after a deploy.';

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

alter function app.heal_signals(timestamptz) rename to heal_signals_pre5833;
create function app.heal_signals(p_now timestamptz default now())
returns table (source text, key text, fingerprint text, title text, detail text, state text, path text, evidence jsonb)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  s heal_settings;
  ss heal_server_state;
begin
  select * into s from heal_settings;
  select * into ss from heal_server_state;
  return query
    select x.* from app.heal_signals_pre5833(p_now) x
     where not (x.source = 'server' and x.key = 'deploy_errors' and ss.deployed_at is not null
                and not exists (
                  select 1 from (select count(*) filter (where e.created_at >= ss.deployed_at) n_after,
                                        count(*) filter (where e.created_at < ss.deployed_at) n_before
                                   from client_errors e
                                  where e.kind = 'server' and e.created_at >= ss.deployed_at - interval '1 hour'
                                    and e.message !~* s.db_busy_pattern) q
                   where q.n_after >= s.error_spike_count and q.n_after > 3 * q.n_before));
end $$;
select pg_temp.copy_grants('app.heal_signals(timestamptz)'::regprocedure, 'app.heal_signals_pre5833(timestamptz)'::regprocedure);
