-- REQ-1076: a partner's photos were stored as their CRM sent them (up to 8 MB; one 4.9 MB photo made /cars 6.4 MB on PageSpeed).
-- New copies are shrunk when copied (web/src/features/partner-crm/shrink.ts). These two functions let the CRM job shrink the ones
-- already stored: the first lists a few photos still over the size, the second records what the file is now. A photo whose width
-- is recorded and at most 1600 px is done; so is one under 350 KB. service_role only.
create or replace function public.server_partner_photos_oversized(p_limit integer default 3) returns jsonb
language sql security definer set search_path = public, pg_temp stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('photo', x.id, 'path', x.original_path, 'mime', x.mime_type, 'bytes', x.byte_size)), '[]'::jsonb)
  from (select id, original_path, mime_type, byte_size from vehicle_photos
         where original_path like 'partners/%' and replaced_at is null and byte_size > 350000
           and (width is null or width > 1600 or byte_size > 1500000)
         order by byte_size desc limit greatest(1, least(coalesce(p_limit, 3), 10))) x
$$;

create or replace function public.server_partner_photo_resized(p jsonb) returns void
language sql security definer set search_path = public, pg_temp as $$
  update vehicle_photos set byte_size = (p ->> 'bytes')::bigint, width = (p ->> 'width')::integer, height = (p ->> 'height')::integer,
         mime_type = coalesce(nullif(p ->> 'mime', ''), mime_type)
   where id = (p ->> 'photo')::uuid and original_path like 'partners/%'
$$;

revoke all on function public.server_partner_photos_oversized(integer), public.server_partner_photo_resized(jsonb) from public, anon, authenticated;
grant execute on function public.server_partner_photos_oversized(integer), public.server_partner_photo_resized(jsonb) to service_role;
