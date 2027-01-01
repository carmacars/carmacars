-- 7960 (REQ-1536, owner Jan 1 2027: "And the WhatsApp for Karma Cars should respond to staff and owners and renters the same way that the texts do, right?"):
-- a WhatsApp message is a text that came another way. It is kept in the same conversation as the person's texts, so the waiting list, the order
-- (code, the site's own AI, agents, people), STOP, "only a person writes to this renter", the insurer and staff checks and the message limits
-- are the ones of texts, with no second set of rules. What changes is only the door a text leaves by:
--   1. Their last message came by WhatsApp in the last 24 hours: our texts to them go by WhatsApp. WhatsApp refuses one: it goes as a text at once.
--   2. An automatic text to a staff member (REQ-1535) goes by WhatsApp first, with the template Meta approved. Not delivered in 5 minutes: it goes as a text.
--   3. What a person types on the phone is our answer, as what is typed in Quo.
-- Until the number is connected (Program settings, WhatsApp number id, and the switch), every text goes as before.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text, p_times integer default 1) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> p_times then
    raise exception '7960: the text to change is not in % % time(s): %', p_sig, p_times, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

alter table phone_activity add column via text not null default 'sms' check (via in ('sms', 'whatsapp'));
alter table phone_outbox add column via text not null default 'sms' check (via in ('sms', 'whatsapp')),
                         add column whatsapp_failed_at timestamptz;
comment on column phone_outbox.via is 'REQ-1536: how it left. whatsapp_failed_at: WhatsApp refused or did not deliver it, so it goes as a text';
create index phone_outbox_whatsapp_idx on phone_outbox (sent_at) where via = 'whatsapp' and status = 'sent';
alter table program_settings add column staff_whatsapp_template text check (staff_whatsapp_template is null or staff_whatsapp_template ~ '^[a-z0-9_]{1,100}$');
select set_config('app.settings_gen', gen_random_uuid()::text, true);
comment on column program_settings.staff_whatsapp_template is 'REQ-1536: the approved utility template (one variable, the words) for automatic staff alerts on WhatsApp; empty: they go as a text';

-- the door of one text, asked right before it is sent
create function app.text_door(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  s program_settings := app.settings();
  o phone_outbox;
  v_last phone_activity;
begin
  select * into o from phone_outbox where id = p_id;
  if o.id is null or o.whatsapp_failed_at is not null or not app.auto_reply_on('whatsapp') then return jsonb_build_object('via', 'sms'); end if;
  select a.* into v_last from phone_activity a where a.thread_id = o.thread_id and a.kind = 'text' and a.direction = 'in' order by a.started_at desc limit 1;
  -- Meta's window is 24 hours from their last message; 10 minutes are kept in hand
  if v_last.via = 'whatsapp' and v_last.started_at > now() - interval '23 hours 50 minutes' then return jsonb_build_object('via', 'whatsapp'); end if;
  if s.staff_whatsapp_template is not null and app.staff_text_person(o) is not null then
    return jsonb_build_object('via', 'whatsapp', 'template', s.staff_whatsapp_template,
      -- a template variable takes no line break and no run of spaces
      'params', jsonb_build_array(left(btrim(regexp_replace(o.body, '\s+', ' ', 'g')), 900)));
  end if;
  return jsonb_build_object('via', 'sms');
end $$;
create function public.server_text_door(p_id uuid) returns jsonb
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$ select app.text_door(p_id) $$;

-- what WhatsApp says about one of ours: sent, delivered, read or failed. A failed one goes as a text.
create function app.whatsapp_status(p jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  v_status text := p ->> 'status';
  v_id text := nullif(p ->> 'id', '');
  o phone_outbox;
begin
  if v_id is null or v_status is null or v_status not in ('delivered', 'read', 'failed') then return jsonb_build_object('ok', true, 'ignored', true); end if;
  -- "delivered" may arrive after "read"
  update phone_activity set status = case v_status when 'failed' then 'undelivered' else v_status end, error_code = coalesce(left(p ->> 'error', 60), error_code)
   where quo_id = v_id and via = 'whatsapp' and direction = 'out' and not (status = 'read' and v_status = 'delivered');
  if not found then return jsonb_build_object('ok', true, 'ignored', true); end if;
  if v_status = 'failed' then
    select * into o from phone_outbox where quo_message_id = v_id and via = 'whatsapp' and status = 'sent' for update;
    if o.id is not null then perform app.whatsapp_to_text(o.id); end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;
create function public.server_whatsapp_status(p jsonb) returns jsonb
language sql security definer set search_path to 'public', 'app', 'pg_temp' as $$ select app.whatsapp_status(p) $$;

-- (not to a number that said STOP in the meantime)
create function app.whatsapp_to_text(p_id uuid) returns void
language sql security definer set search_path to 'public', 'app', 'pg_temp' as $$
  update phone_outbox o set status = 'skipped', status_reason = 'WhatsApp did not deliver it, and they asked for no more messages'
   where o.id = p_id and o.via = 'whatsapp' and o.status = 'sent' and exists (select 1 from phone_threads t where t.id = o.thread_id and t.opted_out_at is not null);
  update phone_outbox set status = 'queued', via = 'sms', whatsapp_failed_at = now(), quo_message_id = null, sent_at = null, locked_at = null, attempts = 0, send_after = now()
   where id = p_id and via = 'whatsapp' and status = 'sent' and sent_at > now() - interval '1 day'
$$;

-- a staff alert that WhatsApp did not deliver in 5 minutes goes as a text (the same checks run again before it goes: over, opened, stale)
create function app.whatsapp_undelivered(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare r record; n integer := 0;
begin
  for r in select o.id, a.id as activity from phone_outbox o join phone_activity a on a.outbox_id = o.id and a.via = 'whatsapp'
            where o.via = 'whatsapp' and o.status = 'sent' and o.kind = 'staff' and o.sent_by is null and a.status = 'sent'
              and o.sent_at between p_now - interval '2 hours' and p_now - interval '5 minutes' and app.staff_text_person(o) is not null
            limit 50 for update of o skip locked loop
    update phone_activity set status = 'undelivered' where id = r.activity;
    perform app.whatsapp_to_text(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;
select pg_temp.patch_fn('app.server_phone_due(integer)'::regprocedure, $o$x jsonb := app.texts_settle_staff(now());$o$,
  $n$x jsonb := app.texts_settle_staff(now()) || jsonb_build_object('whatsapp_to_text', app.whatsapp_undelivered(now()));$n$);
-- an answer WhatsApp refused is on file as our message: it is not "somebody answered"
select pg_temp.patch_fn('app.server_phone_due_pre0096(integer)'::regprocedure, $o$where x.status = 'queued' and x.kind = 'auto_reply' and x.send_after <= now()$o$,
  $n$where x.status = 'queued' and x.kind = 'auto_reply' and x.send_after <= now() and x.whatsapp_failed_at is null$n$);

-- while Quo refuses texts, what goes by WhatsApp goes on, and the one text that tries Quo is a text
create function app.whatsapp_claim(p_limit integer) returns jsonb
language sql security definer set search_path to 'public', 'app', 'pg_temp' as $$
  with due as (
    select o.id from phone_outbox o where o.status = 'queued' and o.send_after <= now() and o.kind <> 'notify'
       and not exists (select 1 from auto_replies a where a.outbox_id = o.id and (not app.one_message_waits('sms', o.to_number) or (a.model = 'own-booking' and app.own_booking_facts('sms', o.to_number) ->> 'number' is null)))
       and app.text_door(o.id) ->> 'via' = 'whatsapp' order by o.send_after limit greatest(p_limit, 1) for update of o skip locked),
  took as (update phone_outbox o set status = 'sending', locked_at = now() from due where o.id = due.id returning o.id, o.to_number, o.body)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'to', to_number, 'body', body)), '[]'::jsonb) from took
$$;
select pg_temp.patch_fn('app.server_phone_due_pre7336(integer)'::regprocedure, $o$  if app.quo_paused() then
$o$, $n$  if app.quo_paused() then
    v_wa := app.whatsapp_claim(p_limit);   -- 7960
$n$);
select pg_temp.patch_fn('app.server_phone_due_pre7336(integer)'::regprocedure, $o$  r jsonb;
begin$o$, $n$  r jsonb;
  v_wa jsonb;
begin$n$);
select pg_temp.patch_fn('app.server_phone_due_pre7336(integer)'::regprocedure, $o$jsonb_build_object('texts', '[]'::jsonb,$o$, $n$jsonb_build_object('texts', v_wa,$n$);

-- recorded as what it was
select pg_temp.patch_fn('app.server_phone_event_pre0096(jsonb)'::regprocedure,
  $o$renter_id, owner_id, lead_id, staff_user_id, booking_id)
    values (t.id, case when v_is_call then 'call' else 'text' end,$o$,
  $n$renter_id, owner_id, lead_id, staff_user_id, booking_id, via)
    values (t.id, case when v_is_call then 'call' else 'text' end,$n$);
select pg_temp.patch_fn('app.server_phone_event_pre0096(jsonb)'::regprocedure,
  $o$t.renter_id, t.owner_id, t.lead_id, t.staff_user_id, t.booking_id)$o$,
  $n$t.renter_id, t.owner_id, t.lead_id, t.staff_user_id, t.booking_id, case when p ->> 'via' = 'whatsapp' then 'whatsapp' else 'sms' end)$n$);
select pg_temp.patch_fn('app.server_phone_sent_pre3113(jsonb)'::regprocedure,
  $o$attempts = attempts + 1, last_error = null$o$, $n$attempts = attempts + 1, last_error = null, via = case when p ->> 'via' = 'whatsapp' then 'whatsapp' else 'sms' end$n$);
select pg_temp.patch_fn('app.server_phone_sent_pre3113(jsonb)'::regprocedure, $o$staff_user_id, booking_id, sent_by, outbox_id, sms_kind)$o$, $n$staff_user_id, booking_id, sent_by, outbox_id, sms_kind, via)$n$);
select pg_temp.patch_fn('app.server_phone_sent_pre3113(jsonb)'::regprocedure, $o$o.sent_by, o.id, coalesce(o.sms_kind, o.kind))$o$, $n$o.sent_by, o.id, coalesce(o.sms_kind, o.kind), o.via)$n$);
-- a WhatsApp that worked says nothing about Quo, so it ends no pause of the texts
select pg_temp.patch_fn('app.server_phone_sent(jsonb)'::regprocedure, $o$if v_ok then$o$, $n$if v_ok and p ->> 'via' = 'whatsapp' then return r; end if;   -- 7960
  if v_ok then$n$);
-- nor about the staff member's phone number
select pg_temp.patch_fn('app.staff_phone_fate()'::regprocedure, $o$  for r in select u.id from$o$, $n$  if to_jsonb(new) ->> 'via' = 'whatsapp' then return null; end if;   -- 7960
  for r in select u.id from$n$);
-- a missed-call text WhatsApp did not deliver goes as a text, so it is not lost
select pg_temp.patch_fn('app.missed_call_text_lost()'::regprocedure, $o$  if tg_table_name = 'phone_activity' then$o$, $n$  if tg_table_name = 'phone_activity' and to_jsonb(new) ->> 'via' = 'whatsapp' then return null; end if;   -- 7960
  if tg_table_name = 'phone_activity' then$n$);
-- the conversation says which one it was
select pg_temp.patch_fn('app.msg_items_raw(text,integer)'::regprocedure, $o$case when app.text_by_person(a) then 'Staff (typed in Quo)' end$o$,
  $n$case when app.text_by_person(a) then case a.via when 'whatsapp' then 'Staff (typed in WhatsApp)' else 'Staff (typed in Quo)' end when a.via = 'whatsapp' then 'WhatsApp' end$n$, 2);

select pg_temp.patch_fn('app.reply_channel_matrix(timestamptz)'::regprocedure, $o$'WhatsApp number id (Admin, Settings, Program) and the WHATSAPP_TOKEN secret'$o$, $n$'Our WhatsApp number (Admin, Settings, Program) and the TELNYX_API_KEY secret'$n$);

revoke all on function public.server_text_door(uuid), public.server_whatsapp_status(jsonb), app.text_door(uuid), app.whatsapp_status(jsonb), app.whatsapp_to_text(uuid), app.whatsapp_undelivered(timestamptz), app.whatsapp_claim(integer) from public, anon, authenticated;
grant execute on function public.server_text_door(uuid), public.server_whatsapp_status(jsonb), app.text_door(uuid), app.whatsapp_status(jsonb), app.whatsapp_to_text(uuid), app.whatsapp_undelivered(timestamptz), app.whatsapp_claim(integer) to service_role;
