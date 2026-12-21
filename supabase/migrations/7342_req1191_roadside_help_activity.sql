-- 7342 (REQ-1191): the roadside help Live Activity. A renter with an open accident or breakdown whose written report and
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
