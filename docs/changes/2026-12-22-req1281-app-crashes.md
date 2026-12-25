# An error no longer closes the app (REQ-1281)

Nothing in the app caught an error, so any error in a screen, a tap or a timer closed the whole app. Now the page or the part that failed says so and offers Try again, the rest of the app keeps working, and the error is sent to the site's error list. Messages with a link or an amount inside the sentence closed the app on a phone: Check in your car, Sign and pay after signing, Extend, Rideshare, Delete my account, a Sales offer just sent and an insurer invoice edit. They are fixed, and a check on every build finds that kind of mistake in any screen. Switching a tab or a filter inside a page could break the page; that is fixed. A new check opens every portal's screens in the real app on the iPhone Simulator. After a link the app does not know, every screen you opened next was covered by a website page; that is fixed.

## Guides
No guide change: no button or menu path changed.

## For renters
- Check in your car, Extend, and paying right after you sign no longer close the app.

## For staff
- The app no longer closes when something goes wrong on a page. Press Try again, or go back to your home page.

## For admins
- App errors now arrive in the same crash list as the website's, marked with the app version.
