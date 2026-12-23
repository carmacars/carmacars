-- 7404_req1176_sitemaps_list_indexable.sql
-- REQ-1176 (follow-up, Dec 22) and incidents 695, 696 and 697.
--   A. The sitemaps listed pages that say noindex. 6581 made a city or neighbourhood page outside the ring noindex and 6580 took
--      those out of the place files, but two other lists kept them: the priority sitemap (every Ontario place nearest us for the first
--      terms) and the tracker install pages. Google was asked first for pages we tell it to leave out, and the coverage sample (a third
--      of it from the priority file) counted them as not indexed, which holds the ring back. Both lists follow the ring now.
--   B. A stored 404 was never cleared once the page worked again, so its incident stayed open (30 days). The gsc workflow asks the live
--      site for every stored 404 (app.gsc_missing_paths) and reports what answers (app.gsc_live_store): a row the site check wrote is
--      removed, a row from Google is kept with live_ok_at and raises no incident until Google meets the page missing again.
--   C. gsc.car-redirect is on again: its breaker opened on addresses it cannot redirect (deep /cars/ pages, fixed in the page code).
-- Re-run safe. No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '7404: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ A. the lists follow the ring
select pg_temp.patch_fn('app.sitemap_priority_refresh()'::regprocedure,
  'where p.is_active and p.kind in (4, 5, 6) and p.lat is not null',
  'where p.is_active and p.kind in (4, 5, 6) and p.lat is not null
               and (p.kind = 4 or exists (select 1 from app.sitemap_ring_place rp where rp.place_id = p.id))');

-- nearest first among the ring's cities; none while the car rental place pages are out of search (the install page is noindex then)
create or replace function public.tracker_install_places(p_limit integer default 60) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', c.slug, 'name', c.name, 'km', round(c.km)) order by c.km, c.slug), '[]'::jsonb)
    from (select n.slug, n.name, n.km from app.settings() s, app.near_cities(100000) n
           where s.tracker_product_enabled and s.place_hubs_index
             and exists (select 1 from places p join app.sitemap_ring_place rp on rp.place_id = p.id where p.slug = n.slug)
           order by n.km, n.slug limit greatest(1, least(coalesce(p_limit, 60), 300))) c
$$;

-- the stored lists now, not at the next run of their jobs
select app.sitemap_priority_refresh();
update app.sitemap_reads_cache set v = public.tracker_install_places(200), refreshed_at = now() where name = 'tracker_install_places';

-- ================================================================ B. stored 404s are asked again on the live site
alter table app.gsc_url_inspection add column if not exists live_ok_at timestamptz;
comment on column app.gsc_url_inspection.live_ok_at is '7404: when the live site last answered this page Google reports as not found. No incident until Google crawls it missing after that.';

create or replace function app.gsc_missing_paths() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(x.path), '[]'::jsonb) from (select path from app.gsc_url_inspection where state ~* '^not found' order by inspected_at desc limit 300) x
$$;
create or replace function app.gsc_live_store(p_ok jsonb, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_gone integer; v_ok integer;
begin
  delete from app.gsc_url_inspection u where u.state ~* '^not found.*seen by the site check' and coalesce(p_ok, '[]'::jsonb) ? u.path;
  get diagnostics v_gone = row_count;
  update app.gsc_url_inspection u set live_ok_at = p_now where u.state ~* '^not found' and coalesce(p_ok, '[]'::jsonb) ? u.path;
  get diagnostics v_ok = row_count;
  return jsonb_build_object('removed', v_gone, 'answering', v_ok);
end $$;
revoke all on function app.gsc_missing_paths(), app.gsc_live_store(jsonb, timestamptz) from public, anon, authenticated;
grant execute on function app.gsc_missing_paths(), app.gsc_live_store(jsonb, timestamptz) to service_role;

select pg_temp.patch_fn('app.heal_signals_pre5101(timestamptz)'::regprocedure,
  'and x.inspected_at > p_now - interval ''30 days''',
  'and x.inspected_at > p_now - interval ''30 days''
               and (x.live_ok_at is null or x.last_crawl > x.live_ok_at)');

-- ================================================================ C. the playbook
update heal_playbooks set enabled = true, consecutive_failures = 0, disabled_reason = null where key = 'gsc.car-redirect' and not enabled;
