# Staff bug reports BR-7, 442, 444, 445, 453, 454, 457, 460 (Dec 4)

REQ-716 (second half), REQ-717, REQ-718, REQ-719, REQ-201 (winter tire and the other fee boxes), REQ-542. No migration.
The REQ text is on docs-reqs-dec4; the deploy thread sets the statuses when it merges that branch.

## Causes
- BR-442, 444, 445 (Visitors empty): `/api/staff/live-map` answers 503 only when all three layers fail, which is a database
  that is busy (read live on Dec 4: 8 s, then 503; the same minute the public pages logged "the database is busy").
  The pool is the server busy thread's lane (REQ-561, 39201742). Here: a reader keeps the last good map for 5 minutes
  (`features/live-map/stale.ts`, used by `server/admin/live-map.ts`), so a busy minute shows the last map and not nothing.
- BR-454, 457 (All leads flips to Mine): `RememberFilters` remembered `mine` and the lead `type` (the `kept` parameters,
  which come from links) and put them back whenever the list opened with a bare address, which is what the All leads tab and
  every reload after an error use. Now only the chips, sort and dates are remembered (`list-filters/RememberFilters.tsx`).
- BR-453 (search an owner, press the result, crash, signed out): the site search listed a renter or car record for a Sales
  person, and the staff page for it is not open to Sales (STAFF_ONLY renters and vehicle), so the click ended on a 404 page
  outside the portal. The route now leaves out every row the person's functions cannot open (`features/search/openable.ts`).
  The "logged out" part: when Supabase Auth could not answer, `currentUser` returned nobody and the page sent them to sign-in.
  It now throws, so the portal shows Try again and keeps the session (`lib/auth/transient.ts`).
- BR-460 (lead profile blank page): `SalesLeadPage` turned every failed read into `notFound()`. A busy database
  (E-... "system was busy") is now an error with Try again; only a missing lead is a 404 (`features/sales-leads/busy.ts`).
  The report had no server error in its window; the blank main area with the sidebar drawn is that 404 streaming inside the
  portal while the stylesheet failed to load, which is the busy database again. Not proven without production logs.
- BR-7 (winter tire): the fee has been editable per rental since 5142 (REQ-026). Typing into the Blind Spot agreement
  existed (0544) but had no fee boxes. Added: rate a day and amount of underage, CDW, VLF, winter tires, LDW, T&LDW, PAP/PEC.
  A typed box is drawn on the form only; the booking's own charge changes under Edit fees.

## Not fixed here
- Twilio 31005 and 1006 call drops (BR-441, 445, 446, 460): not shown to come from this code.
- BR-447 (502 page): not traced.
- React 418 on `/admin`: hydration, open under REQ-542.
- Root cause of the busy database includes crawler load on `/t/...` pages ("Database call fleet gave up"): to the server busy lane.

## Tests
`search.test.ts` (openable rows), `sales-leads/model.test.ts` (busy), `auth/transient.test.ts`, `live-map/stale.test.ts`,
`blindspot/fill.test.ts` (winter tire boxes). Each fails without its change.

## Guides
No guide change: the thread listed no chapter for this record (added by the release owner to pass the gate). The deploy starts the guides workflow, and a guide review of this change stays open.
