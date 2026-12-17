-- 5432 (R50 hotfix 2; REQ-167): the sitemap lists a model page only when a published car makes it. app.public_sitemap
-- listed the model page of a car that is only paused, and a model that is not in the catalog answers 404 until a
-- published car has it (app.vehicle_model_page reads app.vpage_cars: published listings only). A paused car's own page
-- stays listed (it answers 200). Found by 99_r50h2_sitemap_live_pages after 99_r39_showroom_photos left a paused car
-- (Mercedes-Benz C 300 sqZ): "/cars/mercedes-benz/c-300-sqz (hubs): 404". From the live definition (0035, unchanged since).
-- SCHEMA_MARKER 5432. Re-run safe: create or replace.
create or replace function app.public_sitemap() returns table (path text, kind text, lastmod timestamptz)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with cars as (
    select l.slug, l.status, v.make, v.model, l.canonical_vehicle_id,
           greatest(l.content_updated_at,
                    (select max(ph.approved_at) from vehicle_photos ph where ph.vehicle_id = v.id and ph.is_public and ph.status = 'approved' and ph.replaced_at is null),
                    (select max(rc.created_at) from rate_cards rc where rc.vehicle_id = v.id and rc.effective_from <= now())) as lastmod
      from vehicle_listings l join vehicles v on v.id = l.vehicle_id
     where l.status in ('published', 'paused') and v.management_mode <> 'turo_only' and l.slug is not null and not v.is_sample)
  select '/cars/' || slug, 'car', lastmod from cars where canonical_vehicle_id is null
  union all
  select app.model_hub_path(min(make), min(model)), 'model_hub', max(lastmod) from cars where status = 'published' group by app.slugify(make || ' ' || model)
  order by 2, 1
$$;
