# Office agents (REQ-781, REQ-681)

One agent for each staff role (customer service, sales, fleet, finance, growth, general Admin tasks). The site's own model
answers first. What it hands to a person (a live chat it escalates, an auto-reply it cannot answer) is queued for the agent of
that role on Admin > Agents. Anyone on staff can also ask an agent to do a task (Staff > To do > Ask an agent). The agents run on
one office PC, in Claude Code, on the owner's Claude subscription. No API key, no pay per use.

## How a run works
1. `agent.mjs` asks the site for the next item of a role (`POST /api/agent`, key of that agent's Admin account).
2. It starts `claude -p` with the role's brief (`briefs/common.md` + `briefs/<role>.md` + the Admin's extra note), the Admin
   connector with that agent's key, and only the tools in `roles.json` plus every read-only tool. No shell, no file tools.
3. Every connector change is a preview, then a confirm, and is logged by the site with the values before and after, as the agent's
   own account. The runner sends the result (done, hand back, failed) to the site, which opens a To do for a person on a hand
   back or a failure, and tells the staff member who asked.
4. Money out, refunds, settings, staff, deletion and accepting an offer for a renter are not in any agent's tool list.

## Set up the office PC (once)
1. Windows, macOS or Linux, always on, with Node 20 or newer and Claude Code (`npm install -g @anthropic-ai/claude-code`).
2. Run `claude`, choose "Sign in with your Claude account", and sign in with the subscription account. Do not set an API key: the
   runner blanks `ANTHROPIC_API_KEY` so a stray key is never used. Check with `claude -p "say hi"`.
3. Copy this folder to the PC. Copy `agent.env.example` to `agent.env`.
4. For each role you want on: Admin > Settings > Users: make a staff account for the agent and give it the Admin role (API access
   works for Admins only). Sign in as it and make an API key in Admin > Settings > API access with the scopes admin:read and
   admin:write. The person who owns that account pastes the key into `agent.env` as `CARMA_KEY_<ROLE>`. Then Admin > Agents:
   choose that account for the role and switch it on.
5. Test: `node --env-file=agent.env agent.mjs --once` signs in each role and takes one waiting item.
6. Keep it running: Linux `systemd` (or `pm2 start agent.mjs --name office-agent -- ...`), Windows Task Scheduler "at start up",
   macOS `launchd`. Command: `node --env-file=agent.env agent.mjs`.
7. Optional browser (needed to reply to customers): install a browser MCP server, sign the PC's browser profile in to the site as
   the agent's account, and set `CARMA_BROWSER_MCP` (for example `npx @playwright/mcp@latest --user-data-dir C:\agent-profile`).
   Without it an agent writes the reply in its summary and hands back.

## Limits and costs
- The subscription has usage limits that reset on a schedule. A run uses a few minutes of one conversation. Each agent has an hourly
  cap (Admin > Agents, default 12) and the runner stops a run after 20 minutes. If the limit is reached, a run fails, the item opens a
  To do for a person, and Admin > Agents shows "work is waiting and the agent has not called".
- The Admin can switch any agent off at any time; its queue is then not filled and a person works as before.
- Anyone who can open this PC can use the agents' keys. Keep it in the office, with a screen lock and a disk password.

## Change what an agent may do
`roles.json` lists the write tools of each role. Read-only tools are fetched from the connector by themselves. Add a tool name to a role to
allow it; the brief of the role (`briefs/<role>.md`) says when to use it. `node --test office-agent/agent.test.mjs` runs the checks.
