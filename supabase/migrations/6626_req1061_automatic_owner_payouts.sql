-- 6626 (REQ-1061, owner Dec 12 2026 09:26 UTC): "payouts are being sent automatically right away once that's done" (the
-- owner's profile complete and agreements signed) and "Make sure that all future statements are seamless and none of this
-- has to ever be done manually again."
-- Owner statements and owner payouts need no hand step any more. The Sunday-call approval of REQ-793 stays for partner
-- payouts (staff pay is sent from the pay run approval, REQ-1008); for owner payouts the owner's instruction replaces it. Every guard of 6060 stays (one live payout a
-- statement, the claim under a row lock, the bank account pinned at approval, the Airwallex switch, the request id).
--   1. app.owner_statement_problems(statement): what is wrong with a statement, each {code, label}: a car of the owner in
--      the program without fee terms, a rental of the owner's car that ended in the period and counts for the owner but is on
--      no statement, an unpaid earlier payout not brought forward, a deduction of a void invoice, a payout above what the
--      statement earned (revenue share, credits and payouts brought forward), and an owner invoice owed but not on it.
--   2. app.owner_payout_blockers(owner): what the owner still has to do before money can be sent: profile (the fields the
--      agreements need), agreement (a document waiting for the owner's signature, or no signed enrollment agreement), bank
--      (no verified Canadian bank account), invoice_choice (open invoices and the owner has not picked deduct or pay first;
--      owner Dec 12 10:22 UTC: "They need to select the option for invoice stuff first"). Pressing the option already
--      shown records the choice (owner_payout_choice_set wrapper). A draft of such an owner waits too, so it is not
--      approved with the default before the owner chooses.
--   3. app.job_statements_finalize(now), every 10 minutes, 5 minutes after each statements refresh (cron):
--      a. a draft whose payout date has come, with no problems, is approved by itself (app.system_admin(), the existing
--         approve_owner_statement: deductions, credits and payouts brought forward are settled there). A draft with a
--         problem stays a draft and the Admins get one To do naming every problem (finance queue).
--      b. each owner payout of an approved statement that waits for approval is approved by itself as soon as the owner has
--         nothing left to do (and, for an owner who chose to pay invoices first, once those invoices are paid). The payouts
--         job sends it within 5 minutes. While the owner still has something to do, nothing is sent and nothing is asked
--         twice: the existing payout_bank_needed To do and email cover a missing bank account.
--      Staff pay is sent by itself from the pay run approval (REQ-1008, 6630-6632), not from this job.
--   4. app.job_statements_selfcheck(now): on the 8th (after the period closes) every draft of the month just closed is
--      checked and the Admins get one To do listing every statement with a problem. Cron monthly, 14:00 UTC on the 8th.
-- SCHEMA_MARKER 6626. No applied migration is edited.
set local check_function_bodies = off;

-- ================================================================ 1. problems
create function app.owner_statement_problems(p_statement uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  st owner_statements;
  v_out jsonb := '[]'::jsonb;
  r record;
  v_earned bigint;
begin
  select * into st from owner_statements where id = p_statement;
  if st.id is null or st.status = 'void' then return v_out; end if;

  -- a car in the program for the period without fee terms (nothing would be billed)
  for r in select v.id, coalesce(v.fleet_number::text, '') || ' ' || coalesce(v.year::text, '') || ' ' || coalesce(v.make, '') || ' ' || coalesce(v.model, '') as car
             from vehicles v
            where v.owner_id = st.owner_id and v.enrollment_date is not null and v.enrollment_date <= st.period_ends_on
              and v.partner_id is null and not app.fleet_car(v.id)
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
revoke all on function app.owner_statement_problems(uuid) from public, anon, authenticated;
grant execute on function app.owner_statement_problems(uuid) to service_role;

-- ================================================================ 2. what the owner still has to do
create function app.owner_payout_blockers(p_owner uuid) returns text[]
language sql stable security definer set search_path = public, app, pg_temp as $$
  select array_remove(array[
    case when cardinality(app.owner_missing_fields(p_owner)) > 0 then 'profile' end,
    case when not exists (select 1 from owner_agreements a where a.owner_id = p_owner and a.kind = 'enrollment' and a.status = 'signed')
              or exists (select 1 from jsonb_array_elements(app.owner_sign_missing(p_owner)) x where x ->> 'who' = 'owner')
         then 'agreement' end,
    case when not exists (select 1 from owner_payout_accounts a
                           where a.owner_id = p_owner and a.is_current and a.verified_at is not null and a.method = 'bank_transfer'
                             and a.institution_no ~ '^\d{3}$' and a.transit_no ~ '^\d{5}$' and a.account_no is not null)
         then 'bank' end,
    -- the owner has invoices to settle and has not picked how (owner Dec 12 10:22 UTC: "you can't do the payout until the
    -- option is done"); the default 'deduct' is not a choice until the owner (or an Admin for them) presses it
    case when (select o.payout_invoice_choice_at is null from owners o where o.id = p_owner)
              and exists (select 1 from app.owner_open_for_payout(p_owner))
         then 'invoice_choice' end], null)
$$;
revoke all on function app.owner_payout_blockers(uuid) from public, anon, authenticated;
grant execute on function app.owner_payout_blockers(uuid) to service_role;

-- grants follow the function a wrapper replaces
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- pressing the option already shown (deduct is the default) records the choice too
alter function app.owner_payout_choice_set(uuid, uuid, text) rename to owner_payout_choice_set_pre6626;
create function app.owner_payout_choice_set(p_by uuid, p_owner uuid, p_choice text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update owners set payout_invoice_choice_at = now(), payout_invoice_choice_by = p_by
   where id = p_owner and payout_invoice_choice = p_choice and payout_invoice_choice_at is null;
  return app.owner_payout_choice_set_pre6626(p_by, p_owner, p_choice);
end $$;
select pg_temp.copy_grants('app.owner_payout_choice_set(uuid, uuid, text)'::regprocedure, 'app.owner_payout_choice_set_pre6626(uuid, uuid, text)'::regprocedure);

-- the owner is told once, by email, what their payout waits for (REQ-1071 sweep: an owner who has not picked the invoice
-- option, and an owner who chose to pay first whose invoices are still open); amounts stay in the portal
create function app.owner_payout_notice(p_code text, p_owner uuid, p_entity text, p_entity_id uuid, p_extra jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  o owners;
  v_to text;
  v_base text := rtrim(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '/');
begin
  select * into o from owners where id = p_owner;
  v_to := lower(nullif(btrim(coalesce(o.email, '')), ''));
  if o.id is null or coalesce(o.is_test, false) or v_to is null or v_to !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then return; end if;
  insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, missing_variables, dedupe_key, status, send_after)
  values (p_code, 'transactional', 2, 'owner', v_to, nullif(btrim(coalesce(o.first_name, '') || ' ' || coalesce(o.last_name, '')), ''), p_entity, p_entity_id,
          jsonb_build_object('first_name', coalesce(nullif(o.first_name, ''), 'there'), 'invoices_url', v_base || '/owner/invoices') || p_extra,
          '{}'::text[], p_code || ':' || p_entity_id, 'queued', now())
  on conflict (dedupe_key) do nothing;
end $$;
revoke all on function app.owner_payout_notice(text, uuid, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function app.owner_payout_notice(text, uuid, text, uuid, jsonb) to service_role;

-- ================================================================ 3. finalize: approve clean statements, release payouts
create function app.job_statements_finalize(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_today date := (p_now at time zone 'America/Toronto')::date;
  v_admin uuid := app.system_admin();
  s record;
  p payouts;
  v_problems jsonb;
  v_open text;
  n_approved integer := 0;
  n_held integer := 0;
  n_released integer := 0;
  n_waiting integer := 0;
begin
  if v_admin is null then return jsonb_build_object('skipped', 'no active Admin'); end if;
  perform pg_advisory_xact_lock(hashtext('job_statements_finalize'));

  -- a. drafts whose payout date has come
  for s in select st.id, st.statement_number, st.owner_id from owner_statements st
            where st.status = 'draft' and st.statement_number not like 'MTD-%' and st.payout_date <= v_today
            order by st.statement_month, st.statement_number loop
    -- the owner has not picked the invoice option yet: the draft waits (its build follows the choice), nothing is asked twice
    if 'invoice_choice' = any (app.owner_payout_blockers(s.owner_id)) then
      perform app.owner_payout_notice('owner_payout_choice_needed', s.owner_id, 'owner_statement', s.id);
      n_waiting := n_waiting + 1; continue;
    end if;
    v_problems := app.owner_statement_problems(s.id);
    if jsonb_array_length(v_problems) > 0 then
      perform app.raise_task(p_type => 'owner_statement_problem',
        p_title => 'Owner statement ' || s.statement_number || ' is held: it needs a look',
        p_detail => (select string_agg(x ->> 'label', '; ') from jsonb_array_elements(v_problems) x)
                    || '. It is approved and paid by itself once this is fixed.',
        p_owner => s.owner_id, p_related_table => 'owner_statements', p_related_id => s.id, p_priority => 'high',
        p_dedupe => 'owner_statement_problem:' || s.id, p_queue => 'finance');
      n_held := n_held + 1;
      continue;
    end if;
    begin
      perform app.approve_owner_statement(s.id, v_admin);
      insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
      values (v_admin, 'owner_statement_auto_approved', 'owner_statements', s.id::text, jsonb_build_object('statement_number', s.statement_number, 'req', 'REQ-1061'));
      n_approved := n_approved + 1;
    exception when others then
      perform app.raise_task(p_type => 'owner_statement_problem',
        p_title => 'Owner statement ' || s.statement_number || ' could not be approved by itself',
        p_detail => sqlerrm, p_owner => s.owner_id, p_related_table => 'owner_statements', p_related_id => s.id,
        p_priority => 'high', p_dedupe => 'owner_statement_problem:' || s.id, p_queue => 'finance');
      n_held := n_held + 1;
    end;
  end loop;

  -- b. owner payouts waiting for approval: released once the owner has nothing left to do
  for p in select q.* from payouts q join owner_statements st on st.id = q.owner_statement_id
            where q.payee_type = 'owner' and q.kind = 'owner_statement' and st.status = 'approved'
              and q.status in ('draft', 'pending_approval', 'approved') and q.call_approved_at is null and q.awx_request_id is null
              and not q.requires_both_principals and q.amount_cents > 0
              and q.amount_cents <= st.payout_cents
              -- brought forward onto a later statement: that statement pays it (never both)
              and not exists (select 1 from owner_statement_lines l join owner_statements n on n.id = l.owner_statement_id
                               where l.brought_forward_statement_id = st.id and n.status <> 'void')
            for update of q skip locked loop
    if cardinality(app.owner_payout_blockers(p.owner_id)) > 0 then
      -- no verified bank account: the owner gets the existing To do and email once (deduplicated per payout)
      if 'bank' = any (app.owner_payout_blockers(p.owner_id)) then perform app.payout_bank_needed(p.id); end if;
      if 'invoice_choice' = any (app.owner_payout_blockers(p.owner_id)) then
        perform app.owner_payout_notice('owner_payout_choice_needed', p.owner_id, 'owner_statement', p.owner_statement_id);
      end if;
      n_waiting := n_waiting + 1; continue;
    end if;
    -- an owner who chose to pay the invoices first: not before they are paid (6613's rule)
    select string_agg(i.invoice_number, ', ') into v_open
      from owner_statements st, app.owner_open_for_payout(st.owner_id) i
     where st.id = p.owner_statement_id and st.invoice_choice = 'pay_first'
       and least(coalesce(i.issued_at::date, i.billing_date), i.billing_date) <= st.payout_date;
    if v_open is not null then
      perform app.owner_payout_notice('owner_payout_waiting_invoices', p.owner_id, 'payout', p.id, jsonb_build_object('invoice_numbers', v_open));
      n_waiting := n_waiting + 1; continue;
    end if;
    update payouts set status = 'approved', approved_by = coalesce(approved_by, v_admin), approved_at = coalesce(approved_at, p_now),
                       call_approved_by = v_admin, call_approved_at = p_now,
                       awx_account_id = coalesce(awx_account_id, (app.payout_bank(p) ->> 'id')::uuid), updated_at = p_now
     where id = p.id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
    values (v_admin, 'payout_auto_approved', 'payouts', p.id::text,
            jsonb_build_object('amount_cents', p.amount_cents, 'owner_statement_id', p.owner_statement_id, 'req', 'REQ-1061'));
    n_released := n_released + 1;
  end loop;

  return jsonb_build_object('approved', n_approved, 'held', n_held, 'released', n_released, 'waiting_on_owner', n_waiting);
end $$;
revoke all on function app.job_statements_finalize(timestamptz) from public, anon, authenticated;
grant execute on function app.job_statements_finalize(timestamptz) to service_role;

-- ================================================================ 4. the monthly self-check
create function app.job_statements_selfcheck(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_month date := app.month_start(((p_now at time zone 'America/Toronto')::date - 8));
  s record;
  v_lines text[] := '{}';
  v_problems jsonb;
begin
  for s in select st.id, st.statement_number from owner_statements st
            where st.statement_month = v_month and st.status = 'draft' and st.statement_number not like 'MTD-%'
            order by st.statement_number loop
    v_problems := app.owner_statement_problems(s.id);
    if jsonb_array_length(v_problems) > 0 then
      v_lines := v_lines || (s.statement_number || ': ' || (select string_agg(x ->> 'label', '; ') from jsonb_array_elements(v_problems) x));
    end if;
  end loop;
  -- a lease or flat monthly payment owed (owner Dec 12 10:24 UTC: [person 16]'s lease "gets prorated by the number of days")
  -- with no statement of the month to pay it
  for s in select distinct o.id, coalesce(nullif(btrim(coalesce(o.first_name, '') || ' ' || coalesce(o.last_name, '')), ''), o.corporation_name, 'Owner') as who
             from owner_credits c join owners o on o.id = c.owner_id
            where c.kind = 'flat_monthly' and c.status = 'open' and c.incurred_on <= app.statement_period_end(v_month)
              and not exists (select 1 from owner_statements x where x.owner_id = o.id and x.statement_month = v_month and x.status <> 'void') loop
    v_lines := v_lines || (s.who || ': a lease or flat monthly payment is owed and there is no statement for ' || to_char(v_month, 'FMMonth YYYY'));
  end loop;
  if cardinality(v_lines) > 0 then
    perform app.raise_task(p_type => 'owner_statement_selfcheck',
      p_title => format('Owner statements self-check: %s statement(s) need a look', cardinality(v_lines)),
      p_detail => array_to_string(v_lines, E'\n'), p_priority => 'high',
      p_dedupe => 'owner_statement_selfcheck:' || to_char(v_month, 'YYYY-MM'), p_queue => 'finance');
  end if;
  return jsonb_build_object('month', v_month, 'problems', cardinality(v_lines));
end $$;
revoke all on function app.job_statements_selfcheck(timestamptz) from public, anon, authenticated;
grant execute on function app.job_statements_selfcheck(timestamptz) to service_role;

do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron is not available here: the statements finalize and self-check jobs are not scheduled';
    return;
  end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the statements finalize and self-check jobs are not scheduled', sqlerrm;
    return;
  end;
  -- five minutes after each statements refresh (6605 runs on the 10s)
  perform cron.schedule('carmacars-statements-finalize', '5-59/10 * * * *', $q$select app.job_statements_finalize()$q$);
  perform cron.schedule('carmacars-statements-selfcheck', '0 14 8 * *', $q$select app.job_statements_selfcheck()$q$);
end $$;

-- ================================================================ 6. the two owner emails (REQ-1071 sweep)
-- CATALOGUE 6626 START (generated by supabase/seed/gen-catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('owner_payout_choice_needed', 'owner', '{}'::text[], 'transactional', false, null, 'CarmaCars <billing@carmacars.ca>', 'billing@carmacars.ca', 'Pick how to settle your invoices to get your payout', 'Your payout is sent once you pick an option in your owner portal.', 'Immediate, when a payout date comes and no option is picked', 'REQ-1061 (6626): the owner has open invoices and has not picked how to settle them (take them off the payout, or pay them first), so their statement and payout wait. Once a statement, from app.job_statements_finalize.', null, null, '[{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"invoices_url","type":"url"},{"name":"opening_hours","type":"string","global":true},{"name":"payee_name","type":"string"},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true}]'::jsonb, 'templates/owner_payout_choice_needed.html', 'templates/owner_payout_choice_needed.txt'),
  ('owner_payout_waiting_invoices', 'owner', '{}'::text[], 'transactional', false, null, 'CarmaCars <billing@carmacars.ca>', 'billing@carmacars.ca', 'Your payout waits for your open invoices', 'You chose to pay your invoices first. Pay them and your payout goes out.', 'Immediate, when the payout is ready and invoices are still open', 'REQ-1061 (6626, with REQ-1056): the owner chose to pay their invoices first, their payout is ready, and invoices billed by the payout date are still open, so the payout waits. Once a payout, from app.job_statements_finalize.', null, null, '[{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"invoice_numbers","type":"string"},{"name":"invoices_url","type":"url"},{"name":"opening_hours","type":"string","global":true},{"name":"payee_name","type":"string"},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true}]'::jsonb, 'templates/owner_payout_waiting_invoices.html', 'templates/owner_payout_waiting_invoices.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 6626 END
update notification_catalogue set emitted_by = case code
    when 'owner_payout_choice_needed' then 'app.job_statements_finalize (6626): open invoices, no invoice option picked, the statement or payout waits'
    when 'owner_payout_waiting_invoices' then 'app.job_statements_finalize (6626): pay first chosen, invoices billed by the payout date still open'
  end
 where code in ('owner_payout_choice_needed', 'owner_payout_waiting_invoices');
