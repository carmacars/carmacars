# REQ-1364: Dynamic Island cards for everyone, every alert opens its page (Dec 24)

- The work card (`web/src/features/glance/model.ts` workOf) now covers: Admin (a car late back, a check-in or check-out within the hour), staff (a claimed lead not contacted, their next job, the next check-in or check-out, their shift), renter (an accident report, an offer or a payment due within a day; the trip card stays for a late return), owner (a car that is out, with its return on the last day). Its facts come from `server_live_facts` (7583): a booking number, a car and a time only.
- The cards change while the app is closed: `live-activity-push.ts` sends through Firebase, which holds Apple's push key. The direct Apple sender and its three APNS settings are gone. A new notice makes the person's cards due on the next tick.
- The server starts no card on an app build before 1.0.36 or of unknown version: those cannot draw one, or cannot take one away. The Admin card is built but held back (`ADMIN_CARDS`) until the black box is confirmed gone from the owner's phone; the guide gets its line back then.
- `web/src/lib/moved-paths.ts`: one list of old addresses for the website's redirects and the app's screens. Alerts for a signed agreement, a return, a statement and 21 more opened an empty screen in the app.
- Alerts written with no link (bank account needed, sign reminder, buyout, gift card and about 25 more) open the page they are about. Field staff get the field portal's page.
- `scripts/check-notification-map.mjs` fails when an alert opens no page. The owner's weekly summary and "your code ends tomorrow" now reach the phone too.
- REQ-084: a CarmaCars button for Control Center, the Lock Screen corner and the Action button (iOS 18), and a Quick Settings tile on Android, from app 1.0.38. It says the widget's first figure, never an amount.
- The app on a Simulator or an emulator sends no error report: our picture runs filed 83 alerts on Dec 24.

## Guides
`renter/wallet-lock-screen-and-your-own-tracker`, `owner/your-car-on-your-iphone`, `admin/fill-a-form-by-voice-and-passes-for-your-phone`, `va/fill-a-form-by-voice-and-passes-for-your-phone`, `field/your-next-job-on-the-lock-screen`

## For Admin
- Every alert opens the page it is about.

## For Staff
- Your iPhone's Lock Screen counts down to a lead you claimed, your next check-in or check-out, and the end of your shift.

## For Field
- Your next job counts down on your iPhone's Lock Screen. Tap it to open the job.

## For Owner
- On the last day of a rental, your iPhone's Lock Screen counts down to your car's return.

## For Renter
- An offer or a payment due within a day counts down on your iPhone's Lock Screen.
