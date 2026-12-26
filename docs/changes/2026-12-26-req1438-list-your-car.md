# List your car: the licence number is asked where it is missing (REQ-1438)

An owner's application was filled in from start to finish on a test copy, in the app and on the site.

- A driver's licence number is never kept in a saved draft. Someone who came back and pressed Submit was sent to step 1 and
  had to go through every step again. The number is asked on the review itself.
- The earnings calculator stood above every step, so each step began a full screen further down. It shows before the
  questions only.
- In the app a new step opened at the bottom of the page, where the button of the step before had been. It opens at its top.
- In the app a date showed no year: a birthday read "Sun, May 5". A date outside this year says its year, a birthday opens
  on year wheels, and Done without a choice no longer fills one in.
- The review showed two dots where a car has no plate yet.
- A birth year in the future was refused by the database at the very end, as "Something went wrong". The form says "Check the
  year of your date of birth" beside the box; an owner is 18 or older.
- Coming back to the review, the registration method read "co registrant". It has its proper name.

Test: `web/src/features/owner/fleet-route.test.ts` (the birth year). The rest is layout, tried by hand from the first step to
the application number.

## Guides
No guide change: no button, path or step changed.

## For Owners
- Listing a car: if you come back to a saved application, the last page asks for your licence number and you submit from there.
