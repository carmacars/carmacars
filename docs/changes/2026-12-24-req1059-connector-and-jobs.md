# Connector calls no longer wait in line, and heavy jobs no longer start together (REQ-1059)

The owner (Dec 12): "It should be at 0". Dec 24 had two batches of server errors.

- 20:18 UTC, 8 connector calls timed out. Each call wrote its key's "last used" time first and kept that row locked until it
  ended, so all calls of one key ran one at a time. Calls that only read now note the time at most once a minute and never wait
  for it. Calls that change something, and every confirm, still take turns (migration 7626).
- 22:33 UTC, 13 public pages failed. Three jobs of 15 to 22 s (seo-snapshots, sitemap-rows, listing-cache) started in the same
  second while a new website version was starting. They now start 2 to 3 minutes apart.
- Found in the review: an agent that may only preview could confirm by sending the word "true" instead of true. Any form of yes is
  now refused for it (REQ-1071).

## Guides
No guide change: no screen changed.

## For admins
- Claude's connector answers several questions at once instead of one after the other.
