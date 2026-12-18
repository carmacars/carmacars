-- 7233 (REQ-1180): the rest of the tracker customer's account: trips, alerts (emailed and pushed once), a friend's referral code, Admin's list.
--   tracker_customer_trips / tracker_customer_alerts   the history of a customer's trackers (the fleet's tables are keyed by car).
--   app.tracker_ingest wrapper    compares each customer device's hot row before and after a batch: a trip that ended, speeding, a
--                                 low battery, the tracker unplugged. A whole trip inside one batch is not seen (a tracker reports
--                                 every few seconds while driving, so batches hold a few minutes at most).
--   app.job_tracker wrapper       offline alerts (no signal for the fleet's offline_hours) and the retention (trip_days).
--   renter_tracker_alert          the email (no phone number or address in it, REQ-613) and the push (topic alerts, the account's own).
--   server_tracker_customer_join  gains p_ref, a friend's referral code: 500 points to the friend, 250 to this account, once each.
--   server_tracker_customers_admin / _release   Admin's list of tracker customers and a way to free a wrongly claimed tracker.
-- No applied migration is edited. SCHEMA_MARKER 7233.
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

create table tracker_customer_trips (
  id            uuid primary key default gen_random_uuid(),
  device_id     uuid not null references tracker_devices (id) on delete cascade,
  started_at    timestamptz not null,
  ended_at      timestamptz not null check (ended_at >= started_at),
  start_lat     numeric(8, 5), start_lng numeric(8, 5), end_lat numeric(8, 5), end_lng numeric(8, 5),
  km            numeric(8, 1) not null check (km >= 0),
  max_speed_kmh smallint,
  unique (device_id, started_at)
);
create index tracker_customer_trips_device on tracker_customer_trips (device_id, ended_at desc);
create table tracker_customer_alerts (
  id         uuid primary key default gen_random_uuid(),
  device_id  uuid not null references tracker_devices (id) on delete cascade,
  kind       text not null check (kind in ('speeding', 'battery_low', 'unplugged', 'offline')),
  at         timestamptz not null,
  lat        numeric(8, 5), lng numeric(8, 5),
  title      text not null,
  detail     text,
  dedupe_key text not null unique
);
create index tracker_customer_alerts_device on tracker_customer_alerts (device_id, at desc);
alter table tracker_customer_trips enable row level security;
alter table tracker_customer_alerts enable row level security;
revoke all on tracker_customer_trips, tracker_customer_alerts from public, anon, authenticated;
create policy admin_read on tracker_customer_trips for select to authenticated using (app.is_admin());
create policy admin_read on tracker_customer_alerts for select to authenticated using (app.is_admin());
comment on table tracker_customer_trips is 'REQ-1180: trips of a customer tracker, written by the ingest wrapper (7233) when the ignition goes off. Telemetry: no row audit.';
comment on table tracker_customer_alerts is 'REQ-1180: alerts of a customer tracker (speeding, low battery, unplugged, offline), each emailed and pushed to the customer once.';

-- one alert: the row (the key makes it once) and, the first time, the event that emails and pushes it
create function app.tracker_customer_alert(p_device uuid, p_kind text, p_at timestamptz, p_lat numeric, p_lng numeric, p_title text, p_detail text, p_key text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare d tracker_devices; u users; v_id uuid;
begin
  select * into d from tracker_devices where id = p_device and customer_user_id is not null;
  if d.id is null then return; end if;
  insert into tracker_customer_alerts (device_id, kind, at, lat, lng, title, detail, dedupe_key)
  values (p_device, p_kind, p_at, round(p_lat, 5), round(p_lng, 5), p_title, p_detail, p_key) on conflict (dedupe_key) do nothing returning id into v_id;
  if v_id is null then return; end if;
  select * into u from users where id = d.customer_user_id;
  perform app.emit_event('renter_tracker_alert', 'user', d.customer_user_id,
    jsonb_build_object('to', lower(btrim(u.email)), 'user_id', d.customer_user_id, 'first_name', coalesce(nullif(split_part(btrim(coalesce(u.full_name, '')), ' ', 1), ''), 'there'),
                       'alert_title', p_title, 'alert_detail', coalesce(p_detail, ''), 'device_name', coalesce(d.customer_label, 'My tracker')),
    'ctalert:' || v_id);
end $$;

-- the ingest: what changed on each customer device in the batch
alter function app.tracker_ingest(jsonb) rename to tracker_ingest_pre7233;
create function app.tracker_ingest(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s tracker_settings := app.tracker_settings();
  v_names text[];
  b jsonb := '{}'::jsonb;
  r record; o tracker_status; n tracker_status;
  v_res jsonb;
  v_km numeric;
  v_name text;
begin
  if jsonb_typeof(p -> 'points') = 'array' and jsonb_array_length(p -> 'points') <= 5000 then
    select array_agg(distinct x ->> 'device') into v_names from jsonb_array_elements(p -> 'points') x where jsonb_typeof(x) = 'object' and x ->> 'device' is not null;
  end if;
  if v_names is not null then
    select coalesce(jsonb_object_agg(d.id::text, to_jsonb(st)), '{}'::jsonb) into b
      from tracker_devices d join tracker_status st on st.tracker_device_id = d.id
     where d.customer_user_id is not null and (d.serial_number = any (v_names) or d.imei = any (v_names));
  end if;
  v_res := app.tracker_ingest_pre7233(p);
  if b = '{}'::jsonb then return v_res; end if;
  for r in select d.id, coalesce(d.customer_label, 'My tracker') as name from tracker_devices d where d.id::text in (select jsonb_object_keys(b)) loop
    o := jsonb_populate_record(null::tracker_status, b -> r.id::text);
    select * into n from tracker_status where tracker_device_id = r.id;
    continue when n.tracker_device_id is null or n.reported_at is not distinct from o.reported_at;
    v_name := r.name;
    -- a trip ended: the ignition went off
    if o.trip_started_at is not null and n.trip_started_at is null then
      v_km := (coalesce(o.trip_m, 0) + case when o.latitude is not null and n.latitude is not null then round(app.tracker_km(o.latitude, o.longitude, n.latitude, n.longitude) * 1000) else 0 end) / 1000.0;
      if not (v_km < 0.1 and n.reported_at - o.trip_started_at < interval '2 minutes') then
        insert into tracker_customer_trips (device_id, started_at, ended_at, start_lat, start_lng, end_lat, end_lng, km, max_speed_kmh)
        values (r.id, o.trip_started_at, greatest(n.reported_at, o.trip_started_at), o.trip_start_lat, o.trip_start_lng, round(n.latitude, 5), round(n.longitude, 5), round(v_km, 1),
                round(greatest(coalesce(o.trip_max_kmh, 0), coalesce(n.speed_kmh, 0)))::smallint) on conflict do nothing;
      end if;
    end if;
    -- speeding: first time over the fleet's alert level on this trip
    if greatest(coalesce(n.trip_max_kmh, 0), coalesce(n.speed_kmh, 0)) >= s.speed_alert_kmh and coalesce(o.trip_max_kmh, 0) < s.speed_alert_kmh and coalesce(o.speed_kmh, 0) < s.speed_alert_kmh then
      perform app.tracker_customer_alert(r.id, 'speeding', n.reported_at, n.latitude, n.longitude, format('%s: over %s km/h', v_name, s.speed_alert_kmh),
        format('It reached %s km/h at %s.', round(greatest(coalesce(n.trip_max_kmh, 0), coalesce(n.speed_kmh, 0))), app.fmt_at(n.reported_at)),
        'cspeed:' || r.id || ':' || extract(epoch from coalesce(n.trip_started_at, o.trip_started_at, n.reported_at))::bigint);
    end if;
    -- the tracker lost the car's power
    if n.power_on is false and coalesce(o.power_on, true) then
      perform app.tracker_customer_alert(r.id, 'unplugged', n.reported_at, n.latitude, n.longitude, format('%s was unplugged', v_name),
        format('It lost the car''s power at %s and now runs on its own battery (%s).', app.fmt_at(n.reported_at), coalesce(n.battery_pct || '%', 'level unknown')),
        'cpow:' || r.id || ':' || extract(epoch from n.reported_at)::bigint);
    end if;
    -- its own battery is low (once a day)
    if n.battery_pct is not null and n.battery_pct < s.battery_low_pct and (o.battery_pct is null or o.battery_pct >= s.battery_low_pct) then
      perform app.tracker_customer_alert(r.id, 'battery_low', n.reported_at, n.latitude, n.longitude, format('%s has a low battery', v_name),
        format('The tracker''s battery is at %s%%. Start the car to charge it.', n.battery_pct),
        'cbat:' || r.id || ':' || to_char(n.reported_at at time zone 'America/Toronto', 'YYYY-MM-DD'));
    end if;
  end loop;
  return v_res;
end $$;
select pg_temp.copy_grants('app.tracker_ingest(jsonb)'::regprocedure, 'app.tracker_ingest_pre7233(jsonb)'::regprocedure);

-- the hourly job: devices that stopped reporting, and the retention
alter function app.job_tracker(timestamptz) rename to job_tracker_pre7233;
create function app.job_tracker(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.job_tracker_pre7233(p_now); s tracker_settings := app.tracker_settings(); r record; v_off integer := 0;
begin
  for r in select d.id, coalesce(d.customer_label, 'My tracker') as name, st.reported_at, st.latitude, st.longitude from tracker_devices d join tracker_status st on st.tracker_device_id = d.id
            where d.customer_user_id is not null and st.reported_at < p_now - make_interval(hours => s.offline_hours) and st.reported_at > p_now - interval '7 days' loop
    perform app.tracker_customer_alert(r.id, 'offline', p_now, r.latitude, r.longitude, format('%s stopped reporting', r.name),
      format('We have had no signal since %s. Check that it is still plugged in.', app.fmt_at(r.reported_at)), 'coff:' || r.id || ':' || extract(epoch from r.reported_at)::bigint);
    v_off := v_off + 1;
  end loop;
  delete from tracker_customer_trips where ended_at < p_now - make_interval(days => s.trip_days);
  delete from tracker_customer_alerts where at < p_now - make_interval(days => s.trip_days);
  return coalesce(v, '{}'::jsonb) || jsonb_build_object('customer_offline', v_off);
end $$;
select pg_temp.copy_grants('app.job_tracker(timestamptz)'::regprocedure, 'app.job_tracker_pre7233(timestamptz)'::regprocedure);

-- joining with a friend's referral code
drop function public.server_tracker_customer_join(uuid, text, text, text);
create function public.server_tracker_customer_join(p_user uuid, p_serial text, p_imei6 text, p_label text default null, p_ref text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare d tracker_devices; u users; v_label text := nullif(btrim(coalesce(p_label, '')), ''); v_me uuid; v_ref uuid;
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
  -- a friend's referral code: the rental referral's own amounts, once each per account
  v_me := app.rewards_renter_of(p_user);
  if nullif(btrim(coalesce(p_ref, '')), '') is not null and v_me is not null then
    select a.renter_id into v_ref from reward_accounts a where a.referral_code = upper(btrim(p_ref)) and a.renter_id <> v_me;
    if v_ref is not null then
      perform app.rewards_award(v_ref, 'referral_referrer', 'tracker_referral:' || v_me, null, null, 'A friend added a CarmaCars tracker with your link');
      perform app.rewards_award(v_me, 'referral_referred', 'tracker_referral_referred:' || v_me, null, null, 'You added a tracker with a friend''s link');
    end if;
  end if;
  return jsonb_build_object('device_id', d.id);
end $$;

-- what the customer sees, now with the last trips and alerts
create or replace function public.server_tracker_customer_view(p_user uuid) returns jsonb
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
    'points', (select app.rewards_balance(app.rewards_renter_of(p_user))),
    'trips', coalesce((select jsonb_agg(x order by x ->> 'ended_at' desc) from (select jsonb_build_object('device', coalesce(d.customer_label, 'My tracker'), 'started_at', t.started_at, 'ended_at', t.ended_at,
        'km', t.km, 'max_speed_kmh', t.max_speed_kmh) x from tracker_customer_trips t join tracker_devices d on d.id = t.device_id where d.customer_user_id = p_user order by t.ended_at desc limit 20) q), '[]'::jsonb),
    'alerts', coalesce((select jsonb_agg(x order by x ->> 'at' desc) from (select jsonb_build_object('device', coalesce(d.customer_label, 'My tracker'), 'at', a.at, 'kind', a.kind, 'title', a.title, 'detail', a.detail) x
        from tracker_customer_alerts a join tracker_devices d on d.id = a.device_id where d.customer_user_id = p_user order by a.at desc limit 20) q), '[]'::jsonb)) end
$$;

-- Admin: who uses trackers without renting, and a way to free a tracker that was claimed by mistake
create function public.server_tracker_customers_admin(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('user_id', c.user_id, 'name', u.full_name, 'email', u.email, 'joined', c.created_at,
      'points', app.rewards_balance(app.rewards_renter_of(c.user_id)),
      'alerts_30d', (select count(*)::int from tracker_customer_alerts a join tracker_devices d on d.id = a.device_id where d.customer_user_id = c.user_id and a.at > now() - interval '30 days'),
      'devices', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'serial', d.serial_number, 'name', coalesce(d.customer_label, 'My tracker'), 'last_report', nullif(s.reported_at, '-infinity'), 'battery_pct', s.battery_pct)
                           order by d.created_at) from tracker_devices d left join tracker_status s on s.tracker_device_id = d.id where d.customer_user_id = c.user_id), '[]'::jsonb))
    order by c.created_at desc), '[]'::jsonb)
    from tracker_customers c join users u on u.id = c.user_id
   where exists (select 1 from user_roles ur where ur.user_id = p_user and ur.role = 'admin')
$$;
create function public.server_tracker_customer_release(p_user uuid, p_device uuid) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  if not exists (select 1 from user_roles ur where ur.user_id = p_user and ur.role = 'admin') then raise exception 'Admins only' using errcode = '42501'; end if;
  update tracker_devices set status = 'in_stock', customer_user_id = null, customer_label = null where id = p_device and customer_user_id is not null;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- ================================================================ the email and the push
alter function app.notification_recipients(app_events, notification_catalogue) rename to notification_recipients_pre7233;
create function app.notification_recipients(p_event app_events, p_c notification_catalogue)
returns table (audience text, user_id uuid, email text, name text, renter_id uuid, owner_id uuid, immediate boolean)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_c.code = 'renter_tracker_alert' then
    return query select 'renter'::text, (p_event.payload ->> 'user_id')::uuid, p_event.payload ->> 'to', p_event.payload ->> 'first_name', null::uuid, null::uuid, true
                  where nullif(p_event.payload ->> 'to', '') is not null;
    return;
  end if;
  return query select * from app.notification_recipients_pre7233(p_event, p_c);
end $$;
select pg_temp.copy_grants('app.notification_recipients(app_events, notification_catalogue)'::regprocedure, 'app.notification_recipients_pre7233(app_events, notification_catalogue)'::regprocedure);

alter function app.notification_payload(text, app_events, jsonb) rename to ntf_payload_pre7233;
create function app.notification_payload(p_code text, p_event app_events, p_to jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare x jsonb := app.ntf_payload_pre7233(p_code, p_event, p_to);
begin
  if p_code = 'renter_tracker_alert' then
    x := x || jsonb_build_object('first_name', coalesce(nullif(p_event.payload ->> 'first_name', ''), 'there'), 'alert_title', p_event.payload ->> 'alert_title',
                                 'alert_detail', p_event.payload ->> 'alert_detail', 'device_name', p_event.payload ->> 'device_name');
  end if;
  return x;
end $$;
select pg_temp.copy_grants('app.notification_payload(text, app_events, jsonb)'::regprocedure, 'app.ntf_payload_pre7233(text, app_events, jsonb)'::regprocedure);

-- CATALOGUE 7233 START (generated by supabase/seed/7233_gen_catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('renter_tracker_alert', 'renter', '{}'::text[], 'transactional', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', '{{alert_title}}', 'An alert from your CarmaCars tracker.', 'Immediate, when the tracker reports (or an hour after it stops, for no signal)', 'REQ-1180 (7233): a tracker on a customer''s own account (a person who uses CarmaCars trackers without renting) goes over the speed alert level, has a low battery, is unplugged from the car, or stops reporting. One email per alert; the same alert is also a push notification and is listed under My trackers.', null, '/account/trackers', '[{"name":"alert_detail","type":"string"},{"name":"alert_title","type":"string"},{"name":"company_address","type":"string","global":true},{"name":"device_name","type":"string"},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true}]'::jsonb, 'templates/renter_tracker_alert.html', 'templates/renter_tracker_alert.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 7233 END
update notification_catalogue set emitted_by = 'app.tracker_customer_alert (7233): the ingest and hourly job of a customer tracker', push_topic = 'alerts', no_text = true where code = 'renter_tracker_alert';

revoke all on function app.tracker_customer_alert(uuid, text, timestamptz, numeric, numeric, text, text, text),
  public.server_tracker_customer_join(uuid, text, text, text, text), public.server_tracker_customers_admin(uuid), public.server_tracker_customer_release(uuid, uuid) from public, anon, authenticated;
grant execute on function public.server_tracker_customer_join(uuid, text, text, text, text), public.server_tracker_customers_admin(uuid), public.server_tracker_customer_release(uuid, uuid) to service_role;
grant execute on function app.tracker_customer_alert(uuid, text, timestamptz, numeric, numeric, text, text, text) to service_role;
revoke all on function public.server_tracker_customer_view(uuid) from public, anon, authenticated;
grant execute on function public.server_tracker_customer_view(uuid) to service_role;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any (array['notification_recipients_pre7233', 'ntf_payload_pre7233', 'tracker_ingest_pre7233', 'job_tracker_pre7233'])
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
