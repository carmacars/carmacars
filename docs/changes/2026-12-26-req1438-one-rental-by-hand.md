# One whole rental by hand in the app (REQ-1438)

A made-up renter and staff went through one rental on a test copy, from the search to the return. What was in the way:

- The check-in and check-out screen of staff in the app asked for 19 named photos one after another. It takes any number
  now, with the camera open again after each one, or many at once from the camera roll, as the website does (REQ-1370).
- Its ticks and signatures were lost when the app closed in the middle. They are kept on the phone and read back.
- "Check in the car" on a booking stopped at a closed card. The card opens.
- A renter who paid by e-Transfer was "card ending in ----". The tick says there is no card on the booking.
- Staff who may not see a deposit's amount were shown the booking's own figure, which can differ from what was taken.
- A renter who had sent the check-in got the whole form again. They read that we have it.
- The agreement showed raw ** marks, and dates in the middle of a sentence ended in "a.m..".
- Choosing photos asked for permission first; the phone's own picker needs none. A renter's photos come in up to 24 at a
  time and stay when the page is closed.
- Done on the date and time wheel took nothing when the wheel was not turned.
- The pay page said a $1,000 hold when the deposit is $2,000 by e-Transfer. "Is due back" before the return time.
- A car back early still showed "Owing" for an extension that was approved and never paid. Once the car is back it is gone.
- After a return the booking's main button said "Settle the deposit" and stopped at the top of the Money part, then asked for
  a statement that is issued on another part. The booking now names who is next (Fleet checks, Finance checks again, then
  the deposit), the button opens that step, and the statement is issued inside the deposit form.
- A deposit paid by e-Transfer read "Kept" while it was only held, and "A credit card is required" stood under a deposit
  that was already paid.
- A refusal in the deposit form stood below the fold: it stands under the button that was pressed.
- "Closed. Nothing more to do." while a $2,000 e-Transfer still had to be sent back. The booking says so until it is recorded.

Test: `web/src/features/admin/next-step.test.ts`, `web/src/features/portal/trip-model.test.ts`, `web/src/features/money/deposit-chip.test.ts`, `apps/carmacars-native/src/logic/renter.test.ts`; the rest is layout and
wording, tried by hand.

## Guides
`admin/requests-offers-and-bookings`, `va/finance`: settling the deposit asks for the Check-out statement and issues it there.

## For Staff
- After a return the booking says whether Fleet or Finance is next, and "Settle the deposit" issues the statement too.
- In the app a check-in or check-out takes any number of photos at once, and keeps your ticks and signatures when you leave.
- "Check in the car" opens the check-in part of the booking.

## For Renters
- In the app you can add up to 24 photos at once at check-in and return, and they stay when you leave the page.
- The rental agreement is easier to read.
- After you bring the car back early, an extension you did not use is no longer shown as owing.

## For Admin
- "Settle the deposit" on a returned booking opens the deposit and issues the statement in the same place.
- In the app a check-in or check-out takes any number of photos at once, and keeps ticks and signatures when you leave.
