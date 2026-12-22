-- 7390 (REQ-1210): open field jobs that still send staff to the old company address.
-- Cause: field_jobs.place is copied from program_settings.company_address when the job is made (app.field_jobs_sync,
-- 0151) and only follows it while the booking moves. 7240 changed the company address, so the open jobs at "our
-- location" kept 2967 Dundas St W while the renter was told 1571 The Queensway.
-- Repair: every job still waiting to start (scheduled or acknowledged) whose place is the old address moves to the
-- address on file; its auto place moves too, so a later booking change keeps it right. The place update tells the
-- assigned person (field_jobs_notify, 0023). Jobs already under way are left alone.
update field_jobs j
   set place = (app.settings()).company_address,
       auto_place = case when j.auto_place like '%2967 Dundas St W%' then (app.settings()).company_address else j.auto_place end
 where j.status in ('scheduled', 'acknowledged')
   and j.place like '%2967 Dundas St W%'
   and nullif(btrim((app.settings()).company_address), '') is not null
   and (app.settings()).company_address not like '%2967 Dundas St W%';
