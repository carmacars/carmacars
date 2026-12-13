-- REQ-1098 (Abbas Dec 12: every new and existing photo and cutout carries its own metadata, and no two photos of one car
-- carry the same). The storage layer (web/src/integrations/storage/index.ts) embeds a title, description and keywords into
-- every image it writes to the public bucket (web/src/features/photos-meta). app.photo_file_meta(path) gives it the facts of
-- the file: the car and which picture of it a stored file is (a listing photo with its place in the listing, a smaller copy,
-- a cutout, its drive-off matte or plate, any other file with the car in its path).
-- Test: supabase/tests/99_r48_plates_present.sql (6691 lines). SCHEMA_MARKER 6691.
set local check_function_bodies = off;

create or replace function app.photo_file_meta(p_path text) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_vehicle uuid; v_photo uuid; v_kind text; v_shot text; v_label text; v_width integer; v_seq integer;
  v_pos integer; v_total integer; v_id text;
begin
  if p_path is null or p_path = '' then return null; end if;
  -- a listing photo
  select ph.id, ph.vehicle_id, ph.shot_type, st.label, st.seq into v_photo, v_vehicle, v_shot, v_label, v_seq
    from vehicle_photos ph left join listing_shot_types st on st.code = ph.shot_type where ph.processed_path = p_path limit 1;
  if v_photo is not null then v_kind := 'photo'; end if;
  -- a smaller copy of one
  if v_photo is null then
    select ph.id, ph.vehicle_id, ph.shot_type, st.label, st.seq, nullif(e ->> 'width', '')::integer into v_photo, v_vehicle, v_shot, v_label, v_seq, v_width
      from vehicle_photos ph left join listing_shot_types st on st.code = ph.shot_type
           cross join lateral jsonb_array_elements(case when jsonb_typeof(ph.variants) = 'array' then ph.variants else '[]'::jsonb end) e
     where e ->> 'path' = p_path limit 1;
    if v_photo is not null then v_kind := 'size'; end if;
  end if;
  -- a cutout, its drive-off matte or its plate
  if v_photo is null then
    select k.vehicle_id, k.shot into v_vehicle, v_shot from site_cutouts k
     where k.path = p_path or k.path = replace(p_path, '.plate.jpg', '.matte.png') limit 1;
    if v_vehicle is not null then
      v_kind := case when p_path like '%.plate.jpg' then 'plate' when p_path like '%.matte.png' then 'matte' else 'cutout' end;
      v_label := case when v_shot like 'front_left%' then 'Front three-quarter' else 'Side profile' end;
      v_shot := case when v_shot like 'front_left%' then 'lead' else 'side' end;
    end if;
  end if;
  -- any other file with a car in its path
  if v_vehicle is null then
    v_id := substring(p_path from '(?:^|/)(?:vehicles|cutouts)/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/');
    if v_id is null then return null; end if;
    v_vehicle := v_id::uuid; v_kind := 'file';
  end if;
  if v_photo is not null and v_seq is not null then
    select 1 + count(*) filter (where so.seq < v_seq or (so.seq = v_seq and o.id < v_photo)), count(*) into v_pos, v_total
      from vehicle_photos o join listing_shot_types so on so.code = o.shot_type
     where o.vehicle_id = v_vehicle and o.replaced_at is null and o.status <> 'rejected';
  end if;
  return (select jsonb_build_object('year', v.year, 'make', v.make, 'model', v.model, 'trim', v.trim, 'colour', v.colour,
            'kind', v_kind, 'label', v_label, 'shot', v_shot, 'position', v_pos, 'total', v_total, 'width', v_width, 'path', p_path)
            from vehicles v where v.id = v_vehicle);
end $$;

create or replace function public.photo_file_meta(p_path text) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.photo_file_meta(p_path) $$;

revoke all on function app.photo_file_meta(text), public.photo_file_meta(text) from public, anon, authenticated;
grant execute on function app.photo_file_meta(text), public.photo_file_meta(text) to service_role;
