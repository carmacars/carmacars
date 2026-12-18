# REQ-1179, 1180, 1190, 1191: Wallet passes, tracker accounts, voice input, Dynamic Island (Dec 18)

Migrations claimed: 7230 (wallet kinds), 7231 (voice cap), 7232 (tracker customers). Next free: 7233.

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
- OPEN: trips and alerts history for customer devices (the fleet tables are keyed by car); speeding/offline alerts by email and push; referral points when a friend adds a tracker; an Admin screen to see customers; the sign-up link on /trackers.

## REQ-1191 Dynamic Island
- The trip Live Activity (REQ-1123) now shows the return clock for the whole rental, not only the last day.
- New "Work" Live Activity (`src/widgets/work.ios.tsx`): staff next check-in or check-out with a countdown; an owner's car that is out now. Booking numbers and cars only, no names.
- OPEN: updates by push while the app is closed (needs an APNs auth key and push-to-start tokens); roadside request and a call timer activity. iOS ends an activity after 8 hours, so the app starts it again when opened.
