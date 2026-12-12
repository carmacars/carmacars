-- 6600 (REQ-1052, Dec 12): a car with real public photos never shows a sample cover while its Gemini render is pending.
-- What went wrong (Maserati Levante, Bentley Bentayga): 14 and 15 real photos on the site, but every one was filed as a detail
-- ("other") and the outside ones (front, rear) were not public yet. The fallback of 5064 (no live studio render: the photos
-- as before release 50) hands the gallery to 2890's rule "the first photo must be an outside photo, else no gallery", so it
-- came back empty and the car showed its sample photos (the card said "sample", first photo "placeholder").
-- Now: with no live studio render and no usable outside photo, the gallery is the car's own public photos in the standard
-- order (outside first, detail last) and the first one is the cover. A sample cover stays only for a car with no real public
-- photo at all. The listing row follows the gallery: a sample cover on a car that has real public photos is built again from it.
-- No applied migration is edited. SCHEMA_MARKER 6600.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
  execute format('revoke all on function %s from public, anon, authenticated', p_old);
end $$;

-- the car's own public photos, one gallery entry each, in the standard order (app.photo_rank); the first is the cover.
-- Real, approved, public, plate checked, no watermark: the photos as before release 50, which is what this fallback shows (an old
-- Cloudflare edit is kept out beside a studio view by 5810, not here: the car has no studio view yet).
create function app.photo_real_public_gallery(p_vehicle uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(t.e || jsonb_build_object('is_cover', t.k = 1) order by t.k), '[]'::jsonb)
    from (select jsonb_build_object('path', ph.processed_path, 'variants', coalesce(ph.variants, '[]'::jsonb),
                 'alt', coalesce(nullif(btrim(ph.alt_text), ''), app.vehicle_name(p_vehicle) || ', ' || lower(coalesce(st.label, 'photo'))),
                 'width', coalesce(ph.width, 1800), 'height', coalesce(ph.height, 1200), 'shot', ph.shot_type, 'label', coalesce(st.label, ph.shot_type)) e,
                 row_number() over (order by app.photo_rank(ph.shot_type), ph.is_cover desc, ph.sort_order, ph.created_at, ph.id) k
            from vehicle_photos ph left join listing_shot_types st on st.code = ph.shot_type
           where ph.vehicle_id = p_vehicle and not coalesce((select v.is_sample from vehicles v where v.id = p_vehicle), true)
             and not ph.r48 and not coalesce(ph.ai_generated, false) and ph.replaced_at is null and ph.status = 'approved' and ph.is_public
             and ph.plate_status in ('covered', 'not_visible')
             and nullif(ph.processed_path, '') is not null and ph.processed_path !~ '^/'
             and not coalesce(ph.quality_flags ? 'watermark', false)) t
$$;
comment on function app.photo_real_public_gallery(uuid) is 'REQ-1052 (6600): the car''s own public photos in the standard order, the first one the cover; empty for a sample car or a car with none.';
revoke all on function app.photo_real_public_gallery(uuid) from public, anon, authenticated;
grant execute on function app.photo_real_public_gallery(uuid) to service_role;

-- the fallback gallery (5064): as before, but an empty one or a sample one gives way to the car's real public photos
create or replace function app.photo_fallback_gallery(p_vehicle uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare o jsonb; r jsonb;
begin
  select coalesce(jsonb_agg(t.e || jsonb_build_object('is_cover', t.k = 1) order by t.k), '[]'::jsonb) into o
    from (select e, row_number() over (order by n) k
            from jsonb_array_elements(coalesce(app.public_listing_photos_pre3701(p_vehicle), '[]'::jsonb)) with ordinality a(e, n)
           where not app.photo_render_hidden(p_vehicle, e ->> 'path')) t;
  if jsonb_array_length(o) = 0 or coalesce((o -> 0 ->> 'sample')::boolean, false) then
    r := app.photo_real_public_gallery(p_vehicle);
    if jsonb_array_length(r) > 0 then return r; end if;
  end if;
  return o;
end $$;

-- the listing row: a sample cover on a car with real public photos and no live studio view is built again from the gallery
alter function app.photo_row_cover(uuid, jsonb) rename to photo_row_cover_pre6600;
create function app.photo_row_cover(p_vehicle uuid, r jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if r is not null and coalesce((r ->> 'sample_photos')::boolean, false) and not app.photo_has_live_render(p_vehicle)
     and jsonb_array_length(app.photo_real_public_gallery(p_vehicle)) > 0 then
    return app.photo_row_cover_pre6600(p_vehicle, r - 'cover');
  end if;
  return app.photo_row_cover_pre6600(p_vehicle, r);
end $$;
comment on function app.photo_row_cover(uuid, jsonb) is 'REQ-1052 (6600): never a sample cover while the car has real public photos; with a live studio view the cover is the gallery''s first photo (3701).';
select pg_temp.copy_grants('app.photo_row_cover(uuid, jsonb)'::regprocedure, 'app.photo_row_cover_pre6600(uuid, jsonb)'::regprocedure);

-- the listing cache and the landing pages' snapshots hold the new covers
do $$
begin
  perform app.listing_cache_refresh(array(select l.vehicle_id from vehicle_listings l where l.status in ('published', 'paused')));
  perform app.seo_snapshot_refresh();
exception when undefined_function then null;
end $$;

-- the self-check after a deploy (2400): a Gemini-made photo is not a real photo uploaded. 22 cars with only pending Gemini
-- views were flagged "stand-in with a real photo uploaded" on Dec 12; only a car with a real upload (an original that is not
-- a Gemini render) counts. Same function as 2400 otherwise.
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
