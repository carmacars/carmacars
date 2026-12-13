-- 7040 (REQ-016, owner Nov 26 and Nov 29 13:41: a new request notifies Admin, customer service and Fleet at once, Sales after
-- 15 minutes when nobody claimed it). Since 6674 (REQ-1087, one alert per request) the only request alert left was
-- staff_booking_request_new, whose audience is customer service, fleet and finance: the Admins got nothing. The Admin
-- part of the 5102 rule alert (booking_requested) comes back, for Admins only, as one alert each: the bell notice and an
-- email at once ("Needs you now", app.admin_now_email: past 3 urgent emails an hour it waits for the daily digest).
-- Customer service, fleet and finance keep their one staff_booking_request_new; Sales keep the open-to-Sales notice after
-- the wait (request_sales_after_minutes). The Admin switch is the alert rule booking_requested (Admin > Settings > Alerts).
-- SCHEMA_MARKER 7040. No applied migration is edited.

update staff_alert_rules set who = array['admin'], updated_at = now() where rule = 'booking_requested';

create or replace function app.booking_requested_alert() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_title text;
  v_url text;
begin
  if new.status::text <> 'requested' or coalesce(new.is_placeholder, false) then return null; end if;
  if tg_op = 'UPDATE' and old.status::text = 'requested' then return null; end if;
  if app.booking_is_test(new.id) then return null; end if;
  if not coalesce((select r.enabled from staff_alert_rules r where r.rule = 'booking_requested'), true) then return null; end if;
  begin
    v_title := left(format('New request %s: %s, %s', new.booking_number, app.vehicle_name(new.vehicle_id), app.fmt_time(new.pickup_at)), 140);
    v_url := rtrim((app.settings()).notify_base_url, '/') || '/admin/bookings/' || new.booking_number;
    insert into notifications (user_id, code, title, body, url, entity, entity_id, dedupe_key)
    select u.id, 'staff_booking_request_new', v_title, left(coalesce((select legal_name from renters where id = new.renter_id), ''), 240),
           '/admin/bookings/' || new.booking_number, 'booking', new.id, 'admin_request:' || new.id || ':' || u.id
      from users u
     where u.status = 'active' and exists (select 1 from user_roles r where r.user_id = u.id and r.role = 'admin')
    on conflict (dedupe_key) do nothing;
    perform app.admin_now_email('booking_requested:' || new.id, v_title, v_url, app.notify_type_of('staff_booking_request_new'));
  exception when others then raise warning 'request alert not sent to the Admins for %: %', new.booking_number, sqlerrm;
  end;
  return null;
end $$;
revoke all on function app.booking_requested_alert() from public, anon, authenticated;
grant execute on function app.booking_requested_alert() to service_role;
