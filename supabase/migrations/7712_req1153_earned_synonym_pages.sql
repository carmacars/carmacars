-- REQ-1153, REQ-1182 (Dec 25): an earned synonym address counts for the page it forwards to. Search still shows and sends clicks to
-- old synonym addresses (/car-rental/moving-day-car-rental/<place>); they answer 301 with their group's page (2402), and that page
-- said noindex because 7702 read only the group's own addresses. The term is now taken through app.place_term_root.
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
    join place_terms u on u.is_active
         and u.vertical = case g.a[1] when 'car-rental' then 'rental' when 'buy' then 'sale' when 'body-shop' then 'bodyshop' else 'detailing' end
         and u.slug = case when cardinality(g.a) = 3 then g.a[2] when cardinality(g.a) = 2 and g.a[1] = 'car-rental' then 'car-rental' end
    join place_terms t on t.slug = app.place_term_root(u.slug) and t.is_active and t.canonical_slug is null
    join places p on p.slug = g.a[cardinality(g.a)] and p.is_active and p.kind in (5, 6)
   order by p.id, t.vertical, t.slug, g.clicks desc, g.impressions desc
  on conflict (place_id, vertical, term) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

select app.sitemap_priority_refresh();
