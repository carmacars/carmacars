-- 7454 (REQ-1301): an owner who picked "Take them off my payout" gets the rest of a partly paid invoice taken off too.
-- Cause: 6484 moves only an invoice with nothing paid or deducted to the payout, so one the owner paid part of stayed open
-- for ever, while the Money page counted it in the amount that comes off the next payout. Only the balance is taken (the
-- statement builder reads balance_cents), and only when the owner or an Admin pressed the choice: the default is left as it was.
-- An invoice being debited (status processing), on a bank debit set for later, or already on the statement is left alone,
-- as before. SCHEMA_MARKER 7454. No applied migration is edited.
create or replace function app.owner_uncollected_to_payout(p_owner uuid, p_payout_on date) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  o record;
  r record;
  n integer;
begin
  select payout_invoice_choice c, payout_invoice_choice_at at, fees_paid_from into o from owners where id = p_owner;
  if o.c = 'pay_first' then return 0; end if;
  n := app.owner_uncollected_to_payout_pre6613(p_owner, p_payout_on);
  if o.at is null or o.fees_paid_from = 'statement' then return n; end if;
  for r in select i.id, i.invoice_number, i.collect_by, i.deduct_from_payout_on from owner_invoices i
            where i.owner_id = p_owner and i.status = 'issued' and i.kind in ('monthly', 'upfront', 'custom', 'tracker_install')
              and coalesce(i.paid_cents, 0) + coalesce(i.deducted_cents, 0) > 0 and i.balance_cents > 0
              and least(i.issued_at::date, i.billing_date) <= p_payout_on
              and (i.billing_date <= p_payout_on or i.debit_on is null)
              and i.collect_by is distinct from 'payout' and not coalesce(i.from_statement, false)
  loop
    update owner_invoices set collect_by = 'payout', debit_on = null, retry_on = null where id = r.id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (null, 'owner_invoice_uncollected_to_payout', 'owner_invoices', r.id::text,
            jsonb_build_object('collect_by', r.collect_by, 'deduct_from_payout_on', r.deduct_from_payout_on),
            jsonb_build_object('collect_by', 'payout', 'invoice_number', r.invoice_number, 'payout_on', p_payout_on, 'partly_paid', true));
    n := n + 1;
  end loop;
  return n;
end $$;
