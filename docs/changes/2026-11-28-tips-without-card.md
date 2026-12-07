# The tip step with card payments off (5255)

The owner, Nov 28 13:12: "The tips seem to not be showing up as a final step when making a booking". REQ-163 and REQ-161 in `docs/owner/requirements.md`.

The tip picker showed only while card payments were on; they are off since the card processor closed. Now the tip step is the last step of every booking whatever the method.

- Cards on: the tip is paid by card, as before.
- Cards off: the renter chooses the tip and it is kept as a pledged tip. By e-Transfer, the e-Transfer box adds it to the amount to send; what the renter sends beyond what the e-Transfer covers (up to the tip) is the tip, and Finance's **Confirm received** records it as the tip, not as rental. Sent on its own after the trip, or paid in cash at handover when the booking is paid in cash, staff record it on the Money tab (**Record a tip**, prefilled), which settles the pledge. Finance gets a To do for each pledged tip.
- REQ-161: every tip is split 50/50 between the booking's salesperson and the staff member at the handover, and CarmaCars keeps the half with no salesperson or no staff handover. This was already the rule (3053, `app.tip_split`); nothing changed.
- The checkout page, the booking page after the return and the tip link page show the tip step with cards off.
- Review fixes (5256): an e-Transfer's tip part is recorded as a tip even when staff already cancelled the pledge with Record a tip (not again when staff recorded that same e-Transfer tip); staff cannot record a tip that the renter's e-Transfer already recorded unless they tick **A second tip**; no tip part is set when what the report covers is unknown; pg_temp is last on the search path of the owner reward functions of 5250.

Tests: `supabase/tests/99_r50h2_tips_without_card.sql`; `supabase/tests/99_r48_tips.sql` (the split); `web/src/features/money/tips.test.ts`; `web/src/features/money/card-pay.test.ts`.

## Guides

`renter/sign-and-pay`, `renter/after-your-trip` (the tip by e-Transfer or cash while card payments are paused; edited in 5255).
