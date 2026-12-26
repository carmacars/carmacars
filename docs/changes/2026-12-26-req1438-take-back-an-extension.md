# An extension can be taken back until it is paid (REQ-1438)

A renter who pressed Extend and then Pay for one day, and needed three, was left with one button: pay for the one day. Going
back did not help, because the page only offered the approved extension, and a request waiting for our team could not be taken
back either. The database could always close it (`app.decline_extension` by the renter); no page called it.

- **Choose another length** stands beside Pay while an approved extension is unpaid, on the site and in the app. A request our
  team has not answered has **Take back this request**.
- Migration 7846, `renter_withdraw_extension`: only the booking's renter, only while unpaid. The pay link closes with it, and a
  card paid on the closed link is refunded. The next week of a long-term rental stays with our team.
- A card on file charged for an extension the database then refuses (taken back in another window, the car booked meanwhile, the
  time passed) is refunded at once, for the renter's own payment and for one staff take. Before, only pay links were refunded.

Test: `supabase/tests/99_extend_offers.sql` ("take back").

## Guides
`renter/during-your-trip`: taking back an extension.

## For Admin
- An extension charged to a card on file that cannot be confirmed any more is refunded by itself, and the message says so.

## For Sales
- An extension charged to a card on file that cannot be confirmed any more is refunded by itself, and the message says so.

## For Renters
- Picked the wrong length for an extension? Choose another one until you pay.
