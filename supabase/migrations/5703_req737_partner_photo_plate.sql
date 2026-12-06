-- 5703 (REQ-737): a partner car's photos show at once.
-- The sync that copies a partner car's photos from its public site (public.server_partner_crm_photo, 0147) never set plate_status, so each photo
-- was stored 'unchecked'. While Program settings ask for the plate check, an unchecked photo is kept private (0070), and Admin Listing said
-- "N photos held back for the plate check": nothing showed.
-- The owner confirmed (Dec 5, in words, through the release threads): override the plate check for all partner cars, because we have no partner
-- plates on file and the partner's own photos are already public on its website. A partner car's photo is 'not_visible' (no plate to cover):
-- (a) every partner car's photo already stored is marked and made public (the copied ones the check held back), (b) every photo added to a partner
-- car from now on is marked as it is inserted. Our own cars and program owners' cars keep the plate check.
create function app.partner_photo_plate() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.plate_status = 'unchecked' and exists (select 1 from vehicles v where v.id = new.vehicle_id and v.supply_type = 'partner') then
    new.plate_status := 'not_visible';
  end if;
  return new;
end $$;
revoke all on function app.partner_photo_plate() from public, anon, authenticated;
grant execute on function app.partner_photo_plate() to service_role;
-- named to run before vehicle_photos_plate_public (0070), which keeps an unchecked photo private
create trigger vehicle_photos_a_partner_plate before insert on vehicle_photos
  for each row execute function app.partner_photo_plate();

-- the copied photos were meant to be public (the copier stores them is_public; the plate rule made them private)
update vehicle_photos ph set plate_status = 'not_visible', is_public = true
 where ph.plate_status = 'unchecked' and ph.status = 'approved' and ph.replaced_at is null
   and exists (select 1 from partner_crm_photos x where x.photo_id = ph.id);
-- any other photo of a partner car: the plate rule is lifted and 0070's own trigger makes it public by its shot type when the listing is up
update vehicle_photos ph set plate_status = 'not_visible'
 where ph.plate_status = 'unchecked'
   and exists (select 1 from vehicles v where v.id = ph.vehicle_id and v.supply_type = 'partner' and not coalesce(v.is_sample, false));
