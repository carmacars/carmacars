-- 5470 (REQ-541, Nov 29 14:31). The owner: "Apparently [person 19] put a request to quit, but I didn't get any email, and it
-- seems like the notifications have turned off automatically with the new deploy yet again."
-- What happened (production, connector list_comms of rent@carmacars.ca, Nov 25 12:00 UTC to Nov 29 19:30 UTC):
--   * The deploy of Nov 29 (17:33 UTC) did not stop email: the outbox sent Admin emails through SES at 17:35, 18:30,
--     19:00 and 19:30 UTC. No setting, template or schedule was changed by it (5392 to 5434 touch no setting, no
--     catalogue row and no outbox job; the 5395 trigger skips every staff notice and never drops a row).
--   * The resignation (Nov 29 16:46 UTC) sent the Admin no email: since 5051 (deployed Nov 25) an Admin's work email
--     goes to the daily digest unless app.admin_email_now names it, and the resignation was not named.
--   * The daily digest itself has not gone out once since Nov 25. app.admin_email_digests skips the day when a
--     staff_digest_hourly row "already went today" with a status_reason other than 'urgent'. The "needs you now" emails
--     (5051, 5063) use that code with status_reason 'urgent', but the outbox claim (app.outbox_claim_0018) sets
--     status_reason to null when it takes a row to send. So every urgent email that went counts as the day's digest,
--     an urgent email goes each hour, and the digest is skipped every day. The same reset broke the cap of 3 urgent
--     emails an hour (5063): it counts rows whose status_reason is 'urgent', so a sent one never counts (6 at once on
--     Nov 29 at 17:30 UTC).
-- Fixed here:
--   1. The claim keeps 'urgent' and 'chosen' (why an Admin email goes on its own); other reasons are cleared as before.
--   2. The daily digest counts only its own rows (dedupe key staff_digest_hourly|). The lines held since Nov 25 go in the
--      next digest run after 7:00 Toronto (the 5-minute job), with the resignation among them.
--   3. A resignation and its withdrawal email the Admins at once (app.admin_email_now).
--   4. app.admin_alert_check(minutes): the deploy's self-check (scripts/deploy/supabase.sh alert_check). Not ok when no
--      Admin gets alert emails, the send-outbox job is missing or paused, due email waits longer than the limit with
--      nothing sent, or an Admin's digest lines wait past their digest.
-- Every function is patched from its live definition (pg_get_functiondef on a database built from every migration).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '5470: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $f$;

-- ================================================================ 1. the claim keeps why an Admin email goes on its own
select pg_temp.patch_fn('app.outbox_claim_0018(integer, timestamptz)'::regprocedure,
  $o$attempts = o.attempts + 1, status_reason = null$o$,
  $n$attempts = o.attempts + 1, status_reason = case when o.status_reason in ('urgent', 'chosen') then o.status_reason end$n$);

-- ================================================================ 2. the daily digest counts only its own rows
select pg_temp.patch_fn('app.admin_email_digests(timestamptz)'::regprocedure,
  $o$where o.code = 'staff_digest_hourly' and o.recipient_user_id = u.user_id and coalesce(o.status_reason, '') <> 'urgent';$o$,
  $n$where o.code = 'staff_digest_hourly' and o.recipient_user_id = u.user_id and o.dedupe_key like 'staff\_digest\_hourly|%';$n$);

-- ================================================================ 3. a resignation emails the Admins at once
select pg_temp.patch_fn('app.admin_email_now(text, jsonb, uuid)'::regprocedure,
  $o$'staff_pound_flag', 'staff_border_alert') then$o$,
  $n$'staff_pound_flag', 'staff_border_alert', 'staff_resignation_received', 'staff_resignation_withdrawn') then$n$);

-- ================================================================ 4. the deploy's self-check
create or replace function app.admin_alert_check(p_minutes integer default 10, p_now timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_keys text[] := '{}';
  v_problems text[] := '{}';
  v_admins integer;
  v_job boolean;
  v_due integer;
  v_oldest timestamptz;
  v_sent integer;
  v_held integer;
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
  -- an Admin's digest lines go with their digest
  select count(*) into v_held from staff_email_digest_items x join users u on u.id = x.user_id
   where x.digested_at is null and u.staff_email_digest <> 'off'
     and x.created_at < p_now - case when u.staff_email_digest = 'hourly' then interval '2 hours' else interval '31 hours' end
     and exists (select 1 from user_roles r where r.user_id = u.id and r.role = 'admin');
  if v_held > 0 then
    v_keys := v_keys || 'digest_held'::text;
    v_problems := v_problems || format('%s Admin digest line(s) wait past their digest: the digest is not going out', v_held);
  end if;
  return jsonb_build_object('ok', cardinality(v_keys) = 0, 'keys', to_jsonb(v_keys), 'problems', to_jsonb(v_problems),
                            'admins', v_admins, 'due_waiting', v_due, 'sent_recent', v_sent, 'digest_held', v_held, 'checked_at', p_now);
end $$;
comment on function app.admin_alert_check(integer, timestamptz) is 'REQ-541 (5470): the deploy''s self-check of the Admin alert path (scripts/deploy/supabase.sh alert_check). ok false names each problem.';
revoke all on function app.admin_alert_check(integer, timestamptz) from public, anon, authenticated;
grant execute on function app.admin_alert_check(integer, timestamptz) to service_role;
