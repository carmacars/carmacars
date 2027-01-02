-- 8039 (REQ-1371, live fault Jan 1 2027: 35 return photos of one rental stayed under Other for hours): photos were sorted only right after an
-- upload or when staff opened the report, and the first failed AI answer ended the run. Now the five-minute tick sorts what is left of the last
-- 14 days, 8 photos at a time, through the job that reads IDs (/api/jobs/id-review). A photo that fails is asked again after 1, 4, 9 and 16 hours
-- (5 times at most), then it stays under Other for a person to move. The daily limit of 600 questions holds. Changes no photo by itself.
set local check_function_bodies = off;
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '8039: % is not where it was: %', p_sig, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.handover_photo_waits(p condition_report_photos) returns boolean
language sql stable set search_path to 'public', 'app', 'pg_temp' as $$
  select p.angle is null and p.shot = 'other' and p.sort_tries < 5
     and (p.sort_tried_at is null or p.sort_tried_at < now() - interval '1 hour' * p.sort_tries * p.sort_tries)
$$;
select pg_temp.patch_fn('public.server_handover_unsorted(uuid)'::regprocedure, $o$and p.angle is null and p.shot = 'other'$o$, $n$and app.handover_photo_waits(p)$n$);

-- left from a run that failed or never ran: 10 minutes after the upload, so that the run behind the person is done
create function app.handover_sort_left(p_limit integer) returns setof condition_report_photos
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select p.* from condition_reports c join condition_report_photos p on p.condition_report_id = c.id
   where c.performed_at > now() - interval '14 days' and c.booking_id is not null and c.kind in ('pickup', 'return', 'swap_out', 'swap_in')
     and p.taken_at < now() - interval '10 minutes' and app.handover_photo_waits(p)
   order by p.sort_tries, p.taken_at, p.seq limit p_limit
$$;
create function public.server_handover_sort_left(p_limit integer) returns jsonb
language sql security definer set search_path to 'public', 'app', 'pg_temp' as $$
  -- the model and its switch as for one booking, with the photos of all of them
  select public.server_handover_unsorted(null) || jsonb_build_object('photos',
    coalesce((select jsonb_agg(jsonb_build_object('bucket', x.storage_bucket, 'path', x.storage_path) order by x.sort_tries, x.taken_at, x.seq) from app.handover_sort_left(p_limit) x), '[]'::jsonb))
$$;
create function public.server_handover_try(p_path text) returns void
language sql security definer set search_path to 'public', 'app', 'pg_temp' as $$
  update condition_report_photos set sort_tries = sort_tries + 1, sort_tried_at = now() where storage_path = p_path and angle is null and shot = 'other'
$$;
-- wrapped like 8004 to 8034, which each put a new function around this one
alter function app.server_jobs_due() rename to server_jobs_due_pre8039;
create function app.server_jobs_due() returns jsonb
language sql security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select app.server_jobs_due_pre8039() || case when exists (select 1 from app.handover_sort_left(1)) and public.server_handover_unsorted(null) ->> 'model' is not null then '{"id_review": true}'::jsonb else '{}'::jsonb end $$;
revoke all on function app.server_jobs_due(), app.server_jobs_due_pre8039() from public, anon, authenticated;
grant execute on function app.server_jobs_due(), app.server_jobs_due_pre8039() to service_role;

revoke all on function app.handover_photo_waits(condition_report_photos), app.handover_sort_left(integer), public.server_handover_sort_left(integer), public.server_handover_try(text) from public, anon, authenticated;
grant execute on function app.handover_photo_waits(condition_report_photos), app.handover_sort_left(integer), public.server_handover_sort_left(integer), public.server_handover_try(text) to service_role;

-- last: the table is locked only for an instant
alter table condition_report_photos add column sort_tries smallint not null default 0, add column sort_tried_at timestamptz;
comment on column condition_report_photos.sort_tries is '8039 (REQ-1371): how often the site tried to sort this photo into its angle (at most 5).';
comment on column condition_report_photos.sort_tried_at is '8039 (REQ-1371): the last try.';
