-- 6230 (REQ-795, hotfix Dec 6): the sections that train 3 added to every path (6000: r782-*, 6070: r795-*) held staff who had
-- already finished their path (a Field person at 24/24 was held again). For Field, customer service, Fleet and Finance every
-- section opens the portal, so each new section blocks until passed. These sections are optional (3601): they count as passed
-- for every gate, and the lessons and quizzes stay open for everyone. Anyone partway through a path still reads them as part of
-- the path; nobody who finished is held. Re-run safe.
update academy_sections set optional = true where slug like 'r782-%' or slug like 'r795-%';
