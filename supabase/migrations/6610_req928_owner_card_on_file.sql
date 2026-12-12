-- 6610_req928_owner_card_on_file.sql
-- REQ-928 (Dec 7 2026, Abbas: "Owners should be able to get charged by a card on file as well."; Dec 12: build it through
-- Airwallex behind the card switch, save the card through a consent, then charge the owner's invoices).
--
-- 1. app.owner_card: the owner's card on file. Only a card saved on Airwallex (an owner_payment_method_secrets row whose
--    processor is not the closed Stripe account): the consent id (cst_...) and the Airwallex customer.
-- 2. public.server_owner_card_save: Account > Banking > Save a card. The owner confirms a zero-dollar Airwallex payment with
--    "save for later" (merchant initiated, unscheduled); the web reads the payment again and saves its consent here. An
--    earlier card of the owner is revoked (one card on file). Invoices of the owner's own bookings that wait to be paid get
--    the Admin To do at once.
-- 3. app.owner_use_bill: an owner-use invoice is charged to the card on file when there is no Airwallex bank debit (the
--    debit stays first: it runs by itself). Nothing is charged by the database: it raises the Admin To do
--    "owner_card_charge" (Admin > Today, one tap), and the owner is told the card is being charged (owner_use_charges, 'card').
-- 4. The charge, Admin only, one charge only (ops_do owner_card_charge_begin, server_owner_card_charge_finish): begin locks
--    the invoice, refuses a paid, void, credit or payout invoice and a second charge while one is under way, and gives the
--    attempt its one Airwallex key; the web charges the consent with that key (a repeat finds the same payment); finish
--    records the payment on the invoice (app.record_owner_invoice_payment) or the decline (the owner is asked to pay from the
--    link). Cards off (the Airwallex switch): begin refuses, and owner_use_bill never picks the card.
-- 5. The To do closes when the invoice is paid or void (owner_invoice_tasks_close) and when begin finds nothing to collect.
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
  if position(p_old in d) = 0 then raise exception '6610: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the card on file
create function app.owner_card(p_owner uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('id', m.id, 'brand', m.brand_or_bank, 'last4', m.last4, 'customer_id', s.processor_customer_id,
                            'consent_id', s.processor_method_id, 'saved_at', m.created_at)
    from owner_payment_methods m join owner_payment_method_secrets s on s.owner_payment_method_id = m.id
   where m.owner_id = p_owner and m.kind = 'card' and m.status = 'active' and s.processor <> 'stripe'
     and nullif(s.processor_customer_id, '') is not null and nullif(s.processor_method_id, '') is not null
   order by m.is_default desc, m.created_at desc limit 1
$$;
comment on function app.owner_card(uuid) is 'REQ-928: the owner''s card on file, saved on Airwallex (a consent). Never a card of the closed Stripe account.';

-- ================================================================ 3 (used by 2). the Admin To do
create function app.owner_card_todo(p_invoice uuid) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  i owner_invoices;
  c jsonb;
begin
  select * into i from owner_invoices where id = p_invoice;
  if i.id is null or i.balance_cents <= 0 or i.status not in ('issued', 'failed', 'in_arrears') or i.kind = 'credit_note' or i.collect_by = 'payout' then return null; end if;
  c := app.owner_card(i.owner_id);
  if c is null or not app.card_payments_on() then return null; end if;
  return app.raise_task(p_type => 'owner_card_charge',
    p_title => left(format('Charge %s to the owner''s card ending %s (invoice %s)', app.fmt_money(i.balance_cents), coalesce(c ->> 'last4', '----'), i.invoice_number), 200),
    p_detail => 'The owner has a card on file. Charge it here or on the invoice page. One charge only: a second press finds the same payment.',
    p_owner => i.owner_id, p_vehicle => i.vehicle_id, p_related_table => 'owner_invoices', p_related_id => i.id,
    p_dedupe => 'owner_card_charge:' || i.id, p_queue => 'admin', p_priority => 'high');
end $$;

-- ================================================================ 2. saving the card
create function app.owner_card_save(p_owner uuid, p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_consent text := nullif(btrim(coalesce(p ->> 'consent_id', '')), '');
  v_customer text := nullif(btrim(coalesce(p ->> 'customer_id', '')), '');
  v_id uuid;
  v_old integer;
  x owner_invoices;
  v_todos integer := 0;
begin
  if p_owner is null then raise exception 'Not an owner account' using errcode = '42501'; end if;
  if coalesce(p ->> 'status', '') <> 'succeeded' then raise exception 'The card was not confirmed: nothing was saved' using errcode = '22023'; end if;
  if v_consent is null or v_customer is null then raise exception 'The card was confirmed but not saved for later: try again' using errcode = '22023'; end if;
  perform 1 from owners where id = p_owner for update;
  select m.id into v_id from owner_payment_methods m join owner_payment_method_secrets s on s.owner_payment_method_id = m.id
   where m.owner_id = p_owner and m.kind = 'card' and m.status = 'active' and s.processor_method_id = v_consent;
  if v_id is not null then return jsonb_build_object('saved', true, 'repeat', true, 'method_id', v_id); end if;
  update owner_payment_methods set status = 'revoked', is_default = false
   where owner_id = p_owner and kind = 'card' and status in ('active', 'pending');
  get diagnostics v_old = row_count;
  v_id := app.record_owner_payment_method(p_owner, p_by, jsonb_build_object('kind', 'card', 'brand_or_bank', nullif(p ->> 'brand', ''), 'last4', nullif(p ->> 'last4', ''),
            'processor_customer_id', v_customer, 'processor_method_id', v_consent));
  update owner_payment_method_secrets set processor = coalesce(nullif(p ->> 'processor', ''), 'airwallex'),
         raw = jsonb_build_object('intent_id', p ->> 'intent_id', 'saved_by', 'owner_card_setup')
   where owner_payment_method_id = v_id;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'owner_card_saved', 'owners', p_owner::text, jsonb_build_object('method_id', v_id, 'brand', p ->> 'brand', 'last4', p ->> 'last4', 'replaced', v_old));
  -- own-booking invoices waiting to be paid now: the card is charged for them too (by the Admin To do)
  for x in select * from owner_invoices where owner_id = p_owner and owner_use_booking_id is not null and status in ('issued', 'failed', 'in_arrears')
             and balance_cents > 0 and collect_by = 'bank_debit' and kind <> 'credit_note'
             and not exists (select 1 from owner_debit_attempts a where a.owner_invoice_id = owner_invoices.id and a.status in ('scheduled', 'submitting', 'processing')) loop
    if app.owner_card_todo(x.id) is not null then v_todos := v_todos + 1; end if;
  end loop;
  return jsonb_build_object('saved', true, 'method_id', v_id, 'replaced', v_old, 'todos', v_todos);
end $$;

create function public.server_owner_card_save(p_by uuid, p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$
  -- the signed-in owner; the webhook (no person) names the owner the payment was made for (its metadata, read again from Airwallex)
  select app.owner_card_save(case when p_by is not null then app.portal_owner_id(p_by) else nullif(p ->> 'owner_id', '')::uuid end, p_by, p) $$;
revoke all on function public.server_owner_card_save(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.server_owner_card_save(uuid, jsonb) to service_role;

-- the setup facts the web needs (the Airwallex customer is found or made by the web; never a Stripe customer id)
create function public.server_owner_card_facts(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  o owners;
  c jsonb;
begin
  select * into o from owners where id = app.portal_owner_id(p_by);
  c := app.owner_card(o.id);
  return jsonb_build_object('owner_id', o.id, 'name', coalesce(o.corporation_name, o.legal_name), 'email', o.email, 'cards_on', app.card_payments_on(),
    'card', case when c is null then null else jsonb_build_object('brand', c ->> 'brand', 'last4', c ->> 'last4', 'saved_at', c ->> 'saved_at') end);
end $$;
revoke all on function public.server_owner_card_facts(uuid) from public, anon, authenticated;
grant execute on function public.server_owner_card_facts(uuid) to service_role;

-- ================================================================ 3. owner-use charges: the card on file when there is no Airwallex debit
select pg_temp.patch_fn('app.owner_use_bill(uuid, uuid, timestamptz)'::regprocedure,
  $o$   where false -- 6266: no owner card is saved since Stripe closed (REQ-689); a card pays from the invoice's pay link
     and mth.owner_id = i.owner_id and mth.kind = 'card' and mth.status = 'active'$o$,
  $n$   where mth.owner_id = i.owner_id and mth.kind = 'card' and mth.status = 'active' and sec.processor <> 'stripe' -- REQ-928 (6610): an Airwallex card$n$);
select pg_temp.patch_fn('app.owner_use_bill(uuid, uuid, timestamptz)'::regprocedure,
  $o$  if i.balance_cents > 0 and app.owner_debit_block(i.id) is null and c.id is not null then
    insert into owner_debit_attempts (owner_invoice_id, owner_id, attempt_no, debit_on, amount_cents, idempotency_key, bank_last4, immediate, method_kind,
                                      processor_customer_id, processor_method_id)
    values (i.id, i.owner_id, 1, v_today, i.balance_cents, 'owner-use:' || gen_random_uuid(), c.last4, true, 'card', c.processor_customer_id, c.processor_method_id);
    v_state := 'card';$o$,
  $n$  if i.balance_cents > 0 and app.owner_debit_block(i.id) is null and c.id is not null and app.card_payments_on()
     and not (m is not null and s.owner_debit_enabled and app.owner_debit_awx(i.owner_id)) then
    -- REQ-928 (6610): an Admin charges the card on file from the To do (one charge, ops_do owner_card_charge_begin)
    update owner_invoices set payment_method = 'card' where id = i.id;
    perform app.owner_card_todo(i.id);
    v_state := 'card';$n$);

-- ================================================================ 4. the charge
create function app.owner_card_charge_begin(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  i owner_invoices;
  c jsonb;
  a owner_debit_attempts;
begin
  if not app.user_is_admin(p_by) then raise exception 'Only an Admin charges an owner''s card' using errcode = '42501'; end if;
  select * into i from owner_invoices
   where id::text = p ->> 'invoice' or invoice_number = upper(btrim(coalesce(p ->> 'invoice', ''))) for update;
  if i.id is null then raise exception 'Invoice not found' using errcode = 'P0002'; end if;
  if not app.card_payments_on() then raise exception 'Card payments are off (Program settings): nothing was charged' using errcode = '23514'; end if;
  -- a charge already under way: the same attempt and key (the web finds the same Airwallex payment, never a second one)
  select * into a from owner_debit_attempts where owner_invoice_id = i.id and method_kind = 'card' and status in ('submitting', 'processing')
   order by attempt_no desc limit 1;
  if a.id is not null then
    return jsonb_build_object('attempt_id', a.id, 'amount_cents', a.amount_cents, 'customer_id', a.processor_customer_id, 'consent_id', a.processor_method_id,
      'idempotency_key', a.idempotency_key, 'invoice_number', i.invoice_number, 'owner_id', i.owner_id, 'repeat', true);
  end if;
  if i.status not in ('issued', 'failed', 'in_arrears') or i.kind = 'credit_note' or i.balance_cents <= 0 or i.collect_by = 'payout' then
    update tasks set status = 'cancelled', completion_note = coalesce(completion_note, 'Nothing left to charge on this invoice')
     where related_id = i.id and task_type = 'owner_card_charge' and status in ('open', 'in_progress', 'waiting');
    raise exception 'Invoice % has nothing to charge (status %, balance %)', i.invoice_number, i.status, app.fmt_money(greatest(i.balance_cents, 0)) using errcode = '23514';
  end if;
  if exists (select 1 from owner_debit_attempts x where x.owner_invoice_id = i.id and x.status in ('scheduled', 'submitting', 'processing')) then
    raise exception 'A bank debit of invoice % is scheduled or under way: it collects the invoice', i.invoice_number using errcode = '23514';
  end if;
  if exists (select 1 from payments x where x.owner_invoice_id = i.id and x.status = 'pending') then
    raise exception 'A payment of invoice % is still processing: wait for it', i.invoice_number using errcode = '23514';
  end if;
  c := app.owner_card(i.owner_id);
  if c is null then raise exception 'The owner has no card on file: send the invoice''s pay link instead' using errcode = '23514'; end if;
  insert into owner_debit_attempts (owner_invoice_id, owner_id, attempt_no, debit_on, amount_cents, status, idempotency_key, bank_last4, immediate, method_kind,
                                    processor_customer_id, processor_method_id, submitted_at)
  values (i.id, i.owner_id, coalesce((select max(x.attempt_no) from owner_debit_attempts x where x.owner_invoice_id = i.id), 0) + 1, app.local_date(now()),
          i.balance_cents, 'submitting', 'owner-card:' || gen_random_uuid(), c ->> 'last4', true, 'card', c ->> 'customer_id', c ->> 'consent_id', now())
  returning * into a;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'owner_card_charge', 'owner_invoices', i.id::text, jsonb_build_object('attempt_id', a.id, 'amount_cents', a.amount_cents, 'last4', a.bank_last4));
  return jsonb_build_object('attempt_id', a.id, 'amount_cents', a.amount_cents, 'customer_id', a.processor_customer_id, 'consent_id', a.processor_method_id,
    'idempotency_key', a.idempotency_key, 'invoice_number', i.invoice_number, 'owner_id', i.owner_id, 'repeat', false);
end $$;

-- the result from Airwallex (the web read the payment again): recorded once whatever calls it (the Admin's tap, the webhook)
create function app.owner_card_charge_finish(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a owner_debit_attempts;
  i owner_invoices;
  r jsonb;
  v_status text := p ->> 'status';
begin
  select * into a from owner_debit_attempts where id = nullif(p ->> 'attempt_id', '')::uuid and method_kind = 'card' for update;
  if a.id is null then raise exception 'Not a card charge of an owner invoice' using errcode = 'P0002'; end if;
  if a.status in ('succeeded', 'canceled') then return jsonb_build_object('status', a.status, 'repeat', true); end if;
  -- a decline recorded first and then a success of the same payment (two presses, the webhook): the payment wins, never lost
  if a.status = 'failed' and not (v_status = 'succeeded' and a.processor_intent_id is not distinct from nullif(p ->> 'intent_id', '')) then
    return jsonb_build_object('status', a.status, 'repeat', true);
  end if;
  if v_status not in ('succeeded', 'failed', 'pending') then raise exception 'Unknown charge status %', v_status using errcode = '22023'; end if;
  if nullif(p ->> 'intent_id', '') is null then raise exception 'A charge result needs its Airwallex payment id' using errcode = '22023'; end if;
  if v_status = 'pending' then
    update owner_debit_attempts set processor_intent_id = p ->> 'intent_id', last_checked_at = now(), updated_at = now() where id = a.id;
    return jsonb_build_object('status', 'pending');
  end if;
  select * into i from owner_invoices where id = a.owner_invoice_id for update;
  if v_status = 'succeeded' then
    r := app.record_owner_invoice_payment(i.id, jsonb_build_object('status', 'succeeded', 'method', 'card', 'amount_cents', coalesce((p ->> 'amount_cents')::bigint, a.amount_cents),
           'currency', 'cad', 'processor', jsonb_build_object('processor', 'airwallex', 'payment_id', p ->> 'intent_id', 'charge_id', p ->> 'charge_id',
           'customer_id', a.processor_customer_id, 'method_id', a.processor_method_id), 'card', jsonb_build_object('brand', p ->> 'brand', 'last4', coalesce(p ->> 'last4', a.bank_last4)),
           'save_method', false), null);
    update owner_debit_attempts set status = 'succeeded', processor_intent_id = p ->> 'intent_id', payment_id = nullif(r ->> 'payment_id', '')::uuid,
           settled_at = now(), updated_at = now() where id = a.id;
    update tasks set status = 'done', completed_at = now(), completion_note = 'Charged to the card on file'
     where related_id = i.id and task_type = 'owner_card_charge' and status in ('open', 'in_progress', 'waiting', 'cancelled');
    return jsonb_build_object('status', 'succeeded', 'invoice_status', r ->> 'invoice_status', 'payment_id', r ->> 'payment_id');
  end if;
  update owner_debit_attempts set status = 'failed', processor_intent_id = p ->> 'intent_id', failure_code = left(p ->> 'error_code', 100),
         failure_message = left(coalesce(p ->> 'error', 'The card was declined'), 300), settled_at = now(), updated_at = now() where id = a.id;
  update tasks set status = 'cancelled', completion_note = left('The card was declined: ' || coalesce(p ->> 'error', ''), 300)
   where related_id = i.id and task_type = 'owner_card_charge' and status in ('open', 'in_progress', 'waiting');
  -- the owner pays from the link (an owner-use invoice: its own notice; any other: the invoice stays open with its link)
  if i.owner_use_booking_id is not null and i.balance_cents > 0 then
    update owner_invoices set owner_use_state = 'pay_now', owner_use_reminded_at = now() where id = i.id;
    perform app.owner_use_notify(i.id, 'pay_now', 'card_failed:' || a.id);
  end if;
  insert into audit_log (action, entity_table, entity_id, after)
  values ('owner_card_charge_failed', 'owner_invoices', i.id::text, jsonb_build_object('attempt_id', a.id, 'error', p ->> 'error'));
  return jsonb_build_object('status', 'failed', 'error', coalesce(p ->> 'error', 'The card was declined'));
end $$;

create function public.server_owner_card_charge_finish(p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.owner_card_charge_finish(p) $$;
revoke all on function public.server_owner_card_charge_finish(jsonb) from public, anon, authenticated;
grant execute on function public.server_owner_card_charge_finish(jsonb) to service_role;

-- the invoice page: the owner's card, to show the button
create function app.owner_card_of_invoice(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare i owner_invoices; c jsonb;
begin
  if not app.user_is_admin(p_by) then return null; end if;
  select * into i from owner_invoices where id::text = p ->> 'id' or invoice_number = upper(btrim(coalesce(p ->> 'id', '')));
  c := app.owner_card(i.owner_id);
  if c is null or not app.card_payments_on() then return null; end if;
  return jsonb_build_object('brand', c ->> 'brand', 'last4', c ->> 'last4',
    'under_way', exists (select 1 from owner_debit_attempts a where a.owner_invoice_id = i.id and a.method_kind = 'card' and a.status in ('submitting', 'processing')));
end $$;

-- ================================================================ 4. the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6610;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call in ('ops_do', 'admin_do') and p_name = 'owner_card_charge_begin' then
    perform app.door_begin(p_user, p_aal);
    return app.owner_card_charge_begin(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  if p_call in ('ops_read', 'admin_read') and p_name = 'owner_card_of_invoice' then
    perform app.door_begin(p_user, p_aal);
    return app.owner_card_of_invoice(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre6610(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6610(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre6610(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre6610(uuid, text, text, text, jsonb) to service_role;

-- ================================================================ 5. the To do closes with the invoice
select pg_temp.patch_fn('app.owner_invoice_tasks_close()'::regprocedure,
  $o$task_type in ('collect_upfront', 'debit_failed', 'arrears')$o$,
  $n$task_type in ('collect_upfront', 'debit_failed', 'arrears', 'owner_card_charge')$n$);

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'app'::regnamespace
            and p.proname in ('owner_card', 'owner_card_todo', 'owner_card_save', 'owner_card_charge_begin', 'owner_card_charge_finish', 'owner_card_of_invoice') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
