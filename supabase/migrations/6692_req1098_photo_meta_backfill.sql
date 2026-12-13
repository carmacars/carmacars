-- REQ-1098: the backfill of the photo metadata (6691). app.photo_meta_due(limit) lists the stored photos, smaller copies and
-- cutouts not stamped yet; app.photo_meta_mark(paths) records the stamped ones (public.photo_meta_done), so the backfill
-- runs once over the existing files, a rerun gives nothing, and every later file is stamped within minutes of being written
-- (web/src/server/photo-meta.ts, called by the listing worker's door).
-- Test: supabase/tests/99_r48_plates_present.sql (6692 lines). SCHEMA_MARKER 6692.
set local check_function_bodies = off;

create table if not exists photo_meta_done (
  path    text primary key,
  done_at timestamptz not null default now()
);
alter table photo_meta_done enable row level security;
create policy admin_all on photo_meta_done for all to authenticated using (app.is_admin()) with check (app.is_admin());
comment on table photo_meta_done is 'Files of the public bucket the metadata backfill has stamped (service role only).';

create or replace function app.photo_meta_due(p_limit integer default 50) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(x.p), '[]'::jsonb) from (
    select distinct p from (
      select ph.processed_path as p from vehicle_photos ph where ph.processed_path is not null
      union all select e ->> 'path' from vehicle_photos ph
                  cross join lateral jsonb_array_elements(case when jsonb_typeof(ph.variants) = 'array' then ph.variants else '[]'::jsonb end) e
      union all select k.path from site_cutouts k where k.path is not null
    ) a where p is not null and p <> '' and not exists (select 1 from photo_meta_done d where d.path = a.p)
    order by p limit least(greatest(coalesce(p_limit, 50), 1), 500)) x
$$;

create or replace function app.photo_meta_mark(p_paths text[]) returns integer
language sql security definer set search_path = public, app, pg_temp as $$
  with i as (insert into photo_meta_done (path) select distinct unnest(p_paths) on conflict do nothing returning 1) select count(*)::integer from i
$$;

create or replace function public.photo_meta_due(p_limit integer default 50) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.photo_meta_due(p_limit) $$;
create or replace function public.photo_meta_mark(p_paths text[]) returns integer
language sql security definer set search_path = public, app, pg_temp as $$ select app.photo_meta_mark(p_paths) $$;

revoke all on function app.photo_meta_due(integer), app.photo_meta_mark(text[]), public.photo_meta_due(integer), public.photo_meta_mark(text[]) from public, anon, authenticated;
grant execute on function app.photo_meta_due(integer), app.photo_meta_mark(text[]), public.photo_meta_due(integer), public.photo_meta_mark(text[]) to service_role;

-- REQ-1098 (Abbas Dec 12: rendered photos stay first, never a raw photo ahead of a render): the self-check flags a stand-in only for a car
-- with a real EXTERIOR original that is approved and plate checked. An interior-only or pending upload cannot be shown (3701), so it is not a finding.
create or replace function app.selfqa_db_findings(p_standin_slugs text[] default '{}') returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with s as (select (app.settings()).listing_cutout_min_quality as q),
  listed as (
    select l.vehicle_id, l.slug from vehicle_listings l join vehicles v on v.id = l.vehicle_id
     where l.status = 'published' and not v.is_sample and v.retired_at is null
  ),
  uploaded as (
    select distinct ph.vehicle_id from vehicle_photos ph
     where ph.replaced_at is null and coalesce(ph.original_path, '') <> '' and not ph.r48 and not coalesce(ph.ai_generated, false)
       and app.photo_rank(ph.shot_type) < 20 and ph.status = 'approved' and ph.plate_status in ('covered', 'not_visible')
  ),
  standin as (
    select l.slug from listed l join uploaded u on u.vehicle_id = l.vehicle_id
     where l.slug = any (coalesce(p_standin_slugs, '{}'))
        or not exists (select 1 from vehicle_photos ph where ph.vehicle_id = l.vehicle_id and ph.is_public and ph.replaced_at is null and ph.processed_path is not null)
  ),
  lowmask as (
    select l.slug, (ph.showroom ->> 'mask_quality')::numeric as q from listed l
      join vehicle_photos ph on ph.vehicle_id = l.vehicle_id and ph.is_cover and ph.is_public and ph.replaced_at is null
     where jsonb_typeof(ph.showroom -> 'mask_quality') = 'number' and not coalesce((ph.showroom ->> 'used_original')::boolean, false)
       and (ph.showroom ->> 'mask_quality')::numeric < (select q from s)
  )
  select coalesce((select jsonb_agg(jsonb_build_object('check', 'standin_with_photo', 'detail', 'Listed car on the studio stand-in with a real photo uploaded: /cars/' || coalesce(slug, '?')) order by slug) from (select distinct slug from standin) x), '[]'::jsonb)
      || coalesce((select jsonb_agg(jsonb_build_object('check', 'low_mask_cover', 'detail', 'Cover made from a low quality cut-out (' || round(q, 2) || '): /cars/' || coalesce(slug, '?')) order by slug) from lowmask), '[]'::jsonb)
$$;
