# REQ-856 Set up all agents (migration 6341)
Admin > Agents has a **Set up all agents** button. One Admin step makes an account and a working key for every role agent, so nobody signs in as an agent: an agent account is an Admin user with no sign-in address (the .invalid domain). The keys are shown once with one **Copy the keys** button. A second press makes new keys and the old ones stop working. Migration 6341 adds `app.agent_setup_make` (Admin only, step-up checked).

## Guides
Chapter `admin/role-agents` (docs/guides/src/guides/train3.py): new step for Set up all agents. The content export needs the screens folder and was not rerun here.

## Tests
supabase/tests/99_req556_manager_invite_door.sql (the 6341 block).
