-- 7786 (REQ-1414, owner Dec 26 2026: "don't respond to [the renter] anymore. Let me handle that."): a renter who is with a person
-- gets nothing automatic. "Do not email" on a booking holds that booking's messages; it did not hold the "we got your message"
-- replies, the automatic answers, or the messages tied to the person (rewards, holidays, marketing). The words "Only a person
-- writes to this renter" (or "Do not reply to this renter") in the notes of any of their bookings now hold all of them.
-- Taking the words out of the notes lets them go again. Sign-in, password and signing codes still go: the person asks for those.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7786: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.person_only(p_email text, p_phone text) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (
    select 1 from bookings b join renters r on r.id = b.renter_id left join users u on u.id = r.user_id
     where b.notes ~* '(only a person writes|do not reply) to this renter'
       and (lower(btrim(p_email)) in (lower(btrim(r.email)), lower(btrim(u.email)))
            or app.phone_e164(p_phone) in (app.phone_e164(r.mobile), app.phone_e164(u.phone))))
$$;
revoke all on function app.person_only(text, text) from public, anon, authenticated;
grant execute on function app.person_only(text, text) to service_role;

-- the renter of a live chat, by the contact they gave or the account they are signed in to
create function app.chat_person_only(p_id uuid) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (select 1 from chat_conversations c left join renters r on r.id = c.renter_id or (c.renter_id is null and r.user_id = c.user_id)
                  where c.id = p_id and (app.person_only(c.email, c.phone) or app.person_only(r.email, r.mobile)))
$$;
revoke all on function app.chat_person_only(uuid) from public, anon, authenticated;
grant execute on function app.chat_person_only(uuid) to service_role;

-- the "we got your message" reply, by email and by text
select pg_temp.patch_fn('app.contact_confirm_internal(text,text)'::regprocedure,
  $q$select app.is_test_email(p_email)$q$, $q$select app.is_test_email(p_email) or app.person_only(p_email, p_phone)$q$);
-- the automatic answers
select pg_temp.patch_fn('public.server_auto_reply_gate(jsonb)'::regprocedure,
  $q$  if app.insurer_sender(v_channel,$q$,
  $q$  if app.person_only(case when v_channel = 'email' then app.capture_clean_email(v_sender) end, case when v_channel in ('sms', 'whatsapp') then v_sender end) then
    return no || jsonb_build_object('reason', 'only a person writes to this renter');
  end if;
  if app.insurer_sender(v_channel,$q$);
-- every other automatic text (a text a person sends names its sender, p_by)
select pg_temp.patch_fn('app.phone_outbox_put(text,text,text,uuid,uuid,text,uuid,text,timestamptz,text,uuid)'::regprocedure,
  $q$  if p_by is null and app.insurer_for_number(p_number) is not null then return null; end if;$q$,
  $q$  if p_by is null and (app.insurer_for_number(p_number) is not null or app.person_only(null, p_number)) then return null; end if;$q$);
-- every other automatic email: held when it is due, whatever made it
select pg_temp.patch_fn('app.outbox_claim(integer,timestamptz)'::regprocedure,
  $q$  return query select * from app.outbox_claim_pre7315(p_limit, p_now);$q$,
  $q$  update notification_outbox o
     set status = 'suppressed', status_reason = 'Only a person writes to this renter (REQ-1414)', updated_at = now()
   where o.status in ('queued', 'delayed') and o.send_after <= p_now and o.audience = 'renter'
     and o.code not in ('account_sign_in_link', 'account_password_reset', 'account_security_notice', 'renter_signing_code', 'document_signing_code',
                        'renter_staff_message', 'sales_lead_reply')
     and app.person_only(o.to_address, null)
     and not exists (select 1 from app_events e where e.id = o.event_id and (e.payload ->> '_email_anyway')::boolean);
  return query select * from app.outbox_claim_pre7315(p_limit, p_now);$q$);

-- the role agents: the conversation and the To do's of such a renter's booking are never given to one
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $q$    continue when x.kind = 'p' and app.quo_paused(p_now);$q$,
  $q$    continue when exists (select 1 from unnest(app.convo_person(x.convo)) k(v) where app.person_only(substr(k.v, 3), substr(k.v, 3)));   -- 7786
    continue when x.kind = 'p' and app.quo_paused(p_now);$q$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $q$       and t.queue <> 'admin'$q$,
  $q$       and not exists (select 1 from bookings pb join renters pr on pr.id = pb.renter_id where pb.id = t.booking_id and app.person_only(pr.email, pr.mobile))   -- 7786
       and t.queue <> 'admin'$q$);
-- a live chat that turns to a person is not an agent's item either
select pg_temp.patch_fn('app.agent_chat_escalated()'::regprocedure,
  $q$  perform app.agent_enqueue($q$,
  $q$  if app.chat_person_only(new.id) then return null; end if;   -- 7786
  perform app.agent_enqueue($q$);

-- WhatsApp: no "we got it" and no automatic answer
select pg_temp.patch_fn('app.inbound_ack(jsonb)'::regprocedure,
  $q$  if v_channel = 'sms' then$q$,
  $q$  if v_channel = 'whatsapp' and app.person_only(null, v_sender) then return jsonb_build_object('sent', false, 'answer', false, 'why', 'only a person writes to this renter'); end if;   -- 7786
  if v_channel = 'sms' then$q$);

-- the website chat: a person answers, never the assistant
create or replace function public.server_chat_visitor_message(p_token text, p_body text) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare r jsonb := app.server_chat_visitor_message(p_token, p_body); v_id uuid;
begin
  if coalesce((r ->> 'ai')::boolean, false) or coalesce((r ->> 'facts_only')::boolean, false) then
    select id into v_id from chat_conversations where token = p_token;
    if app.chat_person_only(v_id) then
      if coalesce((r ->> 'ai')::boolean, false) then perform public.server_chat_handoff(p_token => p_token, p_reason => 'only a person writes to this renter', p_escalate => true); end if;
      return r || jsonb_build_object('ai', false, 'facts_only', false, 'status', 'waiting');
    end if;
  end if;
  return r;
end $$;

-- the connector asks this before a role agent's message, offer or decline runs; null for an Admin's key and for everyone else's renter
create function public.server_agent_person_only(p_hash text, p_args jsonb) returns text
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v_convo text; k text[];
begin
  if not exists (select 1 from api_keys a join agent_roles ar on ar.user_id = a.user_id where a.key_hash = p_hash and a.revoked_at is null) then return null; end if;
  foreach v_convo in array array[p_args ->> 'convo', p_args ->> 'booking', 'r:' || (p_args ->> 'renter_id')] loop
    k := k || app.convo_person(coalesce(app.agent_convo_key(v_convo), lower(btrim(v_convo)), ''));
  end loop;
  if app.person_only(null, p_args ->> 'to') or exists (select 1 from unnest(k) x(v) where app.person_only(substr(x.v, 3), substr(x.v, 3))) then
    return 'REQ-1414: not sent. Only a person writes to this renter (the notes of their booking say so). Write nothing to them and hand this back to a person.';
  end if;
  return null;
end $$;
revoke all on function public.server_agent_person_only(text, jsonb) from public, anon, authenticated;
grant execute on function public.server_agent_person_only(text, jsonb) to service_role;
