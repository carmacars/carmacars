-- REQ-1529: two more To do titles nobody would write were read on the live site on Jan 1 after 7994: "Opening checks, 2027-01-01"
-- and "Other at 10:00 am: ...". 7994 cleaned what goes through an alert; a To do's own title and detail were not cleaned.
-- Now every To do is, whichever function makes it, and data health names an open To do whose title is still code.
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '% no longer contains: %', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. the time and date part of app.alert_plain (7994) stands alone: one rule, for alerts and To dos
create function app.plain_times(p_text text) returns text language plpgsql immutable set search_path = pg_catalog as $$
declare v text := p_text; d text;
begin
  v := regexp_replace(v, '(^|[^0-9:])0([1-9]:[0-5][0-9] ?[AaPp][Mm]\M)', '\1\2', 'g');
  v := regexp_replace(v, '([0-9]:[0-5][0-9]) ?A[Mm]\M', '\1 am', 'g');
  v := regexp_replace(v, '([0-9]:[0-5][0-9]) ?P[Mm]\M', '\1 pm', 'g');
  for d in select distinct m[2] from regexp_matches(v, '(^|[\s("])(20[0-9]{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01]))(?=[ .,;:)]|$)', 'g') m loop
    begin v := regexp_replace(v, '(^|[\s("])' || d || '(?=[ .,;:)]|$)', '\1' || to_char(d::date, 'Mon FMDD, YYYY'), 'g'); exception when others then null; end;
  end loop;
  return v;
end $$;
revoke all on function app.plain_times(text) from public, anon, authenticated;
grant execute on function app.plain_times(text) to service_role;
comment on function app.plain_times(text) is 'A time and a date as a person writes them: 3:00 pm, Jan 1, 2027 (REQ-1529, 7999).';
do $$
declare d text := pg_get_functiondef('app.alert_plain(text)'::regprocedure); a integer; b integer;
begin
  a := position($q$  v := regexp_replace(v, '(^|[^0-9:])0([1-9]$q$ in d); b := position($q$  if v ~ '^[a-z]+( |$)' then$q$ in d);
  if a = 0 or b < a then raise exception '7999: app.alert_plain reads differently now'; end if;
  execute replace(left(d, a - 1) || '  v := app.plain_times(v);' || E'\n' || substr(d, b), 'declare v text := btrim(p_text); d text;', 'declare v text := btrim(p_text);');
end $$;

-- 2. every To do, from app.raise_task or any other insert or update. A crash report keeps its error as it came. A detail is
--    touched only when it holds a raw date or "09:00": many jobs compare the detail they wrote with the one they would write.
create function app.task_plain_words() returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  new.title := app.plain_times(new.title);
  if new.detail ~ '(^|[\s("])20[0-9]{2}-[01][0-9]-[0-3][0-9]|(^|[^0-9:])0[1-9]:[0-5][0-9] ?[AaPp][Mm]' then new.detail := app.plain_times(new.detail); end if;
  return new;
end $$;
revoke all on function app.task_plain_words() from public, anon, authenticated;
grant execute on function app.task_plain_words() to service_role;
create trigger y_task_plain_words before insert or update of title, detail on public.tasks
  for each row when (new.task_type is distinct from 'site_alert') execute function app.task_plain_words();

-- the four jobs whose lines can hold somebody else's words (a caller, an insurer, a campaign name) compare them the same way
select pg_temp.patch_fn(p.oid::regprocedure, x.old, x.new)
  from (values ('agent_promise_sweep', 'left(v_list, 6000)', 'left(app.plain_times(v_list), 6000)'),
               ('insurer_call_todo', $q$  if nullif(btrim(coalesce(p_lines, '')), '') is null then return null; end if;$q$,
                $q$  if nullif(btrim(coalesce(p_lines, '')), '') is null then return null; end if;
  p_lines := app.plain_times(p_lines);$q$),
               ('marketing_email_check', 'v_list, 2000)', 'app.plain_times(v_list), 2000)'), ('marketing_email_check', 'left(v_list, 1900)', 'left(app.plain_times(v_list), 1900)'),
               ('missed_call_person', 'position(v_line in', 'position(app.plain_times(v_line) in'), ('missed_call_person', $q$|| v_line, 4000)$q$, $q$|| app.plain_times(v_line), 4000)$q$)) x(fn, old, new)
  join pg_proc p on p.proname = x.fn and p.pronamespace = 'app'::regnamespace;

-- 3. the two titles, where they are made
select pg_temp.patch_fn('app.job_word(text)'::regprocedure, $q$when 'tracker_removal' then 'Tracker removal'$q$, $q$when 'tracker_removal' then 'Tracker removal' when 'other' then 'Job'$q$);
select pg_temp.patch_fn('app.job_ops_watch(timestamptz)'::regprocedure, $q$format('Opening checks, %s', v_day)$q$, $q$format('Opening checks, %s', to_char(v_day, 'FMDy, Mon FMDD'))$q$);
select pg_temp.patch_fn('app.job_ops_watch(timestamptz)'::regprocedure, $q$format('Closing checks, %s', v_day)$q$, $q$format('Closing checks, %s', to_char(v_day, 'FMDy, Mon FMDD'))$q$);

-- 4. data health, "Jobs and their alerts": an open To do the site made whose title still holds a raw date, a field name or a bare "Other"
select pg_temp.patch_fn('app.job_alert_faults(timestamptz)'::regprocedure, $q$  select 'uncovered', j.id,$q$,
  $q$  select 'odd_title', t.id, format('"%s": this To do title is not written for a person', left(t.title, 100)), '/admin/tasks'
    from tasks t where t.status in ('open', 'in_progress', 'waiting') and t.created_by is null and t.task_type is distinct from 'site_alert'
     and (t.title ~ '20[0-9]{2}-[01][0-9]-[0-3][0-9]' or t.title ~ '(^|[ (])[a-z]+(_[a-z]+)+([ ,:;)]|\.( |$)|$)' or t.title ~ '(^|[:,] )Other( at |[:,]|$)')
  union all
  select 'uncovered', j.id,$q$);
select pg_temp.patch_fn('app.data_health(timestamptz)'::regprocedure, $q$an alert sent after the event, or a To do that is made again and again'$q$,
  $q$an alert sent after the event, a To do that is made again and again, or a To do title that is not plain words'$q$);

-- 5. the ones open now
update tasks set title = regexp_replace(title, '^Other at ', 'Job at ') where status in ('open', 'in_progress', 'waiting') and task_type is distinct from 'site_alert'
   and (title ~ '(^|[ (])20[0-9]{2}-[01][0-9]-[0-3][0-9]|(^|[^0-9:])0[1-9]:[0-5][0-9] ?[AaPp][Mm]' or title ~ '^Other at ' and created_by is null);
