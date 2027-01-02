-- REQ-561: a person is told when the database runs out of room, also when the automatic fix deals with it. The owner: "this can never
-- happen again". On Dec 23 the heal engine saw a full connection pool and freed it within a minute, and nobody was told: an alert only
-- went out when every fix had failed. Now the Admins get one alert when such an incident opens, at most one in six hours. When the fix
-- fails, "self_heal_escalated" still asks for a person.
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '8035: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

insert into staff_alert_rules (rule, label, grp, who, tier, topic, enabled, wired, hint, sort, pref_type, repeats, over_when)
values ('server_strain', 'The database is running out of room', 'System', '{admin}', 'urgent', 'alerts', true, true,
        '8035 (REQ-561): told at the first check that finds the database nearly full or refusing calls, while the site fixes it. At most once in six hours.', 169, 'staff_system', 'hours:6', 'never');

-- an alert that cannot be written never stops the repair
create function app.heal_strain_alert(p_incident uuid) returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
declare i heal_incidents;
begin
  select * into i from heal_incidents where id = p_incident;
  if i.source is distinct from 'server' or i.key <> all (array['db_pool_busy', 'db_pool_timeouts', 'db_connections']) then return; end if;
  perform app.staff_alert('server_strain', 'heal_incident', i.id, 'strain',
    case when i.key = 'db_pool_timeouts' then 'The database is full: some pages were refused' else 'The database is almost full' end,
    case when i.key = 'db_pool_timeouts' then 'The site is freeing it now. Visitors or staff may have seen an error.' else 'The site is freeing it now. Pages may be slow.' end
      || ' You hear again only if the fix does not work.',
    jsonb_build_object('path_admin', '/admin/self-healing#incident-' || i.number, 'subject', 'database_room'));
exception when others then raise warning 'server_strain not told for incident %: %', p_incident, sqlerrm;
end $$;
revoke all on function app.heal_strain_alert(uuid) from public, anon, authenticated;
grant execute on function app.heal_strain_alert(uuid) to service_role;

-- a fourth time in a day goes to a person by the escalation below it, so it is not told twice
select pg_temp.patch_fn('app.job_heal(timestamptz)'::regprocedure, $o$      if v_back >= 3 then
$o$, $n$      if v_back < 3 then perform app.heal_strain_alert(i.id);   -- 8035
      else
$n$);
