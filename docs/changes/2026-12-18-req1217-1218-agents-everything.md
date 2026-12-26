# REQ-1217 and REQ-1218: agents pick up every waiting message and To do, answer customers, and WhatsApp the owners (Dec 18)

REQ-1217 (owner Dec 18: agents proactive and reactive, answer all owner chats and all customers, the human escalation past
the code and AI). Audit: the agents only took chat escalations, auto-reply hand-offs and staff jobs; they could not reply
to anyone; live chats with a question and a contact sat unanswered for days; the runner on the server logged "fetch failed"
on every call. Now:
- app.agent_sweep (op `sweep`, every 5 minutes from the runner) queues every inbox conversation (renter, owner, lead,
  partner, chat) whose last customer message waited over 10 minutes with no answer (up to 14 days back), every open
  unassigned To do older than 20 minutes (3 at a time per role), and one daily round per role from 9 am Toronto.
- New connector tools `message_thread` (read) and `reply_message` (write, preview then confirm): the answer goes back in
  the same chat, text or portal thread, a chat whose visitor left gets a text or the transcript email, REQ-613 still
  refuses an email address or phone number in the text. cs and sales have it.
- The runner retries a dropped site call twice with a 60 second timeout.

REQ-1218 (owner Dec 18: agents communicate with the co-owner and me through WhatsApp). Admin, Agent desk, card WhatsApp with the
owners: name and WhatsApp number of each owner (kept only in the database). The server WhatsApp poster sends them each
urgent hand-back with the AG number, the answer to a job they sent, and an 8 pm summary that lists what else needs a person; at most 30 agent messages an hour. A
message from an owner's number becomes an agent job; an answer starting with AG-n goes back to that agent. Sending
waits on linking the CarmaCars WhatsApp number to the poster (wa-relay pair).

Migrations 7293, 7294, 7295 (guide). Tests: supabase/tests/99_req556_manager_invite_door.sql (REQ-1217 part),
office-agent/agent.test.mjs, web/src/features/api-access/tools.test.ts.

## Guides
- `admin/role-agents` (what agents pick up by themselves, WhatsApp with the owners)

## For admins
- Agents now answer waiting customer and owner messages and open To dos by themselves, and do a daily round.
- Add each owner's WhatsApp number in Agent desk, WhatsApp with the owners, to get urgent hand-backs and an 8 pm summary of what needs a person there.
