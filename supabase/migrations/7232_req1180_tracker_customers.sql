-- 7232 (REQ-1180): people who use CarmaCars trackers without renting a car.
--   tracker_customers   one row per such account (the role tracker_client; the website and app read it from server_tracker_customer_view)
--   tracker_devices     customer_user_id + customer_label, and the status 'customer' (a device on a person's own car, never in the
--                       fleet lists: Admin's "unpaired" list shows only in_stock). The ingest already writes tracker_status for any
--                       device, so a customer sees live position, speed, ignition, battery and power with no ingest change.
--   Rewards             the account gets a renters row, so Rewards, referral links, the stamp card pass and widgets work unchanged
--                       (build once). One point award a month per live device (reward action tracker_service, 100 points).
--   Claiming a device   needs the serial number and the last 6 digits of the IMEI (both printed on the box and the unit); a wrong pair
--                       and an already claimed device give the same answer, so nobody can probe serials.
-- Trips and alerts history for customer devices needs a device-keyed history table (the fleet ones are keyed by car): open, see REQ-1180.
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

create table tracker_customers (
  user_id    uuid primary key references users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table tracker_customers enable row level security;
revoke all on tracker_customers from public, anon, authenticated;
create policy admin_read on tracker_customers for select to authenticated using (app.is_admin());
comment on table tracker_customers is 'REQ-1180: accounts that use trackers without renting. Reached only through server_tracker_customer_* (service role).';

alter table tracker_devices drop constraint tracker_devices_status_check;
alter table tracker_devices add constraint tracker_devices_status_check check (status in ('in_stock', 'installed', 'removed', 'faulty', 'lost', 'customer'));
alter table tracker_devices add column customer_user_id uuid references users (id), add column customer_label text check (customer_label is null or length(btrim(customer_label)) between 1 and 40);
alter table tracker_devices add constraint tracker_devices_customer_check check ((status = 'customer') = (customer_user_id is not null) and (customer_user_id is null or vehicle_id is null));
create index tracker_devices_customer on tracker_devices (customer_user_id) where customer_user_id is not null;

insert into reward_actions (code, label, detail, points, limit_text, sort)
values ('tracker_service', 'Use a CarmaCars tracker', 'Each month a tracker of yours reports, per tracker.', 100, 'Every month, per tracker', 20)
on conflict (code) do nothing;

-- add a tracker to the account: makes the account a tracker customer (and a Rewards member) and claims the device
create function public.server_tracker_customer_join(p_user uuid, p_serial text, p_imei6 text, p_label text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare d tracker_devices; u users; v_label text := nullif(btrim(coalesce(p_label, '')), '');
begin
  select * into u from users where id = p_user;
  if u.id is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into d from tracker_devices
   where serial_number = btrim(p_serial) and right(regexp_replace(coalesce(imei, ''), '\D', '', 'g'), 6) = btrim(p_imei6)
     and length(btrim(p_imei6)) = 6 and status = 'in_stock' and vehicle_id is null and customer_user_id is null for update;
  if d.id is null then raise exception 'No tracker matches those numbers' using errcode = '22023'; end if;
  insert into tracker_customers (user_id) values (p_user) on conflict do nothing;
  if app.rewards_renter_of(p_user) is null then
    insert into renters (user_id, legal_name, email) values (p_user, u.full_name, u.email);
  end if;
  update tracker_devices set status = 'customer', customer_user_id = p_user, customer_label = left(coalesce(v_label, 'My tracker'), 40) where id = d.id;
  return jsonb_build_object('device_id', d.id);
end $$;

-- what the customer sees: each tracker with its live status, and the Rewards points
create function public.server_tracker_customer_view(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when not exists (select 1 from tracker_customers c where c.user_id = p_user) then null else jsonb_build_object(
    'devices', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', coalesce(d.customer_label, 'My tracker'),
        'status', case when s.reported_at is null or s.reported_at = '-infinity' then 'Waiting for the first signal'
                       when s.reported_at < now() - interval '6 hours' then 'No signal since ' || to_char(s.reported_at at time zone 'America/Toronto', 'Mon FMDD, HH12:MI AM')
                       when coalesce(s.speed_kmh, 0) >= 3 then 'Moving at ' || round(s.speed_kmh) || ' km/h'
                       else 'Parked' end,
        'reported_at', nullif(s.reported_at, '-infinity'), 'lat', s.latitude, 'lng', s.longitude, 'battery_pct', s.battery_pct, 'power_on', s.power_on, 'ignition_on', s.ignition_on)
        order by d.created_at)
      from tracker_devices d left join tracker_status s on s.tracker_device_id = d.id where d.customer_user_id = p_user), '[]'::jsonb),
    'points', (select app.rewards_balance(app.rewards_renter_of(p_user)))) end
$$;

-- once a month per live device
create function app.tracker_service_points(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; n integer := 0;
begin
  if not (app.rewards()).enabled then return 0; end if;
  for r in select d.id, d.customer_user_id from tracker_devices d join tracker_status s on s.tracker_device_id = d.id
            where d.customer_user_id is not null and s.reported_at > p_now - interval '35 days' loop
    if app.rewards_award(app.rewards_renter_of(r.customer_user_id), 'tracker_service', 'tracker:' || r.id || ':' || to_char(p_now at time zone 'America/Toronto', 'YYYY-MM'),
         null, null, 'Tracker service, ' || to_char(p_now at time zone 'America/Toronto', 'FMMonth YYYY')) > 0 then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- the hourly tracker job also awards the month's service points (idempotent per device and month)
alter function app.job_tracker(timestamptz) rename to job_tracker_pre7232;
create function app.job_tracker(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.job_tracker_pre7232(p_now);
begin
  return coalesce(v, '{}'::jsonb) || jsonb_build_object('service_points', app.tracker_service_points(p_now));
end $$;
select pg_temp.copy_grants('app.job_tracker(timestamptz)'::regprocedure, 'app.job_tracker_pre7232(timestamptz)'::regprocedure);

revoke all on function public.server_tracker_customer_join(uuid, text, text, text), public.server_tracker_customer_view(uuid), app.tracker_service_points(timestamptz) from public, anon, authenticated;
grant execute on function public.server_tracker_customer_join(uuid, text, text, text), public.server_tracker_customer_view(uuid) to service_role;
