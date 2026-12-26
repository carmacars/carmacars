# The agents state the car and price of this moment (REQ-1455)

- A long conversation reaches an agent with its newest messages. Before, only the oldest lines did.
- Before an agent's message goes to a customer, the booking is read again: an old price is stopped, and nothing is sent when the booking changed in the meantime.

## Guides
No guide change: no screen or step changes.

## For Admin
- The agents check the booking again right before each answer, so a customer hears the current car and price.
