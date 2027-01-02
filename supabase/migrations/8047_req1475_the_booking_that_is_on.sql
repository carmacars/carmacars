-- 8047 (REQ-1475): the caller pop-up's booking. A car on rent or a confirmed booking comes before an old open request or offer
-- for earlier dates (it was read out on a call as if it were the present one). Only the order changes.
CREATE OR REPLACE FUNCTION app.caller_booking(p_renter uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'pg_temp'
AS $function$
  select b.id from bookings b
   where b.renter_id = p_renter and not coalesce(b.is_placeholder, false)
     and (b.status::text = 'on_rent' or (b.status::text in ('confirmed', 'pending_payment', 'offered', 'requested') and b.return_at > now()))
   order by case when b.status::text = 'on_rent' or (b.status::text = 'confirmed' and b.pickup_at <= now()) then 0
                 when b.status::text = 'confirmed' then 1 else 2 end, b.pickup_at
   limit 1
$function$;
