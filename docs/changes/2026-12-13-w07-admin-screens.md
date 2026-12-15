# Admin screens, part A: verified owner requests and the gaps closed (Dec 13)

- REQ-143: the Admin and staff top bar on a desktop is one row of at most six buttons (the first two links, Messages, Create, Alerts, Menu), never the old grid of three rows. The other links are in Menu > Go to, as on a phone. The rail is narrow, so the desktop bar shows the icons with each name in its tip.
- REQ-151: the style guide's guard is back, as a lint rule (`web/tests/lint/ui-kit-rules.mjs`, in `npm run lint`). In the week it was gone the sheets had drifted: raw colours, one-off corners and two token names the kit does not have. Each now uses the kit's tokens (messages, the phone portal sheet, the Menu, the toast pill, the vehicle page charts, the camera view).
- REQ-194: the partner portal's Add a car has the VIN camera and photo reader, on the web and in the app. The app's Add a car, the car's registration and the agreement's car fields have it too. A unit test lists every VIN field of the site and the app and fails on one without the reader.
- REQ-296: staff and Admin offers and quotes take a pickup from now (since 3420); the form no longer says "At least 2 hours from now".
- REQ-307: the Guide me coverage list now has every step file (check-in visit, interview call, townhall, business documents, car transfer, owner pipeline).
- REQ-368: the Usage page no longer names Supabase for the sign-in emails, and a service at its free limit no longer says to upgrade.
- Test: web/src/features/vin/vin.test.ts (every VIN field); web/src/features/usage/usage.test.ts (no Supabase, no upgrade); web/tests/lint/ui-kit-rules.mjs; web/tests/e2e/signin.spec.ts (desktop bar: one row of at most six).

## Guides

No guide change: the guides name Create in the top bar, which stays on the bar; no step names the desktop bar's other buttons.

## For admins
- On a computer the top bar is one row: To do, Bookings, Messages, Create, Alerts and Menu. Insurance and Visitors are in Menu under Go to.
- Settings > Usage no longer suggests a paid upgrade.

## For staff
- On a computer the top bar is one row of your most used pages, Messages, Create, Alerts and Menu; the rest are in Menu under Go to.
- Offers and quotes take a pickup from now on: the form no longer asks for 2 hours' notice.

## For partners
- Add a car: scan the VIN with the camera or take a photo of it, on the website and in the app.
