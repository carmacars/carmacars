# REQ-1564: five agents, each with one job that it finishes

Seven agents shared the work of five, two of them had little to do, and a car owner who stopped before signing was nobody's job.

- The field agent and the General Admin agent are gone. Fleet gives out field jobs and details; an Admin task goes to the agent whose job it is. What was waiting for them went along.
- An agent hands work to the next one in the same conversation, also from its daily round. Work that nobody takes for an hour goes first and raises a fault, which closes by itself.
- Sales follows up every car owner who stops at a step of theirs: after 2, 5, 10, 20 and 40 days. That includes owners who stopped before the automatic reminders began, and owners with no sign-in. An owner who asked us to stop is left alone. A person gets a To do only after the last follow-up.
- An agent that answers about one of our invoices or a booking with a driver is told what the record says. A customer who had paid was told twice that we could not find the invoice.
- A customer's email and booking page no longer say "Agent wrote to you": they say "Our team", or the agent's name once "Customers see this name" is ticked (REQ-1558).

## Guides
`admin/role-agents`, `va/ask-an-agent`: the five agents and what each does. No academy section names them.

## For Admin
- There are five agents now: customer service, sales, fleet, finance and growth. Fleet gives out the field jobs.
- Sales follows up every car owner who stops before signing. You get a To do only when five follow-ups brought nothing.

## For staff
- For a field job or a detail, ask the Fleet agent.
