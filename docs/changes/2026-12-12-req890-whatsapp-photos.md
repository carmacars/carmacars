# REQ-890: staff send photos, bug reports and receipts to the CarmaCars WhatsApp number (Dec 12, migration 6579)

Abbas Dec 7: "Staff should be able to send check-in and check-out photos and any other bugs and stuff to the Karma Cars WhatsApp directly ... But they have to obviously input the details for it." Dec 12: build it on the server's linked-device relay (REQ-1042), do not move the number to the Cloud API (that would unlink the Business app, web.whatsapp.com and the relay).

## What it does
- infra/vps/wa-relay/relay.mjs now also listens, but only to one-to-one chats, and looks at a message only if it carries a photo or its text starts with `bug` or `receipt` or names a booking (`CC-12345`). Groups, broadcasts, status posts and all other chat are dropped unread. Nothing is stored on the server's poster.
- The sender's number is checked first (`public.server_wa_sender`, 6579, on top of `app.receipt_sender`: an active staff member whose phone on file matches). A stranger gets no answer and nothing is downloaded or kept.
- Photos sent together (within 6 seconds) are one burst and get one answer. A caption sent first ("CC-12345 in") covers photos sent in the next 3 minutes.
- /api/whatsapp-relay/inbound (bearer token derived from LINK_SIGNING_KEY like the Turo token, `waRelayToken`) runs `handleWaIntake` (web/src/server/whatsapp-intake.ts) as that person, through the same doors as the screens, so their own rights apply:
  - photos + `CC-12345 in` (check-in = pickup) or `CC-12345 out` (check-out = return): `attachOldPhoto` (shared with /api/old-photos): past check-ins and check-outs of the last 60 days, marked added later, Admin, Fleet, customer service and field staff only. A photo sent twice is attached once (its key comes from the WhatsApp message id).
  - `bug <what happened, at least 30 letters>` (+ up to 6 photos): `storeBugReport` (shared with /api/bug-report), severity Annoying, shown as sent by WhatsApp.
  - photos + a fleet number (`CC 4219`, 3 or 4 digits; booking numbers have 5 or more): the car's gallery, by the same path as an Admin's Add photos (`addListingPhoto`, shared with /api/listing/upload): the car's open listing, each photo sorted by the vision model, submitted when the set is complete. The sender needs the right to list that car (the database decides).
  - photos + `receipt`: `takeReceiptPhotos` (REQ-977), waits under Expenses > Receipts sent in.
  - anything else with a photo: one line explaining the three forms.
- Actions that need a second sign-in step are refused (no session level), and the answer says why.

## Owner step
Same one-time link as REQ-1042 (workflow wa-relay, action pair). Staff need their phone number saved on their profile in the same format they use on WhatsApp (the last 10 digits are compared).

## Limits
- Only messages that arrive after the poster is linked are seen. Photos sent earlier (for example Dec 6) are not read back: the sender sends them again.
- Live check-in and check-out (recording a handover) stay on the screens: this adds photos to past ones. A booking with no pickup or return yet is refused with the database's own words.
- The academy lesson for this is not updated yet (its migration and seed are separate): open.
- The poster cannot be tested here without the real number; the database function has a test, the parser was run by hand.

## Tests
supabase/tests/99_r49fin_finance.sql (server_wa_sender).

## Guides
Chapter `field/upload-many-photos`, `va/upload-many-photos` and `admin/upload-many-photos` (docs/guides/src/guides/train3.py): a paragraph on sending photos by WhatsApp.

## For staff
- You can send check-in and check-out photos, bug reports and receipts to the CarmaCars WhatsApp number in a one-to-one chat: a photo, a text starting with bug or receipt, or the booking number (CC-12345).
