-- 7570 (REQ-1356, owner Dec 24 2026 20:48Z: "All of the lists where cars exist are not filterable by who owns the vehicle, what make
-- and model it is ... Or by class. It has to be in every single list where the car exists.")
--   1. app.car_index also gives each car's classes (the labels staff read), so the one filter can offer them.
--   2. public.car_refs: which car a row of a staff list is about. Many lists carry only a booking number or their own id; the
--      shared filter sends those and gets the car back, so no list needs its own read changed. Admin, assistants and field staff
--      only (the people app.car_index already serves); the server alone calls it. It answers ids, never a name or an amount.
-- No applied migration is edited. SCHEMA_MARKER 7570.
set local check_function_bodies = off;

create or replace function app.car_index(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not (app.user_is_admin(p_by) or app.user_is_staff(p_by) or app.user_is_field(p_by)) then raise exception 'Staff only' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', v.id, 'make', v.make, 'model', v.model, 'year', v.year, 'trim', v.trim, 'plate', v.plate, 'code', v.car_code, 'fleet', v.fleet_number,
             'group', case v.supply_type when 'company' then 'company' when 'partner' then 'partner' else 'owner' end,
             'whose_id', case v.supply_type when 'partner' then v.partner_id else v.owner_id end,
             'whose', case v.supply_type when 'partner' then pr.business_name when 'company' then 'CarmaCars' else o.legal_name end,
             'classes', coalesce((select jsonb_agg(vc.label order by vc.sort_order, vc.label) from vehicle_classes vc
                where vc.code = v.class::text or exists (select 1 from vehicle_class_links l where l.vehicle_id = v.id and l.class_code = vc.code)), '[]'::jsonb))
           order by v.make, v.model, v.year)
      from vehicles v
      join owners o on o.id = v.owner_id
      left join partners pr on pr.id = v.partner_id
     where not coalesce(v.is_sample, false)), '[]'::jsonb);
end $$;

-- A ref is a booking number or the id of any record that names a car, or a booking that names one.
create function public.car_refs(p_user uuid, p_refs text[]) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_ids uuid[];
  v_out jsonb;
  v_sql text;
begin
  if not (app.user_is_admin(p_user) or app.user_is_staff(p_user) or app.user_is_field(p_user)) then raise exception 'Staff only' using errcode = '42501'; end if;
  if cardinality(p_refs) > 1000 then raise exception 'Too many rows' using errcode = '22023'; end if;
  select coalesce(array_agg(r::uuid), '{}') into v_ids from unnest(p_refs) r where r ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  select coalesce(jsonb_object_agg(b.booking_number, b.vehicle_id), '{}'::jsonb) into v_out
    from bookings b where b.booking_number = any (p_refs) and b.vehicle_id is not null;
  if cardinality(v_ids) > 0 then
    -- every table whose rows have a uuid id and name a car (vehicle_id), or a booking (booking_id), or either: each looked up by its primary key
    select string_agg(case when t.car and t.trip then format('select r.id, coalesce(r.vehicle_id, b.vehicle_id) as vehicle_id from %1$I r left join bookings b on b.id = r.booking_id where r.id = any ($1) and coalesce(r.vehicle_id, b.vehicle_id) is not null', t.name)
                           when t.car then format('select r.id, r.vehicle_id from %1$I r where r.id = any ($1) and r.vehicle_id is not null', t.name)
                           else format('select r.id, b.vehicle_id from %1$I r join bookings b on b.id = r.booking_id where r.id = any ($1) and b.vehicle_id is not null', t.name) end, ' union all ')
      into v_sql
      from (select c.relname as name, bool_or(a.attname = 'vehicle_id') as car, bool_or(a.attname = 'booking_id') as trip
              from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid and not a.attisdropped and a.atttypid = 'uuid'::regtype
             where n.nspname = 'public' and c.relkind = 'r' and a.attname in ('vehicle_id', 'booking_id')
               and exists (select 1 from pg_index i join pg_attribute k on k.attrelid = c.oid and k.attnum = i.indkey[0]
                            where i.indrelid = c.oid and i.indisprimary and i.indnkeyatts = 1 and k.attname = 'id' and k.atttypid = 'uuid'::regtype)
             group by c.relname) t;
    execute 'select $2 || coalesce(jsonb_object_agg(x.id, x.vehicle_id), ''{}''::jsonb) from (' || v_sql || ') x' into v_out using v_ids, v_out;
  end if;
  return v_out;
end $$;
revoke all on function public.car_refs(uuid, text[]) from public, anon, authenticated;
grant execute on function public.car_refs(uuid, text[]) to service_role;

-- The parts list of every claim (7542) says which car each claim is about, so the car filter works on it.
do $$
declare
  v_fn regprocedure := 'app.claim_parts_read(uuid, jsonb)'::regprocedure;
  v_def text := pg_get_functiondef(v_fn);
  v_old constant text := 'o.on_date, app.vehicle_name(o.vehicle_id) as vehicle_name';
begin
  if position(v_old in v_def) = 0 then raise exception '7570: the text to change was not found in %', v_fn; end if;
  execute replace(v_def, v_old, 'o.on_date, o.vehicle_id, app.vehicle_name(o.vehicle_id) as vehicle_name');
end $$;

-- Pages added with REQ-1339 and REQ-1340 that an alert may open (the list of 7534).
do $$
declare
  v_fn regprocedure := 'app.alert_routes()'::regprocedure;
  v_def text := pg_get_functiondef(v_fn);
begin
  if position($o$'^/admin$',$o$ in v_def) = 0 then raise exception '7570: the text to change was not found in %', v_fn; end if;
  execute replace(v_def, $o$'^/admin$',$o$,
    $n$'^/admin$', '^/admin/send-to-sign$', '^/admin/send-to-sign/[^/]+$', '^/admin/supplier-quotes$', '^/staff/send-to-sign$', '^/staff/send-to-sign/[^/]+$',$n$);
end $$;
