-- 7895 (REQ-1479, the owner, Dec 29): "there are cars sitting, which is also an issue. Get everything rented out and make sure the agents are
-- working as hard as they can". 7889 let code and the agents offer, for the next 7 days, only a car that came back in the last 30 days or is due
-- back. So a car nobody rented for a month was never offered, and stayed unrented. Seen Dec 29: an agent offered a renter a car at several
-- times the price because the site refused three free ones.
-- 1. A car of our own fleet marked available, with nothing out on it, is with us. A partner's car still needs a return in the last 30 days.
--    A car that must not be offered is out of service or has an open "offer_hold" To do, as before.
-- 2. "try to move them to similar price points or similar classes": the refusal lists the cars an agent can offer with their totals, the one
--    nearest in price to the booking first.
create or replace function app.car_with_us(p_vehicle uuid, p_pickup timestamptz) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (select 1 from vehicles v where v.id = p_vehicle and v.status <> 'out_of_service')
     and (p_pickup > now() + interval '7 days'
      or app.car_out_blocker(p_vehicle) is null
         and (exists (select 1 from vehicles v where v.id = p_vehicle and v.status = 'available' and v.supply_type <> 'partner'
                 and not exists (select 1 from bookings b where b.vehicle_id = v.id and b.status = 'on_rent'))
              or exists (select 1 from bookings b where b.vehicle_id = p_vehicle and not coalesce(b.is_placeholder, false)
               and (b.status = 'on_rent' and b.return_at between now() and p_pickup
                    or b.status in ('returned', 'closed') and b.checked_in_at between now() - interval '30 days' and now()))))
$$;

do $do$
declare d text := pg_get_functiondef('app.send_offer(uuid,uuid,text,timestamptz)'::regprocedure);
        o text := $q$string_agg(app.vehicle_name(c.vehicle_id), ', ')$q$;
begin
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then
    raise exception '7895: the text to change is not in app.send_offer exactly once';
  end if;
  execute replace(d, o, $q$string_agg(app.vehicle_name(c.vehicle_id) || ' (' || app.fmt_money(c.total_cents) || ')', ', ' order by abs(c.total_cents - coalesce(b.total_due_at_booking_cents, 0)), c.total_cents)$q$);
end $do$;
