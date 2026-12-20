# Role agents text a person at most once a day without an answer, never while texts are paused (REQ-1228, REQ-1217)

During the Quo credit outage on Dec 19-20 the agents queued about 190 texts, often the same person again every hour or two. Now an agent's text is refused while texts are paused, and when an agent already texted that number in the last 24 hours and the person has not answered since. The agent answers by email or the portal, or hands back, instead.

## Guides
- No guide change: no screen changed.

## For Admin
- Agents send at most one unanswered text a day to a person, and none while texts are paused.
