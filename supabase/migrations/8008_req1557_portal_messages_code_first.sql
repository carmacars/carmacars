-- 8008 (REQ-1557, the owner, Jan 1 2027: "the agents are actually working through the SDK and through the code first, website AI, and then
-- SDK model properly"). A message written on a booking's page went straight to an agent. It now takes the same steps as a text: code that
-- reads the booking, then the website's AI with the booking's facts (web/src/features/chat/agent.ts ownAiAnswer), then the agent.
set local check_function_bodies = off;
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text, p_times integer default 1) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> p_times then raise exception '8008: the text to change is not % time(s) in %: %', p_times, p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

alter table public.auto_replies drop constraint auto_replies_channel_check;
alter table public.auto_replies add constraint auto_replies_channel_check check (channel in ('sms', 'email', 'chat', 'whatsapp', 'messenger', 'instagram', 'portal'));

-- the portal goes with the email switch: its sender is the renter's email
select pg_temp.patch_fn('app.auto_reply_on(text)'::regprocedure, $o$when 'email' then s.auto_reply_email$o$, $n$when 'email' then s.auto_reply_email when 'portal' then s.auto_reply_email$n$);
select pg_temp.patch_fn('app.own_booking_facts(text,text)'::regprocedure, $o$p_channel = 'email'$o$, $n$p_channel in ('email', 'portal')$n$);
select pg_temp.patch_fn('public.server_auto_reply_gate(jsonb)'::regprocedure, $o$'messenger', 'instagram')$o$, $n$'messenger', 'instagram', 'portal')$n$);
select pg_temp.patch_fn('public.server_auto_reply_gate(jsonb)'::regprocedure, $o$app.person_only(case when v_channel = 'email'$o$, $n$app.person_only(case when v_channel in ('email', 'portal')$n$);
select pg_temp.patch_fn('public.server_auto_reply_gate(jsonb)'::regprocedure, $o$app.insurer_sender(v_channel, $o$, $n$v_channel <> 'portal' and app.insurer_sender(v_channel, $n$);

-- an answer on the portal is a message on that booking, sent here: the renter gets the usual notice, and the To do of their message closes
select pg_temp.patch_fn('public.server_auto_reply_record(jsonb)'::regprocedure, $o$'messenger', 'instagram') then raise$o$, $n$'messenger', 'instagram', 'portal') then raise$n$);
select pg_temp.patch_fn('public.server_auto_reply_record(jsonb)'::regprocedure, $o$v_channel in ('sms', 'email') and not app.one_message_waits(v_channel, v_sender)$o$,
  $n$v_channel in ('sms', 'email', 'portal') and not app.one_message_waits(case v_channel when 'portal' then 'email' else v_channel end, v_sender)$n$);
select pg_temp.patch_fn('public.server_auto_reply_record(jsonb)'::regprocedure, $o$    else
      v_status := 'sent';
    end if;$o$, $n$    elsif v_channel = 'portal' then   -- 8008
      v_status := case when app.portal_auto_answer((p ->> 'booking')::uuid, v_sender, v_a) then 'sent' else 'skipped' end;
      v_reason := case when v_status = 'skipped' then 'the booking is not theirs' else v_reason end;
    else
      v_status := 'sent';
    end if;$n$);

-- the portal: the facts are of the booking whose page the message was written on, or there are none
create or replace function public.server_own_booking(p jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select f from app.own_booking_facts(p ->> 'channel', p ->> 'sender') f
   where p ->> 'booking' is null or f ->> 'number' = (select b.booking_number from bookings b where b.id = (p ->> 'booking')::uuid) $$;

create function app.portal_auto_answer(p_booking uuid, p_email text, p_body text) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_id uuid; v_renter uuid;
begin
  insert into messages (direction, channel, subject, body, to_address, user_id, renter_id, booking_id, vehicle_id, status)
  select 'outbound', 'portal', 'Your booking ' || b.booking_number, left(btrim(p_body), 1600), r.email, r.user_id, r.id, b.id, b.vehicle_id, 'delivered'
    from bookings b join renters r on r.id = b.renter_id where b.id = p_booking and lower(r.email) = lower(btrim(p_email))
  returning id, renter_id into v_id, v_renter;
  if v_id is null then return false; end if;
  perform app.ntf_emit('renter_staff_message', 'message', v_id, 'sent', jsonb_build_object('booking_id', p_booking, 'renter_id', v_renter));
  perform app.resolve_tasks(array['renter_message'], p_booking, null, 'Answered by the site', false);
  return true;
end $$;
revoke all on function app.portal_auto_answer(uuid, text, text) from public, anon, authenticated;
grant execute on function app.portal_auto_answer(uuid, text, text) to service_role;
