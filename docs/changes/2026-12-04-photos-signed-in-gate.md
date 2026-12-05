# Gallery thumbnails match the photo; signed-in people skip the phone box (REQ-588, REQ-598)

- REQ-588: a photo's sizes (srcset) now come only from files that belong to that photo (`photoSrcSet`, `lib/photo-sizes.ts`:
  the path without extension, then `-<width>`). A stale size left from an earlier image can no longer show another picture
  in a thumbnail or card. Used by the car gallery (big image and thumbnails), car cards and the studio turn. Test: `lib/photo-sizes.test.ts`.
- REQ-598: `phoneGateStatus` passes any signed-in person (a verified mobile is no longer needed). A swipe past the free photos
  keeps that photo in view, greyed, under the phone number box, which has a "Have an account? Sign in" button; closing the box goes back to the last free photo.
- No migration. Not changed: REQ-576 (Gmail filters and trash live in the Google Workspace mailbox, not in this repo), REQ-136/137
  (the bounce work is live: CC-10661 invoice of Dec 2 shows delivery "delivered"; a refusal by an insurer's accept list needs the insurer to allow blindspotcarrental@carmacars.ca).
- REQ-598 (Abbas, Dec 4 12:29): the phone number box stays plain at the bottom (not modal); the Sign in button sits on the greyed photo, not in the box.

## Guides
No guide change: the thread listed no chapter for this record (added by the release owner to pass the gate). The deploy starts the guides workflow, and a guide review of this change stays open.
