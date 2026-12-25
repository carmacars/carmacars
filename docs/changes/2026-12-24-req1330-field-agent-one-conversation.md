# REQ-1330: an agent for field staff, and one conversation per person

Field staff were the only staff with no agent. **Field dispatch** gives field jobs to a person on shift, schedules details and closes field To dos that are done. It never records a pickup or a return. It starts switched off, like the others: an Admin switches it on after it passes its academy.

A person who writes several times is now one conversation: every lead, email and text of the same email or phone, with our answers, so the agents answer once and do not repeat themselves. Two people who share a phone but have different emails stay apart, and an email or text tied to a renter, an owner or an insurer never shows in a lead. The words of a merged lead stay in the lead it went to. A salesperson cannot open an unassigned lead when another salesperson has a lead with the same email or phone. Agents also answer emails from people who are no renter, owner or lead yet, from Dec 24 on, never older ones, dismissed senders, no-reply addresses, codes or newsletters. Booking request To dos go to the Sales agent. Migrations 7562 and 7563 (REQ-1330, REQ-523, REQ-536).

## Guides
`admin/role-agents` and `va/ask-an-agent` (published by 7563).

## For staff
- Messages: a lead who wrote more than once is one line, with every email and answer in it. A text reply goes to the number they wrote from.
- Sales: a new lead whose email or phone is on another salesperson's lead is theirs, so you cannot open its messages.
- To do > Ask an agent has a new agent for field jobs and details: Field dispatch.
## For admin
- Site health > Agent desk has a seventh agent, Field dispatch. It is off until you switch it on.
- Agents answer emails from unknown senders and send one answer per person.
