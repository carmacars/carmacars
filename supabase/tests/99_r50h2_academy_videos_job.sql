-- 99: r50 hotfix 2 (5260, REQ-154): a lesson video rendered on the server is stored once and served to every staff
-- member on that lesson; the job lists exactly the lessons with no current video; a lesson changed while it rendered
-- is not saved (stale). Fixtures start with "r54v"; addresses are example.test.
select test.suite('99 r50h2 academy videos job (5260)');

select test.mk_user('r54v_cs1', 'va', 'cs');
select test.mk_user('r54v_cs2', 'va', 'cs');
create function pg_temp.dr(p_user text, p jsonb) returns jsonb language sql as
$$ select public.door(test.id(p_user), 'aal2', 'ops_read', 'academy_videos', p) $$;
create temp table r54l as
  select (select l.id from academy_path_sections ps join academy_lessons l on l.section_id = ps.section_id where ps.path_code = 'cs' and jsonb_array_length(l.scenes) > 0
     and not exists (select 1 from academy_lesson_videos v where v.lesson_id = l.id) order by ps.sort, l.sort limit 1) id;  -- a lesson no other test gave a video
create temp table r54m as select public.server_academy_videos_missing('{}'::jsonb) m;

select test.ok('the job lists the lesson (no video yet) with its scenes hash',
  (select exists (select 1 from jsonb_array_elements(m -> 'lessons') x where (x ->> 'lesson')::uuid = (select id from r54l) and x ->> 'hash' = (select app.academy_scenes_hash(scenes) from academy_lessons where id = (select id from r54l))) from r54m));
select test.eq('it lists every lesson with scenes and no current video', (select jsonb_array_length(m -> 'lessons') from r54m),
  (select count(*)::int from academy_lessons l where jsonb_array_length(l.scenes) > 0 and not exists (select 1 from academy_lesson_videos v where v.lesson_id = l.id and v.removed_at is null and v.scenes_hash = app.academy_scenes_hash(l.scenes))));
select test.eq('the limit is kept', jsonb_array_length(public.server_academy_videos_missing('{"limit": 2}'::jsonb) -> 'lessons'), 2);

select test.throws('a file outside the lesson folder is refused', (select format($$select public.server_academy_video_save(jsonb_build_object('lesson', %L, 'hash', 'x', 'path', 'academy/videos/other/a.mp4', 'seconds', 10, 'bytes', 100))$$, id) from r54l), 'folder');
select test.eq('a lesson changed while it rendered is not saved (stale)',
  (select public.server_academy_video_save(jsonb_build_object('lesson', id, 'hash', md5('old'), 'path', 'academy/videos/' || id || '/' || gen_random_uuid() || '.mp4', 'seconds', 10, 'bytes', 100, 'version', 3)) ->> 'kept' from r54l), 'stale');
create temp table r54s as select public.server_academy_video_save(jsonb_build_object('lesson', id, 'hash', (select app.academy_scenes_hash(scenes) from academy_lessons where id = r54l.id),
  'path', 'academy/videos/' || id || '/' || gen_random_uuid() || '.mp4', 'seconds', 61.5, 'bytes', 2000000, 'version', 3)) r from r54l;
select test.eq('the server render is saved as the lesson''s video', (select r ->> 'kept' from r54s), 'new');
select test.ok('the first staff member gets that video', (select pg_temp.dr('r54v_cs1', jsonb_build_object('lesson', id)) #>> '{lessons,0,video,id}' = (select r ->> 'saved' from r54s) from r54l));
select test.ok('every other staff member on the lesson gets the same video', (select pg_temp.dr('r54v_cs2', jsonb_build_object('lesson', id)) #>> '{lessons,0,video,id}' = (select r ->> 'saved' from r54s) from r54l));
select test.ok('the job no longer lists it', not exists (select 1 from jsonb_array_elements(public.server_academy_videos_missing('{}'::jsonb) -> 'lessons') x where (x ->> 'lesson')::uuid = (select id from r54l)));
select test.eq('a second render of the same scenes is not kept', (select public.server_academy_video_save(jsonb_build_object('lesson', id, 'hash', (select app.academy_scenes_hash(scenes) from academy_lessons where id = r54l.id),
  'path', 'academy/videos/' || id || '/' || gen_random_uuid() || '.mp4', 'seconds', 61.5, 'bytes', 2000000, 'version', 3)) ->> 'kept' from r54l), 'existing');
select test.ok('the render is logged', exists (select 1 from audit_log where action = 'academy_video_rendered' and entity_id = (select r ->> 'saved' from r54s)));
update academy_lessons set scenes = scenes || jsonb_build_array(jsonb_build_object('caption', 'New', 'say', 'New words.', 'visual', jsonb_build_object('kind', 'title', 'heading', 'New'))) where id = (select id from r54l);
select test.ok('a changed lesson is listed again for the job', exists (select 1 from jsonb_array_elements(public.server_academy_videos_missing('{}'::jsonb) -> 'lessons') x where (x ->> 'lesson')::uuid = (select id from r54l)));
select test.ok('the job functions are the server''s own', not has_function_privilege('authenticated', 'public.server_academy_video_save(jsonb)', 'execute') and not has_function_privilege('anon', 'public.server_academy_videos_missing(jsonb)', 'execute'));

-- REQ-154 (5393, Nov 29): only the look with the voice (3) is offered and kept; the old silent files are replaced
create temp table r54o as select (select l.id from academy_path_sections ps join academy_lessons l on l.section_id = ps.section_id
  where ps.path_code = 'cs' and jsonb_array_length(l.scenes) > 0 and l.id <> (select id from r54l)
    and not exists (select 1 from academy_lesson_videos v where v.lesson_id = l.id) order by ps.sort, l.sort limit 1) id;
insert into academy_lesson_videos (lesson_id, scenes_hash, path, mime, seconds, bytes, render_version)
  select id, (select app.academy_scenes_hash(scenes) from academy_lessons where id = r54o.id), 'academy/videos/' || id || '/' || gen_random_uuid() || '.mp4', 'video/mp4', 30, 1000, 2 from r54o;
select test.eq('REQ-154: an old silent video (look 2) is not offered to staff', (select pg_temp.dr('r54v_cs1', jsonb_build_object('lesson', id)) #> '{lessons,0,video}' from r54o), 'null'::jsonb);
select test.ok('REQ-154: the job lists its lesson to make again, even when asked for look 2', exists (select 1 from jsonb_array_elements(public.server_academy_videos_missing('{"version": 2}'::jsonb) -> 'lessons') x where (x ->> 'lesson')::uuid = (select id from r54o)));
select test.throws('REQ-154: a render without the voice (look 2) is refused', (select format($$select public.server_academy_video_save(jsonb_build_object('lesson', %L, 'hash', %L, 'path', %L, 'seconds', 30, 'bytes', 1000, 'version', 2))$$,
  id, (select app.academy_scenes_hash(scenes) from academy_lessons where id = r54o.id), 'academy/videos/' || id || '/' || gen_random_uuid() || '.mp4') from r54o), 'without the voice');
create temp table r54n as select public.server_academy_video_save(jsonb_build_object('lesson', id, 'hash', (select app.academy_scenes_hash(scenes) from academy_lessons where id = r54o.id),
  'path', 'academy/videos/' || id || '/' || gen_random_uuid() || '.mp4', 'seconds', 31, 'bytes', 1200, 'version', 3)) r from r54o;
select test.eq('REQ-154: the voiced video replaces it', (select r ->> 'kept' from r54n), 'new');
select test.ok('REQ-154: the old file is returned for deletion', (select r -> 'retired_paths' ? (select path from academy_lesson_videos where lesson_id = r54o.id and render_version = 2) from r54n, r54o));
select test.ok('REQ-154: staff get the voiced video', (select pg_temp.dr('r54v_cs1', jsonb_build_object('lesson', id)) #>> '{lessons,0,video,id}' = (select r ->> 'saved' from r54n) from r54o));
select test.ok('REQ-154: the stored list has it, with the look', exists (select 1 from jsonb_array_elements(public.server_academy_videos_stored() -> 'videos') x where x ->> 'id' = (select r ->> 'saved' from r54n) and (x ->> 'version')::int = 3)
  and (public.server_academy_videos_stored() ->> 'look')::int = 3);
select test.ok('REQ-154: the stored list is the server''s own', not has_function_privilege('authenticated', 'public.server_academy_videos_stored()', 'execute') and not has_function_privilege('anon', 'public.server_academy_videos_stored()', 'execute'));
