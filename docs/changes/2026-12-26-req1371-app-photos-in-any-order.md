# The app takes the photos of a car in any order, many at once (REQ-1371, REQ-1370, REQ-1438)

- A driver's job in the app asked for 19 named photos, one by one. Now "Take photos" opens the camera again after each photo until it is closed, and "Pick many from the camera roll" takes up to 24 at once. They wait on the phone without signal and send themselves.
- The same on the staff check-in and check-out of a booking, through the same queue: a closed app or a lost signal loses none, and nothing is completed while one is missing.
- A driver's job with new damage could not be completed in the app: the server refused the close-up photo under the name the app gave it. Each damage now has its own name and close-up, and the page asks for it.
- A renter's photo that could not be sent stays on the page with "Send again" or "Leave out", also after the app was closed.
- When a check-in is refused, the reason stands at the button. It stood at the top of the page, out of sight.
- A photo never waits for an unanswered question about the location.
- Fixes from one rental done by hand: ticks and signatures of a check-in are kept when the app closes, the camera roll asks no permission, a renter picks many photos at once, agreements show no ** marks, and the pay page names the deposit once.
- In the deposit form a missing Check-out statement is issued with a button there, and a refusal stands beside its button.
- An owner's new bank account is used from the next payout; the page no longer promises a phone call. Forms C and D name the one step still missing.
- A street typed in full and not chosen from the list is kept. An investor's details have their Fix link. Forms opened in a row of buttons stay inside the screen.
- On an iPad, car cards on Saved cars and under Similar cars stand side by side.
- An Admin can approve an owner's application in the app, a photo shoot job has its place for the listing photos, an interview call shows the candidate, and unfilled blanks of an agreement are named before signing. These parts of a page did not reach the app before.
- Dates outside this year show the year, a birthday opens on year wheels, and List your car opens each step at its top and asks for the licence number on the review.
- A booking paid by e-Transfer or cash asks no look at a card at pickup, the handover names the plate to check first, and a rental that has started says why there is nothing to cancel (REQ-1438).
- Tabs on a page stand in one line that slides, and a request for a type of car shows no second day price beside the type (REQ-1441, REQ-1515).
- A car that comes back a day or more early or late is recorded from the job page and from Admin's Override after one tick that it is here, as on the website (REQ-1546). Each job has its own page, so nothing said on a check-in stands on its check-out.
- Test: sign-live-test.mjs case job (an early return is asked about, then recorded); src/logic/staff.test.ts.
- Test: sign-live-test.mjs case type (a type of car from the list to the sent request);
- Test: src/logic/staff.test.ts; scripts/sign-live-test.mjs case job (a driver's check-in against a real local site); scripts/offline-test.mjs.

## For field staff
- In the new app version, take the photos of a car in any order or pick many at once. No more 19 numbered boxes.
- In the new app version, a job with new damage can be completed: mark the damage, photograph it, done.
- In the new app version, a car that comes back a day or more early or late is recorded after one tick that it is here.
- In the new app version, a photo shoot job has its place to add the listing photos.

## For renters
- In the new app version you can pick many photos at once, and they stay when you leave the page.

## Guides
No guide change: the field guide already says "Take photos" in any order.
