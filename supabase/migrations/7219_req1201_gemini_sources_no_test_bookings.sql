-- REQ-1201: Gemini views use only the actual car's real photos: no check-in or check-out photo of a test or stand-in booking.

-- 7171's body, and the check-in and check-out photos of a test or stand-in booking are never a source (Abbas, Dec 14: an Escalade
-- listing was mixed with another car's interior from a dummy booking)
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
     where r.vehicle_id = p_vehicle and (r.booking_id is null or not app.booking_is_test(r.booking_id))
       and app.photo_r48_handover_shot(p.shot, p.angle) is not null and nullif(p.storage_path, '') is not null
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
