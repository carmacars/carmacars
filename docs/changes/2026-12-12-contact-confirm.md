# One confirmation text and email to everyone who leaves a contact (REQ-1104)

Migration 6699. Whoever types a mobile number or an email address into the site or the app (the phone number box, the chat, the contact form, the discount game, a booking request, the owner form, the car search, finance and service forms) gets one short CarmaCars text and/or email about what they asked for or were viewing. The text says Reply STOP; the email has a Stop these emails link.

- The hook is the database, so the website and the app (same server) both send: a trigger on contact_captures (every typed contact) and one on leads (the forms the first touch of REQ-691 does not cover).
- Once a person a day across every form: contact_confirmations holds one row a channel, contact and day. The first-touch text and email of REQ-691 and the booking request text now take the same slot.
- Never sent to a number that texted STOP, an address that unsubscribed, bounced or complained, staff, owners and test accounts, the sign-up form and the owner application (each sends its own email), or a number outside Canada and the US. No phone number or address inside the text (REQ-613).
- New email contact_confirm (emails/src/emails/contact_confirm.mjs, catalogue row in 6699). Program setting contact_confirm_enabled turns it all off.
- There is no public quiz on the site today, so nothing to hook there; a form that saves through contact capture is covered automatically.
- Test: supabase/tests/99_phone_gate.sql section 6.

## For renters
- When you leave your number or email on the site, you get one short text and email from CarmaCars, at most once a day. Reply STOP or use the Stop link to stop them.

## For Admin
- Admin can see the day registry in contact_confirmations and switch the confirmations off in Program settings (contact_confirm_enabled).

## Guides

No guide change: the confirmation is automatic and is not a step a guide describes.
