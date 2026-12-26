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
- An application of an owner who already has cars listed every one of them before the Approve button. It shows the cars asked
  about, with a link to the owner's other cars.
- In the app, Approve on an owner's application did nothing. A part of the page handed to a component beside its children was
  dropped by the app's copy of that component. Three more were lost the same way: the uploads of a photo shoot job, the
  candidate's details beside an interview call, and the warning that an agreement still has blanks before it is signed.
  `apps/carmacars-native/scripts/check-app.mjs` now fails when a copy does not take such a part.
- An owner who had signed Form A for one car could not sign the package for the next: "Something went wrong", on the site and in
  the app. 5613 asks for the form again when a car joins, and the new form was refused because the approved one was still in
  its place. Migration 7845 lets the form signed last take its place; the first stays on file.
- The government forms page said "Some values are still missing" and "Every government form for this car is signed" together. It
  names what is missing, says what CarmaCars fills in, and opens the plate step when the plate is the one missing.

Test: `supabase/tests/99_r33_fleet_supplier.sql` part 11 (Form A for the next car), `web/src/features/owner/fleet-route.test.ts` (the birth year). The rest is layout, tried by hand from the first step to
the application number.

## Guides
No guide change: no button, path or step changed.

## For Owners
- Adding another car: you can sign its agreements when you have signed for a car before.
- The government forms page says what is still missing and who adds it.
- Listing a car: if you come back to a saved application, the last page asks for your licence number and you submit from there.

## For Admin
- An owner's application shows the cars it asks about, not every car the owner has.
- In the app, Approve on an owner's application opens the terms and first invoices.

## For Field
- In the app, a photo shoot job shows where to add the photos.
