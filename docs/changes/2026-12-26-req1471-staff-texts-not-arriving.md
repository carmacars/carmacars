# REQ-1471: one To do when texts to a staff member stop arriving

Job reminders are texted to the phone on the person's account. When that number is old, the phone company does not deliver them and nobody knew. Three undelivered texts in a row now raise one Admin To do, "phone number needs fixing". It closes by itself when a text arrives or the number is changed. If no text is arriving anywhere, nothing is raised (migration 7884, app.staff_phone_check).

REQ-1459: the pauses between texts to a customer no longer hold a work text to our own staff. A staff number is one of an active staff account that no other renter has (app.staff_number).

## Guides
No guide change: a To do that explains itself; Change my phone number on Profile is as before.

## For admin
- To do: when three texts in a row to a staff member do not arrive, one To do says their number needs fixing and how.
