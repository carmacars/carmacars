-- 7051 (REQ-614; follows 5585): "salespeople always receive and get alerted for messages and live chats from the customers
-- that they handle". 5585 alerts the salesperson (bell and push, sales_customer_message) for a live chat message and for an
-- inbound row of public.messages, but a customer's text is kept in phone_activity (Quo and Twilio, 0085) and an email to our
-- inboxes in inbound_emails (6394): neither alerted the salesperson. Now both do, with the same alert, to the same people
-- (app.sales_handlers: the open offer or booking credited to them, a sale they closed, a lead assigned to them or held by
-- their claim; by the renter, the email or the phone). A machine sender (REQ-814: a machine text, tested on the text itself
-- as the thread trigger does, or an automated email) never alerts.
-- The alert opens the conversation in Messages (REQ-982). No applied migration is edited: app.notification_payload is
-- wrapped (ntf_payload_pre7051).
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

-- a customer's text
create function app.sales_text_alert() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  t phone_threads;
  v_to uuid[];
begin
  select * into t from phone_threads where id = new.thread_id;
  -- the machine-sender test of the thread (6140 app.phone_thread_automated) on this text itself: the thread's flag is set by
  -- a later update of the thread, so it may not be set yet for the first machine text
  if coalesce(new.renter_id, t.renter_id) is null and t.owner_id is null and t.staff_user_id is null and t.booking_id is null
     and app.sender_is_automated(null, new.body) then
    return null;
  end if;
  v_to := app.sales_handlers(coalesce(new.renter_id, t.renter_id), null, t.number, coalesce(new.lead_id, t.lead_id));
  if cardinality(v_to) > 0 then
    perform app.ntf_emit('sales_customer_message', 'phone_activity', new.id, 'in', jsonb_build_object('to', to_jsonb(v_to)));
  end if;
  return null;
exception when others then
  raise warning 'sales customer alert not raised for text %: %', new.id, sqlerrm;
  return null;
end $$;
create trigger phone_activity_z_sales_alert after insert on phone_activity
  for each row when (new.kind = 'text' and new.direction = 'in') execute function app.sales_text_alert();

-- a customer's email to our inboxes
create function app.sales_email_alert() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_email text := lower(btrim(coalesce(substring(new.from_address from '<([^>]+)>'), new.from_address)));
  v_to uuid[];
begin
  v_to := app.sales_handlers(coalesce(new.renter_id, (select b.renter_id from bookings b where b.id = new.booking_id)), v_email, null);
  if cardinality(v_to) > 0 then
    perform app.ntf_emit('sales_customer_message', 'inbound_email', new.id, 'in', jsonb_build_object('to', to_jsonb(v_to)));
  end if;
  return null;
exception when others then
  raise warning 'sales customer alert not raised for email %: %', new.id, sqlerrm;
  return null;
end $$;
create trigger inbound_emails_z_sales_alert after insert on inbound_emails
  for each row when (not new.automated) execute function app.sales_email_alert();

-- the alert's words and link for a text or an email (5585 fills them for a live chat and a messages row)
alter function app.notification_payload(text, app_events, jsonb) rename to ntf_payload_pre7051;
create function app.notification_payload(p_code text, p_event app_events, p_to jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb := app.ntf_payload_pre7051(p_code, p_event, p_to);
  a phone_activity;
  t phone_threads;
  e inbound_emails;
  v_renter uuid;
  v_lead uuid;
  v_key text;
begin
  if p_code <> 'sales_customer_message' or p_event.entity not in ('phone_activity', 'inbound_email') then return x; end if;
  if p_event.entity = 'phone_activity' then
    select * into a from phone_activity where id = p_event.entity_id;
    select * into t from phone_threads where id = a.thread_id;
    v_renter := coalesce(a.renter_id, t.renter_id);
    -- the lead: tied to the text, else the newest open lead with the number (as app.sales_handlers finds it)
    v_lead := coalesce(a.lead_id, t.lead_id, (select l.id from leads l where l.status not in ('closed', 'spam')
                and right(regexp_replace(coalesce(l.phone, ''), '\D', '', 'g'), 10) = right(regexp_replace(t.number, '\D', '', 'g'), 10)
              order by l.created_at desc limit 1));
    v_key := case when v_renter is not null then 'r:' || v_renter when v_lead is not null then 'l:' || v_lead else 'p:' || t.id end;
    return x || jsonb_build_object(
      'customer_name', coalesce((select nullif(btrim(r.legal_name), '') from renters r where r.id = v_renter),
                                (select nullif(btrim(l.name), '') from leads l where l.id = v_lead), nullif(btrim(t.name), ''), 'a customer'),
      'channel', 'text',
      'message_excerpt', left(btrim(coalesce(a.body, '')), 140),
      '_url', rtrim((app.settings()).notify_base_url, '/') || '/staff/messages?c=' || v_key);
  end if;
  select * into e from inbound_emails where id = p_event.entity_id;
  v_renter := coalesce(e.renter_id, (select b.renter_id from bookings b where b.id = e.booking_id));
  return x || jsonb_build_object(
    'customer_name', coalesce((select nullif(btrim(r.legal_name), '') from renters r where r.id = v_renter), nullif(btrim(e.from_name), ''), 'a customer'),
    'channel', 'email',
    'message_excerpt', left(btrim(coalesce(e.subject || ': ', '') || coalesce(e.body, '')), 140),
    '_url', rtrim((app.settings()).notify_base_url, '/') || case when v_renter is not null then '/staff/messages?c=r:' || v_renter else '/staff/messages' end);
end $$;
select pg_temp.copy_grants('app.notification_payload(text, app_events, jsonb)'::regprocedure, 'app.ntf_payload_pre7051(text, app_events, jsonb)'::regprocedure);

update notification_catalogue set emitted_by = 'app.sales_customer_alert, app.server_chat_visitor_message (5585), app.sales_text_alert, app.sales_email_alert (7051)'
 where code = 'sales_customer_message';

revoke all on function app.sales_text_alert(), app.sales_email_alert(), app.ntf_payload_pre7051(text, app_events, jsonb) from public, anon, authenticated;
grant execute on function app.sales_text_alert(), app.sales_email_alert(), app.ntf_payload_pre7051(text, app_events, jsonb) to service_role;
