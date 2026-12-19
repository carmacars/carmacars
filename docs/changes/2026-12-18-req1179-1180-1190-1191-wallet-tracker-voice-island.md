# REQ-1179, 1180, 1190, 1191: Wallet passes, tracker accounts, voice input, Dynamic Island (Dec 18)

Migrations claimed: 7230 (wallet kinds), 7231 (voice cap), 7232 (tracker customers), 7233 (customer trips, alerts, referral, Admin list), 7234 (Live Activity push). Next free: 7235.

## REQ-1179 Wallet passes (7230)
- One pass builder, five kinds: booking (now coloured by Rewards tier, shows tier and points), Sales commissions, Admin pulse, incident card, tracker. Kinds are data in `web/src/features/wallet/pkpass.ts`; `server/wallet-kinds.ts` decides who may hold which kind and builds it for the app link (`/api/wallet/pass/[token]`, route `me.pass`) and for Apple's web service (`/api/wallet/apple/v1/passes/...`).
- Updates: Rewards change marks the renter's live booking passes changed; a commission change marks the Sales pass; the hourly wallet job marks registered Admin passes every 15 minutes (`server_wallet_touch_admin`). The owner pass was already built (REQ-780).
- Fixed on the way: the app's and the site's booking pass links now register the pass (server_booking_wallet_issue), so the phone does get the pass again after a change. The app link did not before.
- No email, phone of a person or booking on the incident pass or Admin pass. The company's support number is on the incident pass (the same as the printed card).
- App: Account > "Apple Wallet" rows (`src/ui/wallet-passes.tsx`), shown only for passes the account can hold.
- Needs: the Pass Type ID certificate (the five WALLET_* values), as for REQ-351 and 780. Until then the rows hide.

## REQ-1190 Voice input (7231)
- `features/dictation/extract.ts`: plain code finds amount, dates and times, days, phone, email, booking numbers, plates and a renter name in spoken text; a spoken card number is removed.
- `VoiceFill` (review panel, nothing is saved until "Fill the form") on the offer/quote form; `VoiceEnhancer` adds "Speak instead of typing" under every long text box in the staff and Admin portals (opt out with data-voice="off", own button with data-voice="own").
- `/api/bug-report/transcribe` serves both: 60 clips a person a day (`server_voice_use`), digits masked, audio never stored (Workers AI Whisper, unchanged).

## REQ-1180 Tracker-only accounts (7232)
- `tracker_customers`, device status `customer` with `customer_user_id`, claim by serial number + last 6 digits of the IMEI (wrong pair and taken device answer the same).
- The account also gets a renters row, so Rewards, referral link, loyalty pass and widgets are the existing ones. 100 points a month per live tracker (reward action tracker_service, awarded by the hourly tracker job, once per device and month).
- Web `/account/trackers`, app Account > Trackers (`app/trackers.tsx`), route `tracker.view` / `tracker.join`, Wallet pass kind `tracker`.
- 7233: trips and alerts of customer devices (`tracker_customer_trips`, `tracker_customer_alerts`), written by a wrapper of `app.tracker_ingest` that compares each customer device's hot row before and after a batch (trip ended, over the fleet's speed alert level, tracker unplugged, low battery) and by the hourly job (no signal for `offline_hours`). A whole trip inside one batch is not seen (batches are a few minutes). Retention is the fleet's `trip_days`.
- Each alert makes one event `renter_tracker_alert`: an email (no phone number or address, REQ-613), an in-app notice and a push (topic alerts). Shown under My trackers on the site and in the app.
- A friend's referral code on the add form (`p_ref`): 500 points to the friend, 250 to the new account, once each.
- Admin: Cars > Fleet tracking > Customers lists customers with points, trackers, last report and alerts; "Free it" returns a wrongly claimed tracker to stock (`server_tracker_customer_release`). Customers also get "My trackers" in the account menu.
- Not built: a sign-up link on the public /trackers page (wording belongs to the SEO template owner).

## REQ-1191 Dynamic Island
- The trip Live Activity (REQ-1123) now shows the return clock for the whole rental, not only the last day.
- New "Work" Live Activity (`src/widgets/work.ios.tsx`): staff next check-in or check-out with a countdown; an owner's car that is out now. Booking numbers and cars only, no names.
- 7234: updates by push while the app is closed. The app posts each activity's push token (`live.token`); `server/live-activity-push.ts` reads the account's glance on every wallet-job tick (every 5 minutes while an activity is live, `server_jobs_due` wallet) and sends an APNs `liveactivity` push only when what it shows changed or should end (`features/glance/live-push.ts`). Needs the Apple push key: `APNS_KEY_P8` (the .p8 text), `APNS_KEY_ID`, `APNS_TEAM_ID` on the server; until then nothing is sent and the activities update when the app opens. An Admin's To do count is not pushed (the job has no two-step session).
- Not built: starting an activity by push (push-to-start), a roadside request activity and a call timer activity.

## For Staff
- App home scenes are never taller than 0.8 of their width, and long checklists and facts fold behind a tap.

## Guides
No guide change in this branch: the guides refresh adds the new places (Account > My trackers, Fleet tracking > Customers, the Apple Wallet rows, Speak buttons) after it is live.

## For Renters
- A new Apple Wallet pass for your booking in your Rewards tier colour, and an incident card.
- My trackers in the account menu: add a tracker with its serial number and the last 6 digits of the IMEI, see where it is, its trips and alerts, and earn points.
- Trip countdown on the lock screen and Dynamic Island for the whole rental.

## For Owners
- Add your vehicle to Apple Wallet and see it update with earnings; the Dynamic Island shows a car that is out now.

## For Staff
- Speak instead of typing under every long text box, and on the offer form: say a quote and review what it fills before saving.
- Sales: a Wallet pass with commissions, days booked and tier. Staff Dynamic Island shows the next check-in or check-out.

## For Admin
- Admin Wallet pass: cars out, due back, visitors now, cars listed.
- Fleet tracking > Customers: people who use trackers without renting, with a way to free a tracker claimed by mistake.
