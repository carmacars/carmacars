# REQ-1009: never email CAA again; record a payment on an invoice never sent (Dec 11)

Migration 6465. Abbas: "CAA has paid us for all 4." and "Do not email CAA again."

## What it does
- `insurers.never_email` (Settings, Insurers: Never email this insurer). Set for CAA in the migration. A BEFORE trigger on `notification_outbox` suppresses any email whose insurer (audience insurer, payload insurer_id or the insurer invoice) is set so, or whose address is the insurer's billing or claims email, one of its saved adjusters or an adjuster on one of its bookings. `insurer_invoice_send` (email on), `send_insurer_invoice_email` and `booking_email_send` to the adjuster refuse with the reason.
- Payment receipts: `record_insurer_payment` queues `insurer_payment_received` only when `insurer_money` gets `send_receipt: true` (the Record a payment form's new switch, off by default). The cheque-arrived path and every other caller send none.
- `insurer_money` payment with `settle_draft: true`: a draft (or no invoice yet) is sent another way (`insurer_invoice_send` email false, version 1, no email), then the payment is recorded. Screen: Paid without the invoice: record it, on a draft. Connector: insurer_money settle_draft and send_receipt.

## Tests
supabase/tests/99_r50i_insurance_replacements.sql section 11.

## Guides
Chapter `admin/insurance-replacements-rates-and-billing`: docs/guides/src/guides/admin.py (task Payments from the insurer, and insurers we never email). Run `python3 export.py admin` where the screens folder exists.
