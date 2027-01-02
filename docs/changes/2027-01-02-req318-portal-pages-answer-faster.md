# REQ-318: the portal pages answer faster, and each has a measured budget on a phone

The owner: "And website/app is still far too slow with responding". The portal pages (renter, owner, Admin, each staff role, field, investor) had never been measured on a phone. Now 38 of them are: signed in as the role, 375 px wide, a 4 times slower CPU, a phone's network, 5 loads each.

What was slow, seen on a database with 1,150 bookings, 20,000 messages and 3,000 leads (the seeded one is too small to show it), and what changed:

- **Rules asked once for each booking** (what it paid, what it owes, who keeps the car until when) were planned again by the database on every call. 24 of them now keep their plan, with the same words and the same answers. Trips that ended: 2.5 s to 0.2 s. Overdue: 1.9 s to 0.4 s. An owner's rental history: 0.3 s to 0.05 s.
- **Calendar, the cars available**: the time between two rentals was read through the whole settings row, 2,600 times, and each answer was worked out several times. 2.8 s to 0.5 s.
- **Leads**: "the same lead twice" read every lead for each lead shown, and "did this person try to call it" read every call. Both use their index now. 300 leads: 1.4 s to 0.02 s for the first.
- **Owner, Cars > Bookings**: the month calendar worked out every booking's two days again for each day of the month. The page with 400 bookings: 2.0 s to 0.4 s.
- **Field jobs (Fleet and Admin)**: five reads one after the other now run together, and a tab reads only what it shows. The list of missing check-ins sent every one to the phone (3.3 MB with 1,500 of them); it sends the newest 30, and **Show all** opens the rest.

The budget of each page is in docs/perf/response-budget.json. `web/tests/lint/response-budget.mjs --portals` measures it, each night in the crawl jobs of audits.yml, each job its own roles; a page whose first byte or first paint is over its budget fails the job.

## Guides
`admin/fleet-and-listings`, `va/fleet`, missing check-in and check-out: the newest 30 first, Show all opens the rest.

## For Admin
- Calendar, Bookings and Leads open faster when there is a lot in them.
- Field jobs: the missing check-ins show the newest 30 first. Press Show all for the rest.

## For Fleet
- Field jobs opens faster. The missing check-ins show the newest 30 first. Press Show all for the rest.

## For Sales
- Leads open faster.

## For owners
- Cars > Bookings and your rental history open faster.
