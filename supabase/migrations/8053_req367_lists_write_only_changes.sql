-- 8053 (REQ-367, the owner: "won't r2 fill up very quickly?")
-- The sitemap lists are made again every half hour and hardly ever change, yet each run wrote to every row: "on conflict do update" locks a
-- row before its "where" says there is nothing to change, and the lock goes to the log. Measured Jan 2 2027: 1.9 million locks a day,
-- 11% of the whole log, for about 4,500 rows that changed. Now only a changed or a new row is touched. The lists themselves stay the same.

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '8053: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.sitemap_priority_refresh()'::regprocedure,
$o$  insert into app.sitemap_priority_cache (path, lastmod, sort) select path, lastmod, sort from _spc
    on conflict (path) do update set lastmod = excluded.lastmod, sort = excluded.sort
    where (app.sitemap_priority_cache.lastmod, app.sitemap_priority_cache.sort) is distinct from (excluded.lastmod, excluded.sort);$o$,
$n$  update app.sitemap_priority_cache c set lastmod = x.lastmod, sort = x.sort from _spc x
   where x.path = c.path and (c.lastmod, c.sort) is distinct from (x.lastmod, x.sort);
  insert into app.sitemap_priority_cache (path, lastmod, sort) select path, lastmod, sort from _spc x
   where not exists (select 1 from app.sitemap_priority_cache c where c.path = x.path)
    on conflict (path) do nothing;$n$);

select pg_temp.patch_fn('app.vehicle_sitemap_files_refresh()'::regprocedure,
$o$  insert into app.vehicle_sitemap_paths_cache (base, path, lastmod) select base, path, lastmod from _vsp
    on conflict (base, path) do update set lastmod = excluded.lastmod
    where app.vehicle_sitemap_paths_cache.lastmod is distinct from excluded.lastmod;$o$,
$n$  update app.vehicle_sitemap_paths_cache c set lastmod = v.lastmod from _vsp v
   where v.base = c.base and v.path = c.path and c.lastmod is distinct from v.lastmod;
  insert into app.vehicle_sitemap_paths_cache (base, path, lastmod) select base, path, lastmod from _vsp v
   where not exists (select 1 from app.vehicle_sitemap_paths_cache c where c.base = v.base and c.path = v.path)
    on conflict (base, path) do nothing;$n$);

select pg_temp.patch_fn('app.sitemap_rows_refresh()'::regprocedure,
$o$  insert into app.sitemap_rows_cache (path, kind, lastmod, images) select path, kind, lastmod, images from pg_temp._srs
    on conflict (path) do update set kind = excluded.kind, lastmod = excluded.lastmod, images = excluded.images
    where (app.sitemap_rows_cache.kind, app.sitemap_rows_cache.lastmod, app.sitemap_rows_cache.images)
          is distinct from (excluded.kind, excluded.lastmod, excluded.images);$o$,
$n$  update app.sitemap_rows_cache c set kind = x.kind, lastmod = x.lastmod, images = x.images from pg_temp._srs x
   where x.path = c.path and (c.kind, c.lastmod, c.images) is distinct from (x.kind, x.lastmod, x.images);
  insert into app.sitemap_rows_cache (path, kind, lastmod, images) select path, kind, lastmod, images from pg_temp._srs x
   where not exists (select 1 from app.sitemap_rows_cache c where c.path = x.path)
    on conflict (path) do nothing;$n$);

-- the long lists the sitemap index reads: an unchanged one only gets its new time
create function app.sitemap_read_put(p_name text, p_v jsonb) returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_v is null then return; end if;
  update app.sitemap_reads_cache set refreshed_at = now() where name = p_name and v = p_v;
  if not found then
    insert into app.sitemap_reads_cache (name, v, refreshed_at) values (p_name, p_v, now())
      on conflict (name) do update set v = excluded.v, refreshed_at = excluded.refreshed_at;
  end if;
end $$;
revoke all on function app.sitemap_read_put(text, jsonb) from public, anon, authenticated;
grant execute on function app.sitemap_read_put(text, jsonb) to service_role;

select pg_temp.patch_fn('app.sitemap_rows_refresh()'::regprocedure,
$o$      execute 'insert into app.sitemap_reads_cache (name, v, refreshed_at) select $1, v, now() from (' || r.q || ') x(v) where v is not null
               on conflict (name) do update set v = excluded.v, refreshed_at = excluded.refreshed_at' using r.name;$o$,
$n$      execute 'select app.sitemap_read_put($1, v) from (' || r.q || ') x(v)' using r.name;$n$);
select pg_temp.patch_fn('app.vehicle_sitemap_shape_refresh()'::regprocedure,
$o$    insert into app.sitemap_reads_cache (name, v, refreshed_at) values ('vehicle_tier_lists', public.vehicle_tier_lists(), now())
      on conflict (name) do update set v = excluded.v, refreshed_at = excluded.refreshed_at;$o$,
$n$    perform app.sitemap_read_put('vehicle_tier_lists', public.vehicle_tier_lists());$n$);
