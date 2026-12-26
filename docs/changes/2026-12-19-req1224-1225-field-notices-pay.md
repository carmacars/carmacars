# REQ-1224, REQ-1225 and a REQ-1217 follow-up: field staff hear of every job, staff are paid from what the wallet holds, agent hand-backs stop doubling To dos (Dec 19)

REQ-1224 (owner Dec 19: field staff have not been getting notified of tasks). Found: shifts are planned by hand (REQ-483)
and no week was planned, so the hourly routing left 31 open jobs with nobody, and a field person is told of a job only when
it is given to them. Migration 7305: after the routing, an open job still with nobody that starts within 48 hours goes to
the least busy field person who may work (signed, past onboarding, not held by the academy), without a shift; they get the
job notice at once. No shift is made or offered. Only field staff who finished onboarding can be given work: on Dec 19
that is one person; the others have not signed their staff agreement.

REQ-1225 (owner Dec 19: staff still haven't been paid). Found: the wallet guard (REQ-1125) sent nothing at all while the
approved payouts (about $13,800 with the owners) were more than the CAD wallet ($5,150). Migration 7306 and the payouts job:
the payouts that fit go, staff first, then the oldest approved; the rest wait for a top-up, and the Admin To do names both.

REQ-1217 follow-up (migration 7309): an agent's hand-back of a To do adds its note to that To do instead of opening a
second one, and the sweep item names the To do id. Migration 7320 cancels the copies made before (about 160 on Dec 19),
keeping each note on its open To do.

Tests: supabase/tests/99_r35t_field_assign_gate.sql (section 8), supabase/tests/99_airwallex_payouts.sql (REQ-1225),
supabase/tests/99_req556_manager_invite_door.sql (7309).

## Guides
- `admin/fleet-and-listings` (a job with no shift near goes to a field person)

## For field
- A job starting within two days that has nobody on it now comes to you directly, with a notice. Open it and acknowledge it.

## For admins
- When the Airwallex wallet is short, staff payouts and the oldest approved payouts that fit now go out; the rest wait for a top-up.
- An agent that hands back a To do now writes its note on that To do instead of opening a new one.
