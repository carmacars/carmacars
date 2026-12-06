-- 99: REQ-795 hotfix (6230): the train 3 academy sections never hold a person who finished their path.
select test.suite('99 req795 sections optional');
select test.eq('every r782 and r795 section is optional', (select count(*)::int from academy_sections where (slug like 'r782-%' or slug like 'r795-%') and not optional), 0);
select test.eq('an optional section counts as passed for anyone', (select count(*)::int from academy_sections s where s.slug like 'r795-%' and not app.academy_passed(gen_random_uuid(), s.id)), 0);
