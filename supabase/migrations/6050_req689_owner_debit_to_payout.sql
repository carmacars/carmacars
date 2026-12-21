-- REQ-689 (Dec 6 2026): Stripe closed the account, so no processor runs owner bank debits until the pre-authorized debit
-- is rebuilt on Airwallex (its own REQ). Owner, Dec 6: "have them as bank debit, but if the bank debit fails, then it goes
-- out of the next payout." Until then a debit that comes due cannot run, so it is not sent anywhere: its invoice is
-- collected from the owner's next payout instead (collect_by payout; the statements deduct it, app.build_owner_statement).
-- The owner is not at fault, so no Late Fee, no arrears flag on the car and no "returned" email. The Admins get the usual
-- debit exception email for each invoice ("it comes off the owner's payouts instead") and the run summary.
-- An owner-use charge due at once goes the way a failed one does (app.owner_debit_fail): the owner gets the link to pay,
-- and unpaid it is deducted from the statement (app.owner_use_fallback).
-- The Stripe owner-debit Edge Function is no longer scheduled: pg_cron runs this function at the same minute instead.

create or replace function app.owner_debit_no_processor(p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  v_day date := app.local_date(p_now);
  s program_settings := app.settings(app.local_date(p_now));
  a owner_debit_attempts;
  i owner_invoices;
  v_run uuid;
  v_moved integer := 0;
  v_owner_use integer := 0;
  v_canceled integer := 0;
  v_msg constant text := 'Automatic bank debit is not available while it moves to Airwallex: the amount comes off the next payout.';
begin
  -- an owner-use charge due at once, at any hour (as app.owner_debit_claim took it): the owner gets the link to pay
  for a in select * from owner_debit_attempts where immediate and status = 'scheduled' order by created_at for update skip locked loop
    select * into i from owner_invoices where id = a.owner_invoice_id for update;
    v_run := coalesce(v_run, app.owner_debit_run('debit', v_day));
    update owner_debit_attempts set run_id = v_run where id = a.id;
    if i.status in ('paid', 'deducted', 'void') or i.balance_cents <= 0 or i.collect_by = 'payout' then
      update owner_debit_attempts set status = 'canceled', skip_reason = 'nothing left to collect' where id = a.id;
      v_canceled := v_canceled + 1;
      continue;
    end if;
    perform app.owner_debit_fail(a.id, 'processor_unavailable', v_msg);
    v_owner_use := v_owner_use + 1;
  end loop;
  if not s.owner_debit_enabled or app.local_hour(p_now) < s.owner_debit_run_hour then
    return jsonb_build_object('moved', 0, 'owner_use', v_owner_use, 'canceled', v_canceled,
                              'run', case when v_run is null then null else app.owner_debit_run_close(p_now) end);
  end if;
  for a in select * from owner_debit_attempts
            where (not immediate and status = 'scheduled' and debit_on <= v_day)
               or (status = 'submitting' and updated_at < now() - interval '30 minutes')
            order by debit_on, created_at for update skip locked loop
    v_run := coalesce(v_run, app.owner_debit_run('debit', v_day));
    update owner_debit_attempts set run_id = v_run where id = a.id;
    select * into i from owner_invoices where id = a.owner_invoice_id for update;
    if i.status in ('paid', 'deducted', 'void') or i.balance_cents <= 0 or i.collect_by = 'payout' then
      update owner_debit_attempts set status = 'canceled', skip_reason = 'nothing left to collect' where id = a.id;
      update owner_debit_runs set skipped = skipped + 1 where id = v_run;
      v_canceled := v_canceled + 1;
      continue;
    end if;
    if a.immediate then
      perform app.owner_debit_fail(a.id, 'processor_unavailable', v_msg);
      v_owner_use := v_owner_use + 1;
      continue;
    end if;
    -- a stale submit left the invoice processing: nothing reached a processor (Stripe's account is closed), so it is
    -- issued again (quietly, as app.owner_debit_fail does) and the statements can take it
    if i.status in ('processing', 'retry_processing') then
      perform set_config('app.invoice_quiet', i.id::text, true);
      update owner_invoices set status = 'issued' where id = i.id;
      perform set_config('app.invoice_quiet', '', true);
    end if;
    -- nothing was sent: the attempt (and any pending payment row of a stale submit) ends without a charge
    update owner_debit_attempts set status = 'canceled', skip_reason = 'deducted from payouts', failure_code = 'processor_unavailable',
                                    failure_message = v_msg, settled_at = now()
     where owner_invoice_id = i.id and status in ('scheduled', 'submitting');
    update payments set status = 'failed', last_decline_code = 'not sent: no bank debit processor', processed_at = now()
     where id = a.payment_id and status = 'pending';
    update owner_invoices set collect_by = 'payout', debit_on = null, retry_on = null where id = i.id;
    update owner_debit_runs set skipped = skipped + 1 where id = v_run;
    insert into audit_log (action, entity_table, entity_id, before, after)
    values ('owner_debit_to_payout', 'owner_invoices', i.id::text, jsonb_build_object('collect_by', i.collect_by, 'debit_on', i.debit_on),
            jsonb_build_object('collect_by', 'payout', 'reason', 'no bank debit processor (REQ-689)', 'balance_cents', i.balance_cents));
    perform app.ntf_emit('staff_owner_debit_exception', 'owner_debit_attempt', a.id, 'to_payout',
      jsonb_build_object('owner_id', i.owner_id, 'exception', 'blocked', 'reason', 'deducted from payouts'));
    v_moved := v_moved + 1;
  end loop;
  -- an owner with no bank debit set up gets no attempt at all (the notice only tells the Admins): once its billing day
  -- has passed, the invoice is collected from the payout the same way
  for i in select x.* from owner_invoices x
            where x.status = 'issued' and x.collect_by = 'bank_debit' and x.balance_cents > 0 and x.billing_date <= v_day
              and app.owner_debit_block(x.id) is null and app.owner_debit_mandate(x.owner_id) is null
              and not exists (select 1 from owner_debit_attempts y where y.owner_invoice_id = x.id and y.status in ('scheduled', 'submitting', 'processing'))
              and not exists (select 1 from payments z where z.owner_invoice_id = x.id and z.status = 'pending')
            for update skip locked loop
    update owner_invoices set collect_by = 'payout', debit_on = null where id = i.id;
    insert into audit_log (action, entity_table, entity_id, before, after)
    values ('owner_debit_to_payout', 'owner_invoices', i.id::text, jsonb_build_object('collect_by', i.collect_by),
            jsonb_build_object('collect_by', 'payout', 'reason', 'no bank debit set up and no processor (REQ-689)', 'balance_cents', i.balance_cents));
    v_moved := v_moved + 1;
  end loop;
  return jsonb_build_object('moved', v_moved, 'owner_use', v_owner_use, 'canceled', v_canceled,
                            'run', case when v_run is null then null else app.owner_debit_run_close(p_now) end);
end $$;

revoke all on function app.owner_debit_no_processor(timestamptz) from public, anon, authenticated;
grant execute on function app.owner_debit_no_processor(timestamptz) to service_role;

-- No bank debit can be set up until the Airwallex rebuild (Banking has no set-up form now), so the owner is no longer
-- emailed to set one up at notice time; the Admins keep their exception email and task, and once its billing day has
-- passed the job above moves the invoice to the payout.
create or replace function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6050: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.owner_debit_schedule(uuid,date,uuid,uuid,date)'::regprocedure,
  $o$    perform app.ntf_emit('owner_debit_setup_needed', 'owner_debit_notice', v_notice, 'sent', jsonb_build_object('owner_id', p_owner));
$o$,
  $n$    -- REQ-689 (6050): no set-up email while bank debit cannot be set up (Stripe removed; Airwallex rebuild pending)
$n$);

-- the hourly job: this function instead of the Stripe Edge Function (same job name, so the old schedule is replaced)
do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron is not available here: the owner debit job is not scheduled';
    return;
  end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the owner debit job is not scheduled', sqlerrm;
    return;
  end;
  perform cron.schedule('carmacars-owner-debit', '28 * * * *', $q$select app.owner_debit_no_processor(now())$q$);
end $$;
