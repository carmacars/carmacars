-- REQ-1059 (Dec 12, "It should be at 0"): place and landing pages always read the kept car list of their term.
-- Until now a page used the kept list only while nothing in the fleet had changed since it was made (app.seo_fleet_stamp: any
-- photo, price or car edit). After every photo upload each page built the row of every car itself, up to 10 minutes long, until
-- the seo-snapshots job ran again. On Dec 25 at 14:49 UTC, with photos coming in and the pages rendering fresh after a website
-- deploy, those builds took 2 to 5 seconds each and two pages reached the 5 second limit.
-- Now the kept list is used as it is, without the cars that are no longer listed. The job still renews it every 10 minutes.
-- A term without a kept list (new, before the first job run), or one that is switched off (the job skips it), is built live.

create or replace function app.seo_kept_cars(p_snap jsonb) returns jsonb
language sql stable set search_path = public, app, pg_temp as $$
  select case when p_snap is null then null else jsonb_set(p_snap, '{cars}', coalesce((
    select jsonb_agg(e.v order by e.n) from jsonb_array_elements(p_snap -> 'cars') with ordinality e(v, n)
     where exists (select 1 from vehicle_listings l join vehicles v on v.id = l.vehicle_id
                    where l.slug = e.v ->> 'slug' and l.status = 'published' and v.management_mode <> 'turo_only')), '[]'::jsonb)) end
$$;
revoke all on function app.seo_kept_cars(jsonb) from public;
grant execute on function app.seo_kept_cars(jsonb) to service_role;

create or replace function app.seo_page_snapshot(p seo_pages) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.seo_kept_cars(p.cars_snapshot)
$$;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '7743: the text to change was not found in %', p_sig; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.public_place_hub_pre2402(text,text,text)'::regprocedure,
$o$  if q_t.cars_snapshot is not null and q_t.snapshot_stamp = app.seo_fleet_stamp() then
    v_cars := q_t.cars_snapshot -> 'cars';$o$,
$n$  if q_t.is_active and q_t.cars_snapshot is not null then
    v_cars := app.seo_kept_cars(q_t.cars_snapshot) -> 'cars';$n$);

select pg_temp.patch_fn('app.public_seo_pages()'::regprocedure,
$o$with st as (select app.seo_fleet_stamp() as stamp),
       pg as (select p, case when p.cars_snapshot is not null and p.snapshot_stamp = st.stamp then p.cars_snapshot -> 'counts' end as n
                from seo_pages p, st where$o$,
$n$with pg as (select p, p.cars_snapshot -> 'counts' as n
                from seo_pages p where$n$);
