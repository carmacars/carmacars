-- 6480: The first and last month is charged once per car, and the first month always counts (REQ-981, owner Dec 11
-- 14:03 Toronto: "A double insurance charge is first and last. That should only be applicable once a car starts, and
-- should only happen once on a car. Afterwards, it should always be $300 per month.").
--
-- Cause: the two prepaid months (vehicle_prepaids) were made only when the upfront invoice changed status to paid or
-- deducted (0007 owner_invoice_status_effects). An upfront invoice deducted from payouts sits at issued or
-- partially_deducted for months, and some paid upfront invoices never made them at all, so the monthly Insurance Fee
-- invoices had no "Prepaid first month" credit and the owner was billed the first month twice ([person 56]'s Yukon INV-1060 and
-- INV-1178; [person 4]'s three cars, [person 71]'s three cars and [person 15]'s Beetle the same way).
--
-- 1. app.ensure_vehicle_prepaids(vehicle): the car's live upfront invoice (any status but draft and void) funds its
--    prepaid first and last month, once per car (unique per car and kind, as before). How it is collected (bank debit,
--    deducted from payouts, paid by hand) no longer matters.
-- 2. A trigger on owner_invoices: an upfront invoice issued (or in any later status) makes them at once; voided, a
--    prepaid month it made that nothing used yet goes with it (a replacement upfront then makes its own).
-- 3. app.generate_owner_invoice makes sure of them first, so every monthly invoice applies the prepaid first month.
-- 4. One-time repair: every car with a live upfront invoice gets its prepaid months, and each monthly invoice
--    still draft or issued with nothing paid or deducted (no debit in flight), oldest month first, gets the "Prepaid first month's Insurance Fee applied"
--    credit it should have had (up to its Insurance Fee). The audit log keeps each invoice changed.
-- SCHEMA_MARKER 6480. No applied migration is edited.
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

-- ================================================================ 1. the prepaid months of a car, from its upfront invoice
create function app.ensure_vehicle_prepaids(p_vehicle uuid) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_n integer;
begin
  insert into vehicle_prepaids (vehicle_id, owner_id, kind, amount_cents, hst_cents, source_invoice_id)
  select i.vehicle_id, i.owner_id, l.kind, sum(l.amount_cents), sum(l.hst_cents), i.id
    from owner_invoices i
    join owner_invoice_lines l on l.owner_invoice_id = i.id and l.kind in ('first_month_insurance', 'last_month_insurance')
   where i.vehicle_id = p_vehicle and i.kind = 'upfront' and i.status not in ('draft', 'void')
   group by i.vehicle_id, i.owner_id, l.kind, i.id
  on conflict (vehicle_id, kind) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function app.ensure_vehicle_prepaids(uuid) from public, anon, authenticated;
grant execute on function app.ensure_vehicle_prepaids(uuid) to service_role;
comment on function app.ensure_vehicle_prepaids(uuid) is
  'REQ-981 (6480): the live upfront invoice (any status but draft and void) funds the car''s prepaid first and last month, once per car, however it is collected.';

-- ================================================================ 2. issued makes them, void takes back an unused one
create function app.owner_upfront_prepaids() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.kind <> 'upfront' then return null; end if;
  if new.status = 'void' then
    delete from vehicle_prepaids p
     where p.source_invoice_id = new.id and p.applied_cents = 0 and p.refunded_cents = 0
       and not exists (select 1 from owner_invoice_lines l where l.vehicle_prepaid_id = p.id);
  elsif new.status <> 'draft' then
    perform app.ensure_vehicle_prepaids(new.vehicle_id);
  end if;
  return null;
end $$;
revoke all on function app.owner_upfront_prepaids() from public, anon, authenticated;
grant execute on function app.owner_upfront_prepaids() to service_role;
create trigger owner_invoices_upfront_prepaids after insert or update of status on owner_invoices
  for each row execute function app.owner_upfront_prepaids();

-- ================================================================ 3. the monthly invoice counts them
alter function app.generate_owner_invoice(uuid, date, uuid) rename to generate_owner_invoice_pre6480;
create function app.generate_owner_invoice(p_vehicle uuid, p_month date, p_by uuid default null) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.ensure_vehicle_prepaids(p_vehicle);
  return app.generate_owner_invoice_pre6480(p_vehicle, p_month, p_by);
end $$;
select pg_temp.copy_grants('app.generate_owner_invoice(uuid, date, uuid)'::regprocedure, 'app.generate_owner_invoice_pre6480(uuid, date, uuid)'::regprocedure);

-- ================================================================ 4. the one-time repair
-- The prepaid first month applied to the monthly invoices that should have had it (nothing paid or deducted on them
-- yet), oldest month first. Returns the invoices changed.
create function app.req981_apply_missed_first_month(p_vehicle uuid default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  c record;
  i record;
  p vehicle_prepaids;
  v_ins bigint;
  v_use bigint;
  v_hst bigint;
  v_out jsonb := '[]'::jsonb;
begin
  for c in select distinct u.vehicle_id from owner_invoices u
            where u.kind = 'upfront' and u.status not in ('draft', 'void') and (p_vehicle is null or u.vehicle_id = p_vehicle)
  loop
    perform app.ensure_vehicle_prepaids(c.vehicle_id);
    select * into p from vehicle_prepaids where vehicle_id = c.vehicle_id and kind = 'first_month_insurance';
    continue when p.id is null;
    for i in select m.* from owner_invoices m
              where m.vehicle_id = c.vehicle_id and m.kind = 'monthly' and m.status in ('draft', 'issued')  -- never one with a debit in flight or money taken
                and coalesce(m.paid_cents, 0) = 0 and coalesce(m.deducted_cents, 0) = 0
                and not exists (select 1 from owner_invoice_lines x where x.owner_invoice_id = m.id and x.kind = 'prepaid_credit')
              order by m.period_month, m.created_at
    loop
      select * into p from vehicle_prepaids where id = p.id;
      exit when p.remaining_cents <= 0;
      v_ins := coalesce((select sum(l.amount_cents) from owner_invoice_lines l where l.owner_invoice_id = i.id and l.kind = 'insurance_fee'), 0);
      v_use := least(p.remaining_cents, v_ins);
      continue when v_use <= 0;
      -- the credit carries the HST share of the Insurance Fee it cancels (none unless Program settings charge it, 0873)
      v_hst := round(coalesce((select sum(l.hst_cents) from owner_invoice_lines l where l.owner_invoice_id = i.id and l.kind = 'insurance_fee'), 0)
                     * v_use::numeric / v_ins)::bigint;
      perform set_config('app.owner_line_correction', 'on', true);
      insert into owner_invoice_lines (owner_invoice_id, kind, description, amount_cents, hst_applies, hst_cents, vehicle_prepaid_id)
      values (i.id, 'prepaid_credit', 'Prepaid first month''s Insurance Fee applied', -v_use, v_hst <> 0, -v_hst, p.id);
      perform set_config('app.owner_line_correction', '', true);
      update vehicle_prepaids set applied_cents = applied_cents + v_use where id = p.id;
      insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
      values (null, 'req981_first_month_credit', 'owner_invoices', i.id::text,
              jsonb_build_object('total_cents', i.total_cents),
              jsonb_build_object('invoice_number', i.invoice_number, 'credit_cents', v_use,
                                 'total_cents', (select total_cents from owner_invoices where id = i.id)));
      v_out := v_out || jsonb_build_array(jsonb_build_object('invoice_number', i.invoice_number, 'credit_cents', v_use));
    end loop;
  end loop;
  return v_out;
end $$;
revoke all on function app.req981_apply_missed_first_month(uuid) from public, anon, authenticated;
grant execute on function app.req981_apply_missed_first_month(uuid) to service_role;

select app.req981_apply_missed_first_month();
