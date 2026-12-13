-- 7091 (REQ-991, Mahad's edit 37, Dec 7): a renter reviews the rental from the return, not only once it is closed.
-- The owner: "Only renters with a completed booking can review, tied to that booking and car, marked Verified rental. Ask
-- every renter the same way: after return send text and email with review link (about a day later, one reminder); same link
-- on booking page in renter portal." The renter portal and the app show "Review your rental" from the return, and the ask
-- (0146) goes about a day after the return; but the review itself (0016 guard_review, 0034 renter_review_state) waited for
-- the booking to close (the deposit settled), so the link opened "You can review this rental once it is complete". Now the
-- car back (returned) or closed both count as complete. Still one review per booking, by its renter, never an Owner
-- Booking, never before the return. No applied migration is edited.

create or replace function app.guard_review() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
begin
  if tg_op = 'INSERT' then
    select * into b from bookings where id = new.booking_id;
    if b.id is null or b.status not in ('returned', 'closed') then
      raise exception 'A review can be left only once the car is back' using errcode = '23514';
    end if;
    if b.booking_type = 'owner' then
      raise exception 'An Owner Booking is not reviewed' using errcode = '23514';
    end if;
    if new.renter_id is distinct from b.renter_id then
      raise exception 'Only the renter of a booking may review it' using errcode = '23514';
    end if;
    new.vehicle_id := b.vehicle_id;
  elsif (new.booking_id, new.renter_id, new.vehicle_id) is distinct from (old.booking_id, old.renter_id, old.vehicle_id) then
    raise exception 'A review stays with its booking' using errcode = '23514';
  end if;
  if new.status = 'published' then
    new.published_at := coalesce(new.published_at, now());
  end if;
  if new.staff_reply is not null and (tg_op = 'INSERT' or new.staff_reply is distinct from old.staff_reply) then
    new.staff_reply_at := now();
  end if;
  return new;
end $$;

create or replace function app.renter_review_state(p_booking uuid, p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  r reviews;
begin
  perform app.assert_booking_renter(p_booking, p_by);
  select * into b from bookings where id = p_booking;
  select * into r from reviews where booking_id = p_booking;
  return jsonb_build_object(
    'can_review', b.status in ('returned', 'closed') and b.booking_type <> 'owner' and r.id is null,
    'status', b.status,
    'review', case when r.id is null then null else jsonb_build_object(
      'rating', r.rating, 'title', r.title, 'body', r.body, 'status', r.status, 'staff_reply', r.staff_reply,
      'created_at', r.created_at, 'publish_consent', r.publish_consent_at is not null) end);
end $$;

revoke all on function app.guard_review(), app.renter_review_state(uuid, uuid) from public, anon, authenticated;
grant execute on function app.renter_review_state(uuid, uuid) to service_role;
