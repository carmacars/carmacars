-- 5950 (REQ-707, owner Dec 2: "Also, I got this email from QUO"; Dec 4): Quo turned our calls and texts webhook off on Dec 2
-- after our website refused its deliveries for five days (Nov 27 to Dec 2) and nobody was told. The website now asks Quo,
-- every 5 minutes (runPhoneJob, web/src/server/phone.ts), whether the webhook exists, is enabled and has any delivery
-- that went through, and reports it here. Not ok: a site check "Quo calls and texts webhook" fails at once, which opens
-- the To do "Site problem: ..." on Admin > To do and sends the Admin alert email (quiet hours and the daily limit of
-- alert emails apply, as for the text and email-limit checks of 3410); ok again: the alert and its To do close by themselves
-- and one recovery email goes.
insert into uptime_checks (key, label, kind, path, sort, advice) values
  ('quo_webhook', 'Quo calls and texts webhook', 'internal', null, 11,
   'Calls and texts on the CarmaCars number are not reaching the site. Open Quo > Settings > Webhooks: if the webhook is off, switch it on once the site answers (tell your developer first), and Quo sends again what it kept.')
on conflict (key) do nothing;

create function app.quo_webhook_state(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_ok boolean := coalesce((p ->> 'ok')::boolean, false);
begin
  return jsonb_build_object('result', app.uptime_record('quo_webhook', v_ok, null, null,
    case when not v_ok then left(coalesce(nullif(btrim(p ->> 'detail'), ''), 'Quo reports a problem with the webhook'), 500) end));
end $$;

create function public.server_quo_webhook_state(p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.quo_webhook_state(p) $$;
revoke all on function app.quo_webhook_state(jsonb), public.server_quo_webhook_state(jsonb) from public, anon, authenticated;
grant execute on function app.quo_webhook_state(jsonb), public.server_quo_webhook_state(jsonb) to service_role;

-- both at once, as for the backup, the sign-in texts and the email limit: the To do and the alert email, not after a delay
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '5950: the text to change was not found in %: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.uptime_notify(timestamptz)'::regprocedure,
  $o$when r.key in ('backup', 'sms_signin', 'email_cap') then 0 end;$o$,
  $n$when r.key in ('backup', 'sms_signin', 'email_cap', 'quo_webhook') then 0 end;$n$);

-- the site reports this check on its own clock (every 5 minutes, from the website): its time must not hold back the database's
-- own round of the other internal checks and the page probes (app.job_uptime runs a round when no internal check is fresh)
select pg_temp.patch_fn('app.job_uptime(timestamptz)'::regprocedure,
  $o$where kind = 'internal' and enabled and last_checked_at >$o$,
  $n$where kind = 'internal' and enabled and key <> 'quo_webhook' and last_checked_at >$n$);

-- the self-healing engine leaves this check to its own alert (as for the sign-in texts and the email limit): it has no fix to
-- try, so it would only file a second To do and a bug report for the same problem
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;
alter function app.heal_signals(timestamptz) rename to heal_signals_pre5950;
create function app.heal_signals(p_now timestamptz default now())
returns table (source text, key text, fingerprint text, title text, detail text, state text, path text, evidence jsonb)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select * from app.heal_signals_pre5950(p_now) x where not (x.source = 'uptime' and x.key = 'quo_webhook')
$$;
select pg_temp.copy_grants('app.heal_signals(timestamptz)'::regprocedure, 'app.heal_signals_pre5950(timestamptz)'::regprocedure);
