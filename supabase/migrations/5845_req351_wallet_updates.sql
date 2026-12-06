-- 5845 (REQ-351, the owner, Oct 27: "add the booking to your native calendar and to your apple wallet"): the Google Wallet
-- pass beside the Apple one, and both passes follow the booking after a change. Record: docs/changes/2026-12-04-tw6jrh-w5.md.
--
-- 1. wallet_passes: one row per booking and wallet (apple, google) once the renter added it: the serial (the booking
--    number), an Apple web service token (random, never shown), changed_at (the booking changed) and pushed_at (the
--    wallet was told). A change to the car, the dates, the places or the status of a booking marks its passes changed.
-- 2. wallet_devices: the Apple devices that registered a pass (Apple's PassKit web service: the device, its push token).
-- 3. The server's functions (service role only): server_booking_wallet_issue (the row, made or kept), server_booking_wallet_facts (what a
--    pass shows), server_booking_wallet_check (an Apple request's serial and token), server_booking_wallet_register / _unregister /
--    _serials (the PassKit web service), server_booking_wallet_due and server_booking_wallet_pushed (the job that tells Apple's devices
--    and updates Google's object), server_booking_wallet_failed (a push that failed: counted, and after 5 failures the pass is given
--    up until the booking changes again, so one failing pass never blocks the others). server_jobs_due gains wallet when a
--    pass is waiting.
-- The keys (Apple's Pass Type ID certificate, Google's issuer and service account) are environment values only.
-- No applied migration is edited.

create table wallet_passes (
  id          uuid primary key default gen_random_uuid(),
  booking_id  uuid not null references bookings (id),
  platform    text not null check (platform in ('apple', 'google')),
  serial      text not null,
  auth_token  text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  changed_at  timestamptz not null default now(),
  pushed_at   timestamptz,
  push_attempts integer not null default 0,
  push_gave_up_at timestamptz,
  created_at  timestamptz not null default now(),
  unique (booking_id, platform)
);
create index wallet_passes_due on wallet_passes (changed_at) where pushed_at is null;
alter table wallet_passes enable row level security;
create policy admin_all on wallet_passes for select to authenticated using (app.is_admin());
comment on table wallet_passes is 'REQ-351 (5845): a booking''s Apple or Google Wallet pass once added: its serial, the Apple web service token, when the booking last changed and when the wallet was last told.';
comment on column wallet_passes.auth_token is 'Apple PassKit web service token of this pass (random). Never shown.';

create table wallet_devices (
  device_id   text not null check (length(device_id) between 1 and 200),
  pass_id     uuid not null references wallet_passes (id) on delete cascade,
  push_token  text not null check (length(push_token) between 1 and 200),
  created_at  timestamptz not null default now(),
  primary key (device_id, pass_id)
);
create index wallet_devices_pass on wallet_devices (pass_id);
alter table wallet_devices enable row level security;
create policy admin_all on wallet_devices for select to authenticated using (app.is_admin());
comment on table wallet_devices is 'REQ-351 (5845): the Apple devices that registered a pass (PassKit web service) and their push tokens.';

-- a booking change the pass shows: mark its passes changed
create function app.wallet_booking_changed() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (new.vehicle_id, new.pickup_at, new.return_at, new.pickup_place, new.return_place, new.status)
     is distinct from (old.vehicle_id, old.pickup_at, old.return_at, old.pickup_place, old.return_place, old.status) then
    update wallet_passes set changed_at = now(), pushed_at = null, push_attempts = 0, push_gave_up_at = null where booking_id = new.id;
  end if;
  return null;
end $$;
create trigger bookings_wallet_changed after update of vehicle_id, pickup_at, return_at, pickup_place, return_place, status on bookings
  for each row execute function app.wallet_booking_changed();

create function public.server_booking_wallet_issue(p_booking uuid, p_platform text) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$
  insert into wallet_passes (booking_id, platform, serial, pushed_at)
  select b.id, p_platform, b.booking_number, now() from bookings b where b.id = p_booking
  on conflict (booking_id, platform) do update set serial = excluded.serial
  returning jsonb_build_object('id', id, 'serial', serial, 'auth_token', auth_token, 'changed_at', changed_at)
$$;

create function public.server_booking_wallet_facts(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('booking_id', b.id, 'number', b.booking_number, 'status', b.status, 'car', app.vehicle_name(b.vehicle_id),
    'pickup', b.pickup_at, 'ret', b.return_at, 'place', coalesce(b.pickup_place, 'CarmaCars'), 'return_place', b.return_place,
    'changed_at', (select max(w.changed_at) from wallet_passes w where w.booking_id = b.id))
    from bookings b where b.id = p_booking
$$;

-- an Apple request: the pass by its serial, when the token matches (the server compares; the token is not returned)
create function public.server_booking_wallet_check(p_serial text, p_token text) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('pass_id', w.id, 'booking_id', w.booking_id, 'changed_at', w.changed_at)
    from wallet_passes w where w.platform = 'apple' and w.serial = p_serial and w.auth_token = p_token
$$;

create function public.server_booking_wallet_register(p_serial text, p_token text, p_device text, p_push text) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_pass uuid := (select w.id from wallet_passes w where w.platform = 'apple' and w.serial = p_serial and w.auth_token = p_token);
  v_new boolean;
begin
  if v_pass is null then return 'unauthorized'; end if;
  insert into wallet_devices (device_id, pass_id, push_token) values (left(p_device, 200), v_pass, left(p_push, 200))
  on conflict (device_id, pass_id) do update set push_token = excluded.push_token
  returning (xmax = 0) into v_new;
  return case when v_new then 'created' else 'exists' end;
end $$;

create function public.server_booking_wallet_unregister(p_serial text, p_token text, p_device text) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_pass uuid := (select w.id from wallet_passes w where w.platform = 'apple' and w.serial = p_serial and w.auth_token = p_token);
begin
  if v_pass is null then return 'unauthorized'; end if;
  delete from wallet_devices where device_id = p_device and pass_id = v_pass;
  return 'ok';
end $$;

-- the serials of a device's passes changed since a time (Apple's passesUpdatedSince tag: epoch seconds)
create function public.server_booking_wallet_serials(p_device text, p_since timestamptz) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('serials', coalesce(jsonb_agg(w.serial order by w.serial), '[]'::jsonb), 'last', max(w.changed_at))
    from wallet_devices d join wallet_passes w on w.id = d.pass_id
   where d.device_id = p_device and (p_since is null or w.changed_at > p_since)
$$;

create function public.server_booking_wallet_due(p_limit integer default 50) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'booking_id', w.booking_id, 'platform', w.platform, 'serial', w.serial,
      'push_tokens', (select coalesce(jsonb_agg(d.push_token), '[]'::jsonb) from wallet_devices d where d.pass_id = w.id)) order by w.changed_at), '[]'::jsonb)
    from (select * from wallet_passes where pushed_at is null order by push_attempts, changed_at limit greatest(1, least(p_limit, 200))) w
$$;

create function public.server_booking_wallet_pushed(p_ids uuid[]) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  update wallet_passes set pushed_at = now() where id = any (p_ids) and pushed_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- a push that failed: counted; the 5th failure gives the pass up (pushed_at and push_gave_up_at set) until the booking changes again
create function public.server_booking_wallet_failed(p_ids uuid[]) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  update wallet_passes set push_attempts = push_attempts + 1,
         pushed_at = case when push_attempts + 1 >= 5 then now() end, push_gave_up_at = case when push_attempts + 1 >= 5 then now() end
   where id = any (p_ids) and pushed_at is null;
  select count(*)::integer into n from wallet_passes where id = any (p_ids) and push_gave_up_at is not null;
  return n;
end $$;

alter function app.server_jobs_due() rename to server_jobs_due_pre5845;
create function app.server_jobs_due() returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  return app.server_jobs_due_pre5845() || jsonb_build_object('wallet', exists (select 1 from wallet_passes where pushed_at is null));
end $$;
do $$
declare g text;
begin
  revoke all on function app.server_jobs_due() from public, anon, authenticated;
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.server_jobs_due_pre5845()'::regprocedure, 'execute') then
      execute format('grant execute on function app.server_jobs_due() to %I', g);
    end if;
  end loop;
end $$;

revoke all on function app.wallet_booking_changed(), public.server_booking_wallet_issue(uuid, text), public.server_booking_wallet_facts(uuid), public.server_booking_wallet_check(text, text),
  public.server_booking_wallet_register(text, text, text, text), public.server_booking_wallet_unregister(text, text, text), public.server_booking_wallet_serials(text, timestamptz),
  public.server_booking_wallet_due(integer), public.server_booking_wallet_pushed(uuid[]), public.server_booking_wallet_failed(uuid[]) from public, anon, authenticated;
grant execute on function app.wallet_booking_changed(), public.server_booking_wallet_issue(uuid, text), public.server_booking_wallet_facts(uuid), public.server_booking_wallet_check(text, text),
  public.server_booking_wallet_register(text, text, text, text), public.server_booking_wallet_unregister(text, text, text), public.server_booking_wallet_serials(text, timestamptz),
  public.server_booking_wallet_due(integer), public.server_booking_wallet_pushed(uuid[]), public.server_booking_wallet_failed(uuid[]) to service_role;
