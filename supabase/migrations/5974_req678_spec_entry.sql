-- REQ-678 (Dec 5): an Admin types the figures no feed carries (0 to 60 mph, oil grade, oil capacity, generation) with the
-- manual page or test they come from. Door actions vehicle_spec_save and vehicle_specs_entered, Admin only. The rows are
-- vehicle_specs rows with source oem (a manufacturer's manual or site) or open_dataset, and an https source_url.
create or replace function app.vehicle_spec_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_make text := btrim(coalesce(p ->> 'make', ''));
  v_model text := btrim(coalesce(p ->> 'model', ''));
  v_year integer := nullif(p ->> 'year', '')::integer;
  v_field text := p ->> 'field';
  v_value text := btrim(coalesce(p ->> 'value', ''));
  v_src text := coalesce(nullif(p ->> 'source', ''), 'oem');
  v_url text := btrim(coalesce(p ->> 'source_url', ''));
  v_id bigint;
begin
  if not app.user_is_admin(p_by) then raise exception 'Only an Admin can enter car figures' using errcode = '42501'; end if;
  if v_field not in ('zero_60_mph', 'oil_grade', 'oil_capacity_l', 'generation') then raise exception 'This figure cannot be entered here' using errcode = '22023'; end if;
  if v_make = '' or v_model = '' or v_year is null or v_value = '' then raise exception 'Make, model, model year and value are required' using errcode = '22023'; end if;
  if v_src not in ('oem', 'open_dataset') then raise exception 'The source must be the manufacturer or an open dataset' using errcode = '22023'; end if;
  if v_url !~ '^https://' then raise exception 'The source page must be an https address' using errcode = '22023'; end if;
  if v_field in ('zero_60_mph', 'oil_capacity_l') and v_value !~ '^[0-9]+(\.[0-9]+)?$' then raise exception 'Enter a number' using errcode = '22023'; end if;
  delete from vehicle_specs where lower(make) = lower(v_make) and lower(model) = lower(v_model) and year = v_year and field = v_field and trim = '' and source in ('oem', 'open_dataset');
  insert into vehicle_specs (make, model, year, trim, field, value, source, source_url, fetched_at) values (v_make, v_model, v_year, '', v_field, left(v_value, 120), v_src, v_url, now()) returning id into v_id;
  return jsonb_build_object('id', v_id);
end $$;
revoke all on function app.vehicle_spec_save(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.vehicle_spec_save(uuid, jsonb) to service_role;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5974;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
begin
  if p_call = 'admin_do' and p_name = 'vehicle_spec_save' then
    perform app.door_begin(p_user, p_aal);
    return app.vehicle_spec_save(p_user, coalesce(p, '{}'::jsonb));
  end if;
  if p_call = 'admin_read' and p_name = 'vehicle_specs_entered' then
    perform app.door_begin(p_user, p_aal);
    if not app.user_is_admin(p_user) then raise exception 'Not allowed' using errcode = '42501'; end if;
    return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'make', s.make, 'model', s.model, 'year', s.year, 'field', s.field, 'value', s.value, 'source', s.source, 'source_url', s.source_url, 'fetched_at', s.fetched_at)
                                      order by lower(s.make), lower(s.model), s.year desc, s.field), '[]'::jsonb)
              from vehicle_specs s where s.field in ('zero_60_mph', 'oil_grade', 'oil_capacity_l', 'generation') and s.source in ('oem', 'open_dataset'));
  end if;
  return app.door_pre5974(p_user, p_aal, p_call, p_name, p);
end $$;
do $$
declare g text;
begin
  execute 'revoke all on function app.door(uuid, text, text, text, jsonb) from public, anon, authenticated';
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.door_pre5974(uuid, text, text, text, jsonb)'::regprocedure, 'execute') then execute format('grant execute on function app.door(uuid, text, text, text, jsonb) to %I', g); end if;
  end loop;
end $$;
