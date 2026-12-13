# An Admin removes a fee or the short-notice upcharge from a confirmed booking (Dec 13)

Migration 6790. REQ-1146 (root cause of CC-10293).

## What it does
- **0 removes a fee.** A fee typed 0 on the Money tab, in Edit the booking, in the app or through the connector (`change_booking_fees` with `{"custom_fee": 0}`) now takes the line off. Before, a 0 for the short-notice line or for a line the price does not make (a charge of its own, a named fee) was stored as "set by hand" and ignored: Saved, nothing changed.
- **Short-notice line.** `{"lead_time": 0}` removes the +% line on a confirmed, on-trip or returned booking. An Admin's "Waive short-notice upcharge" on a confirmed or on-trip booking now takes the line off too (taking the waiver back puts it again). Edit the booking shows the waiver to an Admin on any edit, not only an extension. Staff keep the old rule: the line stays, extensions leave it out.
- **Guards.** An Admin only, with the reason, on a confirmed, on-trip or returned booking. A line already billed on a statement or paid is refused (refund it instead); a booked-ahead discount is not a short-notice line and is refused. An amount a line cannot take (a % line, a charge of its own) is refused with the reason, never ignored. Only an Admin puts back a line an Admin removed. Silent: nothing goes to the renter unless the call asks `tell_renter`; the silent setting is put back when the call ends.
- **Records.** Fee history (Changes to the fees), booking history, audit log (`booking_fee_removed`) and a version of the booking.

## Tests
`supabase/tests/99_r38_short_notice_waiver.sql` (REQ-1146 section), `web/src/features/money/money-panels.test.ts` (REQ-1146).

## Guides
`admin/requests-offers-and-bookings`

## For admin
- Type 0 beside a fee, with the reason, to remove it, even a charge of its own or the short-notice upcharge on a confirmed or on-trip booking. The renter is not told.
