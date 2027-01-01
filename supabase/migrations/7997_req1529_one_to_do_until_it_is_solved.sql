-- REQ-1529: on the live site (Jan 1) the same "Pickup not recorded", "Car presumed out" and "not back" To dos, with their
-- alerts, were made again every hour for the same bookings. The sweep merges one booking's To dos about one problem into the
-- one that ranks first (app.todo_family_rank) and cancels the rest; the next run of the job that raises them looked only for
-- its own open To do, found none, and made it again. Now a To do that the sweep would merge is not made at all.
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '% no longer contains: %', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. every To do is raised here: one that ranks the same or higher for the booking's problem is open, so that one is the To do
--    (two jobs raise "car presumed out" under two keys: the sweep closed the newer one every hour as well)
select pg_temp.patch_fn('app.raise_task(text,text,text,uuid,uuid,uuid,uuid,text,uuid,timestamptz,text,text,text,uuid,text)'::regprocedure,
  $q$  v_b uuid := coalesce(p_booking, case when p_related_table = 'bookings' then p_related_id end);
begin$q$,
  $q$  v_b uuid := coalesce(p_booking, case when p_related_table = 'bookings' then p_related_id end);
  v_open uuid;
begin
  if p_booking is not null then   -- 7997
    select t.id into v_open from bookings b join tasks t on t.booking_id = b.id and t.status in ('open', 'in_progress', 'waiting')
     where b.id = p_booking and app.todo_family_rank(t.task_type, b.status::text) <= app.todo_family_rank(p_type, b.status::text)
     order by app.todo_family_rank(t.task_type, b.status::text), t.created_at limit 1;
    if v_open is not null then return v_open; end if;
  end if;$q$);

-- 2. past its return the Admin's To do says all of it: not the fleet's too in the same minute
do $$
declare d text := pg_get_functiondef('app.job_presumed_out(timestamptz)'::regprocedure); v text;
begin
  v := replace(d, '    perform app.raise_task(p_type => ''pickup_unrecorded'', p_queue', '    if r.return_at > p_now then   -- 7997
    perform app.raise_task(p_type => ''pickup_unrecorded'', p_queue');
  if v = d or position('    if r.return_at <= p_now then' in v) = 0 then raise exception '7997: job_presumed_out reads differently now'; end if;
  execute replace(v, '    if r.return_at <= p_now then', '    else');
end $$;

-- 3. data health, "Jobs and their alerts": any To do the site closed by itself and made again, three
-- times in six hours (not one closed because staff answered: a second missed call is a new matter)
select pg_temp.patch_fn('app.job_alert_faults(timestamptz)'::regprocedure, $q$  select 'uncovered', j.id,$q$,
  $q$  select 'made_again', (array_agg(t.id order by t.created_at desc))[1],
         format('%s: this To do closed and was made again %s times in six hours', left((array_agg(t.title order by t.created_at desc))[1], 100), count(*)),
         coalesce((select '/admin/bookings/' || b.booking_number from bookings b where b.id = (array_agg(t.booking_id order by t.created_at desc))[1]), '/admin/tasks')
    from tasks t where t.dedupe_key is not null and t.created_at > p_now - interval '6 hours' and t.created_at <= p_now and t.status = 'cancelled'
     and (t.completion_note ~ '^(Merged|Duplicate|Closed by itself)' or t.completion_note like '%: closed by itself' and t.completion_note not like 'Staff already%')
   group by t.dedupe_key having count(*) >= 3
  union all
  select 'uncovered', j.id,$q$);
select pg_temp.patch_fn('app.data_health(timestamptz)'::regprocedure, $q$or an alert sent after the event'$q$,
  $q$an alert sent after the event, or a To do that is made again and again'$q$);
comment on function app.job_alert_faults(timestamptz) is 'What is wrong with jobs and alerts (7928); a To do made again and again (7997)';
