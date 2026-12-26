# REQ-1009: never email CAA again; record a payment on an invoice never sent (Dec 11)

Migration 6465. The owner: "CAA has paid us for all 4." and "Do not email CAA again."

## What it does
- `insurers.never_email` (Settings, Insurers: Never email this insurer). Set for CAA in the migration. A BEFORE trigger on `notification_outbox` suppresses any email whose insurer (audience insurer, payload insurer_id or the insurer invoice) is set so, or whose address is the insurer's billing or claims email, one of its saved adjusters or an adjuster on one of its bookings. `insurer_invoice_send` (email on), `send_insurer_invoice_email` and `booking_email_send` to the adjuster refuse with the reason.
- Owner Dec 11 23:43Z (CAA's adjuster auto-replied to our INS-5007 receipt): "These emails for every insurance company can never happen again." `record_insurer_payment` never emits `insurer_payment_received`; the outbox trigger suppresses that code if anything queues it.
- Only a person's Send reaches an insurer: `insurer_invoice_send` (email on), `send_insurer_invoice_email` and `booking_email_send` to the adjuster set `app.insurer_send` for their call; a BEFORE INSERT trigger on `app_events` marks events made then with `pressed_send`. The outbox trigger suppresses any new row with audience insurer, or to an address of any insurer or adjuster, whose event lacks `pressed_send`. The bounce fallback to the claims email in `server_email_bounce` now runs only inside a Send (so never from the webhook).
- `insurer_money` payment with `settle_draft: true`: a draft (or no invoice yet) is sent another way (`insurer_invoice_send` email false, version 1, no email), then the payment is recorded. Screen: Paid without the invoice: record it, on a draft. Connector: insurer_money settle_draft.

## Tests
supabase/tests/99_r50i_insurance_replacements.sql section 11.

## Guides
Chapter `admin/insurance-replacements-rates-and-billing`: docs/guides/src/guides/admin.py (task Payments from the insurer, and insurers we never email). Run `python3 export.py admin` where the screens folder exists.
