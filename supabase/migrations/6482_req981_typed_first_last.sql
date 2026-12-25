-- 6482: REQ-981 follow-up. A read only check on the live database (vps-ops prepaid-check, Dec 12, Abbas approved) found
-- why 6480 and 6481 gave [person 4], [person 71] and [person 56] no "Prepaid first month" credit: their first and last month invoices were
-- typed by hand in the Admin invoice editor (INV-1060 to 1062, 1124, 1128 to 1132, 1134, 1136, 1138) and every line was
-- saved with kind custom, described "First month's Insurance Fee" and "Last month's Insurance Fee". The prepaid months
-- are made from first_month_insurance and last_month_insurance lines only, so those cars had none.
--  1. A trigger on owner_invoice_lines: a line on an upfront invoice described as the first or last month's Insurance
--     Fee is saved as that kind, however it was typed (the root cause, for every later invoice).
--  2. The live upfront invoices get the same relabel (amounts unchanged; totals and payments unchanged).
--  3. A paid custom invoice line "Insurance Fee, half of <month>" ([person 4]'s 2.5 months up front: INV-1133, 1135, 1137,
--     1139) is insurance paid ahead: it adds to that car's prepaid first month, so it is credited on the monthly
--     invoices too.
--  4. app.ensure_vehicle_prepaids for every car with a live upfront invoice, then app.req981_apply_missed_first_month()
--     (draft or issued monthly invoices with nothing paid or deducted, oldest month first).
-- Every change is written to the audit log; counts are raised as a notice. SCHEMA_MARKER 6482. No applied migration is edited.

-- ================================================================ 1. the line kind follows its description on an upfront invoice
create function app.owner_upfront_line_kind(p_kind text, p_description text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case
    when p_kind <> 'custom' then p_kind
    when p_description ilike 'first month''s insurance fee%' or p_description ilike 'first month insurance%' then 'first_month_insurance'
    when p_description ilike 'last month''s insurance fee%' or p_description ilike 'last month insurance%' then 'last_month_insurance'
    else p_kind end
$$;
revoke all on function app.owner_upfront_line_kind(text, text) from public, anon, authenticated;
grant execute on function app.owner_upfront_line_kind(text, text) to service_role;

create function app.owner_invoice_lines_upfront_kind() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.kind = 'custom' and exists (select 1 from owner_invoices i where i.id = new.owner_invoice_id and i.kind = 'upfront') then
    new.kind := app.owner_upfront_line_kind(new.kind, new.description);
  end if;
  return new;
end $$;
revoke all on function app.owner_invoice_lines_upfront_kind() from public, anon, authenticated;
grant execute on function app.owner_invoice_lines_upfront_kind() to service_role;
-- named to run before owner_invoice_lines_insurance_hst (0873), which then treats it as an insurance line
create trigger owner_invoice_lines_aa_upfront_kind before insert or update of kind, description on owner_invoice_lines
  for each row execute function app.owner_invoice_lines_upfront_kind();

do $$
declare
  r record;
  v_n_lines integer := 0;
  v_n_half integer := 0;
  v_n_new integer := 0;
  v_out jsonb;
begin
  -- ================================================================ 2. the live upfront invoices typed by hand
  perform set_config('app.owner_line_correction', 'on', true);
  for r in
    select l.id, l.kind, l.description, i.invoice_number, app.owner_upfront_line_kind(l.kind, l.description) as new_kind
      from owner_invoice_lines l join owner_invoices i on i.id = l.owner_invoice_id
     where i.kind = 'upfront' and i.status not in ('draft', 'void') and l.kind = 'custom'
       and app.owner_upfront_line_kind(l.kind, l.description) <> 'custom'
  loop
    update owner_invoice_lines set kind = r.new_kind where id = r.id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (null, 'req981_line_kind', 'owner_invoice_lines', r.id::text,
            jsonb_build_object('kind', r.kind), jsonb_build_object('kind', r.new_kind, 'invoice_number', r.invoice_number, 'migration', '6482'));
    v_n_lines := v_n_lines + 1;
  end loop;
  perform set_config('app.owner_line_correction', '', true);

  -- ================================================================ 4a. the prepaid months of every car with a live upfront
  for r in select distinct vehicle_id from owner_invoices where kind = 'upfront' and status not in ('draft', 'void') loop
    v_n_new := v_n_new + app.ensure_vehicle_prepaids(r.vehicle_id);
  end loop;

  -- ================================================================ 3. insurance paid ahead on a custom invoice
  for r in
    select p.id as prepaid_id, p.amount_cents, l.id as line_id, l.amount_cents as line_amount, i.invoice_number
      from owner_invoice_lines l
      join owner_invoices i on i.id = l.owner_invoice_id
      join vehicle_prepaids p on p.vehicle_id = i.vehicle_id and p.kind = 'first_month_insurance'
     where i.kind = 'custom' and i.status = 'paid' and l.kind = 'custom' and l.amount_cents > 0
       and l.description ilike 'insurance fee, half of %'
       and not exists (select 1 from audit_log a where a.action = 'req981_prepaid_ahead' and a.entity_id = l.id::text)
  loop
    update vehicle_prepaids set amount_cents = amount_cents + r.line_amount where id = r.prepaid_id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (null, 'req981_prepaid_ahead', 'owner_invoice_lines', r.line_id::text,
            jsonb_build_object('prepaid_amount_cents', r.amount_cents),
            jsonb_build_object('prepaid_amount_cents', r.amount_cents + r.line_amount, 'invoice_number', r.invoice_number, 'migration', '6482'));
    v_n_half := v_n_half + 1;
  end loop;

  -- ================================================================ 4b. the missed credits
  v_out := app.req981_apply_missed_first_month();
  raise notice '6482: % upfront lines relabelled, % prepaid rows made, % half months added, credits %', v_n_lines, v_n_new, v_n_half, v_out;
end $$;
