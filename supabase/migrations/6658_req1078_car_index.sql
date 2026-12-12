-- 6658 (REQ-1078, owner Dec 12 2026 10:43Z: "Make sure every single place that references a list of all cars on any of the staff
-- portals at all, including the admin portal, has a list that can be searched easily and filtered by owner / partner and a search
-- that works for your make or model", and the search must match the car's reference number).
--   One read for every staff car picker: every real car with its make, model, year, plate, car code, fleet number, owner and
--   partner. The picker filters it in the browser (no query per key press). Read only; Admin, assistants and field staff.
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

-- group: company (our own cars), partner (a partner's cars, named), owner (a program owner's cars)
create function app.car_index(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not (app.user_is_admin(p_by) or app.user_is_staff(p_by) or app.user_is_field(p_by)) then raise exception 'Staff only' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', v.id, 'make', v.make, 'model', v.model, 'year', v.year, 'trim', v.trim, 'plate', v.plate, 'code', v.car_code, 'fleet', v.fleet_number,
             'group', case v.supply_type when 'company' then 'company' when 'partner' then 'partner' else 'owner' end,
             'whose_id', case v.supply_type when 'partner' then v.partner_id else v.owner_id end,
             'whose', case v.supply_type when 'partner' then pr.business_name when 'company' then 'CarmaCars' else o.legal_name end)
           order by v.make, v.model, v.year)
      from vehicles v
      join owners o on o.id = v.owner_id
      left join partners pr on pr.id = v.partner_id
     where not coalesce(v.is_sample, false)), '[]'::jsonb);
end $$;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6658;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'ops_read' and p_name = 'car_index' then
    perform app.door_begin(p_user, p_aal);
    return app.car_index(p_user);
  end if;
  return app.door_pre6658(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6658(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre6658(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre6658(uuid, text, text, text, jsonb) to service_role;

revoke all on function app.car_index(uuid) from public, anon, authenticated;
grant execute on function app.car_index(uuid) to service_role;
