-- REQ-846 (Dec 11): the self-heal no longer restarts the website because the database is busy.
-- Dec 10-11 the database's 8 cores were full (load 33): public pages failed with "Database call fleet gave up: the database
-- is busy" and the staff lead page with "The system was busy". The error spike playbook site-error.restart-web matched every
-- server error, and its success rate (36 of 43) beat the database-busy playbook (REQ-829, 6210), so it was picked: 7 restarts
-- in 26 hours. A restart frees no query; it drops every shared read and kept copy, so the next minutes render every page
-- again on the same busy database, and staff saw the site go down while closing a lead (BR-486).
-- 1. site-error.restart-web now matches only incidents without database-busy words; site-error.db-busy still takes those.
-- 2. The busy words that never count as a bad build after a deploy (REQ-288, 5833) gain the app's own busy texts.
update heal_playbooks
   set match_pattern = $p$^(?![\s\S]*(database is busy|system was busy|statement timeout|acquiring connection|site is busy right now|too many clients|remaining connection slots))$p$,
       learned_from = learned_from || '; REQ-846: never for database-busy errors (a restart does not free the database)'
 where key = 'site-error.restart-web' and match_pattern is null;

update heal_settings
   set db_busy_pattern = db_busy_pattern || '|the database is busy|system was busy and nothing was changed'
 where db_busy_pattern !~* 'the database is busy';
