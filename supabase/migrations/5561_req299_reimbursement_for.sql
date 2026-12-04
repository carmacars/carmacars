-- 5561 (R50 hotfix 2, REQ-299 added rule): Finance says what each reimbursement is for, and which car.
-- The owner (Dec 1): "finance staff also have to be able to identify if a reimbursement expense is for an owner statement or
-- one of our own expenses. And it should align to a car as well".
--   1. field_spends.charge_to: 'company' (our own expense) or 'owner_statement' (it goes on the car owner's statement).
--   2. Approving money a field person spent of their own (a reimbursement) needs the choice. An owner statement expense
--      needs a car that has an owner; Finance can name the car by its plate when the person did not pick one. The car is
--      kept on the expense and on its company expense row (which carries the car's owner).
--   3. The spending list gives charge_to and the plate, so the screen shows the tag and prefills the plate.
-- Nothing is billed to an owner here: the tag tells Finance which statement it belongs to. No applied migration is edited.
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

alter table field_spends add column if not exists charge_to text check (charge_to in ('company', 'owner_statement'));
comment on column field_spends.charge_to is 'REQ-299 (5561): set by Finance when approving a reimbursement: company (our own expense) or owner_statement (the car owner''s statement).';

alter function app.fx_spend_decide(uuid, jsonb) rename to fx_spend_decide_pre5561;
create function app.fx_spend_decide(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  x field_spends;
  v_for text := nullif(p ->> 'charge_to', '');
  v_plate text := nullif(upper(regexp_replace(coalesce(p ->> 'plate', ''), '[^A-Za-z0-9]', '', 'g')), '');
  v_car uuid;
  r jsonb;
begin
  if not app.user_runs_finance(p_by) then raise exception 'Only Finance or an Admin approves field spending' using errcode = '42501'; end if;
  select * into x from field_spends where id = nullif(p ->> 'id', '')::uuid;
  if x.id is not null and x.status = 'submitted' and coalesce((p ->> 'approve')::boolean, false) then
    if x.paid_with = 'own' and coalesce(v_for, '') not in ('company', 'owner_statement') then
      raise exception 'Say what it is for: our own expense or an owner statement' using errcode = '22023';
    end if;
    if v_for is not null and v_for not in ('company', 'owner_statement') then raise exception 'Say what it is for: our own expense or an owner statement' using errcode = '22023'; end if;
    v_car := x.vehicle_id;
    if v_plate is not null then
      select v.id into v_car from vehicles v where upper(regexp_replace(coalesce(v.plate, ''), '[^A-Za-z0-9]', '', 'g')) = v_plate order by v.created_at desc limit 1;
      if v_car is null then raise exception 'No car has plate %', v_plate using errcode = '22023'; end if;
    end if;
    if v_for = 'owner_statement' and v_car is null then raise exception 'Name the car: an owner statement expense goes on that car''s statement' using errcode = '22023'; end if;
    if v_for = 'owner_statement' and (select v.owner_id from vehicles v where v.id = v_car) is null then
      raise exception 'This car has no owner: it is our own expense' using errcode = '23514';
    end if;
    update field_spends set charge_to = v_for, vehicle_id = v_car where id = x.id;
  end if;
  r := app.fx_spend_decide_pre5561(p_by, p);
  -- an expense row made before the decision gets the car (and its owner) Finance named
  update company_expenses e set vehicle_id = f.vehicle_id, owner_id = (select v.owner_id from vehicles v where v.id = f.vehicle_id)
    from field_spends f where f.id = x.id and e.id = f.company_expense_id and f.vehicle_id is not null and e.vehicle_id is distinct from f.vehicle_id;
  return r;
end $$;
select pg_temp.copy_grants('app.fx_spend_decide(uuid, jsonb)'::regprocedure, 'app.fx_spend_decide_pre5561(uuid, jsonb)'::regprocedure);

alter function app.fx_spends_list(uuid, jsonb) rename to fx_spends_list_pre5561;
create function app.fx_spends_list(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  return coalesce((select jsonb_agg(r || jsonb_build_object('charge_to', s.charge_to, 'plate', (select v.plate from vehicles v where v.id = s.vehicle_id)) order by o)
    from jsonb_array_elements(app.fx_spends_list_pre5561(p_by, p)) with ordinality t(r, o) join field_spends s on s.id = (r ->> 'id')::uuid), '[]'::jsonb);
end $$;
select pg_temp.copy_grants('app.fx_spends_list(uuid, jsonb)'::regprocedure, 'app.fx_spends_list_pre5561(uuid, jsonb)'::regprocedure);
