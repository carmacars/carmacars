-- 5506 (REQ-366; Dec 4 gap list): a passed applicant who has not booked the call gets ONE follow-up, never two.
-- "Passed" is an application that was invited (the screening passed, or the AI interview passed and the call link went out) and
-- has no slot after 48 hours. The follow-up is the booking invitation again (the same email, so no new template): it goes once,
-- keyed applicant_invited:<id>:followup. Applicants still owed their AI interview are chased by 5161, not here.
-- No applied migration is edited: app.job_hiring is wrapped.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

create function app.hiring_book_followup(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a job_applications;
  n integer := 0;
begin
  for a in select j.* from job_applications j
            where j.status = 'invited' and j.slot_id is null and j.purged_at is null and not coalesce(j.waiting_for_day, false)
              and j.invited_at is not null and j.invited_at < p_now - interval '48 hours' and j.invited_at > p_now - interval '30 days'
              and nullif(btrim(coalesce(j.email, '')), '') is not null and not app.email_is_test(j.email)
              and (not exists (select 1 from ai_interviews i where i.application_id = j.id) or exists (select 1 from ai_interviews i where i.application_id = j.id and i.live_call_at is not null))
              and not exists (select 1 from app_events e where e.entity_id = j.id and e.code = 'applicant_invited' and e.dedupe_key like '%:followup')
            order by j.invited_at limit 50 for update of j skip locked loop
    perform app.hiring_emit('applicant_invited', a, app.hiring_invite_vars(a), 'applicant_invited:' || a.id || ':followup');
    insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (null, 'hiring_book_followup', 'job_applications', a.id::text, '{}'::jsonb);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function app.hiring_book_followup(timestamptz) from public, anon, authenticated;
grant execute on function app.hiring_book_followup(timestamptz) to service_role;

alter function app.job_hiring(timestamptz) rename to job_hiring_pre5506;
create function app.job_hiring(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.job_hiring_pre5506(p_now);
  n integer := 0;
begin
  begin n := app.hiring_book_followup(p_now); exception when others then raise warning 'hiring book followup: %', sqlerrm; end;
  return coalesce(v, '{}'::jsonb) || jsonb_build_object('book_followups', n);
end $$;
select pg_temp.copy_grants('app.job_hiring(timestamptz)'::regprocedure, 'app.job_hiring_pre5506(timestamptz)'::regprocedure);
revoke all on function app.job_hiring_pre5506(timestamptz) from public, anon, authenticated;
grant execute on function app.job_hiring_pre5506(timestamptz) to service_role;
