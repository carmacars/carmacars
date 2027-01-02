# The CarmaCars app: store listing drafts

Drafts for App Store Connect and Play Console (docs/apps/publish.md, step 7.5). The texts themselves are files, one per
field, in the layout the stores' upload tools use, checked against each store's limits on every push
(apps/carmacars/scripts/check-app.mjs):

| Field | App Store (apps/carmacars/store/ios/en-CA) | Google Play (apps/carmacars/store/android/en-CA) |
| --- | --- | --- |
| Name | `name.txt`: CarmaCars (30 max) | `title.txt`: CarmaCars: Car Rental (30 max) |
| Subtitle / short description | `subtitle.txt`: Car rental across Ontario (30 max) | `short_description.txt` (80 max) |
| Description | `description.txt` (4000 max) | `full_description.txt` (4000 max) |
| Keywords | `keywords.txt` (100 max, commas, no spaces) | none (Google reads the description) |
| Promotional text | `promotional_text.txt` (170 max, changeable without review) | none |
| What's new | `release_notes.txt` | `changelogs/1.txt` |
| Links | `privacy_url.txt`, `support_url.txt`, `marketing_url.txt` | Privacy policy: https://carmacars.ca/privacy |
| Graphics | Icon comes from the build | `store/android/play-icon-512.png`, `store/android/feature-graphic.png` |

Category: **Travel** (App Store primary; secondary **Business**), **Travel & Local** (Google Play). Price: free. No
in-app purchases: rentals are real-world services paid outside the app (card or e-Transfer), which both stores allow outside their
billing (App Store guideline 3.1.3(e), Google Play's payments policy for physical goods and services).

## One app, every role (the split)

One app, **CarmaCars**, on both stores, as decision 0002 says. The signed-in person's role opens their portal: renter,
car owner, investor, staff, field staff, Admin. Why not separate apps:

- Apple's guideline 4.3 (spam) refuses several apps that are the same site in different wrappers, and guideline 2.1
  expects every app to be reviewable by the public; a staff-only app would need Apple's Business Manager distribution.
- One listing gathers every rating and review, and one set of keys, Firebase project and review.
- People with two roles (an owner who also rents, staff who rent) use one app and one sign-in.
- The site already sends each person to their portal (/app, /choose-portal), so the app adds nothing per role.

The listing leads with renting; owners and staff are one paragraph. The investor portal is reachable for existing
investors but the listing does not advertise investing (both stores review apps that promote investments as financial
services, which would need licensing declarations).

## Privacy: App Store "App Privacy" answers

Data used to track you: **No** (no advertising or cross-app tracking; no App Tracking Transparency prompt needed).
Everything below, except Crash Data, is **linked to the person** and used for **App Functionality** only (plus **Customer Support** where
marked). Nothing is used for third-party advertising.

| Apple category | Data type | Why |
| --- | --- | --- |
| Contact Info | Name, Email Address, Phone Number, Physical Address | Account, bookings, agreements, delivery; support |
| Financial Info | Payment Info | Card payments and deposits (our payment provider processes them; we keep the brand and last four digits) |
| Financial Info | Other Financial Info | Owners' payout account; investors' bank account (owner and investor portals) |
| Location | Precise Location | Recorded with a signature and with pickup and return photos, only when the person allows it |
| Sensitive Info | (none) | |
| User Content | Photos or Videos | Licence, selfie, coverage proof, condition photos |
| User Content | Customer Support, Other User Content | Messages to our team; signatures and requests |
| Identifiers | User ID | The account |
| Identifiers | Device ID | The push alerts address of the device (only when alerts are turned on) |
| Purchases | Purchase History | Bookings and receipts |
| Usage Data | Product Interaction | Pages visited on the site, for support and fraud prevention (kept 13 months) |
| User Content | Audio Data | Voice messages to our team; dictation |
| Diagnostics | Crash Data (not linked to the person) | An app error: the screen and the version |
| Other Data | Other Data Types | Driver's licence details (number, class, expiry) and date of birth, for the rental agreement and insurance |

Face ID and fingerprints never leave the phone (the phone answers yes or no); they are not collected.

## Google Play

Data safety, declarations, content rating and every listing field: `docs/apps/google-play-paste.md`.

## Age rating

App Store Connect holds 13+ since Dec 13 2026 (the Rewards games and contests, messages, location), which replaces the 4+
below. Answer Google's questionnaire the same way: simulated games of chance with no money prizes, yes.

App Store Connect answers: no violence, sexuality or crude content; the free discount and Rewards games are contests with
no money prizes; messages with our team. Apple is not a sponsor (said in the games). Google Play: see
`docs/apps/google-play-paste.md`.

## Screenshots plan

Make them from the guides workflow's real screens (.github/workflows/guides.yml) on the staging site, with example.test
renters, in the app's own frame: black status bar, no browser bar. Required sizes: **iPhone 6.9"** (1320 x 2868; Apple
scales it for the smaller iPhones), **iPad 13"** (2064 x 2752; the app runs on iPad since REQ-855) and **Android phone**
(1080 x 1920 or larger, 9:16). apps-native.yml with platform screenshots takes the iPhone and iPad sets from the real app
on the Simulator (apps/carmacars-native/scripts/sim-shots.sh) and keeps them as the run's artifact. Six screens, the same on both stores, each with one short caption above the screen (white on black, the red rule):

1. **Find your car**: Cars, a filtered list with photos and prices. Caption: "Every car, with real prices."
2. **Request in a minute**: the request form with dates and delivery. Caption: "Send a request. Pay nothing yet."
3. **A person sends your offer**: the offer page with the total. Caption: "A real offer from our team."
4. **Sign and pay in the app**: the rental agreement's signature step. Caption: "Sign and pay on your phone."
5. **Licence and pickup photos**: the licence card with the camera button, then a condition photo. Caption: "Your licence
   and car photos, with the camera."
6. **Alerts at every step**: the lock screen with a CarmaCars alert ("Your offer is ready") over the Trips page.
   Caption: "Alerts for offers, pickups and messages."

A 15 to 30 second preview video is optional (App Store app previews, a YouTube link on Google Play); skip it for the
first release.

## Review notes

The text App Review gets is `apps/carmacars/store/ios/review_information/notes.txt` (sent by apps-native). The demo
account is `verify-appreview@carmacars.ca`; its password is set by apps-native review-account and kept in the vault as
`app_review_password`, never in this file. Export compliance: only standard HTTPS, so **No** to non-exempt encryption.

## What's New

Apple shows no What's New for the first released version. `release_notes.txt` holds the text for 1.0.41. Before
submitting 1.0.42, replace it with:

```
New in this version:
- Pick a type of car and your dates, and we pick the car.
- The chat shows cars with photos and prices.
- Check-in starts from the car's last photos, km and fuel.
- Alerts open the right booking or car.
- Urgent alerts can come through while your iPhone is in a Focus.
- Fixes to times, lists and typing.
```

## Sending a newer version to review
1. **apps-native**, platform `screenshots`, upload off: new iPhone and iPad pictures on the app-shots branch. Look at them.
2. **apps-native**, platform `submit`, version = the build to send, `apps_run` = that screenshots run. It takes the version
   still waiting out of the line (only when the new build is ready and Apple is not reading the old one), then sends the
   build, texts and pictures together. Platform `store-status` shows where everything stands.
3. Google Play pictures come from platform `android-test` (scripts/android-shots.sh), on the app-shots branch too.

## Getting through review fast (REQ-1143, reel DgwrQW-T4Lz)
1. Test every button first: `node apps/carmacars-native/scripts/tap-test.mjs` on every screen as every role (REQ-1039). A dead button is a rejection.
2. Legal pages and prices first: the privacy policy and support URLs are live and App Privacy is answered (above) before submitting. We sell no in-app purchase or subscription, so no price can mismatch; if one is ever added, set it in App Store Connect before submitting.
3. Expedited review: when a submission waits, or after a fix for a rejection, App Store Connect > Contact Us > Request an Expedited App Review, with the reason (a live fix, a dated launch). Use it sparingly. Answer any reviewer message the same day.
