-- 5981 (queue 240, REQ-772): the stamp card in Apple Wallet and Google Wallet updates by itself when a trip is stamped.
--   wallet_pass_state      one row per card (serial 'loyalty-<user id>'): when its stamps last changed and when the phones were told
--   wallet_registrations   Apple: a phone registered for a card (device, push token); Google: a renter who tapped Save
--                          (pass_type 'google', device_id = the Google object id, no push token)
-- Apple's pass web service (/api/wallet/apple/v1/...) reads and writes these through the service-role functions below;
-- the hourly job (/api/jobs/wallet) pushes the phones whose card changed. Nothing here is reachable by a renter.
set local check_function_bodies = off;

create table wallet_pass_state (
  serial     text primary key,
  user_id    uuid not null,
  updated_at timestamptz not null default now(),
  pushed_at  timestamptz
);
create table wallet_registrations (
  device_id  text not null,
  pass_type  text not null,
  serial     text not null,
  push_token text,
  created_at timestamptz not null default now(),
  primary key (device_id, pass_type, serial)
);
create index wallet_registrations_serial on wallet_registrations (serial);
alter table wallet_pass_state enable row level security;
alter table wallet_registrations enable row level security;
revoke all on wallet_pass_state, wallet_registrations from public, anon, authenticated;

-- a rental that earns points is a new stamp: the card changed
create function app.wallet_touch_card() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare v_user uuid;
begin
  if new.kind = 'earn' and new.action = 'rental' and new.points > 0 then
    select r.user_id into v_user from renters r where r.id = new.renter_id;
    if v_user is not null then
      insert into wallet_pass_state (serial, user_id, updated_at) values ('loyalty-' || v_user, v_user, now())
        on conflict (serial) do update set updated_at = now();
    end if;
  end if;
  return null;
end $$;
create trigger reward_ledger_wallet_touch after insert on reward_ledger for each row execute function app.wallet_touch_card();

create function public.server_wallet_trips(p_user uuid) returns integer
language sql stable security definer set search_path = public, app as $$
  select count(*)::int from bookings b join renters r on r.id = b.renter_id
   where r.user_id = p_user and b.status = 'closed' and b.booking_type <> 'owner' $$;

create function public.server_wallet_register(p_device text, p_type text, p_serial text, p_push text) returns void
language plpgsql security definer set search_path = public, app as $$
begin
  if p_serial !~ '^loyalty-[0-9a-f-]{36}$' then raise exception 'Unknown pass' using errcode = '22023'; end if;
  insert into wallet_pass_state (serial, user_id) values (p_serial, substr(p_serial, 9)::uuid) on conflict (serial) do nothing;
  insert into wallet_registrations (device_id, pass_type, serial, push_token) values (p_device, p_type, p_serial, p_push)
    on conflict (device_id, pass_type, serial) do update set push_token = excluded.push_token;
end $$;

create function public.server_wallet_unregister(p_device text, p_type text, p_serial text) returns void
language sql security definer set search_path = public, app as $$
  delete from wallet_registrations where device_id = p_device and pass_type = p_type and serial = p_serial $$;

-- Apple asks: which cards on this phone changed since my last tag? (the tag is the epoch seconds of the newest change)
create function public.server_wallet_serials(p_device text, p_type text, p_since bigint) returns jsonb
language sql stable security definer set search_path = public, app as $$
  select case when count(*) = 0 then null else jsonb_build_object('serialNumbers', jsonb_agg(s.serial order by s.serial), 'lastUpdated', max(extract(epoch from s.updated_at)::bigint)::text) end
    from wallet_registrations g join wallet_pass_state s on s.serial = g.serial
   where g.device_id = p_device and g.pass_type = p_type and extract(epoch from s.updated_at)::bigint > coalesce(p_since, 0) $$;

create function public.server_wallet_card_state(p_serial text) returns jsonb
language sql stable security definer set search_path = public, app as $$
  select jsonb_build_object('user_id', s.user_id, 'updated', extract(epoch from s.updated_at)::bigint) from wallet_pass_state s where s.serial = p_serial $$;

-- the cards whose phones have not been told about the latest change (Apple with a push token, Google with an object)
create function public.server_wallet_pending() returns jsonb
language sql stable security definer set search_path = public, app as $$
  select coalesce(jsonb_agg(jsonb_build_object('serial', s.serial, 'user_id', s.user_id, 'type', g.pass_type, 'device', g.device_id, 'push', g.push_token) order by s.serial, g.device_id), '[]'::jsonb)
    from wallet_pass_state s join wallet_registrations g on g.serial = s.serial
   where s.updated_at > coalesce(s.pushed_at, '-infinity'::timestamptz) and (g.pass_type = 'google' or g.push_token is not null) $$;

create function public.server_wallet_pushed(p_serials text[]) returns void
language sql security definer set search_path = public, app as $$
  update wallet_pass_state set pushed_at = now() where serial = any (p_serials) $$;

revoke all on function app.wallet_touch_card(), public.server_wallet_trips(uuid), public.server_wallet_register(text, text, text, text), public.server_wallet_unregister(text, text, text),
  public.server_wallet_serials(text, text, bigint), public.server_wallet_card_state(text), public.server_wallet_pending(), public.server_wallet_pushed(text[]) from public, anon, authenticated;
grant execute on function public.server_wallet_trips(uuid), public.server_wallet_register(text, text, text, text), public.server_wallet_unregister(text, text, text),
  public.server_wallet_serials(text, text, bigint), public.server_wallet_card_state(text), public.server_wallet_pending(), public.server_wallet_pushed(text[]) to service_role;
