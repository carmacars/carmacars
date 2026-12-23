# REQ-1022: items the agents gave back in a pause go back to the agents

On Dec 22 the agents stopped at the credit limit and handed every waiting item to a person unread. When they started again,
nothing gave those items back to them. Migration 7423 queues them again while the customer still waits or the To do is
still open, and closes the To dos that said only "Agents are paused". During a pause nothing is queued twice.

The same day three website chats had waited up to a day (REQ-1217). The agent had the answer, but an answer in a live chat was
refused as a whole while texts were paused. It now stays in the chat, and the copy goes by email. A website chat or a lead that
writes again is answered again (up to 4 runs a day), and the agents' rules now say who can rent, the young driver fee and the
debit deposit, so they answer those questions themselves.

## Guides
No guide change: no button, page or path changes.

## For Admin
- The agents answer website chats while texts are down, with a copy by email.
- Work the agents gave back during a pause returns to them when they start again.
