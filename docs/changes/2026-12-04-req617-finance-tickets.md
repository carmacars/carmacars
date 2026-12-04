# Finance tickets and 407 tolls, reimbursement tags, the capture re-check (REQ-617, REQ-299, REQ-651)

Owner, Nov 8 and Dec 1 (REQ-617): "make it extremely easy for the finance staff to find tickets owed from every single city
or jurisdiction using buttons for each jurisdiction's ticket checker website, and having our RIN easily visible and
copyable ... if a ticket or 407 statement doesn't line up with any booking, then it has to be flagged to admin urgently."
Owner, Dec 1 (REQ-299): "finance staff also have to be able to identify if a reimbursement expense is for an owner statement
or one of our own expenses. And it should align to a car as well". Owner, Nov 13 (REQ-651): "Cc-10468 said she paid but
the website says it failed".

## What was already there

Release 35 (migration 1010) built the two-step deposit review (Fleet, then Finance, eight items), the Monday, Wednesday
and Friday sweep, the ticket places and the countdowns; release 47 the deposit chip; r50 hotfix 2 (5140, 5147) the 407
reader and matching. This change fills the gaps against REQ-617's Done when.

## Changes

- 5560: nine ticket places opened the city's home page; each now opens its pay or lookup page (Ajax keeps its home page:
  no pay page was found). New places: Toronto cameras, Milton, Newmarket. An Admin's own link is kept. The 407 link opens
  the 407 ETR account sign-in, where statements download.
- 5560: Deposit reviews (the sweep) and each booking's review show **Next check** (app.drr_next_sweep), the company RIN
  (Program settings, company_rin) with **Copy RIN**, **Open the 407 ETR account**, **Upload a statement or screenshot**
  and a button per place.
- Read a notice: **Take a screenshot** (the browser's screen capture of another tab) and paste (Ctrl+V or Cmd+V).
- 5560: a toll or ticket that matches no booking, staff move or owner use raises an urgent Admin To do at once
  (toll_no_booking; urgent To dos email the Admin at once, 5051). Matching the notice closes it.
- Toll page: **Charge the renter** says the charge is taken from the deposit first when the deposit is settled.
- 5561: approving a reimbursement needs **Our own expense** or **Owner statement**; an owner statement expense needs a car
  with an owner (the plate can be typed). The tag and plate show on Field spending.
- capture-check.ts: when Stripe cannot be read after a failed capture call, it is read again four times with waits
  before anything is recorded as failed.

## Guides

- `va/finance`
- `admin/tolls-and-tickets`

## Tests

- supabase/tests/99_req617_ticket_407.sql
- supabase/tests/99_r50_field_reimbursements.sql (5561 section)
- web/src/server/portal/capture-check.test.ts
