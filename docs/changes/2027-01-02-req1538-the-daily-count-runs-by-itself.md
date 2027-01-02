# REQ-1538: the count of agent alerts no longer needs WhatsApp

The check "agents asked a person too often" and the day's count ran only when WhatsApp posted. The database now runs them every 10 minutes in the evening, and raises the To do at most once a day. A job an agent hands back to Tech joins the alert that is already open for the booking. Migration 8038.

## Guides
No guide change: the same To dos.

## For staff
- No change for staff
