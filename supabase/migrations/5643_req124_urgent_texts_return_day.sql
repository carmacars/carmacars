-- 5643 (R50 hotfix 3). REQ-124 (owner: "texts only where speed matters (codes, same-day pickup and return)"): 2971 already
-- sends every message type by email by default once email is ready (5042 turned it on) and keeps the pickup details text.
-- The same-day return details join the short list of types that keep their text.
create or replace function app.channel_urgent_codes() returns text[]
language sql immutable as $$
  select array['renter_pickup_details', 'renter_pickup_soon', 'renter_return_details', 'renter_late_return_first', 'renter_late_return_final',
               'renter_payment_failed', 'owner_payment_failed', 'renter_deposit_declined']
$$;
