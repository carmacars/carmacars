# What the walk through every role still showed on the staff and owner pages (REQ-1456)

- "Add your home address before your first rental" stood on every page of every staff role. It now shows only to Sales and
  customer service. The form still stands in front of Add a rental and of signing for everybody.
- A clock-in without a location said "Allow it in the browser", in the app too. The words fit both.
- Photo review said an angle was missing when its photo was there: a photo stored without its angle and sorted later was
  not counted. The odometer has its thousands comma.
- A photo that is not a licence read "The back is not licence".
- Fleet's Next up put a late pickup of tomorrow before one of today. Work of the same urgency goes in order of time.
- Extend did not mention an extension that already waits for payment, so a rental could get two.
- "The renter says the car is back" stood on two tabs, and only for people who check cars in. Every tab and role reads it.
- An owner read "Your turn: Sign your agreements" when only a value we fill in was missing, or when their own licence number
  or the plate was. The first is with CarmaCars and the Admin To do names the value; the others open the page with the box.
- The owner's profile named the missing details with no box for them. It has one for each, on the website and in the app.
  A detail on file is never changed there.
- "co registrant" on the owner application is "Co-Registrant".
- A verified renter with an expired licence read "Verified" on their profile. It says the licence expired.
- An owner, investor, partner or staff agreement opened again within two hours keeps the typed name and the drawn signature.
- A deposit review offered Tickets and Highway tolls among "These are fine" before anybody had checked them (seen on the live
  site). They join the one tap only when the cities are clear and the 407 account was read up to the return day.

"Next oil change due" on the owner application stays required: the owner asked for that.

Migration 7850. Test: `supabase/tests/16_owner_portal.sql`, `supabase/tests/20_gap_close.sql`, `supabase/tests/99_licence_reader.sql`,
`supabase/tests/99_req186_drawn_signatures.sql`, `supabase/tests/99_r35r_deposit_review.sql`, `web/src/features/va/lanes.test.ts`, `web/src/features/portal/identity.test.ts`.

## Guides
`field/start-here`, `owner/notices-profile-and-leaving`, `admin/requests-offers-and-bookings`: where the home address goes, the boxes for missing details, the line on Extend.

## For Staff
- Photo review no longer says a photo is missing when it is there.
- Next up goes in order of time when the work is equally urgent.
- A booking says on every tab when the renter reported the car back.
- Extend says when an extension already waits for payment.
- Deposit reviews: the one tap signs tickets and tolls only after they were checked.

## For Owners
- Your profile has a box for each detail your agreements still need.
- Your next step says when we are the ones who must fill something in.
- A signature you drew stays for two hours when you leave the page and come back.

## For Renters
- Your profile says when your driver's licence has expired.

## For Admin
- Extend and Edit say when an extension already waits for payment, so nobody makes a second one by mistake.
