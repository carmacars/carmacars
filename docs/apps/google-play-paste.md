# Google Play: paste sheet (REQ-1122, REQ-1184)

Every value the Play Console asks for, in the order of its screens. Written Jan 2 2027 from the code of the app and the
merged manifest of the signed 1.0.41 bundle. The listing texts also live in `apps/carmacars/store/android/en-CA`; if you
change one, change both.

## Before you submit: four things to fix (not yet done)

1. **Account deletion page.** Play asks for a web address where a person can ask for their account to be deleted. No
   public page says how. Add this to the privacy policy (a Privacy section, then the site release):
   "To delete your CarmaCars account, open the app or carmacars.ca, sign in, then Profile, Delete my account. You can
   also write to contact@carmacars.ca from the address of the account. We delete the account within 30 days. Records the
   law makes us keep (agreements, payments, claims) stay for the periods above."
2. **Privacy policy and location.** The policy does not mention the app's location. Add: "Staff who allow it share their
   location from the app while on shift or on a job, also when the app is closed or not in use. Renters and car owners
   who allow it are shown to our team only while the app is open, two hours either side of a pickup or return."
3. **Disclosure before the background location question.** Play wants our own message right before Android asks for
   "Allow all the time", with these words or close: "CarmaCars collects location data to show you on the team's live map
   while you are on shift or on a job, even when the app is closed or not in use." Code:
   `apps/carmacars-native/src/location/index.ts`, `ask()`.
4. **The app checks fail on one test**, so a new build stops: `src/logic/bar-map.test.ts` finds the pages `admin/ask`,
   `staff/ask`, `staff/field/ask` with no entry in `PORTAL_PAGES`.

## Create app

| Field | Value |
| --- | --- |
| App name | CarmaCars |
| Default language | English (Canada), en-CA |
| App or game | App |
| Free or paid | Free |
| Declarations | Developer Program Policies: yes. US export laws: yes |

## App content (Policy)

| Screen | Answer |
| --- | --- |
| Privacy policy | `https://carmacars.ca/privacy` |
| Ads | No, my app does not contain ads |
| App access | All or some functionality is restricted. Add the instructions below |
| Content ratings | Questionnaire below |
| Target audience | 18 and over only. "Could the app appeal to children": No |
| News app | No |
| Data safety | Below |
| Advertising ID | No (the bundle has no advertising ID permission) |
| Government app | No |
| Financial features | My app doesn't provide any financial features (existing investors only read their statements) |
| Health | My app does not have any health features |

### App access

- Instruction name: `Demo renter`
- Username: `verify-appreview@carmacars.ca`
- Password: kept in the server's vault as `app_review_password` (set by apps-native, platform review-account). Paste it
  into the Console only. Never write it in the repository.
- Any other information (paste):

> Sign in with the email and password above. This renter account opens car search, car pages, the request form, Trips,
> Rewards and Account. Car owner and staff screens show our customers' personal details, so we do not share an account
> for them; we can send a screen recording made with sample data the same day. Account deletion: Account, Delete my
> account.

### Content ratings (IARC)

Email `contact@carmacars.ca`. Category: **All other app types**.

| Question | Answer |
| --- | --- |
| Violence, fear, sexuality, crude language, controlled substances | No to all |
| Gambling with real money | No |
| Simulated gambling (wheel, scratch and similar discount games: free, no money prizes) | Yes |
| Users can interact or exchange content | Yes (messages and calls with our team) |
| Shares the user's current location with other users | Yes (with our team's live map, with permission) |
| Lets users buy digital goods | No |
| Web browser or search engine | No |

Apple holds 13+. Google's result may differ by country; accept what the form gives.

### Data safety

- Does your app collect or share user data: **Yes**
- Is all user data encrypted in transit: **Yes**
- Account creation methods: **Username and password**; **Username and other authentication** (code by text or email); **Other** (passkey)
- Delete account URL: `https://carmacars.ca/privacy` (only after fix 1 is live)
- Can users ask to delete some data without deleting the account: **No**
- Independent security review: **No**

"Shared" below means passed to a car owner who manages their own rentals, or to insurance and protection providers for
a claim. Companies that process data for us (card payments, email, texts, alerts, AI reading) are service providers,
which Google does not count as sharing. Nothing is used for tracking or advertising. "Optional" means the person can
use the app without giving it.

| Data type | Collected | Shared | Optional or required | Purposes |
| --- | --- | --- | --- | --- |
| Personal info: Name | Yes | Yes | Required for an account | App functionality, Account management |
| Personal info: Email address | Yes | Yes | Required | App functionality, Account management, Developer communications, Advertising or marketing (our own emails, with unsubscribe) |
| Personal info: User IDs | Yes | No | Required | App functionality, Account management |
| Personal info: Address | Yes | Yes | Optional (to rent) | App functionality |
| Personal info: Phone number | Yes | Yes | Required | App functionality, Account management, Developer communications |
| Personal info: Other info (date of birth, licence details) | Yes | Yes | Optional (to rent) | App functionality, Fraud prevention |
| Financial info: User payment info | Yes | No | Optional | App functionality |
| Financial info: Purchase history | Yes | No | Optional | App functionality |
| Financial info: Other financial info (payout account of owners and investors) | Yes | No | Optional | App functionality |
| Location: Approximate location | Yes | No | Optional | App functionality |
| Location: Precise location | Yes | No | Optional | App functionality, Fraud prevention |
| Photos and videos: Photos | Yes | No | Optional | App functionality, Fraud prevention |
| Photos and videos: Videos (accident report) | Yes | No | Optional | App functionality |
| Audio: Voice or sound recordings (voice messages, dictation) | Yes | No | Optional | App functionality |
| Files and docs | Yes | No | Optional | App functionality |
| Messages: Other in-app messages | Yes | No | Optional | App functionality |
| App activity: App interactions | Yes | No | Required | App functionality, Analytics |
| App activity: Other user-generated content (forms, reviews, liked cars, signatures) | Yes | No | Optional | App functionality |
| App info and performance: Crash logs | Yes | No | Required | App functionality |
| App info and performance: Diagnostics | Yes | No | Required | App functionality |
| Device or other IDs (alert address of the phone) | Yes | No | Optional | App functionality |

Not collected: contacts, calendar (Add to calendar opens the phone's own sheet), health, web browsing history, SMS or
email from the phone, installed apps, advertising ID. Where the form asks "processed ephemerally", answer No for every type
(the careful answer).

## Store settings

| Field | Value |
| --- | --- |
| App category | Travel & Local |
| Tags (up to 5, from Google's list) | Car rental; Travel. Add no others that do not fit |
| Email | `contact@carmacars.ca` |
| Phone | +1 289-312-5991 (the public line) |
| Website | `https://carmacars.ca` |
| External marketing | On |

## Main store listing

App name (30): `CarmaCars`

Short description (80):

```
Rent a car across Ontario. Real prices, sign and pay on your phone.
```

Full description (4000):

```
CarmaCars is car rental across Ontario, from everyday sedans to SUVs and luxury cars, by the day, the week or the month.

Pick a type, or pick your car
Choose a type of car, such as a sedan or an SUV, and your dates, and we pick the car for you. Or choose the exact car.

Find your car
Every car with its real photos and prices: daily, weekend, weekly and monthly rates, the kilometres included and the deposit. Choose a car rental by size, price or seats, from a small car for the city to an SUV or a minivan for the family.

Request in a minute
Pick your dates and send a request. You pay nothing yet. Pick the car up, or ask for delivery to your address or the airport.

A real offer
We check the car and your dates and send you an offer with the full total. Nothing is booked until you accept it.

Sign and pay on your phone
Read and sign the rental agreement, add your driver's licence and selfie with the camera, and pay.

Weekly and monthly car rental
Need a car for longer than a weekend? Every car shows its weekly and monthly rate, so you can compare before you ask. Rideshare and delivery drivers are welcome.

Pickup and return
Your trip, the pickup and return times, and the car's condition photos, all in one place. Extend your rental, add the dates to your calendar, and unlock the app with your fingerprint.

Rewards
Earn points on your trips and take them off a rental charge, right from Rewards.

Ask in the chat
An automated assistant answers first and shows cars with photos and prices. You can ask for a person at any time.

Updates at every step
Your offer, payments, pickup, return and messages from our team, with a Home Screen widget for what is next. Choose how each kind reaches you.

Car owners in our program and our team use the same app: the account you sign in with opens your own portal. Staff get their inbox, leads and jobs.

Questions? Message us from your booking, or visit carmacars.ca.
```

### Graphics

| Graphic | Size | File | State |
| --- | --- | --- | --- |
| App icon | 512 x 512, 32-bit PNG | `apps/carmacars/store/android/play-console-icon-512.png` | Ready (the app's own icon) |
| Feature graphic | 1024 x 500, no alpha | `apps/carmacars/store/android/feature-graphic.png` | Ready |
| Phone screenshots (2 to 8) | 1080 x 1920 | branch `app-shots`, folder `51824770199/android`, six files | Ready. Picture 2 still has the old caption; new pictures after the next android-test run |
| 7 inch tablet (optional) | 9:16 or 16:9, sides 1080 to 7680 | none | Missing: needs a tablet run in `scripts/android-shots.sh` |
| 10 inch tablet (optional) | 9:16 or 16:9, sides 1080 to 7680 | none | Missing: same |
| Video (optional) | YouTube link | none | Skip |

## App content: permission declarations

The Console shows these after the first bundle is uploaded.

### Location permissions

- Background location, core purpose: "Staff on shift or on an active job share their location with the team's live map,
  also with the app closed, so the office can send the nearest person to a pickup or a return. Renters and car owners are
  never located in the background. A notice shows while it runs."
- Precise location, why coarse is not enough: "The live map, the distance to a pickup and the place recorded with a
  signature and with car photos need the exact spot, over a whole shift, not one time."
- Video: 30 seconds or less, on a staff account with sample data: our disclosure, the Android question, the live map.
  Missing until fix 3 is built.

### Foreground service

| Type | Task | Text | Video |
| --- | --- | --- | --- |
| Location | User-initiated location sharing | "Staff on shift share their location with the team's live map; a notice stays while it runs." | Clock in, then the notice |
| Microphone | Phone or video calls | "Staff answer and make calls on the company line; the call goes on when they leave the app." | A test call, then leave the app |
| Media playback | Do not declare | Removed from the app on Jan 2 2027. The 1.0.41 bundle still has it | none |

### Full-screen intent

- Core function includes calls: **Yes**. "Staff who answer the company line get an incoming call screen. Renters never
  receive these calls."

### Other permissions in the manifest (no declaration)

Camera (licence, selfie, car photos, calls), microphone (voice messages, dictation, calls), notifications, Bluetooth
(headsets in calls), biometrics (app lock), vibrate, start after restart, network state. No contacts, SMS, call log,
photo library or storage permission.

## Upload the first bundle (Test and release, Internal testing)

- Use a build made after these changes (1.0.42 or later): fewer declarations. The 1.0.41 bundle
  (apps-native run artifact `carmacars-native-android-1.0.41-371`, until about Jan 31 2027) also works.
- Play App Signing: accept Google's key.
- Release name: the version. Release notes:

```
<en-CA>
The first CarmaCars app: pick a car or just a type, request it, sign and pay on your phone, with alerts at every step.
</en-CA>
```

- Countries: Canada (add the United States when wanted).

## Play rules checked (Jan 2 2027)

| Rule | State |
| --- | --- |
| Closed test with 12 testers for 14 days | Applies to personal accounts made after Nov 13 2023. Enrol as an **organization** and it does not apply |
| Target API level | Rule now: 36 (since Aug 31 2026). App: target 36, compile 37. Met. API 37 is announced for Aug 2027 (seen in a third-party summary): raise `targetSdkVersion` before then |
| 16 KB memory pages (updates from Feb 1 2027) | Met: all 41 native libraries of arm64-v8a and x86_64 in the 1.0.41 bundle are 16 KB aligned |
| Minimal location scope (Jan 27 2027) | Needs the precise location declaration above |

## Your steps (owner), in order

1. Get the D-U-N-S number if you do not have it (organization account).
2. Sign up at play.google.com/console/signup as an organization: email code, terms, US$25, ID check.
3. Create the app (table above).
4. Upload the first bundle by hand to Internal testing and add testers.
5. Fill App content and the store listing from this sheet; paste the demo password from the vault.
6. App integrity, App signing: copy both SHA-256 fingerprints into the GitHub variable `APP_ANDROID_CERT_SHA256`
   (docs/apps/native-publish.md, step 3). For later automatic uploads, make the service account (same step).
7. Send for review.
