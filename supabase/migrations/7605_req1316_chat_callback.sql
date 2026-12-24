-- 7605 REQ-1316: "call me asap" in the live chat raised nothing of its own: the chat joined the waiting list, and when it already
-- waited nothing new happened at all (one request sat for more than a day). A callback asked for in the chat now opens an urgent
-- To do for Sales with the number, due in 10 minutes, and alerts staff once more. It stays open until someone closes it: a chat
-- reply is not a call. Nothing here writes to the visitor, and applying this file touches no row.
create or replace function app.server_chat_callback(p_token text, p_asked boolean default true, p_ip text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $function$
declare
  c chat_conversations;
  v_phone text;
  v_asked boolean;
  v_task uuid;
begin
  select * into c from chat_conversations where token = p_token for update;
  if c.id is null or c.status = 'closed' then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  v_asked := exists (select 1 from chat_messages m where m.conversation_id = c.id and m.meta ->> 'callback' = 'asked');
  -- a number left later counts only when a call was asked for before
  if not v_asked and not p_asked then return jsonb_build_object('ok', true, 'raised', false); end if;
  if not v_asked then
    insert into chat_messages (conversation_id, sender, body, meta)
    values (c.id, 'system', 'The visitor asked for a phone call.', '{"staff_only": true, "callback": "asked"}');
  end if;
  v_phone := coalesce(c.phone, (select r.mobile from renters r where r.id = c.renter_id));
  if v_phone is null then return jsonb_build_object('ok', true, 'raised', false, 'phone', false); end if;
  -- the number left later than the ask raises it once; asking again after the To do was closed raises a new one
  if not p_asked and exists (select 1 from tasks t where t.dedupe_key = 'chat-callback:' || c.id) then
    return jsonb_build_object('ok', true, 'raised', false, 'phone', true);
  end if;
  -- a stranger can open many chats: a number raises 3 a day and an address 10 an hour (the chat itself still waits for a person)
  if not app.rate_limit('chat_callback:phone:' || right(regexp_replace(v_phone, '\D', '', 'g'), 10), 3, interval '1 day')
     or (nullif(btrim(p_ip), '') is not null and not app.rate_limit('chat_callback:ip:' || btrim(p_ip), 10, interval '1 hour')) then
    return jsonb_build_object('ok', true, 'raised', false, 'phone', true);
  end if;
  v_task := app.raise_task(p_type => 'chat_request', p_priority => 'urgent', p_due_at => now() + interval '10 minutes',
    p_title => left(format('Call back now: %s (live chat %s)', app.visitor_chat_name(c), c.number), 200),
    p_detail => format('Asked for a phone call in the live chat. Number: %s.', v_phone),
    p_renter => c.renter_id, p_vehicle => c.vehicle_id, p_related_table => 'chat_conversations', p_related_id => c.id, p_dedupe => 'chat-callback:' || c.id);
  perform app.emit_event('staff_chat_waiting', 'chat_conversation', c.id, jsonb_build_object('reason', 'asked for a phone call'), 'staff_chat_waiting:' || c.id || ':callback:' || v_task);
  return jsonb_build_object('ok', true, 'raised', true, 'phone', true, 'task_id', v_task);
end $function$;

create or replace function public.server_chat_callback(p_token text, p_asked boolean default true, p_ip text default null) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.server_chat_callback(p_token, p_asked, p_ip) $$;
revoke all on function app.server_chat_callback(text, boolean, text), public.server_chat_callback(text, boolean, text) from public, anon, authenticated;
grant execute on function app.server_chat_callback(text, boolean, text), public.server_chat_callback(text, boolean, text) to service_role;
comment on function public.server_chat_callback(text, boolean, text) is 'REQ-1316 (7605): a phone call asked for in the live chat: an urgent To do for Sales with the number, and a staff alert. p_asked false: a number was just left, raise it only when a call was asked for before.';
