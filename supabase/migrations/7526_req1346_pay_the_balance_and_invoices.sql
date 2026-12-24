-- 7526: REQ-1346, anything owed has a way to pay it.
--
-- 1. Charges after the return (a toll, fuel, extra kilometres) were owed on returned and closed bookings with no Pay button:
--    the renter's only way was the emailed link, which ends after 7 days. renter_balance now gives them (later_cents) and
--    renter_balance_payreq makes their link (p_covers 'later'). Not while a deposit still waits to be settled (the deposit pays
--    them first) or a charge of the saved card runs. The emailed link stays valid; the payment is asked again just before the
--    money is taken, so two open links never charge twice.
-- 2. An invoice of its own (0547, 6461) has its pay page; now the renter it was sent to finds it on the booking and under
--    their trips. Only an invoice addressed to that renter (their email or their name): one for an insurer or another
--    company about the same booking is never shown.
-- 3. A fee on an expired or cancelled booking is an invoice of its own: app.invoice_quick makes and sends one for a booking
--    in one step and answers its pay link (the Money tab and the connector's create_invoice).
-- No live row is changed here. SCHEMA_MARKER 7526.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7526: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the charges after the return
create function app.booking_later_payable(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when b.booking_type::text = 'owner' or b.status::text not in ('returned', 'closed')
                or exists (select 1 from deposits d where d.booking_id = b.id and d.status in ('held', 'captured'))
                or exists (select 1 from payments p where p.booking_id = b.id and p.purpose in ('post_rental', 'deposit') and p.status = 'pending')
              then 0 else app.booking_balance_open(b.id) end
    from bookings b where b.id = p_booking
$$;

-- the invoices sent to this renter that still owe something (all, or one booking's)
create function app.renter_invoices_open(p_user uuid, p_booking uuid default null) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('invoice_number', i.invoice_number, 'booking_number', (select b.booking_number from bookings b where b.id = i.booking_id),
           'balance_cents', i.total_cents - i.paid_cents, 'due_on', i.due_on, 'overdue', app.partner_invoice_state(i) = 'overdue',
           'what', (select l.description from partner_invoice_lines l where l.invoice_id = i.id order by l.sort limit 1), 'path', '/pay/invoice/' || i.view_token) order by i.due_on nulls last, i.created_at), '[]'::jsonb)
    from partner_invoices i join renters r on r.id = i.renter_id join users u on u.id = r.user_id
   where r.user_id = p_user and i.partner_id is null and i.owner_id is null and i.status = 'sent' and i.total_cents > i.paid_cents
     and (p_booking is null or i.booking_id = p_booking)
     and (lower(btrim(coalesce(i.to_email, ''))) in (lower(u.email), lower(r.email)) or lower(btrim(i.to_name)) = lower(btrim(r.legal_name)))
$$;

-- what the renter still owes after their trips, for the page of their trips: later charges by booking, and their invoices
create function public.renter_owed(p_by uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('invoices', app.renter_invoices_open(p_by),
    'trips', coalesce((select jsonb_agg(jsonb_build_object('booking_number', t.booking_number, 'cents', t.cents) order by t.return_at desc)
       from (select b.booking_number, b.return_at, app.booking_later_payable(b.id) as cents from bookings b join renters r on r.id = b.renter_id
              where r.user_id = p_by and b.status::text in ('returned', 'closed')) t where t.cents > 0), '[]'::jsonb))
$$;

create or replace function public.renter_balance(p_booking uuid, p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_booking_renter(p_booking, p_by);
  return jsonb_build_object('balance_cents', case when (select status::text from bookings where id = p_booking) in ('closed', 'cancelled', 'expired', 'no_show') then 0 else app.booking_part_open(p_booking, 'balance') end,
    'later_cents', app.booking_later_payable(p_booking), 'credit_cents', app.booking_credit_cents(p_booking), 'invoices', app.renter_invoices_open(p_by, p_booking),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('description', coalesce(li.description, f.label), 'amount_cents', li.amount_cents, 'hst_cents', li.hst_cents) order by li.created_at)
                        from booking_line_items li join fee_types f on f.code = li.charge_type
                       where li.booking_id = p_booking and li.stage = 'booking' and li.voided_at is null and li.charged_to_renter), '[]'::jsonb));
end $$;

create function public.renter_later_payreq(p_booking uuid, p_by uuid, p_token_sha256 text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_open bigint;
  v_id uuid;
begin
  perform app.assert_booking_renter(p_booking, p_by);
  select * into b from bookings where id = p_booking for update;
  v_open := app.booking_later_payable(b.id);
  if v_open <= 0 then raise exception 'Nothing is owing on this booking' using errcode = '23514'; end if;
  if p_token_sha256 !~ '^[0-9a-f]{64}$' then raise exception 'The link token is missing' using errcode = '22023'; end if;
  -- the renter's own earlier link; the one sent by email stays (asked again before it takes money)
  update payment_requests set status = 'cancelled', last_error = coalesce(last_error, 'Replaced by a newer pay link')
   where booking_id = b.id and status = 'open' and kind = 'charge' and covers = 'later' and created_by = p_by;
  insert into payment_requests (booking_id, renter_id, kind, covers, amount_cents, reason, token_sha256, channel, expires_at, created_by)
  values (b.id, b.renter_id, 'charge', 'later', v_open, 'Charges after the rental', p_token_sha256, 'link', now() + interval '2 hours', p_by)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'kind', 'charge', 'covers', 'later', 'amount_cents', v_open, 'booking_id', b.id, 'booking_number', b.booking_number,
    'renter', (select jsonb_build_object('id', r.id, 'legal_name', r.legal_name, 'email', coalesce(r.email, u.email), 'mobile', r.mobile,
                 'customer_id', (select sc.processor_customer_id from payment_methods pm join payment_method_secrets sc on sc.payment_method_id = pm.id
                                  where pm.renter_id = r.id and sc.processor_customer_id is not null order by pm.created_at desc limit 1))
                 from renters r left join users u on u.id = r.user_id where r.id = b.renter_id));
end $$;

-- A link for the charges on the statements (the renter's own, or the one sent by itself) never takes more than is still owed.
-- So does one staff made for no more than the statements asked then (on_statement, kept when the link is made). One above that
-- is for something not on a statement yet: as before.
create function app.payreq_later_checked(q payment_requests) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select q.kind = 'charge' and q.covers = 'later' and (q.created_by is null or q.on_statement or app.is_booking_renter(q.booking_id, q.created_by))
$$;
select pg_temp.patch_fn('public.server_payreq_still_owed(uuid)'::regprocedure,
  $o$  if q.kind <> 'charge' or q.covers not in ('rental', 'fees', 'balance') or q.status = 'paid' then$o$,
  $n$  if app.payreq_later_checked(q) and q.status <> 'paid' then
    v_owed := app.booking_balance_open(q.booking_id);
    if q.status <> 'open' then return jsonb_build_object('ok', false, 'message', 'This pay link was cancelled: nothing was charged. Your booking page shows what is owed.'); end if;
    if q.amount_cents > v_owed or exists (select 1 from payments p where p.booking_id = q.booking_id and p.purpose = 'post_rental' and p.status = 'pending') then
      return jsonb_build_object('ok', false, 'owed_cents', v_owed, 'message', case when v_owed <= 0 then 'These charges are already paid: nothing was charged.'
        else 'What you owe has changed: nothing was charged. Your booking page shows what is owed now.' end);
    end if;
    return jsonb_build_object('ok', true, 'owed_cents', v_owed);
  end if;
  if q.kind <> 'charge' or q.covers not in ('rental', 'fees', 'balance') or q.status = 'paid' then$n$);
select pg_temp.patch_fn('public.server_payreq_void_overpaying(uuid)'::regprocedure,
  $o$and covers in ('rental', 'fees', 'balance')$o$, $n$and (covers in ('rental', 'fees', 'balance') or app.payreq_later_checked(payment_requests))$n$);

-- while the renter has their own pay page open, the saved card is not charged for the same thing
select pg_temp.patch_fn('public.server_balance_next(uuid)'::regprocedure,
  $o$  -- a balance older than the automatic limit when first seen$o$,
  $n$  if exists (select 1 from payment_requests q where q.booking_id = b.id and q.kind = 'charge' and q.covers = 'later' and q.status = 'open'
              and q.created_at > now() - interval '30 minutes' and app.is_booking_renter(b.id, q.created_by)) then
    return jsonb_build_object('action', 'wait', 'open_cents', v_open);
  end if;
  -- a balance older than the automatic limit when first seen$n$);

-- ================================================================ 2. an invoice for a booking, made and sent in one step
create function app.invoice_quick(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  r renters;
  v jsonb;
  v_email text;
  v_renter boolean;
  v_send boolean := coalesce(nullif(p ->> 'email', '')::boolean, true) and not app.comms_silent();
begin
  if not app.partner_invoice_may(p_by) then raise exception 'Finance or an Admin writes invoices' using errcode = '42501'; end if;
  select * into b from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  select * into r from renters where id = b.renter_id;
  -- billed to someone else: their own address or none, never the renter's
  v_renter := coalesce(nullif(lower(btrim(p ->> 'to_name')), ''), lower(btrim(r.legal_name))) = lower(btrim(r.legal_name));
  v_email := coalesce(nullif(btrim(p ->> 'to_email'), ''), case when v_renter then coalesce(r.email, (select u.email from users u where u.id = r.user_id)) end);
  if coalesce(b.do_not_email, false) then v_send := false; end if;
  v := app.invoice_save(p_by, jsonb_build_object('booking', b.booking_number, 'to_name', coalesce(nullif(btrim(p ->> 'to_name'), ''), r.legal_name), 'to_email', v_email,
         'to_phone', case when v_renter then r.mobile end, 'due_on', p ->> 'due_on', 'notes', p ->> 'notes',
         'lines', case when jsonb_typeof(p -> 'lines') = 'array' then p -> 'lines'
                       else jsonb_build_array(jsonb_build_object('description', p ->> 'description', 'quantity', 1, 'unit_cents', p -> 'amount_cents', 'hst', coalesce((p ->> 'hst')::boolean, true))) end));
  v := app.invoice_send(p_by, jsonb_build_object('id', v ->> 'id', 'email', v_send and v_email is not null));
  perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, null,
    format('Invoice %s made: %s%s', v ->> 'invoice_number', app.fmt_money((v ->> 'total_cents')::bigint), case when v_send and v_email is not null then ', emailed with its pay link' else ', not emailed' end), p_by, 'staff',
    jsonb_build_object('invoice_id', v ->> 'id'));
  return jsonb_build_object('ok', true, 'id', v ->> 'id', 'booking_number', b.booking_number, 'invoice_number', v ->> 'invoice_number', 'total_cents', (v ->> 'total_cents')::bigint,
    'due_on', v ->> 'due_on', 'emailed', v_send and v_email is not null, 'cards_on', v -> 'cards_on',
    'pay_url', rtrim(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '/') || '/pay/invoice/' || (v ->> 'view_token'));
end $$;

-- who an invoice for a booking goes to: the builder opens with the renter's name and email filled in
create function app.invoice_for(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not app.partner_invoice_may(p_by) then raise exception 'Finance or an Admin writes invoices' using errcode = '42501'; end if;
  return (select jsonb_build_object('to_name', r.legal_name, 'to_email', coalesce(r.email, u.email), 'to_phone', r.mobile)
            from bookings b join renters r on r.id = b.renter_id left join users u on u.id = r.user_id
           where b.booking_number = upper(btrim(coalesce(p ->> 'booking', ''))));
end $$;

create function pg_temp.door_add(p_branch text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || p_branch);
end $f$;
select pg_temp.door_add($b$  if p_call in ('ops_do', 'admin_do', 'va_do') and p_name = 'invoice_quick' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.invoice_quick(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  if p_call in ('ops_read', 'admin_read', 'va_read') and p_name = 'invoice_for' then
    perform app.door_begin(p_user, p_aal);
    return app.invoice_for(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
$b$);

-- the connector's create_invoice: previewed, then confirmed; never by an agent
select pg_temp.patch_fn('app.api_action(text)'::regprocedure, $o$  select case p_tool$o$,
  $n$  select case p_tool
    when 'create_invoice' then '{"call":"ops_do","name":"invoice_quick","target":"booking"}'::jsonb$n$);
select pg_temp.patch_fn('app.agent_guard_pre7313(text, text, boolean)'::regprocedure, $o$array['record_payment', $o$, $n$array['record_payment', 'create_invoice', $n$);

revoke all on function app.booking_later_payable(uuid), app.renter_invoices_open(uuid, uuid), public.renter_owed(uuid), public.renter_later_payreq(uuid, uuid, text),
  app.payreq_later_checked(payment_requests), app.invoice_quick(uuid, jsonb), app.invoice_for(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.booking_later_payable(uuid), app.renter_invoices_open(uuid, uuid), public.renter_owed(uuid), public.renter_later_payreq(uuid, uuid, text),
  app.payreq_later_checked(payment_requests), app.invoice_quick(uuid, jsonb), app.invoice_for(uuid, jsonb) to service_role;

-- last (short locks): what a later link was made for
create function app.payreq_on_statement() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.kind = 'charge' and new.covers = 'later' then new.on_statement := new.amount_cents <= app.booking_balance_open(new.booking_id); end if;
  return new;
end $$;
revoke all on function app.payreq_on_statement() from public, anon, authenticated;
grant execute on function app.payreq_on_statement() to service_role;
alter table payment_requests add column on_statement boolean;
create trigger payment_requests_on_statement before insert on payment_requests for each row execute function app.payreq_on_statement();
