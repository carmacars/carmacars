# A deposit cannot be released before the ticket search (REQ-1446)

A release by a person now waits for the ticket search too, and every returned rental that holds money gets a return check.

## For Admin
- A deposit waits until every city is searched for tickets. To release it anyway, write the reason.
- A held deposit with no return check now gets one, with its To do.

## Guides
`admin/automatic-releases`
