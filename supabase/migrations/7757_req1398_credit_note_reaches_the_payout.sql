-- 7757 (REQ-1398, owner Dec 25 2026: "Just remove the invoice for December for each thing"): a credit note on an invoice that was
-- already paid or deducted now gives the owner the money. Before, it was only a paper: owner_invoice_credit_note wrote a
-- negative invoice and emailed the owner, and no statement ever read it. An invoice that was deducted cannot be voided, so
-- there was no way to take one back.
--   1. owner_credits.credit_note_id     the credit note a credit comes from; one credit per note
--   2. trigger owner_credit_note_payout a credit note issued puts its amount on the owner's next statement; voided, it takes
--                                       it off again, and it is not voided once a statement paid it
--                                       An owner who gets no more statements: an Admin To do to pay it by hand instead
--   3. app.owner_invoice_credit_note    all credit notes of one invoice together are never more than was paid or deducted,
--                                       less a prepaid month it still holds; an invoice with a live note is not voided
--   5. app.build_owner_statement_0025   the credit already carries the HST that was billed: no HST is added on top
--   4. connector tool credit_owner_invoice (preview, then confirm), refused for an agent
-- The invoice itself stays: a month that was billed is not billed again. Credit notes issued before this are not touched.
-- SCHEMA_MARKER 7757. No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig); n integer := position(p_old in d);
begin
  if n = 0 then raise exception '7757: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute overlay(d placing p_new from n for length(p_old));
end $$;

-- ================================================================ 1. the link
alter table owner_credits add column credit_note_id uuid references owner_invoices(id);
comment on column owner_credits.credit_note_id is 'The credit note this credit pays out (REQ-1398, 7757)';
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
    -- the owners a monthly run builds a statement for (app.job_statements_cutoff); one who has left may already have the last one
    if v_vehicle is null or not exists (
         select 1 from owners o where o.id = new.owner_id and o.status in ('lead', 'active', 'in_default')
            and exists (select 1 from vehicles v where v.owner_id = o.id and v.enrollment_date is not null)) then
      perform app.raise_task(p_type => 'owner_credit_by_hand', p_queue => 'admin', p_owner => new.owner_id,
        p_title => format('Pay credit note %s by hand: %s', new.invoice_number, app.fmt_money(-new.total_cents)),
        p_detail => 'This owner gets no more monthly statements, so no payout will carry the credit. Send it, then finish this To do.',
        p_related_table => 'owner_invoices', p_related_id => new.id, p_dedupe => 'owner_credit_by_hand:' || new.id);
      return null;
    end if;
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
    if exists (select 1 from tasks where dedupe_key = 'owner_credit_by_hand:' || new.id and status = 'done') then
      raise exception 'Credit note % was already paid by hand', new.invoice_number using errcode = '23514';
    end if;
    update tasks set status = 'cancelled', completed_at = now(), completion_note = 'The credit note was voided' where dedupe_key = 'owner_credit_by_hand:' || new.id and status not in ('done', 'cancelled');
    if c.id is null then return null; end if;
    update owner_credits set status = 'waived' where id = c.id;
    for r in select s.owner_id, s.statement_month from owner_statements s
              where s.status = 'draft' and exists (select 1 from owner_statement_lines l where l.owner_statement_id = s.id and l.owner_credit_id = c.id)
              for update loop
      perform app.build_owner_statement(r.owner_id, r.statement_month, new.voided_by);
    end loop;
    -- held for approval, or approved a moment ago: the line stays, so the note does too
    if exists (select 1 from owner_statement_lines l join owner_statements s on s.id = l.owner_statement_id where l.owner_credit_id = c.id and s.status <> 'void') then
      raise exception 'Credit note % is on a statement that is held or approved. Rebuild that statement first.', new.invoice_number using errcode = '23514';
    end if;
  end if;
  return null;
end $$;
revoke all on function app.owner_credit_note_payout() from public, anon, authenticated;
grant execute on function app.owner_credit_note_payout() to service_role;
create trigger owner_credit_note_payout after update of status on owner_invoices
  for each row when (new.kind = 'credit_note' and new.status is distinct from old.status) execute function app.owner_credit_note_payout();

-- ================================================================ 3. never more than was paid
select pg_temp.patch_fn('app.owner_invoice_credit_note(uuid, jsonb)'::regprocedure,
  '  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)',
  $b$  if (select -sum(x.total_cents) from owner_invoices x where x.credit_for_invoice_id = i.id and x.status <> 'void') 
     > i.paid_cents + i.deducted_cents - coalesce((select sum(v.amount_cents - v.applied_cents) from vehicle_prepaids v where v.source_invoice_id = i.id), 0) then
    raise exception 'All credits on invoice % together cannot be more than was paid on it, less any prepaid month it still holds', i.invoice_number using errcode = '23514';
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)$b$);

select pg_temp.patch_fn('app.owner_invoice_void(uuid, jsonb)'::regprocedure, '  v_old := i.status;',
  $b$  if exists (select 1 from owner_invoices x where x.credit_for_invoice_id = i.id and x.status <> 'void') then
    raise exception 'Invoice % has a credit note. Void the credit note first.', i.invoice_number using errcode = '23514';
  end if;
  v_old := i.status;$b$);

-- ================================================================ 4. the connector
select pg_temp.patch_fn('app.api_action(text)'::regprocedure, E'case p_tool\n',
  E'case p_tool\n' || $b$    when 'credit_owner_invoice' then '{"call":"ops_do","name":"owner_invoice_credit_note","target":"invoice"}'::jsonb
$b$);
select pg_temp.patch_fn('app.agent_guard_pre7313(text, text, boolean)'::regprocedure, '''void_owner_invoice'',', '''void_owner_invoice'', ''credit_owner_invoice'',');

-- ================================================================ 5. no HST on top of a credit that already carries it
select pg_temp.patch_fn('app.build_owner_statement_0025(uuid, date, uuid)'::regprocedure, $o$  if o.hst_number is not null and btrim(o.hst_number) <> '' and v_net_all + v_credits_all > 0 then
    v_hst := public.calc_hst(v_net_all + v_credits_all, $o$,
  $n$  v_hst_base := v_net_all + v_credits_all - coalesce((select sum(l.amount_cents) from owner_statement_lines l join owner_credits c on c.id = l.owner_credit_id
                                                      where l.owner_statement_id = v_id and c.credit_note_id is not null), 0);
  if o.hst_number is not null and btrim(o.hst_number) <> '' and v_hst_base > 0 then
    v_hst := public.calc_hst(v_hst_base, $n$);
select pg_temp.patch_fn('app.build_owner_statement_0025(uuid, date, uuid)'::regprocedure, E'v_credits_all bigint := 0;', E'v_credits_all bigint := 0; v_hst_base bigint;');

-- ================================================================ 6. why the To do needs an Admin (REQ-1377)
insert into task_rules (task_type, queue, title, auto_close, auto_close_note, admin_only)
values ('owner_credit_by_hand', 'admin', 'Pay an owner credit by hand', 'person', 'An Admin decides: money goes out', 'money goes out');
