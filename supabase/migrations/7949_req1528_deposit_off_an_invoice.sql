-- REQ-1528 (Jan 1 2027). The deposit only came off on the final statement, and issuing that emails the renter. An invoice made in Finance >
-- Invoices knew nothing of the deposit and asked for its full amount, on its card page too. Now an invoice for a booking can take the held
-- deposit off. A draft only plans it: no money moves, nobody is told, and that part of the deposit is not given back meanwhile. Sending the
-- invoice (or making its link) takes it off once, as a payment of the invoice, so the PDF, the email, the reminders and the card page ask
-- for what is left. Voiding that payment puts the money back on the deposit.
-- Tests: supabase/tests/99_r49fin_finance.sql (REQ-1528)

-- p: old and new texts in pairs; each old text is there once
create function pg_temp.patch_fn(p_fn regprocedure, variadic p text[]) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn); n integer; i integer;
begin
  for i in 1 .. cardinality(p) / 2 loop
    n := (length(d) - length(replace(d, p[2 * i - 1], ''))) / length(p[2 * i - 1]);
    if n <> 1 then raise exception '7949: % is there % times in %', p[2 * i - 1], n, p_fn; end if;
    d := replace(d, p[2 * i - 1], p[2 * i]);
  end loop;
  execute d;
end $$;

alter table partner_invoices add column deposit_cents bigint not null default 0 check (deposit_cents >= 0);
comment on column partner_invoices.deposit_cents is 'How much of the booking''s deposit this invoice takes off: planned while it is a draft, taken when it is sent (a payment with method deposit)';
alter table partner_invoice_payments drop constraint partner_invoice_payments_method_check;
alter table partner_invoice_payments add constraint partner_invoice_payments_method_check
  check (method in ('cheque', 'e_transfer', 'cash', 'bank_transfer', 'card', 'other', 'deposit'));
create unique index partner_invoice_payments_one_deposit on partner_invoice_payments (invoice_id) where method = 'deposit' and voided_at is null;

-- what of a booking's deposit an invoice can take off: money we have, less what was used, given back or planned on another draft
create function app.invoice_deposit_state(p_booking uuid, p_invoice uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  d deposits;
  v_left bigint := 0;
  v_drafts bigint := 0;
  v_due bigint := 0;
  v_why text;
begin
  select * into b from bookings where id = p_booking;
  select * into d from deposits where booking_id = p_booking;
  if d.id is null or d.status in ('pending', 'failed') then v_why := 'No deposit is held on this booking';
  elsif d.status = 'carried_forward' then v_why := 'The deposit moved to the next rental';
  elsif d.method = 'card_hold' and d.status <> 'captured' and d.status <> 'settled' then v_why := 'The deposit is a hold on the card, not money we have yet. It can come off once it is captured';
  elsif exists (select 1 from payments p where p.booking_id = p_booking and p.purpose = 'deposit' and p.kind = 'capture' and p.status <> 'succeeded'
                   and not exists (select 1 from payments q where q.booking_id = p_booking and q.purpose = 'deposit' and q.kind = 'capture' and q.status = 'succeeded')) then
    v_why := 'The bank has not finished taking the deposit yet';
  else
    v_left := d.amount_cents - d.applied_cents - d.released_cents;
    if d.method = 'card_hold' then v_left := least(v_left, d.captured_cents - d.applied_cents); end if;
    v_left := greatest(v_left, 0);
    select coalesce(sum(x.deposit_cents), 0) into v_drafts from partner_invoices x
     where x.booking_id = p_booking and x.status = 'draft' and x.id is distinct from p_invoice;
    v_due := least(app.booking_statement_due(p_booking), v_left);   -- charges already on the final statement are paid first
    if v_left = 0 then v_why := 'The whole deposit was already used or given back';
    elsif v_left <= v_due then v_why := 'The deposit is needed for the charges on the final statement';
    elsif v_left <= v_drafts + v_due then v_why := 'Another draft invoice already takes the deposit'; end if;
  end if;
  return jsonb_build_object('held_cents', v_left, 'available_cents', greatest(v_left - v_drafts - v_due, 0), 'why', v_why,
    'held_back_cents', coalesce(d.held_back_cents, 0), 'held_back_reason', d.held_back_reason, 'booking_number', b.booking_number,
    'over', b.status::text in ('returned', 'closed', 'cancelled', 'expired', 'no_show', 'declined'));
end $$;

-- sending a draft: the planned part of the deposit pays the invoice, once. The invoice row is locked by the caller
create function app.invoice_deposit_take(p_by uuid, p_id uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  i partner_invoices;
  s jsonb;
  d deposits;
begin
  select * into i from partner_invoices where id = p_id for update;
  if i.deposit_cents = 0 or exists (select 1 from partner_invoice_payments x where x.invoice_id = i.id and x.method = 'deposit') then return; end if;
  perform 1 from bookings where id = i.booking_id for update;
  select * into d from deposits where booking_id = i.booking_id for update;
  s := app.invoice_deposit_state(i.booking_id, i.id);
  if not coalesce((s ->> 'over')::boolean, false) then
    raise exception 'The car is not back yet on %: the deposit comes off after the return. Nothing was sent', s ->> 'booking_number' using errcode = '23514';
  end if;
  if i.deposit_cents > (s ->> 'available_cents')::bigint then
    raise exception 'Only % of the deposit is left, and this invoice takes off %. Change the deposit on the draft. Nothing was sent',
      app.fmt_money((s ->> 'available_cents')::bigint), app.fmt_money(i.deposit_cents) using errcode = '23514';
  end if;
  if i.deposit_cents > i.total_cents then raise exception 'The deposit taken off is more than the invoice' using errcode = '23514'; end if;
  insert into partner_invoice_payments (invoice_id, method, amount_cents, received_on, note, recorded_by)
  values (i.id, 'deposit', i.deposit_cents, app.today(), 'Taken off the deposit', p_by);
  insert into deposit_events (deposit_id, kind, amount_cents, payment_id, note, created_by)
  values (d.id, 'applied', i.deposit_cents, d.hold_payment_id, 'Taken off for invoice ' || i.invoice_number, p_by);
  update deposits set applied_cents = applied_cents + i.deposit_cents,
         held_back_cents = least(held_back_cents, amount_cents - applied_cents - i.deposit_cents - released_cents),
         held_back_reason = case when least(held_back_cents, amount_cents - applied_cents - i.deposit_cents - released_cents) > 0 then held_back_reason end,
         held_back_until = case when least(held_back_cents, amount_cents - applied_cents - i.deposit_cents - released_cents) > 0 then held_back_until end,
         status = case when applied_cents + i.deposit_cents + released_cents >= amount_cents then 'settled' else status end
   where id = d.id;
  perform app.partner_invoice_totals(i.id);
  perform app.log_booking_event(i.booking_id, 'adjusted', (select status::text from bookings where id = i.booking_id), (select status::text from bookings where id = i.booking_id), null,
    format('%s of the deposit taken off for invoice %s', app.fmt_money(i.deposit_cents), i.invoice_number), p_by, 'staff', jsonb_build_object('invoice_id', i.id));
end $$;

-- the deposit line of an invoice is voided: the money is the renter's deposit again
create function app.invoice_deposit_back(p_by uuid, p_payment uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  i partner_invoices;
  x partner_invoice_payments;
  d deposits;
begin
  select * into i from partner_invoices where id = (select invoice_id from partner_invoice_payments where id = p_payment) for update;
  select * into x from partner_invoice_payments where id = p_payment for update;
  if x.id is null or x.method <> 'deposit' or x.voided_at is not null then return; end if;
  perform 1 from bookings where id = i.booking_id for update;
  select * into d from deposits where booking_id = i.booking_id for update;
  if d.id is null or d.status not in ('held', 'captured', 'settled') or d.applied_cents < x.amount_cents then
    raise exception 'The deposit of this booking changed since: it cannot be put back here' using errcode = '23514';
  end if;
  update deposits set applied_cents = applied_cents - x.amount_cents, status = case when status = 'settled' then 'captured' else status end where id = d.id;
  insert into deposit_events (deposit_id, kind, amount_cents, payment_id, note, created_by)
  values (d.id, 'voided', x.amount_cents, d.hold_payment_id, 'Put back on the deposit: no longer taken off for invoice ' || i.invoice_number, p_by);
  perform app.log_booking_event(i.booking_id, 'adjusted', (select status::text from bookings where id = i.booking_id), (select status::text from bookings where id = i.booking_id), null,
    format('%s put back on the deposit: no longer taken off for invoice %s', app.fmt_money(x.amount_cents), i.invoice_number), p_by, 'staff', jsonb_build_object('invoice_id', i.id));
end $$;
revoke all on function app.invoice_deposit_state(uuid, uuid), app.invoice_deposit_take(uuid, uuid), app.invoice_deposit_back(uuid, uuid) from public, anon, authenticated;
grant execute on function app.invoice_deposit_state(uuid, uuid), app.invoice_deposit_take(uuid, uuid), app.invoice_deposit_back(uuid, uuid) to service_role;

select pg_temp.patch_fn('app.invoice_save(uuid,jsonb)'::regprocedure,
  E'  v_claim uuid;\n', E'  v_claim uuid;\n  v_dep bigint;\n  s jsonb;\n',
  E'  perform app.partner_invoice_totals(i.id);\n  return', $n$  perform app.partner_invoice_totals(i.id);
  -- 7949: the deposit it takes off. A draft saved by an older app, which does not name it, keeps what it had
  v_dep := case when p ? 'deposit_cents' then coalesce(nullif(p ->> 'deposit_cents', '')::bigint, 0) else i.deposit_cents end;
  if v_dep < 0 then raise exception 'The deposit taken off is $0 or more' using errcode = '22023'; end if;
  if v_dep > 0 then
    if i.booking_id is null then raise exception 'Add the booking number to take its deposit off' using errcode = '22023'; end if;
    s := app.invoice_deposit_state(i.booking_id, i.id);
    if v_dep > (s ->> 'available_cents')::bigint then
      raise exception '%', coalesce(s ->> 'why', format('Only %s of the deposit is left to take off', app.fmt_money((s ->> 'available_cents')::bigint))) using errcode = '23514';
    end if;
    if v_dep > (select total_cents from partner_invoices where id = i.id) then
      raise exception 'The deposit taken off is more than the invoice, %', app.fmt_money((select total_cents from partner_invoices where id = i.id)) using errcode = '23514';
    end if;
  end if;
  update partner_invoices set deposit_cents = v_dep where id = i.id;
  return$n$);

select pg_temp.patch_fn('app.invoice_send(uuid,jsonb)'::regprocedure,
  E'     where id = i.id returning * into i;\n  end if;', E'     where id = i.id returning * into i;\n    perform app.invoice_deposit_take(p_by, i.id);   -- 7949\n  end if;');

-- the newest layer answers for a void of the deposit's line first, then voids it as any payment
select pg_temp.patch_fn('app.partner_invoice_pay(uuid,jsonb)'::regprocedure,
  '  return app.partner_invoice_pay_', $n$  if nullif(p ->> 'void_payment', '') is not null and app.partner_invoice_may(p_by) then   -- 7949
    perform app.invoice_deposit_back(p_by, x.id) from partner_invoice_payments x
      where x.id = (p ->> 'void_payment')::uuid and x.invoice_id = (p ->> 'id')::uuid and x.method = 'deposit';
  end if;
  return app.partner_invoice_pay_$n$);

-- the invoice as every page, the PDF and the email read it: the deposit, and a draft's balance less the deposit it will take off
select pg_temp.patch_fn('app.partner_invoice_json(uuid)'::regprocedure,
  $o$'cards_on', app.card_payments_on())$o$, $n$'cards_on', app.card_payments_on(),
              'deposit_cents', case when i.status = 'draft' then i.deposit_cents
                                    else coalesce((select sum(x.amount_cents) from partner_invoice_payments x where x.invoice_id = i.id and x.method = 'deposit' and x.voided_at is null), 0) end,
              'balance_cents', greatest(i.total_cents - i.paid_cents - case when i.status = 'draft' then i.deposit_cents else 0 end, 0))$n$);

select pg_temp.patch_fn('app.invoices_read(uuid,jsonb)'::regprocedure,
  '  -- 7448 (REQ-978 edit 25)', $n$  -- 7949: what of a booking's deposit the editor can take off
  if nullif(btrim(p ->> 'deposit_for'), '') is not null then
    return coalesce((select app.invoice_deposit_state(b.id, nullif(p ->> 'invoice', '')::uuid) from bookings b where b.booking_number = upper(btrim(p ->> 'deposit_for'))), '{}'::jsonb);
  end if;
  -- 7448 (REQ-978 edit 25)$n$,
  $o$when i.status = 'void' then 0 else greatest(i.total_cents - i.paid_cents, 0) end, 'created_at'$o$,
  $n$when i.status = 'void' then 0 else greatest(i.total_cents - i.paid_cents - case when i.status = 'draft' then i.deposit_cents else 0 end, 0) end, 'created_at'$n$);

select pg_temp.patch_fn('app.invoice_email(uuid,text,text)'::regprocedure,
  $o$      'is_reminder', p_why$o$, $n$      'deposit_off', (j ->> 'deposit_cents')::bigint > 0, 'deposit_amount', app.fmt_money((j ->> 'deposit_cents')::bigint),
      'owes', (j ->> 'balance_cents')::bigint > 0, 'nothing_owed', (j ->> 'balance_cents')::bigint <= 0,
      'is_reminder', p_why$n$);

-- create_invoice: deposit_cents takes the deposit off; draft saves it and tells nobody; send_draft sends a saved one
select pg_temp.patch_fn('app.invoice_quick(uuid,jsonb)'::regprocedure,
  E'  v := app.invoice_save(p_by,', $n$  if nullif(p ->> 'send_draft', '') is not null then   -- 7949
    if p ?| array['draft', 'deposit_cents', 'lines', 'amount_cents', 'description'] then
      raise exception 'send_draft sends the draft as it was saved: leave the draft, the deposit and the lines out' using errcode = '22023';
    end if;
    select app.partner_invoice_json(i.id) into v from partner_invoices i where i.id::text = p ->> 'send_draft' and i.booking_id = b.id and i.partner_id is null and i.status = 'draft';
    if v is null then raise exception 'There is no draft invoice % on %', p ->> 'send_draft', b.booking_number using errcode = 'P0002'; end if;
    v_email := v ->> 'to_email';
  else
  v := app.invoice_save(p_by,$n$,
  $o$'due_on', p ->> 'due_on', 'notes', p ->> 'notes',$o$, $n$'due_on', p ->> 'due_on', 'notes', p ->> 'notes', 'deposit_cents', p -> 'deposit_cents',$n$,
  E'coalesce((p ->> \'hst\')::boolean, true))) end));\n', $n$coalesce((p ->> 'hst')::boolean, true))) end));
  end if;
  if coalesce(nullif(p ->> 'draft', '')::boolean, false) and nullif(p ->> 'send_draft', '') is null then
    return jsonb_build_object('ok', true, 'draft', true, 'id', v ->> 'id', 'booking_number', b.booking_number, 'total_cents', (v ->> 'total_cents')::bigint,
      'deposit_cents', (v ->> 'deposit_cents')::bigint, 'balance_cents', (v ->> 'balance_cents')::bigint, 'emailed', false);
  end if;
$n$,
  $o$'total_cents', (v ->> 'total_cents')::bigint,
    'due_on'$o$, $n$'total_cents', (v ->> 'total_cents')::bigint, 'deposit_cents', (v ->> 'deposit_cents')::bigint, 'balance_cents', (v ->> 'balance_cents')::bigint,
    'due_on'$n$);

-- a draft that takes the deposit off keeps that money from being given back. The newest layer, so every check reads it
select pg_temp.patch_fn('app.deposit_blockers(uuid)'::regprocedure,
  '  select app.deposit_blockers_pre', $n$  select coalesce((select jsonb_build_array(jsonb_build_object('kind', 'invoice', 'label', -- 7949
      format('A draft invoice takes %s of it off: send the invoice, or void the draft', app.fmt_money(sum(i.deposit_cents)))))
      from partner_invoices i where i.booking_id = p_booking and i.status = 'draft' and i.deposit_cents > 0
     having sum(i.deposit_cents) > 0 and app.deposit_held_cents(p_booking) > 0), '[]'::jsonb)
    || app.deposit_blockers_pre$n$);

-- the deposit was recorded by mistake, but it already paid an invoice: that line goes first, or the invoice stays paid with money nobody has
select pg_temp.patch_fn('app.void_manual_payment(uuid,uuid,text)'::regprocedure,
  '  r := app.void_manual_payment_pre', $n$  if m.covers = 'deposit' and exists (select 1 from partner_invoices i join partner_invoice_payments x on x.invoice_id = i.id
      where i.booking_id = m.booking_id and x.method = 'deposit' and x.voided_at is null) then   -- 7949
    raise exception 'An invoice already took this deposit off: void that line on the invoice first' using errcode = '23514';
  end if;
  r := app.void_manual_payment_pre$n$);

-- the renter's trip: the deposit says it paid charges, so the invoice is in that list
select pg_temp.patch_fn('public.server_renter_after_trip(uuid,uuid)'::regprocedure,
  $o$and (l.statement_id is not null or l.payment_id is not null) and l.charge_type <> 'deposit'), '[]'::jsonb),$o$,
  $n$and (l.statement_id is not null or l.payment_id is not null) and l.charge_type <> 'deposit'), '[]'::jsonb)
     || coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'type', 'invoice', 'label', 'Invoice ' || i.invoice_number, 'cents', x.amount_cents, 'on', x.recorded_at,
           'from_deposit_cents', x.amount_cents, 'paid', true) order by x.recorded_at)
         from partner_invoice_payments x join partner_invoices i on i.id = x.invoice_id
        where i.booking_id = b.id and i.status = 'sent' and x.method = 'deposit' and x.voided_at is null), '[]'::jsonb),$n$);
