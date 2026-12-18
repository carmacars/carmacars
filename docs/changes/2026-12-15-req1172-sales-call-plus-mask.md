# REQ-1172: Sales could not call or text "+1" numbers (Dec 15)

What staff saw: Call on a booking request (Overview, "The request as sent") opened the phone sheet with "Open the record
again and press Call or Text there". No call started.

Cause: renter and lead numbers are stored as +16475550134. The Sales mask (app.mask_phone_text, 0970) finds a number with
a regex whose first group is the character before it. PostgreSQL gives the longest first group, so it took the "+" as that
character and masked only "16475550134". The screen showed "+(647) •••-••34". The buttons send what was shown, and
app.phone_unmask_for compares it with "(647) •••-••34", so every lookup missed. Proof:
`select regexp_matches('+16475550134', <0970 regex>, 'g')` returns `{+,16475550134,1}`.

Scope: every Sales Call and Text button (web and app) on a number stored with "+": bookings, requests, renters, leads, alerts.

Fix (migration 7216): the "+" is masked with the number; phone_unmask_for drops a leading "+" or "+1" before the bracket,
so pages already open work without a reload. Test: supabase/tests/99_sales_call_by_record.sql (REQ-1172 block).

Still open under REQ-1172: the Call check button (mic, token, test call) from the build notes.

## Guides
No guide change: the Call and Text buttons look and work as the guides already say; only the hidden number text changed.

## For staff
- Salespeople can call and text customers again from bookings, requests, leads and alerts
