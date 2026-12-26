# The app takes the photos of a car in any order, many at once (REQ-1371, REQ-1370, REQ-1438)

- A driver's job in the app asked for 19 named photos, one by one. Now "Take photos" opens the camera again after each photo until it is closed, and "Pick many from the camera roll" takes up to 24 at once. They wait on the phone without signal and send themselves.
- The same on the staff check-in and check-out of a booking; two photos are sent at a time, so a slow connection does not stop them all.
- When a check-in is refused, the reason stands at the button. It stood at the top of the page, out of sight.
- A photo never waits for an unanswered question about the location.
- Fixes from one rental done by hand: ticks and signatures of a check-in are kept when the app closes, the camera roll asks no permission, a renter picks many photos at once, agreements show no ** marks, and the pay page names the deposit once.
- Test: src/logic/staff.test.ts; scripts/sign-live-test.mjs case job (a driver's check-in against a real local site); scripts/offline-test.mjs.

## For field staff
- In the new app version, take the photos of a car in any order or pick many at once. No more 19 numbered boxes.

## For renters
- In the new app version you can pick many photos at once, and they stay when you leave the page.

## Guides
No guide change: the field guide already says "Take photos" in any order.
