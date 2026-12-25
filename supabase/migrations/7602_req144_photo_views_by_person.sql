-- 7602 (REQ-144, REQ-001): a person says what a photo shows, so an inside photo never leads a car's page.
-- What was wrong (live, Dec 24): the partner import (0147) files the first photo it copies as "front_left" and every other one as
-- a detail, without looking at them. The site leads with the front three-quarter, so 13 cars led with a steering wheel, a seat, a
-- hood or a photo lying on its side while good outside photos sat behind it. No AI sorts photos any more (REQ-836), so nothing
-- corrected them, and staff had no screen that says what a photo shows.
-- Now: Admin or staff open the car > Listing > Photos and choose what each photo shows (app.photo_view_set). The view a photo gets
-- is taken from the photo that had it (that one becomes another outside or a detail photo), and the site's order follows at once
-- (app.photo_rank, vehicle_photos_primary_sync). Studio renders are never touched. The photos of the 22 cars below were looked at
-- one by one on Dec 24 and are filed here; a photo a person filed meanwhile is left alone.
-- Tests: supabase/tests/99_r48_plates_present.sql (7602 block). SCHEMA_MARKER 7602. No applied migration is edited.
set local check_function_bodies = off;

-- one photo filed under what it shows; true when it changed
create function app.photo_view_file(p_by uuid, p_photo uuid, p_shot text) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare ph vehicle_photos;
begin
  select * into ph from vehicle_photos where id = p_photo for update;
  if ph.id is null or ph.replaced_at is not null or ph.status = 'rejected' or ph.r48 or coalesce(ph.ai_generated, false) then
    raise exception 'That photo is not one of the car''s own photos' using errcode = 'P0002';
  end if;
  if not (p_shot in ('dashboard', 'front_seats', 'rear_seats', 'trunk', 'wheel', 'other') or (app.photo_is_exterior(p_shot) and p_shot not like 'cover\_%'))
     or not exists (select 1 from listing_shot_types s where s.code = p_shot and s.is_active) then
    raise exception 'Choose what the photo shows' using errcode = '22023';
  end if;
  -- one photo a view: the one that had it gives it up
  if not app.photo_is_extra(p_shot) then
    update vehicle_photos x set shot_type = case when app.photo_is_exterior(p_shot) then 'exterior_more' else 'other' end, angle = 'other'
     where x.vehicle_id = ph.vehicle_id and x.id <> ph.id and x.shot_type = p_shot and x.replaced_at is null
       and not x.r48 and not coalesce(x.ai_generated, false);
  end if;
  update vehicle_photos x set shot_type = p_shot, angle = (select s.photo_angle from listing_shot_types s where s.code = p_shot),
         resort = jsonb_build_object('decision', 'person', 'shot', p_shot, 'by', p_by, 'spec', app.photo_spec(), 'at', now())
   where x.id = ph.id;
  return ph.shot_type is distinct from p_shot;
end $$;

create function app.photo_view_guard(p_by uuid) returns void
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'fleet', 'cs')) then
    raise exception 'Fleet, customer service or an Admin edits listing photos' using errcode = '42501';
  end if;
end $$;

-- the car's own photos in the site's order, each with what it is filed as, and the choices
create function app.photo_views(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.photo_view_guard(p_by);
  return jsonb_build_object(
    'photos', coalesce((select jsonb_agg(jsonb_build_object('id', ph.id, 'path', ph.processed_path, 'shot', ph.shot_type, 'public', ph.is_public)
                                         order by app.photo_rank(ph.shot_type), ph.is_cover desc, ph.sort_order, ph.created_at, ph.id)
                          from vehicle_photos ph
                         where ph.vehicle_id = (p ->> 'vehicle')::uuid and ph.replaced_at is null and ph.status = 'approved' and not ph.r48
                           and not coalesce(ph.ai_generated, false) and nullif(ph.processed_path, '') is not null and ph.processed_path !~ '^/'), '[]'::jsonb),
    'views', (select jsonb_agg(jsonb_build_object('code', s.code, 'label', s.label) order by app.photo_rank(s.code), s.seq)
                from listing_shot_types s
               where s.is_active and s.code not like 'cover\_%' and (app.photo_is_exterior(s.code) or s.code in ('dashboard', 'front_seats', 'rear_seats', 'trunk', 'wheel', 'other'))));
end $$;

create function app.photo_view_set(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.photo_view_guard(p_by);
  return jsonb_build_object('changed', app.photo_view_file(p_by, (p ->> 'photo')::uuid, p ->> 'shot'));
end $$;

revoke all on function app.photo_view_file(uuid, uuid, text), app.photo_view_guard(uuid), app.photo_views(uuid, jsonb), app.photo_view_set(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.photo_view_file(uuid, uuid, text), app.photo_view_guard(uuid), app.photo_views(uuid, jsonb), app.photo_view_set(uuid, jsonb) to service_role;

-- the door (as every staff tool: the staff function in use rides in _va)
do $do$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure); a text := E'\nbegin\n'; i integer := position(E'\nbegin\n' in d);
begin
  if i = 0 then raise exception '7602: the start of app.door was not found'; end if;
  execute overlay(d placing a || $n$  if (p_call = 'ops_do' and p_name = 'photo_view_set') or (p_call = 'ops_read' and p_name = 'photo_views') then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'photo_views' then app.photo_views(p_user, coalesce(p, '{}'::jsonb) - '_va') else app.photo_view_set(p_user, coalesce(p, '{}'::jsonb) - '_va') end;
  end if;
$n$ from i for length(a));
end $do$;

-- the photos looked at on Dec 24 (the file, what it shows). A file that is gone, or filed by a person since, is skipped.
do $$
declare r record;
begin
  for r in
    select ph.id, x.shot from (values
    ('partners/e2066de7-f76f-41f4-bc8c-839047cc813c/8d05ea6d306407c57e80a723.webp', 'dashboard'),
    ('partners/e2066de7-f76f-41f4-bc8c-839047cc813c/21fded20b821348f464debab.webp', 'rear_left'),
    ('partners/e2066de7-f76f-41f4-bc8c-839047cc813c/8ca867453bf93ca2c06a3c8b.webp', 'front'),
    ('partners/e2066de7-f76f-41f4-bc8c-839047cc813c/a4d41380fa7d18b8205c9545.webp', 'left'),
    ('partners/e2066de7-f76f-41f4-bc8c-839047cc813c/648b127bff334db0eb4a4970.webp', 'rear'),
    ('partners/e2066de7-f76f-41f4-bc8c-839047cc813c/f5d76519d6f44f6e0d506d6a.webp', 'exterior_more'),
    ('partners/e2066de7-f76f-41f4-bc8c-839047cc813c/f2db79bba88367a95c354676.webp', 'front_right'),
    ('partners/e2066de7-f76f-41f4-bc8c-839047cc813c/d7ec2e23bbd92803f6dae360.webp', 'front_seats'),
    ('partners/ebabc87e-8e26-4c6c-95fe-d5d524b3c626/6c6281adb260a7e536889d6d.webp', 'rear'),
    ('partners/ebabc87e-8e26-4c6c-95fe-d5d524b3c626/f7492660d81c1d2cbf1f3ce9.webp', 'front_right'),
    ('partners/ebabc87e-8e26-4c6c-95fe-d5d524b3c626/6507576fab199bb778fa32cf.webp', 'front'),
    ('partners/ebabc87e-8e26-4c6c-95fe-d5d524b3c626/89b0e85fbdb1cd555a5c4162.webp', 'other'),
    ('partners/ebabc87e-8e26-4c6c-95fe-d5d524b3c626/dfe6368a8f2bd0e3b3d4bab7.webp', 'other'),
    ('partners/ebabc87e-8e26-4c6c-95fe-d5d524b3c626/33b446a2e04a1e4b8ac07810.webp', 'front_seats'),
    ('partners/ebabc87e-8e26-4c6c-95fe-d5d524b3c626/399d5f9b726c90c1fa453ffa.webp', 'dashboard'),
    ('partners/108a3182-e9a5-4c1c-85b8-2f2110b70cbd/761951fae08ac4de29c615c7.jpg', 'rear_seats'),
    ('partners/108a3182-e9a5-4c1c-85b8-2f2110b70cbd/160f7c306546a73d5c769645.jpg', 'dashboard'),
    ('partners/108a3182-e9a5-4c1c-85b8-2f2110b70cbd/e2e681ec5aeddad79989d5fc.jpg', 'rear_left'),
    ('partners/108a3182-e9a5-4c1c-85b8-2f2110b70cbd/e0df146b2ff13045178c4702.jpg', 'front'),
    ('partners/108a3182-e9a5-4c1c-85b8-2f2110b70cbd/651cbfd412eea9c0cacb2194.jpg', 'exterior_more'),
    ('partners/108a3182-e9a5-4c1c-85b8-2f2110b70cbd/e431b0c687dcb37a9467e1ba.jpg', 'rear'),
    ('partners/108a3182-e9a5-4c1c-85b8-2f2110b70cbd/5100ecfe8ba98bc750228b5a.jpg', 'other'),
    ('partners/108a3182-e9a5-4c1c-85b8-2f2110b70cbd/f3c486f4131a2f9bc7db91bd.jpg', 'front_left'),
    ('partners/1ad89e56-6cd9-4f9e-860c-df0b8a544e31/30611501c4cb6be9adb9eab5.webp', 'rear_left'),
    ('partners/1ad89e56-6cd9-4f9e-860c-df0b8a544e31/3f3f662af0fcf399e7af3c93.webp', 'front_right'),
    ('partners/1ad89e56-6cd9-4f9e-860c-df0b8a544e31/5e16e3edb89e75d1dff9f8ad.webp', 'dashboard'),
    ('partners/1ad89e56-6cd9-4f9e-860c-df0b8a544e31/2fd91d6e0ec53d9a19a5913e.webp', 'rear'),
    ('partners/1ad89e56-6cd9-4f9e-860c-df0b8a544e31/4a43644a00ad2d78512d30be.webp', 'front_seats'),
    ('partners/1ad89e56-6cd9-4f9e-860c-df0b8a544e31/48b1c6c4f4cd9d01ccbd6fd3.webp', 'left'),
    ('partners/1ad89e56-6cd9-4f9e-860c-df0b8a544e31/fbfbef30466d59dddb1d9ef4.webp', 'other'),
    ('partners/6a4b44c5-c846-49d1-9d6d-59468af5d00a/b24763f4222e7df208e48fac.jpg', 'other'),
    ('partners/6a4b44c5-c846-49d1-9d6d-59468af5d00a/4cba25fb31030943acd86e33.jpg', 'front_left'),
    ('partners/6a4b44c5-c846-49d1-9d6d-59468af5d00a/15163230f6fa878c016c50c3.jpg', 'exterior_more'),
    ('partners/6a4b44c5-c846-49d1-9d6d-59468af5d00a/322869db30405be65af6c7f9.jpg', 'other'),
    ('partners/6a4b44c5-c846-49d1-9d6d-59468af5d00a/70ccba17f7c9f3eb9046e567.jpg', 'front'),
    ('partners/6a4b44c5-c846-49d1-9d6d-59468af5d00a/557d3d4cbe60566bedb36d16.jpg', 'exterior_more'),
    ('partners/6a4b44c5-c846-49d1-9d6d-59468af5d00a/79e6cea69984ec55dd145a22.webp', 'exterior_more'),
    ('partners/498ca02a-6233-435f-b985-fbbc95c879b3/98f2f765d63db6c247eda49d.webp', 'dashboard'),
    ('partners/498ca02a-6233-435f-b985-fbbc95c879b3/d2ec5bbe6af9b8e6331f4ddf.webp', 'left'),
    ('partners/498ca02a-6233-435f-b985-fbbc95c879b3/438ccb37b57e9dbc09f772bf.webp', 'front'),
    ('partners/498ca02a-6233-435f-b985-fbbc95c879b3/b107ef1d241ace8e124cc180.webp', 'other'),
    ('partners/498ca02a-6233-435f-b985-fbbc95c879b3/d3ab2ff19e3cada7f0539e2a.webp', 'other'),
    ('partners/498ca02a-6233-435f-b985-fbbc95c879b3/f6436e503bcb5c935352a765.webp', 'front_left'),
    ('partners/498ca02a-6233-435f-b985-fbbc95c879b3/d2bd995e6f6bad88917b0dbc.webp', 'rear'),
    ('partners/498ca02a-6233-435f-b985-fbbc95c879b3/6e56fda65c327d3e9db45757.webp', 'rear_seats'),
    ('partners/498ca02a-6233-435f-b985-fbbc95c879b3/502664f816ae22493813d886.webp', 'front_seats'),
    ('partners/498ca02a-6233-435f-b985-fbbc95c879b3/c6befc38f8ace43790a77858.webp', 'other'),
    ('partners/54fb6093-8abe-4ffe-bbf0-d032671ef8b2/5cee2718c7797be56bb36d03.jpg', 'exterior_more'),
    ('partners/54fb6093-8abe-4ffe-bbf0-d032671ef8b2/da2743af177bd2324679fe91.jpg', 'other'),
    ('partners/54fb6093-8abe-4ffe-bbf0-d032671ef8b2/a29345876822ae7034f0a984.jpg', 'front_right'),
    ('partners/54fb6093-8abe-4ffe-bbf0-d032671ef8b2/df4a7aa1c49259b57f63edc6.jpg', 'exterior_more'),
    ('partners/54fb6093-8abe-4ffe-bbf0-d032671ef8b2/5071ced251a9064a7205bb7d.jpg', 'front_left'),
    ('partners/54fb6093-8abe-4ffe-bbf0-d032671ef8b2/0464b79ccac9c480b2ca244b.jpg', 'exterior_more'),
    ('partners/54fb6093-8abe-4ffe-bbf0-d032671ef8b2/f2e744603a79a917c77ee5fd.jpg', 'exterior_more'),
    ('partners/54fb6093-8abe-4ffe-bbf0-d032671ef8b2/a570ebfe2d6d6f0d3d903e44.jpg', 'other'),
    ('partners/c45ebb54-b1be-418d-999e-30a560411670/7dc0a3824ba7bdda410f6b81.jpg', 'dashboard'),
    ('partners/c45ebb54-b1be-418d-999e-30a560411670/c680c945b602c075128c40a5.jpg', 'front_left'),
    ('partners/c45ebb54-b1be-418d-999e-30a560411670/762b7a513ed1aea54b31d329.jpg', 'other'),
    ('partners/c45ebb54-b1be-418d-999e-30a560411670/9f8a09b26ca87f3149cb7f58.jpg', 'other'),
    ('partners/c45ebb54-b1be-418d-999e-30a560411670/dbb67839c4deb620524ddb0a.jpg', 'exterior_more'),
    ('partners/c45ebb54-b1be-418d-999e-30a560411670/795cae89d2c9abaa74bf90b6.jpg', 'exterior_more'),
    ('partners/c45ebb54-b1be-418d-999e-30a560411670/707e39e8b31803d394f7d17a.jpg', 'other'),
    ('partners/d25597e3-b004-4711-b495-f0f590c9d4ea/1313a50ed01a092135f5e0c1.webp', 'dashboard'),
    ('partners/d25597e3-b004-4711-b495-f0f590c9d4ea/b2e2baab626c965ddb783795.webp', 'other'),
    ('partners/d25597e3-b004-4711-b495-f0f590c9d4ea/5808cc2da076bb488784d344.webp', 'other'),
    ('partners/d25597e3-b004-4711-b495-f0f590c9d4ea/d91fc1ded65312a7723d0819.webp', 'front_seats'),
    ('partners/d25597e3-b004-4711-b495-f0f590c9d4ea/869052c4086e960fe79dcbfa.webp', 'left'),
    ('partners/d25597e3-b004-4711-b495-f0f590c9d4ea/43357fd2e5082059f360b424.webp', 'wheel'),
    ('partners/d25597e3-b004-4711-b495-f0f590c9d4ea/b3f8be62c85cae8a684f6400.webp', 'front'),
    ('partners/d25597e3-b004-4711-b495-f0f590c9d4ea/b8fe601558343738808ed9bd.webp', 'front_right'),
    ('partners/d25597e3-b004-4711-b495-f0f590c9d4ea/4e935825ebe43737b9390c90.webp', 'other'),
    ('partners/d25597e3-b004-4711-b495-f0f590c9d4ea/32b7cb6c10a049069a595421.webp', 'other'),
    ('partners/d25597e3-b004-4711-b495-f0f590c9d4ea/ea49dfe0ec1c45aada8d1148.webp', 'other'),
    ('partners/d25597e3-b004-4711-b495-f0f590c9d4ea/9c37dfbd3759ebfd6fb5b777.webp', 'other'),
    ('partners/44113ccd-2275-4775-a59e-9a665839afb4/805b16e7ab7b101b02d9e22b.webp', 'other'),
    ('partners/44113ccd-2275-4775-a59e-9a665839afb4/c8abd162b58a09e82ec2adad.webp', 'front'),
    ('partners/44113ccd-2275-4775-a59e-9a665839afb4/f8b0ce0edfabb28453879d48.webp', 'other'),
    ('partners/44113ccd-2275-4775-a59e-9a665839afb4/e01a794e7078068051310363.webp', 'front_left'),
    ('partners/44113ccd-2275-4775-a59e-9a665839afb4/c29d39bec7035e165b6c92f3.webp', 'dashboard'),
    ('partners/44113ccd-2275-4775-a59e-9a665839afb4/5b9b64767c1c5a6dee27c808.webp', 'left'),
    ('partners/44113ccd-2275-4775-a59e-9a665839afb4/43845919fb62e63fee3255b9.webp', 'rear'),
    ('partners/44113ccd-2275-4775-a59e-9a665839afb4/607a4453f564eadaa1999646.webp', 'rear_seats'),
    ('partners/44113ccd-2275-4775-a59e-9a665839afb4/e9f0ba788e851da45c85fb06.webp', 'rear_right'),
    ('partners/44113ccd-2275-4775-a59e-9a665839afb4/0188ce6177ee22abb37b97bf.webp', 'front_seats'),
    ('partners/44113ccd-2275-4775-a59e-9a665839afb4/ffe1245b8d2e61806780ce79.webp', 'other'),
    ('partners/991c98d6-51d5-469e-87f0-0af0ec28aa34/83cb6fe887cdb5a3b2ca5a80.webp', 'other'),
    ('partners/991c98d6-51d5-469e-87f0-0af0ec28aa34/f77fbf79f6dcdbc075416a86.webp', 'left'),
    ('partners/991c98d6-51d5-469e-87f0-0af0ec28aa34/68a38988bfad793635ab28df.webp', 'front'),
    ('partners/991c98d6-51d5-469e-87f0-0af0ec28aa34/843cf2b4c36de03febae2d2e.webp', 'rear'),
    ('partners/991c98d6-51d5-469e-87f0-0af0ec28aa34/d5e3e1044d446fdf14d6a514.webp', 'front_right'),
    ('partners/991c98d6-51d5-469e-87f0-0af0ec28aa34/443057593b0208eb555e9eed.webp', 'rear_left'),
    ('partners/991c98d6-51d5-469e-87f0-0af0ec28aa34/f24ff0dce9914bae796bd88a.webp', 'front_seats'),
    ('partners/991c98d6-51d5-469e-87f0-0af0ec28aa34/e2936420e2af39b5f7cc5f62.webp', 'rear_seats'),
    ('partners/87c663f3-78af-45fb-9018-8b75a79498a6/8f70230cf21fc13672710688.webp', 'rear_seats'),
    ('partners/87c663f3-78af-45fb-9018-8b75a79498a6/92980ac952229c339c68a066.webp', 'right'),
    ('partners/87c663f3-78af-45fb-9018-8b75a79498a6/22f7314d81e4186b0572ff86.webp', 'front'),
    ('partners/87c663f3-78af-45fb-9018-8b75a79498a6/a9b24bd85ca6164520888761.webp', 'front_right'),
    ('partners/87c663f3-78af-45fb-9018-8b75a79498a6/af4cc09838e23188de5e0139.webp', 'dashboard'),
    ('partners/87c663f3-78af-45fb-9018-8b75a79498a6/b206a2842b35f844bc9ba9a0.webp', 'rear_right'),
    ('partners/87c663f3-78af-45fb-9018-8b75a79498a6/801d15bc72e134a5d0e7a36a.webp', 'other'),
    ('partners/0e7b2c02-ccb8-42b3-9185-75bbeb30818d/b05f19b553b3ae0b6f7c3863.jpg', 'rear'),
    ('partners/0e7b2c02-ccb8-42b3-9185-75bbeb30818d/ad0c085dd49178b8bc8bea92.jpg', 'dashboard'),
    ('partners/0e7b2c02-ccb8-42b3-9185-75bbeb30818d/6dd14409f0555ac827a60895.jpg', 'front_left'),
    ('partners/0e7b2c02-ccb8-42b3-9185-75bbeb30818d/0afe9744202d81960f792404.jpg', 'exterior_more'),
    ('partners/0e7b2c02-ccb8-42b3-9185-75bbeb30818d/419a7c07775477b337e0521d.jpg', 'front_right'),
    ('partners/0e7b2c02-ccb8-42b3-9185-75bbeb30818d/d0a2444785d5fc28261997fc.jpg', 'front_seats'),
    ('partners/0e7b2c02-ccb8-42b3-9185-75bbeb30818d/9931c3ddd82b922f7e5de095.jpg', 'exterior_more'),
    ('partners/c11e61e4-1325-474a-9791-dc16d2b690f0/cfe83a948479d7a6b2902ae5.webp', 'dashboard'),
    ('partners/c11e61e4-1325-474a-9791-dc16d2b690f0/bdd400af4ee30c9e9829e87b.webp', 'front_seats'),
    ('partners/c11e61e4-1325-474a-9791-dc16d2b690f0/7a0819f16410eb1c746bbab0.webp', 'front'),
    ('partners/c11e61e4-1325-474a-9791-dc16d2b690f0/d44db8718472e16febb02115.webp', 'front_right'),
    ('partners/5dc3c15c-12e4-4b70-8177-e1807d3b03e7/8d1ccc3f6f7d21447cdb47f7.webp', 'other'),
    ('partners/5dc3c15c-12e4-4b70-8177-e1807d3b03e7/6f964d1ae03ae3b9ca62a725.webp', 'rear_seats'),
    ('partners/5dc3c15c-12e4-4b70-8177-e1807d3b03e7/2bc610fc3595b4c393c2e741.webp', 'left'),
    ('partners/5dc3c15c-12e4-4b70-8177-e1807d3b03e7/00df568bf532dcd68e53a441.webp', 'dashboard'),
    ('partners/5dc3c15c-12e4-4b70-8177-e1807d3b03e7/c051cb42138a7118f53bc865.webp', 'other'),
    ('partners/5dc3c15c-12e4-4b70-8177-e1807d3b03e7/ca2d6bead86cada4adb8c4dd.webp', 'other'),
    ('partners/5dc3c15c-12e4-4b70-8177-e1807d3b03e7/110adb217ca856daca7c8621.webp', 'front_left'),
    ('partners/5dc3c15c-12e4-4b70-8177-e1807d3b03e7/20a58686d5662655528ed8ed.webp', 'rear'),
    ('partners/7dc1813a-6732-497b-ba59-2f00a6f99224/512b2b23ca34832c4ac2edbe.jpg', 'other'),
    ('partners/7dc1813a-6732-497b-ba59-2f00a6f99224/12a83811c10bfa1a2c270cae.jpg', 'other'),
    ('partners/7dc1813a-6732-497b-ba59-2f00a6f99224/c6b0da1a256b798fcbacce6b.jpg', 'front_left'),
    ('partners/7dc1813a-6732-497b-ba59-2f00a6f99224/5de1ea1ad643bc7f455eceff.jpg', 'front_seats'),
    ('partners/7dc1813a-6732-497b-ba59-2f00a6f99224/054f8dfdd7449d791cd1d811.jpg', 'rear_right'),
    ('partners/7dc1813a-6732-497b-ba59-2f00a6f99224/3f71f49a4f38308448d1e0df.jpg', 'rear'),
    ('partners/7dc1813a-6732-497b-ba59-2f00a6f99224/977f8698f3229f37ff7c03b1.jpg', 'front'),
    ('partners/58587b52-7aeb-4766-bae5-350ce0c8b49c/f1f02b59536bc1041b1c3bec.webp', 'front_left'),
    ('partners/58587b52-7aeb-4766-bae5-350ce0c8b49c/e147d98a6a7fe5e2571725ca.webp', 'rear_right'),
    ('partners/58587b52-7aeb-4766-bae5-350ce0c8b49c/cc78548ca2e7060de3cb36e7.webp', 'other'),
    ('partners/58587b52-7aeb-4766-bae5-350ce0c8b49c/a8c6f8ee129c28cb3e98f182.webp', 'right'),
    ('partners/58587b52-7aeb-4766-bae5-350ce0c8b49c/02627aad6aa7dfe8d947194f.webp', 'wheel'),
    ('partners/58587b52-7aeb-4766-bae5-350ce0c8b49c/0379a7f8e95a39ddc775debd.webp', 'front_seats'),
    ('partners/58587b52-7aeb-4766-bae5-350ce0c8b49c/b1573f995a28944cde948439.webp', 'front_right'),
    ('partners/bcc930f7-17f9-4023-b6bd-c258d0dcce91/b73000feb5a849a3670be774.webp', 'rear'),
    ('partners/bcc930f7-17f9-4023-b6bd-c258d0dcce91/660037d4e1dda25285734d4d.webp', 'other'),
    ('partners/bcc930f7-17f9-4023-b6bd-c258d0dcce91/2f107d37ae772e255ab140b7.webp', 'rear_seats'),
    ('partners/bcc930f7-17f9-4023-b6bd-c258d0dcce91/684d3e2da1a5267e4f957d71.webp', 'front_seats'),
    ('partners/bcc930f7-17f9-4023-b6bd-c258d0dcce91/5edc7f71a7c9c275b6dc19fd.webp', 'rear_left'),
    ('partners/bcc930f7-17f9-4023-b6bd-c258d0dcce91/cb304c627aee89378cec4aa6.webp', 'front_right'),
    ('partners/bcc930f7-17f9-4023-b6bd-c258d0dcce91/78bb0702e80f7fbae3ad1cb4.webp', 'dashboard'),
    ('partners/bcc930f7-17f9-4023-b6bd-c258d0dcce91/a00f5b592319515f285b0e1f.webp', 'other'),
    ('partners/bcc930f7-17f9-4023-b6bd-c258d0dcce91/3912de9e32a06a5866bf82f7.webp', 'other'),
    ('partners/bcc930f7-17f9-4023-b6bd-c258d0dcce91/d2b14cf764183c297bc901ac.webp', 'left'),
    ('partners/bcc930f7-17f9-4023-b6bd-c258d0dcce91/f0ea2476567fae85c5dabd29.webp', 'front'),
    ('partners/bcc930f7-17f9-4023-b6bd-c258d0dcce91/b53f836ea8155407efd0c523.webp', 'other'),
    ('vehicles/be771855-f3a9-4b90-8f2a-8c768f6abdf5/2025-chevrolet-suburban-exterior-more-6c5b0b27-v1-r45048dc5.jpg', 'front_left'),
    ('vehicles/86e97b86-8fb5-4478-8403-1ac92842a88a/2025-mercedes-benz-gle-front-f9be11a9-v1.jpg', 'front_left'),
    ('vehicles/d773701f-660b-4b84-aed7-a90d1d1598c7/2025-mercedes-benz-glc-exterior-more-dba1a0b4-v1-r45ae716b.jpg', 'front_left'),
    ('vehicles/9fbdc79d-5eee-4743-a83e-e34493a1581f/2024-bentley-bentayga-other-3505c0db.jpg', 'rear_left')
    ) x(path, shot) join vehicle_photos ph on ph.processed_path = x.path
     where ph.replaced_at is null and ph.status <> 'rejected' and not ph.r48 and not coalesce(ph.ai_generated, false)
       and coalesce(ph.resort ->> 'decision', '') <> 'person' loop
    perform app.photo_view_file(null, r.id, r.shot);
  end loop;
end $$;
