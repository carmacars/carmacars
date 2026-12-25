-- 7369 (REQ-1260, REQ-1263; Abbas Dec 21 2026 21:22 UTC: "No the 2.5 is up front to cover first 1 and last 1.5. Each month,
-- he owes a full month. Don't make me repeat that every month"; 21:46 UTC: "I need you to send the actual numbers yourself
-- from the website").
-- The live payout page (7357) showed, after 7361:
--  a. October insurance bills of [person 4]'s, [person 71]'s and [person 5]'s cars at the full month less a day's credit: the prepaid
--     first month's applied_cents still counted credits on November invoices voided since, so 7355's function found
--     almost nothing left of it. Now what the prepaid paid is read from the credit lines of live invoices.
--  b. [person 4]'s 2.5 months up front was split 1.5 first and 1 last; it is 1 first and 1.5 last.
--  c. ST-1021 and ST-1022 were not reissued by 7361: each held an invoice another statement had taken part of, and the
--     status flow had no deducted to partially_deducted. That change is allowed now, the two are reissued, and any
--     refusal is written to audit_log (action req1260_repair_skip).
--  d. The held Dec 10 drafts are rebuilt on the corrected invoices and held again for the Admin's approval.
--  e. A reissue no longer brings an unpaid earlier payout forward twice ([person 4], [person 71] and [person 5] had October twice).
-- SCHEMA_MARKER 7369. No applied migration is edited.

create or replace function app.owner_invoice_first_month(p_invoice uuid) returns bigint
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  i owner_invoices;
  p vehicle_prepaids;
  q vehicle_prepaids;
  t vehicle_fee_history;
  ins owner_invoice_lines;
  v_batch date;
  v_end date;
  v_fee bigint;
  v_here bigint;
  v_want bigint := 0;
  v_open bigint;
  v_else bigint;
begin
  select * into i from owner_invoices where id = p_invoice for update;
  if i.id is null or i.kind <> 'monthly' or i.status in ('void', 'paid', 'processing', 'retry_processing') then return null; end if;
  v_batch := app.insurance_batch_month(i.vehicle_id);
  if v_batch is null then return null; end if;
  v_end := app.vehicle_fee_end(i.vehicle_id);
  select * into p from vehicle_prepaids where vehicle_id = i.vehicle_id and kind = 'first_month_insurance';
  -- the batch month and every month after it, before the exit month: the full Insurance Fee from the 15th, never by the day
  -- (a month with flat monthly payment days keeps the base run's day count: those days carry no fee)
  if i.period_month >= v_batch and (v_end is null or i.period_month < date_trunc('month', v_end)::date)
     and app.flat_days(i.vehicle_id, i.period_month, (i.period_month + interval '1 month - 1 day')::date) = 0 then
    t := app.vehicle_terms(i.vehicle_id, greatest(i.period_month + 14, (select enrollment_date from vehicles where id = i.vehicle_id)));
    if t.id is not null then
      update owner_invoice_lines
         set amount_cents = t.insurance_fee_cents, hst_cents = case when hst_applies and amount_cents <> 0 then round(hst_cents::numeric * t.insurance_fee_cents / amount_cents)::bigint else 0 end,
             description = format('Insurance Fee, %s (a full month from the 15th)', to_char(i.period_month, 'FMMonth YYYY'))
       where owner_invoice_id = i.id and kind = 'insurance_fee' and amount_cents <> t.insurance_fee_cents;
      if i.period_month > v_batch then
        update owner_invoices set days_billed = days_in_month where id = i.id and days_billed is distinct from days_in_month;
      end if;
    end if;
  end if;
  select * into ins from owner_invoice_lines where owner_invoice_id = i.id and kind = 'insurance_fee' order by amount_cents desc limit 1;
  select coalesce(sum(amount_cents), 0) into v_fee from owner_invoice_lines where owner_invoice_id = i.id and kind = 'insurance_fee';
  v_here := (select coalesce(-sum(l.amount_cents), 0) from owner_invoice_lines l
              where l.owner_invoice_id = i.id and l.kind = 'prepaid_credit' and l.vehicle_prepaid_id = p.id);
  -- the batch month: the prepaid first month pays it, up to what is left of it
  -- what the prepaid first month already paid, read from the credit lines of live invoices (7369: the stored counter
  -- still counted credits on invoices voided since, so the first month got only a day's credit)
  v_else := coalesce((select -sum(l.amount_cents) from owner_invoice_lines l join owner_invoices x on x.id = l.owner_invoice_id
                       where l.vehicle_prepaid_id = p.id and l.kind = 'prepaid_credit' and x.status <> 'void' and x.id <> i.id), 0);
  if i.period_month <= v_batch and p.id is not null then
    v_want := greatest(least(v_fee, p.amount_cents - p.refunded_cents - v_else), 0);
  end if;
  if v_here <> v_want
     or exists (select 1 from owner_invoice_lines l where l.owner_invoice_id = i.id and l.kind = 'prepaid_credit'
                  and l.vehicle_prepaid_id is null and l.description like 'First month:%') then
    -- a later month gives back the credit it took (the batch month sets the counter from live credits below)
    update vehicle_prepaids set applied_cents = greatest(applied_cents - v_here, 0) where id = p.id and i.period_month > v_batch;
    delete from owner_invoice_lines l where l.owner_invoice_id = i.id and l.kind = 'prepaid_credit' and l.vehicle_prepaid_id = p.id;
    if v_want > 0 then
      insert into owner_invoice_lines (owner_invoice_id, kind, description, amount_cents, hst_applies, hst_cents, vehicle_prepaid_id)
      values (i.id, 'prepaid_credit', format('Prepaid first month''s Insurance Fee applied (the batch of %s)', to_char(v_batch + 14, 'FMMonth FMDD')),
              -v_want, coalesce(ins.hst_applies, false),
              case when coalesce(ins.hst_applies, false) and ins.amount_cents <> 0 then -round(ins.hst_cents::numeric * v_want / ins.amount_cents)::bigint else 0 end, p.id);
    end if;
  end if;
  if i.period_month <= v_batch and p.id is not null then
    update vehicle_prepaids set applied_cents = least(amount_cents - refunded_cents, v_else + v_want) where id = p.id;
  end if;
  -- a batch month before the start month has no invoice of its own: the prepaid first month is spent on it all the same
  -- (after this invoice's own first-month credit is taken off, so the base run's day count never hides it)
  if i.period_month > v_batch and p.id is not null
     and v_else + v_want = 0
     and not exists (select 1 from owner_invoices x where x.vehicle_id = i.vehicle_id and x.kind = 'monthly' and x.period_month = v_batch and x.status <> 'void') then
    update vehicle_prepaids set applied_cents = least(amount_cents - refunded_cents, coalesce(t.insurance_fee_cents, amount_cents)) where id = p.id;
  end if;
  -- the exit month: only the prepaid last month pays it (never what is left of the first month)
  if v_end is not null and i.period_month = date_trunc('month', v_end)::date then
    select * into q from vehicle_prepaids where vehicle_id = i.vehicle_id and kind = 'last_month_insurance';
    v_open := v_fee + (select coalesce(sum(amount_cents), 0) from owner_invoice_lines where owner_invoice_id = i.id and kind = 'prepaid_credit');
    v_else := q.amount_cents - q.refunded_cents - coalesce((select -sum(l.amount_cents) from owner_invoice_lines l join owner_invoices x on x.id = l.owner_invoice_id
                where l.vehicle_prepaid_id = q.id and l.kind = 'prepaid_credit' and x.status <> 'void'), 0);
    if q.id is not null and v_open > 0 and v_else > 0
       and not exists (select 1 from owner_invoice_lines l where l.owner_invoice_id = i.id and l.vehicle_prepaid_id = q.id) then
      insert into owner_invoice_lines (owner_invoice_id, kind, description, amount_cents, hst_applies, hst_cents, vehicle_prepaid_id)
      values (i.id, 'prepaid_credit', 'Prepaid last month''s Insurance Fee applied', -least(v_open, v_else), coalesce(ins.hst_applies, false),
              case when coalesce(ins.hst_applies, false) and ins.amount_cents <> 0 then -round(ins.hst_cents::numeric * least(v_open, v_else) / ins.amount_cents)::bigint else 0 end, q.id);
      update vehicle_prepaids set applied_cents = least(amount_cents - refunded_cents, q.amount_cents - q.refunded_cents - v_else + least(v_open, v_else)) where id = q.id;
      update vehicle_prepaids set refund_due_since = v_end where id = q.id and remaining_cents > 0;
    end if;
  end if;
  return v_want;
end $$;
revoke all on function app.owner_invoice_first_month(uuid) from public, anon, authenticated;
grant execute on function app.owner_invoice_first_month(uuid) to service_role;


-- ================================================================ a reissue that leaves part of an earlier deduction
-- ST-1021 and ST-1022 each took part of an invoice another statement had already taken part of: the reissue gives back
-- its own part, which leaves the invoice partly deducted, a change the status flow (0011, 0021) did not allow, so the
-- reissue failed.
insert into status_transitions (entity, from_status, to_status, note)
select 'owner_invoice', 'deducted', 'partially_deducted', 'the statement that took part of it was reissued'
 where not exists (select 1 from status_transitions x where x.entity = 'owner_invoice' and x.from_status = 'deducted' and x.to_status = 'partially_deducted');

-- ================================================================ a reissue never brings an unpaid payout forward twice
-- reissue_owner_statement (0021) puts the voided statement's balance_brought_forward_cents back on the owner as the
-- balance carried. Since 6483 that figure also holds the unpaid earlier payouts it brought forward, so the rebuilt draft
-- showed them twice: once as "Balance brought forward" (the owner's carried balance) and once as "Unpaid payout from
-- ST-xxxx, brought forward" (6483). Live Dec 22: [person 4] ST-1035, [person 71] ST-1034 and [person 5] ST-1036 each counted October twice.
-- Now only the carried balance goes back. Patched on the live definition, so later patches are kept.
do $$
declare
  v_def text := pg_get_functiondef('app.reissue_owner_statement(uuid, uuid, text)'::regprocedure);
  v_old text := 'update owners set balance_carried_forward_cents = st.balance_brought_forward_cents where id = st.owner_id;';
  v_new text := 'update owners set balance_carried_forward_cents = st.balance_brought_forward_cents
    - coalesce((select sum(bl.amount_cents) from owner_statement_lines bl where bl.owner_statement_id = st.id and bl.brought_forward_statement_id is not null), 0)
   where id = st.owner_id;';
begin
  if position(v_old in v_def) = 0 then
    raise exception '7369: reissue_owner_statement no longer has the line this patch replaces';
  end if;
  execute replace(v_def, v_old, v_new);
end $$;

-- ================================================================ the one-time repair
do $$
declare
  v_admin uuid := app.system_admin();
  r record;
  v_new uuid;
begin
  if v_admin is null or not exists (select 1 from owner_statements where statement_number in ('ST-1021', 'ST-1022', 'ST-1034', 'ST-1035')) then
    raise notice '7369: nothing to repair here';
    return;
  end if;
  -- b. 1.5 months first and 1 last becomes 1 first and 1.5 last (nothing refunded on either); the pairs are read once
  for r in select f.id as first_id, l.id as last_id, f.amount_cents as big, f.hst_cents as big_hst, l.amount_cents as small, l.hst_cents as small_hst
             from vehicle_prepaids f join vehicle_prepaids l on l.vehicle_id = f.vehicle_id and l.kind = 'last_month_insurance'
            where f.kind = 'first_month_insurance' and f.refunded_cents = 0 and l.refunded_cents = 0 and l.applied_cents = 0
              and f.amount_cents * 2 = l.amount_cents * 3 loop
    update vehicle_prepaids set amount_cents = r.small, hst_cents = r.small_hst, applied_cents = least(applied_cents, r.small) where id = r.first_id;
    update vehicle_prepaids set amount_cents = r.big, hst_cents = r.big_hst where id = r.last_id;
  end loop;
  -- a. every open monthly bill of the period, the latest month first: a later month's stray first-month credit ([person 4]'s
  --    December bills held what 1.5 months left after October) is taken off before the first month is credited in full
  perform set_config('app.owner_line_correction', 'on', true);
  for r in select i.id, i.invoice_number from owner_invoices i join vehicles v on v.id = i.vehicle_id
            where i.kind = 'monthly' and i.status not in ('void', 'paid', 'processing', 'retry_processing')
              and i.period_month between date '2026-09-01' and date '2026-12-01' and not v.is_shareholder_owned
            order by i.vehicle_id, i.period_month desc loop
    begin
      perform app.owner_invoice_first_month(r.id);
    exception when others then
      insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
      values (v_admin, 'req1260_repair_skip', 'owner_invoices', r.id::text, jsonb_build_object('invoice', r.invoice_number, 'error', sqlerrm));
    end;
  end loop;
  perform set_config('app.owner_line_correction', '', true);
  -- e. a positive balance carried on an owner only comes from the reissue fault above (a build carries least(total, 0)):
  --    the unpaid payout it repeats is brought forward by its own line already
  for r in select id, balance_carried_forward_cents from owners where balance_carried_forward_cents > 0 loop
    update owners set balance_carried_forward_cents = 0 where id = r.id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (v_admin, 'req1260_double_carry_cleared', 'owners', r.id::text,
            jsonb_build_object('balance_carried_forward_cents', r.balance_carried_forward_cents), jsonb_build_object('balance_carried_forward_cents', 0));
  end loop;
  -- c. the two statements 7361 left
  for r in select st.id, st.statement_number from owner_statements st
            where st.statement_number in ('ST-1021', 'ST-1022') and st.status = 'approved'
              and not exists (select 1 from payouts p where p.owner_statement_id = st.id and p.status in ('sent', 'paid')) loop
    begin
      v_new := app.reissue_owner_statement(r.id, v_admin, 'REQ-1260: insurance a full month after the first month; open invoices up to Dec 21 taken off (Abbas Dec 21)');
      update owner_statements set held_at = now() where id = v_new;
    exception when others then
      insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
      values (v_admin, 'req1260_repair_skip', 'owner_statements', r.id::text, jsonb_build_object('statement', r.statement_number, 'error', sqlerrm));
    end;
  end loop;
  -- d. every held draft of the Dec 10 run, rebuilt on the corrected bills (the Dec 12 to 21 bills taken off too) and held again
  for r in select st.id, st.owner_id, st.statement_number from owner_statements st
            where st.status = 'draft' and st.held_at is not null and st.statement_month = date '2026-11-01' loop
    begin
      update owner_statements set held_at = null where id = r.id;
      v_new := app.build_owner_statement(r.owner_id, date '2026-11-01', v_admin);
      delete from owner_statement_lines where owner_statement_id = v_new and line_type = 'invoice_owing';
      update owner_statements set payout_date = date '2026-12-21' where id = v_new;
      perform app.owner_statement_take_owed(v_new);
      update owner_statements set payout_date = date '2026-12-10', held_at = now() where id = v_new;
    exception when others then
      update owner_statements set held_at = now() where id = r.id;
      insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
      values (v_admin, 'req1260_repair_skip', 'owner_statements', r.id::text, jsonb_build_object('statement', r.statement_number, 'error', sqlerrm));
    end;
  end loop;
end $$;
