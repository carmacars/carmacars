# Six leftover queue items (Dec 4 2026)

Branch claude/project-thread-3slhnr, from r50-hotfix2. Migration 5920 (block 5920 to 5929). Gap check: /mnt/project-files/gap-list.md.

| REQ | What was missing | What is now there | Test |
|---|---|---|---|
| REQ-011 | A photo that failed to load hid the image and left an empty box with no picture. | One car outline (web/src/lib/car-placeholder.ts) used by CarPhoto (no photo on file) and by the page-wide fallback in components/Effects.tsx (file fails to load). | web/src/lib/car-placeholder.test.ts |
| REQ-190 | No Today board with the payment and the pickup as two open steps. | 5920: app.today_board and public.server_today_board. Card "Booked: open steps" on /staff/today and /admin (features/handover/TodayBoard.tsx). A confirmed booking blocks the calendar (default) and stays on the board until both steps are recorded. | supabase/tests/99_six_leftovers.sql, web/src/features/handover/board.test.ts |
| REQ-294 | The payment box was replaced by the details form (or an account message) when something was missing. | payBoxPlan: the box always shows; missing details, a receipt email or an unconfirmed account are notices above it. Handover checks with an Admin override and a reason already existed (0770). | sign-pay.test.ts; 99_six_leftovers.sql (identity override with reason); web/tests/e2e/req294-pay-box.spec.ts (passes on desktop-1440 and phone-375) |
| REQ-360 | Only the page stopped an unfinished renter; the server action did not. | signAgreement refuses while a required blank of the agreement the renter fills is open (address, date of birth, mobile, licence number, issuer, expiry, insurer, policy, policy expiry, card issuer, last four). The form saves to the renter's account (0195). | renter-details.test.ts (one test per field) |
| REQ-514 | Gap list said no 1 to 60 day test. | Already built: 1200 (longer never cheaper), 1110 (renter edits name and date of birth), 1203 (what we still need). No code change. | 99_r35h_longer_never_cheaper.sql (300 lengths), 99_r35x_ux_renter_profile.sql, 99_r35h_still_needed.sql: all pass |
| REQ-515 | Gap list said late check-in not found. | Already built: 0844 (self check-in before, at and after pickup; photos join the pickup report) and the page. No code change. | 99_six_leftovers.sql (renter checks in on a booking already on rent, photos and readings join the report) |

Design note (REQ-360): the signing guard is in the server action, not in public.renter_sign_agreement, because many database tests sign agreements for fixture renters that have no address. A database guard needs those fixtures changed first.

## Dec 4 evening follow-up (owner: "allow signing without all of the info, like overrides, by staff and admin")

Migration 5921: the Agreement card override of 0154 (reason required, on the booking history) now works for Admin and the staff who check cars out, not only Admin. An override covers the renter blanks open when it was made; public.renter_sign_stop lists what still stops the renter, and signAgreement and the Sign and pay page use it. Test: 99_six_leftovers.sql (REQ-360 section).

Car picture (owner question): the booking pages already show the car's sample photo when it has no real photo (my_trip_photos, 0152), then the licensed stock photo of the model. The car outline shows only when neither exists. A photo file that fails to load now shows the site's own sample photo (one static file, labelled "Sample photo"), then the outline if that fails too.

## Guides
No guide change: the thread listed no chapter for this record (added by the release owner to pass the gate). The deploy starts the guides workflow, and a guide review of this change stays open.
