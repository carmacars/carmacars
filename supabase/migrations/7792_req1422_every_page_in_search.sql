-- REQ-1422: Google is offered every page that exists. The search term, for-sale, detailing and body shop trees and every place come
-- back into search and into the sitemaps (this ends REQ-1153's strong pages only and REQ-851's short sitemap list). The colour
-- switch stays off: a colour address forwards to its year page. Removed and private pages are untouched.
-- The car-in-a-place sitemap files were the database's heaviest reads (REQ-785), so the website now makes them from one stored list
-- (sitemap_reads_cache, vehicle_tier_lists) with no database call for a file.
set search_path = public, app, extensions, pg_catalog;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7792: "%" is not once in %', p_old, p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- years: the model years with a page, [path, date]; places: every Ontario place, [slug, date, whether it is a city]; own: every
-- model year with a renting and owning page (a year merged into its generation keeps its own), 'make/model/year'; installs: whether
-- the place pages, and so the tracker's install pages, are in search
create function public.vehicle_tier_lists() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object(
    'years', (select coalesce(jsonb_agg(jsonb_build_array(app.vpage_path(y.make_slug, y.model_slug, y.year), y.lastmod) order by y.ord), '[]'::jsonb)
                from app.vpage_year_indexed(0, 2147483647) y),
    'places', (select coalesce(jsonb_agg(jsonb_build_array(m.slug, m.updated, coalesce(p.kind = 5, false)) order by m.ord), '[]'::jsonb)
                 from app.vpage_matrix_places(0, 2147483647) m left join places p on p.slug = m.slug),
    'own', (select coalesce(jsonb_agg(c.make_slug || '/' || c.model_slug || '/' || c.year order by c.make_slug, c.model_slug, c.year), '[]'::jsonb)
              from vehicle_catalog_years c where c.year >= (app.settings()).vpage_min_year),
    'installs', (app.settings()).place_hubs_index)
$$;
revoke all on function public.vehicle_tier_lists() from public, anon, authenticated;
grant execute on function public.vehicle_tier_lists() to service_role;

-- stored with the shape of the vehicle sitemaps, by the same half-hourly job
select pg_temp.patch_fn('app.vehicle_sitemap_shape_refresh()'::regprocedure, 'v := app.vehicle_sitemap_shape_live();',
  $n$begin
    insert into app.sitemap_reads_cache (name, v, refreshed_at) values ('vehicle_tier_lists', public.vehicle_tier_lists(), now())
      on conflict (name) do update set v = excluded.v, refreshed_at = excluded.refreshed_at;
  exception when query_canceled or others then  -- the last good lists stay, and the shape is still stored
    raise warning '7792: the vehicle_tier_lists were not stored: %', sqlerrm;
  end;
  v := app.vehicle_sitemap_shape_live();$n$);

-- the tracker's install pages come from the same list now (every place, not the 200 nearest cities)
select pg_temp.patch_fn('app.sitemap_rows_refresh()'::regprocedure, $o$('tracker_install_places', 'select public.tracker_install_places(200)'),$o$, '');
delete from app.sitemap_reads_cache where name = 'tracker_install_places';

-- the website no longer reads the tier files slice by slice (IndexNow keeps app.vehicle_tier_sitemap)
drop function public.vehicle_tier_sitemap(integer, bigint, integer);
drop function app.vehicle_tier_sitemap_unslotted(integer, bigint, integer);

-- no ring: every place is in search. A place joins the moment it is added; the daily job takes in one switched back on
create function app.sitemap_ring_place_added() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (app.settings()).sitemap_place_ring is null then
    insert into app.sitemap_ring_place (place_id) select n.id from added n where n.is_active and n.kind > 2 and n.kind <> 8 on conflict do nothing;
  end if;
  return null;
end $$;
revoke all on function app.sitemap_ring_place_added() from public, anon, authenticated;
grant execute on function app.sitemap_ring_place_added() to service_role;
create trigger places_sitemap_ring after insert on places referencing new table as added for each statement execute function app.sitemap_ring_place_added();
select pg_temp.patch_fn('app.sitemap_ring_tick(timestamptz)'::regprocedure,
  $o$return jsonb_build_object('changed', false, 'why', 'no ring: every place is listed');$o$,
  $n$return jsonb_build_object('changed', false, 'why', 'no ring: every place is listed', 'places', app.sitemap_ring_refresh());$n$);

do $$
declare o program_settings; n program_settings;
begin
  select * into o from app.settings();
  update program_settings set vpage_term_index = true, vpage_buy_index = true, vpage_detailing_index = true, vpage_bodyshop_index = true,
         vpage_place_index = true, sitemap_place_ring = null where id = o.id;  -- the trigger fills the ring with every place
  perform set_config('app.settings_gen', gen_random_uuid()::text, true);
  select * into n from app.settings();
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  select null, 'search_every_page', 'program_settings', 'req1422',
         jsonb_build_object('term', o.vpage_term_index, 'buy', o.vpage_buy_index, 'detailing', o.vpage_detailing_index, 'bodyshop', o.vpage_bodyshop_index, 'place', o.vpage_place_index, 'place_ring', o.sitemap_place_ring),
         jsonb_build_object('term', n.vpage_term_index, 'buy', n.vpage_buy_index, 'detailing', n.vpage_detailing_index, 'bodyshop', n.vpage_bodyshop_index, 'place', n.vpage_place_index, 'place_ring', n.sitemap_place_ring);
end $$;
select app.vehicle_sitemap_shape_refresh();
