-- REQ-792 (Dec 7 2026): the owner pre-authorized bank debit runs on Airwallex (EFT direct debit, a payment consent the owner
-- sets up on Banking). Stripe is gone (REQ-689, 6050). This migration:
--   1. revokes every pre-authorized debit method saved on Stripe (its customer and method ids mean nothing at Airwallex): the
--      owner sets up a new one, which is a new agreement at Airwallex;
--   2. app.owner_debit_attempt_to_payout: what 6050 did for a due debit, as one function (an invoice collected from the next
--      payout, no Late Fee, no arrears), used whenever a debit cannot be sent;
--   3. app.owner_debit_fallback (hourly, replaces app.owner_debit_no_processor): an owner WITH an Airwallex mandate is left to
--      the debit job (web, /api/jobs/owner-debit); an owner without one, or an attempt the job missed by a day, goes to the payout;
--   4. the jobs plan says when the debit job is due; public wrappers the job calls; a consent that failed verification;
--   5. the "set up your bank debit" email is live again (6050 stopped it while no owner could act on it).
-- A failed debit still ends as the existing rule says (REQ-792, Abbas Dec 6): in arrears, off the next payout.

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. Stripe-era methods
do $$
declare v_n integer;
begin
  update owner_payment_methods m set status = 'revoked', is_default = false
    from owner_payment_method_secrets s
   where s.owner_payment_method_id = m.id and m.kind = 'pre_authorized_debit' and m.status in ('active', 'pending')
     and coalesce(s.processor_method_id, '') not like 'cst\_%';
  get diagnostics v_n = row_count;
  if v_n > 0 then
    insert into audit_log (action, entity_table, entity_id, after)
    values ('owner_debit_stripe_methods_revoked', 'owner_payment_methods', null, jsonb_build_object('revoked', v_n, 'req', 'REQ-792'));
  end if;
end $$;

-- ================================================================ 2. one invoice to the payout
create function app.owner_debit_awx(p_owner uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce((app.owner_debit_mandate(p_owner) ->> 'processor_method_id') like 'cst\_%', false)
$$;

-- A due debit that will not be sent: the attempt ends without a charge and the invoice is collected from the owner's next
-- payout (the statements deduct it). The owner is not at fault: no Late Fee, no arrears flag, no "returned" email; the Admins
-- get the exception email.
create function app.owner_debit_attempt_to_payout(p_attempt uuid, p_code text, p_message text, p_reason text default 'deducted from payouts') returns boolean
language plpgsql security definer set search_path = public, app as $$
declare
  a owner_debit_attempts;
  i owner_invoices;
begin
  select * into a from owner_debit_attempts where id = p_attempt for update;
  if a.id is null or a.status not in ('scheduled', 'submitting') then return false; end if;
  select * into i from owner_invoices where id = a.owner_invoice_id for update;
  if i.status in ('paid', 'deducted', 'void') or i.balance_cents <= 0 or i.collect_by = 'payout' then
    update owner_debit_attempts set status = 'canceled', skip_reason = 'nothing left to collect' where id = a.id;
    return false;
  end if;
  -- a stale submit left the invoice processing (the caller only sends here an attempt never sent to Airwallex): issued again (quietly)
  if i.status in ('processing', 'retry_processing') then
    perform set_config('app.invoice_quiet', i.id::text, true);
    update owner_invoices set status = 'issued' where id = i.id;
    perform set_config('app.invoice_quiet', '', true);
  end if;
  update owner_debit_attempts set status = 'canceled', skip_reason = p_reason, failure_code = left(p_code, 100),
                                  failure_message = left(p_message, 500), settled_at = now()
   where id = a.id;
  update payments set status = 'failed', last_decline_code = 'not sent: ' || left(p_code, 100), processed_at = now()
   where id = a.payment_id and status = 'pending';
  update owner_invoices set collect_by = 'payout', debit_on = null, retry_on = null where id = i.id;
  if a.run_id is not null then update owner_debit_runs set skipped = skipped + 1 where id = a.run_id; end if;
  insert into audit_log (action, entity_table, entity_id, before, after)
  values ('owner_debit_to_payout', 'owner_invoices', i.id::text, jsonb_build_object('collect_by', i.collect_by, 'debit_on', i.debit_on),
          jsonb_build_object('collect_by', 'payout', 'reason', p_code, 'balance_cents', i.balance_cents));
  perform app.ntf_emit('staff_owner_debit_exception', 'owner_debit_attempt', a.id, 'to_payout',
    jsonb_build_object('owner_id', i.owner_id, 'exception', 'blocked', 'reason', 'deducted from payouts'));
  return true;
end $$;
revoke all on function app.owner_debit_attempt_to_payout(uuid, text, text, text) from public, anon, authenticated;
grant execute on function app.owner_debit_attempt_to_payout(uuid, text, text, text) to service_role;
revoke all on function app.owner_debit_awx(uuid) from public, anon, authenticated;
grant execute on function app.owner_debit_awx(uuid) to service_role;

-- ================================================================ 3. the hourly fallback
-- Sends nothing. The debit job (web) takes every attempt of an owner with an Airwallex mandate. This function only keeps
-- what the job cannot take: an owner with no Airwallex mandate, an owner-use charge by card (no card is saved), and an
-- attempt the job missed (a day late, or an immediate one an hour old). A 'submitting' attempt of an Airwallex owner is
-- never moved: the job sends it again under the same Airwallex request id, so the bank sees one debit.
create function app.owner_debit_fallback(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_day date := app.local_date(p_now);
  s program_settings := app.settings(app.local_date(p_now));
  a owner_debit_attempts;
  i owner_invoices;
  v_run uuid;
  v_moved integer := 0;
  v_owner_use integer := 0;
  v_msg constant text := 'No automatic bank debit is set up on Airwallex for this owner: the amount comes off the next payout.';
begin
  -- an owner-use charge due at once, at any hour: a card is never saved (the owner gets the link to pay), a bank debit is the job's
  for a in select * from owner_debit_attempts where immediate and status = 'scheduled' order by created_at for update skip locked loop
    if a.method_kind = 'card' or not app.owner_debit_awx(a.owner_id) or a.created_at < p_now - interval '1 hour' then
      select * into i from owner_invoices where id = a.owner_invoice_id for update;
      v_run := coalesce(v_run, app.owner_debit_run('debit', v_day));
      update owner_debit_attempts set run_id = v_run where id = a.id;
      if i.status in ('paid', 'deducted', 'void') or i.balance_cents <= 0 or i.collect_by = 'payout' then
        update owner_debit_attempts set status = 'canceled', skip_reason = 'nothing left to collect' where id = a.id;
      else
        perform app.owner_debit_fail(a.id, 'processor_unavailable', v_msg);
        v_owner_use := v_owner_use + 1;
      end if;
    end if;
  end loop;
  if s.owner_debit_enabled and app.local_hour(p_now) >= s.owner_debit_run_hour then
    for a in select * from owner_debit_attempts
              where not immediate and ((status = 'scheduled' and debit_on <= v_day)
                                    or (status = 'submitting' and updated_at < p_now - interval '30 minutes'))
              order by debit_on, created_at for update skip locked loop
      -- a 'submitting' attempt is decided by the method it was sent with, not by the owner's mandate today: its debit may exist at Airwallex
      if (a.status = 'submitting' and coalesce(a.processor_method_id, '') not like 'cst\_%')
         or (a.status = 'scheduled' and (not app.owner_debit_awx(a.owner_id) or a.debit_on < v_day - 1)) then
        v_run := coalesce(v_run, app.owner_debit_run('debit', v_day));
        update owner_debit_attempts set run_id = v_run where id = a.id;
        if app.owner_debit_attempt_to_payout(a.id, 'processor_unavailable', v_msg) then v_moved := v_moved + 1; end if;
      end if;
    end loop;
  end if;
  -- an owner with no bank debit set up gets no attempt at all (the notice only tells the Admins and emails the owner to set it
  -- up): once its billing day has passed, the invoice is collected from the payout
  if s.owner_debit_enabled and app.local_hour(p_now) >= s.owner_debit_run_hour then
    for i in select x.* from owner_invoices x
              where x.status = 'issued' and x.collect_by = 'bank_debit' and x.balance_cents > 0 and x.billing_date <= v_day
                and app.owner_debit_block(x.id) is null and app.owner_debit_mandate(x.owner_id) is null
                and not exists (select 1 from owner_debit_attempts y where y.owner_invoice_id = x.id and y.status in ('scheduled', 'submitting', 'processing'))
                and not exists (select 1 from payments z where z.owner_invoice_id = x.id and z.status = 'pending')
              for update skip locked loop
      update owner_invoices set collect_by = 'payout', debit_on = null where id = i.id;
      insert into audit_log (action, entity_table, entity_id, before, after)
      values ('owner_debit_to_payout', 'owner_invoices', i.id::text, jsonb_build_object('collect_by', i.collect_by),
              jsonb_build_object('collect_by', 'payout', 'reason', 'no bank debit set up', 'balance_cents', i.balance_cents));
      v_moved := v_moved + 1;
    end loop;
  end if;
  return jsonb_build_object('moved', v_moved, 'owner_use', v_owner_use,
                            'run', case when v_run is null then null else app.owner_debit_run_close(p_now) end);
end $$;
revoke all on function app.owner_debit_fallback(timestamptz) from public, anon, authenticated;
grant execute on function app.owner_debit_fallback(timestamptz) to service_role;

drop function app.owner_debit_no_processor(timestamptz);

do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron is not available here: the owner debit fallback is not scheduled';
    return;
  end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the owner debit fallback is not scheduled', sqlerrm;
    return;
  end;
  perform cron.schedule('carmacars-owner-debit', '28 * * * *', $q$select app.owner_debit_fallback(now())$q$);
end $$;

-- ================================================================ 4. the debit job: when it is due, and what it calls
alter function app.server_jobs_due() rename to server_jobs_due_pre6260;
create function app.server_jobs_due() returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  v_day date := app.local_date(now());
begin
  return app.server_jobs_due_pre6260() || jsonb_build_object('owner_debit', s.owner_debit_enabled and (
    exists (select 1 from owner_debit_attempts a where a.immediate and a.status = 'scheduled' and a.method_kind <> 'card' and app.owner_debit_awx(a.owner_id))
    or (app.local_hour(now()) >= s.owner_debit_run_hour and exists (select 1 from owner_debit_attempts a
         where not a.immediate and ((a.status = 'scheduled' and a.debit_on <= v_day) or (a.status = 'submitting' and a.updated_at < now() - interval '30 minutes'))
           and (a.status = 'submitting' and coalesce(a.processor_method_id, '') like 'cst\_%' or a.status = 'scheduled' and app.owner_debit_awx(a.owner_id))))
    or exists (select 1 from owner_debit_attempts a where a.status = 'processing' and a.processor_intent_id is not null
         and a.submitted_at < now() - make_interval(hours => s.owner_debit_poll_hours)
         and coalesce(a.last_checked_at, a.submitted_at) < now() - make_interval(hours => s.owner_debit_poll_hours))));
end $$;
select pg_temp.copy_grants('app.server_jobs_due()'::regprocedure, 'app.server_jobs_due_pre6260()'::regprocedure);

create function public.server_owner_debit_claim(p_limit integer default 25) returns jsonb
language sql security invoker set search_path = public, app as $$ select app.owner_debit_claim(now(), p_limit) $$;
create function public.server_owner_debit_submitted(p_attempt uuid, p jsonb) returns jsonb
language sql security invoker set search_path = public, app as $$ select app.owner_debit_submitted(p_attempt, p) $$;
create function public.server_owner_debit_submit_error(p_attempt uuid, p_code text, p_message text, p_permanent boolean) returns jsonb
language sql security invoker set search_path = public, app as $$ select app.owner_debit_submit_error(p_attempt, p_code, p_message, p_permanent) $$;
create function public.server_owner_debit_poll(p_limit integer default 25) returns jsonb
language sql security invoker set search_path = public, app as $$ select app.owner_debit_poll(now(), p_limit) $$;
create function public.server_owner_debit_run_close() returns jsonb
language sql security invoker set search_path = public, app as $$ select app.owner_debit_run_close(now()) $$;
-- a request the job cannot send (a method of the closed processor): collected from the payout, never a failed debit
create function public.server_owner_debit_to_payout(p_attempt uuid, p_code text, p_message text) returns boolean
language sql security invoker set search_path = public, app as $$ select app.owner_debit_attempt_to_payout(p_attempt, p_code, p_message) $$;

-- the consent failed its verification (wrong amounts three times, a refused account): the pending method ends, the Admins know
create function app.owner_debit_setup_failed(p_method text) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare v_owner uuid;
begin
  update owner_payment_methods m set status = 'revoked', is_default = false
    from owner_payment_method_secrets s
   where s.owner_payment_method_id = m.id and s.processor_method_id = p_method and m.status = 'pending'
  returning m.owner_id into v_owner;
  if v_owner is null then return jsonb_build_object('ok', true, 'revoked', 0); end if;
  perform app.ntf_emit('staff_owner_debit_exception', 'owner', v_owner, 'setup_failed:' || p_method,
    jsonb_build_object('owner_id', v_owner, 'exception', 'mandate_revoked'));
  return jsonb_build_object('ok', true, 'revoked', 1, 'owner_id', v_owner);
end $$;
create function public.server_owner_debit_setup_failed(p_method text) returns jsonb
language sql security invoker set search_path = public, app as $$ select app.owner_debit_setup_failed(p_method) $$;

revoke execute on function app.owner_debit_setup_failed(text) from public, anon, authenticated;
grant execute on function app.owner_debit_setup_failed(text) to service_role;
do $$
declare f text;
begin
  foreach f in array array['server_owner_debit_claim(integer)', 'server_owner_debit_submitted(uuid,jsonb)', 'server_owner_debit_submit_error(uuid,text,text,boolean)',
    'server_owner_debit_poll(integer)', 'server_owner_debit_run_close()', 'server_owner_debit_to_payout(uuid,text,text)', 'server_owner_debit_setup_failed(text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- ================================================================ 5. the set-up email is live again
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6260: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.owner_debit_schedule(uuid,date,uuid,uuid,date)'::regprocedure,
  $o$-- REQ-689 (6050): no set-up email while bank debit cannot be set up (Stripe removed; Airwallex rebuild pending)$o$,
  $n$perform app.ntf_emit('owner_debit_setup_needed', 'owner_debit_notice', v_notice, 'sent', jsonb_build_object('owner_id', p_owner));$n$);

-- Every security definer function this migration made names pg_temp last in its search_path (99_r48sec_security).
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, coalesce((select substring(c from 'search_path=(.*)$') from unnest(p.proconfig) c where c like 'search_path=%'), 'public, app') as sp
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'app') and p.prosecdef and p.proname like 'owner_debit%'
              and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%' and c like '%pg_temp')
  loop
    execute format('alter function %s set search_path = %s, pg_temp', f.sig, f.sp);
  end loop;
end $$;
