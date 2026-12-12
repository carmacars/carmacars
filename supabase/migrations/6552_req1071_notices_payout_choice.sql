-- 6552 (REQ-1071, owner Dec 12 2026 11:02Z: "Make sure any relevant emails or notifications or texts that have to be mapped
-- out or adjusted due to all of the changes does get done as well."). Since 6613 (REQ-1056) an owner can choose to pay
-- their invoices first and get the full payout (owners.payout_invoice_choice = 'pay_first'). Three owner emails still told
-- such an owner that an unpaid invoice comes off the next statement, and the statement email said the payout is paid on
-- the payout day while it waits for the open invoices. For an owner on pay_first:
--   1. owner_use_charges (app.owner_use_notify): "deducted from your next statement" becomes "your payout waits until it is paid".
--   2. owner_insurance_late_fee (app.owner_insurance_late_notify, Late Fee added): the same.
--   3. owner_statement_ready (app.notification_payload, wrapped as 6441 did): when the statement was built with pay_first and
--      an invoice is still open, the payout line says it is paid once the open invoices are paid.
-- Owners on deduct (the default) get the same words as before. The choice is read with to_jsonb, so this migration and the
-- functions it changes do not depend on running after 6613. No applied migration is edited. SCHEMA_MARKER 6552.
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
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6552: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- true when the owner pays their invoices first (6613); false before 6613 and for owners on deduct
create function app.owner_pays_invoices_first(p_owner uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select to_jsonb(o) ->> 'payout_invoice_choice' = 'pay_first' from owners o where o.id = p_owner), false)
$$;
revoke all on function app.owner_pays_invoices_first(uuid) from public, anon, authenticated;
grant execute on function app.owner_pays_invoices_first(uuid) to service_role;

-- ================================================================ 1. owner_use_charges
select pg_temp.patch_fn('app.owner_use_notify(uuid, text, text)'::regprocedure,
  $o$  perform app.emit_event('owner_use_charges', 'owner_invoice', i.id,$o$,
  $n$  if app.owner_pays_invoices_first(i.owner_id) then
    v_title := replace(v_title, 'will be deducted from your next statement', 'is due: your payout waits until it is paid');
    v_how := regexp_replace(v_how, 'If it is not paid by .+, it is deducted from your next statement\.',
      'You chose to pay invoices first, so your payout waits until it is paid.');
    v_how := replace(v_how, 'was not paid, so it comes off your next statement as its own line. There is nothing to do. You can still pay it from the link before the statement.',
      'is not paid yet. Please pay it from the link. You chose to pay invoices first, so your payout waits until it is paid.');
  end if;
  perform app.emit_event('owner_use_charges', 'owner_invoice', i.id,$n$);

-- ================================================================ 2. owner_insurance_late_fee, Late Fee added
select pg_temp.patch_fn('app.owner_insurance_late_notify(uuid, text)'::regprocedure,
  $o$'late_how', 'The unpaid insurance and the Late Fee are deducted from your next statement, as two separate lines. There is nothing to do. You can also pay the invoice now from its page.',$o$,
  $n$'late_how', case when app.owner_pays_invoices_first(i.owner_id)
        then 'Please pay the invoice from its page. You chose to pay invoices first, so your payout waits until it is paid.'
        else 'The unpaid insurance and the Late Fee are deducted from your next statement, as two separate lines. There is nothing to do. You can also pay the invoice now from its page.' end,$n$);

-- ================================================================ 3. owner_statement_ready
alter function app.notification_payload(text, app_events, jsonb) rename to ntf_payload_pre6552;
create function app.notification_payload(p_code text, p_event app_events, p_to jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb := app.ntf_payload_pre6552(p_code, p_event, p_to);
  st owner_statements;
  v_open integer;
begin
  if p_code = 'owner_statement_ready' then
    select * into st from owner_statements where id = p_event.entity_id;
    if st.id is not null and st.payout_cents > 0 and to_jsonb(st) ->> 'invoice_choice' = 'pay_first' then
      select count(*) into v_open from app.owner_open_for_payout(st.owner_id);
      if v_open > 0 then
        x := x || jsonb_build_object('payout_label', 'Payout after your invoices',
          'payout_summary', app.fmt_money(st.payout_cents) || ' is paid to your account once your open invoices are paid. You chose to pay them first.');
      end if;
    end if;
  end if;
  return x;
end $$;
select pg_temp.copy_grants('app.notification_payload(text, app_events, jsonb)'::regprocedure, 'app.ntf_payload_pre6552(text, app_events, jsonb)'::regprocedure);
