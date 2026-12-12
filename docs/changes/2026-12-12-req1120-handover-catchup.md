# Handover photo catch-up on one screen (REQ-1120)

Migration `6730_req1120_handover_catchup.sql`. Asked by the owner on Dec 12 (his catch-up page: camera roll in, sessions out, each filed under its booking).

Upload many photos (6415) and Add old photos (5185) are one screen now: Add old photos, tab A pile of photos. The old Upload many photos addresses (`/admin/handovers/bulk`, `/staff/handovers/bulk`, `/staff/field/photos`) open it.

## What changed

- **Sessions.** Photos taken close together are one session (Program settings, old_photos_group_minutes); a GPS jump of more than 1 km between two photos starts a new one. A photo with no camera time uses the file's date and the session is marked file date.
- **Matching (6730, app.old_photo_suggest).** The session's middle time is matched. A check-in matches 12 h before the pickup to 48 h after it, a confirmed booking whose check-in was never recorded too. A check-out matches 48 h either side of the return, or, for a car still out past its return, up to now plus 1 h at half the cost. The plate read narrows it to that car.
- **Check.** A session shows Check when another booking is within 2 h (4 h on another plate), the time came from the file date, or the match is more than 18 h off. It is added only after the person ticks "I checked" or picks another booking.
- **Flags.** Each match shows: check-in not recorded, due back N days ago, other open bookings on the car, insurance replacement, the deposit (held, collected, failed, not taken, waived) and readings missing.
- **Readings.** The odometer and fuel are typed, or read from the session's last 3 photos (the dashboard read, Workers AI vision, purpose dash_read). A typed value wins; a reading already on the report is never overwritten (app.catchup_report_set).
- **Who did it.** Admin, Fleet and customer service pick the field person who did the handover (the report's performed_by); field staff are tagged themselves. Tagged to me lists the tagged check-ins and check-outs still missing photos or readings.
- **Recording.** A session whose check-in or check-out was never recorded is recorded first at the session's time (handover_record_now, the same checks as the booking page). A refusal offers Override and record (Admin) or Ask an Admin to override (staff), handover_override.
- **Add all.** Admin, Fleet and customer service add every clear session at once after a preview and Confirm.

## For Admin
- Add old photos, A pile of photos: sessions with their booking, flags and a Check mark when unsure
- Read the odometer and fuel from the photos, pick who did the handover, Add all with a preview
- A check-in or check-out never recorded is recorded from the photos; Override and record when a check stops it

## For Fleet
- Add old photos, A pile of photos: Add all, Who did it, readings from the photos, Override asked of an Admin

## For Customer service
- Add old photos, A pile of photos: the same catch-up screen as Fleet

## For Sales
- Upload many photos opens the same catch-up screen (Sales may now add old photos)

## For Field
- Upload many photos from the camera roll opens the catch-up screen: Check mark, readings from the photos, Tagged to me

## Phone app

- The app's Upload many photos screen is the same catch-up on the same doors (apps/carmacars-native/src/ui/clients/fleet/Bulk.tsx); the dashboard read goes through the fleet.catchup_dash fn.

## Tests

- DB: `supabase/tests/99_fleet_on_behalf_handover.sql` (6730 block): matching, Check, flags, tagging rules, readings never overwritten, Tagged to me.
- Unit: `web/src/features/handover/reading.test.ts` (sessions split by GPS, middle time, file date, GPS from EXIF, flags, Add all).

## Guides

- `field/upload-many-photos`, `va/upload-many-photos`, `admin/upload-many-photos`: rewritten for the one screen.
