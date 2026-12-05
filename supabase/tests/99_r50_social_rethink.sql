-- 99: social rethink (5780, REQ-615): auto-posting paused, only social pictures and filmed footage can be queued.
select test.suite('99 r50 social rethink: pause, social pictures only, filmed reels only (5780)');
select test.mk_user('zsr_admin', 'admin');
select test.mk_owner('zsr_olga', 'ZSROLGA1');
select test.mk_vehicle('zsr_car', 'zsr_olga');
create function pg_temp.v() returns uuid language sql as $$ select test.id('vehicle:zsr_car') $$;
select test.eq('auto-posting is on by default (REQ-765, the column default)', (select pg_get_expr(d.adbin, d.adrelid) from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum where d.adrelid = 'program_settings'::regclass and a.attname = 'social_auto_post_paused'), 'false');
update program_settings set social_auto_post_paused = true;
select test.throws('a website photo cannot be queued', format($$insert into social_queue (channel, media_kind, media_path, caption, scheduled_at) values ('facebook_page', 'photo', 'vehicles/%s/front.jpg', 'x', now() + interval '1 day')$$, pg_temp.v()), 'made for social media');
insert into social_videos (id, vehicle_id, path, mime, seconds, bytes) values (test.id('zsr-slide'), pg_temp.v(), 'vehicles/' || pg_temp.v() || '/social/' || test.id('zsr-slide') || '.mp4', 'video/mp4', 10, 1000000);
select test.throws('a slideshow cannot be queued as a video', format($$insert into social_queue (channel, media_kind, media_path, video_id, caption, scheduled_at) values ('instagram', 'video', 'vehicles/%s/social/%s.mp4', %L, 'x', now() + interval '1 day')$$, pg_temp.v(), test.id('zsr-slide'), test.id('zsr-slide')), 'not a reel');
select app.door(test.id('zsr_admin'), 'aal2', 'ops_do', 'social_image_save', jsonb_build_object('vehicle', pg_temp.v(), 'format', 'feed', 'bytes', 100000, 'path', 'vehicles/' || pg_temp.v() || '/social/img-' || test.id('zsr-img') || '.jpg'));
select test.eq('a social picture is saved and listed', (select jsonb_array_length(app.door(test.id('zsr_admin'), 'aal2', 'ops_read', 'social_video_kit', jsonb_build_object('vehicle', pg_temp.v())) -> 'images')), 1);
select test.throws('a picture outside the car''s social folder is refused', format($$select app.door(%L, 'aal2', 'ops_do', 'social_image_save', %L::jsonb)$$, test.id('zsr_admin'), jsonb_build_object('vehicle', pg_temp.v(), 'format', 'feed', 'bytes', 1, 'path', 'site/social/img-' || test.id('zsr-x') || '.jpg')), 'social folder');
insert into social_queue (channel, media_kind, media_path, caption, scheduled_at) values ('facebook_page', 'photo', 'vehicles/' || pg_temp.v() || '/social/img-' || test.id('zsr-img') || '.jpg', 'x', now() - interval '1 minute');
select test.eq('paused: the Worker claims nothing, the post waits by hand', (select jsonb_array_length(public.server_social_queue_claim())), 0);
select test.eq('the post is due and not posting', (select status from social_queue where media_path like '%' || test.id('zsr-img') || '%'), 'due');
select test.eq('the month''s AI spend is shown against the $50 budget', (select (v #>> '{budget,budget_microusd}') || '|' || (v #>> '{budget,over}') from (select app.door(test.id('zsr_admin'), 'aal2', 'ops_read', 'social_video_kit', jsonb_build_object('vehicle', pg_temp.v())) as v) s), '50000000|false');
select test.throws('a carousel''s other pictures must be social pictures', format($$insert into social_queue (channel, media_kind, media_path, extra_paths, caption, scheduled_at) values ('instagram', 'photo', 'vehicles/%s/social/img-%s.jpg', array['vehicles/%s/front.jpg'], 'x', now() + interval '1 day')$$, pg_temp.v(), test.id('zsr-img'), pg_temp.v()), 'social pictures only');
