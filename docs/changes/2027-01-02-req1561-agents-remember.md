# REQ-1556, REQ-1557, REQ-1561: the agents remember what our team says, and nobody has to step in

- One list of what our team tells customers, for every agent and the website's AI. Each morning it gains what a person told a customer. Two answers that disagree wait for an Admin.
- The daily check reads every conversation, says why a person stepped in, and gives what we still owe the customer to an agent.
- Every agent run starts with today's and tomorrow's pickups and returns. A late car is chased up to 12 hours before its next pickup.
- A message in the renter portal is answered by code, then the website's AI, then an agent, like a text.

## Guides
Settings, Site health, Agent desk: the Review and Knowledge tabs (docs/guides/src/guides/train3.py).

## For Admin
- **Agent desk** has a new tab, **Knowledge**: what our team tells customers. Every agent and the website answer from it, and it grows by itself each morning. Add a line, take one away, or pick the right one when two answers disagree.
- **Review** shows who wrote to customers each day (code, the website's AI, agents, our staff) and why a person had to step in.

## For Renters
- A question you write on your booking page now gets an answer right away when the booking shows it.
