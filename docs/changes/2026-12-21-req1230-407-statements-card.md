# REQ-1230, REQ-1231, REQ-1232: Finance downloads the 407 statements, checks tickets and pays them (Dec 21)

The Finance agent's browser now starts on the server. It signs in to 407, downloads every new statement and reads it in. A statement read again attaches its copy to the trips already logged, so the hourly run charges those renters. It looks up every plate at each ticket place on the sweep. It pays the pay To dos with the company card and records the payment, and the To do closes by itself. A parking or traffic ticket that still matches no booking an hour after it was logged goes to dispute.

## Guides
Admin: Tolls and tickets. Finance: Dispute or pay, then charge.

## For admins
- The 407 statements are downloaded and read by the Finance agent; nobody uploads them.
- Pay a ticket To dos are paid by the Finance agent with the company card and close by themselves.
- A ticket with no booking goes to dispute after an hour.

## For staff
- Finance: the agent downloads the 407 statements and pays the tickets; you never pay a notice yourself.
