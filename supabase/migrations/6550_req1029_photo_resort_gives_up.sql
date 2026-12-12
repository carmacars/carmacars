-- 6550 (REQ-1029, REQ-807 "The server's own AI does not burn the CPU on calls that keep timing out"; the Dec 12 live audit
-- found 20+ photo_sort calls a day that failed on a timeout). Cause: a photo filed as "Other detail" is sorted again
-- (photo_resort, 2780); when the model gave no answer the worker reported "deferred" and the job was queued again an hour
-- later with its try given back, for ever. Every such photo asked the AI 24 times a day.
-- Now a deferred sort waits longer each time (1, 2, 4 and 8 hours) and after the 5th deferral it gives up: the photo
-- stays filed as it is (resort decision "unsure", why "gave_up"), as when the model cannot say. The website no longer asks
-- any AI for photo work while no provider serves it (listing-worker.ts, listing-sort.ts), so those jobs end at once.
-- Patched from the live definition (a database built from every migration).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6550: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select from pg_temp.patch_fn('app.worker_listing_result_pre2840(uuid,jsonb)'::regprocedure,
  $o$    if v_res ->> 'decision' = 'deferred' then
      -- the model may not be asked now: again in an hour
      update listing_jobs set status = 'queued', attempts = greatest(attempts - 1, 0), next_attempt_at = now() + interval '1 hour',
             locked_at = null, locked_by = null, finished_at = null, error = null
       where id = p_job and not exists$o$,
  $n$    if v_res ->> 'decision' = 'deferred' and coalesce((j.input ->> 'deferred')::integer, 0) >= 4 then
      -- REQ-1029 (6550): the 5th deferral gives up; the photo stays filed as it is
      update vehicle_photos set resort = jsonb_build_object('decision', 'unsure', 'why', 'gave_up', 'spec', app.photo_spec(), 'at', now()) where id = ph.id;
      return r;
    end if;
    if v_res ->> 'decision' = 'deferred' then
      -- the model may not be asked now: again after 1, 2, 4, then 8 hours (REQ-1029, 6550)
      update listing_jobs set status = 'queued', attempts = greatest(attempts - 1, 0),
             input = coalesce(input, '{}'::jsonb) || jsonb_build_object('deferred', coalesce((j.input ->> 'deferred')::integer, 0) + 1),
             next_attempt_at = now() + make_interval(hours => (2 ^ coalesce((j.input ->> 'deferred')::integer, 0))::integer),
             locked_at = null, locked_by = null, finished_at = null, error = null
       where id = p_job and not exists$n$);
