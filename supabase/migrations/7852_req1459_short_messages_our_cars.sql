-- 7852 (REQ-1459, the owner on Dec 26 2026): "your messages are just too long and spammy. They don't really incentivize anyone to go ahead and
-- book and pay.", "you also keep saying my partner, when in reality you should just be saying it's our cars", and a street that a call summary
-- misheard went to a customer. Here: what the connector needs to check a message (server_message_facts), the site's sales texts in one or two
-- short lines, no text that leaves the customer waiting for "a person", and no automatic sales reminder on top of another text.
-- SCHEMA_MARKER 7852.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7852: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. who a message goes to: the places it may name, how the answer goes and the last day of the conversation
create function public.server_message_facts(p_args jsonb) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  v_to text := app.phone_e164(p_args ->> 'to');
  v_key text := app.agent_convo_key(coalesce(p_args ->> 'convo', p_args ->> 'booking', p_args ->> 'booking_number'));
  k text[];
begin
  if v_to is not null then
    v_key := coalesce((select 'r:' || r.id from renters r where app.phone_e164(r.mobile) = v_to order by r.created_at desc limit 1),
                      (select 'p:' || t.id from phone_threads t where t.number = v_to limit 1));
  end if;
  k := case when v_key is null then '{}' else app.convo_person(v_key) end;
  return jsonb_build_object(
    'places', to_jsonb(array_remove((select array[s.street_address] from site_settings s limit 1)
      || array(select distinct p.v from bookings b join renters r on r.id = b.renter_id cross join lateral (values (b.pickup_place), (b.return_place)) p(v)
                where nullif(btrim(p.v), '') is not null and b.return_at > now() - interval '60 days'
                  and (v_key = 'r:' || r.id or 'e:' || app.person_email(r.email) = any (k) or 't:' || app.person_phone(r.mobile) = any (k))), null)),
    'by', case when v_key is not null then app.agent_reply_by(v_key) end,
    'owner', coalesce(v_key like 'o:%', false),
    'items', coalesce((select jsonb_agg(jsonb_build_object('dir', i.dir, 'channel', i.channel, 'at', i.at, 'body', left(i.body, 1600)) order by i.at)
                         from app.msg_items_raw(v_key, 60) i where v_key is not null and i.at > now() - interval '1 day' and i.dir in ('in', 'out') and i.channel <> 'email'), '[]'::jsonb));
end $$;
revoke all on function public.server_message_facts(jsonb) from public, anon, authenticated;
grant execute on function public.server_message_facts(jsonb) to service_role;

-- 2. the sales texts: one car, its price, one true reason (an offer holds no car: the first to pay gets it), one link
update sms_templates t set body = x.body from (values
  ('renter_offer_ready', 'Hi {{first_name}}, the {{vehicle_name}} is yours from {{pickup_date}} for {{total_amount}}. First to pay gets it: {{link}} CarmaCars'),
  ('renter_offer_reminder', 'Hi {{first_name}}, your {{vehicle_name}} for {{total_amount}} is open until {{offer_expires_at}}. First to pay gets it: {{link}} CarmaCars'),
  ('renter_recovery_offer', 'Hi {{first_name}}, still want the {{vehicle_name}}? First to pay gets it: {{link}} CarmaCars'),
  ('renter_recovery_request', 'Hi {{first_name}}, still want the {{vehicle_name}}? Send your dates in two minutes: {{link}} CarmaCars'),
  ('renter_recovery_pay', 'Hi {{first_name}}, one step left. Pay now and the {{vehicle_name}} is yours: {{link}} CarmaCars'),
  ('renter_offer_expired', 'Hi {{first_name}}, still want the {{vehicle_name}}? Get a fresh offer here: {{link}} CarmaCars'),
  ('renter_request_received', 'Hi {{first_name}}, CarmaCars got your request for the {{vehicle_name}}, {{pickup_date}}. It is a request, not a booking, and the price is an estimate. {{next_step}} {{link}}'),
  ('renter_request_needs_info', 'Hi {{first_name}}, one quick question and your offer is on its way: {{link}} CarmaCars'),
  ('renter_request_declined', 'Hi {{first_name}}, that car is not free {{pickup_date}}, but others are. Pick yours: {{link}} CarmaCars'),
  ('renter_change_request_received', 'CarmaCars: we have your change request for booking {{booking_number}} and will answer you soon. Track it: {{link}}')
) x(code, body) where t.code = x.code;
alter table program_settings alter column phone_sms_offer_sent_text set default 'Hi {first_name}, the {car} is yours from {pickup} for {amount}. First to pay gets it: {link} CarmaCars';
update program_settings set phone_sms_offer_sent_text = 'Hi {first_name}, the {car} is yours from {pickup} for {amount}. First to pay gets it: {link} CarmaCars'
 where phone_sms_offer_sent_text = 'Hi {first_name}, your CarmaCars offer {booking} for the {car} is ready. Review and pay: {link}';
do $do$
declare f regprocedure;
begin
  -- the fresh offer after an unpaid hold
  select p.oid::regprocedure into strict f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.prokind = 'f' and p.prosrc like '%the hold on the %s ended because payment did not come in time. It is still free: pay here to book it: %s%';
  perform pg_temp.patch_fn(f, $q$'Hi %s, the hold on the %s ended because payment did not come in time. It is still free: pay here to book it: %s'$q$,
    $q$'Hi %s, the %s is still free. First to pay gets it: %s CarmaCars'$q$);
end $do$;

-- 3. the first hello: nobody to wait for, and one question at most
select pg_temp.patch_fn('app.contact_confirm(text,text,text,text,text)'::regprocedure,
  $q$'. A real person is on it and will be in touch if you asked us something. Save us$q$, $q$'. Any question? Just reply here. Save us$q$);
select pg_temp.patch_fn('app.lead_first_touch()'::regprocedure,
  $q$Thanks for reaching out, we got your message and a real person is on it now. Just reply here if you want to add anything. Save us$q$, $q$We got your message and will answer you here. Which car and dates do you want? Save us$q$);
select pg_temp.patch_fn('app.request_first_touch()'::regprocedure,
  $q$We got your booking request and a real person is on it now. Just reply here if you have any questions. Save us$q$, $q$We got your booking request and your offer is next. Any question? Just reply here. Save us$q$);
select pg_temp.patch_fn('app.inbound_ack(jsonb)'::regprocedure,
  $q$Thanks for your message, we got it. A real person on our team will reply here shortly. You can also see every car and send a booking request at carmacars.ca.$q$,
  $q$We got your message and will answer you here. See every car and book at carmacars.ca.$q$);
select pg_temp.patch_fn('app.server_chat_handoff(text,text,text,boolean)'::regprocedure, $q$'A person will reply shortly.'$q$, $q$'We will answer you here shortly.'$q$);
select pg_temp.patch_fn('app.server_chat_handoff(text,text,text,boolean)'::regprocedure,
  $q$'Our team is away right now, and a person will follow up as soon as we are back. Leave your name and email or phone so they can reach you. We can also email you a copy of this chat.'$q$,
  $q$'We will answer you here. Leave your name and email or phone so we can reach you if you close the chat.'$q$);
select pg_temp.patch_fn('app.server_chat_handoff_pre0370(text,text,text)'::regprocedure, $q$'A person will reply shortly.'$q$, $q$'We will answer you here shortly.'$q$);
select pg_temp.patch_fn('app.server_chat_handoff_pre0370(text,text,text)'::regprocedure,
  $q$'Our team is away right now. Leave your name and email or phone and we will get back to you as soon as we are back. We can also email you a copy of this chat.'$q$,
  $q$'We will answer you here. Leave your name and email or phone so we can reach you if you close the chat.'$q$);

-- 4. an automatic sales reminder never goes by text on top of another text: after a text of ours in the last hour, or two since the
--    customer's own last text today, only its email goes
create function app.texted_enough(p_number text) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  with t as (select id from phone_threads where number = app.phone_e164(p_number)),
  heard as (select coalesce(max(a.started_at), '-infinity'::timestamptz) as at from phone_activity a join t on t.id = a.thread_id where a.direction = 'in'),
  o as (select x.created_at from phone_outbox x where x.to_number = app.phone_e164(p_number) and x.status in ('queued', 'sending', 'sent') and x.created_at > now() - interval '1 day')
  select exists (select 1 from o where created_at > now() - interval '1 hour')
      or exists (select 1 from phone_activity a join t on t.id = a.thread_id where a.direction = 'out' and a.kind = 'text' and a.started_at > now() - interval '1 hour')
      or (select count(*) from o, heard where o.created_at > heard.at) > 1
$$;
revoke all on function app.texted_enough(text) from public, anon, authenticated;
grant execute on function app.texted_enough(text) to service_role;
select pg_temp.patch_fn('app.notify_route_text()'::regprocedure,
  $q$  v_body := v_text ->> 'body';$q$,
  $q$  /* 7852 (REQ-1459): one text at a time */
  if new.code in ('renter_offer_reminder', 'renter_recovery_request', 'renter_recovery_offer', 'renter_recovery_pay', 'renter_offer_expired', 'renter_comeback_1w', 'renter_comeback_1m')
     and app.texted_enough(r ->> 'phone') then
    if new.status = 'skipped' and new.status_reason like 'Sent by text%' and nullif(btrim(coalesce(new.to_address, '')), '') is not null then
      update notification_outbox set status = 'queued', status_reason = 'By email: we texted them already today', send_after = now() where id = new.id;
    end if;
    return new;
  end if;
  v_body := v_text ->> 'body';$q$);
