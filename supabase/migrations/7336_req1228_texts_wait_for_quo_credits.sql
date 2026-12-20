-- 7336 (REQ-1228, Dec 20 2026; heal incident 698 "Texts not going out"; tests: supabase/tests/99_r50h2_texts_recover.sql):
-- texts stopped on Dec 19 ~06:00 UTC because Quo refused every text with "Quo 402: not enough prepaid credits". The
-- pause of 3113/5090 worked (one probe text every 30 minutes), but three gaps turned it into a stuck queue nobody named:
--   1. Texts of kind 'staff' (staff alerts, contact confirmations, offer and pickup notices, texts written by a person
--      or an agent) skipped the "never a late text" rule (3113 app.text_drop_reason returns null for them) and never
--      fall back to email, so they piled up (215 by Dec 20) and would all have gone, a day late, once credits came back.
--      Live, 190 of the 215 were role-agent texts to customers, many repeated (up to 12 to one person in a day), so
--      sending them late, by text or by email, would spam the customers. Now, before texts are claimed: an automatic
--      one (sent_by is null) or an agent's (sender email @agents.invalid, 7227) is skipped once it waited over
--      text_stale_minutes, or text_retry_paused_minutes while Quo is paused (the agent's sweep answers again if still
--      needed); one a person wrote falls back to email (app.text_fall_back) after the same wait, unless it is over a
--      day old (then it is skipped too). The backlog is
--      settled once when this migration runs.
--   2. The self-heal engine saw only "Texts not going out" and restarted the website, which cannot add credits. While
--      Quo is paused that signal is left out; a new site check "Texts: Quo account" fails instead, at once, with the
--      reason and the step (a To do on Admin > To do and the Admin alert email, as the Quo webhook check of 5950).
--   3. Nothing named the cause in minutes: the check above is recorded on every internal round (5 minutes).
-- No applied migration is edited: functions are wrapped (_pre7336) or patched with a guard that fails when the text to
-- change is not found. SCHEMA_MARKER 7336.

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '7336: the text to change was not found in %: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. waiting texts of kind 'staff': never sent late
create function app.texts_settle_staff(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  v_paused boolean := app.quo_paused(p_now);
  v_wait interval := make_interval(mins => case when v_paused then s.text_retry_paused_minutes else s.text_stale_minutes end);
  o phone_outbox;
  v_dropped integer := 0;
  v_fell integer := 0;
begin
  for o in select * from phone_outbox where status = 'queued' and kind = 'staff'
             and created_at < p_now - v_wait and send_after < p_now - v_wait
           order by send_after limit 500 for update skip locked loop
    -- a person's text older than a day is not emailed either: by then the person has followed up some other way
    if o.sent_by is null or o.created_at < p_now - interval '1 day'
       or exists (select 1 from users u where u.id = o.sent_by and lower(u.email) like '%@agents.invalid') then
      update phone_outbox set status = 'skipped', locked_at = null,
             status_reason = left('not sent: stale (waited over ' || extract(epoch from v_wait)::integer / 60 || ' minutes; never sent late)'
               || case when v_paused then ' while Quo refused texts' else '' end, 300)
       where id = o.id;
      v_dropped := v_dropped + 1;
    else
      perform app.text_fall_back(o.id, case when v_paused then 'Quo is refusing texts: ' || coalesce((select quo_error from phone_provider_state), 'its account')
                                            else 'waited over ' || s.text_stale_minutes || ' minutes' end);
      v_fell := v_fell + 1;
    end if;
  end loop;
  return jsonb_build_object('staff_dropped', v_dropped, 'staff_fell_back', v_fell);
end $$;
revoke all on function app.texts_settle_staff(timestamptz) from public, anon, authenticated;
grant execute on function app.texts_settle_staff(timestamptz) to service_role;

alter function app.server_phone_due(integer) rename to server_phone_due_pre7336;
create function app.server_phone_due(p_limit integer default 20) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb := app.texts_settle_staff(now());
begin
  return app.server_phone_due_pre7336(p_limit) || x;
end $$;
select pg_temp.copy_grants('app.server_phone_due(integer)'::regprocedure, 'app.server_phone_due_pre7336(integer)'::regprocedure);
revoke all on function app.server_phone_due_pre7336(integer) from public, anon, authenticated;

-- ================================================================ 2. the site check "Texts: Quo account"
insert into uptime_checks (key, label, kind, path, sort, advice) values
  ('quo_credits', 'Texts: Quo account', 'internal', null, 12,
   'Quo refuses every text for its account, usually because its prepaid credits ran out. Open Quo > Settings > Billing, add credits and switch on auto-recharge. Texts wait meanwhile: a probe text goes every 30 minutes, the first one that goes ends the pause, and none is sent late.')
on conflict (key) do nothing;

create function app.quo_credits_detail(p_now timestamptz default now()) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select format('Quo refuses every text since %s: %s. %s texts wait (the oldest since %s); the next probe text goes within %s minutes.',
           to_char(q.quo_failed_at at time zone 'America/Toronto', 'Mon DD HH24:MI'), coalesce(q.quo_error, 'its account'),
           (select count(*) from phone_outbox o where o.status = 'queued' and o.send_after <= p_now),
           coalesce((select to_char(min(o.send_after) at time zone 'America/Toronto', 'Mon DD HH24:MI') from phone_outbox o where o.status = 'queued'), 'none'),
           (app.settings()).text_retry_paused_minutes)
    from phone_provider_state q where q.id
$$;
revoke all on function app.quo_credits_detail(timestamptz) from public, anon, authenticated;
grant execute on function app.quo_credits_detail(timestamptz) to service_role;

alter function app.uptime_internal(timestamptz) rename to uptime_internal_pre7336;
create function app.uptime_internal(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.uptime_internal_pre7336(p_now);
  v_paused boolean := app.quo_paused(p_now);
begin
  perform app.uptime_record('quo_credits', not v_paused, null, null, case when v_paused then left(app.quo_credits_detail(p_now), 500) end, p_now);
  return v;
end $$;
select pg_temp.copy_grants('app.uptime_internal(timestamptz)'::regprocedure, 'app.uptime_internal_pre7336(timestamptz)'::regprocedure);
revoke all on function app.uptime_internal_pre7336(timestamptz) from public, anon, authenticated;

-- it alerts at once (a To do and the Admin alert email), as the sign-in texts and the Quo webhook do
select pg_temp.patch_fn('app.uptime_notify(timestamptz)'::regprocedure,
  $o$when r.key in ('backup', 'sms_signin', 'email_cap', 'quo_webhook') then 0 end;$o$,
  $n$when r.key in ('backup', 'sms_signin', 'email_cap', 'quo_webhook', 'quo_credits') then 0 end;$n$);

-- ================================================================ 3. the self-heal engine leaves a Quo pause to that check
-- (a restart or a requeue cannot add credits; it would only file a second To do and a bug report for the same problem)
alter function app.heal_signals(timestamptz) rename to heal_signals_pre7336;
create function app.heal_signals(p_now timestamptz default now())
returns table (source text, key text, fingerprint text, title text, detail text, state text, path text, evidence jsonb)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select * from app.heal_signals_pre7336(p_now) x
   where not (x.source = 'uptime' and x.key = 'quo_credits')
     and not (x.source = 'queue' and x.key = 'phone_outbox_backlog' and app.quo_paused(p_now))
$$;
select pg_temp.copy_grants('app.heal_signals(timestamptz)'::regprocedure, 'app.heal_signals_pre7336(timestamptz)'::regprocedure);
revoke all on function app.heal_signals_pre7336(timestamptz) from public, anon, authenticated;

-- ================================================================ 4. the backlog of Dec 19-20, settled now (not sent late)
select app.texts_settle_staff(now());
select app.uptime_record('quo_credits', not app.quo_paused(), null, null, case when app.quo_paused() then left(app.quo_credits_detail(), 500) end);
