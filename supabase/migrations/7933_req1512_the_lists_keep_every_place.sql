-- REQ-1512: 7916 left nearly every rental page of a place out of the sitemaps. A place with no landing page has landing_slug null, so
-- "landing_slug = 'toronto'" was null, and "not (null)" drops the row. The compare is now never null.
do $do$
declare f regprocedure; d text; v_old constant text := 'p.landing_slug = ''toronto'' and'; v_new constant text := 'p.landing_slug is not distinct from ''toronto'' and';
begin
  foreach f in array array['app.sitemap_priority_refresh()', 'public.place_sitemap(text,text,integer)']::regprocedure[] loop
    d := pg_get_functiondef(f);
    if strpos(d, v_old) = 0 then raise exception '7933: the compare is not in %', f; end if;
    execute replace(d, v_old, v_new);
  end loop;
end $do$;
-- the stored list is made again now, not at the next half hour
select app.sitemap_priority_refresh();

-- That fall was seen by chance. Four times a day the addresses offered to search engines are counted by family, and one that falls more
-- than a tenth under its best of the last 7 days makes one Admin To do.
create table app.sitemap_counts (day date not null, family text not null, urls integer not null, primary key (day, family));
alter table app.sitemap_counts enable row level security;
revoke all on app.sitemap_counts from public, anon, authenticated;

create function app.sitemap_counts_now() returns table (family text, urls integer)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select 'main list: /' || split_part(c.path, '/', 2), count(*)::integer from app.sitemap_priority_cache c group by 1
  union all
  -- the full lists of places: the first three searches of each family stand for the rest
  select 'place lists: ' || t.vertical, coalesce(sum(jsonb_array_length(public.place_sitemap(t.vertical, t.slug, g))), 0)::integer
    from (select x.vertical, x.slug, row_number() over (partition by x.vertical order by x.sort_order, x.slug) n from place_terms x where x.is_active and x.canonical_slug is null) t,
         generate_series(1, (select coalesce(max(id), 0) from places)::integer / (select place_sitemap_file_urls from app.settings()) + 1) g
   where t.n <= 3 group by 1
$$;

create function app.job_sitemap_counts(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_day date := app.local_date(p_now); v_falls text;
begin
  create temp table if not exists _smc (family text, urls integer) on commit drop;
  truncate _smc;
  insert into _smc select * from app.sitemap_counts_now();
  -- a family that is gone from the lists counts as 0; small families move too much to measure
  select string_agg(format('%s went from %s to %s.', b.family, b.urls, coalesce(n.urls, 0)), ' ' order by b.family) into v_falls
    from (select distinct on (family) family, day, urls from app.sitemap_counts where day between v_day - 7 and v_day order by family, urls desc, day desc) b
    left join _smc n on n.family = b.family
   where b.urls >= 200 and coalesce(n.urls, 0) < b.urls * 0.9;
  insert into app.sitemap_counts (day, family, urls) select v_day, family, urls from _smc on conflict (day, family) do update set urls = greatest(app.sitemap_counts.urls, excluded.urls);
  delete from app.sitemap_counts where day < v_day - 60;
  -- one To do for one fall: none while one of the last 7 days is there, open or closed
  if v_falls is not null and not exists (select 1 from tasks where task_type = 'seo_week' and dedupe_key like 'sitemap_fall:%' and created_at > p_now - interval '7 days') then
    insert into tasks (queue, task_type, title, detail, priority, status, dedupe_key)
    values ('admin', 'seo_week', 'Fewer pages offered to Google', v_falls || ' Pages left out of the sitemaps fade from Google. If nobody chose this, a release caused it.', 'high', 'open', 'sitemap_fall:' || v_day)
    on conflict do nothing;
  end if;
  return coalesce('fell: ' || v_falls, 'no fall');
end $$;
revoke all on function app.sitemap_counts_now(), app.job_sitemap_counts(timestamptz) from public, anon, authenticated;
grant execute on function app.sitemap_counts_now(), app.job_sitemap_counts(timestamptz) to service_role;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-sitemap-counts', '25 */6 * * *', $q$select app.job_sitemap_counts()$q$);
  end if;
end $$;
