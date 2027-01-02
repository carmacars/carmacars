-- 8006 (REQ-1555, owner Jan 1 2027: "It should be for letting all agents communicate with anybody through WhatsApp."):
-- 7960 answers on WhatsApp whoever wrote there in the last 24 hours. This adds:
--   1. An agent, or a person through the connector, can choose WhatsApp (reply_message and send_text, by "whatsapp"). Later than 24 hours after
--      their last WhatsApp, Meta takes only a template it approved: the words go in the one of Program settings. Only to somebody we know or who
--      wrote to us, never after STOP (Meta, and our own rule). Not delivered in 15 minutes, or refused: it goes as a text.
--   2. An answer a person or an agent writes to somebody whose last message came by WhatsApp goes back there after the 24 hours too.
--   3. One reader for private chats. The CarmaCars phone is linked to the server (groups, staff photos) and will be on Telnyx (everybody else):
--      the site tells which of the two takes a staff member's photo, so nobody gets two answers.
-- The rules of texts stay: one agent per person, the limits, insurers, "only a person writes", phone numbers and promises.
-- Nothing is sent by this migration, and nothing changes before the number is connected and the template's name is in Program settings.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '8006: the text to change is not in % once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

alter table phone_outbox add column want_whatsapp boolean not null default false;
comment on column phone_outbox.want_whatsapp is 'REQ-1555: whoever wrote it chose WhatsApp';
alter table program_settings add column open_whatsapp_template text check (open_whatsapp_template is null or open_whatsapp_template ~ '^[a-z0-9_]{1,100}$');
select set_config('app.settings_gen', gen_random_uuid()::text, true);
comment on column program_settings.open_whatsapp_template is 'REQ-1555: the approved template (one variable, the words) for a WhatsApp message to somebody who did not write there in the last 24 hours; empty: it goes as a text';

-- (an insurer is not somebody we open WhatsApp to: the template names CarmaCars)
-- how one message can go by WhatsApp: open (they wrote there in the last 24 hours), template, or null (as a text)
create function app.whatsapp_way(p_thread uuid, p_ask boolean, p_written boolean, p_body text) returns text
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  t phone_threads;
  v_last phone_activity;
  v_wa timestamptz;
begin
  if p_thread is null or not app.auto_reply_on('whatsapp') then return null; end if;
  select * into t from phone_threads where id = p_thread;
  if t.opted_out_at is not null then return null; end if;
  select a.* into v_last from phone_activity a where a.thread_id = p_thread and a.kind = 'text' and a.direction = 'in' order by a.started_at desc limit 1;
  select max(a.started_at) into v_wa from phone_activity a where a.thread_id = p_thread and a.kind = 'text' and a.direction = 'in' and a.via = 'whatsapp';
  -- Meta's window is 24 hours from their last message; 10 minutes are kept in hand
  if (p_ask or v_last.via = 'whatsapp') and v_wa > now() - interval '23 hours 50 minutes' then return 'open'; end if;
  if (p_ask or (p_written and v_last.via = 'whatsapp')) and (app.settings()).open_whatsapp_template is not null
     and length(p_body) <= 900
     and not app.insurer_number(t.number)   -- the template names CarmaCars
     and p_body !~* '\mreply stop\M'   -- a sales follow-up has its own templates (REQ-1500)
     and (v_last.id is not null or coalesce(t.renter_id, t.owner_id, t.lead_id, t.staff_user_id) is not null) then return 'template'; end if;
  return null;
end $$;

create or replace function app.text_door(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  s program_settings := app.settings();
  o phone_outbox;
  v_way text;
  v_template text;
begin
  select * into o from phone_outbox where id = p_id;
  if o.id is null or o.whatsapp_failed_at is not null or not app.auto_reply_on('whatsapp') then return jsonb_build_object('via', 'sms'); end if;
  v_way := app.whatsapp_way(o.thread_id, o.want_whatsapp, o.sent_by is not null, o.body);
  if v_way = 'open' then return jsonb_build_object('via', 'whatsapp'); end if;
  v_template := case when v_way = 'template' then s.open_whatsapp_template when app.staff_text_person(o) is not null then s.staff_whatsapp_template end;
  if v_template is null then return jsonb_build_object('via', 'sms'); end if;
  return jsonb_build_object('via', 'whatsapp', 'template', v_template,
    -- a template variable takes no line break and no run of spaces
    'params', jsonb_build_array(left(btrim(regexp_replace(o.body, '\s+', ' ', 'g')), 900)));
end $$;

-- a message that opened the conversation there and was not delivered in 15 minutes goes as a text, as a staff alert after 5
select pg_temp.patch_fn('app.whatsapp_undelivered(timestamptz)'::regprocedure,
  $o$and o.kind = 'staff' and o.sent_by is null and a.status = 'sent'$o$, $n$and o.kind = 'staff' and a.status = 'sent'$n$);
select pg_temp.patch_fn('app.whatsapp_undelivered(timestamptz)'::regprocedure, $o$and app.staff_text_person(o) is not null$o$,
  $n$and (app.staff_text_person(o) is not null or (o.sent_by is not null and o.sent_at < p_now - interval '15 minutes'
                   and not exists (select 1 from phone_activity i where i.thread_id = o.thread_id and i.direction = 'in' and i.via = 'whatsapp' and i.started_at between o.sent_at - interval '1 day' and o.sent_at)))$n$);

-- send_text and reply_message: by "whatsapp"
select pg_temp.patch_fn('app.api_text_send(uuid,jsonb)'::regprocedure, $o$    if app.quo_paused() then$o$,
  $n$    if app.quo_paused() and app.whatsapp_way((select t.id from phone_threads t where t.number = v_number), lower(btrim(a ->> 'by')) = 'whatsapp', true, a ->> 'body') is null then   -- 8006$n$);
select pg_temp.patch_fn('app.api_text_send_pre7338(uuid,jsonb)'::regprocedure, $o$  o := app.phone_outbox_put($o$,
  $n$  -- 8006
  if coalesce(lower(nullif(btrim(a ->> 'by'), '')), 'text') not in ('text', 'whatsapp') then raise exception 'by is text or whatsapp' using errcode = '22023'; end if;
  if lower(btrim(a ->> 'by')) = 'whatsapp' and app.whatsapp_way(t.id, true, true, v_body) is null then
    raise exception '%', case when not app.auto_reply_on('whatsapp') then 'WhatsApp is not connected yet: send it as a text'
      when (app.settings()).open_whatsapp_template is null then 'They did not write on WhatsApp in the last 24 hours, and our template for a first message is not approved yet: send it as a text'
      when app.insurer_number(t.number) then 'An insurer gets no first WhatsApp message: send it as a text or by email'
      when length(v_body) > 900 then 'A first WhatsApp message is at most 900 characters'
      when v_body ~* '\mreply stop\M' then 'A sales follow-up does not go this way on WhatsApp: send it as a text'
      else 'We do not know this number and it never wrote to us: WhatsApp allows no first message' end using errcode = '23514';
  end if;
  o := app.phone_outbox_put($n$);
select pg_temp.patch_fn('app.api_text_send_pre7338(uuid,jsonb)'::regprocedure, $o$  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)$o$,
  $n$  if lower(btrim(a ->> 'by')) = 'whatsapp' then update phone_outbox set want_whatsapp = true where id = o.id; end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)$n$);
select pg_temp.patch_fn('app.api_text_send_pre7338(uuid,jsonb)'::regprocedure, $o$'from', app.phone_our_number());$o$,
  $n$'from', app.phone_our_number(), 'goes_by', case when app.text_door(o.id) ->> 'via' = 'whatsapp' then 'whatsapp' else 'text' end);$n$);
select pg_temp.patch_fn('app.api_msg_reply_pre7333(uuid,jsonb)'::regprocedure, $o$if v_by not in ('chat', 'sms', 'portal') then raise exception 'by is auto, chat, sms or portal'$o$,
  $n$if v_by not in ('chat', 'sms', 'portal', 'whatsapp') then raise exception 'by is auto, chat, sms, whatsapp or portal'$n$);
select pg_temp.patch_fn('app.api_msg_reply_pre7333(uuid,jsonb)'::regprocedure, $o$elsif v_by = 'sms' then$o$, $n$elsif v_by in ('sms', 'whatsapp') then$n$);
select pg_temp.patch_fn('app.api_msg_reply_pre7333(uuid,jsonb)'::regprocedure, $o$jsonb_build_object('to', v_number, 'body', v_body, 'booking', a ->> 'booking')$o$,
  $n$jsonb_build_object('to', v_number, 'body', v_body, 'booking', a ->> 'booking', 'by', case v_by when 'whatsapp' then 'whatsapp' end)$n$);

-- the phone linked to the server reads this staff member's photos and bug reports (REQ-890), so Telnyx's copy of them is left alone. Only while
-- the link works: the server asks for its messages every 15 seconds then, and that is noted once a minute.
alter table phone_provider_state add column wa_link_seen_at timestamptz;
create function public.server_wa_link_seen() returns void
language sql security definer set search_path to 'public', 'app', 'pg_temp' as $$
  update phone_provider_state set wa_link_seen_at = now() where wa_link_seen_at is null or wa_link_seen_at < now() - interval '1 minute'
$$;
create function public.server_whatsapp_linked_reads(p_from text) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select public.server_wa_sender(p_from) is not null and exists (select 1 from phone_provider_state where wa_link_seen_at > now() - interval '3 minutes')
$$;

revoke all on function app.whatsapp_way(uuid, boolean, boolean, text), public.server_whatsapp_linked_reads(text), public.server_wa_link_seen() from public, anon, authenticated;
grant execute on function app.whatsapp_way(uuid, boolean, boolean, text), public.server_whatsapp_linked_reads(text), public.server_wa_link_seen() to service_role;
