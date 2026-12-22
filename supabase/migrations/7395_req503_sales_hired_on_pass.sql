-- 7395 (REQ-503; owner Dec 22: "applicants that pass the AI interview for sales should be hired automatically"): a remote Sales applicant
-- who passes the AI interview is hired with one-step Hire by itself again. This turns on hiring_auto_hire_sales (off since 5509, REQ-674).
-- The pass mark stays hiring_auto_hire_mark (80). Field and other roles keep the live call. No applicant is hired by this migration: the
-- hiring job hires the ones who pass from now on.
-- SCHEMA_MARKER 7395. No applied migration is edited.
alter table program_settings alter column hiring_auto_hire_sales set default true;
update program_settings set hiring_auto_hire_sales = true where effective_from = (select max(effective_from) from program_settings);
comment on column program_settings.hiring_auto_hire_sales is 'Hiring (1060, 2590; off since 5509, on again 7395, REQ-503): when on, an applicant of a remote Sales role who passes the AI interview is hired with one-step Hire by itself. Off: they book the live call before the Wednesday townhall.';
