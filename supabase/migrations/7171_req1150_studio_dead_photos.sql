-- 7171 (REQ-1150, coordinator Dec 13 21:40 UTC from the Gemini photo thread): the Gemini studio never offers a dead photo.
-- Admin > Gemini studio showed source images that answered 404 (a CLA250 front three-quarter view, two partner cars) while
-- those cars have readable photos.
-- Cause: a partner car's photos are copied into the public bucket (partners/<car>/..., server_partner_crm_photo, 0147), but
-- app.photo_r48_refs (5270) named every listing photo as a vehicle-originals file, so the studio and the worker asked the
-- private bucket for it and got nothing. And a photo whose file is gone stayed a reference for ever.
--   1. photo_dead_sources: a file found missing (bucket, path). The studio list checks every source of the views it shows
--      in storage on the server (web/src/server/gemini-studio.ts) and marks the missing ones here (server_studio_dead), as
--      does the source address when it answers 404.
--   2. app.photo_r48_refs: each photo from its real bucket; a dead file is skipped, so the next readable photo of that angle
--      takes its place.
--   3. the partner photo re-sync (web/src/server/partner-crm.ts, the 15-minute CRM tick): server_partner_photos_recheck gives
--      the stored partner photos least recently checked; server_partner_photo_checked records the answer. A missing file
--      drops the photo (replaced_at, the next photo becomes the cover) and its copy record, so the next read of their site
--      copies it again while their site still has it. Only a confirmed 404 or 410 counts (a 5xx or a timeout is asked again);
--      a photo copied again to the same path clears its dead mark. server_partner_photo_dead_url: an address their site answers 404 or
--      410 for is recorded and never fetched again; a staff-listed address is removed.
-- Tests: supabase/tests/99_r50h2_partner_agreements.sql (REQ-1150 block). Re-run safe.

create table if not exists photo_dead_sources (
  bucket   text not null check (bucket in ('vehicle-originals', 'condition-photos', 'vehicle-public')),
  path     text not null,
  found_at timestamptz not null default now(),
  found_by text not null default 'studio',
  primary key (bucket, path)
);
comment on table photo_dead_sources is '7171 (REQ-1150): a car photo file found missing in storage; never offered again as a Gemini studio or render source.';
alter table photo_dead_sources enable row level security;
drop policy if exists admin_all on photo_dead_sources;
create policy admin_all on photo_dead_sources for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on photo_dead_sources from anon, authenticated;
grant select on photo_dead_sources to authenticated;
grant all on photo_dead_sources to service_role;

alter table partner_crm_photos add column if not exists checked_at timestamptz;

-- 5270's body, with the photo's own bucket and without dead files
create or replace function app.photo_r48_refs(p_vehicle uuid, p_shot text) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with real as (
    select case when ph.original_path like 'partners/%' then 'vehicle-public' else 'vehicle-originals' end as bucket,
           ph.original_path as path, ph.shot_type as shot, ph.created_at,
           (app.photo_is_exterior(ph.shot_type) = app.photo_is_exterior(p_shot)) as side
      from vehicle_photos ph join listing_shot_types st on st.code = ph.shot_type and st.is_public
     where ph.vehicle_id = p_vehicle and not ph.ai_generated and ph.replaced_at is null and ph.status <> 'rejected' and nullif(ph.original_path, '') is not null
       and not exists (select 1 from photo_dead_sources d where d.path = ph.original_path
                         and d.bucket = case when ph.original_path like 'partners/%' then 'vehicle-public' else 'vehicle-originals' end)),
  hand as (
    select p.storage_bucket as bucket, p.storage_path as path, app.photo_r48_handover_shot(p.shot, p.angle) as shot, r.performed_at
      from condition_reports r join condition_report_photos p on p.condition_report_id = r.id
     where r.vehicle_id = p_vehicle and app.photo_r48_handover_shot(p.shot, p.angle) is not null and nullif(p.storage_path, '') is not null
       and not exists (select 1 from photo_dead_sources d where d.bucket = p.storage_bucket and d.path = p.storage_path)),
  has as (select exists (select 1 from real where side) as side_real, exists (select 1 from real) as any_real),
  pick as (
    select bucket, path, shot, 'listing' as src, case when side then 0 else 2 end as grp,
           row_number() over (order by app.photo_angle_gap(shot, p_shot), app.photo_rank(shot), created_at desc, path) as k
      from real
    union all
    select h.bucket, h.path, h.shot, 'handover', case when (app.photo_is_exterior(h.shot) = app.photo_is_exterior(p_shot)) then 1 else 3 end,
           row_number() over (order by app.photo_angle_gap(h.shot, p_shot), (h.shot = 'wheel'), h.performed_at desc, app.photo_rank(h.shot), h.path)
      from hand h, has
     where case when (app.photo_is_exterior(h.shot) = app.photo_is_exterior(p_shot)) then not has.side_real else not has.any_real end)
  select coalesce(jsonb_agg(jsonb_build_object('bucket', bucket, 'path', path, 'shot', shot, 'from', src) order by grp, k), '[]'::jsonb)
    from (select * from pick order by grp, k limit 6) x
$$;

-- p_sources: [{"bucket": "vehicle-originals", "path": "..."}], the files the server found missing
create or replace function public.server_studio_dead(p_admin uuid, p_sources jsonb) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  perform app.assert_admin(p_admin);
  insert into photo_dead_sources (bucket, path, found_by)
  select s ->> 'bucket', s ->> 'path', 'studio'
    from jsonb_array_elements(case when jsonb_typeof(p_sources) = 'array' then p_sources else '[]'::jsonb end) s
   where s ->> 'bucket' in ('vehicle-originals', 'condition-photos', 'vehicle-public') and coalesce(s ->> 'path', '') ~ '^[A-Za-z0-9][A-Za-z0-9/_.-]*$'
     and length(s ->> 'path') <= 301 and s ->> 'path' not like '%..%'
  on conflict (bucket, path) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- the partner photos to check, least recently checked first
create or replace function public.server_partner_photos_recheck(p_limit integer default 20) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('photo', x.id, 'path', x.original_path) order by x.checked_at nulls first, x.id), '[]'::jsonb)
    from (select ph.id, ph.original_path, c.checked_at
            from partner_crm_photos c join vehicle_photos ph on ph.id = c.photo_id
           where ph.replaced_at is null and ph.original_path like 'partners/%'
             and (c.checked_at is null or c.checked_at < now() - interval '7 days')
           order by c.checked_at nulls first, ph.id
           limit greatest(least(coalesce(p_limit, 20), 200), 1)) x
$$;

-- p: {"photo": uuid, "readable": boolean, "status": the storage answer's HTTP status}. Only a confirmed 404 or 410 marks the
-- file dead and drops the photo; any other failure (a 5xx, a timeout, no status) changes nothing and the photo is asked again.
create or replace function public.server_partner_photo_checked(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare ph vehicle_photos;
begin
  select * into ph from vehicle_photos where id = (p ->> 'photo')::uuid and original_path like 'partners/%' for update;
  if ph.id is null then return jsonb_build_object('ok', false); end if;
  if coalesce((p ->> 'readable')::boolean, true) then
    update partner_crm_photos set checked_at = now() where photo_id = ph.id;
    return jsonb_build_object('ok', true, 'dropped', false);
  end if;
  if coalesce(p ->> 'status', '') not in ('404', '410') then return jsonb_build_object('ok', true, 'dropped', false, 'retry', true); end if;
  insert into photo_dead_sources (bucket, path, found_by) values ('vehicle-public', ph.original_path, 'partner_resync') on conflict (bucket, path) do nothing;
  update vehicle_photos set replaced_at = now(), is_cover = false where id = ph.id;
  delete from partner_crm_photos where photo_id = ph.id;
  if ph.is_cover then
    update vehicle_photos set is_cover = true
     where id = (select x.id from vehicle_photos x where x.vehicle_id = ph.vehicle_id and x.replaced_at is null and x.status <> 'rejected'
                  order by x.sort_order, x.created_at limit 1)
       and not exists (select 1 from vehicle_photos y where y.vehicle_id = ph.vehicle_id and y.is_cover and y.replaced_at is null);
  end if;
  return jsonb_build_object('ok', true, 'dropped', true, 'vehicle_id', ph.vehicle_id);
end $$;

-- a photo copied again to a path once found missing is readable again
create or replace function app.photo_dead_source_cleared() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  delete from photo_dead_sources
   where path = new.original_path and bucket = case when new.original_path like 'partners/%' then 'vehicle-public' else 'vehicle-originals' end;
  return null;
end $$;
drop trigger if exists vehicle_photos_dead_cleared on vehicle_photos;
create trigger vehicle_photos_dead_cleared after insert or update of original_path on vehicle_photos
  for each row when (nullif(new.original_path, '') is not null) execute function app.photo_dead_source_cleared();
revoke all on function app.photo_dead_source_cleared() from public, anon, authenticated;
grant execute on function app.photo_dead_source_cleared() to service_role;

-- p: {"vehicle_id": uuid, "url": "https://..."}: their site answered 404 or 410
create or replace function public.server_partner_photo_dead_url(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_vehicle uuid := (p ->> 'vehicle_id')::uuid;
begin
  if not exists (select 1 from vehicles v where v.id = v_vehicle and v.supply_type = 'partner') then return jsonb_build_object('ok', false); end if;
  insert into partner_crm_photos (vehicle_id, url_hash, photo_id, checked_at) values (v_vehicle, md5(p ->> 'url'), null, now())
  on conflict (vehicle_id, url_hash) do nothing;
  delete from partner_photo_sources where vehicle_id = v_vehicle and url = p ->> 'url';
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.server_studio_dead(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.server_partner_photos_recheck(integer) from public, anon, authenticated;
revoke all on function public.server_partner_photo_checked(jsonb) from public, anon, authenticated;
revoke all on function public.server_partner_photo_dead_url(jsonb) from public, anon, authenticated;
grant execute on function public.server_studio_dead(uuid, jsonb) to service_role;
grant execute on function public.server_partner_photos_recheck(integer) to service_role;
grant execute on function public.server_partner_photo_checked(jsonb) to service_role;
grant execute on function public.server_partner_photo_dead_url(jsonb) to service_role;
