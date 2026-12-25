# REQ-1330: every car owner's message goes to the Customer service agent

The sweep chose the agent by the words of the message, so an owner who wrote "rate", "price" or "offer" was sent to the Sales agent, which has no owner instructions. Every owner conversation now goes to Customer service. The same migration switches the Field dispatch agent on once it has passed its academy with its own account; without that it stays off. Migration 7567.

## Guides
No guide change: no screen changes.

## For admin
- Agent desk: a car owner's message always goes to the Customer service agent, whatever words it uses.
- The Field dispatch agent works for field staff: it gives field jobs to a person on shift and closes the ones that are done. It never records a pickup or a return.
