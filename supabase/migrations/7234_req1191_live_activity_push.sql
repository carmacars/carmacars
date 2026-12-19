-- 7234 (REQ-1191): Live Activity updates by push, so the Dynamic Island changes while the app is closed.
--   live_activity_tokens        the push token of each running activity (the app posts it when the activity starts or the token changes).
--   server_live_activity_*      register, list what is due, record what was sent, drop an ended or refused activity.
--   server_jobs_due             `wallet` is also true while an activity is live and unchanged for 5 minutes, so the existing job
--                               (web/src/app/api/jobs/wallet) runs every tick only while someone has an activity.
-- Nothing is sent until the server has the Apple push key (APNS_KEY_P8, APNS_KEY_ID, APNS_TEAM_ID); the tokens are kept either way.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

create table live_activity_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users (id) on delete cascade,
  kind        text not null check (kind in ('trip', 'work')),
  activity_id text not null check (length(activity_id) between 1 and 80),
  push_token  text not null check (push_token ~ '^[0-9a-f]{20,255}$'),
  last_hash   text,
  sent_at     timestamptz,
  created_at  timestamptz not null default now(),
  unique (user_id, kind, activity_id)
);
create unique index live_activity_tokens_token on live_activity_tokens (push_token);
alter table live_activity_tokens enable row level security;
revoke all on live_activity_tokens from public, anon, authenticated;
comment on table live_activity_tokens is 'REQ-1191: Live Activity push tokens (a device secret: service role only). Rows older than 8 hours are dropped, the longest iOS keeps an activity.';

create function public.server_live_activity_register(p_user uuid, p_kind text, p_activity text, p_token text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_kind not in ('trip', 'work') then raise exception 'Unknown activity' using errcode = '22023'; end if;
  delete from live_activity_tokens where created_at < now() - interval '8 hours';
  delete from live_activity_tokens where push_token = lower(p_token) and (user_id, kind, activity_id) is distinct from (p_user, p_kind, p_activity);
  insert into live_activity_tokens (user_id, kind, activity_id, push_token) values (p_user, p_kind, p_activity, lower(p_token))
  on conflict (user_id, kind, activity_id) do update set push_token = excluded.push_token, last_hash = null;
end $$;

-- what to look at now: activities not checked in the last 5 minutes
create function public.server_live_activity_due(p_limit integer default 100) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'user_id', t.user_id, 'kind', t.kind, 'token', t.push_token, 'hash', t.last_hash, 'email', u.email)), '[]'::jsonb)
    from (select * from live_activity_tokens where created_at > now() - interval '8 hours' and (sent_at is null or sent_at < now() - interval '5 minutes')
           order by sent_at nulls first limit greatest(1, least(coalesce(p_limit, 100), 500))) t join users u on u.id = t.user_id
$$;
create function public.server_live_activity_done(p_id uuid, p_hash text, p_drop boolean default false) returns void
language sql security definer set search_path = public, app, pg_temp as $$
  with d as (delete from live_activity_tokens where id = p_id and p_drop returning 1)
  update live_activity_tokens set last_hash = p_hash, sent_at = now() where id = p_id and not p_drop
$$;

alter function app.server_jobs_due() rename to server_jobs_due_pre7234;
create function app.server_jobs_due() returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.server_jobs_due_pre7234();
begin
  if exists (select 1 from live_activity_tokens where created_at > now() - interval '8 hours' and (sent_at is null or sent_at < now() - interval '5 minutes')) then
    v := v || jsonb_build_object('wallet', true);
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.server_jobs_due()'::regprocedure, 'app.server_jobs_due_pre7234()'::regprocedure);

revoke all on function public.server_live_activity_register(uuid, text, text, text), public.server_live_activity_due(integer), public.server_live_activity_done(uuid, text, boolean),
  app.server_jobs_due_pre7234() from public, anon, authenticated;
grant execute on function public.server_live_activity_register(uuid, text, text, text), public.server_live_activity_due(integer), public.server_live_activity_done(uuid, text, boolean),
  app.server_jobs_due_pre7234() to service_role;
