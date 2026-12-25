-- 7544 (REQ-1333, queue doc section 244): image search.
--   1. The car sitemap gives each photo its width, so its image address is the one the car page uses (web/src/lib/photo-fit.ts).
--   2. app.gsc_image_daily: Google's image results by day (impressions, clicks, position), stored by the gsc workflow next to
--      the web figures (web/scripts/gsc-search.mjs, SEARCH_TYPE=image). Admin > Marketing > Web presence > Report shows them (7545).
-- SCHEMA_MARKER 7544.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7544: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.public_sitemap_rows()'::regprocedure,
  $o$jsonb_build_object('loc', e ->> 'path', 'title', e ->> 'alt')$o$,
  $n$jsonb_build_object('loc', e ->> 'path', 'title', e ->> 'alt', 'width', e -> 'width')$n$);

create table app.gsc_image_daily (
  day         date primary key,
  clicks      integer not null default 0 check (clicks >= 0),
  impressions integer not null default 0 check (impressions >= 0),
  position    numeric,
  stored_at   timestamptz not null default now()
);
comment on table app.gsc_image_daily is 'REQ-1333 (7544): Search Console''s image results by day (Search Analytics, type image), stored by the gsc workflow. Kept 2 years.';
alter table app.gsc_image_daily enable row level security;
revoke all on app.gsc_image_daily from public, anon, authenticated;
grant all on app.gsc_image_daily to service_role;

-- the workflow's rows: [{day, clicks, impressions, position}]
create function app.gsc_image_store(p jsonb) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  insert into app.gsc_image_daily (day, clicks, impressions, position)
  select (x ->> 'day')::date, greatest(coalesce((x ->> 'clicks')::numeric, 0), 0)::int, greatest(coalesce((x ->> 'impressions')::numeric, 0), 0)::int, nullif(x ->> 'position', '')::numeric
    from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) x
   where (x ->> 'day') ~ '^\d{4}-\d{2}-\d{2}$'
  on conflict (day) do update set clicks = excluded.clicks, impressions = excluded.impressions, position = excluded.position, stored_at = now();
  get diagnostics n = row_count;
  delete from app.gsc_image_daily where day < app.today() - 730;
  return n;
end $$;
revoke all on function app.gsc_image_store(jsonb) from public, anon, authenticated;
grant execute on function app.gsc_image_store(jsonb) to service_role;
