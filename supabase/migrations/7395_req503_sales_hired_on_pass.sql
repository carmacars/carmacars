-- 7395 (REQ-503; owner Dec 22: "applicants that pass the AI interview for sales should be hired automatically"): a Sales applicant, remote or
-- in person, who passes the AI interview is hired with one-step Hire by itself again (hiring_auto_hire_sales, off since 5509, REQ-674).
-- The bar stays hiring_auto_hire_mark (80). Field and every other role keep the live call.
-- SCHEMA_MARKER 7395. No applied migration is edited.

-- 1. Turning the setting on hires nobody from the past: public.server_hire_auto_due takes every waiting outcome "hire", also one written before
--    5509 turned the setting off. Those people wait for a person's decision (outcome live_call, as 2680 did for the other roles).
update hiring_ai_outcomes o set outcome = 'live_call'
 where o.outcome = 'hire' and not exists (select 1 from hiring_auto_hires h where h.application_id = o.application_id)
   and exists (select 1 from job_applications a where a.id = o.application_id and a.hired_user_id is null);

-- 2. One applicant the owner decided not to hire (Dec 22), whose AI interview may still be open: never hired by itself, whatever the score.
--    A row here is what server_hire_auto_due skips. It sends nothing and changes nothing on the application; an Admin can still decide by hand.
insert into hiring_auto_hires (application_id, score, mark, ok, error, done_at)
select a.id, 0, 80, false, 'Owner decision Dec 22: not hired by itself', now()
  from job_applications a where a.id = 'f5588f52-ad5a-41d7-a183-8f210ddb2da0' and a.hired_user_id is null
on conflict (application_id) do nothing;

-- 3. The setting: on from today's row on (older rows stay as they were)
alter table program_settings alter column hiring_auto_hire_sales set default true;
update program_settings set hiring_auto_hire_sales = true
 where effective_from >= (select max(s.effective_from) from program_settings s where s.effective_from <= app.local_date(now()));
comment on column program_settings.hiring_auto_hire_sales is 'Hiring (1060, 2590; off from 5509, on again from 7395, REQ-503): when on, a Sales applicant (remote or in person) who passes the AI interview is hired with one-step Hire by itself. Off: they book the live call before the Wednesday townhall, like every other role.';
