# REQ-1293, REQ-1309: the deposit on the renter's pages, and no false "did not open" in the card window

- 7747: the renter's booking page, trips page, signing summary and app, the handover job, the rental walkthrough, "Deposit still owed" (the car is out) and the To do and
  alert staff get after 48 hours of it said the credit card amount on a booking with a debit card. They now read the same amount as
  the hold, the deposit link and the emails.
- REQ-1309: the card window said "The card form did not open. Nothing was charged." after 15 seconds, also to people whose form was
  there and who then paid, and staff got a false alert. It now says what to do if no form is there; staff are told only when there is
  no sign of the form after a minute, or when the person closes the window before that.
- Field staff: the time of the deposit link on the handover checklist is written the same by the server and the phone (React error 418,
  Dec 25); it uses the site's own clock.
- Tests: supabase/tests/99_deposit_pickup_day.sql, web/src/integrations/payments/airwallex.test.ts.

## Guides
No guide change: no button, menu or screen changed.

## For renters
- Your booking and rental walkthrough now show the exact deposit for the card you use, credit or debit.
- The card window no longer says it did not open when it is only slow.
