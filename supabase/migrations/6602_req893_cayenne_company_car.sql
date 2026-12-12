-- 6602_req893_cayenne_company_car.sql
-- REQ-893 (Abbas, Dec 7 2026): "Porsche cayenne 2018 should be a company car not one of Mahad's car".
-- One-off data fix. vehicle_set_supply refuses this car (signed schedule, open booking), so it is done here:
--   1. its owner schedule is withdrawn (kept in the history);
--   2. the car becomes a company car (supply_type company: the company's owners row, 100% to CarmaCars, no owner fees);
--   3. its bookings (none on an approved statement) move to the company and their splits are made afresh, so they leave
--      the owner's draft statements, which are rebuilt here.
-- Nobody is notified. On a database without this car (tests) it does nothing.
do $$
declare
  v_id constant uuid := '4fa54526-a98a-4db0-87f3-815a43315f19';
  v vehicles;
  v_scheds integer;
  v_inv integer;
  r record;
begin
  select * into v from vehicles where id = v_id for update;
  if v.id is null or v.supply_type = 'company' then
    raise notice '6602: nothing to do';
    return;
  end if;
  select count(*) into v_inv from owner_invoices i where i.vehicle_id = v_id and i.status <> 'void';
  if v_inv > 0 then
    raise exception '6602: the car has % owner invoices: void them first', v_inv;
  end if;
  if exists (select 1 from booking_splits s join owner_statements st on st.id = s.owner_statement_id
              where s.vehicle_id = v_id and st.status not in ('draft', 'void')) then
    raise exception '6602: a booking on this car is on an approved statement';
  end if;

  update vehicle_schedules set withdrawn_at = now() where vehicle_id = v_id and withdrawn_at is null;
  get diagnostics v_scheds = row_count;

  update vehicles set is_shareholder_owned = false, supply_type = 'company' where id = v_id;

  -- a booking keeps its own owner_id: move it with the car, then make the splits afresh
  delete from booking_splits where vehicle_id = v_id;
  for r in select b.id from bookings b where b.vehicle_id = v_id and b.booking_type <> 'owner' loop
    perform set_config('app.car_change', r.id::text, true);
    update bookings set owner_id = app.company_owner_id(), company_share_bps = 10000, is_shareholder_vehicle = false where id = r.id;
    perform app.compute_booking_split(r.id);
  end loop;
  perform set_config('app.car_change', '', true);

  -- the owner's draft statements drop the car's rentals now, so a draft approved before an Admin rebuild is right
  for r in select st.statement_month from owner_statements st where st.owner_id = v.owner_id and st.status = 'draft' loop
    perform app.build_owner_statement(v.owner_id, r.statement_month);
  end loop;

  insert into audit_log (action, entity_table, entity_id, before, after)
  values ('vehicle_set_supply', 'vehicles', v_id::text,
          jsonb_build_object('supply_type', v.supply_type, 'owner_id', v.owner_id, 'is_shareholder_owned', v.is_shareholder_owned),
          jsonb_build_object('supply_type', 'company', 'schedules_withdrawn', v_scheds, 'req', 'REQ-893'));
  raise notice '6602: company car, % schedule(s) withdrawn', v_scheds;
end $$;
