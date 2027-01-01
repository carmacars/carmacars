-- REQ-1494: the lowest price the owner named for this one car, $160 a day before tax, in the field the quote already holds to
-- (vehicles.price_min_daily_cents, 1205): weekly, monthly, promo and typed prices are brought back to it. Until now it was an
-- instruction to the agents only. A rental already agreed for less keeps its price. No such car: nothing to do (a fresh database). A limit an Admin has set since stays.
do $$
declare v_car constant uuid := '8baf094e-da21-4d8f-9182-8f43417e6f0b';
begin
  if not exists (select 1 from vehicles where id = v_car) then return; end if;
  if app.vehicle_name(v_car) not like '%Navigator%' then raise exception '7956: this is another car'; end if;
  update vehicles set price_min_daily_cents = 16000 where id = v_car and price_min_daily_cents is null;
  if found then
    update bookings b set price_limit_override = true, price_limit_override_at = now(), price_limit_override_reason = 'Agreed before this car had a minimum (7956)'
     where b.vehicle_id = v_car and not b.price_limit_override and b.status::text in ('confirmed', 'on_rent', 'returned', 'closed')
       and (select sum(l.amount_cents) from booking_line_items l where l.booking_id = b.id and l.voided_at is null and l.stage = 'booking'
               and l.charge_type in ('rental_charge', 'lead_time', 'non_refundable_discount', 'staff_discount', 'promo_discount', 'discount', 'occasion_discount'))
           < 16000 * ceil(extract(epoch from b.return_at - b.pickup_at) / 86400);
    insert into audit_log (action, entity_table, entity_id, before, after)
    values ('price_limits', 'vehicles', v_car::text, '{"min_daily_cents": null}', '{"min_daily_cents": 16000, "by": "migration 7956"}');
  end if;
end $$;
