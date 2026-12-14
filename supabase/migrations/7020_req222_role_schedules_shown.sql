-- 7020 (REQ-222). The owner (early Nov): the customer service, Finance and Fleet schedules ("6 days a week ... 8am to 6pm.
-- Your day off is every tuesday", "Monday Wednesday and Friday as well as every 10th and 15th ... 10am to 7pm", "6 days a
-- week, Sunday off ... 11am to 9pm Toronto time", breaks at their discretion). 1502 stored them (staff_schedules) and uses
-- them for clock-in, lateness and the duty board. They were not shown where a person learns their schedule:
--   1. app.staff_schedule_words(fn, user): the schedule in words, from the person's own schedule or else the role's
--      ("6 days a week, Tuesday off, 8:00 am to 6:00 pm Toronto time. Breaks are at your discretion."). Null for a function
--      with no stored schedule (Sales, field).
--   2. The careers page of a role (public.hiring_role_public) gives it as `schedule`; the page shows it under Hours.
--   3. The staff agreement (app.staff_agreement_prepare): the VA agreement's Coverage Hours start from it.
--   4. The staff Welcome page (app.staff_welcome) gives it as `schedule`.
--   5. The hired email (applicant_hired, through app.hiring_emit) carries it as {{schedule}}.
-- No applied migration is edited: the three functions are wrapped (suffix _pre7020).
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

-- ================================================================ 1. the words
create function app.staff_schedule_words(p_fn text, p_user uuid default null) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  with s as (select * from app.staff_schedule_of(p_user, p_fn) x where x.id is not null),
       d(n, name) as (values (1, 'Monday'), (2, 'Tuesday'), (3, 'Wednesday'), (4, 'Thursday'), (5, 'Friday'), (6, 'Saturday'), (7, 'Sunday')),
       w as (select s.*,
                    (select array_agg(d.name order by d.n) from d where d.n = any (s.weekdays)) as on_days,
                    (select array_agg(d.name order by d.n) from d where d.n <> all (s.weekdays)) as off_days,
                    (select array_agg('the ' || m || case when m % 100 between 11 and 13 then 'th' when m % 10 = 1 then 'st' when m % 10 = 2 then 'nd'
                                                          when m % 10 = 3 then 'rd' else 'th' end order by m) from unnest(s.month_days) m) as on_month
               from s)
  select concat_ws(', ',
           case when cardinality(w.weekdays) = 7 then 'Every day'
                when cardinality(w.weekdays) >= 5 then cardinality(w.weekdays) || ' days a week, ' || app.words_and(w.off_days) || ' off'
                when cardinality(w.weekdays) > 0 then app.words_and(w.on_days) end,
           case when cardinality(w.month_days) > 0 then case when cardinality(w.weekdays) > 0 then 'plus ' else '' end || app.words_and(w.on_month) || ' of each month' end,
           trim(to_char(w.start_time, 'FMHH12:MI am')) || ' to ' || trim(to_char(w.end_time, 'FMHH12:MI am')) || ' Toronto time',
           case when w.extra_days_per_week > 0 then 'up to ' || w.extra_days_per_week || ' extra day' || case when w.extra_days_per_week > 1 then 's' else '' end || ' a week with overflow work' end)
         || '. Breaks are at your discretion.'
    from w
$$;
comment on function app.staff_schedule_words(text, uuid) is 'REQ-222 (7020): a staff schedule in words (the person''s own, else the role''s, 1502); null when the function has none.';

-- ================================================================ 2. the careers page
alter function public.hiring_role_public(text) rename to hiring_role_public_pre7020;
create function public.hiring_role_public(p_slug text) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select r || jsonb_build_object('schedule', (select app.staff_schedule_words(h.va_function::text) from hiring_roles h where h.slug = p_slug and h.active))
    from public.hiring_role_public_pre7020(p_slug) r
   where r is not null
$$;
select pg_temp.copy_grants('public.hiring_role_public(text)'::regprocedure, 'public.hiring_role_public_pre7020(text)'::regprocedure);
revoke all on function public.hiring_role_public_pre7020(text) from public, anon, authenticated;

-- ================================================================ 3. the staff agreement
alter function app.staff_agreement_prepare(uuid, uuid) rename to staff_agreement_prepare_pre7020;
create function app.staff_agreement_prepare(p_by uuid, p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  r jsonb := app.staff_agreement_prepare_pre7020(p_by, p_user);
  v_words text := app.staff_schedule_words((select sp.va_function::text from staff_profiles sp where sp.user_id = p_user), p_user);
begin
  if v_words is not null and jsonb_typeof(r -> 'defaults') = 'object' then
    r := jsonb_set(r, '{defaults,coverage}', to_jsonb(rtrim(split_part(v_words, '. Breaks', 1), '.')));
  end if;
  return r;
end $$;
select pg_temp.copy_grants('app.staff_agreement_prepare(uuid,uuid)'::regprocedure, 'app.staff_agreement_prepare_pre7020(uuid,uuid)'::regprocedure);

-- ================================================================ 4. the Welcome page
alter function app.staff_welcome(uuid) rename to staff_welcome_pre7020;
create function app.staff_welcome(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  -- one function: its words; several: each named ("Customer service: ... Fleet: ...")
  select v || jsonb_build_object('schedule', (
           select case when count(*) = 1 then min(x.words)
                       else string_agg(case x.f when 'cs' then 'Customer service' when 'fleet' then 'Fleet' when 'finance' then 'Finance' else initcap(x.f) end
                                       || ': ' || x.words, ' ' order by x.f) end
             from (select f, app.staff_schedule_words(f, p_user) as words
                     from staff_profiles sp cross join unnest(sp.functions) f where sp.user_id = p_user) x
            where x.words is not null))
    from app.staff_welcome_pre7020(p_user) v
$$;
select pg_temp.copy_grants('app.staff_welcome(uuid)'::regprocedure, 'app.staff_welcome_pre7020(uuid)'::regprocedure);

-- ================================================================ 5. the hired email
alter function app.hiring_emit(text, job_applications, jsonb, text) rename to hiring_emit_pre7020;
create function app.hiring_emit(p_code text, a job_applications, p_extra jsonb default '{}'::jsonb, p_dedupe text default null) returns bigint
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  return app.hiring_emit_pre7020(p_code, a, coalesce(p_extra, '{}'::jsonb) || case when p_code = 'applicant_hired'
    then jsonb_build_object('schedule', coalesce((select app.staff_schedule_words(h.va_function::text) from hiring_roles h where h.id = a.role_id), '')) else '{}'::jsonb end, p_dedupe);
end $$;
select pg_temp.copy_grants('app.hiring_emit(text,job_applications,jsonb,text)'::regprocedure, 'app.hiring_emit_pre7020(text,job_applications,jsonb,text)'::regprocedure);

revoke all on function app.staff_schedule_words(text, uuid) from public, anon, authenticated;
grant execute on function app.staff_schedule_words(text, uuid) to service_role;

-- the hired email's new variable, in the catalogue
update notification_catalogue set variables = variables || '[{"name":"schedule","type":"string"}]'::jsonb
 where code = 'applicant_hired' and not variables @> '[{"name":"schedule"}]'::jsonb;
revoke all on function app.staff_welcome_pre7020(uuid), app.staff_agreement_prepare_pre7020(uuid, uuid), app.hiring_emit_pre7020(text, job_applications, jsonb, text)
  from public, anon, authenticated;
grant execute on function app.staff_welcome_pre7020(uuid), app.staff_agreement_prepare_pre7020(uuid, uuid), app.hiring_emit_pre7020(text, job_applications, jsonb, text)
  to service_role;
