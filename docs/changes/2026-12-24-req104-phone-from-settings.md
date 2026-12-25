# REQ-104: the phone number comes from Site settings everywhere

The last copies of the number in the code are gone: the error page (it reads the page's own tag, else the number this browser saw last, else shows the email alone), the check of what staff may send (web/src/features/contact-guard/contact-leaks.ts, the app too) and the field and renter guides, which say {{support_phone}} and are filled when shown (web/src/server/guides.ts; the text is published by migration 7603). scripts/check-text.sh fails when the number is written in the code, the apps or the guides again.

## Guides
`field/report-rentals-referrals-and-profile` and `renter/during-your-trip`: the phone number is filled from Site settings (published by migration 7603).

## For staff
- No change for staff.
