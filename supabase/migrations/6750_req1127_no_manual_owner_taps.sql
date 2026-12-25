-- 6750 (REQ-1127, owner Dec 13 2026 01:17 UTC): "These shouldn't be manual taps for any owner, ever." (statement approval
-- and bank verification). [person 4]'s November statement was held because his Sonata, still onboarding with its Schedule A
-- not made, had no fee terms. app.owner_statement_problems now flags a car without fee terms only once its Vehicle Schedule
-- is signed; a car whose terms are not in force yet never holds the statement (its fees start once the owner signs).
-- Bank details need no check since 6627 (every owner, on save, with a backfill). The next statements finalize run (every
-- 10 minutes) approves the held drafts by itself. SCHEMA_MARKER 6750. No applied migration is edited.
set local check_function_bodies = off;

create or replace function app.owner_statement_problems(p_statement uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  st owner_statements;
  v_out jsonb := '[]'::jsonb;
  r record;
  v_earned bigint;
begin
  select * into st from owner_statements where id = p_statement;
  if st.id is null or st.status = 'void' then return v_out; end if;

  -- a car whose Vehicle Schedule is signed but that has no fee terms (nothing would be billed). A car whose terms are not
  -- in force yet (Schedule A not signed, or waiting on an Admin) never holds the statement: its fees start once the owner
  -- signs (6750, owner Dec 13 2026: "These shouldn't be manual taps for any owner, ever.")
  for r in select v.id, coalesce(v.fleet_number::text, '') || ' ' || coalesce(v.year::text, '') || ' ' || coalesce(v.make, '') || ' ' || coalesce(v.model, '') as car
             from vehicles v
            where v.owner_id = st.owner_id and v.enrollment_date is not null and v.enrollment_date <= st.period_ends_on
              and v.partner_id is null and not app.fleet_car(v.id)
              and exists (select 1 from vehicle_schedules s where s.vehicle_id = v.id and s.signed_at is not null and s.superseded_by is null and s.withdrawn_at is null)
              and not exists (select 1 from vehicle_fee_history h where h.vehicle_id = v.id) loop
    v_out := v_out || jsonb_build_array(jsonb_build_object('code', 'no_fee_terms', 'label', 'No fee terms on ' || btrim(r.car)));
  end loop;

  -- a rental of the owner's car that ended in the period, counts for the owner, and is on no statement
  for r in select b.booking_number from bookings b join vehicles v on v.id = b.vehicle_id
            where v.owner_id = st.owner_id and b.status in ('returned', 'closed')
              and (b.return_at at time zone 'America/Toronto')::date between st.period_starts_on and st.period_ends_on
              and app.booking_counts_for_owner_id(b.id) and not coalesce(b.is_placeholder, false)
              and not exists (select 1 from owner_statement_lines l join owner_statements s on s.id = l.owner_statement_id
                               where l.booking_id = b.id and s.status <> 'void') loop
    v_out := v_out || jsonb_build_array(jsonb_build_object('code', 'missing_rental', 'label', r.booking_number || ' ended in the period and is on no statement'));
  end loop;

  -- an unpaid earlier payout not brought forward here
  for r in select u.statement_number from app.owner_unpaid_statements(st.owner_id, st.statement_month) u
            where not exists (select 1 from owner_statement_lines l where l.owner_statement_id = st.id and l.brought_forward_statement_id = u.statement_id) loop
    v_out := v_out || jsonb_build_array(jsonb_build_object('code', 'not_brought_forward', 'label', 'Unpaid ' || r.statement_number || ' is not brought forward'));
  end loop;

  -- a deduction of an invoice that is void
  for r in select distinct i.invoice_number from owner_statement_lines l join owner_invoices i on i.id = l.owner_invoice_id
            where l.owner_statement_id = st.id and i.status = 'void' loop
    v_out := v_out || jsonb_build_array(jsonb_build_object('code', 'void_invoice', 'label', 'Takes off void invoice ' || r.invoice_number));
  end loop;

  -- never pay more than the statement earned: the owner's share, credits, referral shares and payouts brought forward
  select coalesce(sum(amount_cents) filter (where amount_cents > 0), 0) into v_earned from owner_statement_lines where owner_statement_id = st.id;
  if st.payout_cents > v_earned then
    v_out := v_out || jsonb_build_array(jsonb_build_object('code', 'overpay', 'label', format('Payout %s is above what the statement earned (%s)', app.fmt_money(st.payout_cents), app.fmt_money(v_earned))));
  end if;

  -- an invoice the statement should collect (or list as still owed) that is on neither (REQ-1054); pay-first owners keep theirs
  if st.status = 'draft' and coalesce(to_jsonb(st) ->> 'invoice_choice', 'deduct') <> 'pay_first' then
    for r in select i.invoice_number from owner_invoices i
              where i.owner_id = st.owner_id and i.status in ('issued', 'failed', 'in_arrears', 'partially_deducted') and i.balance_cents > 0
                and (i.collect_by = 'payout' or i.from_statement or i.status in ('in_arrears', 'partially_deducted'))
                and (i.deduct_from_payout_on is null or i.deduct_from_payout_on <= st.payout_date)
                and least(coalesce(i.issued_at::date, i.billing_date), i.billing_date) <= st.payout_date
                and not exists (select 1 from owner_statement_lines l where l.owner_statement_id = st.id and l.owner_invoice_id = i.id)
                and not exists (select 1 from owner_statement_lines l join owner_statements s on s.id = l.owner_statement_id
                                 where l.owner_invoice_id = i.id and s.status = 'approved' and l.line_type in ('fees_deducted', 'arrears_moved')) loop
      v_out := v_out || jsonb_build_array(jsonb_build_object('code', 'invoice_left_out', 'label', 'Invoice ' || r.invoice_number || ' is owed but not on the statement'));
    end loop;
  end if;
  return v_out;
end $$;
