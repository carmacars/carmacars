# REQ-823: every animation the owner sent, checked on the live site (Dec 6)

The owner: "Most of the animation stuff we've discussed isn't even on the website." Each ask (REQs and queue doc) was
checked on carmacars.ca at 375 and 1440 wide on Dec 6.

## What was wrong

- No car card on the live site had more than one photo. The card's photo count is the listing row's `rendered` (3701).
  5064's fallback (a car with no live studio render, which is every car today) returns the row without it, so
  `CarCard.tsx` drew 1 photo with no dots. The hover photo scroll (REQ-420), the phone swipe (REQ-317) and the dots never
  started. Example: the BMW 4 Series page has 5 photos; its card had 1.
- No car has a studio matte yet (the cutout pipeline, REQ-768), so the drive-off (REQ-003) never played on any card.

## Fix

- Migration 6145 wraps `app.photo_row_cover`: a row without `rendered` gets the number of real photos in the car's public
  gallery (the same list the card loads its slides from). Sample and placeholder covers count 0. The listing cache and the
  landing snapshots are refreshed. Test: `supabase/tests/99_req823_card_photo_count.sql`.
- A real car with no matte still drives off: `CarCard.tsx` marks it `data-drive-photo` (left or right from the cover's
  shot) and `card-photos.ts` builds the same drive-off layers from the whole cover photo, without the mask, over the quiet
  surface. The car's own cutout drive-off takes over when its matte exists. Reduced motion and the pause control: no layer.
- Checked on a harness with the real `card-photos.ts` and `car-card.css`: at 1440 the pointer picks photos 1 to 4 and a
  click drives off then opens the car page; at 375 the swipe moves through 4 photos with the dots and a tap drives off;
  with reduced motion no drive-off layer is made.

## Status of every ask

| Ask | Where | Status |
| --- | --- | --- |
| Hover scrolls a card's photos (REQ-420, 317) | every car card, computer | fixed (6145) |
| Swipe through a card's photos (REQ-317) | every car card, phone | fixed (6145) |
| Drive-off on click (REQ-003, 317) | every car card | fixed: photo drive-off until cutouts exist |
| Logo drawn in the home hero | home | live, once a session (timing: thread "Fix black screen before homepage logo animation") |
| Button presses, success tick, error nudge (REQ-317, r50) | site and portals | live |
| Button reel: spotlight, magnetic, 3D press, progress (REQ-788) | buttons, computer | in train 3 |
| Toggle reel: elastic switch (REQ-788) | every on/off control | in train 3 |
| Request sent, confirmed, signed, offer moments (REQ-519) | booking pages, renter portal | live in code |
| Receipt print on payment, route on trip done, vault on deposit back (queue 241) | pay page, renter portal | live in code |
| App launch screen (queue 242) | installed app | live in code |
| Keyboard Next and Done, pay button in thumb zone (queue 243, 235) | every form, pay pages | live in code |
| Booking celebration on the visitor map (REQ-493) | Admin live map | live in code |
| Visitor map look and globe (REQ-676, queue 239) | Admin, portals | owned by the visitor map work |
| SEO page visuals | SEO pages | owned by thread "Redesign SEO pages as visual data layouts" |

## Guides

No guide change: the cards behave as the renter guide already describes (photos, swipe, drive-off).
