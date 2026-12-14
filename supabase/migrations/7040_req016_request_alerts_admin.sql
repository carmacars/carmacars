-- 7040 (REQ-016, owner Nov 26 and Nov 29 13:41: a new request notifies Admin, customer service and Fleet at once, Sales after
-- 15 minutes when nobody claimed it). Since 6674 (REQ-1087, one alert per request) the only request alert left was
-- staff_booking_request_new, whose audience is customer service, fleet and finance: the Admins got nothing. The Admin
-- part of the 5102 rule alert (booking_requested) comes back, for Admins only, through app.staff_alert (the rule's switch,
-- dedupe and each person's alert settings): the bell notice and an email at once ("Needs you now", app.admin_now_email:
-- past 3 urgent emails an hour it waits for the daily digest). An Admin who also works as salaried staff already gets
-- staff_booking_request_new and gets neither (app.request_alert_told).
-- Customer service, fleet and finance keep their one staff_booking_request_new; Sales keep the open-to-Sales notice after
-- the wait (request_sales_after_minutes). The Admin switch is the alert rule booking_requested (Admin > Settings > Alerts).
-- SCHEMA_MARKER 7040. No applied migration is edited: app.staff_alert_users is wrapped (_pre7040).

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

update staff_alert_rules set who = array['admin'], updated_at = now() where rule = 'booking_requested';

-- an Admin who also works as salaried staff already gets staff_booking_request_new (5644): no second bell, no second email
create function app.request_alert_told(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from staff_profiles sp where sp.user_id = p_user and sp.staff_type = 'va') and app.request_alert_instant(p_user)
$$;
revoke all on function app.request_alert_told(uuid) from public, anon, authenticated;
grant execute on function app.request_alert_told(uuid) to service_role;

alter function app.staff_alert_users(text, jsonb) rename to staff_alert_users_pre7040;
create function app.staff_alert_users(p_rule text, p jsonb) returns table (user_id uuid, audience text)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  return query select x.user_id, x.audience from app.staff_alert_users_pre7040(p_rule, p) x
                where p_rule <> 'booking_requested' or not app.request_alert_told(x.user_id);
end $$;
select pg_temp.copy_grants('app.staff_alert_users(text, jsonb)'::regprocedure, 'app.staff_alert_users_pre7040(text, jsonb)'::regprocedure);
revoke all on function app.staff_alert_users_pre7040(text, jsonb) from public, anon, authenticated;
grant execute on function app.staff_alert_users_pre7040(text, jsonb) to service_role;

-- the bell through app.staff_alert (the rule's switch, its tier, dedupe and each person's alert settings), then the email
create or replace function app.booking_requested_alert() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_title text;
  v_key text := 'booking_requested:' || new.id;
begin
  if new.status::text <> 'requested' or coalesce(new.is_placeholder, false) then return null; end if;
  if tg_op = 'UPDATE' and old.status::text = 'requested' then return null; end if;
  if app.booking_is_test(new.id) then return null; end if;
  begin
    v_title := left(format('New request %s: %s, %s', new.booking_number, app.vehicle_name(new.vehicle_id), app.fmt_time(new.pickup_at)), 140);
    if app.staff_alert('booking_requested', 'booking', new.id, 'requested', v_title,
         left(coalesce((select legal_name from renters where id = new.renter_id), ''), 240),
         jsonb_build_object('booking_id', new.id, 'path_admin', '/admin/bookings/' || new.booking_number, 'path_staff', '/staff/bookings/' || new.booking_number)) is null then
      return null;   -- the rule is off, or this request already alerted
    end if;
    -- the Admins already told by staff_booking_request_new: their email key is used up, so app.admin_now_email skips them
    insert into notification_outbox (id, code, category, priority, audience, recipient_user_id, to_address, to_name, payload, dedupe_key, status, status_reason, send_after)
    select gen_random_uuid(), 'staff_alert_normal', 'transactional', 3, 'staff_admin', u.id, lower(btrim(u.email)), u.full_name,
           jsonb_build_object('title', v_title), 'admin_now|' || v_key || '|' || u.id, 'skipped', 'told by the request alert', now()
      from users u
     where u.status = 'active' and exists (select 1 from user_roles r where r.user_id = u.id and r.role = 'admin') and app.request_alert_told(u.id)
    on conflict (dedupe_key) do nothing;
    perform app.admin_now_email(v_key, v_title, rtrim((app.settings()).notify_base_url, '/') || '/admin/bookings/' || new.booking_number,
      app.notify_type_of('staff_alert_urgent', 'booking_requested'));
  exception when others then raise warning 'request alert not sent to the Admins for %: %', new.booking_number, sqlerrm;
  end;
  return null;
end $$;
revoke all on function app.booking_requested_alert() from public, anon, authenticated;
grant execute on function app.booking_requested_alert() to service_role;
