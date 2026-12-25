# Hide a car photo, or move it to the right car (REQ-1388, 7749)

- On a car's Listing tab, under "What each photo shows", an Admin has **Hide from the site** (and **Show on the site**) and **Move to another car** on each photo, on the site and in the app. A hidden photo is kept but is on no public page, card, sitemap, feed or new post, whatever job runs later, and no studio view is made from it.
- A moved photo takes its view on the new car, or goes with the extra photos when that view has a photo. An edited outside photo is made again for its new car first.
- The Admin connector has `photo_hide` and `photo_move`, each a preview and then a confirm.
- The connector's photo links (`photo_standard` with a car) work for partner cars.

Migration 7749. Test: supabase/tests/99_r48_plates_present.sql (7749 block).

## Guides
`admin/fleet-and-listings`: "Say what each photo shows". Academy: no lesson covers the Listing tab.

## For admins
- Open a car, then Listing: hide a photo from the site without deleting it, or move it to the car it belongs to.
- The Gemini studio opened from a car now shows only that car's views, and More views reaches the ones past the first 80.
