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

-- That fall was seen by chance. Four times a day the addresses offered to search engines are counted by kind, and a kind that falls more
-- than a tenth (and 10 addresses) under its best of the last 7 days makes one Admin To do. "told" is the day a fall was told: it is not
-- told again while the better days are still in the window.
create table app.sitemap_counts (day date not null, family text not null, urls bigint not null, told boolean not null default false, primary key (day, family));
alter table app.sitemap_counts enable row level security;
revoke all on app.sitemap_counts from public, anon, authenticated;

-- what the sitemap index reads: the stored lists, and every file of places it names (a file switched off counts as gone)
create function app.sitemap_counts_now() returns table (family text, urls bigint)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select 'main list', count(*) from app.sitemap_priority_cache
  union all select 'site pages: ' || r.kind, count(*) from app.sitemap_rows_cache r group by r.kind
  union all select 'car model files', sum(v.urls)::bigint from app.vehicle_sitemap_files_stored() v
  union all
  select 'place pages: ' || (e ->> 'vertical'), sum(jsonb_array_length(public.place_sitemap(e ->> 'vertical', e ->> 'term', (e ->> 'page')::integer)))
    from jsonb_array_elements(coalesce((select c.v from app.sitemap_reads_cache c where c.name = 'place_sitemap_files'), public.place_sitemap_files())) e group by e ->> 'vertical'
$$;

create function app.job_sitemap_counts(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_day date := app.local_date(p_now); v_falls text; v_kinds text[];
begin
  perform set_config('statement_timeout', '120s', true);
  create temp table if not exists _smc (family text, urls bigint) on commit drop;
  truncate pg_temp._smc;
  insert into pg_temp._smc select n.family, coalesce(n.urls, 0) from app.sitemap_counts_now() n;
  -- a kind that is gone counts as 0
  select string_agg(format('%s went from %s to %s.', b.family, b.urls, coalesce(n.urls, 0)), ' ' order by b.family), array_agg(b.family order by b.family) into v_falls, v_kinds
    from (select distinct on (c.family) c.family, c.urls from app.sitemap_counts c where c.day between v_day - 7 and v_day order by c.family, c.urls desc) b
    left join pg_temp._smc n on n.family = b.family
   where coalesce(n.urls, 0) < b.urls * 0.9 and b.urls - coalesce(n.urls, 0) >= 10
     and not exists (select 1 from app.sitemap_counts t where t.family = b.family and t.told and t.day between v_day - 7 and v_day);
  insert into app.sitemap_counts (day, family, urls) select v_day, family, urls from pg_temp._smc on conflict (day, family) do update set urls = greatest(app.sitemap_counts.urls, excluded.urls);
  delete from app.sitemap_counts where day < v_day - 60;
  if v_falls is null then return 'no new fall'; end if;
  insert into app.sitemap_counts (day, family, urls, told) select v_day, k, 0, true from unnest(v_kinds) k on conflict (day, family) do update set told = true;
  insert into tasks (queue, task_type, title, detail, priority, status, dedupe_key)
  values ('admin', 'seo_week', 'Fewer pages offered to Google: ' || array_to_string(v_kinds, ', '), v_falls || ' Pages left out of the sitemaps fade from Google. If nobody chose this, a release caused it.',
          'high', 'open', 'sitemap_fall:' || v_day || ':' || array_to_string(v_kinds, ','))
  on conflict do nothing;
  return 'fell: ' || v_falls;
end $$;
revoke all on function app.sitemap_counts_now(), app.job_sitemap_counts(timestamptz) from public, anon, authenticated;
grant execute on function app.sitemap_counts_now(), app.job_sitemap_counts(timestamptz) to service_role;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-sitemap-counts', '25 */6 * * *', $q$select app.job_sitemap_counts()$q$);
  end if;
end $$;
