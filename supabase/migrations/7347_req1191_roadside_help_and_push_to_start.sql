-- 7347 (REQ-1191): the roadside help Live Activity and push-to-start.
-- 1. Roadside help: A renter with an open accident or breakdown whose written report and
-- photos are still due sees the report clock on the Lock Screen and in the Dynamic Island (the app's "Work" activity,
-- kind help). This is the one read: the newest open incident of the renter's bookings with its report still owed.
-- Numbers only: the incident number, its kind and the deadline. No place, no description, no other party.
create function public.server_renter_open_incident(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('number', i.incident_number, 'kind', i.kind, 'due_at', i.renter_report_due_at)
    from incidents i
    join bookings b on b.id = i.booking_id
    join renters r on r.id = b.renter_id
   where r.user_id = p_user
     and i.kind in ('accident', 'breakdown')
     and i.status <> 'closed'
     and i.renter_report_due_at is not null
     and i.renter_report_received_at is null
   order by i.reported_at desc
   limit 1
$$;
revoke all on function public.server_renter_open_incident(uuid) from public, anon, authenticated;
grant execute on function public.server_renter_open_incident(uuid) to service_role;

-- 2. Push-to-start (iOS 17.2): the app posts the phone's push-to-start token (route live.start). The wallet job reads the
--    account's glance and, when a trip or work activity should be showing and none is running, starts it by APNs, so the Lock Screen
--    and Dynamic Island show it with the app closed. A start is sent once per shown state (the hash), so a person who dismissed the
--    activity is not given it again until what it shows changes or ends. A device secret: service role only.
create table live_activity_starts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users (id) on delete cascade,
  push_token text not null check (push_token ~ '^[0-9a-f]{20,255}$'),
  trip_hash  text,
  work_hash  text,
  checked_at timestamptz,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index live_activity_starts_token on live_activity_starts (push_token);
create index live_activity_starts_user on live_activity_starts (user_id);
alter table live_activity_starts enable row level security;
create policy admin_all on live_activity_starts for select to authenticated using (app.is_admin());
create trigger audit_live_activity_starts after insert or update or delete on live_activity_starts for each row execute function app.audit_row();
revoke all on live_activity_starts from public, anon, authenticated;
comment on table live_activity_starts is 'REQ-1191 (7347): push-to-start tokens of phones (a device secret: service role only). trip_hash and work_hash are the shown state of the last start, so one state is started once.';

create function public.server_live_activity_start_register(p_user uuid, p_token text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  delete from live_activity_starts where updated_at < now() - interval '90 days';
  delete from live_activity_starts where push_token = lower(p_token) and user_id <> p_user;
  insert into live_activity_starts (user_id, push_token) values (p_user, lower(p_token))
  on conflict (push_token) do update set user_id = excluded.user_id, updated_at = now();
end $$;

-- who to look at now: phones not checked in the last 10 minutes, with the kinds that already have a running activity
create function public.server_live_activity_start_due(p_limit integer default 100) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'user_id', t.user_id, 'token', t.push_token, 'trip_hash', t.trip_hash, 'work_hash', t.work_hash, 'email', u.email,
           'running', coalesce((select jsonb_agg(distinct a.kind) from live_activity_tokens a where a.user_id = t.user_id and a.created_at > now() - interval '8 hours'), '[]'::jsonb))), '[]'::jsonb)
    from (select * from live_activity_starts where checked_at is null or checked_at < now() - interval '10 minutes'
           order by checked_at nulls first limit greatest(1, least(coalesce(p_limit, 100), 500))) t join users u on u.id = t.user_id
$$;
create function public.server_live_activity_start_done(p_id uuid, p_trip_hash text, p_work_hash text, p_drop boolean default false) returns void
language sql security definer set search_path = public, app, pg_temp as $$
  with d as (delete from live_activity_starts where id = p_id and p_drop returning 1)
  update live_activity_starts set trip_hash = p_trip_hash, work_hash = p_work_hash, checked_at = now() where id = p_id and not p_drop
$$;
revoke all on function public.server_live_activity_start_register(uuid, text), public.server_live_activity_start_due(integer), public.server_live_activity_start_done(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.server_live_activity_start_register(uuid, text), public.server_live_activity_start_due(integer), public.server_live_activity_start_done(uuid, text, text, boolean) to service_role;

-- the wallet job also runs when a phone's start token is waiting to be looked at (wraps the newest server_jobs_due)
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;
alter function app.server_jobs_due() rename to server_jobs_due_pre7347;
create function app.server_jobs_due() returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.server_jobs_due_pre7347();
begin
  if exists (select 1 from live_activity_starts where checked_at is null or checked_at < now() - interval '10 minutes') then
    v := v || jsonb_build_object('wallet', true);
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.server_jobs_due()'::regprocedure, 'app.server_jobs_due_pre7347()'::regprocedure);
