-- REQ-1410: a second copy of the backups on the company's Google Drive.
--   drive_backup_link           one row: which Google account is connected, since when. The refresh token is in the vault
--                               (google_drive_refresh_token); only the server's nightly job (infra/vps/bin/drive-backup) reads it.
--   drive_backup_connect/state  Admin only, through the door. Neither ever answers the token.
--   drive_backup_problem        the site check's own line backup_drive fails when Drive is connected and has had no good copy: 48
--                               hours for the first one, then the nightly backup's hours and 12 more (uptime_backup_max_hours, 30).
-- The job records each run in job_runs as 'backup-drive'.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7780: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create table public.drive_backup_link (
  id boolean primary key default true check (id),
  account_email text,
  connected_at timestamptz,
  connected_by uuid references public.users(id),
  updated_at timestamptz not null default now()
);
comment on table public.drive_backup_link is 'Google Drive (7780): the company Drive that holds the second, encrypted copy of the backups. The refresh token is in the vault (google_drive_refresh_token), never here.';
insert into public.drive_backup_link (id) values (true);
create trigger audit_drive_backup_link after insert or delete or update on public.drive_backup_link for each row execute function app.audit_row();
alter table public.drive_backup_link enable row level security;
create policy admin_all on public.drive_backup_link to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on public.drive_backup_link from public, anon, authenticated;
grant select, insert, update, delete on public.drive_backup_link to service_role;

create function app.drive_backup_state(p_admin uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_admin);
  return (select jsonb_build_object('connected', l.connected_at is not null, 'account_email', l.account_email, 'connected_at', l.connected_at,
      'last', (select jsonb_build_object('at', j.finished_at, 'database_bytes', j.summary -> 'database_bytes', 'files', j.summary -> 'files', 'file_bytes', j.summary -> 'file_bytes')
                 from job_runs j where j.job_name = 'backup-drive' and j.status = 'succeeded' order by j.finished_at desc limit 1),
      'error', (select case when j.status = 'failed' then j.error end from job_runs j
                 where j.job_name = 'backup-drive' and j.finished_at > l.connected_at order by j.finished_at desc limit 1))
    from drive_backup_link l);
end $$;

create function app.drive_backup_connect(p_admin uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_token text := nullif(btrim(coalesce(p ->> 'refresh_token', '')), '');
  v_email text := lower(btrim(coalesce(p ->> 'email', '')));
  v_id uuid;
begin
  perform app.assert_admin(p_admin);
  if v_token is null then raise exception 'Google sent no refresh token: connect again and allow it' using errcode = '22023'; end if;
  -- the backups go to the company's own Drive only
  if v_email <> 'rent@carmacars.ca' then raise exception 'Sign in to Google as rent@carmacars.ca to connect the backups'' Drive' using errcode = '42501'; end if;
  if to_regnamespace('vault') is null then raise exception 'The vault is not available on this database' using errcode = '55000'; end if;
  execute 'select id from vault.secrets where name = $1' into v_id using 'google_drive_refresh_token';
  if v_id is null then execute 'select vault.create_secret($1, $2, $3)' using v_token, 'google_drive_refresh_token', 'Google Drive for the second copy of the backups, 7780';
  else execute 'select vault.update_secret($1, $2)' using v_id, v_token; end if;
  update drive_backup_link set account_email = v_email, connected_at = now(), connected_by = p_admin, updated_at = now() where id;
  return app.drive_backup_state(p_admin);
end $$;

-- the first copy after connecting sends every file and may take a night and a half; a later one may end hours after the last
create function app.drive_backup_problem(p_now timestamptz) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select format('No good copy of the backups on Google Drive for more than %s hours (last: %s)', h.hours, coalesce(app.fmt_at(j.ok_at), 'never'))
    from drive_backup_link l
   cross join (select max(coalesce(finished_at, started_at)) as ok_at from job_runs where job_name = 'backup-drive' and status = 'succeeded') j
   cross join lateral (select case when j.ok_at > l.connected_at then (app.settings(app.local_date(p_now))).uptime_backup_max_hours + 12 else 48 end as hours) h
   where l.connected_at is not null and greatest(l.connected_at, j.ok_at) < p_now - make_interval(hours => h.hours)
$$;

revoke all on function app.drive_backup_state(uuid), app.drive_backup_connect(uuid, jsonb), app.drive_backup_problem(timestamptz) from public, anon, authenticated;
grant execute on function app.drive_backup_state(uuid), app.drive_backup_connect(uuid, jsonb), app.drive_backup_problem(timestamptz) to service_role;

-- the site check: a line of its own, so that a Drive problem never hides a later problem of the nightly backup
insert into public.uptime_checks (key, label, kind, sort, advice) values ('backup_drive', 'Backup copy on Google Drive', 'internal', 8,
  'The nightly backup itself has its own line. Open Self-healing: the Google Drive card says what went wrong. If Google no longer accepts the connection, press Connect again; otherwise tell your developer.');

-- the layers that hold these two texts have other names on the live database, so each is found by its text
create function pg_temp.patch_layer(p_like text, p_old text, p_new text) returns void
language plpgsql as $$
declare
  f regprocedure[] := array(select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'app'::regnamespace and p.proname like p_like and position(p_old in p.prosrc) > 0);
begin
  if cardinality(f) <> 1 then raise exception '7780: % layers of % hold the text, not one: %', cardinality(f), p_like, left(p_old, 160); end if;
  perform pg_temp.patch_fn(f[1], p_old, p_new);
end $$;

select pg_temp.patch_layer('uptime\_internal%', $o$  select * into b from job_runs where job_name = 'backup-nightly' order by started_at desc limit 1;$o$,
$n$  v_detail := app.drive_backup_problem(p_now);
  v_out := v_out || jsonb_build_object('backup_drive', app.uptime_record('backup_drive', v_detail is null, null, null,
    coalesce(v_detail, (select case when l.connected_at is null then 'Not connected yet' else 'Connected' end from drive_backup_link l)), p_now));
  select * into b from job_runs where job_name = 'backup-nightly' order by started_at desc limit 1;$n$);
-- told at once, as the nightly backup is
select pg_temp.patch_layer('uptime\_notify%', $o$ in ('backup', $o$, $n$ in ('backup', 'backup_drive', $n$);

-- the door, in place (7050)
select pg_temp.patch_fn('app.door(uuid, text, text, text, jsonb)'::regprocedure, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' ||
$b$  if (p_call = 'admin_read' and p_name = 'drive_backup_state') or (p_call = 'admin_do' and p_name = 'drive_backup_connect') then
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'drive_backup_state' then app.drive_backup_state(p_user) else app.drive_backup_connect(p_user, coalesce(p, '{}'::jsonb)) end;
  end if;
$b$);
