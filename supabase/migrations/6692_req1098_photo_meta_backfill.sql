-- REQ-1098: the backfill of the photo metadata (6691). app.photo_meta_due(limit) lists the stored photos, smaller copies and
-- cutouts not stamped yet; app.photo_meta_mark(paths) records the stamped ones (public.photo_meta_done), so the backfill
-- runs once over the existing files, a rerun gives nothing, and every later file is stamped within minutes of being written
-- (web/src/server/photo-meta.ts, called by the listing worker's door).
-- Test: supabase/tests/99_r48_plates_present.sql (6692 lines). SCHEMA_MARKER 6692.
set local check_function_bodies = off;

create table if not exists photo_meta_done (
  path    text primary key,
  done_at timestamptz not null default now()
);
alter table photo_meta_done enable row level security;
comment on table photo_meta_done is 'Files of the public bucket the metadata backfill has stamped (service role only).';

create or replace function app.photo_meta_due(p_limit integer default 50) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(x.p), '[]'::jsonb) from (
    select distinct p from (
      select ph.processed_path as p from vehicle_photos ph where ph.processed_path is not null
      union all select e ->> 'path' from vehicle_photos ph
                  cross join lateral jsonb_array_elements(case when jsonb_typeof(ph.variants) = 'array' then ph.variants else '[]'::jsonb end) e
      union all select k.path from site_cutouts k where k.path is not null
    ) a where p is not null and p <> '' and not exists (select 1 from photo_meta_done d where d.path = a.p)
    order by p limit least(greatest(coalesce(p_limit, 50), 1), 500)) x
$$;

create or replace function app.photo_meta_mark(p_paths text[]) returns integer
language sql security definer set search_path = public, app, pg_temp as $$
  with i as (insert into photo_meta_done (path) select distinct unnest(p_paths) on conflict do nothing returning 1) select count(*)::integer from i
$$;

create or replace function public.photo_meta_due(p_limit integer default 50) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.photo_meta_due(p_limit) $$;
create or replace function public.photo_meta_mark(p_paths text[]) returns integer
language sql security definer set search_path = public, app, pg_temp as $$ select app.photo_meta_mark(p_paths) $$;

revoke all on function app.photo_meta_due(integer), app.photo_meta_mark(text[]), public.photo_meta_due(integer), public.photo_meta_mark(text[]) from public, anon, authenticated;
grant execute on function app.photo_meta_due(integer), app.photo_meta_mark(text[]), public.photo_meta_due(integer), public.photo_meta_mark(text[]) to service_role;
