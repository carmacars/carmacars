-- 5700: partner inventory in Sales (REQ-666, REQ-700, REQ-705, REQ-706).
--   1. REQ-700: an offer can be sent on a partner car whose year is not confirmed (0093 refused it). The offer, the request
--      snapshot and the agreement name the car without the year until staff confirm it (their JSON carries year null).
--   2. REQ-666: every car says where it comes from: app.vehicle_supply_group is 'o1_motors', 'partner' (any other partner) or
--      'ours' (our fleet and program owners). The offer screen's car list (app.staff_offer_form) carries it, and the Sales
--      Available cars list filters on it.
--   3. REQ-705: app.vehicle_partner_check says whether Sales must first ask the partner if the car is free: a 01 Motors car
--      until its partner ID (the CRM location id) is set. The booking JSON carries it.
--   4. REQ-706: the partner Sauga City Rentals (a referral agreement) on file with no cars yet. Its cars come from its price
--      sheet through app.partner_fleet_import_0093 when the owner sends it; commission and markup stay empty until its terms are set.
-- No applied migration is edited. Functions are wrapped (renamed _pre5700) or patched in place with pg_temp.patch_fn,
-- which refuses when the text it changes is not found.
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
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '5700: the text to change was not found in %: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. REQ-700 offers on cars without a confirmed year
select pg_temp.patch_fn('app.send_offer_pre0148(uuid, uuid, text, timestamptz)'::regprocedure,
  $o$  if v.year_approximate and b.booking_type::text <> 'owner' then
    raise exception 'Confirm the model year of the % first (Admin > Partners, the car''s Edit): the offer and the agreement name it', app.vehicle_name(v.id) using errcode = '23514';
  end if;$o$, '');
select pg_temp.patch_fn('app.issue_offer(uuid, uuid, text, timestamptz)'::regprocedure,
  $o$'vehicle', jsonb_build_object('id', v.id, 'year', v.year,$o$,
  $n$'vehicle', jsonb_build_object('id', v.id, 'year', case when v.year_approximate then null else v.year end,$n$);
select pg_temp.patch_fn('app.my_request_snapshot(uuid)'::regprocedure,
  $o$jsonb_build_object('vehicle_id', v.id, 'year', v.year,$o$,
  $n$jsonb_build_object('vehicle_id', v.id, 'year', case when v.year_approximate then null else v.year end,$n$);
select pg_temp.patch_fn('app.agreement_vehicle(uuid)'::regprocedure,
  $o$jsonb_build_object('id', v.id, 'year', v.year,$o$,
  $n$jsonb_build_object('id', v.id, 'year', case when v.year_approximate then null else v.year end,$n$);

-- ================================================================ 2. where a car comes from
create function app.vehicle_supply_group(p_vehicle uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when v.supply_type is distinct from 'partner' then 'ours'
              when exists (select 1 from partners pr where pr.id = v.partner_id and lower(pr.business_name) = '01 motors') then 'o1_motors'
              else 'partner' end
    from vehicles v where v.id = p_vehicle
$$;
comment on function app.vehicle_supply_group(uuid) is '5700 (REQ-666): ours (our fleet and program owners), o1_motors, or partner (any other partner)';

-- REQ-705: null for a car that needs no check with a partner; else the partner and whether its partner ID (the CRM location id) is set
create function app.vehicle_partner_check(p_vehicle uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when app.vehicle_supply_group(v.id) = 'ours' then null
    else jsonb_build_object('group', app.vehicle_supply_group(v.id), 'partner_id', pr.id, 'partner', pr.business_name,
           'has_partner_id', exists (select 1 from partner_crm_connections c where c.partner_id = pr.id and nullif(btrim(c.location_id), '') is not null))
  end
    from vehicles v left join partners pr on pr.id = v.partner_id where v.id = p_vehicle
$$;
comment on function app.vehicle_partner_check(uuid) is '5700 (REQ-705): the partner of a partner car and whether its partner ID is on file; Sales ask the partner for availability while it is not';

revoke all on function app.vehicle_supply_group(uuid), app.vehicle_partner_check(uuid) from public, anon, authenticated;
grant execute on function app.vehicle_supply_group(uuid), app.vehicle_partner_check(uuid) to service_role;

alter function app.staff_offer_form(uuid, jsonb) rename to staff_offer_form_pre5700;
create function app.staff_offer_form(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.staff_offer_form_pre5700(p_by, p);
begin
  return v || jsonb_build_object('cars', coalesce((select jsonb_agg(c || jsonb_build_object(
      'supply_group', app.vehicle_supply_group((c ->> 'id')::uuid),
      'partner_check', app.vehicle_partner_check((c ->> 'id')::uuid)) order by n)
    from jsonb_array_elements(coalesce(v -> 'cars', '[]'::jsonb)) with ordinality x(c, n)), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('app.staff_offer_form(uuid, jsonb)'::regprocedure, 'app.staff_offer_form_pre5700(uuid, jsonb)'::regprocedure);

-- ================================================================ 3. the booking carries the partner check
alter function app.admin_booking_json(uuid) rename to admin_booking_json_pre5700;
create function app.admin_booking_json(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select j || jsonb_build_object('partner_check', (select app.vehicle_partner_check(b.vehicle_id) from bookings b where b.id = p_booking))
    from (select app.admin_booking_json_pre5700(p_booking) as j) x
$$;
select pg_temp.copy_grants('app.admin_booking_json(uuid)'::regprocedure, 'app.admin_booking_json_pre5700(uuid)'::regprocedure);

-- ================================================================ 4. Sauga City Rentals
do $$
declare
  v_owner uuid;
  v_partner uuid;
begin
  if exists (select 1 from partners where lower(business_name) = 'sauga city rentals') then return; end if;
  insert into owners (owner_type, legal_name, corporation_name, status, kind)
  values ('corporation', 'Sauga City Rentals', 'Sauga City Rentals', 'active', 'partner') returning id into v_owner;
  insert into partners (owner_id, business_name, status, notes)
  values (v_owner, 'Sauga City Rentals', 'active',
          'Referral agreement (REQ-706). No cars yet: its price sheet and photos come from the owner. Commission and markup are empty until its terms are set.')
  returning id into v_partner;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (null, 'partner_create', 'partners', v_partner::text, jsonb_build_object('business_name', 'Sauga City Rentals', 'by', 'migration 5700'));
end $$;
