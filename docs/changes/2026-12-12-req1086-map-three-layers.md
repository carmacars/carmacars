# 2026-12-12: Live map shows everyone in a booking, on the website and every lead, in three looks (REQ-1086)

The Live map already drew all three groups (`pins` of `app.live_map`: on rent and booked, requests and forms, people on the site now).
This change makes them readable at a glance and puts rented cars where they really are.

- A person on rent is placed at the tracker position of the car they rent (`toView` in `features/live-map/model.ts`), else at the
  visit position or their home city, as before. The pin card says "The rented car's tracker, live".
- Three marker looks, in the WebGL map (`engine.ts`) and the Canvas fallback (`canvas.ts`): in a booking = larger dot with a white ring,
  lead = hollow ring, on the website now = small filled dot. Past renters keep the grey dot.
- Legend and filter chips are named "In a booking", "Leads", "On the website now" and "Past renters"; each chip hides or shows its layer.
- Tapping a pin still opens the booking, visitor or lead card. The app's Live map is the same screen. Staff-only, nothing public.
- Audit of earlier map REQs against the live release is in the thread report (REQ-062/406/407/408/442/493/676/677/719 are in release/train4y).

- Migration 6673: the map kept only the newest 500 pins, and 386,067 anonymous game plays (30 days) filled them, so 474 pins had no place and the map looked empty. No 500 cap now (safety ceiling 5000; bookings, requests, forms, site visitors, then games). Game plays and unfinished forms (phone boxes) count for 24 hours, requests, sent forms and bookings while active, site visitors while live. A person's place is their latest visit position however old, so a renter on rent with no tracker sits where they were last on the site; the home city is the last fallback.

Test: `web/src/features/live-map/tracker-pin.test.ts`; supabase/tests/99_person_roles.sql reads the same function.

## Guides
No guide change: same screen, same buttons; only marker looks, legend names and the position of a car on rent changed.

## For admin
- The Live map shows who is in a booking, who is on the website and every active lead in three looks, and a rented car's person sits on the car's tracker
## For sales
- The Visitors map marks bookings, leads and website visitors in three looks you can switch on and off
