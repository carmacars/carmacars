-- REQ-1512: one search has one page. A place with a written landing page (/car-rental/toronto) also had its own place page
-- (/car-rental/toronto-on), and so had each way of renting in Toronto (/car-rental/suv and /car-rental/suv-rental/toronto-on): both
-- said "index me" and competed. The rule that joined them (0095) compared the place's slug with 'toronto', and the live slug is
-- 'toronto-on'. From here places.landing_slug says which landing page a place has; it follows the list of landing pages by itself (a
-- trigger), and every address, link and sitemap is worked out from it. No place is renamed: its other pages keep their addresses.
set search_path = public, app, extensions, pg_catalog;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text, p_times integer default 1) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> p_times then raise exception '7916: "%" is not % times in %', p_old, p_times, p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

create index places_landing_idx on public.places (landing_slug) where landing_slug is not null;

-- the landing page of each place: the airport by its code, else the Ontario city, neighbourhood or landmark of that name (a city before
-- a neighbourhood, the larger one first); the place it already has stays. A landing page that is switched off, gone or not written yet
-- lets its place go (public_seo_page shows a page only once it has text).
create function app.places_link_landings() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  with want as (
    select distinct on (w.slug) w.slug, p.id
      from (select s.slug, s.facts ->> 'airport_code' iata, lower(regexp_replace(s.name, ' \(.*\)$', '')) nm from seo_pages s where s.kind = 'location' and s.is_active and s.copy <> '{}'::jsonb) w
      join places p on p.is_active and p.region_id = (select id from place_regions where code = 'CA-ON')
       and case when w.iata is not null then p.kind = 7 and p.iata = w.iata else p.kind in (5, 6, 8) and lower(p.name) = w.nm end
     order by w.slug, (p.landing_slug = w.slug) desc nulls last, p.kind, p.population desc nulls last, p.id),
  one as (select distinct on (id) id, slug from want order by id, slug)
  update places p set landing_slug = o.slug
    from places q left join one o on o.id = q.id
   where q.id = p.id and (o.id is not null or q.landing_slug is not null) and p.landing_slug is distinct from o.slug;
  get diagnostics n = row_count;
  return n;
end $$;
create function app.seo_pages_link_places() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.places_link_landings();
  return null;
end $$;
create trigger seo_pages_link_places after insert or delete or update of slug, kind, name, is_active, facts, copy on public.seo_pages
  for each statement execute function app.seo_pages_link_places();

-- the landing page that is a rental term's page for Toronto: the first term of each landing page. The others keep their own page, because
-- they are another search ("car subscription" beside "monthly car rental").
create function app.place_term_landing(p_term text) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select t.landing_slug from place_terms t
   where t.slug = p_term and t.vertical = 'rental' and t.canonical_slug is null and t.is_active
     and exists (select 1 from seo_pages s where s.slug = t.landing_slug and app.seo_page_indexable(s) and s.copy <> '{}'::jsonb)
     and not exists (select 1 from place_terms o where o.landing_slug = t.landing_slug and o.vertical = 'rental' and o.canonical_slug is null and o.is_active
                        and (o.sort_order, o.slug) < (t.sort_order, t.slug))
$$;

-- the one address of a term in a place
create function app.place_hub_link(p_vertical text, p_term text, p public.places) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when p_vertical = 'rental' and p_term = 'car-rental' and p.landing_slug is not null then app.seo_page_path(p.landing_slug)
    when p_vertical = 'rental' and p.landing_slug = 'toronto' and app.place_term_landing(p_term) is not null then app.seo_page_path(app.place_term_landing(p_term))
    else app.place_hub_path(p_vertical, p_term, p.slug) end
$$;

-- a place says which landing page it has, so the links of the website go straight to it
select pg_temp.patch_fn('app.place_brief(places)'::regprocedure,
  '''region_name'', (select r.name from place_regions r where r.id = p.region_id))',
  '''region_name'', (select r.name from place_regions r where r.id = p.region_id))
         || case when p.landing_slug is null then ''{}''::jsonb else jsonb_build_object(''landing_slug'', p.landing_slug) end');
select pg_temp.patch_fn('public.place_directory_page(integer)'::regprocedure, 'jsonb_build_object(''slug'', p.slug,', 'jsonb_build_object(''slug'', p.slug, ''landing_slug'', p.landing_slug,');
-- a landing page says which place it is, so its place pages are linked from it
select pg_temp.patch_fn('app.public_seo_links()'::regprocedure,
  '''path'', app.seo_page_path(p.slug))',
  '''path'', app.seo_page_path(p.slug),
                                      ''place_slug'', case when p.kind = ''location'' then (select q.slug from places q where q.landing_slug = p.slug and app.place_enabled(q) order by q.id limit 1) end)');

select pg_temp.patch_fn('app.public_place_hub_pre2402(text,text,text)'::regprocedure, 'app.place_hub_path(x.vertical, x.slug, p.slug)', 'app.place_hub_link(x.vertical, x.slug, p)');
select pg_temp.patch_fn('app.public_place_hub_pre2402(text,text,text)'::regprocedure, 'app.place_hub_path(''rental'', x.slug, p.slug)', 'app.place_hub_link(''rental'', x.slug, p)');
select pg_temp.patch_fn('app.public_place_hub_pre2402(text,text,text)'::regprocedure,
  'case when t.landing_slug is not null and exists (select 1 from seo_pages sp where sp.slug = t.landing_slug and app.seo_page_indexable(sp)) then app.seo_page_path(t.landing_slug) end',
  'app.seo_page_path(app.place_term_landing(t.slug))');
select pg_temp.patch_fn('public.place_terms_public()'::regprocedure, '''lead_kind'', t.lead_kind)',
  '''lead_kind'', t.lead_kind, ''landing_path'', app.seo_page_path(app.place_term_landing(t.slug)))');

-- any other address of a page moves to it. A place is found by its own slug or by its landing page's; the landing page itself reads its
-- place by its own slug. A place's base page answers with its facts too: the website before this release reads them (it goes live a few
-- minutes after the migration), and so does the tracker's install page of the place.
alter function app.public_place_hub(text, text, text) rename to public_place_hub_pre7916;
create function app.public_place_hub(p_vertical text, p_term text, p_place text) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_asked text := lower(btrim(p_place)); v_term text := app.place_term_root(lower(btrim(p_term))); p places; t place_terms; v_to text; v jsonb;
begin
  select * into p from places where slug = v_asked order by id limit 1;
  if p.id is null then select * into p from places where landing_slug = v_asked order by id limit 1; end if;
  select * into t from place_terms where slug = v_term and vertical = p_vertical and is_active;
  if p.id is null or t.slug is null or not app.place_enabled(p) then return app.public_place_hub_pre7916(p_vertical, p_term, coalesce(p.slug, p_place)); end if;
  v_to := app.place_hub_link(t.vertical, t.slug, p);
  if v_to <> app.place_hub_path(t.vertical, lower(btrim(p_term)), v_asked) and not (t.vertical = 'rental' and lower(btrim(p_term)) = 'car-rental') then
    return jsonb_build_object('redirect', v_to, 'path', app.place_hub_path(t.vertical, lower(btrim(p_term)), v_asked),
                              'term', jsonb_build_object('slug', lower(btrim(p_term)), 'vertical', t.vertical, 'canonical_path', v_to));
  end if;
  v := app.public_place_hub_pre7916(p_vertical, p_term, p.slug);
  return case when v is null then null else v || jsonb_build_object('path', v_to)
    || case when v_to = app.place_hub_path(t.vertical, t.slug, v_asked) then '{}'::jsonb else jsonb_build_object('redirect', v_to) end end;
end $$;

-- the sitemaps leave out what moved
select pg_temp.patch_fn('app.sitemap_priority_refresh()'::regprocedure, 'p.slug = ''toronto'' and t.landing_slug is not null',
  'p.landing_slug = ''toronto'' and app.place_term_landing(t.slug) is not null', 2);
select pg_temp.patch_fn('public.place_sitemap(text,text,integer)'::regprocedure, 't.landing_slug is not null and p.slug = ''toronto''',
  'p.landing_slug = ''toronto'' and app.place_term_landing(t.slug) is not null');

-- an import of places links them the same way, and renames none (a rename moved every page of the place)
do $do$
declare d text := pg_get_functiondef('app.places_import_finish(integer,jsonb)'::regprocedure); a integer; z integer;
begin
  a := strpos(d, '  for pg in select * from seo_pages'); z := strpos(d, '  update place_regions r set skipped');
  if a = 0 or z <= a then raise exception '7916: the landing loop is not in app.places_import_finish'; end if;
  d := left(d, a - 1) || '  v_linked := app.places_link_landings();' || chr(10) || substr(d, z);
  d := replace(replace(d, '  pg seo_pages;' || chr(10), ''), '  v_place places;' || chr(10), '');
  execute d;
end $do$;

revoke all on function app.places_link_landings(), app.seo_pages_link_places(), app.place_term_landing(text), app.place_hub_link(text, text, public.places),
  app.public_place_hub(text, text, text) from public, anon, authenticated;
grant execute on function app.places_link_landings(), app.seo_pages_link_places(), app.place_term_landing(text), app.place_hub_link(text, text, public.places),
  app.public_place_hub(text, text, text) to service_role;

select app.places_link_landings();
