-- 7699 (REQ-1377): from here on a kind of To do can only be an Admin's with its reason written in task_rules.admin_only.
-- Separate from 7671, because releases between the two (7675) add Admin kinds that do not know the column. SCHEMA_MARKER 7699.
update task_rules set admin_only = 'an account setting only the company''s own Airwallex sign-in can change'
 where task_type = 'owner_debit_refused' and queue = 'admin';
update task_rules set admin_only = 'decided by an Admin before REQ-1377' where queue = 'admin' and length(btrim(coalesce(admin_only, ''))) < 5;

alter table task_rules add constraint task_rules_admin_says_why check (queue <> 'admin' or length(btrim(coalesce(admin_only, ''))) >= 5);
