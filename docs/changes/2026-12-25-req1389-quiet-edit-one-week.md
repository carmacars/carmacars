# REQ-1389: a quiet edit stays quiet, and one week's pay link at a time

- An edit saved without telling the renter no longer emails them the new version of the agreement. The booking's history says it waits, and staff send it from the booking.
- The "sign your agreement" email never names a day in the past.
- A rental paid weekly gets the next week's pay link once the week in progress is paid. Until then one To do asks to collect what is owed.
- A pay link for a week that no longer follows the booking's return closes by itself.
- The connector's cancel_pay_link gives the id of each open link, so one of two equal links can be cancelled.

## Guides
No guide change: no button or menu changed.

## For staff
- After an edit saved without telling the renter, send the new agreement from the booking when they should sign it.
- A weekly rental that owes this week shows a "Collect" To do. The next week's pay link goes out once it is paid.
