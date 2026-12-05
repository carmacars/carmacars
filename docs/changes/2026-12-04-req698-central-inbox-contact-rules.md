# Central inbox, owner invite link, contact rule and listing key (REQ-698, 699, 613, 624)

Migrations 5690 (REQ-613), 5691 (REQ-699), 5692 (REQ-698). Tests: supabase/tests/99_req613_contact_guard.sql,
99_req699_owner_referral_link.sql, 99_req698_central_inbox.sql, 99_req624_listing_key_read_only.sql.

## REQ-613: nobody sends a phone number or email address to a customer

Owner, Dec 4: "make sure that nobody in live chats or texts or anything is allowed to ever send an email or a phone number
to any customers." Correction (11:10): our own phone numbers and email addresses are always allowed.

- Enforced in the database, so no screen, route or AI path can skip it (`app.contact_leaks`, triggers on `chat_messages`,
  `messages` and `phone_outbox`). Allowed: Site settings phone, WhatsApp and roadside numbers, public and owners emails,
  Program settings company phone, incident line and email, and any address at carmacars.ca.
- Staff text, chat message or email (free text): refused with "Not sent: the message has a phone number (416***99)...".
  AI reply: the contact becomes "[contact removed]" and the message still goes.
- Every blocked or removed contact is a row in `contact_blocks` (value masked, Admin read only). The website logs a staff
  refusal in `web/src/lib/db/repo.ts` (`server_log_contact_block`).
- Admins read the log at Admin > Logs > Blocked contacts (`/admin/contact-blocks`, 5693). Not covered: messages made from a template (the system's own emails and texts, which carry the renter's own details),
  and a visitor's own words.

## REQ-699: the owner invite link, with the referrer tracked

Owner, Dec 1: "Why is the owner invite link gone? Bring that back. But have it lead to the site but with a tracker of who
referred it and make it their lead right away."

The link was `/r/<code>?to=owner` (Owner portal, Rewards, "Refer an owner"): it set a cookie, but only the short program
form read it. The full application (`/list-your-car/apply`) did not, so the owner became nobody's lead. Now
`server_owner_referral_link` runs after the application: an owner's code makes a lead with `referred_by_owner_id` (the
pipeline then makes the referral credit); a salesperson's code credits and assigns the lead to them (as their personal link
does). Never fails the application; self-referral is ignored.

## REQ-698: one central inbox, filtered by role

Owner, Dec 1: field staff see confirmed bookings, Sales the leads they claimed or that are not closed, VAs everybody.

`/staff/inbox` (To do for office roles, a link in Field work) and `/admin/inbox`. `server_inbox` (5692) reads renter
messages (email, text, WhatsApp, portal), texts and calls, live chats, leads and questions left for a person (social),
last 30 days, 200 at most. Scope: Admin, Customer service, Finance, Fleet see all; Sales see leads claimed by them or open
and unclaimed (with their chats and texts); field work sees only the bookings of field jobs assigned to them (5693). Field rows have no office
link. Notifications and the live chat alerts stay with the live chat work.

## REQ-624: a listing partner's key reads prices and availability only

Already built (r37, 2304): a key made with no choice has `availability:read` and `rates:read`; `booking_create` and
`booking_cancel` with it answer 403 `scope`. This change adds the test that names the REQ, a note on the Admin key form and a
section in docs/channel-api.md.

## Guides
No guide change: the thread listed no chapter for this record (added by the release owner to pass the gate). The deploy starts the guides workflow, and a guide review of this change stays open.
