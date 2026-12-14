-- 7110 (REQ-114): sales staff enter insurance replacements.
-- The owner's rule (REQ-114): "the sales portal must let sales staff enter rentals and offers". Sales already add a rental
-- and send an offer (0129); Insurance replacements (5120) were for an Admin, Finance and customer service only, so a
-- salesperson could not enter a rental an insurer pays for. Sales now add, change and extend insurance replacements and
-- work their drafts. The insurer's money is not theirs, to read or to write: the invoice (its edits, versions, PDF facts),
-- what an insurer approved or paid, the cheque and the authorized vs billed report stay with an Admin, Finance and customer
-- service as before (sending, approvals and payments: Finance or an Admin, app.insurer_assert p_money). A salesperson's read
-- of a rental or the list carries no invoice, no payments and no amounts (may_invoices false). Field staff stay out.
-- No applied migration is edited: the gate helpers are replaced with the same signatures; the readers, the invoice save and
-- the report are wrapped (_pre7110).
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

-- who works insurer invoices and their money (the 5120 group)
create function app.insurer_invoices_may(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(app.user_is_admin(p_user), false) or coalesce(app.user_va_has(p_user, 'finance'), false) or coalesce(app.user_va_has(p_user, 'cs'), false)
$$;
comment on function app.insurer_invoices_may(uuid) is 'Who reads and edits insurer invoices, approvals and payments (5120, 7110): an Admin, Finance or customer service; sending and money also need app.user_runs_finance.';

create or replace function app.insurer_rentals_may(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.insurer_invoices_may(p_user) or coalesce(app.user_va_has(p_user, 'sales'), false)
$$;
comment on function app.insurer_rentals_may(uuid) is 'Who works Insurance replacements (5120, 7110): an Admin, Finance, customer service or sales. Invoices need app.insurer_invoices_may, money app.user_runs_finance.';

create or replace function app.insurer_assert(p_user uuid, p_money boolean default false) returns void
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not app.insurer_rentals_may(p_user) then raise exception 'Insurance replacements are for Admins, Finance and customer service, and sales' using errcode = '42501'; end if;
  if p_money and not app.user_runs_finance(p_user) then raise exception 'Finance or an Admin sends invoices and records what an insurer approves and pays' using errcode = '42501'; end if;
end $$;

create function app.insurer_invoices_assert(p_user uuid) returns void
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not app.insurer_invoices_may(p_user) then raise exception 'Insurer invoices are for Admins, Finance and customer service' using errcode = '42501'; end if;
end $$;

-- the list: a salesperson sees the rentals, not the money
alter function app.insurer_rentals_json(uuid, jsonb) rename to insurer_rentals_json_pre7110;
create function app.insurer_rentals_json(p_user uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare x jsonb := app.insurer_rentals_json_pre7110(p_user, p);
begin
  if app.insurer_invoices_may(p_user) then return x || jsonb_build_object('may_invoices', true); end if;
  return (x - 'outstanding_cents' - 'over_30' - 'over_60') || jsonb_build_object('may_invoices', false, 'outstanding_cents', 0, 'over_30', 0, 'over_60', 0,
    'rows', (select coalesce(jsonb_agg(e.value - 'invoice_id' - 'invoice_number' - 'invoice_status' - 'versions' - 'edited' - 'billed_cents' - 'approved_cents'
                                       - 'paid_cents' - 'balance_cents' - 'written_off_cents' - 'sent_at' - 'aging_days' order by e.ordinality), '[]'::jsonb)
               from jsonb_array_elements(x -> 'rows') with ordinality e));
end $$;
select pg_temp.copy_grants('app.insurer_rentals_json(uuid, jsonb)'::regprocedure, 'app.insurer_rentals_json_pre7110(uuid, jsonb)'::regprocedure);

-- one rental: a salesperson sees the claim, the car and the dates, not the invoice, its versions, payments or rates
alter function app.insurer_rental_json(uuid, jsonb) rename to insurer_rental_json_pre7110;
create function app.insurer_rental_json(p_user uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare x jsonb := app.insurer_rental_json_pre7110(p_user, p);
begin
  if app.insurer_invoices_may(p_user) then return x || jsonb_build_object('may_invoices', true); end if;
  return (x - 'rates' - 'cheque' - 'from_booking') || jsonb_build_object('may_invoices', false, 'invoice', null, 'versions', '[]'::jsonb, 'payments', '[]'::jsonb);
end $$;
select pg_temp.copy_grants('app.insurer_rental_json(uuid, jsonb)'::regprocedure, 'app.insurer_rental_json_pre7110(uuid, jsonb)'::regprocedure);

alter function app.insurer_invoice_save(uuid, jsonb) rename to insurer_invoice_save_pre7110;
create function app.insurer_invoice_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.insurer_invoices_assert(p_by);
  return app.insurer_invoice_save_pre7110(p_by, p);
end $$;
select pg_temp.copy_grants('app.insurer_invoice_save(uuid, jsonb)'::regprocedure, 'app.insurer_invoice_save_pre7110(uuid, jsonb)'::regprocedure);

alter function app.insurer_rate_report(uuid, jsonb) rename to insurer_rate_report_pre7110;
create function app.insurer_rate_report(p_user uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.insurer_invoices_assert(p_user);
  return app.insurer_rate_report_pre7110(p_user, p);
end $$;
select pg_temp.copy_grants('app.insurer_rate_report(uuid, jsonb)'::regprocedure, 'app.insurer_rate_report_pre7110(uuid, jsonb)'::regprocedure);

revoke all on function app.insurer_rentals_may(uuid), app.insurer_invoices_may(uuid), app.insurer_assert(uuid, boolean), app.insurer_invoices_assert(uuid),
  app.insurer_rentals_json_pre7110(uuid, jsonb), app.insurer_rental_json_pre7110(uuid, jsonb), app.insurer_invoice_save_pre7110(uuid, jsonb),
  app.insurer_rate_report_pre7110(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.insurer_rentals_may(uuid), app.insurer_invoices_may(uuid), app.insurer_assert(uuid, boolean), app.insurer_invoices_assert(uuid),
  app.insurer_rentals_json_pre7110(uuid, jsonb), app.insurer_rental_json_pre7110(uuid, jsonb), app.insurer_invoice_save_pre7110(uuid, jsonb),
  app.insurer_rate_report_pre7110(uuid, jsonb) to service_role;
