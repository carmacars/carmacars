-- 7670 (REQ-1377): the queue 'tech' (faults of the website, worked by Claude every day) and task_rules.admin_only (why a kind of
-- To do needs an Admin). Alone in this file, so the tables are locked for a moment only; 7671 fills them. SCHEMA_MARKER 7670.
alter table tasks drop constraint tasks_queue_check;
alter table tasks add constraint tasks_queue_check check (queue in ('finance', 'fleet', 'cs', 'sales', 'growth', 'admin', 'tech'));
alter table task_rules drop constraint task_rules_queue_check;
alter table task_rules add constraint task_rules_queue_check check (queue in ('finance', 'fleet', 'cs', 'sales', 'growth', 'admin', 'tech'));
alter table task_rules add column admin_only text;
comment on column task_rules.admin_only is 'Why this kind of To do needs an Admin. Required in the Admin queue (REQ-1377)';
