-- REQ-1540: which pages Google has in its index and which it has not, by kind of page with the reason, kept every Monday in the search week
-- (7917). Until now a place page, a model page and a tracker page were counted together, so nobody could say what to improve.
set search_path = public, app, extensions, pg_catalog;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7966: "%" is not once in %', p_old, p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.page_type(p_path text) returns text language sql immutable set search_path = pg_catalog as $$
  select case
    when p_path ~ '^/[^/]*$' then 'Site pages'
    when p_path ~ '^/(guides|notes|careers|accident[^/]*)/' then 'Guides and help'
    when p_path ~ '^/cars/[^/]+$' then 'Our cars and makes'
    when p_path ~ '^/cars/[^/]+/[^/]+$' then 'Models'
    when p_path ~ '^/cars/[^/]+/[^/]+/[^/]+$' then 'Model years'
    when p_path ~ '^/cars/' then 'Trims, and cars by place and colour'
    when p_path ~ '^/car-rental/[^/]+$' then 'Car rental by city'
    when p_path ~ '^/(car-rental|detailing|body-shop)/' then 'Services by place'
    when p_path ~ '^/(buy|rent-vs-own)/' then 'Buying and owning'
    when p_path ~ '^/t/' then 'Cars by search term'
    when p_path ~ '^/(partners|trackers)/' then 'Partners and trackers'
    else 'Other' end
$$;
-- the addresses Google was asked about in the last 28 days: how many it has, and why not the others, in its own words
create function app.gsc_page_types(p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(z) order by z.checked desc, z.kind), '[]'::jsonb) from (
    select app.page_type(path) kind, count(*) checked, count(*) filter (where bucket = 'indexed') indexed, count(*) filter (where bucket = 'crawled') read_not_kept,
           count(*) filter (where bucket = 'discovered') not_read_yet, count(*) filter (where bucket = 'unknown') not_known, count(*) filter (where bucket = 'other') other
      from app.gsc_url_inspection where inspected_at > p_now - interval '28 days' and inspected_at <= p_now group by 1) z
$$;
create function public.server_gsc_page_types(p_admin uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_admin);
  return app.gsc_page_types();
end $$;

alter table public.seo_weeks add column pages jsonb not null default '[]'::jsonb;
comment on column public.seo_weeks.pages is 'REQ-1540: the addresses checked in Google by kind of page: indexed, read but not kept, not read yet, not known (app.gsc_page_types).';
select pg_temp.patch_fn('app.job_seo_week(timestamptz)'::regprocedure, 'main_checked, main_indexed, ai, falls)', 'main_checked, main_indexed, ai, falls, pages)');
select pg_temp.patch_fn('app.job_seo_week(timestamptz)'::regprocedure, 'w.main_checked, w.main_indexed, w.ai, v_falls)', 'w.main_checked, w.main_indexed, w.ai, v_falls, app.gsc_page_types(p_now))');
select pg_temp.patch_fn('app.search_console_issues(uuid,jsonb)'::regprocedure, '''weeks'', app.seo_weeks_read(),', '''weeks'', app.seo_weeks_read(), ''page_types'', app.gsc_page_types(),');

revoke all on function app.page_type(text), app.gsc_page_types(timestamptz), public.server_gsc_page_types(uuid) from public, anon, authenticated;
grant execute on function app.page_type(text), app.gsc_page_types(timestamptz), public.server_gsc_page_types(uuid) to service_role;
