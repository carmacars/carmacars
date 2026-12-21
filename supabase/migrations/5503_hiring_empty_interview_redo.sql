-- Dec 4 (applicant Jan Triston, via OnlineJobs, "the form gave me no AI interview prompt"). Two causes found:
--  1. His Fleet application passed the screening (78) and was referred to Sales by the blanket referral (off since 5500), so no
--     AI interview was offered. The 5500 button "send a fresh AI interview" covers him.
--  2. His Sales application did get the link, but the page sent "no answer" for all 12 questions (the question timers ran out
--     with nothing recorded: the camera or microphone never worked, or the page was left open). The AI scored 20 of 100 and the
--     decline email went by itself. An interview with no recorded answer says nothing about the applicant: it is redone once, with
--     a fresh link and the redo email, instead of being decided.
-- A second empty interview is decided as before. Applications decided by an empty interview in the last 30 days are redone too.
-- No applied migration is edited: app.hiring_ai_auto_decide is wrapped.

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

create function app.hiring_ai_empty_redo(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  x record;
  n integer := 0;
begin
  for x in select j.id from job_applications j join ai_interviews i on i.application_id = j.id
            where i.state = 'scored' and i.scored_at > p_now - interval '30 days' and j.hired_user_id is null and j.purged_at is null
              and j.status in ('interviewed', 'rejected', 'declined', 'referred')
              and not exists (select 1 from ai_interview_history h where h.application_id = j.id)
              and not exists (select 1 from ai_interview_answers w where w.interview_id = i.id and w.kind = 'question' and w.mode is distinct from 'none')
              and exists (select 1 from ai_interview_answers w where w.interview_id = i.id and w.kind = 'question')
            order by i.scored_at limit 20 loop
    begin
      perform app.hiring_ai_redo(app.system_admin(), jsonb_build_object('id', x.id));
      update job_applications set note = concat_ws(E'\n', note, 'Fresh AI interview (5503): the first one had no recorded answer, so it was not decided.') where id = x.id;
      n := n + 1;
    exception when others then raise warning 'empty interview redo %: %', x.id, sqlerrm;
    end;
  end loop;
  return n;
end $$;

alter function app.hiring_ai_auto_decide(timestamptz) rename to hiring_ai_auto_decide_pre5503;
create function app.hiring_ai_auto_decide(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer := 0;
begin
  begin n := app.hiring_ai_empty_redo(p_now); exception when others then raise warning 'empty interview redo: %', sqlerrm; end;
  return n + app.hiring_ai_auto_decide_pre5503(p_now);
end $$;
select pg_temp.copy_grants('app.hiring_ai_auto_decide(timestamptz)'::regprocedure, 'app.hiring_ai_auto_decide_pre5503(timestamptz)'::regprocedure);

revoke all on function app.hiring_ai_empty_redo(timestamptz), app.hiring_ai_auto_decide_pre5503(timestamptz) from public, anon, authenticated;
grant execute on function app.hiring_ai_empty_redo(timestamptz), app.hiring_ai_auto_decide_pre5503(timestamptz) to service_role;
