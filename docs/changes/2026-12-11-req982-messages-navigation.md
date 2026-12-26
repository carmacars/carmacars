# REQ-982, REQ-983, REQ-984: Messages inbox, team chats and simpler navigation (Dec 11)

The co-owner's doc 2, edits 30 (messaging like iMessage and WhatsApp) and 36 (easy navigation for everyone).

## What it does
- One Messages screen (web/src/features/messenger/Messenger.tsx, native counterpart apps/carmacars-native/src/ui/clients/msg/Messenger.tsx) for Admin, every staff role, renters (/account/messages) and owners (/owner/messages). List left with name, last message, time and unread count; chat right; full screen with Back on a phone. Bubbles, Sent/Delivered/Read ticks, typing, live arrival (poll), photos, files, voice notes, pin, mute, search by person, booking number, car or word.
- Staff notes (never sent, dashed yellow), hand over with a note, quick replies with the renter's name and booking, the person's bookings beside the chat with Payment link, Request documents and Send an offer, who waits longest, a reminder after 15 minutes unanswered (app.job_msg_unanswered). Replies go back the way the person wrote (text, portal and email, live chat). The REQ-980 "Sent by Name, Position" line stays.
- Team groups (cs, sales, fleet, finance, field, everyone) and direct staff chats (REQ-983).
- Guardrails: server_msg checks each conversation (Admin any; cs, fleet, finance every customer; Sales their leads and bookings; field their jobs). Every message is kept. REQ-613 contact rules still apply to every message.
- Navigation (REQ-984): renter menu Search cars, My bookings, Messages, Documents, Help (Account and Rewards top right); owner menu Cars, Bookings, Earnings, Statements, Messages (Documents, Rewards, Account top right); staff search (booking number, name, plate) at the top of the menu (server_staff_search); Messages and Create buttons on the staff and Admin top bars. The old inboxes (/staff/inbox, /admin/inbox) and the Admin leads Inbox tab are merged into Messages.
- Migrations 6490 (tables, functions, job), 6491 (guides), 6492 (academy).

## Limits
- Push notifications use the existing notification channels; no new provider.
- "Ask a few real renters and staff to find five common things" needs people: not done by this branch.
- Saving a chat photo to the booking in one tap is edit 17 (other thread).

## Guides
`admin/messages`, `va/messages`, `field/messages` (new chapter Messages); `renter/start-here`, `renter/your-offer`, `renter/after-your-trip`, `renter/quick-reference`; `owner/home-and-your-vehicles`, `owner/quick-reference`. Academy section r982-messages (6492).
