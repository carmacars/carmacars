-- 7722 (REQ-1393): every new photo's plates are covered again, by our own server.
-- Since Dec 7 no AI answers for photos (REQ-836), so the automatic plate check (2530) asked nobody and covered nothing. The plates
-- are now found on our own server (infra/vps/web/rembg/plates.py). Here:
--   1. the finder's scores are not the old model's: a plate is covered from 25, and a low score is confirmed by the finder itself;
--   2. a partner car's photo stays public at once (6220, the owner, Dec 5), but each NEW one is marked waiting and its plates are
--      covered right after it is copied. Photos stored before this migration are not touched;
--   3. undo on a partner's photo leaves it public (it was never kept back for the plate check).
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7722: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1
update program_settings set plate_auto_cover_min = 25 where plate_auto_cover_min = 55;
-- the checks waiting since Dec 7 (own photos, still private) carry the old value
update listing_jobs set input = jsonb_set(input, '{plate,cover_min}', '25') where kind = 'plate_auto' and status in ('queued', 'running') and input #>> '{plate,cover_min}' = '55';
comment on column program_settings.plate_auto_cover_min is 'Automatic plate check: the score (0 to 100) from which a plate found by our own server is covered; a lower one is left for a person (7722)';
comment on column program_settings.plate_auto_clear_min is 'Not used since 7722: our own plate finder answers where the plates are, not how sure it is that there is none';

-- the check no longer needs the vision model to be on
select pg_temp.patch_fn('app.listing_plates(uuid,uuid)'::regprocedure, ' and (app.settings()).ai_vision_enabled', '');

-- 2
create or replace function app.partner_photo_plate() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.plate_status = 'unchecked' and exists (select 1 from vehicles v where v.id = new.vehicle_id and v.supply_type = 'partner') then
    new.plate_status := 'not_visible';
    new.plate_auto := jsonb_build_object('who', 'auto', 'decision', 'waiting');
  end if;
  return new;
end $$;

-- the next partner photos to check, oldest asked first; one asked in the last 10 minutes is not given again (two runs at a time,
-- or a finder that is down)
create function public.server_partner_plates_claim(p_limit integer default 4) returns jsonb
language sql volatile security definer set search_path = public, app, pg_temp as $$
  with due as (
    select ph.id from vehicle_photos ph
     where ph.plate_auto ->> 'decision' = 'waiting' and ph.plate_checked_by is null and ph.replaced_at is null and ph.processed_path is not null and ph.status in ('processed', 'approved')
       and coalesce((app.settings()).plate_auto_enabled, false)
       and coalesce((ph.plate_auto ->> 'asked_at')::timestamptz, '-infinity') < now() - interval '10 minutes'
     order by (ph.plate_auto ->> 'asked_at')::timestamptz nulls first, ph.created_at
     limit greatest(1, least(coalesce(p_limit, 4), 20)) for update skip locked),
  asked as (
    update vehicle_photos ph set plate_auto = ph.plate_auto || jsonb_build_object('asked_at', now()) from due where ph.id = due.id returning ph.*)
  select coalesce(jsonb_agg(jsonb_build_object('photo_id', a.id, 'vehicle_id', a.vehicle_id, 'source', a.processed_path, 'cover_min', (app.settings()).plate_auto_cover_min,
           'widths', coalesce((select jsonb_agg((v ->> 'width')::integer) from jsonb_array_elements(coalesce(a.variants, '[]'::jsonb)) v where (v ->> 'width') ~ '^\d+$'), '[]'::jsonb))), '[]'::jsonb)
    from asked a
$$;
revoke all on function public.server_partner_plates_claim(integer) from public, anon, authenticated;
grant execute on function public.server_partner_plates_claim(integer) to service_role;

select pg_temp.patch_fn('app.plate_auto_apply(jsonb)'::regprocedure, 'if ph.plate_status <> ''unchecked'' or',
  'if (ph.plate_status <> ''unchecked'' and not (ph.plate_auto ->> ''decision'' is not distinct from ''waiting'' and ph.plate_checked_by is null)) or');
-- the copied file leaves the public bucket when it is covered: the photo's original is then the private copy
select pg_temp.patch_fn('app.plate_auto_apply(jsonb)'::regprocedure, 'mime_type = ''image/jpeg'', uncovered_path =',
  'mime_type = ''image/jpeg'', original_path = case when original_path like ''partners/%'' then coalesce(nullif(p ->> ''uncovered_path'', ''''), original_path) else original_path end, uncovered_path =');

-- a plate covered by hand on a partner's photo: the same (its public file is gone, and the weekly file check dropped the photo)
select pg_temp.patch_fn('app.photo_plate_record(uuid,jsonb)'::regprocedure, '  if v_carma then',
  '  update vehicle_photos set original_path = uncovered_path where id = (p ->> ''photo'')::uuid and plate_status = ''covered'' and original_path like ''partners/%'' and uncovered_path is not null;
  if v_carma then');
-- "Use the original" on such a photo keeps the covered one: the private copy is never shown
select pg_temp.patch_fn('app.review_listing_pre0070(uuid,uuid,boolean,jsonb,text)'::regprocedure, '''use_original'' then ph.original_path else',
  '''use_original'' and ph.original_path not like ''%/uncovered/%'' then ph.original_path else');
-- the jobs that read a public file and write it back leave a waiting photo alone: they could put back a file the cover just removed
select pg_temp.patch_fn('public.server_partner_photos_oversized(integer)'::regprocedure, 'and replaced_at is null and', 'and replaced_at is null and coalesce(plate_auto ->> ''decision'', '''') <> ''waiting'' and');
select pg_temp.patch_fn('app.photo_meta_due(integer)'::regprocedure, 'where ph.processed_path is not null', 'where ph.processed_path is not null and coalesce(ph.plate_auto ->> ''decision'', '''') <> ''waiting''');
-- a waiting photo makes the five-minute listing job due, also when nothing else is
select pg_temp.patch_fn('app.server_jobs_due_pre0910()'::regprocedure, '  return j;',
  '  if exists (select 1 from vehicle_photos ph where ph.plate_auto ->> ''decision'' = ''waiting'' and ph.plate_checked_by is null and ph.replaced_at is null and ph.processed_path is not null) then j := j || jsonb_build_object(''listing'', true); end if;
  return j;');

-- 3
select pg_temp.patch_fn('app.photo_plate_auto_undo(uuid,jsonb)'::regprocedure, '  if ph.plate_status = ''covered'' then',
  '  if exists (select 1 from vehicles v where v.id = ph.vehicle_id and v.supply_type = ''partner'') then v_to := ''not_visible''; end if;
  if ph.plate_status = ''covered'' then');

-- the table changes last: they lock the table
create index if not exists vehicle_photos_plate_waiting on vehicle_photos (created_at) where plate_auto ->> 'decision' = 'waiting';
alter table program_settings alter column plate_auto_cover_min set default 25;
