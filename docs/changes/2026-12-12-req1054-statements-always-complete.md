# Owner statements complete by themselves, and the owner ledger repair (REQ-1054, REQ-1055; migrations 6605, 6606)

The owner (Dec 12): "make sure that it is automatically done, where every single statement includes the last month's
unpaid balance if it hasn't been paid out, and it includes the insurance if the insurance was never paid to us".

- 6605: a car that starts renting before its approval gets its fee terms from its schedule, so its Insurance Fee is billed.
  After every build, unpaid invoices are taken from what is left of the payout (a payout brought forward included); what
  is left is a "Still owed" line and the "Still owed on invoices" total, taken from the next statement. Every draft is
  rebuilt every 10 minutes by `app.job_statements_refresh` (a build that changes nothing is rolled back), so the Rebuild
  button is no longer needed.
- 6606: the six one-day leftover November invoices stay voided without giving back the prepaid month; [person 56]'s Yukon
  December is billed in full; the $1,400 cash the co-owner kept for CC-10004 comes off his balance (new deduction kind
  owner_kept_cash).

## Guides
`admin/owner-money` (step: Owner statements): drafts update every 10 minutes, the Still owed line. admin.py and content JSON edited to match (export.py needs the screens folder).

## For admins
- Draft owner statements now update by themselves every 10 minutes; Rebuild is only needed if you want it at once.
- A statement now shows unpaid owner invoices it could not cover as "Still owed on invoices".

## For owners
- Your statement now shows any unpaid invoice it could not cover as "Still owed", taken from your next statement.
