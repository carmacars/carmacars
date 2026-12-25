# The connector's photo report answers in parts (REQ-1059)

The owner (Dec 12): "It should be at 0". Four Admin connector calls timed out on Dec 25 between 10:41 and 10:44 UTC. All were
`photo_standard` for the whole fleet: it grows with every photo and studio view, and it reached the API's 8 second limit. Migration
7741 builds each car's listing row once instead of twice (about half the time on test data, same answer). The read also stops after
4 seconds and says where to go on: `next_offset`, `cars_left`, and a new `offset` argument.

## Guides
No guide change: no screen changed.

## For admins
- Connector: the photo report for the whole fleet answers in parts instead of timing out.
