# A free car is offered, and a switch is to a similar car (REQ-1479)

Migration `7895_req1479_a_free_car_is_offered.sql`.

- Code and the agents may offer a car of our own fleet that is marked available, also when nobody rented it in the last 30 days.
- When the site refuses a car to an agent, it names the free cars with their totals, nearest in price first.
- A car in repair must be set out of service, or it can be offered.

## Guides
No guide change: no screen changes.

## For Admin
- The agents now offer every free car of ours, also one that nobody rented for a month. Set a car in repair to **Out of service** so that it is not offered.
