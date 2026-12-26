# REQ-1424: credit card coverage is paid by that credit card only

- Migration 7796. A booking on card coverage takes no e-Transfer, cash or debit, rental or deposit, from any door (a guard on bookings). Only a change is judged, so bookings made before it stay as they are.
- Sign and pay (website and app): picking e-Transfer or debit explains that the coverage becomes the Protection Plan, with the new total. Agreed: the offer is priced again, approved for the renter, and they sign the new agreement before paying.
- Migration 7812 (second review): the switch goes through only at the total the renter saw; the e-Transfer request waits for the new signature; an e-Transfer arranged before the rule keeps its box; an Admin can record a deposit that really arrived another way, with the reason in the note; with card payments paused the pages offer no dead button.
- No e-Transfer request is emailed, and card-off does not move the deposit to e-Transfer, while the coverage is the card.
- Test: supabase/tests/99_r33i_sign_pay.sql (section 6), 96_field_finance_owner_mtd.sql, web/src/features/money/etransfer.test.ts.

## Guides

`renter/before-pickup`: "Credit card coverage: pay by that card".

## For renters
- With your credit card's coverage, the rental and deposit are paid by that card. Choosing e-Transfer or debit switches you to the Protection Plan, and you see the new total first.

## For staff
- On a booking with credit card coverage, change the coverage to the Protection Plan before you record an e-Transfer, cash or a debit payment.
