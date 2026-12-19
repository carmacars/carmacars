# REQ-1223 money sweep, part 1 (Dec 19)

Missed money requests checked live and the gaps built.

- REQ-585: invoices to partners and to anyone now draw themselves beside the form as you type (below it on a phone), in one shared InvoicePaper part. Lines move Up and Down. Guide migration 7312.
- REQ-297: Airwallex payments with no booking are read in full (card, cardholder, payment link title) and matched on the link title; each one that still matches nothing says why and what to do next.
- REQ-465: the owner visibility test now calls every owner_ function and checks that no insurer booking and no rental-only amount comes back.
- REQ-432: the partner knowledge base is refreshed to train 4z18.
- REQ-811: an Admin sends a dispute pack to Airwallex on the dispute itself (Send to Airwallex on the dispute pack, or the connector tool airwallex_dispute_submit, preview then confirm): the renter's licence and selfie and the condition report photos as files, the agreement, dates and amounts as text; then the pack is marked submitted. Migrations 7313 and 7314 (guide).
- REQ-1011: a do_not_email booking emails no renter, owner or insurer even when the email was queued before the booking was marked (7315: the sender checks again).
- REQ-863: test added for changing an owner's sign-in email.

## Guides
- `admin/referral-partners-and-rentalcoverage` (the invoice preview and the Up and Down buttons)
- `admin/requests-offers-and-bookings` (Send to Airwallex on the dispute pack)

## For admins
- Invoices to partners and to anyone show a live preview of the invoice beside the form. Use Up and Down to reorder lines.
- The Airwallex payment finder says why a payment matches no booking and what to do next.
- A card dispute's evidence pack has Send to Airwallex: it sends the IDs, photos and rental facts to Airwallex on the dispute and marks the pack submitted.
