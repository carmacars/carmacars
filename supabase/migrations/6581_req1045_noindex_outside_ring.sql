-- 6581_req1045_noindex_outside_ring.sql
-- REQ-1045 (Abbas Dec 12, after Search Console showed 3.5M pages "Crawled - currently not indexed", all of them the long tail of
-- car x year x small town and term x car x year x town pages): a page with no real data of its own is noindex (still live, still
-- linked, canonical to its year or term page) and rejoins by itself when its place enters the sitemap ring (6580).
--   A. app.place_hub_indexable: a city or town (kind 5) or neighbourhood (kind 6) page is indexable only inside the ring;
--      countries, provinces, regions, areas, airports and landmarks are unchanged.
--   B. app.vehicle_year_place_page: the year-in-a-place page (and so /t/, /rent-vs-own and /buy twins, which read its indexable)
--      follows the same rule.
-- Re-run safe (patch_fn skips a definition that already has the text). No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '6581: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.place_hub_indexable(places, place_terms, boolean, integer)'::regprocedure,
  'and t.is_active and t.canonical_slug is null and p.kind <> 8',
  'and t.is_active and t.canonical_slug is null and p.kind <> 8
     and (p.kind not in (5, 6) or exists (select 1 from app.sitemap_ring_place r where r.place_id = p.id))');

select pg_temp.patch_fn('app.vehicle_year_place_page(text, text, integer, text)'::regprocedure,
  'v_ok := (base ->> ''indexable'')::boolean and s.vpage_place_index;',
  'v_ok := (base ->> ''indexable'')::boolean and s.vpage_place_index
           and (pl ->> ''kind'' not in (''city'', ''neighbourhood'') or exists (select 1 from app.sitemap_ring_place r where r.place_id = (pl ->> ''id'')::integer));');
