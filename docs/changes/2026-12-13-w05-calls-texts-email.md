# Calls, texts and email, part A: verified owner requests and the gaps closed (Dec 13)

SCHEMA_MARKER 7042 (migrations 7040, 7041, 7042).

- REQ-016: a new request tells every Admin at once again: a bell notice and a "Needs you now" email (7040). Since 6674 only customer service, fleet and finance were told. Sales still hear after 15 minutes when nobody has claimed it. The Admin switch is the alert rule "New request to book".
- REQ-215: each intent signal of a lead or renter (budget, car class, length, dates, delivery, coverage) says where it came from: a call, a text, an email, the site chat, a note, a booking request, the AI reading or the cars viewed on the site (7041). With no class said anywhere, the class of the cars the person looked at most on the site is used.
- REQ-523: the Admin connector can answer a text: send_text sends one text from the company number through Quo, after a preview, with the same checks as the phone inbox and the contact guard (7042). Admins only; in the audit log.
- REQ-466: the Program settings help for the email kinds no longer says "of 100".
- REQ-104: the caller ID hint of the call check no longer names the number.
- Test: supabase/tests/99_req556_manager_invite_door.sql (7040 block); supabase/tests/99_req805_person_reads.sql (7041 block); supabase/tests/99_r34o_book_now_connector.sql (7042 block); web/src/features/sales-leads/model.test.ts (intent chips); web/src/features/api-access/tools.test.ts (send_text).

## Guides

No guide change: the guides do not name the intent chips' wording or the connector's tools.

## For admins
- Every new request reaches you at once again: a notice in the bell and an email.
- On a lead and a renter, each intent chip says where it came from, for example "SUV · from a call".
