-- 5814 (REQ-108; docs/changes/2026-12-04-tw6jrh-w2.md): the every-page photo check.
-- The owner (Oct 25): "My website also desperately needs photos." Rule: licensed stock photos with their credit on the SEO
-- pages (0149: every stock photo keeps its author, licence and source, and the page shows the credit; since 5814 a section
-- photo an Admin sets in Site content can carry the same credit), real fleet photos through the photo flow.
-- Done when: every published page and car has a real or approved photo. app.photo_page_check (Admin > Settings > Vehicle
-- pages, admin_read photo_pages) lists what has none:
--   * the published pages of the sitemaps (the stored rows, 5321) with no image;
--   * the published cars whose gallery is only the built-in sample picture of their body type (no photo of the model), and those still on sample photos;
--   * the vehicle model pages with no licensed photo of the model (the stock photos' coverage, 0149) and the kinds of place
--     and service page with no generic photo.
-- Tests: supabase/tests/99_req108_photo_check.sql.
set local check_function_bodies = off;

create function app.photo_page_check() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with pages as (
    select c.path, c.kind, coalesce(jsonb_typeof(c.images) = 'array' and jsonb_array_length(c.images) > 0, false) has
      from app.sitemap_rows_cache c),
  cars as (
    select l.vehicle_id, l.slug, app.vehicle_name(l.vehicle_id) as name, app.public_listing_photos(l.vehicle_id) g
      from vehicle_listings l join vehicles v on v.id = l.vehicle_id
     where l.status = 'published' and not v.is_sample),
  carx as (
    select vehicle_id, slug, name,
           not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(g) = 'array' then g else '[]'::jsonb end) e where e ->> 'builtin' is null) as none,
           coalesce(jsonb_typeof(g) = 'array' and not exists (select 1 from jsonb_array_elements(g) e where not coalesce((e ->> 'sample')::boolean, false)), true) as sample_only
      from cars),
  cov as (select app.stock_photo_coverage() c),
  slots as (select s from unnest(array['rental', 'detailing', 'bodyshop', 'sale']) s)
  select jsonb_build_object(
    'pages', (select count(*) from pages), 'pages_without', (select count(*) from pages where not has),
    'pages_list', coalesce((select jsonb_agg(jsonb_build_object('path', path, 'kind', kind) order by kind, path) from (select * from pages where not has order by kind, path limit 200) x), '[]'::jsonb),
    'cars', (select count(*) from carx), 'cars_without', (select count(*) from carx where none),
    'cars_sample', (select count(*) from carx where sample_only and not none),
    'cars_list', coalesce((select jsonb_agg(jsonb_build_object('vehicle_id', vehicle_id, 'slug', slug, 'name', name, 'state', case when none then 'none' else 'sample' end) order by none desc, name)
                           from carx where none or sample_only), '[]'::jsonb),
    'models', (cov.c ->> 'models')::integer, 'models_without', (cov.c ->> 'models')::integer - (cov.c ->> 'models_with_photo')::integer,
    'popular_missing', cov.c -> 'popular_missing',
    'slots_without', coalesce((select jsonb_agg(s order by s) from slots where coalesce((cov.c -> 'generic' ->> s)::integer, 0) = 0), '[]'::jsonb),
    'checked_at', now())
    from cov
$$;
comment on function app.photo_page_check() is 'REQ-108 (5814): every published page and car without a real or approved photo (pages of the sitemaps, cars on the placeholder or sample photos, model pages and place or service kinds without a licensed photo).';

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5814;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'admin_read' and p_name = 'photo_pages' then
    perform app.door_begin(p_user, p_aal);
    if not app.user_is_admin(p_user) then raise exception 'Admins only' using errcode = '42501'; end if;
    return app.photo_page_check();
  end if;
  return app.door_pre5814(p_user, p_aal, p_call, p_name, p);
end $$;
do $$
declare g text;
begin
  execute 'revoke all on function app.door(uuid, text, text, text, jsonb) from public, anon, authenticated';
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.door_pre5814(uuid, text, text, text, jsonb)', 'execute') then execute format('grant execute on function app.door(uuid, text, text, text, jsonb) to %I', g); end if;
  end loop;
end $$;
revoke all on function app.photo_page_check(), app.door_pre5814(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.photo_page_check(), app.door_pre5814(uuid, text, text, text, jsonb) to service_role;
