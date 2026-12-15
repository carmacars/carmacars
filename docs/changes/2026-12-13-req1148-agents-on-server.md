# REQ-1148 The role agents run on the server

The role agents no longer need an office PC. They run as a container on the CarmaCars server next to the website, installed by
every deploy (scripts/deploy/agents.sh, infra/vps/agents). Their site keys are made on the server and never leave it; the only
owner step is the Anthropic API key, saved as the repository secret CARMA_ANTHROPIC_KEY. `.github/workflows/agents.yml` shows the
status, makes new keys, runs the academy and the live test, or stops the agents. Limits are unchanged (read-only tools plus each
role's list, General Admin preview only, spend pause at 90% of the monthly credit).

## Tests
office-agent/agent.test.mjs: keys made on the server send only hashes to the database, print nothing secret and land in a mode 600 file; the Anthropic key never goes on a command line; the ledger lives in the server state folder.

## Guides
No guide change: the role agents' screens and buttons are unchanged; only where they run moved to the server.

## For Admin
- The role agents run on the company's server, all day, with no office PC.
