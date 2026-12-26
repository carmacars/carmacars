# REQ-1173 and REQ-1174: reply channel matrix with a daily live check, and Tell an agent with the Agent desk (Dec 18)

REQ-1173 (owner Dec 15: automated replies on text, live chat, email and social). New Admin page Site health > Reply channels
(/admin/reply-channels): one row for each of text, email, live chat, WhatsApp, Messenger and Instagram with on or off,
connected or not (and the sign-in that is missing), the last message in, the last automatic reply, how many answers this
week came from code, from the assistant or went to a person, and how many customers have waited over 10 minutes (6780
app.lead_unanswered). A live check runs the answer path every channel shares (the FAQ in code, then the chat assistant)
on a test question once a day from 7 am Toronto, and by the button Run the live check. A channel that is on and connected
but does not answer raises the urgent alert "An automatic reply channel stopped answering" for Admins.
Honest limit: the check proves the answer path, not delivery. A channel that is not connected (WhatsApp without its number
id and WHATSAPP_TOKEN, Messenger and Instagram without the Meta Page token) shows Not connected: those are owner sign-ins
(docs/runbooks/social-connections.md), not code.

REQ-1174 (owner Dec 15: how to tell the agents about a booking to input). Admin, Site health, Agent desk now opens with one
box, Tell an agent: type it in your own words, Pick for me sends it to the agent whose role the words name
(app.agent_role_for), or choose the agent. Below it, the Agent desk lists every request by state (Needs a person and Failed
first), links each booking number it names, and keeps Undo for what is reversible. Agents still never move money or accept
offers. The box has Speak instead of typing (REQ-1190). WhatsApp is a second front door (migration 7221): a message from an active Admin's own number to the CarmaCars WhatsApp number becomes the same request and gets a one-line reply; it works once the WhatsApp number id and WHATSAPP_TOKEN exist (REQ-660). The agent's answer shows on the Agent desk, not in WhatsApp.

Migrations 7220 and 7221. Tests: supabase/tests/99_req556_manager_invite_door.sql (Tell an agent, matrix, probe alert),
web/src/features/agents/model.test.ts.

## Guides
- `admin/role-agents` (Tell an agent and the Agent desk)
- `va/ask-an-agent` (one box, Pick for me)

## For admins
- Site health has two new tabs of use: Agent desk (Tell an agent) and Reply channels (are all replies working).
