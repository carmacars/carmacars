# REQ-795 hotfix: a new academy section never holds staff who finished their path

Train 3 added academy sections to every path (6000 r782-*, 6070 r795-*). For Field, customer service, Fleet and Finance every
section opens the portal, so staff who had finished their path (for example a Field person at 24/24) were held again.
Migration 6230 grandfathers them: everyone who had passed every other section of their paths gets the r782-* and r795-*
sections passed by itself (table academy_grandfathered; app.academy_passed is wrapped). People partway through, and new
hires, still take the sections. The lessons and quizzes stay open for everyone.
Gap closed: CLAUDE.md owner rule 7 says a new section must not hold staff who already finished.
Open: a practice run added later has the same risk (6030 exempted staff once, at deploy); a later run needs the same rule.
