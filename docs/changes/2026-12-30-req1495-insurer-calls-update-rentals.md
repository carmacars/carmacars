# REQ-1495, REQ-1496: calls with insurers update their rentals

- After each call with an insurer the customer service agent reads the transcript and records what was agreed for each claim: the last day, the days, the rate, VLF, winter tires, LDW, delivery and fault.
- The database checks each figure against the insurer's own words before it saves it. What is unclear goes on one To do for the call: "Insurer call of ...: check what is open".
- A sent invoice never changes by itself.
- On a rental an insurer pays for, the renter gets no email about a new agreement, price or fee. The agent texts them the new last day, once.
- An email to an adjuster no longer names the login that sent it, and is refused when it mentions CarmaCars.

## Guides
No guide change: no screen changes.

## For Admin
- Calls with insurers now update the insurance rentals and their draft invoices by themselves. Anything unclear is one To do for the call.
- Renters on insurance rentals get no new agreement or invoice emails. They only get a text with the last day authorized.

## For Customer service
- The agent texts a renter on an insurance rental when their last authorized day changes. You do not need to.
