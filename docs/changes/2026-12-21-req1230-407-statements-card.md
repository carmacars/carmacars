# REQ-1230, REQ-1231, REQ-1232: Finance downloads the 407 statements, checks tickets and disputes those with no booking (Dec 21)

The Finance agent's browser now starts on the server. It signs in to 407, downloads every new statement and reads it in. A statement read again attaches its copy to the trips already logged, so the hourly run charges those renters. It looks up every plate at each ticket place on the sweep. A parking or traffic ticket that still matches no booking an hour after it was logged goes to dispute. Paying stays with a person for now; a recorded payment closes its pay To do by itself.

## Guides
Admin: Tolls and tickets. Finance: Dispute or pay, then charge.

## For admins
- The 407 statements are downloaded and read by the Finance agent; nobody uploads them.
- A ticket with no booking goes to dispute after an hour.
- A Pay a ticket To do closes by itself once every notice of it is recorded as paid.

## For staff
- Finance: the agent downloads the 407 statements and checks the ticket places; you never pay a notice yourself.
