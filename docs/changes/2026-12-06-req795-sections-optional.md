# REQ-795 hotfix: train 3 academy sections are optional

Train 3 added academy sections to every path (6000 r782-*, 6070 r795-*). For Field, customer service, Fleet and Finance every
section opens the portal, so staff who had finished their path (for example a Field person at 24/24) were held again.
Migration 6230 marks those sections optional (3601: an optional section counts as passed for every gate). The lessons and
quizzes stay open for everyone. Gap: a section added to a path must say how it treats staff who already finished (grace
`lock_from` as 1040 did, or optional): CLAUDE.md owner rule 7 now covers it.

## Guides
No guide change: no screen changes; the academy sections stay open for everyone, they only stop blocking staff who already finished.
