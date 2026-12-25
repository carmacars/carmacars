# An inside photo no longer leads a car's page (REQ-144, REQ-001)

Checked on the live Cars page on Dec 24: 13 cars led with a steering wheel, a seat or a hood, although each had good outside photos. The copier that brings a partner's photos calls the first one "front left" without looking, and the site leads with that view. No AI sorts photos any more, so nothing corrected it, and staff had no screen for it.

- The car page in Admin and staff has a new part on the Listing tab, "What each photo shows": the car's own photos in the site's order, each with a list to choose its view. Choosing a view files the photo there and the site's order follows. The photo that had that view moves down. Studio renders are not touched.
- The photos of 22 cars (18 partner cars in full, one photo each on 4 others) were looked at one by one and are filed under what they show. Their page now leads with the side or front view.
- Not fixed by this: two cars whose photos all lie on their side, and one car with inside photos only. They need new photos.

Migration 7602. Test: supabase/tests/99_r48_plates_present.sql (7602 block).

## Guides
`admin/fleet-and-listings`: "Say what each photo shows". `va/fleet`: the same in Listings and covering plates. Academy: no lesson covers the Listing tab.

## For admin
- Open a car, then Listing: "What each photo shows" lets you choose the view of each photo. The side and front views lead the page, never an inside photo.

## For staff
- Fleet and customer service: on a car's Listing tab, choose what each photo shows, and the page puts the outside views first.

## For renters
- Car pages start with a photo of the outside of the car.
