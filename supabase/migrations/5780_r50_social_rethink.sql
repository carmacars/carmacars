-- 5780_r50_social_rethink.sql
-- REQ-615 (owner, Dec 4 09:55): "the social media content that gets generated is god-awful. Those pictures are not meant
-- for social media. You need designated pictures for social media. And obviously, sample cards should never get posted to
-- social media. ... some of them say real, when in reality, they're literally just static images." Strategy:
-- docs/changes/2026-12-04-social-rethink.md. Built on social_drafts (0167), social_queue (2220), the calendar (3263).
--   1. Posting is automatic: approved posts go to Facebook and Instagram by themselves (stories and carousels too, TikTok has no
--      posting API for us). The pause switch (Program settings) exists and is off.
--   2. A photo post uses only a social picture (social_images: 4:5 feed or 9:16 story, designed from real approved photos
--      by the Social pictures maker), never a website photo or card. Enforced by a trigger on social_queue.
--   3. A video post uses only filmed footage (social_videos.kind = 'filmed'); a photo slideshow is a Slideshow, never a reel.
--   4. Posts already waiting with a website photo or a slideshow are cancelled.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ settings and tables
alter table program_settings add column if not exists social_auto_post_paused boolean not null default false;
comment on column program_settings.social_auto_post_paused is 'Social rethink (5780, REQ-615): while on, the Worker posts nothing to Meta by itself. Off by default: the owner (Dec 4 23:25) wants nothing posted by hand, so approved posts go out by themselves.';

alter table program_settings add column if not exists social_ai_monthly_budget_microusd bigint not null default 50000000 check (social_ai_monthly_budget_microusd >= 0);
comment on column program_settings.social_ai_monthly_budget_microusd is 'REQ-476: the most the owner will spend a month on AI photo and social tools (USD millionths): $50. Social pictures show what has been spent.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

-- what the month has cost against the budget (provider_calls is the one ledger of paid AI use)
create function app.social_ai_budget(p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app as $$
  select jsonb_build_object('spent_microusd', s.spent, 'budget_microusd', (app.settings()).social_ai_monthly_budget_microusd,
                            'over', s.spent >= (app.settings()).social_ai_monthly_budget_microusd)
    from (select coalesce(sum(c.cost_microusd), 0)::bigint as spent from provider_calls c
           where c.created_at >= app.local_midnight(date_trunc('month', app.local_date(p_now))::date)) s
$$;

alter table social_queue drop constraint if exists social_queue_how_check;
alter table social_queue add constraint social_queue_how_check check (how in ('api', 'hand', 'chrome'));
alter table social_queue add column if not exists extra_paths text[] not null default '{}';
comment on column social_queue.extra_paths is 'A carousel''s other pictures (the first is media_path): social pictures only.';
update social_queue set by_hand = false where status in ('queued', 'due') and channel in ('facebook_page', 'instagram');

alter table social_videos add column if not exists kind text not null default 'slideshow' check (kind in ('slideshow', 'filmed'));
comment on column social_videos.kind is 'Social rethink (5780): slideshow = stills with a slow zoom (never posted as a reel); filmed = real footage uploaded by staff.';

create table social_images (
  id          uuid primary key default gen_random_uuid(),
  vehicle_id  uuid references vehicles (id) on delete cascade,
  format      text not null check (format in ('feed', 'story')),
  path        text not null unique check (path ~ '^(vehicles/[0-9a-f-]{36}|site)/social/img-[0-9a-f-]{36}\.(jpg|png)$'),
  bytes       bigint not null check (bytes > 0 and bytes <= 8 * 1024 * 1024),
  created_by  uuid references users (id) on delete set null,
  created_at  timestamptz not null default now(),
  removed_at  timestamptz,
  check (vehicle_id is null or split_part(path, '/', 2) = vehicle_id::text)
);
comment on table social_images is 'Social pictures (5780, REQ-615): 1080x1350 (feed) and 1080x1920 (story) pictures designed for social media from a car''s real approved photos, made in the browser. The only pictures a social photo post may use.';
create index social_images_vehicle on social_images (vehicle_id, format, created_at desc) where removed_at is null;
create index social_images_created_by_fk on social_images (created_by) where created_by is not null;
create trigger audit_social_images after insert or update or delete on social_images for each row execute function app.audit_row();
alter table social_images enable row level security;
create policy admin_all on social_images for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on social_images from public, anon, authenticated;
grant select on social_images to authenticated;
grant all on social_images to service_role;

-- ================================================================ the guard: nothing else can be queued
create function app.social_queue_designed() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  if new.media_kind = 'photo' and not exists (select 1 from social_images si where si.path = new.media_path and si.removed_at is null) then
    raise exception 'A post uses a picture made for social media (Social pictures), never a website photo or card' using errcode = '23514';
  end if;
  if exists (select 1 from unnest(new.extra_paths) e where not exists (select 1 from social_images si where si.path = e and si.removed_at is null)) then
    raise exception 'A carousel uses social pictures only' using errcode = '23514';
  end if;
  if new.media_kind = 'video' and not exists (select 1 from social_videos v where v.id = new.video_id and v.kind = 'filmed') then
    raise exception 'A video post uses filmed footage: a photo slideshow is not a reel' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger social_queue_designed before insert on social_queue for each row execute function app.social_queue_designed();

-- posts already waiting with a website photo or a slideshow never go out
update social_queue q set status = 'cancelled', error = 'Cancelled by the social rethink (REQ-615): not a social picture or filmed footage'
 where q.status in ('queued', 'due', 'failed')
   and ((q.media_kind = 'photo' and not exists (select 1 from social_images si where si.path = q.media_path))
     or (q.media_kind = 'video' and not exists (select 1 from social_videos v where v.id = q.video_id and v.kind = 'filmed')));

-- ================================================================ paused: the Worker claims nothing
alter function public.server_social_queue_claim() rename to server_social_queue_claim_pre5780;
create function public.server_social_queue_claim() returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare r jsonb;
begin
  if (app.settings()).social_auto_post_paused then
    perform app.job_social_queue();
    return '[]'::jsonb;
  end if;
  r := public.server_social_queue_claim_pre5780();
  return coalesce((select jsonb_agg(e || jsonb_build_object('format', q.format, 'extra_paths', to_jsonb(q.extra_paths))) from jsonb_array_elements(r) e join social_queue q on q.id = (e ->> 'id')::uuid), '[]'::jsonb);
end $$;
select pg_temp.copy_grants('public.server_social_queue_claim()'::regprocedure, 'public.server_social_queue_claim_pre5780()'::regprocedure);

-- ================================================================ approval: a social picture or filmed footage only
create or replace function app.social_cal_decide(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare
  x social_drafts;
  v social_videos;
  v_action text := p ->> 'action';
  v_ch text;
  v_photo text;
  v_extra text[] := '{}';
  v_caption text;
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  q social_queue;
begin
  if not app.marketing_may(p_by) then raise exception 'An Admin, Fleet, customer service or Sales approves social posts' using errcode = '42501'; end if;
  select * into x from social_drafts where id = nullif(p ->> 'id', '')::uuid and source = 'calendar' for update;
  if x.id is null then raise exception 'Post not found' using errcode = 'P0002'; end if;
  perform app.rw_act_as(p_by);
  if v_action = 'approve' then
    if x.status not in ('draft', 'rejected') then raise exception 'This post is already approved or posted' using errcode = '23514'; end if;
    if x.format = 'reel' then
      select * into v from social_videos sv where sv.removed_at is null and sv.kind = 'filmed' and (sv.id = nullif(p ->> 'video', '')::uuid or (nullif(p ->> 'video', '') is null and sv.vehicle_id = x.vehicle_id)) order by sv.created_at desc limit 1;
      if v.id is null then raise exception 'A reel needs filmed footage: film this car, upload the clip under Short video, then approve (a photo slideshow is not a reel)' using errcode = '23514'; end if;
    else
      -- REQ-615: only a picture made for social media (4:5 feed, 9:16 story), never a website photo or card
      select si.path into v_photo from social_images si
       where si.removed_at is null and si.vehicle_id is not distinct from x.vehicle_id and si.format = case when x.format = 'story' then 'story' else 'feed' end
       order by si.created_at desc limit 1;
      if v_photo is null then raise exception 'This post has no picture made for social media: make one for this car under Social pictures, then approve' using errcode = '23514'; end if;
      if x.format = 'carousel' then
        select coalesce(array_agg(t.path), '{}') into v_extra from (
          select si.path from social_images si where si.removed_at is null and si.vehicle_id is not distinct from x.vehicle_id and si.format = 'feed' and si.path <> v_photo
           order by si.created_at desc limit 4) t;
        if cardinality(v_extra) = 0 then raise exception 'A carousel needs at least two social pictures of the car: make more under Social pictures, then approve' using errcode = '23514'; end if;
      end if;
    end if;
    v_caption := left(x.caption || case when cardinality(x.hashtags) > 0 then E'\n\n' || array_to_string(x.hashtags, ' ') else '' end, 2200);
    foreach v_ch in array x.channels loop
      -- TikTok takes videos only; it is posted by the Chrome runner from tiktok.com (REQ-765), never by hand
      continue when v_ch = 'tiktok' and x.format <> 'reel';
      continue when v_ch = 'instagram' and x.format = 'reel' and v.mime <> 'video/mp4';
      insert into social_queue (channel, media_kind, media_path, video_id, draft_id, vehicle_id, caption, link, scheduled_at, created_by, format, by_hand, music, extra_paths)
      values (v_ch, case when x.format = 'reel' then 'video' else 'photo' end, case when x.format = 'reel' then v.path else v_photo end, case when x.format = 'reel' then v.id end,
              x.id, x.vehicle_id, v_caption, x.link, app.social_cal_when(x.slot_date, x.best_times ->> v_ch), p_by, x.format, false,
              coalesce(nullif(btrim(coalesce(p ->> 'music', '')), ''), x.music), v_extra)
      returning * into q;
      perform app.social_log(q.id, 'queued', format('%s, approved from the content calendar', v_ch), p_by);
    end loop;
    if q.id is null then raise exception 'None of this post''s channels can take it: an Instagram reel needs an MP4 video' using errcode = '23514'; end if;
    update social_drafts set status = 'approved', approved_by = p_by, approved_at = now(), reject_reason = null, rejected_by = null,
           music = coalesce(nullif(btrim(coalesce(p ->> 'music', '')), ''), music) where id = x.id returning * into x;
  elsif v_action = 'unapprove' then
    if x.status <> 'approved' then raise exception 'Only an approved post can go back to a draft' using errcode = '23514'; end if;
    if exists (select 1 from social_queue k where k.draft_id = x.id and k.status in ('posting', 'posted')) then raise exception 'Part of this post is already published' using errcode = '23514'; end if;
    for q in update social_queue set status = 'cancelled' where draft_id = x.id and status in ('queued', 'due', 'failed') returning * loop
      perform app.social_log(q.id, 'cancelled', 'Back to a draft', p_by);
    end loop;
    update social_drafts set status = 'draft', approved_by = null, approved_at = null where id = x.id returning * into x;
  elsif v_action = 'reject' then
    if x.status not in ('draft') then raise exception 'Only a post waiting for approval can be rejected' using errcode = '23514'; end if;
    if v_reason is null then raise exception 'Say why, so the next calendar learns from it' using errcode = '22023'; end if;
    update social_drafts set status = 'rejected', reject_reason = left(v_reason, 300), rejected_by = p_by where id = x.id returning * into x;
  elsif v_action = 'restore' then
    if x.status <> 'rejected' then raise exception 'Only a rejected post can be restored' using errcode = '23514'; end if;
    update social_drafts set status = 'draft', reject_reason = null, rejected_by = null where id = x.id returning * into x;
  else raise exception 'Unknown action' using errcode = '22023';
  end if;
  return app.social_cal_row(x);
end $$;


-- ================================================================ kit, save and remove (pictures and filmed clips)
alter function app.social_video_kit(uuid, jsonb) rename to social_video_kit_pre5780;
create function app.social_video_kit(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v_vehicle uuid := nullif(p ->> 'vehicle', '')::uuid;
begin
  return app.social_video_kit_pre5780(p_by, p) || jsonb_build_object('budget', app.social_ai_budget(),
    'videos', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'path', x.path, 'mime', x.mime, 'seconds', x.seconds, 'bytes', x.bytes, 'at', x.created_at, 'kind', x.kind) order by x.created_at desc)
                         from (select * from social_videos where vehicle_id = v_vehicle and removed_at is null order by created_at desc limit 10) x), '[]'::jsonb),
    'images', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'path', x.path, 'format', x.format, 'bytes', x.bytes, 'at', x.created_at) order by x.created_at desc)
                         from (select * from social_images where vehicle_id = v_vehicle and removed_at is null order by created_at desc limit 12) x), '[]'::jsonb));
end $$;

-- p: vehicle, path, mime, seconds, bytes, kind (slideshow | filmed)
alter function app.social_video_save(uuid, jsonb) rename to social_video_save_pre5780;
create function app.social_video_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare r jsonb;
begin
  r := app.social_video_save_pre5780(p_by, p);
  if p ->> 'kind' = 'filmed' then update social_videos set kind = 'filmed' where id = (r ->> 'saved')::uuid; end if;
  return app.social_video_kit(p_by, jsonb_build_object('vehicle', p ->> 'vehicle')) || jsonb_build_object('saved', r ->> 'saved');
end $$;

-- p: vehicle, path, format (feed | story), bytes
create function app.social_image_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare v_vehicle uuid := nullif(p ->> 'vehicle', '')::uuid; v_id uuid;
begin
  if not app.marketing_may(p_by) then raise exception 'An Admin, Fleet, customer service or Sales makes social pictures' using errcode = '42501'; end if;
  if v_vehicle is null or not exists (select 1 from vehicles where id = v_vehicle) then raise exception 'Unknown car' using errcode = 'P0002'; end if;
  if coalesce(p ->> 'path', '') !~ ('^vehicles/' || v_vehicle || '/social/img-[0-9a-f-]{36}\.(jpg|png)$') then raise exception 'The picture is not in this car''s social folder' using errcode = '22023'; end if;
  insert into social_images (vehicle_id, format, path, bytes, created_by)
  values (v_vehicle, p ->> 'format', p ->> 'path', (p ->> 'bytes')::bigint, p_by) returning id into v_id;
  return app.social_video_kit(p_by, jsonb_build_object('vehicle', v_vehicle)) || jsonb_build_object('saved', v_id);
end $$;

-- p: id
create function app.social_image_remove(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare x social_images;
begin
  if not app.marketing_may(p_by) then raise exception 'An Admin, Fleet, customer service or Sales makes social pictures' using errcode = '42501'; end if;
  update social_images set removed_at = now() where id = nullif(p ->> 'id', '')::uuid and removed_at is null returning * into x;
  if x.id is null then raise exception 'Unknown picture' using errcode = 'P0002'; end if;
  return app.social_video_kit(p_by, jsonb_build_object('vehicle', x.vehicle_id));
end $$;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5780;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
begin
  if p_call in ('ops_do', 'va_do') and p_name in ('social_image_save', 'social_image_remove') then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    p := coalesce(p, '{}'::jsonb) - '_va';
    return case p_name when 'social_image_save' then app.social_image_save(p_user, p) else app.social_image_remove(p_user, p) end;
  end if;
  return app.door_pre5780(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5780(uuid, text, text, text, jsonb)'::regprocedure);

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'app' and p.proname = any (array['social_queue_designed', 'social_ai_budget', 'social_video_kit', 'social_video_save', 'social_video_kit_pre5780', 'social_video_save_pre5780', 'social_image_save', 'social_image_remove', 'door_pre5780'])
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
