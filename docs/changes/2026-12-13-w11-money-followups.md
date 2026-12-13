# Money follow-ups: email first, points only when paid, Airwallex disputes close, untied payments named (REQ-390, REQ-352, REQ-560, REQ-297)

- REQ-390 (migration 7100): the booking's Money tab (website and app) sends a pay link, a deposit hold link and a later charge link by email when the renter has an email, by text only when there is none. The offer form starts with Email on and Text off. Before, both chose text first.
- REQ-352 (7102): a rental earns its Rewards points when it closes only once nothing is owed; a rental closed with money owed earns them when the last payment is recorded. A refund of the rental takes back the same share of its points (never more than earned, never below a zero balance). A deposit refund takes nothing.
- REQ-560 (7101): an Airwallex dispute's "answer in Airwallex" To do closes once its evidence is submitted or it is decided, as the Stripe one did. Disputes already submitted are closed now.
- REQ-297, REQ-580 (7103): the To do for an Airwallex payment on no booking names the cardholder and up to three likely bookings (the same saved card, or the cardholder's name with the amount owed). The Admin connector's airwallex_find_payments lists the same likely bookings. Pairing still goes through airwallex_record_paid, preview then confirm.
- REQ-204: docs/ops/airwallex-setup.md has a table of each deposit method, where the money sits, how it comes back and its fees.

## For staff
- Pay links and deposit links now go by email first when the renter has an email
- New offers go by email by default: tick Text to also text the link

## For admins
- An Airwallex payment on no booking now names the cardholder and the booking it most likely belongs to
- A dispute's To do closes by itself once its evidence is submitted in Airwallex

## For renters
- Rewards points for a rental arrive once the rental is paid in full; a refund takes back its share

## Guides

No guide change: no guide names the default channel.
