-- 99: migration 5740 (REQ-743). No Gemini API key (REQ-661): the views wait for the Gemini studio. An Admin queues the next
-- car's views (no cost guard, no auto switch, no paid call), the worker answers no_key, the studio lists them in the owner's
-- order with the words' context, and a pasted render's step is claimed even with the photo budget spent. Staff are refused.
-- Fixtures start with "rq5740_"; no real names or plates.
select test.suite('99 Gemini studio (5740)');

-- paid renders are off and paused (the production state of Dec 4); the photo budget is spent
update program_settings set listing_showroom_ai = false, listing_photo_r48_auto = false, listing_photo_r48_paused_at = now(),
       listing_photo_r48_pause_why = 'rq5740 paused', photo_daily_budget_microusd = 0
 where id = (select id from app.settings());
-- the steps and the views of other files are not this file's
update listing_jobs set status = 'succeeded', finished_at = now() where status in ('queued', 'running');
update vehicle_photos set r45 = r45 - 'waiting' where r48 and r45 ->> 'waiting' = 'no_key';

select test.mk_user('rq5740_admin', 'admin');
select test.mk_user('rq5740_cs', 'va', 'cs');
select test.mk_owner('rq5740_olive');
select test.mk_vehicle('rq5740_a', 'rq5740_olive');
insert into vehicle_listings (vehicle_id, slug, headline, status, published_at) values (test.id('vehicle:rq5740_a'), 'rq5740-a', 'Test car a', 'published', now());
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, background_status, ai_generated, r48, sort_order, width, height, plate_status)
values (test.id('vehicle:rq5740_a'), 'front_left', 'front_left', 'vehicles/original/rq5740/a-fl.jpg', 'vehicles/rq5740/a-fl.jpg', 'approved', true, 'done', false, false, 1, 1800, 1200, 'not_visible');
-- the fleet's most wanted car, so the fill reaches it first
insert into app.fleet_trend (vehicle_id, score) values (test.id('vehicle:rq5740_a'), 99999999)
  on conflict (vehicle_id) do update set score = excluded.score;

select test.throws('staff may not queue the studio', $$ select public.server_studio_fill(test.id('rq5740_cs'), 1) $$, 'Only an Admin');
select test.throws('staff may not read the studio', $$ select public.server_studio_list(test.id('rq5740_cs'), 10) $$, 'Only an Admin');

select test.ok('the fill queues the car''s views although paid renders are off and paused',
  (public.server_studio_fill(test.id('rq5740_admin'), 1) ->> 'queued')::integer >= 1);
select test.eq('every view of the car has one queued step, none more',
  (select count(*)::integer from listing_jobs j join vehicle_photos ph on ph.id = j.vehicle_photo_id
    where ph.vehicle_id = test.id('vehicle:rq5740_a') and j.kind = 'photo_r45' and j.status = 'queued') =
  (select count(*)::integer from vehicle_photos ph where ph.vehicle_id = test.id('vehicle:rq5740_a') and ph.r48 and ph.replaced_at is null), true);

-- the worker's answer without a key (worker.ts makeR48): waiting for the studio
do $$
declare j record;
begin
  for j in select x.id from listing_jobs x join vehicle_photos ph on ph.id = x.vehicle_photo_id
            where ph.vehicle_id = test.id('vehicle:rq5740_a') and x.kind = 'photo_r45' and x.status = 'queued' loop
    update listing_jobs set status = 'running', attempts = attempts + 1, locked_at = now(), locked_by = 'rq5740' where id = j.id;
    perform app.worker_listing_result(j.id, jsonb_build_object('ok', true, 'provider', 'gemini', 'units', 1, 'unit', 'requests', 'cost_microusd', 0,
      'output', jsonb_build_object('r45', jsonb_build_object('pass', false, 'spec', 'r48.4', 'generated', true,
        'why', 'waiting for the Gemini studio (Admin > Gemini studio)', 'wait', 'no_key'))));
  end loop;
end $$;

select test.eq('the studio lists the car''s views in the owner''s order (side profile first)',
  (select string_agg(e ->> 'shot', ',' order by o) from jsonb_array_elements(public.server_studio_list(test.id('rq5740_admin'), 60) -> 'items') with ordinality t(e, o)
    where (e ->> 'vehicle_id')::uuid = test.id('vehicle:rq5740_a')),
  (select string_agg(s, ',' order by o) from unnest(app.photo_render_order()) with ordinality u(s, o)
    where exists (select 1 from vehicle_photos ph where ph.vehicle_id = test.id('vehicle:rq5740_a') and ph.r48 and ph.shot_type = s and ph.replaced_at is null)));
select test.eq('each item carries the words'' context (r48 mode and the car)',
  (select e #>> '{input,mode}' from jsonb_array_elements(public.server_studio_list(test.id('rq5740_admin'), 60) -> 'items') e
    where (e ->> 'vehicle_id')::uuid = test.id('vehicle:rq5740_a') limit 1), 'r48');

-- the paste: its step queued now and claimed with the photo budget spent
select test.eq('the dry ask names the car and queues nothing',
  (public.server_studio_ready(test.id('rq5740_admin'), (select id from vehicle_photos where vehicle_id = test.id('vehicle:rq5740_a') and r48 and shot_type = 'left' and replaced_at is null), true) ->> 'vehicle_id')::uuid,
  test.id('vehicle:rq5740_a'));
select test.throws('staff may not paste', $$ select public.server_studio_ready(test.id('rq5740_cs'), (select id from vehicle_photos where vehicle_id = test.id('vehicle:rq5740_a') and r48 and shot_type = 'left' and replaced_at is null)) $$, 'Only an Admin');
select test.eq('a paste queues its step at once',
  (public.server_studio_ready(test.id('rq5740_admin'), (select id from vehicle_photos where vehicle_id = test.id('vehicle:rq5740_a') and r48 and shot_type = 'left' and replaced_at is null)) ->> 'queued'), 'true');
select test.eq('the view leaves the studio list while its step runs',
  (select count(*)::integer from jsonb_array_elements(public.server_studio_list(test.id('rq5740_admin'), 60) -> 'items') e
    where (e ->> 'vehicle_id')::uuid = test.id('vehicle:rq5740_a') and e ->> 'shot' = 'left'), 0);
select test.ok('the worker claims the pasted step with the photo budget spent',
  exists (select 1 from jsonb_array_elements(app.worker_claim_listing_jobs('rq5740', 4) -> 'jobs') e
           where (e ->> 'vehicle_id')::uuid = test.id('vehicle:rq5740_a') and e ->> 'kind' = 'photo_r45'));
select test.eq('a second paste while the step runs is refused, a made view is never replaced',
  (public.server_studio_ready(test.id('rq5740_admin'), (select id from vehicle_photos where vehicle_id = test.id('vehicle:rq5740_a') and r48 and shot_type = 'left' and replaced_at is null)) ->> 'ok'), 'false');
select public.server_studio_fill(test.id('rq5740_admin'), 1);
select test.eq('the next press of the fill queues nothing new for the car whose views wait for the studio',
  (select count(*)::integer from listing_jobs j join vehicle_photos ph on ph.id = j.vehicle_photo_id
    where ph.vehicle_id = test.id('vehicle:rq5740_a') and j.kind = 'photo_r45' and j.status = 'queued'), 0);
