# App store optimisation plan for the launch (REQ-596)

Goal: the CarmaCars app ranks as high as it can in Ontario car rental searches on the App Store and Google Play from the
first week, and keeps a rating of 4.5 or better. This plan sits on `docs/apps/store-listing.md` (the field texts and
privacy answers) and `docs/apps/native-publish.md` (the owner's publishing steps). Ranking is not promised: no one
controls it. The plan sets everything that does count: the words, the screenshots, the install-to-rating loop and the
first-week push.

What the stores weigh, in the plain terms their own guides give: the words in the title and subtitle (or short
description), the keyword field (Apple only), installs and how many keep the app, ratings and their number, and recent
reviews. Check each store's current guide on the day of submission; rules change.

## 1. Both stores: the rules we follow

- One app for every role (decision 0002), so every rating lands on one listing.
- The listing leads with renting a car. Owners and staff get one paragraph. We do not advertise investing.
- Rideshare and delivery drivers are a named audience: the rental agreement welcomes them (REQ-534, section 10.3).
- Never use another company's trademark in a keyword or the title (Apple refuses it). So "Uber" and "Lyft" are not
  keywords; "rideshare" and "delivery driver" are.
- Truth only: no price, car or "best" claim we cannot show in the app.
- One language at launch: English (Canada). French is a later step, only if the data below shows demand.

## 2. Apple App Store

| Field | Now (`apps/carmacars/store/ios/en-CA`) | Plan |
| --- | --- | --- |
| Name (30) | `CarmaCars` | `CarmaCars: Car Rental` (21): the name is the strongest ranking field, and "car rental" is the search |
| Subtitle (30) | `Car rental across Ontario` | `Rent a car across Ontario` (25): new words "rent" and "across"; the name already holds "car" |
| Keywords (100) | `car rental,rent a car,Toronto,Ontario,delivery,SUV,luxury car,weekly rental,monthly rental` | Words already in the name and subtitle are indexed once, so repeating them wastes room. Use: `Toronto,Mississauga,Ottawa,SUV,luxury,weekly,monthly,delivery,airport,rideshare,hybrid,minivan` (94 characters, commas, no spaces) |
| Promotional text (170) | one line | Change it without a review for each push: a season, a rate offer, "Delivery to Pearson" |
| Category | Travel, then Business | Keep |
| Description | 4000 | Not indexed by Apple; it is for people. Keep the first 3 lines strongest |

Keyword method: read App Store Connect > Analytics > Search terms 7 days after launch, drop words that bring no
impressions, add the city and car types people use. Change the field with each release (a version is needed).

## 3. Google Play

| Field | Now | Plan |
| --- | --- | --- |
| Title (30) | `CarmaCars: Car Rental` | Keep |
| Short description (80) | "Rent a car across Ontario: real prices, an offer from a person on our team, then sign and pay on your phone." | Keep: shown first |
| Full description (4000) | 1,055 characters | Google indexes it. Say "car rental", "rent a car", "Toronto", "Ottawa", "airport delivery", "weekly rental", "monthly rental", "rideshare and delivery drivers" in natural sentences, each 2 to 4 times, never as a list. Grow it to about 2,500 characters with real facts from the site |
| Store listing experiments | none | Use Play Console experiments on the icon, the first screenshot and the short description |

## 4. Screenshots and graphics

The six screens in `docs/apps/store-listing.md` stay the set. Rules for the best result:

1. The first two screenshots carry most of the weight: "Every car, with real prices" and "Send a request. Pay nothing yet".
   Put the strongest promise first.
2. Each has one short caption, white on black with the red rule (the brand), readable at thumbnail size.
3. Real screens only, with example renters (no real renter data, plates or VINs).
4. Add a seventh for the audience that rents longest: "Weekly and monthly rates for rideshare and delivery drivers".
5. Sizes: iPhone 6.9 inch (1320 x 2868) and Android phone (1080 x 1920 or larger). Google Play also takes a 1024 x 500
   feature graphic (`apps/carmacars/store/android/feature-graphic.png`) and a 512 icon.
6. A 15 to 30 second preview video is allowed on both stores; it is worth adding for the second release.
7. Test two icon colours and two first screenshots on Google Play; on Apple use product page optimisation after launch.

## 5. Asking for ratings and reviews

Status: **not built** in the app. The site asks for Google business reviews by email and text
(`docs/changes/2026-10-24-review-requests.md`); no store-rating prompt exists in `apps/carmacars-native`. To build, as a
separate item:

- **When:** only after a good moment: the booking is returned, the deposit is released, and the renter has had no open
  problem, claim or late charge. Never at launch of the app, during a trip or after an error.
- **Two steps:** first a private question in the app, "How was your rental?" with five stars. Four or five stars: open the
  store's own rating sheet (Apple's in-app rating prompt, Google's in-app review flow). One to three stars: open a message to
  our team, not the store. Both stores allow the in-app sheets; neither allows paying or rewarding for a rating.
- **Limits:** Apple allows the system sheet at most three times in 365 days per person, and Google limits it by quota, so
  ask once per person per booking at most and only a person who rated four or more. If the store shows no sheet, link to
  the listing's review page (the `app_store_url` and `play_store_url` settings).
- **Replies:** answer every review in 2 days, in plain words, with no email address or phone number (REQ-613). A bad review
  gets an offer to fix it in the app's message tab. Admin gets a To do for each new one to three star review.
- **Google reviews:** keep the business-profile request flow as it is; it helps local search, a different goal.

## 6. Launch week

| When | Step |
| --- | --- |
| 2 weeks before | Fill the store fields in section 2 and 3, finish the demo account and review notes, submit for review |
| Release day | Set `app_store_url` and `play_store_url` in Admin > Settings so the site shows "Download the CarmaCars app" to phones |
| Day 1 | Email and text every past renter and owner with the store link (one message, once, with unsubscribe) |
| Day 1 to 7 | Link on the booking confirmation, the receipt, the owner portal and the staff sign-in page; QR code on the handover card |
| Day 7 | Read Search terms and impressions, change the keyword field and promotional text |
| Day 14 | First rating prompt build, if not shipped; reply to every review |

Early installs from real customers, with a good first run, are the main ranking input in the first weeks. Do not buy
installs or reviews: both stores remove such apps.

## 7. What to measure (weekly)

Impressions, product page views, installs, install rate, the rank of the five terms "car rental toronto", "rent a car",
"car rental ontario", "rideshare car rental", "weekly car rental" (record by hand from the store search), rating and
count, crash-free rate. Owner: whoever runs marketing; Admin sees the numbers on the Marketing page once the store
connections exist.

## 8. Open items (not built)

1. The in-app rating prompt (section 5).
2. The two new text files: `name.txt` and `keywords.txt` (section 2), changed with the store check script
   (`apps/carmacars/scripts/check-app.mjs`).
3. The seventh screenshot.
4. A longer Google Play full description.
