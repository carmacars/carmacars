-- 5230: one due-back alert per return (REQ-146, the owner Nov 28 11:04: "I got the due back alert twice"; tests:
-- supabase/tests/99_ops_alerts_tasks_ads.sql). SCHEMA_MARKER 5230.
-- 5102 sent two alerts for one return time: "CC-10075 is due back at 10:00 am" 30 minutes before (booking_return_soon)
-- and "CC-10075 is due back now: 10:00 am" at the time (booking_return_due). Now a return gives one of them: the "now"
-- alert goes only when no "due back at" alert went for the same booking and return time (the job ran late, or that rule
-- is off). "Not back" (0970, booking_not_back) stays: it comes only when the car is late.
-- Re-run safe: create or replace.
set local check_function_bodies = off;

create or replace function app.return_due_alerts(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; n integer := 0; v_due boolean; v_epoch bigint;
begin
  for r in select b.id, b.booking_number, b.return_at, app.vehicle_name(b.vehicle_id) car, rn.legal_name, rn.mobile
             from bookings b left join renters rn on rn.id = b.renter_id
            where b.status in ('on_rent', 'confirmed') and b.booking_type <> 'owner' and not coalesce(b.is_placeholder, false)
              and app.booking_is_out(b, p_now) and b.checked_in_at is null
              and b.return_at between p_now - interval '15 minutes' and p_now + interval '30 minutes'
              and not app.booking_is_test(b.id) loop
    v_due := r.return_at <= p_now;
    v_epoch := extract(epoch from r.return_at)::bigint;
    -- 5230: one alert a return: "due back now" only when "due back at" did not go for this return time
    continue when v_due and exists (select 1 from app_events e where e.entity = 'booking' and e.entity_id = r.id
                                     and e.code like 'staff\_alert\_%' and e.payload ->> 'kind' = 'booking_return_soon:soon:' || v_epoch);
    if app.staff_alert(case when v_due then 'booking_return_due' else 'booking_return_soon' end, 'booking', r.id,
         case when v_due then 'due:' else 'soon:' end || v_epoch,
         left(format('%s %s %s', r.booking_number, case when v_due then 'is due back now:' else 'is due back at' end, app.fmt_time(r.return_at)), 140),
         left(concat_ws('. ', r.car, nullif(btrim(coalesce(r.legal_name, '')), ''), case when nullif(btrim(coalesce(r.mobile, '')), '') is not null then 'call ' || r.mobile end), 240),
         jsonb_build_object('booking_id', r.id, 'path_admin', '/admin/bookings/' || r.booking_number, 'path_staff', '/staff/bookings/' || r.booking_number)) is not null then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

update staff_alert_rules set hint = '5230: at the return time of a car that is not back yet, only when the 30-minute "due back at" alert did not go for that return.'
 where rule = 'booking_return_due';

revoke all on function app.return_due_alerts(timestamptz) from public, anon, authenticated;
grant execute on function app.return_due_alerts(timestamptz) to service_role;
