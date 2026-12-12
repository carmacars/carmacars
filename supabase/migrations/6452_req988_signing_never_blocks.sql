-- REQ-988 (Abbas, Dec 11 2026): "the signing should not limit the onboarding of a card" (car). An owner's unsigned Schedule A,
-- enrollment or title-holding agreement never stops a car going available, being rented, picked up or counting on statements.
-- The sign-first gate of 3800 (vehicles_sign_gate_trg, the pickup check, the owner_sign handover blocker of 5620) all ask
-- app.owner_sign_gate: it now never closes. The signing requests, reminders and the missing list (owner_sign_missing) stay.
create or replace function app.owner_sign_gate(p_vehicle uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$ select null::text $$;
