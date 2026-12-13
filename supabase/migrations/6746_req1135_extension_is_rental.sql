-- 6746 (REQ-1135, Dec 13 2026): an extension or rate adjustment entered as an "Other charge" is rental, so the owner gets
-- their share of it. Staff (and the connector) added extra days as custom_fee lines, which take the catalogue's
-- company_only class, so the owner's statement left them out (CC-10293, Dec 13: "$925 per 14 days" rate adjustment).
-- A custom line whose label names extra days (extension, extend, rate adjustment, extra/additional/more days) is classed
-- owner_revenue when it is written; existing ones are reclassed here. Statements already approved are not changed: the
-- next statement takes the difference (owner_period_rentals subtracts what approved statements took).

create or replace function app.custom_line_is_rental(p_label text) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(p_label, '') ~* '(extension|extend|rate adjust|(extra|additional|more) (rental )?days?)'
$$;

create or replace function app.custom_line_rental_class() returns trigger
language plpgsql set search_path = public, app, pg_temp as $$
begin
  if new.charge_type = 'custom_fee' and app.custom_line_is_rental(new.description) then
    new.revenue_class := 'owner_revenue';
  end if;
  return new;
end $$;

create trigger booking_line_items_custom_rental before insert or update of description, charge_type on booking_line_items
  for each row execute function app.custom_line_rental_class();

update booking_line_items set revenue_class = 'owner_revenue'
 where charge_type = 'custom_fee' and voided_at is null and revenue_class <> 'owner_revenue'
   and app.custom_line_is_rental(description);
