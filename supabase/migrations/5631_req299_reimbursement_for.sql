-- 5631 (R50 hotfix 2, REQ-299 added rule): Finance says who an expense is for, and which car.
-- The owner (Dec 1): "finance staff also have to be able to identify if a reimbursement expense is for an owner statement or
-- one of our own expenses. And it should align to a car as well". Corrected by the owner (Dec 4): "it shouldn't be our own
-- expense or owner statement. It should be billed to a customer's aka renter's rental and taken out of their deposit, or it
-- can be marked as not on rental and which employee was driving, or just marked as our expense. It should never be on an
-- owner statement."
--   1. field_spends.charge_to: 'renter' (billed to that renter's rental, taken from the deposit when it is settled),
--      'staff' (not on a rental: the employee who was driving) or 'company' (our own expense). Never an owner statement.
--   2. Approving a reimbursement (a person's own money) needs the choice. 'renter' needs the booking number: a Finance To do
--      "Bill $X to booking ... and take it from the deposit" is raised (nothing is charged by itself; the deposit is settled by a
--      person, REQ-236). 'staff' needs the employee's name exactly as in the staff list. The car comes from the person's pick,
--      the booking, or the plate Finance types; it is kept on the expense row too.
--   3. The spending list gives charge_to, the booking number, the driver and the plate, so the screen shows the tag.
-- The reimbursement to the person is unchanged: it is owed in every case. No applied migration is edited.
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

alter table field_spends add column if not exists charge_to text check (charge_to in ('company', 'renter', 'staff'));
alter table field_spends add column if not exists charge_booking_id uuid references bookings (id);
alter table field_spends add column if not exists charge_driver_id uuid references users (id);
create index if not exists field_spends_charge_booking_idx on field_spends (charge_booking_id) where charge_booking_id is not null;
create index if not exists field_spends_charge_driver_idx on field_spends (charge_driver_id) where charge_driver_id is not null;
comment on column field_spends.charge_to is 'REQ-299 (5631): set by Finance when approving a reimbursement: renter (billed to that rental, from the deposit), staff (not on a rental: the employee driving) or company (our own expense). Never an owner statement.';

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, procedure_no, completion_rule, description) values
  ('spend_bill_renter', 'finance', 'Bill an expense to a renter''s rental', 'normal', 'business_days', 2, null, null,
   'Finance approved a field expense as the renter''s cost: add the charge to the booking and take it from the deposit when the deposit is settled.')
on conflict (task_type) do nothing;

alter function app.fx_spend_decide(uuid, jsonb) rename to fx_spend_decide_pre5631;
create function app.fx_spend_decide(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  x field_spends;
  v_for text := nullif(p ->> 'charge_to', '');
  v_plate text := nullif(upper(regexp_replace(coalesce(p ->> 'plate', ''), '[^A-Za-z0-9]', '', 'g')), '');
  v_book bookings;
  v_driver uuid;
  v_car uuid;
  v_n integer;
  r jsonb;
begin
  if not app.user_runs_finance(p_by) then raise exception 'Only Finance or an Admin approves field spending' using errcode = '42501'; end if;
  select * into x from field_spends where id = nullif(p ->> 'id', '')::uuid;
  if x.id is not null and x.status = 'submitted' and coalesce((p ->> 'approve')::boolean, false) then
    if v_for is not null and v_for not in ('company', 'renter', 'staff') then
      raise exception 'Say who it is for: the renter''s rental, the employee driving, or our own expense' using errcode = '22023';
    end if;
    if x.paid_with = 'own' and v_for is null then
      raise exception 'Say who it is for: the renter''s rental, the employee driving, or our own expense' using errcode = '22023';
    end if;
    v_car := x.vehicle_id;
    if v_for = 'renter' then
      select * into v_book from bookings where booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) and booking_type <> 'owner';
      if v_book.id is null then raise exception 'Enter the booking number of the rental it is billed to' using errcode = '22023'; end if;
      v_car := coalesce(v_car, v_book.vehicle_id);
    elsif v_for = 'staff' then
      select count(*), min(u.id::text)::uuid into v_n, v_driver from users u
       where lower(btrim(u.full_name)) = lower(btrim(coalesce(p ->> 'driver', '')))
         and exists (select 1 from user_roles ur where ur.user_id = u.id and ur.role in ('admin', 'va', 'field'));
      if v_n = 0 then raise exception 'Name the employee who was driving exactly as in the staff list' using errcode = '22023'; end if;
      if v_n > 1 then raise exception 'More than one employee has that name: ask an Admin' using errcode = '22023'; end if;
    end if;
    if v_plate is not null then
      select v.id into v_car from vehicles v where upper(regexp_replace(coalesce(v.plate, ''), '[^A-Za-z0-9]', '', 'g')) = v_plate order by v.created_at desc limit 1;
      if v_car is null then raise exception 'No car has plate %', v_plate using errcode = '22023'; end if;
    end if;
    update field_spends set charge_to = v_for, charge_booking_id = v_book.id, charge_driver_id = v_driver, vehicle_id = v_car where id = x.id;
  end if;
  r := app.fx_spend_decide_pre5631(p_by, p);
  if x.id is not null then
    -- the car (and its owner) Finance named is on the expense row the approval made
    update company_expenses e set vehicle_id = f.vehicle_id, owner_id = (select v.owner_id from vehicles v where v.id = f.vehicle_id)
      from field_spends f where f.id = x.id and e.id = f.company_expense_id and f.vehicle_id is not null and e.vehicle_id is distinct from f.vehicle_id;
    select * into x from field_spends where id = x.id;
    if x.status = 'approved' and x.charge_to = 'renter' then
      select * into v_book from bookings where id = x.charge_booking_id;
      perform app.raise_task(p_type => 'spend_bill_renter', p_queue => 'finance',
        p_title => left(format('Bill %s to %s and take it from the deposit: %s', app.fmt_money(x.amount_cents + x.hst_cents), v_book.booking_number, x.description), 200),
        p_detail => 'A field expense was approved as the renter''s cost. Add the charge to the booking (with the receipt) and take it from the deposit when the deposit is settled. Nothing is charged by itself.',
        p_booking => v_book.id, p_related_table => 'field_spends', p_related_id => x.id, p_dedupe => 'spend_bill_renter:' || x.id);
    end if;
  end if;
  return r;
end $$;
select pg_temp.copy_grants('app.fx_spend_decide(uuid, jsonb)'::regprocedure, 'app.fx_spend_decide_pre5631(uuid, jsonb)'::regprocedure);

alter function app.fx_spends_list(uuid, jsonb) rename to fx_spends_list_pre5631;
create function app.fx_spends_list(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  return coalesce((select jsonb_agg(r || jsonb_build_object('charge_to', s.charge_to, 'plate', (select v.plate from vehicles v where v.id = s.vehicle_id),
                  'charge_booking', (select b.booking_number from bookings b where b.id = s.charge_booking_id),
                  'charge_driver', (select u.full_name from users u where u.id = s.charge_driver_id)) order by o)
    from jsonb_array_elements(app.fx_spends_list_pre5631(p_by, p)) with ordinality t(r, o) join field_spends s on s.id = (r ->> 'id')::uuid), '[]'::jsonb);
end $$;
select pg_temp.copy_grants('app.fx_spends_list(uuid, jsonb)'::regprocedure, 'app.fx_spends_list_pre5631(uuid, jsonb)'::regprocedure);
