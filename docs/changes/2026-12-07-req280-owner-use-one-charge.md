# REQ-280: charges on an owner's own booking after Stripe closed (Dec 7)

Migration 6266. Extends 3270 (release 48 RW), 6050 (REQ-689) and 6260 (REQ-792).

## Cause
`app.owner_use_bill` (3270) still picked the first active owner card. Every saved owner card is a Stripe card (Airwallex owner card payments are not saved), so the owner got the email "charged to your card", and within the hour `app.owner_debit_fallback` (6260) failed the attempt and sent "due now". It also started a debit for any mandate, not only an Airwallex one.
Staff could also charge the driver's card, or send a pay link, for the fees of an owner-use booking that the owner was billed for.

## Fix
- An owner-use invoice is collected at once only by the Airwallex bank debit (`app.owner_debit_awx`). Without one it is due now with the pay link (Airwallex card, e-Transfer), then deducted from the statement at the earlier of 7 days and the cut-off, as before.
- `app.card_charge_begin` and `app.payreq_create` refuse a charge on an owner-use booking while `owner_use_bill` is on. A deposit hold and saving a card are unchanged.
- One charge per booking charge stays enforced by the data: a billed line carries `owner_invoice_id`, and an invoice has one immediate attempt (`unique (owner_invoice_id, attempt_no)`).

## Tests
supabase/tests/99_r48rw_owner_money.sql: Stripe-era methods are not charged (pay now), a second bill or job run adds nothing, the driver's card and pay link are refused, the Airwallex debit path, the fallback to the statement.

## Guides

No guide change: no screen changes; the owner email for a card charge is no longer sent.
