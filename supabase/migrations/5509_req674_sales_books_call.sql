-- 5509 (REQ-674; owner Dec 4: "Just do them"): every role, Sales too, does the AI interview and then books the live call before the
-- Wednesday townhall. Sales is no longer hired by itself on a pass: hiring_auto_hire_sales defaults to off and is turned off.
-- (5504 made the pass path, the Wednesday slots and the call invitation follow this setting.)
alter table program_settings alter column hiring_auto_hire_sales set default false;
update program_settings set hiring_auto_hire_sales = false where hiring_auto_hire_sales;
comment on column program_settings.hiring_auto_hire_sales is 'Hiring (1060, 2590; off since 5509, REQ-674): when on, an applicant of a remote Sales role who passes the AI interview is hired with one-step Hire by itself. Off: they book the live call before the Wednesday townhall, like every other role.';
