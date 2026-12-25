# REQ-1174, REQ-1022: an Admin types one line and the Sales agent enters the booking; answered hand-backs close

An Admin types the booking in **Tell an agent** (the renter, the car, the start, the end and the price), or sends the same words by WhatsApp from the phone number on their Admin account. The Sales agent looks the renter up, checks the car's calendar, enters the booking unpaid and answers with its number, which shows on the Agent desk. If something is missing it asks for that only. The site refuses this for every other request: a customer's message, a staff member who is not an Admin, another agent. The agent records no payment or deposit, waives nothing, sends no link that accepts for the renter, and never passes over a car that is not free or a licence rule.

The hourly To do sweep now closes an agent's hand-back about a conversation when a person has answered since and the customer has not written again, when a later agent run finished that conversation, or when the To do it was about is closed. It stays when only the agent answered, when a person has taken it, and when it is about money. Migrations 7564 and 7565.

## Guides
`admin/role-agents` (published by 7565).

## For staff
- To do: an agent's hand-back about a conversation closes by itself once one of us has answered the customer. Hand-backs about money stay until a person closes them.
## For admin
- Site health > Agent desk > Tell an agent: start with "Book", then the renter, the car, the start, the end and the price. The Sales agent enters the booking unpaid and answers with its number. You record the payment.
