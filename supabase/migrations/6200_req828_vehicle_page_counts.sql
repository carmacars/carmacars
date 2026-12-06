-- 6200 (REQ-828, Abbas Dec 6 2026 08:14 Toronto: "I think 1 billion pages is too little. Let's keep it at 5 billion pages ... Just merge data ... mega thorough,
-- mega long pages."). The Admin's count of the vehicle pages still used the pre-5994 arithmetic (trims x places x 13 + colours: 26.8 billion). The pages are
-- the REQ-678 matrix: model year x make x model x Ontario place, no trim and no colour pages. app.vpage_tier_counts now counts model years (2005 and newer) x
-- the Ontario places of app.vpage_matrix_places, in each tree, so the number the owner reads is the number of pages. Column names are kept for the Admin screen:
-- "trims" counts model years, "colours" is 0. SCHEMA_MARKER 6200.
create or replace function app.vpage_tier_counts(p_counts jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with s as (select app.settings() s),
       sh as (select * from app.vpage_tier_shape()),
              t as (select count(*) total from vehicle_catalog_years y where y.year >= greatest((app.settings()).vpage_min_year, 2005)),
       ti as (select count(*) n from app.vpage_year_indexed(0, 2147483647)),
       b as (select coalesce(sum((v ->> 'total')::bigint), 0) total, coalesce(sum((v ->> 'indexed')::bigint), 0) indexed from jsonb_each(p_counts) e(k, v)),
       c as (select count(*) filter (where kind = 'rental') r, count(*) filter (where kind = 'sale') sa, count(*) filter (where kind = 'detailing') d, count(*) filter (where kind = 'bodyshop') bs from app.vpage_terms()),
       mp as (select count(*) n from app.vpage_matrix_places(0, 2147483647)),
       tree as (select b.total + t.total * mp.n total, b.indexed + case when sh.place_on then ti.n * mp.n else 0 end indexed from b, t, ti, sh, mp)
  select jsonb_build_object('places', mp.n, 'colours', 0, 'trims', t.total, 'trims_indexed', ti.n, 'files_per_tree', sh.files,
    'place', jsonb_build_object('total', t.total * mp.n, 'indexed', case when sh.place_on then ti.n * mp.n else 0 end),
    'place_colour', jsonb_build_object('total', 0, 'indexed', 0),
    'colour', jsonb_build_object('total', 0, 'indexed', 0),
    'tree', jsonb_build_object('total', tree.total, 'indexed', tree.indexed),
    'sale', jsonb_build_object('total', tree.total, 'indexed', case when (s.s).vpage_buy_index then tree.indexed else 0 end),
    'rental_terms', jsonb_build_object('terms', c.r, 'total', tree.total * c.r, 'indexed', case when (s.s).vpage_term_index then tree.indexed * c.r else 0 end),
    'sale_terms', jsonb_build_object('terms', c.sa, 'total', tree.total * c.sa, 'indexed', case when (s.s).vpage_term_index and (s.s).vpage_buy_index then tree.indexed * c.sa else 0 end),
    'detailing_terms', jsonb_build_object('terms', c.d, 'total', tree.total * c.d, 'indexed', case when (s.s).vpage_detailing_index then tree.indexed * c.d else 0 end),
    'bodyshop_terms', jsonb_build_object('terms', c.bs, 'total', tree.total * c.bs, 'indexed', case when (s.s).vpage_bodyshop_index then tree.indexed * c.bs else 0 end),
    'for_sale', (select count(*) from vehicles where for_sale and asking_price_cents is not null and not is_sample))
    from s, sh, mp, t, ti, tree, c
$$;
