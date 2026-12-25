-- REQ-1153, REQ-1182 (Dec 25): a place page that people found in search is never kept out of search.
-- The ring (6580, 6581) holds the biggest places by population, so a neighbourhood without a population is outside it, and its
-- pages say noindex even when Google shows them and people click. An earned page is one address (term and place) with a click,
-- or 5 or more showings at average place 20 or better, in the stored 28 days of Search Console (1860, 2640). It stays earned:
-- noindex takes away the very figures that would prove it. Only that address is let in, not the place's other terms.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '7702: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create table if not exists app.sitemap_earned_page (
  place_id integer not null references places (id) on delete cascade,
  vertical text not null,
  term text not null,
  earned_at timestamptz not null default now(),
  clicks integer not null default 0,
  impressions integer not null default 0,
  position numeric,
  primary key (place_id, vertical, term));
comment on table app.sitemap_earned_page is '7702: place pages (one term in one place) that earned a click or a good place in search. In search and in the sitemaps even outside the ring; never removed by a later quiet month.';
alter table app.sitemap_earned_page enable row level security;
revoke all on app.sitemap_earned_page from public, anon, authenticated;

create or replace function app.sitemap_earned_refresh() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  insert into app.sitemap_earned_page (place_id, vertical, term, clicks, impressions, position)
  select distinct on (p.id, t.vertical, t.slug) p.id, t.vertical, t.slug, g.clicks, g.impressions, g.position
    from (select x.clicks, x.impressions, x.position, string_to_array(ltrim(x.path, '/'), '/') a
            from (select key path, clicks, impressions, position from app.gsc_page_query where kind = 'page'
                  union all select path, clicks, impressions, position from app.gsc_page_totals) x
           where x.path ~ '^/(car-rental|buy|body-shop|detailing)/'
             and (x.clicks >= 1 or (x.impressions >= 5 and x.position <= 20))) g
    join place_terms t on t.is_active and t.canonical_slug is null
         and t.vertical = case g.a[1] when 'car-rental' then 'rental' when 'buy' then 'sale' when 'body-shop' then 'bodyshop' else 'detailing' end
         and t.slug = case when cardinality(g.a) = 3 then g.a[2] when cardinality(g.a) = 2 and g.a[1] = 'car-rental' then 'car-rental' end
    join places p on p.slug = g.a[cardinality(g.a)] and p.is_active and p.kind in (5, 6)
   order by p.id, t.vertical, t.slug, g.clicks desc, g.impressions desc
  on conflict (place_id, vertical, term) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.sitemap_earned_refresh() from public, anon, authenticated;
grant execute on function app.sitemap_earned_refresh() to service_role;

-- the page itself
select pg_temp.patch_fn('app.place_hub_indexable(places, place_terms, boolean, integer)'::regprocedure,
  'exists (select 1 from app.sitemap_ring_place r where r.place_id = p.id))',
  'exists (select 1 from app.sitemap_ring_place r where r.place_id = p.id)
          or exists (select 1 from app.sitemap_earned_page e where e.place_id = p.id and e.vertical = t.vertical and e.term = t.slug))');

-- its term's sitemap file
select pg_temp.patch_fn('public.place_sitemap(text, text, integer)'::regprocedure,
  'ring as materialized (select place_id id from app.sitemap_ring_place),',
  'ring as materialized (select place_id id from app.sitemap_ring_place
                              union select place_id from app.sitemap_earned_page where vertical = p_vertical and term = p_term),');

-- the priority sitemap, after the ring's pages (links are picked from the top of this list, nearest places first); the job
-- (every 30 minutes) also takes in newly earned pages. The two exclusions are the pages that redirect to a landing page.
select pg_temp.patch_fn('app.sitemap_priority_refresh()'::regprocedure,
  '  delete from app.sitemap_priority_cache c where not exists',
  '  -- 7702: the place pages that people found in search
  perform app.sitemap_earned_refresh();
  insert into _spc (path, lastmod, sort)
    select app.place_hub_path(t.vertical, t.slug, p.slug), p.updated_on::timestamptz,
           900000 + (row_number() over (order by e.clicks desc, e.impressions desc, p.id, t.vertical, t.slug))::integer
      from app.sitemap_earned_page e
      join places p on p.id = e.place_id
      join place_terms t on t.vertical = e.vertical and t.slug = e.term
     where app.place_hub_indexable(p, t, true, 0)
       and not (t.vertical = ''rental'' and t.slug = ''car-rental'' and p.landing_slug is not null)
       and not (t.vertical = ''rental'' and p.slug = ''toronto'' and t.landing_slug is not null)
     order by e.clicks desc, e.impressions desc, p.id, t.vertical, t.slug
     limit 5000
    on conflict do nothing;
  delete from app.sitemap_priority_cache c where not exists');

select app.sitemap_priority_refresh();
