# The app signs every document (REQ-1435)

- App version 1.0.38 and older could not finish a signature: the server refused it. From 1.0.39 a renter, an additional driver, another Owner and staff signing in person can sign in the app.
- The signing page of the app asks for missing details (address, licence, card) before the first step, as the website does. It used to refuse at the last button.
- On an iPhone a sideways stroke in a signature box went back and closed the page (iOS 26 and later). A drag in a signature box, a slider, a scratch card or a calendar bar now stays there; a swipe anywhere else still goes back.
- When a form on a page gives way to one line ("Signed"), the page starts at its top again; the line stood half under the title bar.
- Test: apps/carmacars-native/scripts/sign-live-test.mjs signs six kinds of document in the app against a real local site with the live signing settings, and reads the stored signature.

## For renters
- In the new app version you can sign your rental agreement and any change to it. Details we still need are asked first.

## For field staff
- In the new app version a renter can sign on your phone.

## Guides
No guide change: no button, menu or page is added or renamed.
