-- 5491_req680_delete_off_market_places.sql
-- REQ-680. The owner, Nov 30: "let's just delete every neighborhood page within other provinces and USA and Mexico. Those
-- pages don't need to exist at all. ... let's just keep every province, USA and Mexico as multipliers to substitute
-- neighborhoods instead of every neighbourhood within them." Confirmed Dec 4 on the decision card ("Yes, delete them").
-- Amends 2402 (regions switched off, nothing deleted) and REQ-169 (switch back) for these places.
--   A. app.places_off_market_delete() deletes every place outside Ontario but the multipliers: the countries (Canada, the
--      United States, Mexico) and the provinces and territories of Canada. US and Mexican states go too: the USA and
--      Mexico are one place each. Their staging rows go, and each region's place count is set to what is left.
--   B. Every region is on again, so each province's page and the US and Mexico pages answer and are in the sitemaps;
--      with no place left under them, no neighbourhood page comes back. The edge answers any address of a deleted place
--      410 whatever the switches say (web/src/lib/edge/scraper-guard.ts deletedPlace).
--   C. A country page still says we operate in Ontario only (public_place_hub "operating" read the switches).
-- No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5491: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ A. the delete
create function app.places_off_market_delete() returns integer
language plpgsql security definer set search_path = public, app as $$
declare v_on smallint := (select id from place_regions where code = 'CA-ON'); n integer;
begin
  if v_on is null then raise exception 'places_off_market_delete: no CA-ON region'; end if;
  delete from places p
   where (p.country <> 'CA' and p.kind <> 1)
      or (p.country = 'CA' and p.kind > 2 and p.region_id is not null and p.region_id <> v_on);
  get diagnostics n = row_count;
  delete from places_staging s where (s.country <> 'CA' and s.kind <> 1) or (s.country = 'CA' and s.kind > 2 and s.region_code is distinct from 'CA-ON');
  update place_regions r set places = x.n
    from (select r2.id, (select count(*) from places p where p.region_id = r2.id)::integer n from place_regions r2) x
   where x.id = r.id and r.places is distinct from x.n;
  return n;
end $$;
revoke all on function app.places_off_market_delete() from public, anon, authenticated;
grant execute on function app.places_off_market_delete() to service_role;
comment on function app.places_off_market_delete() is 'REQ-680 (5491): deletes every place outside Ontario but the countries and the Canadian provinces and territories; the number deleted.';

do $$
declare n integer;
begin
  perform set_config('statement_timeout', '0', true);
  n := app.places_off_market_delete();
  -- ============================================================== B. every region on
  update place_regions set is_enabled = true where not is_enabled;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (null, 'places_off_market_deleted', 'places', 'outside Ontario', jsonb_build_object('places_deleted', n,
          'kept', (select count(*) from places p left join place_regions r on r.id = p.region_id where r.code is distinct from 'CA-ON')));
end $$;
comment on column place_regions.is_enabled is 'Pages and sitemaps for this region''s places (Admin > Settings > Search). 5491: every place outside Ontario but the provinces, the USA and Mexico is deleted, so every region is on.';

-- ================================================================ C. where we operate
select pg_temp.patch_fn('app.public_place_hub(text, text, text)'::regprocedure,
  'where q.kind = 2 and q.is_active and pr.is_enabled and q.country',
  'where q.kind = 2 and q.is_active and pr.code = ''CA-ON'' and q.country');

-- the hub's provinces and countries and the place directory follow at once; the stored sitemap rows follow within 10
-- minutes (app.sitemap_rows_refresh), and the edge answers a deleted place 410 meanwhile
select app.place_roots_refresh(), app.place_directory_refresh();
