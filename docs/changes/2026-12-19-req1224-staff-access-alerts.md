# REQ-1224: a staff member still held after the townhall unlock; field staff not told of jobs (Dec 19)

A staff member was reported still locked out after the townhall locks were lifted (7260). The live database showed the
lock was gone, but Bookings still sent them to an academy lesson they had passed weeks earlier: a stuck-page hold was
skipped only when the pass was at most 14 days older than the hold. The same check found at least 10 active staff, 4 or
more of them field staff, suspended for inactivity, and every staff notice to a suspended person was muted, new field jobs
included. So field staff were not told of their jobs.

Migration 7305:
- A lesson the person has passed is never required again; open holds for passed lessons close now.
- Job alerts (a field job assigned or changed, the day's jobs, work assigned) reach a person even while suspended.
- A field job started or finished, or a shift clocked, counts as activity for the inactivity rule (portal and phone app
  use already did).
- Once: every active staff member suspended for inactivity is unlocked and gets the "access restored" email.

## Guides
No guide change: no screen changes, and the guides do not describe the hold window or muted notices.

## For staff
- If you were suspended for inactivity, your access is back. Job alerts now always reach you
- A lesson you already passed no longer stops you on a page
## For admins
- Staff suspended for inactivity are unlocked; field jobs and shifts now count as activity
