-- 7797 (REQ-1425, Dec 26 2026): the car of each booking, so the app's lists can show the photo of the car's card on the
-- website beside a booking. Only ids; the caller names bookings the person already read. The server only.
create function public.server_booking_cars(p_bookings text[]) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_object_agg(b.booking_number, b.vehicle_id), '{}'::jsonb)
    from bookings b where b.booking_number = any (p_bookings[1:300]) and b.vehicle_id is not null
$$;
revoke all on function public.server_booking_cars(text[]) from public, anon, authenticated;
grant execute on function public.server_booking_cars(text[]) to service_role;
