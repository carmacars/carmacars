-- 5800 (REQ-190, owner, early Nov): "the bookings that come through ... don't show up as booked or whatever cuz payment hasn't
-- been recorded or pickup hasn't been done. That's not a good workflow and it fucks up our operations."
-- A confirmed booking is booked from the moment it is confirmed: it blocks its car's calendar (bookings.blocks_calendar, on by
-- default; app.vehicle_is_available) and it shows on the staff Today board with two open steps of its own: the payment (when
-- the renter's payments do not yet cover the booking) and the pickup (until it is recorded). It never disappears while it
-- waits for either. app.today_board lists them for the staff who check cars out (app.user_may_handover): confirmed bookings of
-- renters (not owner trips or placeholders) whose pickup is within 3 days or already past, and whose return is not yet.
-- Read through public.server_today_board (the server role, after the page has signed the staff member in).
set local check_function_bodies = off;

create or replace function app.today_board(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app as $$
  select coalesce(jsonb_agg(t.x order by t.x ->> 'pickup_at', t.x ->> 'booking_number'), '[]'::jsonb) from (
    select jsonb_build_object(
             'booking_number', b.booking_number, 'vehicle', app.vehicle_name(b.vehicle_id),
             'renter', (select r.legal_name from renters r where r.id = b.renter_id),
             'pickup_at', b.pickup_at, 'return_at', b.return_at, 'blocks_calendar', b.blocks_calendar,
             'payment_open', d.due > 0, 'due_cents', d.due,
             'pickup_open', b.handed_over_at is null, 'pickup_late', b.handed_over_at is null and b.pickup_at < now()) x
      from bookings b
      cross join lateral (select case when b.booking_type = 'owner' or app.booking_bills_insurer(b) then 0
                                 else greatest(0, coalesce(b.total_due_at_booking_cents, 0) - app.booking_paid_cents(b.id)) end as due) d
     where b.status = 'confirmed' and b.booking_type <> 'owner' and not coalesce(b.is_placeholder, false)
       and b.pickup_at < now() + interval '3 days' and b.return_at > now()
  ) t
  where app.user_may_handover(p_user)
$$;

create or replace function public.server_today_board(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app as $$ select app.today_board(p_user) $$;

revoke all on function app.today_board(uuid) from public, anon, authenticated;
revoke all on function public.server_today_board(uuid) from public, anon, authenticated;
grant execute on function public.server_today_board(uuid) to service_role;
