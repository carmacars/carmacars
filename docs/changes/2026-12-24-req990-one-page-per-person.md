# REQ-990: one page per staff member

web/src/app/admin/staff/[id]/page.tsx: who the person is, and the way to their open tasks, sales and commissions, scorecard, academy and agreements. It opens from the name in Staff and roles, on a booking (Sales credit), on a task (Assigned) and on a receipt (Paid by). Staff tasks takes `?person=`. Manage opens their row in Staff and roles, where every change is made as before.

## Guides
`admin/people-and-access`: the new task "One page per person" (published by migration 7598).

## For Admin
- Press a staff member's name in Staff and roles, or on a booking, task or receipt, to open their own page with every record of theirs.
