-- 6465 (REQ-1009, Abbas Dec 11 2026: "CAA has paid us for all 4." and "Do not email CAA again."). SCHEMA_MARKER 6465.
-- 1. An insurer can be set to never be emailed (insurers.never_email, Settings > Insurers). Nothing reaches it: an outbox row
--    for the insurer, or to any address of the insurer (billing, claims, an adjuster on its list or on one of its bookings),
--    is suppressed when it is queued. The screens that would email it refuse and say why: Send the invoice (email on),
--    Email the adjuster, and the older one-click invoice email. CAA is set to never be emailed.
-- 2. Abbas Dec 11 23:43Z (the CAA adjuster answered our INS-5007 payment receipt): "These emails for every insurance
--    company can never happen again." No insurer is ever sent a payment receipt: record_insurer_payment emits nothing and
--    the outbox suppresses insurer_payment_received. No email reaches any insurer (audience insurer, or an address of any
--    insurer or adjuster) unless a person pressed Send in that same transaction (Send the invoice or estimate with email
--    on, the one-click invoice email, Email the adjuster; their events carry pressed_send): the bounce fallback to the
--    claims email and any other automatic path are suppressed when queued.
-- 3. An insurer that paid an invoice never sent (a draft) is recorded in one step: insurer_money payment with settle_draft
--    true freezes the draft as the invoice, marked as sent another way (no email), then records the payment.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6465: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. never email this insurer
alter table insurers add column if not exists never_email boolean not null default false;
comment on column insurers.never_email is 'REQ-1009 (6465): nothing is ever emailed to this insurer or its adjusters; invoices go another way.';
select pg_temp.patch_fn('app.admin_save_pre0780(uuid,text,jsonb)'::regprocedure,
  $o$when 'insurers' then array['name', 'billing_contact_name', 'billing_email', 'billing_phone', 'claims_email', 'claims_phone', 'billing_address', 'notes', 'is_active']$o$,
  $n$when 'insurers' then array['name', 'billing_contact_name', 'billing_email', 'billing_phone', 'claims_email', 'claims_phone', 'billing_address', 'notes', 'is_active', 'never_email']$n$);
update insurers set never_email = true where upper(btrim(name)) = 'CAA';

-- the insurer set to never be emailed that an address belongs to (billing, claims, its adjusters, an adjuster on its bookings)
create function app.insurer_never_email_for(p_address text) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  with a as (select lower(btrim(coalesce(p_address, ''))) e)
  select x.id from insurers x, a where x.never_email and a.e <> '' and (
       lower(btrim(coalesce(x.billing_email, ''))) = a.e or lower(btrim(coalesce(x.claims_email, ''))) = a.e
    or exists (select 1 from insurer_adjusters j where j.insurer_id = x.id and lower(btrim(coalesce(j.email, ''))) = a.e)
    or exists (select 1 from bookings b where b.insurer_id = x.id and lower(btrim(coalesce(b.insurer_adjuster_email, ''))) = a.e))
  limit 1
$$;
revoke all on function app.insurer_never_email_for(text) from public, anon, authenticated;
grant execute on function app.insurer_never_email_for(text) to service_role;

-- any insurer an address belongs to (billing, claims, its adjusters, an adjuster on its bookings)
create function app.insurer_for_address(p_address text) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  with a as (select lower(btrim(coalesce(p_address, ''))) e)
  select x.id from insurers x, a where a.e <> '' and (
       lower(btrim(coalesce(x.billing_email, ''))) = a.e or lower(btrim(coalesce(x.claims_email, ''))) = a.e
    or exists (select 1 from insurer_adjusters j where j.insurer_id = x.id and lower(btrim(coalesce(j.email, ''))) = a.e)
    or exists (select 1 from bookings b where b.insurer_id = x.id and lower(btrim(coalesce(b.insurer_adjuster_email, ''))) = a.e))
  limit 1
$$;
revoke all on function app.insurer_for_address(text) from public, anon, authenticated;
grant execute on function app.insurer_for_address(text) to service_role;

-- the refusal the screens show
create function app.insurer_never_email_assert(p_insurer uuid) returns void
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_name text;
begin
  select x.name into v_name from insurers x where x.id = p_insurer and x.never_email;
  if v_name is not null then
    raise exception '% is set to never be emailed (Settings, Insurers): send it another way', v_name using errcode = '23514';
  end if;
end $$;
revoke all on function app.insurer_never_email_assert(uuid) from public, anon, authenticated;
grant execute on function app.insurer_never_email_assert(uuid) to service_role;

-- the last guard: whatever queues it, an email to such an insurer is suppressed
create function app.outbox_insurer_never_email() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_ins uuid;
begin
  if new.status not in ('queued', 'delayed', 'sending') or new.channel = 'text' then return new; end if;
  -- never a payment receipt to an insurer, whoever queues it
  if new.code = 'insurer_payment_received' then
    new.status := 'suppressed';
    new.status_reason := 'Insurers are never emailed a payment receipt (REQ-1009)';
    return new;
  end if;
  -- an email to an insurer goes only when a person pressed Send: the send functions mark their event (pressed_send)
  if tg_op = 'INSERT' and (new.audience = 'insurer' or app.insurer_for_address(new.to_address) is not null)
     and not coalesce((select (e.payload ->> 'pressed_send')::boolean from app_events e where e.id = new.event_id), false) then
    new.status := 'suppressed';
    new.status_reason := 'An email to an insurer goes only when a person presses Send (REQ-1009)';
    return new;
  end if;
  if new.audience = 'insurer' then
    v_ins := coalesce(nullif(new.payload ->> 'insurer_id', '')::uuid,
                      case when new.entity = 'insurer_invoice' then (select i.insurer_id from insurer_invoices i where i.id = new.entity_id) end);
    if not exists (select 1 from insurers x where x.id = v_ins and x.never_email) then v_ins := null; end if;
  end if;
  v_ins := coalesce(v_ins, app.insurer_never_email_for(new.to_address));
  if v_ins is not null then
    new.status := 'suppressed';
    new.status_reason := 'The insurer is set to never be emailed (Settings, Insurers)';
  end if;
  return new;
end $$;
revoke all on function app.outbox_insurer_never_email() from public, anon, authenticated;
grant execute on function app.outbox_insurer_never_email() to service_role;
create trigger notification_outbox_insurer_never_email before insert or update of status, to_address on notification_outbox
  for each row execute function app.outbox_insurer_never_email();

-- the events a Send queues while app.insurer_send is on (only inside the send functions below) carry pressed_send
create function app.app_events_insurer_send() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if coalesce(current_setting('app.insurer_send', true), '') = 'on' then
    new.payload := coalesce(new.payload, '{}'::jsonb) || jsonb_build_object('pressed_send', true);
  end if;
  return new;
end $$;
revoke all on function app.app_events_insurer_send() from public, anon, authenticated;
grant execute on function app.app_events_insurer_send() to service_role;
create trigger app_events_insurer_send before insert on app_events for each row execute function app.app_events_insurer_send();

-- the screens that would email it refuse
alter function app.insurer_invoice_send(uuid, jsonb) rename to insurer_invoice_send_pre6465;
create function app.insurer_invoice_send(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings; v_ins uuid; v jsonb;
begin
  if coalesce((p ->> 'email')::boolean, true) then
    if nullif(p ->> 'invoice', '') is not null then
      select i.insurer_id into v_ins from insurer_invoices i where i.id = (p ->> 'invoice')::uuid;
    else
      b := app.insurer_booking(p ->> 'booking');
      v_ins := b.insurer_id;
    end if;
    perform app.insurer_never_email_assert(v_ins);
    perform set_config('app.insurer_send', 'on', true);
  end if;
  v := app.insurer_invoice_send_pre6465(p_by, p);
  perform set_config('app.insurer_send', '', true);
  return v;
end $$;
select pg_temp.copy_grants('app.insurer_invoice_send(uuid, jsonb)'::regprocedure, 'app.insurer_invoice_send_pre6465(uuid, jsonb)'::regprocedure);

alter function app.send_insurer_invoice_email(uuid, uuid) rename to send_insurer_invoice_email_pre6465;
create function app.send_insurer_invoice_email(p_by uuid, p_invoice uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb;
begin
  perform app.insurer_never_email_assert((select i.insurer_id from insurer_invoices i where i.id = p_invoice));
  perform set_config('app.insurer_send', 'on', true);
  v := app.send_insurer_invoice_email_pre6465(p_by, p_invoice);
  perform set_config('app.insurer_send', '', true);
  return v;
end $$;
select pg_temp.copy_grants('app.send_insurer_invoice_email(uuid, uuid)'::regprocedure, 'app.send_insurer_invoice_email_pre6465(uuid, uuid)'::regprocedure);

alter function app.booking_email_send(uuid, jsonb) rename to booking_email_send_pre6465;
create function app.booking_email_send(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_ins uuid; v jsonb;
begin
  if coalesce(nullif(btrim(p ->> 'to'), ''), 'renter') = 'adjuster' then
    select b.insurer_id into v_ins from bookings b where b.id::text = p ->> 'booking' or b.booking_number = p ->> 'booking';
    perform app.insurer_never_email_assert(v_ins);
    perform set_config('app.insurer_send', 'on', true);
  end if;
  v := app.booking_email_send_pre6465(p_by, p);
  perform set_config('app.insurer_send', '', true);
  return v;
end $$;
select pg_temp.copy_grants('app.booking_email_send(uuid, jsonb)'::regprocedure, 'app.booking_email_send_pre6465(uuid, jsonb)'::regprocedure);

-- ================================================================ 2. never a payment receipt to an insurer
select pg_temp.patch_fn('app.record_insurer_payment(uuid,bigint,uuid,text,timestamp with time zone,text)'::regprocedure,
  $o$    v_to := app.insurer_invoice_contact(ii.id);$o$,
  $n$    -- REQ-1009 (6465, Abbas Dec 11): no insurer is ever emailed a payment receipt
    v_to := null;$n$);
-- the bounce fallback (the same invoice again to the claims email) ran with nobody pressing Send: it goes only inside a Send
select pg_temp.patch_fn('app.server_email_bounce(jsonb)'::regprocedure,
  $o$and o.code in ('insurer_invoice', 'insurer_estimate')$o$,
  $n$and o.code in ('insurer_invoice', 'insurer_estimate') and coalesce(current_setting('app.insurer_send', true), '') = 'on'$n$);

-- ================================================================ 3. insurer_money: settle_draft
alter function app.insurer_money(uuid, jsonb) rename to insurer_money_pre6465;
create function app.insurer_money(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  ii insurer_invoices;
  v jsonb;
begin
  if coalesce(p ->> 'action', '') = 'payment' then
    perform app.insurer_assert(p_by, true);
    if coalesce((p ->> 'settle_draft')::boolean, false) then
      if nullif(p ->> 'invoice', '') is not null then
        select * into ii from insurer_invoices where id = (p ->> 'invoice')::uuid;
      else
        b := app.insurer_booking(p ->> 'booking');
        ii := app.insurer_live_invoice(b.id);
      end if;
      -- a draft (or none yet) becomes the invoice, sent another way: never emailed
      if ii.id is null or ii.status = 'draft' then
        perform app.insurer_invoice_send(p_by, jsonb_strip_nulls(jsonb_build_object('booking', p ->> 'booking', 'invoice', p ->> 'invoice', 'kind', 'invoice', 'email', false)));
      end if;
    end if;
  end if;
  return app.insurer_money_pre6465(p_by, p - 'settle_draft');
end $$;
select pg_temp.copy_grants('app.insurer_money(uuid, jsonb)'::regprocedure, 'app.insurer_money_pre6465(uuid, jsonb)'::regprocedure);
