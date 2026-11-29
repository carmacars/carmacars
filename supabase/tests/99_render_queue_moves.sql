-- 99: migration 5370 (REQ-144, REQ-005): a queued studio view is picked by the listing worker's claim and completed with a
-- stubbed Gemini answer, under the production settings (batch 24, reserve 50, 2000 image calls, a 10 USD photo budget); every
-- claim is stamped; the render queue's state names its blocking reason (the worker not asking, the photo budget); photo_standard
-- carries it; ops-watch raises an Admin To do while renders are stuck and closes it once they move.
-- Fixtures start with "rqmv_"; no real names or plates.
select test.suite('99 render queue moves (5370)');

update program_settings set listing_showroom_ai = true, listing_photo_r48_auto = true, listing_photo_r45_auto = false, listing_photo_r45_batch = 24,
       listing_photo_r45_reserve = 50, listing_showroom_ai_daily = 2000, listing_photo_r48_paused_at = null, listing_photo_r48_pause_why = null,
       photo_daily_budget_microusd = 10000000
 where id = (select id from app.settings());
-- the steps and the studio calls of other files are not this file's
update listing_jobs set status = 'succeeded', finished_at = now() where status in ('queued', 'running');
update listing_jobs set finished_at = finished_at - interval '3 days' where kind = 'photo_r45' and finished_at > now() - interval '3 days';
update provider_calls set created_at = created_at - interval '3 days' where created_at > now() - interval '3 days';
update vehicle_photos set r45 = r45 || jsonb_build_object('state', case when r45 ->> 'state' in ('queued', 'redo') then 'done' else r45 ->> 'state' end, 'at', now() - interval '3 days')
 where r48 and r45 is not null;
delete from app.listing_worker_seen;

select test.mk_user('rqmv_admin', 'admin');
select test.mk_owner('rqmv_olive');
select test.mk_vehicle('rqmv_a', 'rqmv_olive');
insert into vehicle_listings (vehicle_id, slug, headline, status, published_at) values (test.id('vehicle:rqmv_a'), 'rqmv-a', 'Test car A', 'published', now());
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, background_status, ai_generated, r48, sort_order, width, height, plate_status)
values (test.id('vehicle:rqmv_a'), 'front_left', 'front_left', 'vehicles/original/rqmv/a-fl.jpg', 'vehicles/rqmv/a-fl.jpg', 'approved', true, 'done', false, false, 1, 1800, 1200, 'not_visible');
create or replace function test.rqmv_row(p_shot text) returns vehicle_photos language sql as $$
  select * from vehicle_photos where vehicle_id = test.id('vehicle:rqmv_a') and r48 and shot_type = p_shot and replaced_at is null order by created_at desc limit 1 $$;

-- ---------------------------------------------------------------- 1. the job queues the views; nobody has claimed: the state says so
select app.job_photo_r48();
select test.ok('the job queues the car''s side profile with a step', exists (select 1 from listing_jobs j where j.vehicle_photo_id = (test.rqmv_row('left')).id and j.kind = 'photo_r45' and j.status = 'queued'));
select test.eq('REQ-144: due steps and no claim of the listing worker: the state is no_worker and names the route',
  app.photo_render_queue_state() ->> 'state', 'no_worker');
select test.ok('the reason names POST /api/jobs/listing', app.photo_render_queue_state() ->> 'why' like '%/api/jobs/listing%');
select test.ok('the connector''s photo_standard carries the render queue',
  app.photo_standard_read(test.id('rqmv_admin'), '{}'::jsonb) #>> '{render_queue,state}' = 'no_worker');

-- ---------------------------------------------------------------- 2. ops-watch: an Admin To do while stuck
select app.job_ops_watch(now());
select test.ok('REQ-144: stuck for an hour: an open Admin To do photo_renders_stuck with the reason',
  exists (select 1 from tasks where task_type = 'photo_renders_stuck' and status in ('open', 'in_progress', 'waiting') and detail like '%/api/jobs/listing%'));
select app.job_ops_watch(now());
select test.eq('only one, however often ops-watch runs', (select count(*)::integer from tasks where task_type = 'photo_renders_stuck' and status in ('open', 'in_progress', 'waiting')), 1);

-- ---------------------------------------------------------------- 3. over the photo budget: the claim holds the studio steps, and says why
insert into provider_calls (provider, purpose, ok, error, duration_ms, cost_microusd, units, unit) values ('rqmv-text', 'seo_page', true, null, 10, 10000000, 1, 'requests');
create temp table rqmv_c0 as select app.worker_claim_listing_jobs('rqmv-w0', 50) as c;
select test.ok('over the 10 USD photo budget: no studio step is handed out',
  not exists (select 1 from rqmv_c0, jsonb_array_elements(c -> 'jobs') e where e ->> 'kind' = 'photo_r45'));
select test.eq('the claim is stamped and the state is budget', app.photo_render_queue_state() ->> 'state', 'budget');
select test.ok('the reason gives the spend and the budget', app.photo_render_queue_state() ->> 'why' like '%10.00 USD spent today of 10.00 USD%');
update listing_jobs set status = 'queued', locked_at = null, locked_by = null where id in (select (e ->> 'id')::uuid from rqmv_c0, jsonb_array_elements(c -> 'jobs') e);
update provider_calls set created_at = created_at - interval '3 days' where provider = 'rqmv-text';

-- ---------------------------------------------------------------- 4. the claim picks the queued view; a stubbed Gemini answer completes it
create temp table rqmv_c1 as select app.worker_claim_listing_jobs('rqmv-w1', 50) as c;
create temp table rqmv_job as select e as j from rqmv_c1, jsonb_array_elements(c -> 'jobs') e where (e #>> '{photo,id}')::uuid = (test.rqmv_row('left')).id;
select test.ok('REQ-144: the claim hands the queued side profile to the worker', (select count(*) = 1 from rqmv_job));
select test.ok('with its references (the car''s listing photo) and its view', (select j #>> '{input,r45,shot}' = 'left' and j #>> '{input,r45,refs,0,path}' = 'vehicles/original/rqmv/a-fl.jpg' from rqmv_job));
select test.ok('the claim is stamped with the studio step', (select r45_jobs >= 1 and r45_claimed_at is not null and not held_photos from app.listing_worker_seen));
update listing_jobs set locked_at = now() - interval '2 hours' where id = (select (j ->> 'id')::uuid from rqmv_job);
select test.eq('a worker that took the step and died: running past the lock time reads as no_answer, not moving', app.photo_render_queue_state() ->> 'state', 'no_answer');
update listing_jobs set locked_at = now() where id = (select (j ->> 'id')::uuid from rqmv_job);
-- the worker's answer as makeR48 sends it when the stubbed Gemini made the view and the check passed it
select app.worker_listing_result((select (j ->> 'id')::uuid from rqmv_job), jsonb_build_object('ok', true, 'provider', 'ai', 'output', jsonb_build_object(
  'processed_path', 'vehicles/rqmv/a-left-r48.jpg', 'width', 1800, 'height', 1200, 'variants', '[]'::jsonb, 'preset_version', 'gemini_r48', 'flags', '[]'::jsonb,
  'showroom', jsonb_build_object('provider', 'ai', 'mode', 'r48', 'spec', app.photo_r48_spec(), 'scene', 'showroom_dark', 'background', 'site/cutouts/room-r48.4.jpg'),
  'r45', jsonb_build_object('pass', true, 'spec', app.photo_r48_spec(), 'generated', true, 'plates', '[]'::jsonb, 'view', 'left', 'reasons', '[]'::jsonb, 'model', 'stub',
    'gate', jsonb_build_object('pass', true, 'spec', app.photo_r48_spec(), 'reasons', '[]'::jsonb)))));
select test.eq('REQ-144: the view is done', (test.rqmv_row('left')).r45 ->> 'state', 'done');
select test.ok('REQ-001: and live on the car page', app.photo_render_live(test.rqmv_row('left'))
  and app.public_listing_photos(test.id('vehicle:rqmv_a'))::text like '%a-left-r48.jpg%');
select test.eq('its step is finished', (select status from listing_jobs where id = (select (j ->> 'id')::uuid from rqmv_job)), 'succeeded');
select test.ok('the state is no longer stuck', app.photo_render_queue_state() ->> 'state' in ('moving', 'idle'));
select app.job_ops_watch(now());
select test.ok('ops-watch closes the To do by itself', not exists (select 1 from tasks where task_type = 'photo_renders_stuck' and status in ('open', 'in_progress', 'waiting')));

