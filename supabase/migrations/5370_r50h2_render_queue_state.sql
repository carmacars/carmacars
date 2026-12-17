-- 5370 (REQ-144, REQ-005, REQ-001): why the studio renders are queued and nothing completes, shown live.
-- The owner (Nov 28 22:21): "The AI-generated photos of the correct angles are still not being done yet. I'm kind of confused
-- why this hasn't been implemented." Live (connector photo_standard, Nov 29 03:20 UTC): 60 cars, every car's r48.done 0, 46
-- render steps queued, 24 of them due, 0 flagged, no render result since Nov 28 08:29 UTC, Gemini 127 image calls of 2000.
-- Nothing in the site said why: a held step leaves no trace (the claim's "held" answer is only in the worker's HTTP reply),
-- the job that tops up the queue (app.job_photo_r48) says "full or waiting for Gemini" to pg_cron only, and photo_standard
-- shows counts, not the reason.
--   1. app.listing_worker_seen: every claim of the listing worker (server tick, POST /api/jobs/listing) is stamped: when, how
--      many steps it took, how many studio steps, whether the photo budget held the photos. "The worker never asks" and
--      "the worker asks and gets nothing" are then told apart from the database alone.
--   2. app.photo_render_queue_state(): the render queue's state and its one blocking reason (switched off, the cost guard,
--      the photo budget, Gemini's daily limit, the worker not asking, steps claimed but never answered, the queue full of
--      steps that cannot run), with the numbers. In the connector's photo_standard (render_queue) and in ops-watch: an
--      Admin To do (photo_renders_stuck) while steps are due and no render result came for an hour; it closes by itself.
--   3. The database side is not the stall: on a fresh database with the live settings (batch 24, reserve 50, 2000 calls, a
--      10 USD photo budget) job_photo_r48 queues the views, the claim hands them out with their references and a passed
--      answer makes the view done and live (the test). The live stall is the worker not claiming (the server tick or the
--      route failing before its claim, which answered 500 with no trace: the route now logs it to site_errors) or the
--      photo budget holding the steps (spend of every provider today, 5080); section 2 names which.
-- The claim's body is now app.worker_claim_listing_jobs_pre5370 (the wrapper only stamps): a later patch_fn of the claim's
-- text targets worker_claim_listing_jobs_pre5370, not worker_claim_listing_jobs.
-- Tests: supabase/tests/99_render_queue_moves.sql. SCHEMA_MARKER 5370. Re-run safe.
set local check_function_bodies = off;

create or replace function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '5370: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $f$;

-- ================================================================ 1. every claim stamped
create table if not exists app.listing_worker_seen (
  id boolean primary key default true check (id),
  claimed_at timestamptz not null,
  worker text,
  jobs integer not null default 0,
  r45_jobs integer not null default 0,
  held_photos boolean not null default false,
  r45_claimed_at timestamptz
);
alter table app.listing_worker_seen enable row level security;
revoke all on app.listing_worker_seen from public, anon, authenticated;
comment on table app.listing_worker_seen is 'REQ-144 (5370): the last claim of the listing worker (POST /api/jobs/listing on the server tick): when, the steps it took, the studio steps among them and whether the photo budget held the photos; r45_claimed_at is the last claim that took a studio step.';

do $$
begin
  if to_regprocedure('app.worker_claim_listing_jobs_pre5370(text, integer, timestamptz)') is null then
    alter function app.worker_claim_listing_jobs(text, integer, timestamptz) rename to worker_claim_listing_jobs_pre5370;
  end if;
end $$;
create or replace function app.worker_claim_listing_jobs(p_worker text, p_limit integer default 4, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r jsonb := app.worker_claim_listing_jobs_pre5370(p_worker, p_limit, p_now); v_r45 integer;
begin
  -- the stamp never stops a claim: a failed write is dropped (the claim's jobs are handed out all the same)
  begin
  select count(*) into v_r45 from jsonb_array_elements(coalesce(r -> 'jobs', '[]'::jsonb)) e where e ->> 'kind' = 'photo_r45';
  insert into app.listing_worker_seen as s (id, claimed_at, worker, jobs, r45_jobs, held_photos, r45_claimed_at)
  values (true, p_now, left(p_worker, 60), jsonb_array_length(coalesce(r -> 'jobs', '[]'::jsonb)), v_r45, coalesce((r #>> '{held,photos}')::boolean, false),
          case when v_r45 > 0 then p_now end)
  on conflict (id) do update set claimed_at = excluded.claimed_at, worker = excluded.worker, jobs = excluded.jobs, r45_jobs = excluded.r45_jobs,
    held_photos = excluded.held_photos, r45_claimed_at = coalesce(excluded.r45_claimed_at, s.r45_claimed_at);
  exception when others then null;
  end;
  return r;
end $$;
do $$
declare g text;
begin
  revoke all on function app.worker_claim_listing_jobs(text, integer, timestamptz) from public, anon, authenticated;
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.worker_claim_listing_jobs_pre5370(text, integer, timestamptz)'::regprocedure, 'execute') then
      execute format('grant execute on function app.worker_claim_listing_jobs(text, integer, timestamptz) to %I', g);
    end if;
  end loop;
  revoke all on function app.worker_claim_listing_jobs_pre5370(text, integer, timestamptz) from public, anon, authenticated;
end $$;

-- ================================================================ 2. the render queue's state and its blocking reason
create or replace function app.photo_render_queue_state(p_now timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare ps program_settings := app.settings(app.local_date(p_now)); w app.listing_worker_seen; bud jsonb := app.listing_budget(p_now);
        v_due integer; v_waiting integer; v_next timestamptz; v_running integer; v_stale integer; v_nostep integer; v_queued integer;
        v_oldest timestamptz; v_result timestamptz; v_call timestamptz; v_left integer; v_paused boolean; v_room integer;
        v_spent bigint := coalesce((bud ->> 'photo_spent_microusd')::bigint, 0); v_state text; v_why text;
begin
  select * into w from app.listing_worker_seen where id;
  select count(*) filter (where j.status = 'queued' and j.next_attempt_at <= p_now),
         count(*) filter (where j.status = 'queued' and j.next_attempt_at > p_now),
         min(j.next_attempt_at) filter (where j.status = 'queued' and j.next_attempt_at > p_now),
         count(*) filter (where j.status = 'running'),
         count(*) filter (where j.status = 'running' and j.locked_at < p_now - make_interval(mins => ps.listing_job_lock_minutes)),
         min(j.next_attempt_at) filter (where j.status = 'queued' and j.next_attempt_at <= p_now)
    into v_due, v_waiting, v_next, v_running, v_stale, v_oldest
    from listing_jobs j where j.kind = 'photo_r45' and j.status in ('queued', 'running');
  select count(*) filter (where ph.r45 ->> 'state' in ('queued', 'redo')),
         count(*) filter (where ph.r45 ->> 'state' in ('queued', 'redo') and not exists (
           select 1 from listing_jobs j where j.vehicle_photo_id = ph.id and j.kind = 'photo_r45' and j.status in ('queued', 'running')))
    into v_queued, v_nostep
    from vehicle_photos ph join vehicles v on v.id = ph.vehicle_id
   where ph.r48 and ph.replaced_at is null and not coalesce(v.is_sample, false) and v.retired_at is null;
  -- the last answer the worker gave on a studio step (r45.at is also stamped when a view is queued, so it is not used)
  select max(j.finished_at) into v_result from listing_jobs j where j.kind = 'photo_r45' and j.status in ('succeeded', 'failed');
  select max(c.created_at) into v_call from provider_calls c where c.purpose = 'listing_showroom';
  v_left := app.photo_gemini_left(coalesce(ps.listing_photo_r45_reserve, 50));
  v_paused := coalesce(ps.listing_photo_r48_paused_at > p_now - interval '24 hours', false);
  v_room := least(greatest(coalesce(ps.listing_photo_r45_batch, 12) - app.photo_r48_due(), 0), greatest(v_left - app.photo_r48_due(), 0));
  v_state := 'moving';
  if not coalesce(ps.listing_showroom_ai, false) or not coalesce(ps.listing_photo_r48_auto, true) then
    v_state := 'off'; v_why := 'The studio is switched off (Program settings: the image model or the automatic studio photos).';
  elsif v_paused then
    v_state := 'paused'; v_why := 'Paused by the cost guard until ' || to_char((ps.listing_photo_r48_paused_at + interval '24 hours') at time zone 'America/Toronto', 'Mon DD HH24:MI') || ' (Toronto): ' || coalesce(ps.listing_photo_r48_pause_why, '');
  elsif v_due + v_running = 0 and v_queued = 0 then
    v_state := 'idle'; v_why := null;
  elsif v_due > 0 and (w.claimed_at is null or w.claimed_at < p_now - interval '15 minutes') then
    v_state := 'no_worker';
    v_why := format('%s studio step(s) are due and the listing worker has not asked for work since %s: the server''s tick does not reach POST /api/jobs/listing (CRON_ENABLED, LINK_SIGNING_KEY), or the route or its claim fails (a statement timeout rolls the claim back; the server log has job /api/jobs/listing: 500).',
                    v_due, coalesce(to_char(w.claimed_at at time zone 'America/Toronto', 'Mon DD HH24:MI') || ' (Toronto)', 'it was first counted (5370)'));
  elsif v_due > 0 and w.held_photos then
    v_state := 'budget';
    v_why := format('Held by the daily photo budget: %s USD spent today of %s USD (Program settings photo_daily_budget_microusd). The studio steps wait for midnight (Toronto).',
                    to_char(v_spent / 1e6, 'FM999990.00'), to_char(ps.photo_daily_budget_microusd / 1e6, 'FM999990.00'));
  elsif v_due > 0 and v_left <= 0 then
    v_state := 'gemini_limit'; v_why := 'Gemini''s daily limit less the reserve is used: the steps wait for midnight (Toronto).';
  elsif v_stale > 0 or (v_due > 0 and w.r45_claimed_at > p_now - interval '30 minutes' and coalesce(v_result, '-infinity') < p_now - interval '60 minutes') then
    v_state := 'no_answer'; v_why := format('The worker takes the studio steps but gives no answer (%s step(s) running past the lock time): it fails or dies before it reports (site_errors and the server log of /api/jobs/listing have the error).', v_stale);
  elsif v_due > 0 and coalesce(w.r45_claimed_at, '-infinity') < p_now - interval '30 minutes' then
    v_state := 'not_claimed'; v_why := format('The worker asks (last %s) but takes no studio step: the claim passes them over.',
                    to_char(w.claimed_at at time zone 'America/Toronto', 'Mon DD HH24:MI'));
  elsif v_nostep > 0 and v_room = 0 and v_due = 0 and v_running = 0 then
    v_state := 'waiting'; v_why := format('%s view(s) wait with no step: the queue is full of steps waiting for their next try (the first at %s, Toronto).', v_nostep,
                    coalesce(to_char(v_next at time zone 'America/Toronto', 'Mon DD HH24:MI'), '-'));
  end if;
  return jsonb_build_object('state', v_state, 'why', v_why,
    'steps', jsonb_build_object('due', v_due, 'waiting', v_waiting, 'next_try_at', v_next, 'running', v_running, 'running_stale', v_stale, 'oldest_due_at', v_oldest),
    'views_queued', v_queued, 'views_without_step', v_nostep, 'room', v_room,
    'worker', jsonb_build_object('last_claim_at', w.claimed_at, 'last_claim_jobs', w.jobs, 'last_studio_claim_at', w.r45_claimed_at, 'photos_held', coalesce(w.held_photos, false)),
    'last_result_at', v_result, 'last_image_call_at', v_call,
    'photo_budget', jsonb_build_object('spent_microusd', v_spent, 'budget_microusd', ps.photo_daily_budget_microusd),
    'gemini_left', v_left);
end $$;
comment on function app.photo_render_queue_state(timestamptz) is 'REQ-144, REQ-005 (5370): the studio render queue live: its state (moving, idle, off, paused, no_worker, budget, gemini_limit, no_answer, not_claimed, waiting), the one blocking reason in words, the steps (due, waiting, running), the views with no step, the last claim of the listing worker, the last answer and the last image call. In photo_standard (render_queue) and ops-watch (photo_renders_stuck).';
revoke all on function app.photo_render_queue_state(timestamptz) from public, anon, authenticated;
grant execute on function app.photo_render_queue_state(timestamptz) to service_role;

-- the connector's photo_standard: the render queue beside the counts
do $$
begin
  if to_regprocedure('app.photo_standard_read_pre5370(uuid, jsonb)') is null then
    alter function app.photo_standard_read(uuid, jsonb) rename to photo_standard_read_pre5370;
  end if;
end $$;
create or replace function app.photo_standard_read(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare x jsonb := app.photo_standard_read_pre5370(p_by, p);
begin
  if x is null or jsonb_typeof(x) <> 'object' then return x; end if;
  return x || jsonb_build_object('render_queue', app.photo_render_queue_state());
end $$;
do $$
declare g text;
begin
  revoke all on function app.photo_standard_read(uuid, jsonb) from public, anon, authenticated;
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.photo_standard_read_pre5370(uuid, jsonb)'::regprocedure, 'execute') then
      execute format('grant execute on function app.photo_standard_read(uuid, jsonb) to %I', g);
    end if;
  end loop;
  revoke all on function app.photo_standard_read_pre5370(uuid, jsonb) from public, anon, authenticated;
end $$;

-- ops-watch (every 15 minutes): an Admin To do while studio steps are due and no render answer came for an hour
insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, procedure_no, completion_rule, description)
values ('photo_renders_stuck', 'admin', 'Studio photos not being made', 'high', 'none', null, null, null,
        'Studio render steps are due and the worker has given no answer for over an hour. The To do names the reason (Listings > Photo standard, connector photo_standard render_queue). Tell your developer; it closes by itself once renders move again')
on conflict (task_type) do nothing;
select pg_temp.patch_fn('app.job_ops_watch(timestamptz)'::regprocedure,
  '  select count(*) - v_before into v_made from tasks;',
  '  -- 5370: the studio render queue (REQ-144)
  declare q jsonb := app.photo_render_queue_state(p_now);
  begin
    if q ->> ''state'' in (''no_worker'', ''budget'', ''gemini_limit'', ''no_answer'', ''not_claimed'')
       and coalesce((q ->> ''last_result_at'')::timestamptz, ''-infinity'') < p_now - interval ''60 minutes'' then
      perform app.raise_task(p_type => ''photo_renders_stuck'', p_title => ''Studio photos not being made'',
          p_detail => left(format(''%s Steps due: %s, views waiting: %s, last render answer: %s (Toronto).'', q ->> ''why'', q #>> ''{steps,due}'', q ->> ''views_queued'',
                         coalesce(to_char((q ->> ''last_result_at'')::timestamptz at time zone ''America/Toronto'', ''Mon DD HH24:MI''), ''never'')), 1000),
          p_due_at => p_now, p_dedupe => ''photo_renders_stuck'', p_queue => ''admin'');
    elsif q ->> ''state'' in (''moving'', ''idle'', ''off'', ''paused'', ''waiting'') then
      update tasks set status = ''done'', completed_at = p_now, completion_note = ''Closed by itself: the studio render queue moves again''
       where task_type = ''photo_renders_stuck'' and status in (''open'', ''in_progress'', ''waiting'');
    end if;
  exception when others then null;   -- the render queue check never stops ops-watch
  end;
  select count(*) - v_before into v_made from tasks;');
