-- REQ-1415: staff add photos to a live car whose listing review is already Approved. Before this the review refused
-- every new photo, so a published car could not get the angles it was missing. Owners keep the old rule (they have no
-- 'review' right). A new photo is processed and plate checked before it shows. Each function is found by its text:
-- the layer names differ between a fresh database and the live one.

create function app.listing_live_add(p_by uuid, p_vehicle uuid) returns boolean
    language sql stable security definer set search_path to 'public', 'app', 'pg_temp'
as $$
  select p_by is not null and app.user_may_list(p_by, p_vehicle, 'review')
     and exists (select 1 from vehicle_listings l where l.vehicle_id = p_vehicle and l.status in ('published', 'paused'))
$$;
revoke all on function app.listing_live_add(uuid, uuid) from public, anon, authenticated;
grant execute on function app.listing_live_add(uuid, uuid) to service_role;

create function pg_temp.patch_by_text(p_prefix text, p_old text, p_new text) returns void language plpgsql as $$
declare d text; n integer; f oid;
begin
  select count(*), min(oid::bigint)::oid into n, f from pg_proc
   where pronamespace = 'app'::regnamespace and proname like p_prefix || '%' and position(p_old in prosrc) > 0;
  if n <> 1 then raise exception '7788: % functions % hold the text: %', n, p_prefix, left(p_old, 120); end if;
  d := pg_get_functiondef(f);
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7788: the text is not in % exactly once: %', f::regprocedure, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_by_text('record_listing_upload',
$q$if i.state in ('published', 'cancelled', 'approved') then$q$,
$q$if i.state in ('published', 'cancelled') or (i.state = 'approved' and not app.listing_live_add(p_by, i.vehicle_id)) then$q$);

select pg_temp.patch_by_text('record_listing_upload',
$q$  if s.max_count = 1 then
$q$,
$q$  -- a live car's photo stays on the site until a person takes it off: a one-photo shot is not swapped under it
  if s.max_count = 1 and i.state = 'approved' and exists (select 1 from vehicle_photos ph where ph.vehicle_id = i.vehicle_id
       and ph.shot_type = s.code and ph.replaced_at is null and ph.is_public and not ph.r48) then
    raise exception 'The site already shows a "%" photo. Reject it in the listing review first.', s.label using errcode = '23514';
  end if;
  if s.max_count = 1 then
$q$);

select pg_temp.patch_by_text('record_listing_upload',
$q$  if i.submitted_at is not null then
$q$,
$q$  if i.submitted_at is not null or i.state = 'approved' then
$q$);

select pg_temp.patch_by_text('listing_capture',
$q$'may_upload', i.state not in ('published', 'cancelled', 'approved'),$q$,
$q$'may_upload', i.state not in ('published', 'cancelled') and (i.state <> 'approved' or app.listing_live_add(p_by, i.vehicle_id)),$q$);

-- a photo that is not on the site yet never takes the cover from one that is (a new upload on a live car)
select pg_temp.patch_by_text('primary_photo',
$q$order by app.photo_rank(ph.shot_type), (ph.status = 'approved' and ph.is_public and ph.processed_path is not null) desc,$q$,
$q$order by (ph.status = 'approved' and ph.is_public and ph.processed_path is not null) desc, app.photo_rank(ph.shot_type),$q$);
