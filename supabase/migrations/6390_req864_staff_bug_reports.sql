-- 6390 (REQ-864, Dec 11 2026): staff bug report fixes.
--   1. Field Today ([person 9], Dec 10: the 2014 Ford Taurus owner check-in card never showed). An onboarding car got a field card
--      only when Fleet gave onboarding prep, or as one of three spare photo cards while the person was on shift. Now every
--      onboarding car that still misses listing photos shows on every field person's Today, on shift or not, with "Take the
--      listing photos", and is in the car list of Add. A field person may work on an onboarding car (fx_may_car).
--   2. Admin search (BR-472) also finds staff, leads and job applicants.
--   3. The call screen directory (BR-477): Sales find the renters of open requests and bookings (number masked as for leads).
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6390: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. onboarding cars on field Today
alter function app.fx_may_car(uuid, uuid) rename to fx_may_car_pre6390;
create function app.fx_may_car(p_user uuid, p_vehicle uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.fx_may_car_pre6390(p_user, p_vehicle)
      or (app.is_field_person(p_user)
          and exists (select 1 from vehicles v where v.id = p_vehicle and v.status = 'onboarding' and v.retired_at is null and not v.is_sample))
$$;
select pg_temp.copy_grants('app.fx_may_car(uuid,uuid)', 'app.fx_may_car_pre6390(uuid,uuid)');

alter function app.fx_today(uuid, date) rename to fx_today_pre6390;
create function app.fx_today(p_user uuid, p_day date default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  t jsonb := app.fx_today_pre6390(p_user, p_day);
  v_have uuid[];
  v_new jsonb;
begin
  if t is null or coalesce(p_day, app.today()) <> app.today() or not app.is_field_person(p_user) then return t; end if;
  -- a car with a card already (a job, prep or a spare card) gets no second one
  select coalesce(array_agg((c #>> '{vehicle,id}')::uuid), '{}') into v_have
    from jsonb_array_elements(coalesce(t -> 'cards', '[]'::jsonb)) c where c #>> '{vehicle,id}' is not null;
  select coalesce(jsonb_agg(x.o order by x.created_at), '[]'::jsonb) into v_new from (
    select v.created_at, jsonb_build_object('type', 'photos', 'key', 'photos:' || v.id, 'must', false, 'done', false, 'onboarding', true,
             'vehicle', jsonb_build_object('id', v.id, 'name', app.vehicle_name(v.id), 'plate', v.plate),
             'missing', to_jsonb(app.listing_photo_problems(v.id))) as o
      from vehicles v
     where v.status = 'onboarding' and v.retired_at is null and not v.is_sample and v.id <> all (v_have)
       and cardinality(app.listing_photo_problems(v.id)) > 0
     order by v.created_at limit 10) x;
  if jsonb_array_length(v_new) = 0 then return t; end if;
  return jsonb_set(t, '{cards}', coalesce(t -> 'cards', '[]'::jsonb) || v_new);
end $$;
select pg_temp.copy_grants('app.fx_today(uuid,date)', 'app.fx_today_pre6390(uuid,date)');

-- ================================================================ 2. Admin search: staff, leads, applicants
alter function app.admin_search(uuid, text) rename to admin_search_pre6390;
create function app.admin_search(p_admin uuid, p_q text) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  r jsonb := app.admin_search_pre6390(p_admin, p_q);
  q text := btrim(coalesce(p_q, ''));
  l text;
  d text;
begin
  if length(q) < 2 then return r; end if;
  l := '%' || replace(replace(replace(lower(q), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  d := regexp_replace(q, '\D', '', 'g');
  if length(d) < 3 then d := null; end if;
  return jsonb_set(r, '{groups}', (r -> 'groups') || jsonb_build_array(
    jsonb_build_object('key', 'staff', 'label', 'Staff', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', u.full_name,
                 'sub', concat_ws(' · ', initcap(s.staff_type), case when not s.is_active or s.ended_on is not null then 'access ended' end, u.email),
                 'href', '/admin/settings/staff?all=1&q=' || replace(replace(replace(replace(u.full_name, '%', '%25'), '&', '%26'), '#', '%23'), ' ', '%20') || '&u=' || u.id) x
          from users u join staff_profiles s on s.user_id = u.id
         where lower(coalesce(u.full_name, '')) like l or lower(coalesce(u.email, '')) like l
            or (d is not null and regexp_replace(coalesce(u.phone, ''), '\D', '', 'g') like '%' || d || '%')
         order by s.is_active desc, u.full_name limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'leads', 'label', 'Leads', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', coalesce(nullif(btrim(ld.name), ''), ld.email, 'Lead'),
                 'sub', concat_ws(' · ', replace(ld.kind, '_', ' '), replace(ld.status, '_', ' '), ld.email, ld.phone),
                 'href', '/admin/sales-leads/' || ld.id) x
          from leads ld
         where lower(coalesce(ld.name, '')) like l or lower(coalesce(ld.email, '')) like l or lower(coalesce(ld.business_name, '')) like l
            or (d is not null and regexp_replace(coalesce(ld.phone, ''), '\D', '', 'g') like '%' || d || '%')
         order by ld.created_at desc limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'applicants', 'label', 'Job applicants', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', a.full_name, 'sub', concat_ws(' · ', replace(a.status, '_', ' '), a.email, a.phone), 'href', '/admin/hiring/' || a.id) x
          from job_applications a
         where a.purged_at is null
           and (lower(coalesce(a.full_name, '')) like l or lower(coalesce(a.email, '')) like l
                or (d is not null and regexp_replace(coalesce(a.phone, ''), '\D', '', 'g') like '%' || d || '%'))
         order by a.created_at desc limit 8) s), '[]'::jsonb))));
end $$;
select pg_temp.copy_grants('app.admin_search(uuid,text)', 'app.admin_search_pre6390(uuid,text)');

-- ================================================================ 3. call screen: Sales find the renters of open requests
select pg_temp.patch_fn('app.voice_contacts(uuid,jsonb)',
  'where q is not null and not v_sales and app.phone_e164(r.mobile) is not null',
  'where q is not null and app.phone_e164(r.mobile) is not null
       and (not v_sales or exists (select 1 from bookings b where b.renter_id = r.id
                                     and b.status in (''requested'', ''offered'', ''tentative'', ''pending_payment'', ''confirmed'', ''on_rent'')))');

revoke all on function app.fx_may_car_pre6390(uuid, uuid), app.fx_today_pre6390(uuid, date), app.admin_search_pre6390(uuid, text) from public, anon, authenticated;
