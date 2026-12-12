-- 6397 (REQ-1011, owner and coordinator Dec 11 2026): a silent back-entry emails and texts no one outside the company.
-- Back-entries made with do_not_email set on the booking and silent asked still sent renter receipts, "Confirmed" and "Rental
-- started" emails, and owner "Trip complete" emails (CC-10842 at 21:56Z, an owner at 21:57Z): bookings.do_not_email was read
-- only by a few functions and silent only by booking_revive (6370).
--   1. app.comms_silent(): true while the current transaction runs a call that asked for silent (the GUC app.silent, set by the
--      door and the connector wrappers below).
--   2. app_events_silent (before insert on app_events): an event raised during such a call carries _silent in its payload, so
--      it stays silent when the event job processes it later.
--   3. app.event_booking(app_events): the booking an event is about (the payload's booking_id, the entity itself, or the
--      booking of its payment, manual payment, refund, change request, statement or incident).
--   4. app.notification_recipients keeps only staff (audience staff_*) when the event is silent or its booking is
--      do_not_email: no email, text, push or in-app notice to a renter, owner, insurer, partner, investor or applicant.
--   5. app.phone_outbox_put queues no automatic text (any kind but a staff member's own reply, 'staff') in a silent call or
--      for a do_not_email booking.
--   6. app.door (ops_do, va_do, admin_do) and app.api_call (every write tool): silent true sets app.silent for the call; the
--      key is passed on only to booking_revive (which also marks the booking do_not_email, 6370).
-- No applied migration is edited: app.notification_recipients, app.phone_outbox_put, app.door and app.api_call are wrapped
-- (_pre6397).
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

-- ================================================================ 1-3
create function app.comms_silent() returns boolean
language sql stable set search_path = public, app, pg_temp as $$
  select coalesce(current_setting('app.silent', true), '') = 'on'
$$;

create function app.app_events_silent() returns trigger
language plpgsql set search_path = public, app, pg_temp as $$
begin
  if app.comms_silent() then new.payload := coalesce(new.payload, '{}'::jsonb) || jsonb_build_object('_silent', true); end if;
  return new;
end $$;
create trigger app_events_silent before insert on app_events for each row execute function app.app_events_silent();

create function app.event_booking(p_event app_events) returns uuid
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v uuid;
begin
  if p_event.payload ->> 'booking_id' ~* '^[0-9a-f-]{36}$' then return (p_event.payload ->> 'booking_id')::uuid; end if;
  if p_event.entity_id is null then return null; end if;
  case p_event.entity
    when 'booking' then v := p_event.entity_id;
    when 'payment' then select x.booking_id into v from payments x where x.id = p_event.entity_id;
    when 'manual_payment' then select x.booking_id into v from manual_payments x where x.id = p_event.entity_id;
    when 'refund' then select x.booking_id into v from refunds x where x.id = p_event.entity_id;
    when 'booking_change_request' then select x.booking_id into v from booking_change_requests x where x.id = p_event.entity_id;
    when 'booking_statement' then select x.booking_id into v from booking_statements x where x.id = p_event.entity_id;
    when 'incident' then select x.booking_id into v from incidents x where x.id = p_event.entity_id;
    else v := null;
  end case;
  return v;
end $$;

-- true: only staff hear about this event
create function app.event_silent(p_event app_events) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((p_event.payload ->> '_silent')::boolean, false)
      or coalesce((select b.do_not_email from bookings b where b.id = app.event_booking(p_event)), false)
$$;

-- ================================================================ 4. recipients
alter function app.notification_recipients(app_events, notification_catalogue) rename to notification_recipients_pre6397;
create function app.notification_recipients(p_event app_events, p_c notification_catalogue)
returns table (audience text, user_id uuid, email text, name text, renter_id uuid, owner_id uuid, immediate boolean)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if app.event_silent(p_event) then
    return query select r.* from app.notification_recipients_pre6397(p_event, p_c) r where r.audience like 'staff\_%';
    return;
  end if;
  return query select * from app.notification_recipients_pre6397(p_event, p_c);
end $$;
select pg_temp.copy_grants('app.notification_recipients(app_events, notification_catalogue)'::regprocedure, 'app.notification_recipients_pre6397(app_events, notification_catalogue)'::regprocedure);

-- ================================================================ 5. texts
alter function app.phone_outbox_put(text, text, text, uuid, uuid, text, uuid, text, timestamptz, text, uuid) rename to phone_outbox_put_pre6397;
create function app.phone_outbox_put(p_number text, p_body text, p_kind text, p_booking uuid default null, p_renter uuid default null, p_sms_kind text default null,
    p_notification uuid default null, p_dedupe text default null, p_send_after timestamptz default now(), p_status text default 'queued', p_by uuid default null)
returns phone_outbox
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if coalesce(p_kind, '') <> 'staff'
     and (app.comms_silent() or coalesce((select b.do_not_email from bookings b where b.id = p_booking), false)
          or (p_notification is not null and exists (select 1 from notification_outbox o join bookings b on b.id = o.booking_id where o.id = p_notification and b.do_not_email))) then
    return null;
  end if;
  return app.phone_outbox_put_pre6397(p_number, p_body, p_kind, p_booking, p_renter, p_sms_kind, p_notification, p_dedupe, p_send_after, p_status, p_by);
end $$;
select pg_temp.copy_grants('app.phone_outbox_put(text, text, text, uuid, uuid, text, uuid, text, timestamptz, text, uuid)'::regprocedure,
                           'app.phone_outbox_put_pre6397(text, text, text, uuid, uuid, text, uuid, text, timestamptz, text, uuid)'::regprocedure);

-- ================================================================ 6. silent on every write
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6397;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call in ('ops_do', 'va_do', 'admin_do') and jsonb_typeof(p) = 'object' and p ? 'silent' then
    if coalesce(nullif(p ->> 'silent', '')::boolean, false) then perform set_config('app.silent', 'on', true); end if;
    if p_name <> 'booking_revive' then p := p - 'silent'; end if;
  end if;
  return app.door_pre6397(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6397(uuid, text, text, text, jsonb)'::regprocedure);

alter function app.api_call(text, text, jsonb, text) rename to api_call_pre6397;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
begin
  if a ? 'silent' then
    if coalesce(nullif(a ->> 'silent', '')::boolean, false) then perform set_config('app.silent', 'on', true); end if;
    if p_tool <> 'revive_booking' then a := a - 'silent'; end if;
  end if;
  return app.api_call_pre6397(p_hash, p_tool, a, p_client);
end $$;
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre6397(text, text, jsonb, text)'::regprocedure);

revoke all on function app.comms_silent(), app.app_events_silent(), app.event_booking(app_events), app.event_silent(app_events),
  app.notification_recipients_pre6397(app_events, notification_catalogue), app.door_pre6397(uuid, text, text, text, jsonb),
  app.api_call_pre6397(text, text, jsonb, text), app.phone_outbox_put_pre6397(text, text, text, uuid, uuid, text, uuid, text, timestamptz, text, uuid)
  from public, anon, authenticated;
grant execute on function app.comms_silent(), app.app_events_silent(), app.event_booking(app_events), app.event_silent(app_events),
  app.notification_recipients_pre6397(app_events, notification_catalogue), app.door_pre6397(uuid, text, text, text, jsonb),
  app.api_call_pre6397(text, text, jsonb, text), app.phone_outbox_put_pre6397(text, text, text, uuid, uuid, text, uuid, text, timestamptz, text, uuid)
  to service_role;
