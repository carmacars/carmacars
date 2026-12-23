# REQ-1022: items the agents gave back in a pause go back to the agents

On Dec 22 the agents stopped at the credit limit and handed every waiting item to a person unread. When they started again,
nothing gave those items back to them. Migration 7423 queues them again while the customer still waits or the To do is
still open, and closes the To dos that said only "Agents are paused". During a pause nothing is queued twice.

## Guides
No guide change: no button, page or path changes.

## For Admin
- Work the agents gave back during a pause returns to them when they start again.
