-- 5471 (REQ-541, Nov 29): the Admin digest lines held since Nov 25 go now, and they never fail a deploy.
-- 5470 made the daily digest go again, but the lines held since Nov 25 would wait for the next 7:00 Toronto run, and the
-- deploy's self-check (app.admin_alert_check, digest_held) would fail every deploy until then.
--   1. app.admin_digest_backlog_cut(): the time this migration ran when Admin digest lines were held then (production:
--      the lines since Nov 25), else null. A line older than it is the backlog of the bug 5470 fixed. Null (a database
--      with nothing held, such as a fresh test database) turns the backlog path off, so no other test's backdated line
--      depends on when its database was built (review of 5cf1ee44).
--   2. app.admin_email_digests sends an Admin's digest that holds backlog lines at the next run, whatever the hour, and
--      this migration runs it once at once: the held lines (the resignation of Nov 29 among them) go now.
--   3. app.admin_alert_check names backlog lines still waiting as a warning (warnings, digest_backlog), not a failure.
--      Every other failure stays: no Admin gets alert emails, the send-outbox job missing or paused, due email waiting
--      with nothing sent, and lines newer than the cut held past their digest.
-- Patched from the live definitions (pg_get_functiondef on a database built from every migration, 5470 included).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '5471: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $f$;

-- ================================================================ 1. the time this migration ran
do $d$
declare v_cut timestamptz;
begin
  if exists (select 1 from staff_email_digest_items x where x.digested_at is null
              and exists (select 1 from user_roles r where r.user_id = x.user_id and r.role = 'admin')) then
    v_cut := now();
  end if;
  execute format($f$create or replace function app.admin_digest_backlog_cut() returns timestamptz
    language sql immutable set search_path = public, app, pg_temp as $q$ select %L::timestamptz $q$ $f$, v_cut);
end $d$;
comment on function app.admin_digest_backlog_cut() is 'REQ-541 (5471): when 5471 ran, if Admin digest lines were held then; else null (no backlog path). Admin digest lines older than this are the backlog of the digest bug 5470 fixed.';
revoke all on function app.admin_digest_backlog_cut() from public, anon, authenticated;
grant execute on function app.admin_digest_backlog_cut() to service_role;

-- ================================================================ 2. the backlog goes at the next run, whatever the hour
select pg_temp.patch_fn('app.admin_email_digests(timestamptz)'::regprocedure,
  $o$if u.pref = 'daily' and (v_local::time < time '07:00'$o$,
  $n$if u.pref = 'daily' and u.first_at >= coalesce(app.admin_digest_backlog_cut(), '-infinity'::timestamptz) and (v_local::time < time '07:00'$n$);

-- ================================================================ 3. the self-check: the backlog is a warning
create or replace function app.admin_alert_check(p_minutes integer default 10, p_now timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_keys text[] := '{}';
  v_problems text[] := '{}';
  v_warnings text[] := '{}';
  v_admins integer;
  v_job boolean;
  v_due integer;
  v_oldest timestamptz;
  v_sent integer;
  v_held integer;
  v_backlog integer;
  v_cut timestamptz := app.admin_digest_backlog_cut();
  v_window interval := make_interval(mins => greatest(coalesce(p_minutes, 10), 1));
begin
  -- someone gets the Admin alert emails
  select count(*) into v_admins from users u
   where u.status = 'active' and nullif(btrim(coalesce(u.email, '')), '') is not null and u.staff_email_digest <> 'off'
     and exists (select 1 from user_roles r where r.user_id = u.id and r.role = 'admin')
     and not app.is_test_user(u.id) and not app.is_test_email(u.email)
     and not exists (select 1 from notify_profiles nf where nf.subject_kind = 'user' and nf.subject_id = u.id and nf.all_off);
  if v_admins = 0 then
    v_keys := v_keys || 'no_admin'::text;
    v_problems := v_problems || 'no active Admin gets alert emails (each is off in Profile, Notifications, or has no email)'::text;
  end if;
  -- the sender is scheduled
  if to_regclass('cron.job') is null then
    v_keys := v_keys || 'no_scheduler'::text;
    v_problems := v_problems || 'pg_cron is not installed: nothing calls the send-outbox function'::text;
  else
    execute 'select exists (select 1 from cron.job where jobname = $1 and active)' into v_job using 'carmacars-send-outbox';
    if not v_job then
      v_keys := v_keys || 'no_sender_job'::text;
      v_problems := v_problems || 'the pg_cron job carmacars-send-outbox is missing or paused'::text;
    end if;
  end if;
  -- due email goes
  select count(*), min(send_after) into v_due, v_oldest from notification_outbox
   where status = 'queued' and coalesce(channel, 'email') in ('email', 'both') and send_after <= p_now - v_window;
  select count(*) into v_sent from notification_outbox where sent_at > p_now - v_window and sent_at <= p_now;
  if v_due > 0 and v_sent = 0 then
    v_keys := v_keys || 'outbox_stalled'::text;
    v_problems := v_problems || format('%s email(s) due for over %s minutes (the oldest since %s) and none sent in that time',
                                       v_due, extract(epoch from v_window)::integer / 60, app.fmt_at(v_oldest));
  end if;
  -- an Admin's digest lines go with their digest; the lines held before 5471 are the old backlog (a warning)
  select count(*) filter (where x.created_at >= coalesce(v_cut, '-infinity'::timestamptz)), count(*) filter (where x.created_at < v_cut) into v_held, v_backlog
    from staff_email_digest_items x join users u on u.id = x.user_id
   where x.digested_at is null and u.staff_email_digest <> 'off'
     and x.created_at < p_now - case when u.staff_email_digest = 'hourly' then interval '2 hours' else interval '31 hours' end
     and exists (select 1 from user_roles r where r.user_id = u.id and r.role = 'admin');
  if v_held > 0 then
    v_keys := v_keys || 'digest_held'::text;
    v_problems := v_problems || format('%s Admin digest line(s) wait past their digest: the digest is not going out', v_held);
  end if;
  if v_backlog > 0 then
    v_warnings := v_warnings || format('%s Admin digest line(s) from before the digest fix (%s) still wait: they go at the next digest run (every 5 minutes)',
                                       v_backlog, app.fmt_at(v_cut));
  end if;
  return jsonb_build_object('ok', cardinality(v_keys) = 0, 'keys', to_jsonb(v_keys), 'problems', to_jsonb(v_problems),
                            'warnings', to_jsonb(v_warnings), 'admins', v_admins, 'due_waiting', v_due, 'sent_recent', v_sent,
                            'digest_held', v_held, 'digest_backlog', v_backlog, 'checked_at', p_now);
end $$;
revoke all on function app.admin_alert_check(integer, timestamptz) from public, anon, authenticated;
grant execute on function app.admin_alert_check(integer, timestamptz) to service_role;

-- ================================================================ the held lines go now (only when there are any)
select app.admin_email_digests(now()) where app.admin_digest_backlog_cut() is not null;
