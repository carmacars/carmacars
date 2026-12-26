-- 7768 (REQ-1364, Dec 25 2026; test: supabase/tests/99_r50h2_texts_recover.sql): refused app alerts raise an alarm.
-- Apple refused every alert to an iPhone for days (Firebase: 401 THIRD_PARTY_AUTH_ERROR, its Apple push key) and nothing said
-- so: each alert was tried five times and given up in push_outbox. A new site check "App alerts" (as the Quo account check of
-- 7336) fails when alerts to iPhones or to Android phones are refused and none has gone since: a To do, the Admin alert email,
-- and it closes by itself with the first alert that goes. The self-heal engine leaves it alone: a restart cannot fix a key.
-- No applied migration is edited: functions are wrapped (_pre7768) or patched with a guard. SCHEMA_MARKER 7768.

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
    raise exception '7768: the text to change was not found in %: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

insert into uptime_checks (key, label, kind, path, sort, advice) values
  ('app_alerts', 'App alerts: Apple and Google', 'internal', null, 13,
   'Alerts to the phones with the CarmaCars app are refused. For iPhones this is the Apple push key in Firebase: open Firebase > Project settings > Cloud Messaging, the Apple app, and upload the APNs key with its Key ID and our Team ID. "sign-in refused" is the Firebase service account in the vault. Alerts in the site, emails and texts still go.')
on conflict (key) do nothing;

-- a refused alert that is then read in the portal keeps its answer, or reading it would look like Apple took alerts again
do $$ declare f regprocedure; begin
  foreach f in array array['app.server_push_due(integer,text[])', 'app.server_push_due_pre0970(integer,text[])']::regprocedure[] loop
    perform pg_temp.patch_fn(f, $o$last_error = 'read before it was sent'$o$, $n$last_error = coalesce(o.last_error, 'read before it was sent')$n$);
  end loop;
end $$;

-- what is refused now, in words with no token, name or page; null: nothing. Refused: the answer was about our key or account
-- (not an outage, a quota or one phone's address) and no alert went to that kind of phone since. push_outbox keeps 30 days.
create function app.app_alerts_refused(p_now timestamptz default now()) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  with x as (
    select case s.platform when 'ios' then 'iPhones' else 'Android phones' end as phones, o.sent_at, o.created_at,
           case when o.status <> 'sent' and o.last_error ~ '^(40[13] |Firebase sign-in refused \(40[013])' then o.last_error end as error,
           -- a retry waits five minutes after the answer (0300 server_push_result)
           greatest(o.created_at, o.send_after - interval '5 minutes') as answered
      from push_outbox o join push_subscriptions s on s.id = o.subscription_id
     where s.kind = 'fcm' and o.created_at > p_now - interval '30 days'),
  y as (
    select phones, max(sent_at) as sent, max(answered) filter (where error is not null) as refused,
           (array_agg(coalesce(substring(error from '^[0-9]{3} [A-Z_]+'), substring(error from '^Firebase sign-in refused \([0-9]{3}') || ')') order by created_at desc)
             filter (where error is not null))[1] as answer
      from x group by 1)
  select string_agg(format('Alerts to %s are refused since the last one that went (%s): %s', phones,
           coalesce(to_char(sent at time zone 'America/Toronto', 'Mon DD HH24:MI'), 'none in 30 days'), answer), '. ' order by phones)
    from y where refused > coalesce(sent, '-infinity')
$$;
revoke all on function app.app_alerts_refused(timestamptz) from public, anon, authenticated;
grant execute on function app.app_alerts_refused(timestamptz) to service_role;

alter function app.uptime_internal(timestamptz) rename to uptime_internal_pre7768;
create function app.uptime_internal(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.uptime_internal_pre7768(p_now);
  v_refused text := app.app_alerts_refused(p_now);
begin
  perform app.uptime_record('app_alerts', v_refused is null, null, null, left(v_refused, 500), p_now);
  return v;
end $$;
select pg_temp.copy_grants('app.uptime_internal(timestamptz)'::regprocedure, 'app.uptime_internal_pre7768(timestamptz)'::regprocedure);
revoke all on function app.uptime_internal_pre7768(timestamptz) from public, anon, authenticated;

-- it alerts at once, as the sign-in texts, the Quo webhook and the Quo account do
select pg_temp.patch_fn('app.uptime_notify(timestamptz)'::regprocedure, $o$'quo_webhook', 'quo_credits')$o$, $n$'quo_webhook', 'quo_credits', 'app_alerts')$n$);

alter function app.heal_signals(timestamptz) rename to heal_signals_pre7768;
create function app.heal_signals(p_now timestamptz default now())
returns table (source text, key text, fingerprint text, title text, detail text, state text, path text, evidence jsonb)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select * from app.heal_signals_pre7768(p_now) x where not (x.source = 'uptime' and x.key = 'app_alerts')
$$;
select pg_temp.copy_grants('app.heal_signals(timestamptz)'::regprocedure, 'app.heal_signals_pre7768(timestamptz)'::regprocedure);
revoke all on function app.heal_signals_pre7768(timestamptz) from public, anon, authenticated;
