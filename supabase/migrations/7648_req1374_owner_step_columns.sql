-- REQ-1374 (the owner, Dec 25 2026): the columns behind the owner's steps: each step in the owner's words, whose turn it is and
-- since when, and the reminders. Only the columns: the tables are locked for an instant. 7651 fills and uses them.
alter table owner_stage_defs
  add column owner_label  text check (owner_label is null or char_length(owner_label) between 3 and 80),
  add column owner_why    text check (owner_why is null or char_length(owner_why) <= 300),
  add column promise_days integer not null default 3 check (promise_days between 1 and 30);
comment on column owner_stage_defs.owner_label is 'REQ-1374 (7648): the step as the owner reads it, a thing to do ("Sign your agreements"), not the finished state.';
comment on column owner_stage_defs.owner_why is 'REQ-1374 (7648): why the step is needed, one line for the owner.';
comment on column owner_stage_defs.promise_days is 'REQ-1374 (7648): business days this step may wait on CarmaCars before the owner is told it is late and the Admins are alerted.';
alter table owner_pipeline
  add column turn_since timestamptz,
  add column remind_step      text,
  add column remind_since     timestamptz,
  add column reminders        integer not null default 0 check (reminders >= 0),
  add column last_reminder_at timestamptz;
comment on column owner_pipeline.turn_since is 'REQ-1374 (7648): since when the step waits on the one it waits on now. stage_since is the whole step; a step can pass from the owner to us (documents uploaded, then checked).';
comment on column owner_pipeline.remind_step is 'REQ-1374 (7648): the step that waits on the owner now, with the reminders counted from remind_since; empty while it waits on CarmaCars.';
alter table program_settings
  add column owner_step_reminder_days integer[] not null default array[2, 5, 10] check (cardinality(owner_step_reminder_days) between 1 and 6);
comment on column program_settings.owner_step_reminder_days is 'REQ-1374 (7648): the days after a step becomes the owner''s turn when a reminder goes by itself (2, 5 and 10).';
alter table program_settings add column owner_step_reminders_from timestamptz not null default now();
comment on column program_settings.owner_step_reminders_from is 'REQ-1374 (7648): only a step that became the owner''s after this moment (the day this went live) is reminded by itself: nobody who had been idle for weeks is written to because of the deploy.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);
