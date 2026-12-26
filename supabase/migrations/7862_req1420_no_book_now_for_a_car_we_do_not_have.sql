-- REQ-1420, REQ-012: a car we do not have yet (still onboarding), or no longer have, is booked by request. The handover check refuses such a car
-- (vehicle_status), so "Book right away" and "Book instantly" must not let a renter pay for it. A person sends the offer.
-- A car that is still marked onboarding but was already handed to a renter is one we have (Dec 26: two such cars were out).
create or replace function app.vehicle_instant_ok(p_vehicle uuid) returns boolean language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce((select not coalesce(v.is_sample, false) and v.status not in ('exited', 'total_loss', 'declined')
                     and (v.status <> 'onboarding' or exists (select 1 from bookings b where b.vehicle_id = v.id and b.status in ('on_rent', 'returned', 'closed'))) and not coalesce(o.instant_book_off, false)
                     from vehicles v left join owners o on o.id = v.owner_id where v.id = p_vehicle), false)
$$;
