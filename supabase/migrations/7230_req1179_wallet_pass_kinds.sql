-- 7230 (REQ-1179): Apple Wallet passes for Sales commissions, Admin, the incident card and a booking in its Rewards tier colour.
--   1. Apple's pass web service accepts the serials 'sales-<user>', 'admin-<user>', 'incident-<user>' and 'tracker-<user>' (REQ-1180).
--   2. server_booking_wallet_facts also returns the renter's user, so the booking pass can show the Rewards tier and points.
--   3. A Rewards change marks the renter's live booking passes changed; a commission change marks the Sales pass changed.
--   4. server_wallet_admin_stats: counts only (visitors now, cars out, due back today, cars listed) for the Admin pass.
--      server_wallet_touch_admin marks every registered Admin pass changed when 15 minutes passed (the wallet job calls it).
set local check_function_bodies = off;

create or replace function public.server_wallet_register(p_device text, p_type text, p_serial text, p_push text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_serial !~ '^(loyalty|owner|sales|admin|incident|tracker)-[0-9a-f-]{36}$' then raise exception 'Unknown pass' using errcode = '22023'; end if;
  insert into wallet_pass_state (serial, user_id) values (p_serial, substring(p_serial from '([0-9a-f-]{36})$')::uuid) on conflict (serial) do nothing;
  insert into wallet_registrations (device_id, pass_type, serial, push_token) values (p_device, p_type, p_serial, p_push)
    on conflict (device_id, pass_type, serial) do update set push_token = excluded.push_token;
end $$;
revoke all on function public.server_wallet_register(text, text, text, text) from public, anon, authenticated;
grant execute on function public.server_wallet_register(text, text, text, text) to service_role;

create or replace function public.server_booking_wallet_facts(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('booking_id', b.id, 'number', b.booking_number, 'status', b.status, 'car', app.vehicle_name(b.vehicle_id),
    'pickup', b.pickup_at, 'ret', b.return_at, 'place', coalesce(b.pickup_place, 'CarmaCars'), 'return_place', b.return_place,
    'renter_user', (select r.user_id from renters r where r.id = b.renter_id),
    'changed_at', (select max(w.changed_at) from wallet_passes w where w.booking_id = b.id))
    from bookings b where b.id = p_booking
$$;

-- a Rewards change (points earned, spent or a new tier): the renter's booking passes show the tier and points
create or replace function app.wallet_touch_booking_rewards() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update wallet_passes w set changed_at = now(), pushed_at = null, push_attempts = 0, push_gave_up_at = null
    from bookings b where b.id = w.booking_id and b.renter_id = new.renter_id and b.status in ('confirmed', 'on_rent');
  return null;
end $$;
revoke all on function app.wallet_touch_booking_rewards() from public, anon, authenticated;
drop trigger if exists reward_ledger_wallet_booking_touch on reward_ledger;
create trigger reward_ledger_wallet_booking_touch after insert on reward_ledger for each row execute function app.wallet_touch_booking_rewards();

-- a commission made or changed: the Sales person's pass changed (only a pass a phone registered has a row)
create or replace function app.wallet_touch_sales_pass() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update wallet_pass_state s set updated_at = now() where s.serial = 'sales-' || new.staff_id;
  return null;
end $$;
revoke all on function app.wallet_touch_sales_pass() from public, anon, authenticated;
drop trigger if exists staff_commissions_wallet_touch on staff_commissions;
create trigger staff_commissions_wallet_touch after insert or update on staff_commissions for each row execute function app.wallet_touch_sales_pass();

create or replace function public.server_wallet_admin_stats(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object(
    'visitors', (select count(*)::int from visitor_sessions v where v.ended_at is null and v.last_seen_at > now() - interval '5 minutes'),
    'cars_out', (select count(*)::int from bookings b where b.status = 'on_rent'),
    'due_back', (select count(*)::int from bookings b where b.status = 'on_rent' and (b.return_at at time zone 'America/Toronto')::date = (now() at time zone 'America/Toronto')::date),
    'cars_listed', (select count(*)::int from vehicles x where x.status in ('available', 'on_rent')))
   where exists (select 1 from user_roles ur where ur.user_id = p_user and ur.role = 'admin')
$$;

create or replace function public.server_wallet_touch_admin() returns integer
language sql security definer set search_path = public, app, pg_temp as $$
  with t as (update wallet_pass_state s set updated_at = now()
    where s.serial like 'admin-%' and s.updated_at < now() - interval '15 minutes' and exists (select 1 from wallet_registrations g where g.serial = s.serial)
    returning 1) select count(*)::int from t
$$;
revoke all on function public.server_wallet_admin_stats(uuid), public.server_wallet_touch_admin() from public, anon, authenticated;
grant execute on function public.server_wallet_admin_stats(uuid), public.server_wallet_touch_admin() to service_role;
