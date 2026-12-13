# 2026-12-12: an unanswered text becomes a lead (REQ-1062, 6630)

Only missed calls became Sales leads; a text from a past renter with no live booking showed only in Unanswered. After 15 minutes with no staff answer it now becomes a lead (source "Text nobody answered"), unless it is a code, a machine sender or an opted-out number.

## Guides
No guide change: no screen, button or path changes; the lead appears in the existing Leads list.

## 6649 fix
The first run made 8 leads and most were not prospects. A text now becomes a lead only when it is a cold question: not from a number tied to a booking live or ended in the last 21 days, an owner, a partner or staff, not in a conversation staff already had in the 14 days before, and not a short acknowledgement.

## For staff
- A text nobody answers in 15 minutes becomes a Sales lead (source: Text nobody answered).
