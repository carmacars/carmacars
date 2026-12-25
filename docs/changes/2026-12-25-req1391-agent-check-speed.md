# REQ-1391: the agents' check finds new work again

Every 5 minutes the office agents look for messages and To dos that wait. From 1:15 am Toronto on Dec 25 this check was stopped by the database's time limit each time, so no agent got new work. Its To do part now reads the agents' history once instead of once for each To do: 40 seconds became 0.2 on the live data, with the same result. The field agent is switched on: it has passed its training.

Migration: 7711.

## Guides

No guide change: no screen changes.

## For admin
- Agent desk: the agents pick up new messages and To dos again. The check that finds their work had stopped overnight.
