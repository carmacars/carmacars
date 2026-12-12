# REQ-1058: Not a customer on an email covers its sender (Dec 12)

Migration 6614. Follows the REQ-1051 backfill: 174 bank, broker, vendor, pitch and applicant emails on the Unmatched list came from only 50 senders.

## What it does
- `app.comms_unmatched` leaves out every email whose sender address (any case) has an email marked Not a customer. One mark clears the sender's past and future mail.
- Auto-linking (`app.job_comms_relink`) is unchanged: a sender's mail still ties itself to a renter, owner or booking.

## Tests
supabase/tests/99_req814_automated_senders.sql (REQ-1058 line).

## For staff
- Unmatched: Not a customer on one email clears every email from that sender, now and later

## For admins
- Unmatched: Not a customer on one email clears every email from that sender, now and later

## Guides
`admin/texts-and-calls-the-quo-phone-line`, `va` Unmatched chapter (migration 6614 publishes both).
