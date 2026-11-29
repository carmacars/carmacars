-- 5340 (REQ-124, owner Nov 27 13:24: "Go by email and in general try to move people to the emails because it's cheaper than
-- text"). Email first, texts only where speed matters (codes, same-day pickup and return).
-- Before: the urgent types of 2971 (the types that keep a text by default) were the pickup details, the pickup reminder, the
-- late return (first and final), a failed payment (renter and owner) and a declined deposit. A failed payment and a declined
-- deposit are not same-day pickup or return: they go by email like every other type. The short list of types that still text:
--   renter_pickup_details, renter_pickup_soon, renter_late_return_first, renter_late_return_final
-- Sign-in and signing codes, and the texts outside the notifications (the deposit link, texts typed by staff), stay texts.
-- The rest of the rule was built before: email is the default of every type with both channels (2971, on while
-- program_settings.email_production_ready is on, set by 5042), a text goes only when the email cannot (no address, bounced
-- or suppressed), and held texts go by email when Quo has no credits (5090). An Admin's own choice per type (Program
-- settings > Texts and email by message type) is kept: only the default list changes.
-- No applied migration is edited: the function is replaced with the same signature (grants kept).
create or replace function app.channel_urgent_codes() returns text[]
language sql immutable as $$
  select array['renter_pickup_details', 'renter_pickup_soon', 'renter_late_return_first', 'renter_late_return_final']
$$;
comment on function app.channel_urgent_codes() is 'REQ-124 (5340): the message types that keep a text by default because speed matters (same-day pickup and return). Every other type goes by email.';
