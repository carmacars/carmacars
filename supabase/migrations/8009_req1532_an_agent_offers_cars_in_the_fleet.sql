-- 8009 (REQ-1532): the Sales agent offered a car that is still being onboarded: no signed terms, never rented, maybe not even with us (CC-11158, Jan 1).
-- Cause: a pickup more than 7 days away counted as "with us" for every car that is not out of service. Now a car still onboarding counts only once it was rented
-- out (the rule of app.vehicle_instant_ok). An agent's offer, the cars named to agents and the site's own offers all read this. A person's own offer is not changed.
create or replace function app.car_with_us(p_vehicle uuid, p_pickup timestamptz) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (select 1 from vehicles v where v.id = p_vehicle and v.status <> 'out_of_service'
                  and (v.status not in ('onboarding', 'ready_to_list')   -- 8009
                       or exists (select 1 from bookings b where b.vehicle_id = v.id and b.status in ('on_rent', 'returned', 'closed'))))
     and (p_pickup > now() + interval '7 days' or app.back_by_word(p_vehicle, p_pickup)   -- 7896
      or app.car_out_blocker(p_vehicle) is null
         and (exists (select 1 from vehicles v where v.id = p_vehicle and v.status = 'available' and v.supply_type <> 'partner'
                 and not exists (select 1 from bookings b where b.vehicle_id = v.id and b.status = 'on_rent'))
              or exists (select 1 from bookings b where b.vehicle_id = p_vehicle and not coalesce(b.is_placeholder, false)
               and (b.status = 'on_rent' and b.return_at between now() and p_pickup
                    or b.status in ('returned', 'closed') and b.checked_in_at between now() - interval '30 days' and now())))) $$;
