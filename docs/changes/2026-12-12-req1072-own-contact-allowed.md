# 2026-12-12: our own number and carmacars.ca emails may be sent (REQ-1072)

The server already let staff send the main line and carmacars.ca addresses (app.contact_leaks, REQ-613) and blocked every other number and email. The academy practice runs and the app's copy of the rule blocked ANY number or email, including ours. They now use one shared filter (web/src/features/contact-guard/contact-leaks.ts, read by the app through src/shared.ts) with the same rule as the server. Extensions (1 to 4 digits, any format) are never numbers. The hint under the lead email box now says only our own number and carmacars.ca addresses may go in.

## Tests
web/src/features/academy/practice/practice.test.ts (contact guard), supabase/tests/99_req556_manager_invite_door.sql (REQ-1072 block).

## Guides
No guide change: the screens and buttons are the same; only a hint line and the practice check changed.

## For staff
- You can send our main number (289-312-5991) with an extension, and carmacars.ca email addresses, in chats, texts and emails. Any other phone number or email is still refused.
