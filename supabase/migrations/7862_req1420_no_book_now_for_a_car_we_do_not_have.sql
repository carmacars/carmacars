-- REQ-1420, REQ-012: a car we do not have yet (still onboarding), or no longer have, is booked by request. The handover check refuses such a car
-- (vehicle_status), so "Book right away" and "Book instantly" must not let a renter pay for it. A person sends the offer.
create or replace function app.vehicle_instant_ok(p_vehicle uuid) returns boolean language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce((select not coalesce(v.is_sample, false) and v.status not in ('onboarding', 'exited', 'total_loss', 'declined') and not coalesce(o.instant_book_off, false)
                     from vehicles v left join owners o on o.id = v.owner_id where v.id = p_vehicle), false)
$$;
