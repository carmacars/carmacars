-- 5260 (r50 hotfix 2, REQ-154): academy lesson videos render on the server, once, for every staff member.
-- The owner (Nov 28 11:27): "When I render the videos in the Academy dashboard, shouldn't that render it for everybody?
-- Because it seems like it's not rendering it for anybody, and everybody still sees the weird slideshow thing instead of
-- the videos."
-- Why staff saw the slideshow (2301 as built): a video was stored once per lesson (academy_lesson_videos), but
--   (a) the lesson page always showed the slideshow player and offered the video only behind "Watch as video";
--   (b) a video counts only while the lesson's scenes are unchanged (scenes_hash), and content migrations since (5170,
--       5172, 5203, 5240) rewrote the scenes, so every earlier render went stale with nothing to make it again;
--   (c) rendering ran only in an open, focused browser tab (MediaRecorder, real time), one lesson after another.
-- Now: the academy-videos job (.github/workflows/academy-videos.yml, web/scripts/academy-videos.mjs) asks the site for
-- the lessons with no current video (/api/jobs/academy-video), draws each frame with the same drawing code as the
-- player (src/features/academy/video.ts) in headless Chromium, encodes an MP4 with ffmpeg and stores it through the site.
-- The page plays the stored video for everyone; the slideshow is the fallback while none exists.
--   server_academy_videos_missing(p {limit?, version?})  the lessons with scenes and no current video of that look, with
--     their scenes hash
--   server_academy_video_save(p {lesson, hash, path, seconds, bytes, version?})  kept when the hash is still the lesson's (else
--     'stale': the lesson changed while it rendered); the earlier video of the lesson is retired; logged.
-- The owner (Nov 28 12:09): "It seems like the Academy videos don't follow the same design kit and like the brand styling
-- as the business." The job draws the CarmaCars look (video.ts BRAND) and says its look's version (render_version, 2);
-- a lesson whose current video has an older look is listed again and its video replaced when the new one is saved (the
-- old one keeps playing until then).
-- Both are the server's own (service role). Tests: 99_r50h2_academy_videos_job.
set local check_function_bodies = off;

alter table academy_lesson_videos add column if not exists render_version integer not null default 1 check (render_version >= 1);
comment on column academy_lesson_videos.render_version is 'REQ-154 (5260): the look the video was drawn with (1: before the CarmaCars brand; 2: the brand, Nov 28). The job makes a video again when its look is older than the job''s.';

create or replace function public.server_academy_videos_missing(p jsonb default '{}'::jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('lessons', coalesce(jsonb_agg(x order by x ->> 'section', (x ->> 'sort')::int), '[]'::jsonb))
    from (select jsonb_build_object('lesson', l.id, 'title', l.title, 'scenes', l.scenes, 'hash', app.academy_scenes_hash(l.scenes),
                   'section', s.slug, 'sort', l.sort) x
            from academy_lessons l join academy_sections s on s.id = l.section_id
           where jsonb_array_length(l.scenes) > 0
             and not exists (select 1 from academy_lesson_videos v where v.lesson_id = l.id and v.removed_at is null and v.scenes_hash = app.academy_scenes_hash(l.scenes)
                               and v.render_version >= coalesce(nullif(p ->> 'version', '')::int, 1))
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
begin
  select * into v_lesson from academy_lessons where id = nullif(p ->> 'lesson', '')::uuid;
  if v_lesson.id is null then raise exception 'No such lesson' using errcode = 'P0002'; end if;
  if coalesce(p ->> 'path', '') !~ ('^academy/videos/' || v_lesson.id || '/[0-9a-f-]{36}\.mp4$') then raise exception 'The video is not in this lesson''s folder' using errcode = '22023'; end if;
  v_hash := app.academy_scenes_hash(v_lesson.scenes);
  if p ->> 'hash' is distinct from v_hash then return jsonb_build_object('saved', null, 'kept', 'stale'); end if;
  if exists (select 1 from academy_lesson_videos where lesson_id = v_lesson.id and removed_at is null and scenes_hash = v_hash
               and render_version >= coalesce(nullif(p ->> 'version', '')::int, 1)) then
    return jsonb_build_object('saved', null, 'kept', 'existing');
  end if;
  with r as (update academy_lesson_videos set removed_at = now() where lesson_id = v_lesson.id and removed_at is null returning id)
  select array_agg(id) into v_old from r;
  insert into academy_lesson_videos (lesson_id, scenes_hash, path, mime, seconds, bytes, created_by, render_version)
  values (v_lesson.id, v_hash, p ->> 'path', 'video/mp4', (p ->> 'seconds')::numeric, (p ->> 'bytes')::bigint, null, coalesce(nullif(p ->> 'version', '')::int, 1))
  returning id into v_id;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (null, 'academy_video_rendered', 'academy_lesson_videos', v_id::text,
          jsonb_build_object('lesson', v_lesson.id, 'title', v_lesson.title, 'version', coalesce(nullif(p ->> 'version', '')::int, 1), 'seconds', (p ->> 'seconds')::numeric, 'bytes', (p ->> 'bytes')::bigint, 'retired', coalesce(to_jsonb(v_old), '[]'::jsonb)));
  return jsonb_build_object('saved', v_id, 'kept', 'new');
end $$;

revoke all on function public.server_academy_videos_missing(jsonb), public.server_academy_video_save(jsonb) from public, anon, authenticated;
grant execute on function public.server_academy_videos_missing(jsonb), public.server_academy_video_save(jsonb) to service_role;
