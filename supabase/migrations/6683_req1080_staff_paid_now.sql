-- 6683 (REQ-1080, Abbas Dec 12): "Staff need to be paid out asap for previous amounts owed just like owners do", and bank
-- details are not verified by hand ("Owners put them in and then we send out payment").
--   1. A staff member's current Canadian bank account is paid as entered: app.payout_bank no longer asks for verified_at on
--      staff_payout_accounts (the owner and partner branches are unchanged here).
--   2. program_settings.payroll_auto_approve (default on): the monthly run approves itself once it is built (as the system
--      Admin), so its Airwallex transfers are approved at once (6680 approve wrapper); the rest goes on the pay-by-hand To do.
--   3. Once, now: earned commissions pending approval of months already ended, and own-money field spending waiting for
--      approval (as our own expense), are approved, so last month's run carries everything owed.
--   4. The run of last month is built and approved now.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '6683: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. staff bank accounts are paid as entered
select pg_temp.patch_fn('app.payout_bank(payouts)'::regprocedure,
  $o$p.payee_type = 'field_staff' and a.user_id = p.staff_user_id and a.is_current and a.verified_at is not null and a.method = 'bank_transfer'$o$,
  $n$p.payee_type = 'field_staff' and a.user_id = p.staff_user_id and a.is_current and a.method = 'bank_transfer'$n$);

-- 2. the run approves itself
alter table program_settings add column if not exists payroll_auto_approve boolean not null default true;
comment on column program_settings.payroll_auto_approve is 'REQ-1080 (6683): the monthly staff payroll approves itself once it is built on the pay day, and its Airwallex payouts go out at once.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

select pg_temp.patch_fn('app.payroll_month_tick(timestamptz)'::regprocedure,
  $o$  return jsonb_build_object('due', true, 'run_id', r.id, 'lines', n);$o$,
  $n$  if (app.settings()).payroll_auto_approve and app.system_admin() is not null then
    begin
      v_total := (app.field_pay_run_approve(app.system_admin(), jsonb_build_object('run_id', r.id))) ->> 'status';
      insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
      values (app.system_admin(), 'payroll_auto_approved', 'field_pay_runs', r.id::text, jsonb_build_object('req', 'REQ-1080', 'lines', n));
      return jsonb_build_object('due', true, 'run_id', r.id, 'lines', n, 'approved', true);
    exception when others then
      -- left for an Admin, with the reason (for example someone still clocked in)
      perform app.staff_alert('payroll_ready', 'field_pay_run', r.id, 'auto:' || r.id,
        'Payroll not approved by itself: ' || app.fp_period_label(r.period_start), left(sqlerrm, 300) || '. Approve it on Admin > Money > Payroll.',
        jsonb_build_object('path_admin', '/admin/money/field-pay?date=' || r.period_start));
    end;
  end if;
  return jsonb_build_object('due', true, 'run_id', r.id, 'lines', n);$n$);

-- 3. once: what is already owed is approved
do $$
declare
  v_admin uuid := app.system_admin();
  r record;
begin
  if v_admin is null then raise notice '6683: no active Admin, nothing approved'; return; end if;
  for r in select distinct c.staff_id, c.month from staff_commissions c
            where c.status = 'pending_approval' and not app.staff_is_test(c.staff_id)
              and (c.month is null or c.month < date_trunc('month', (now() at time zone 'America/Toronto'))::date) loop
    begin
      perform app.commission_approve(v_admin, jsonb_build_object('staff', r.staff_id, 'month', r.month));
      insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
      values (v_admin, 'commission_auto_approved', 'users', r.staff_id::text, jsonb_build_object('req', 'REQ-1080', 'month', r.month));
    exception when others then
      raise warning '6683: commissions of % (%) not approved: %', r.staff_id, r.month, sqlerrm;
    end;
  end loop;
  for r in select s.id from field_spends s
            where s.status = 'submitted' and s.paid_with = 'own' and not app.staff_is_test(s.staff_id) loop
    begin
      perform app.fx_spend_decide(v_admin, jsonb_build_object('id', r.id, 'approve', true, 'charge_to', 'company',
        'note', 'Approved as our own expense so it is paid back now (REQ-1080)'));
    exception when others then
      raise warning '6683: field spending % not approved: %', r.id, sqlerrm;
    end;
  end loop;
end $$;

-- 4. last month's run, built and approved now (the daily job tries again if this fails)
do $$
begin
  perform app.payroll_month_tick(now());
exception when others then
  raise warning '6683: the payroll was not built now (%): the daily job builds it', sqlerrm;
end $$;

-- the "add your bank account" email names no amount and asks for no verification (REQ-1080)
-- CATALOGUE 6683 START (generated by supabase/seed/gen-catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('staff_payout_bank_needed', 'staff_field', array['staff_va_cs', 'staff_va_finance', 'staff_va_fleet', 'staff_va_sales']::text[], 'transactional', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', 'Add your bank account so your pay goes out by itself', 'We pay staff by bank transfer. Add your account in your staff profile.', 'Immediate, when the pay is approved', 'REQ-793 (6060), REQ-1080 (6680): a staff member''s pay is approved but they have no bank account on file, so Airwallex cannot send it. Once a payout, or once a monthly run when they have no pay details at all.', null, null, '[{"name":"bank_url","type":"url"},{"name":"company_address","type":"string","global":true},{"name":"first_name","type":"string"}]'::jsonb, 'templates/staff_payout_bank_needed.html', 'templates/staff_payout_bank_needed.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 6683 END
