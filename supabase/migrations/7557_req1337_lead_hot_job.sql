-- 7557 (REQ-1337): the leads that are hot at the deploy are noted without an alert, then the job of 7556 runs every minute.
insert into app.lead_hot (lead_id, hot_at, seen_at, due, sig)
select h.lead_id, now(), now(), false, 'deploy' from app.lead_heat(null) h where h.hot
on conflict (lead_id) do nothing;
insert into app.lead_hot_run (ran_at) values (now()) on conflict (id) do nothing;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-lead-hot', '* * * * *', 'select app.job_lead_hot()');
  end if;
end $$;
