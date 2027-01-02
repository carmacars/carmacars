# The date search and the Messages list are fast again (REQ-1053)

On Jan 2 the date search on the live site took 1.5 to 2.5 seconds and the Messages list 3.5 seconds for an Admin, 1.2 for Sales. Each question about a setting read all 1,094 settings, small price checks were planned again for every car, and the list worked out who typed every text ever sent. Each is now done once. On a local copy with as many cars and messages as the live site the search takes less than half the time and the list under a third (half for Sales). Prices, fees, free cars and the conversations listed are the same (migration 8052).

With more than 300 conversations the list took any 300 of them. It now takes the pinned ones and the newest (REQ-1567).

## Guides
No guide change: no button, page or path changes.

## For staff
- The Messages list opens faster, and always holds the newest conversations.

## For renters
- Searching cars by date is faster.
