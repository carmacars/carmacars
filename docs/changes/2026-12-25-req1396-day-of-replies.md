# REQ-1396: a renter due today gets an answer to every message

A renter with a pickup or return within a day who wrote again after an agent handed the conversation to a person could wait up to 12 hours for the next agent. Now each new message gets an agent, first in the queue, after a 2 minute pause in their writing. After 6 runs in a day the conversation stays with its person.

The Admin connector's list_comms now also shows portal messages.

Migration: 7750.

## Guides

No guide change: no button or page changes.

## For admin
- Messages: a renter with a pickup or return within a day gets an agent on every new message, not only the first one.
- Admin connector: list_comms now shows portal messages too.
