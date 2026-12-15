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
3. **Webhook.** Settings > Developer > Webhooks > Add: URL `https://carmacars.ca/api/webhooks/airwallex`, the API
   version 2021-02-28 (the default), these events (the list in `web/src/server/airwallex-events.ts`, AIRWALLEX_EVENTS):
   payment_intent.capture_required, payment_intent.succeeded, payment_intent.cancelled, payment_intent.payment_failed,
   payment_intent.customer_action_required, payment_attempt.expired, refund.received, refund.processing,
   refund.succeeded, refund.failed, every Dispute event (dispute.*), payment_link.paid, and the owner debit's
   payment_consent.verified, payment_consent.verification_failed, payment_consent.disabled (REQ-792). These are the names the
   dashboard offers (Dec 6 2026); the site also accepts the older payment_dispute.* and refund.accepted names.
   Copy the webhook secret into `AIRWALLEX_WEBHOOK_SECRET`.
4. **Apple Pay domain.** Payments > Settings > Apple Pay: add `carmacars.ca` and download the domain association file.
   Send the file to a thread: it is committed as `web/public/.well-known/apple-developer-merchantid-domain-association`
   and deployed, then press Verify in Airwallex.
5. **Google Pay** and **cards** (Visa, Mastercard, Amex): on under Payments > Settings > Payment methods.
6. Deploy (the release train), then `airwallex_account` in the connector shows the key working and the last webhook.

## Payouts (REQ-793, migration 6060)

Staff pay, partner commissions and owner statements go out as Airwallex bank transfers (Canada, Local EFT) to each payee's
verified Canadian bank account. Each payout is approved one by one in the Sunday Admin call (deck slide "Payouts to
approve", or Approve on Admin > Owner money > Payouts while the call is on: from 30 minutes before it starts until 4 hours
after it ends). Outside the call, Approve is refused. The payouts job (every 5 minutes) then sends it, follows it to PAID
or FAILED, and records it through the existing steps (statement paid, pay line paid with the staff pay statement email,
partner commissions paid with the partner_payout_sent email). Switch: Admin > Owner money > Payouts, on by default.

Guards against paying twice: one live payout per statement, pay line or commission (unique index payout_sources_live);
just before sending, the database re-checks under a row lock that each one is still unpaid and the same amount; the
Airwallex request id is the payout's own and never changes (Airwallex refuses a repeat within 7 days, and the job looks a
transfer up by it before any retry); the amount is locked once approved; Record paid by hand is refused while Airwallex
sends a payout. A failed transfer goes back into the next run and needs a new approval. A transfer that fails after it
was paid is never re-sent by itself: the Admins get an urgent To do. More guards (fresh-eyes review, Dec 6): one job run
claims a payout at a time (10 minutes); once claimed, no hand paid or cancel (a trigger, so a race cannot pass it); a pay
line or commission on a call-approved payout cannot be paid by hand; Airwallex's refusal is final only on the first try
(after that a transfer may exist, so the payout waits); the bank account shown in the call is pinned, and a change after
approval holds the payout with an alert; the statement approval's own payout is adopted, never doubled.
A payout stuck after five tries: search its request id in the Airwallex dashboard (Transfers). Only when no transfer
exists, press "Not sent at Airwallex" on Payouts: it fails and goes into the next run for approval.

Owner steps, at the last click (the owner makes it):
1. **Key permissions.** The scoped key "CarmaCars site" needs the Payouts permissions too: transfers (create, read) and
   beneficiaries (create, read), as the key form names them. If the form cannot edit the key, create a new scoped key
   with both sets and replace `AIRWALLEX_CLIENT_ID` and `AIRWALLEX_API_KEY` in GitHub secrets (same IP whitelist).
2. **CAD wallet.** Keep enough CAD in the Airwallex wallet for the week's approved payouts. An unfunded transfer turns
   OVERDUE and the Admins are alerted.
3. **Airwallex's own transfer approval.** If the account requires a dashboard approval for API transfers, each transfer
   waits IN_APPROVAL until someone approves it in Airwallex; the Admins are alerted if it is rejected or blocked.
4. Payees: owners and staff add their bank account in their portal (an Admin verifies it, as before); referral partners
   add theirs on their partner page and an Admin verifies it on Payouts ("Partner bank accounts to verify").

Not yet known: which address fields Airwallex requires for a Canadian personal beneficiary (the site sends the address
only when it is complete, and shows Airwallex's refusal on the payout if it asks for more), and whether fees are taken
from the wallet as the docs say (check the first transfer).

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

## Deposits: where the money sits and what it costs (REQ-204)

A deposit return never needs money sent back from the company account when the deposit is a card hold: the hold stays
with Airwallex and is captured (in part) or cancelled there. Every return, release or refund is prepared as an Admin To
do and done by a person (REQ-236); no job releases a deposit.

| How the renter pays the deposit | Where the money sits | How it comes back | Fee to the renter | Fee to CarmaCars |
| --- | --- | --- | --- | --- |
| Credit card hold (Visa, Mastercard: `pre_auth` up to 30 days; other cards 7 days, renewed) | Never taken: a hold on the card at Airwallex | The hold is cancelled (or captured in part) | None | Not known yet: read the fee of the first cancelled hold on the Airwallex statement |
| Debit or prepaid card (no hold possible: charged) | Airwallex wallet | Refund through Airwallex to the same card | 2x deposit (`debit_deposit_multiplier`); a processing fee of `debit_deposit_fee_bps` (3%) of the deposit, added to the rental (REQ-1107) | Airwallex's card fee on the charge |
| e-Transfer | Company bank account | e-Transfer back | 2x deposit (`offline_deposit_multiplier`) | None known |
| Cash | Office | Cash back | 2x deposit (`offline_deposit_multiplier`) | None |

The lowest cost to CarmaCars is the credit card hold, then e-Transfer and cash. The card hold is the default (Program
settings, Card types accepted: Credit only). Owner step: read Airwallex's fee for an authorization that is cancelled or
captured, from the first live hold on the Airwallex statement, and write it in the table above.

## Not yet known (check on the first live settlement)

- Whether a settlement's `amount` is net of fees. payoutOf() treats it as the paid-out amount and each record's fee
  separately; compare the first imported payout with the bank deposit.
- Owner pre-authorized debits were Stripe only: Airwallex has no Canadian PAD here, so owners pay by e-Transfer.

## Owner bank debit (REQ-792, migration 6260)

Owners set up a pre-authorized debit under Account > Banking: a payment consent (EFT direct debit, Canada) that Airwallex
verifies with two small deposits and the owner confirms from Airwallex's email. The site job `/api/jobs/owner-debit` (every
5 minutes when the database says one is due) then debits each invoice on its debit day against the consent, follows it to paid or
failed (it can take 4 business days to clear), and the database does the rest: a returned debit retries, ends in arrears, and comes
off the next payout. An owner with no Airwallex consent, or a debit the job cannot send, is collected from the next payout
(app.owner_debit_fallback, hourly). Stripe-era debit methods were revoked by 6260: each owner sets up a new one.

Owner steps (the owner makes the last click):
1. Airwallex web app > Payments > Settings > Payment methods: EFT Pre-Authorized Debit (Canada) must be on. The scoped key
   "CarmaCars site" needs Payment Acceptance read and write (it covers payment consents).
2. Add the three payment_consent events to the webhook (list above).
3. First live proof: set up one real owner's account (small deposits, 1 to 3 business days), then watch its first debit clear.
