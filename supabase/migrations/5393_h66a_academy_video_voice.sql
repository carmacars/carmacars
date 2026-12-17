-- 5393 (REQ-154, Nov 29): every academy lesson video has the voice and the CarmaCars brand.
-- The owner (Nov 29 04:11): "all of the earlier generated academy videos dont have carmacars branding and colours and also
-- it seems like none of these videos have audio which is not good"
-- Why: the videos were made with no sound at all. The browser recordings (2301, MediaRecorder on a canvas stream) carried
-- only the picture (the browser's voice cannot be recorded) and the server job (5260, ffmpeg from frames) had no audio input;
-- the browser recordings were also saved with render_version 1, the look before the brand (Nov 28).
-- Now the job (web/scripts/academy-videos.mjs) draws the intro card and the brand and muxes each scene's words read aloud
-- (web/scripts/academy-voice.py), checks each file (an audio track with speech, the brand colours in sampled frames)
-- before it stores it, and stores it as look 3:
--   app.academy_video_look()  3: the look with the voice; staff are offered only a video of this look (the slideshow
--     with the browser's voice plays until it exists), and the job lists every lesson without one, so every earlier video
--     is made again.
--   app.academy_video_save (the browser's "Render now", 2301)  refused: a browser recording has no voice.
--   server_academy_video_save  refuses an older look, and returns the files of the lesson's retired videos so the site
--     deletes them (the old silent files are replaced, not kept).
--   server_academy_videos_stored()  the current video of each lesson (for the job's check of every stored file).
-- Tests: 99_r50h2_academy_videos_job, 99_r37_academy_videos.
set local check_function_bodies = off;

create or replace function app.academy_video_look() returns integer language sql immutable as $$ select 3 $$;
comment on function app.academy_video_look() is 'REQ-154 (5393): the lesson video look staff are offered: 3, the CarmaCars intro card and brand with the voice track.';
comment on column academy_lesson_videos.render_version is 'REQ-154 (5260), REQ-154 (5393): the look the video was drawn with (1: before the CarmaCars brand, silent; 2: the brand, silent; 3: the brand with the voice). Only app.academy_video_look() is offered.';

-- p: lesson (one lesson: its current video or null) or nothing (an Admin: every lesson, with its current video or none)
create or replace function app.academy_videos(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_lesson uuid := nullif(p ->> 'lesson', '')::uuid;
begin
  if v_lesson is null and not app.user_is_admin(p_by) then raise exception 'An Admin renders the lesson videos' using errcode = '42501'; end if;
  if v_lesson is not null and not app.academy_may_watch(p_by, v_lesson) then raise exception 'Pass the section before this one first' using errcode = '42501'; end if;
  return jsonb_build_object('lessons', coalesce((select jsonb_agg(jsonb_build_object('lesson', l.id, 'title', l.title, 'scenes', l.scenes,
      'video', (select jsonb_build_object('id', v.id, 'mime', v.mime, 'seconds', v.seconds, 'bytes', v.bytes, 'at', v.created_at, 'path', v.path)
                  from academy_lesson_videos v where v.lesson_id = l.id and v.removed_at is null and v.scenes_hash = app.academy_scenes_hash(l.scenes)
                   and v.render_version >= app.academy_video_look()
                 order by v.created_at desc limit 1)) order by s.slug, l.sort)
    from academy_lessons l join academy_sections s on s.id = l.section_id
   where (v_lesson is null or l.id = v_lesson) and jsonb_array_length(l.scenes) > 0), '[]'::jsonb));
end $$;

create or replace function app.academy_video_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  raise exception 'Lesson videos are made on the server with the voice; a browser recording has no sound' using errcode = '42501';
end $$;

create or replace function public.server_academy_videos_missing(p jsonb default '{}'::jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('lessons', coalesce(jsonb_agg(x order by x ->> 'section', (x ->> 'sort')::int), '[]'::jsonb))
    from (select jsonb_build_object('lesson', l.id, 'title', l.title, 'scenes', l.scenes, 'hash', app.academy_scenes_hash(l.scenes),
                   'section', s.slug, 'sort', l.sort) x
            from academy_lessons l join academy_sections s on s.id = l.section_id
           where jsonb_array_length(l.scenes) > 0
             and not exists (select 1 from academy_lesson_videos v where v.lesson_id = l.id and v.removed_at is null and v.scenes_hash = app.academy_scenes_hash(l.scenes)
                               and v.render_version >= greatest(app.academy_video_look(), coalesce(nullif(p ->> 'version', '')::int, 1)))
           order by s.slug, l.sort
           limit greatest(1, least(500, coalesce(nullif(p ->> 'limit', '')::int, 500)))) q
$$;

create or replace function public.server_academy_video_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_lesson academy_lessons;
  v_hash text;
  v_id uuid;
  v_old uuid[];
  v_version integer := coalesce(nullif(p ->> 'version', '')::int, 1);
begin
  select * into v_lesson from academy_lessons where id = nullif(p ->> 'lesson', '')::uuid;
  if v_lesson.id is null then raise exception 'No such lesson' using errcode = 'P0002'; end if;
  if coalesce(p ->> 'path', '') !~ ('^academy/videos/' || v_lesson.id || '/[0-9a-f-]{36}\.mp4$') then raise exception 'The video is not in this lesson''s folder' using errcode = '22023'; end if;
  if v_version < app.academy_video_look() then raise exception 'An older look without the voice is not kept (look %)', app.academy_video_look() using errcode = '22023'; end if;
  v_hash := app.academy_scenes_hash(v_lesson.scenes);
  if p ->> 'hash' is distinct from v_hash then return jsonb_build_object('saved', null, 'kept', 'stale', 'retired_paths', '[]'::jsonb); end if;
  if exists (select 1 from academy_lesson_videos where lesson_id = v_lesson.id and removed_at is null and scenes_hash = v_hash and render_version >= v_version) then
    return jsonb_build_object('saved', null, 'kept', 'existing', 'retired_paths', '[]'::jsonb);
  end if;
  with r as (update academy_lesson_videos set removed_at = now() where lesson_id = v_lesson.id and removed_at is null returning id)
  select array_agg(id) into v_old from r;
  insert into academy_lesson_videos (lesson_id, scenes_hash, path, mime, seconds, bytes, created_by, render_version)
  values (v_lesson.id, v_hash, p ->> 'path', 'video/mp4', (p ->> 'seconds')::numeric, (p ->> 'bytes')::bigint, null, v_version)
  returning id into v_id;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (null, 'academy_video_rendered', 'academy_lesson_videos', v_id::text,
          jsonb_build_object('lesson', v_lesson.id, 'title', v_lesson.title, 'version', v_version, 'seconds', (p ->> 'seconds')::numeric, 'bytes', (p ->> 'bytes')::bigint, 'retired', coalesce(to_jsonb(v_old), '[]'::jsonb)));
  -- every retired file of the lesson (this save's and earlier ones): the site deletes them from storage
  return jsonb_build_object('saved', v_id, 'kept', 'new',
    'retired_paths', coalesce((select jsonb_agg(path order by created_at) from academy_lesson_videos where lesson_id = v_lesson.id and removed_at is not null), '[]'::jsonb));
end $$;

-- the current video of each lesson (any look), for the job's check of the stored files
create or replace function public.server_academy_videos_stored() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('look', app.academy_video_look(), 'videos', coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'lesson', l.id, 'title', l.title, 'path', v.path,
           'version', v.render_version, 'seconds', v.seconds) order by s.slug, l.sort), '[]'::jsonb))
    from academy_lesson_videos v join academy_lessons l on l.id = v.lesson_id join academy_sections s on s.id = l.section_id
   where v.removed_at is null and v.scenes_hash = app.academy_scenes_hash(l.scenes)
$$;

revoke all on function public.server_academy_videos_missing(jsonb), public.server_academy_video_save(jsonb), public.server_academy_videos_stored() from public, anon, authenticated;
grant execute on function public.server_academy_videos_missing(jsonb), public.server_academy_video_save(jsonb), public.server_academy_videos_stored() to service_role;
