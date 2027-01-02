# REQ-561: a person is told before the database is full

The owner: "this can never happen again ... is the server overloaded or is this a bug? fix it permanently". On Dec 23 the site saw a
full database line and freed it within a minute, but nobody was told: an alert went out only when every automatic fix had failed.

- The Admins now get one urgent alert at the first check (every minute) that finds the database almost full or refusing calls, while
  the site fixes it. At most one in six hours. A fix that does not work still sends its own alert.
- The website's own line to the database was not watched. It is now, and two refused pages are enough.
- Migration 8035 (alert rule `server_strain`), infra/vps/bin/heal-agent.

## Guides
No guide change: no button or path changes. The alert opens Self-healing at the incident.

## For Admin
- You get an alert the minute the database is almost full, before pages fail. The site fixes it by itself, and tells you again only if that does not work.
