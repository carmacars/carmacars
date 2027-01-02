-- REQ-1474: what happens once is never charged again on an added day. 7925 left out the delivery and pickup lines. Left out here too: an extra
-- priced per trip or by the hour (flowers, a full tank, a chauffeur), and a delivery, pickup or drop-off that staff typed in as "Other charge".
-- A typed charge is told apart by its words: it must name a delivery, pickup, drop-off or collection. It stays in when it is rent (app.custom_line_is_rental:
-- a rate adjustment), names a period ("a day", "per week", "3 days", "daily"), or is about using the car for deliveries or a pickup truck.
-- Every caller (the extend page, the agents, staff edits, the approval) reads this one function. An extension that is already approved keeps the price shown.
create or replace function app.booking_day_price(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select a || jsonb_build_object('total_cents', t.total, 'hst_cents', (a ->> 'hst_cents')::bigint - o.hst, 'per_day_cents', round(t.total::numeric / greatest((a ->> 'days')::integer, 1))::bigint)
    from app.booking_all_in(p_booking) a
    cross join lateral (select coalesce(sum(x.amount_cents + x.hst_cents), 0)::bigint as total, coalesce(sum(x.hst_cents), 0)::bigint as hst from booking_line_items x
                         where x.booking_id = p_booking and x.stage = 'booking' and x.voided_at is null and x.charged_to_renter and x.extension_id is null
                           and (x.charge_type in ('delivery', 'pickup')
                                or exists (select 1 from booking_addons ba where (ba.id = x.booking_addon_id or ba.line_item_id = x.id) and ba.pricing_unit in ('per_trip', 'per_hour'))
                                or x.charge_type = 'custom_fee' and x.amount_cents > 0 and not app.custom_line_is_rental(x.description)
                                   and x.description ~* '\mdeliver|\mdrop(ped|ping)?[ -]?off|\mpick-?up|\mpick(ing|ed)?\M.{0,15}\mup\M|\mcollect(ion|ing)?\M.{0,10}\m(from|the car|the vehicle)\M'
                                   and x.description !~* 'pick[ -]?up truck|\mdeliver(y|ies|ing)? (use|driv)|(\ma|\mper|\meach|/)[ -]*(d|day|week|month)\M|\m(daily|weekly|monthly)\M|\d+ (days|weeks|months)\M')) o
    cross join lateral (select greatest((a ->> 'total_cents')::bigint - o.total, 0) as total) t
$$;
