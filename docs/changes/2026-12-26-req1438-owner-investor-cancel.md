# Owner banking, witnessed forms, cancelling and the investment agreement (REQ-1438, REQ-1061)

The same made-up people went through the owner's, investor's and cancelling renter's jobs on a test copy. What was wrong:

- The owner's banking page promised a phone check before the first payout, which stopped on Dec 12 (REQ-1061). It says the
  account is used from the next payout. An e-Transfer address still has its check, and says so.
- A street address typed in full into the search box, and not chosen from the list, was lost and the form then said
  "Required". It goes into the street line.
- Forms C and D: the grey Sign button listed every step, with a code that is optional. It names the one step still missing.
  The steps no longer count 1, 1, 2, 3, 2, 3.
- An investment agreement printed the amount, percentage and dates exactly as an Admin typed them ("50000", "12",
  "2026-12-28"), and could go out without the investor's address. It prints $50,000.00, 12% and December 28, 2026, and asks
  for the address when the record has none.
- A cancellation said "No refund applies" beside a rule of 95% when nothing had been paid, and the app promised a refund to
  the card to renters who paid by e-Transfer.
- In the app, a form opened inside a row of buttons ran off the right side of the screen.
- In the app, about 20 staff pages about one record (an investor, an incident, a toll, a statement, an application) showed only
  the kind of page in the title bar: the name or number and the status were missing. They stand at the top.
- The investor's summary in the app had no Fix link and left an empty address blank. It reads "Not given yet", with the link.
- The "Instant (repeat renter)" chip beside a booking number had its letters pushed together.

Test: `web/src/features/person-agreements/model.test.ts`; the rest is wording and layout, tried by hand.

## Guides
No guide change: wording inside screens the guides already describe; no button, path or step changed.

## For Owners
- Your bank account is used from your next payout, with no phone check first.
- When you sign Form C or D, the Sign button says which step is still missing.

## For Staff
- In the app, a page about one record shows its name or number and its status at the top.

## For Admin
- An investment agreement prints amounts and dates in full however you type them, and asks for the investor's address when it is missing.
