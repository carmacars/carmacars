# REQ-795 hotfix: train 3 academy sections do not hold staff who finished

Train 3 added academy sections to every path (6000 r782-*, 6070 r795-*). For Field, customer service, Fleet and Finance every
section opens the portal, so staff who had finished their path (for example a Field person at 24/24) were held again.
Migration 6230 grandfathers them: everyone who had passed every other section of their paths gets those sections passed by
itself (table academy_grandfathered). People partway through and new hires still take the sections. Gap closed: a section
added to a path must say how it treats staff who already finished (CLAUDE.md owner rule 7).

## Guides
No guide change: no screen changes; the academy sections stay open for everyone.

Practice runs (6231): a run added after someone finished is skipped by them (academy_practice_skipped, filled by a trigger on academy_practice_runs for everyone who is done without it). People partway through and new hires still do it.
