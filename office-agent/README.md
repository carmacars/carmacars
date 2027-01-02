# Role agents (REQ-781, REQ-856, REQ-1148)

One agent for each staff role (customer service, sales, fleet, finance, growth, field dispatch, general Admin tasks). The site's own model
answers first. What it hands to a person (a live chat it escalates, an auto-reply it cannot answer) is queued for the agent of
that role on Admin > Agents. Anyone on staff can also ask an agent to do a task (Staff > To do > Ask an agent). The agents run on
the company's server (REQ-1148) with the Claude Agent SDK on Haiku, billed to the $200 a month of API credits of the owner's Ultra plan.

## How a run works
1. `agent.mjs` asks the site for the next item of a role (`POST /api/agent`, key of that agent's Admin account).
2. It starts the agent (Agent SDK, `sdk-runner.mjs`) with the role's brief (`briefs/common.md` + `briefs/<role>.md` + the Admin's extra note), the Admin
   connector with that agent's key, and only the tools in `roles.json` plus every read-only tool. No shell, no file tools.
3. Every connector change is a preview, then a confirm, and is logged by the site with the values before and after, as the agent's
   own account. The runner sends the result (done, hand back, failed) to the site, which opens a To do for a person on a hand
   back or a failure, and tells the staff member who asked.
4. Money out, refunds, settings, staff, deletion and accepting an offer for a renter are not in any agent's tool list.

## Where it runs (REQ-1148)
The container `carmacars-agents` on the CarmaCars server, next to the website (infra/vps/agents, scripts/deploy/agents.sh). Every
deploy installs it. `.github/workflows/agents.yml` runs one action by hand: status, install, keys, academy, once, stop.
1. The agent accounts (seven Admin users on the `.invalid` domain, no sign-in) and their site keys are made ON the server
   (`agents.sh keys`, the same database step as Admin > Agents "Set up all agents"). The keys are written to
   /opt/carmacars/agents/agents.env (root only, mode 600) and never leave the server. Making them revokes the earlier office agent keys. A deploy makes the key of a new role only (REQ-1330).
2. The owner's only step: the Anthropic API key from the Console organization linked to the plan (credits claimed in Console >
   Billing; set a monthly spend limit of $190 there as the hard stop), saved as the repository secret `CARMA_ANTHROPIC_KEY`. Then
   agents.yml install writes it to the server and starts the container.
3. Training: agents.yml academy (each agent takes its role's academy quiz). Live test: agents.yml once. Then switch each role on
   in Admin > Agents.
4. Browser: the roles with `"browser": true` in roles.json have a headless browser on the server. The roles with `reply_message`
   in their tool list answer customers themselves; the others hand back. What the server browser cannot do stays a hand-back: the
   407 account (its sign-in asks for a second code), Toronto and Richmond Hill ticket pages (they refuse the server), and the growth
   agent's Gemini studio photo work (the owner's signed-in Gemini).
5. Running it on a PC still works (`node --env-file=agent.env agent.mjs`, settings in agent.env.example), but keys made for a PC
   stop the server's keys and the reverse: run one place only.

## Limits and costs
- Model: `claude-haiku-5-5` by default; set `CARMA_AGENT_MODEL` to change it. The runner uses the API key only and removes any subscription login from the environment of the agent process. The site's own AI is separate (Workers AI).
- Credits: $200 a month, no rollover, no overage: requests stop when they run out. `spend.json` (in `CARMA_STATE_DIR`, on the server /var/lib/carmacars-agents; else next to the runner) counts what each run cost (the SDK's estimate; a run cut off by the time limit counts its full cap, `CARMA_RUN_BUDGET_USD`). One run may never spend more than the credit that is left.
- Spend guard: at 75% of the credit the runner tells the site and Admin gets one To do ("Agents have used 75%..."). From 90% (`CARMA_PAUSE_PERCENT`) it tells the site again (a high To do, even when nothing is waiting) and starts nothing new. Each waiting item is handed back to a person (Admin > To do, "An agent needs a person", saying the agents are paused and when they restart). The Console estimate is the bill: check Console > Usage if `spend.json` and the Console differ, and keep the Console spend limit as the hard stop.
- Each agent has an hourly cap (Admin > Agents, default 12) and the runner stops a run after 20 minutes. A run that fails opens a To do for a person.
- The Admin can switch any agent off at any time; its queue is then not filled and a person works as before.
- The keys live only in the server's root-only agents.env and the repository secret; logs hide them.

## Change what an agent may do
`roles.json` lists the write tools of each role. Read-only tools are fetched from the connector by themselves. Add a tool name to a role to
allow it; the brief of the role (`briefs/<role>.md`) says when to use it. `node --test office-agent/*.test.mjs` runs the checks.
