-- REQ-572 (owner, Dec 3: "include all variations of all of the neighborhood names and the cities and the regions"):
-- the other names of a place, from GeoNames alternate names (web/scripts/places/alt-names.mjs, the places workflow).
-- Shown on the place page ("Also known as"), in its structured data (alternateName) and matched by the site search.
alter table places add column if not exists alt_names text[] not null default '{}';
comment on column places.alt_names is 'REQ-572: other names of the place (GeoNames alternate names, English and French, at most 8), set by public.server_places_alt_names_apply.';

-- the workflow's load: [{src_id, names}], one transaction a call; returns how many places changed
create or replace function public.server_places_alt_names_apply(p jsonb) returns integer
language plpgsql security definer set search_path = public, app as $$
declare v_n integer;
begin
  with x as (select (e->>'src_id')::bigint as src_id, array(select jsonb_array_elements_text(e->'names')) as names from jsonb_array_elements(coalesce(p, '[]'::jsonb)) e)
  update places pl set alt_names = x.names from x where pl.src_id = x.src_id and pl.alt_names is distinct from x.names;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- the other names of a place page's place
create or replace function public.place_alt_names(p_slug text) returns text[]
language sql stable security definer set search_path = public, app as $$
  select coalesce((select p.alt_names from places p where p.slug = p_slug and app.place_enabled(p)), '{}')
$$;

-- the places that have other names, for the site search: [{slug, names}]
create or replace function public.place_alt_name_index() returns jsonb
language sql stable security definer set search_path = public, app as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', p.slug, 'names', p.alt_names)), '[]'::jsonb)
    from places p where cardinality(p.alt_names) > 0 and app.place_enabled(p)
$$;

revoke all on function public.server_places_alt_names_apply(jsonb) from public, anon, authenticated;
grant execute on function public.server_places_alt_names_apply(jsonb) to service_role;
revoke all on function public.place_alt_names(text), public.place_alt_name_index() from public;
grant execute on function public.place_alt_names(text), public.place_alt_name_index() to anon, authenticated, service_role;
