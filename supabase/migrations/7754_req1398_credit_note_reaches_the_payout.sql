-- 7754 (REQ-1398, owner Dec 25 2026: "Just remove the invoice for December for each thing"): a credit note on an invoice that was
-- already paid or deducted now gives the owner the money. Before, it was only a paper: owner_invoice_credit_note wrote a
-- negative invoice and emailed the owner, and no statement ever read it. An invoice that was deducted cannot be voided, so
-- there was no way to take one back.
--   1. owner_credits.credit_note_id     the credit note a credit comes from; one credit per note
--   2. trigger owner_credit_note_payout a credit note issued puts its amount on the owner's next statement; voided, it takes
--                                       it off again, and it is not voided once a statement paid it
--   3. app.owner_invoice_credit_note    all credit notes of one invoice together are never more than was paid or deducted
--   4. connector tool credit_owner_invoice (preview, then confirm), refused for an agent
-- The invoice itself stays: a month that was billed is not billed again. Credit notes issued before this are not touched.
-- SCHEMA_MARKER 7754. No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig); n integer := position(p_old in d);
begin
  if n = 0 then raise exception '7754: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute overlay(d placing p_new from n for length(p_old));
end $$;

-- ================================================================ 1. the link
alter table owner_credits add column credit_note_id uuid references owner_invoices(id);
comment on column owner_credits.credit_note_id is 'The credit note this credit pays out (REQ-1398, 7754)';
create unique index owner_credits_credit_note_once on owner_credits (credit_note_id) where credit_note_id is not null;

-- ================================================================ 2. issued: on the next statement; voided: off again
create function app.owner_credit_note_payout() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_vehicle uuid := new.vehicle_id;
  c owner_credits;
  r record;
begin
  if new.status = 'issued' and old.status = 'draft' and new.total_cents < 0 then
    -- a statement reads credits car by car
    if v_vehicle is null then
      select v.id into v_vehicle from vehicles v where v.owner_id = new.owner_id
       order by (v.retired_at is null) desc, v.enrollment_date nulls last, v.created_seq limit 1;
    end if;
    if v_vehicle is null then raise exception 'This owner has no car to put the credit on' using errcode = '23514'; end if;
    insert into owner_credits (owner_id, vehicle_id, kind, description, amount_cents, incurred_on, created_by, credit_note_id)
    values (new.owner_id, v_vehicle, 'correction',
            left(format('Credit note %s for invoice %s: %s', new.invoice_number,
                        (select x.invoice_number from owner_invoices x where x.id = new.credit_for_invoice_id), new.notes), 300),
            -new.total_cents, app.today(), new.issued_by, new.id);
  elsif new.status = 'void' and old.status <> 'void' then
    select * into c from owner_credits where credit_note_id = new.id for update;
    if c.status = 'credited' then
      raise exception 'Credit note % was already paid out on a statement', new.invoice_number using errcode = '23514';
    end if;
    update owner_credits set status = 'waived' where id = c.id;
    for r in select distinct s.owner_id, s.statement_month from owner_statements s join owner_statement_lines l on l.owner_statement_id = s.id
              where l.owner_credit_id = c.id and s.status = 'draft' loop
      perform app.build_owner_statement(r.owner_id, r.statement_month, new.voided_by);
    end loop;
  end if;
  return null;
end $$;
revoke all on function app.owner_credit_note_payout() from public, anon, authenticated;
create trigger owner_credit_note_payout after update of status on owner_invoices
  for each row when (new.kind = 'credit_note' and new.status is distinct from old.status) execute function app.owner_credit_note_payout();

-- ================================================================ 3. never more than was paid
select pg_temp.patch_fn('app.owner_invoice_credit_note(uuid, jsonb)'::regprocedure,
  '  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)',
  $b$  if (select -sum(x.total_cents) from owner_invoices x where x.credit_for_invoice_id = i.id and x.status <> 'void') > i.paid_cents + i.deducted_cents then
    raise exception 'All credits on invoice % together cannot be more than was paid on it (%)', i.invoice_number, app.fmt_money(i.paid_cents + i.deducted_cents) using errcode = '23514';
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)$b$);

-- ================================================================ 4. the connector
select pg_temp.patch_fn('app.api_action(text)'::regprocedure, E'case p_tool\n',
  E'case p_tool\n' || $b$    when 'credit_owner_invoice' then '{"call":"ops_do","name":"owner_invoice_credit_note","target":"invoice"}'::jsonb
$b$);
select pg_temp.patch_fn('app.agent_guard_pre7313(text, text, boolean)'::regprocedure, '''void_owner_invoice'',', '''void_owner_invoice'', ''credit_owner_invoice'',');
