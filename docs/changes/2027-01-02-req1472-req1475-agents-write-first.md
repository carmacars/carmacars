# REQ-1472, REQ-1475, REQ-1492, REQ-1444: agents write first, and wordings customers stumbled on

- The Claude connector sends no text or message to a customer unless it says who asked for that exact message, or what stopped the agent (`why_not_agent`). Agents and texts to our own staff go as before.
- "2 days" was offered on the extend page and refused when tapped. It works now, on the site and in the app.
- The answers to a missed call, a first message and a new request say that they are automatic. The text about a changed price says when the car is due back.
- More wordings of "don't drive it" and "don't pay yet" are refused before an agent can send them.

## Guides
No guide changes: no screen changes.

## For Admin
- Ask Claude to text a customer and it gives the job to an agent first. It writes itself only when you asked for that exact message.

## For renters
- You can extend your rental by 2 days.
