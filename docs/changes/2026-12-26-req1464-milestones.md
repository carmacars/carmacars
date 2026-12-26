# Milestone alerts (REQ-1464)

- Admin gets an alert when 10, 25, 50, 100 or more people are on the site at once, and when a day reaches 10, 25, 50 or 100 requests. Each step is told once a day. Migration 7860.
- A counts feed (`/api/feeds/counts`) gives the two numbers, and nothing else, to a signed reader.
- Each alert can be switched off in Admin, with the other alerts.

## Guides
No guide change: the alerts arrive in the list that is already there.

## For Admin
- You get an alert when visitors on the site at once, or requests in a day, reach a milestone.
