-- 7439 (REQ-1294, Dec 24): a partner car with no daily price (vehicles.price_on_request, 5701) still got its class's default rate
-- card when it was added (apply_car_defaults, 0087) and was listed with it: the Sauga City Sprinter, a chauffeur van, showed $60 a
-- day, and the Suburban, S63 convertible and Maybach showed class defaults too. 5701 says these cars have no public listing: the
-- database now refuses to publish one, and the listed ones come off the site. A rate a person sets on such a car is its real price:
-- it ends price on request, and the car can be listed again. Sales still sees the car and sets the price on the offer.
create function app.listing_needs_a_price() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.status in ('published', 'paused') and (tg_op = 'INSERT' or old.status is distinct from new.status)
     and exists (select 1 from vehicles v where v.id = new.vehicle_id and v.price_on_request) then
    raise exception 'This car has no daily price yet: set its rates before listing it' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger vehicle_listings_needs_a_price before insert or update of status on vehicle_listings
  for each row execute function app.listing_needs_a_price();

-- the default card given when a car is added has no set_by (0087): a card a person set is the price
create function app.rate_card_ends_price_on_request() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.set_by is not null then
    update vehicles set price_on_request = false where id = new.vehicle_id and price_on_request;
  end if;
  return null;
end $$;
create trigger rate_cards_ends_price_on_request after insert on rate_cards
  for each row execute function app.rate_card_ends_price_on_request();

revoke all on function app.listing_needs_a_price(), app.rate_card_ends_price_on_request() from public, anon, authenticated;
grant execute on function app.listing_needs_a_price(), app.rate_card_ends_price_on_request() to service_role;

-- Publish now saves a default rate, in the Admin's name, on a car with no card: not on a car with no price
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7439: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.listing_publish_now(uuid, jsonb)'::regprocedure,
  $o$and coalesce((p ->> 'default_rates')::boolean, true)$o$,
  $n$and coalesce((p ->> 'default_rates')::boolean, true) and not v.price_on_request$n$);

update vehicle_listings l set status = 'unpublished', unpublished_at = now(), unpublished_reason = 'No daily price yet: set its rates, then publish'
  from vehicles v where v.id = l.vehicle_id and v.price_on_request and l.status in ('published', 'paused');
