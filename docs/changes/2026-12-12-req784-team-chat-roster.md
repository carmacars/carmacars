# 2026-12-12: Team chat roster check, both ways (REQ-784, 6634)

REQ-510 (5673) already ends the access of staff who are not in the Team WhatsApp group. REQ-784 asks for the other direction too. Migration 6634 adds `app.staff_team_roster` (door `admin_read staff_team_roster`, Admin only) and Admin > Settings > Staff gets the folded card "Check the Team chat members". The Admin pastes the group's member numbers and sees: numbers in the group with no active staff account (not the two owners, not the CarmaCars number), staff with a phone who are not in the group, staff with no phone on file, and pasted lines with no number. The check removes nothing: WhatsApp has no API to remove a member, so the owner reads the list and removes people himself; staff outside the group lose access by 5673 or End access.

The same branch records the code check of REQ-503, REQ-504, REQ-663, REQ-309 and REQ-312 in docs/owner/requirements.md (all built earlier except the open owner choices noted there) and adds database tests for REQ-504, REQ-663 and REQ-784 to `supabase/tests/99_req786_academy_practice.sql`.

## Guides
`admin/people-and-access` gets step 7 (the roster check). Publishing it to the in-site guides goes through the guides thread's next sync (6267-style generator).

## For admins
- Settings > Staff has "Check the Team chat members": paste the WhatsApp group's numbers to see who is in the group without a staff account, and who has access but is not in the group
