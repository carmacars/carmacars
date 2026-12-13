# Staff portal, part B: verified owner requests and the gaps closed (Dec 13)

Migrations 7030, 7031, 7032. Each of the 40 items was checked against the live code (release/train4z5).

- REQ-556: a suspended or ended staff member now reads why, as the Admin does: on No access, on My pay and on the restore page, and in the suspension email. Before, the restore page said every suspension was for inactivity, also a townhall one, and an account an Admin ended showed only "No access" (7030, `server_staff_access_reason`).
- REQ-563: the caller pop-up, with the call helper, opens on Quo calls. Since 6598 a staff member saw only calls marked as theirs on the site; a call taken or placed in the Quo app carries only the Quo user, so it never opened for staff, and a call placed in the Quo app was not listed at all. A call is now the person's when their Quo user (Settings > Staff) took or placed it (7031).
- REQ-568: after the renter accepts the offer, the booking's Next step ends with "The job is not done until the payment is collected."
- REQ-662: a licence let go for one booking now reads "Let go for this booking (staff or an Admin)": since 5720 staff can do it, and the old words said only an Admin could.
- REQ-987: the field job screen shows the renter's emergency contact at the pickup or return (7032). The booking pages had it; the check-in screen did not.
- REQ-1078: every Admin and staff form that picks from the whole fleet (log damage, new incident, expenses, tracker, Turo trip, maintenance, partner car rules) has the shared car search and the "whose car" filter, on the website and in the app. These were plain lists.
- REQ-897: the dead menu buttons were the menu closing before the tap reached the item (Safari) and a slow page that made a tap look dead; both fixed on Dec 12 (REQ-984, AccountMenu.tsx). Recorded as done.
- Test: supabase/tests/99_req556_manager_invite_door.sql (7030, 7032), supabase/tests/99_r48_site_calls.sql (7031), web/src/features/admin/next-step.test.ts (REQ-568), web/src/features/partner/supply.test.ts (every whole-fleet form field is a car field).

## Guides

No guide change: no guide step names the restore page text, the field job's renter lines, the Next step wording or the car lists of these forms.

## For staff
- If your access is suspended or ended, the page and the email now say why.
- The caller pop-up and the call helper now open on calls you take or make in the Quo app.
- A field job for a pickup or return shows the renter's emergency contact.
- Forms that ask for a car have a search box and a "whose car" filter.

## For admins
- Forms that pick a car from the whole fleet (damage, incidents, expenses, trackers, maintenance) have the car search and the owner or partner filter.
- A staff member you suspend or end now sees the reason you gave.
