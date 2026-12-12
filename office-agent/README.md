# Office agents (REQ-781, REQ-856)

One agent for each staff role (customer service, sales, fleet, finance, growth, general Admin tasks). The site's own model
answers first. What it hands to a person (a live chat it escalates, an auto-reply it cannot answer) is queued for the agent of
that role on Admin > Agents. Anyone on staff can also ask an agent to do a task (Staff > To do > Ask an agent). The agents run on
one office PC with the Claude Agent SDK on Haiku, billed to the $200 a month of API credits of the owner's Ultra plan.

## How a run works
1. `agent.mjs` asks the site for the next item of a role (`POST /api/agent`, key of that agent's Admin account).
2. It starts the agent (Agent SDK, `sdk-runner.mjs`) with the role's brief (`briefs/common.md` + `briefs/<role>.md` + the Admin's extra note), the Admin
   connector with that agent's key, and only the tools in `roles.json` plus every read-only tool. No shell, no file tools.
3. Every connector change is a preview, then a confirm, and is logged by the site with the values before and after, as the agent's
   own account. The runner sends the result (done, hand back, failed) to the site, which opens a To do for a person on a hand
   back or a failure, and tells the staff member who asked.
4. Money out, refunds, settings, staff, deletion and accepting an offer for a renter are not in any agent's tool list.

## Set up the office PC (once)
1. Windows, macOS or Linux, always on, with Node 20 or newer.
2. Credits: the plan's $200 a month of API credits work only with an API key from the Console organization linked to the plan.
   The Owner, Admin or Billing role claims them (Console > Billing, after 7 days on Ultra), then makes a key in that organization
   and sets a monthly spend limit of $190 there as the hard stop. The owner pastes the key into `agent.env` as `CARMA_ANTHROPIC_KEY`.
3. Copy this folder to the PC, run `npm install` in it, copy `agent.env.example` to `agent.env`.
4. For each role you want on: Admin > Settings > Users: make a staff account for the agent and give it the Admin role (API access
   works for Admins only). Sign in as it and make an API key in Admin > Settings > API access with the scopes admin:read and
   admin:write. The person who owns that account pastes the key into `agent.env` as `CARMA_KEY_<ROLE>`. Then Admin > Agents:
   choose that account for the role and switch it on.
5. Training (once per agent, and again whenever its academy path changes): `node --env-file=agent.env agent.mjs --academy`. Each agent takes the quiz of the academy path of its role through its own account: the same sections and questions a person in that role takes (customer service: cs, sales: remote Sales, fleet, finance, growth, general Admin: admin), up to three tries a section, with the lessons in front of it. An agent can be switched on in Admin > Agents only after it passed every section. Every run also puts the lessons of its path in front of the agent as its handbook, because the quiz does not change the model: the lessons it reads on every run are what trains it.
6. Test: `node --env-file=agent.env agent.mjs --once` signs in each role and takes one waiting item.
7. Keep it running: Linux `systemd` (or `pm2 start agent.mjs --name office-agent -- ...`), Windows Task Scheduler "at start up",
   macOS `launchd`. Command: `node --env-file=agent.env agent.mjs`.
8. Optional browser (needed to reply to customers): install a browser MCP server, sign the PC's browser profile in to the site as
   the agent's account, and set `CARMA_BROWSER_MCP` (for example `npx @playwright/mcp@latest --user-data-dir C:\agent-profile`).
   Without it an agent writes the reply in its summary and hands back.

## Limits and costs
- Model: `claude-haiku-5-5` by default; set `CARMA_AGENT_MODEL` to change it. The runner uses the API key only and removes any subscription login from the environment of the agent process. The site's own AI is separate (Workers AI).
- Credits: $200 a month, no rollover, no overage: requests stop when they run out. `spend.json` (next to the runner) counts what each run cost (the SDK's estimate; a run cut off by the time limit counts its full cap, `CARMA_RUN_BUDGET_USD`). One run may never spend more than the credit that is left.
- Spend guard: at 75% of the credit the runner tells the site and Admin gets one To do ("Agents have used 75%..."). From 90% (`CARMA_PAUSE_PERCENT`) it tells the site again (a high To do, even when nothing is waiting) and starts nothing new. Each waiting item is handed back to a person (Admin > To do, "An agent needs a person", saying the agents are paused and when they restart). The Console estimate is the bill: check Console > Usage if `spend.json` and the Console differ, and keep the Console spend limit as the hard stop.
- Each agent has an hourly cap (Admin > Agents, default 12) and the runner stops a run after 20 minutes. A run that fails opens a To do for a person.
- The Admin can switch any agent off at any time; its queue is then not filled and a person works as before.
- Anyone who can open this PC can use the agents' keys. Keep it in the office, with a screen lock and a disk password.

## Change what an agent may do
`roles.json` lists the write tools of each role. Read-only tools are fetched from the connector by themselves. Add a tool name to a role to
allow it; the brief of the role (`briefs/<role>.md`) says when to use it. `node --test office-agent/*.test.mjs` runs the checks.
