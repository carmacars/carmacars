# Role agents for escalations (REQ-781, REQ-681)

One agent for each staff role (customer service, sales, fleet, finance, growth, general Admin tasks). The site's own model answers first and nothing about that changed. What it hands to a person can now go to an agent.

- **Queue (migration 5995).** A live chat the assistant escalates and an auto-reply handed to staff are queued for the role their words name (refund and deposit words go to Finance, damage and breakdown words to Fleet, quote words to Sales, the rest to Customer service). Staff can also ask an agent to do a task (Staff > To do > Ask an agent; Admin > Agents). A role that is off queues nothing, so a person works as before.
- **Agents.** Each agent is an Admin account with its own API key. They run on one office PC in Claude Code on the owner's Claude subscription: no API key and no pay per use (REQ-681, Dec 4 10:16). The runner is `office-agent/agent.mjs`; setup is `office-agent/README.md`.
- **Limits.** Each role has a short list of write tools (`office-agent/roles.json`) and every read-only tool. No agent can move money, change settings or staff, delete, or accept an offer for a renter. Every change is a preview then a confirm, logged by the connector with the values before and after, as the agent's own account. A run is capped at 20 minutes and each role at 12 runs an hour (Admin can change it).
- **Hand back.** A hand-back opens a To do in the role's queue (agent_handback). A failure opens a high To do (agent_failed). A staff member who asked gets a notice with the answer.
- **Monitor.** Admin > Agents shows each agent (on or off, waiting, done, handed back, failed, last call, a warning when work waits and the PC is silent for 15 minutes), every request with what the agent did, and Try again and Undo. Undo asks the same agent to reverse its logged changes with the before values, through the same previewed tools.
- **Not built, by design.** The connector has no tool to message a customer, so an agent replies through the browser (a browser MCP signed in as the agent's account, optional) or writes the reply in its hand-back. Undo cannot reverse money, a sent message or a signed paper: the agent hands those back.

## Guides
No guide change: no Guide me flow yet, the two pages are a form and a list. Notice added: staff_agent_answer (in-app, no email). Catalogue counts in tests 07 and 99_push_alerts are updated.
