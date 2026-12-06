# Airwallex: setup and how it works (REQ-741, REQ-742, REQ-580, REQ-689)

Airwallex takes every card payment since Dec 2026: card, Apple Pay and Google Pay in the Airwallex Drop-in on our pages,
deposit holds, the card on file, refunds, disputes, payment links and payouts. Stripe (account closed) and Helcim (rejected)
are off every live path. Past Stripe payments stay readable (the stripe_* connector reads, while STRIPE_SECRET_KEY is kept).

## Owner steps (once)

Each step ends at the last click, which the owner makes. Nobody types a key into chat or the repo.

1. **API key.** Airwallex web app > Settings > Developer > API keys: create a restricted key for "CarmaCars site" with
   Payment Acceptance read and write (payment intents, customers, consents, refunds, payment links, disputes) and
   Settlements read. Copy the Client ID and the API key.
2. **GitHub secrets** (carmacars/carmacars > Settings > Secrets and variables > Actions): `AIRWALLEX_CLIENT_ID`,
   `AIRWALLEX_API_KEY`, `AIRWALLEX_WEBHOOK_SECRET` (step 3). deploy-vps.yml writes them to the server's web.env.
3. **Webhook.** Settings > Developer > Webhooks > Add: URL `https://carmacars.ca/api/webhooks/airwallex`, the latest API
   version, these events (the list in `web/src/server/airwallex-events.ts`, AIRWALLEX_EVENTS):
   payment_intent.requires_capture, payment_intent.succeeded, payment_intent.cancelled, payment_intent.payment_failed,
   payment_intent.requires_customer_action, payment_attempt.expired, refund.accepted, refund.settled, refund.failed,
   payment_dispute.requires_response, payment_dispute.challenged, payment_dispute.accepted, payment_dispute.expired,
   payment_dispute.pending_closure, payment_dispute.pending_decision, payment_dispute.won, payment_dispute.lost,
   payment_dispute.reversed, payment_link.paid.
   Copy the webhook secret into `AIRWALLEX_WEBHOOK_SECRET`.
4. **Apple Pay domain.** Payments > Settings > Apple Pay: add `carmacars.ca` and download the domain association file.
   Send the file to a thread: it is committed as `web/public/.well-known/apple-developer-merchantid-domain-association`
   and deployed, then press Verify in Airwallex.
5. **Google Pay** and **cards** (Visa, Mastercard, Amex): on under Payments > Settings > Payment methods.
6. Deploy (the release train), then `airwallex_account` in the connector shows the key working and the last webhook.

## How the site uses it

- Server client: `web/src/integrations/payments/airwallex-api.ts` (login token reused 29 minutes; every write carries a
  request_id, so a retry never charges twice). Adapter: `airwallex.ts`, behind the same PaymentsAdapter as Stripe was.
- Booking pay: one intent per booking, manual capture, the card saved as a merchant-initiated consent (for later charges).
  Deposit holds: `pre_auth`, up to 30 days (Visa, Mastercard, car rental); otherwise 7 days, then charged as before.
- The browser gets an `awx:` token (intent id, client_secret, mode). A client_secret lasts 60 minutes: a pay link opened
  later gets a fresh intent.
- Webhook `web/src/app/api/webhooks/airwallex/route.ts`: HMAC-SHA256 of x-timestamp + raw body, 10 minute window, each
  event once (webhook_events). Payments settle through the same code Stripe's did; refunds and disputes are recorded and
  raise To dos; a payment no booking knows raises "An Airwallex payment is not on any booking" (REQ-580).
- Database: migration 5730. int_ / rfd_ ids are labelled airwallex on payment_processor_details and payments.
- Connector: airwallex_account, airwallex_find_payments (90 days), airwallex_record_paid, airwallex_payment_link,
  airwallex_import_payouts (writes preview first). Booking page: Link a payment and Record card payment take an int_ id.

## Not yet known (check on the first live settlement)

- Whether a settlement's `amount` is net of fees. payoutOf() treats it as the paid-out amount and each record's fee
  separately; compare the first imported payout with the bank deposit.
- Owner pre-authorized debits were Stripe only: Airwallex has no Canadian PAD here, so owners pay by e-Transfer.
