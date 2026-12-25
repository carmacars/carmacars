-- 7740 (REQ-1011, Dec 25 2026): a reply a person types is never held back without saying so. SCHEMA_MARKER 7740.
-- On a do_not_email booking the renter gets no email (6397, 7315). That also held the replies staff typed in Messages and in
-- the booking's Email the renter form, and the form still said "Sent". The mark keeps its meaning, and the person writing chooses:
--   1. Both places say the booking is marked, and offer "Email this reply anyway". The choice (email_anyway) covers that one
--      message: its event carries _email_anyway with who chose it, and audit_log keeps it.
--   2. Without the choice, and for every automatic email, agent and connector reply, nothing changes: held. The answer now says
--      emailed false. An email to the adjuster of a marked booking is refused with the reason, where it was dropped in silence.
--   3. Replies of the last 60 days that never went out, with no later email or staff text to the renter: one To do each.
set local check_function_bodies = off;
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7740: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the choice, for one message
-- true: the renter's next message event on this booking, in this transaction, is emailed. Off again with app.email_anyway_end().
create function app.email_anyway_begin(p_by uuid, p_booking uuid, p jsonb) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_by is null or app.comms_silent() or not coalesce(nullif(p ->> 'email_anyway', '')::boolean, false)
     or not coalesce((select b.do_not_email from bookings b where b.id = p_booking), false) then return false; end if;
  perform set_config('app.email_anyway', p_booking::text || ' ' || p_by::text, true);
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'email_anyway', 'bookings', p_booking::text, jsonb_build_object('email_anyway', true));
  return true;
end $$;
create function app.email_anyway_end() returns void
language sql security definer set search_path = public, app, pg_temp as $$ select set_config('app.email_anyway', '', true) $$;
revoke all on function app.email_anyway_begin(uuid, uuid, jsonb), app.email_anyway_end() from public, anon, authenticated;
grant execute on function app.email_anyway_begin(uuid, uuid, jsonb), app.email_anyway_end() to service_role;

create or replace function app.app_events_silent() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v text := coalesce(current_setting('app.email_anyway', true), '');
begin
  if app.comms_silent() then new.payload := coalesce(new.payload, '{}'::jsonb) || jsonb_build_object('_silent', true); end if;
  if v <> '' and new.code in ('renter_staff_message', 'insurance_staff_message') and new.payload ->> 'booking_id' = split_part(v, ' ', 1) then
    new.payload := new.payload || jsonb_build_object('_email_anyway', true, '_email_anyway_by', split_part(v, ' ', 2));
  end if;
  return new;
end $$;

create or replace function app.event_silent(p_event app_events) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((p_event.payload ->> '_silent')::boolean, false)
      or (not coalesce((p_event.payload ->> '_email_anyway')::boolean, false)
          and coalesce((select b.do_not_email from bookings b where b.id = app.event_booking(p_event)), false))
$$;

-- the check when the email is sent (7315)
select pg_temp.patch_fn('app.outbox_claim(integer, timestamptz)'::regprocedure,
  $o$where b.id = o.booking_id and b.do_not_email)$o$,
  $n$where b.id = o.booking_id and b.do_not_email)
     and not exists (select 1 from app_events e where e.id = o.event_id and (e.payload ->> '_email_anyway')::boolean)$n$);

-- the chosen email is never turned into a text for a renter who prefers texts: a text stays held on a marked booking
select pg_temp.patch_fn('app.notify_route()'::regprocedure,
  $o$if coalesce((new.payload ->> '_email_only')::boolean, false) then$o$,
  $n$if coalesce((new.payload ->> '_email_only')::boolean, false)
     or exists (select 1 from app_events e where e.id = new.event_id and (e.payload ->> '_email_anyway')::boolean) then$n$);

-- ================================================================ 2. the two places a reply is typed
select pg_temp.patch_fn('public.server_msg(uuid, text, jsonb)'::regprocedure,
  $o$      v_out := app.staff_send_message(p_user, v_gid, nullif(p ->> 'subject', ''), v_body);$o$,
  $n$      perform app.email_anyway_begin(p_user, v_gid, p);
      v_out := app.staff_send_message(p_user, v_gid, nullif(p ->> 'subject', ''), v_body)
        || jsonb_build_object('emailed', coalesce(current_setting('app.email_anyway', true), '') <> '' or not (select b.do_not_email from bookings b where b.id = v_gid));
      perform app.email_anyway_end();$n$);
select pg_temp.patch_fn('public.server_msg(uuid, text, jsonb)'::regprocedure,
  $o$    return jsonb_build_object('ok', true, 'id', v_out ->> 'id');

  elsif p_call = 'replied' then$o$,
  $n$    return jsonb_build_object('ok', true, 'id', v_out ->> 'id') || case when v_out ? 'emailed' then jsonb_build_object('emailed', v_out -> 'emailed') else '{}'::jsonb end;

  elsif p_call = 'replied' then$n$);

select pg_temp.patch_fn('app.booking_email_send_pre6465(uuid, jsonb)'::regprocedure,
  $o$  if v_to = 'adjuster' then
$o$,
  $n$  if v_to = 'adjuster' and b.do_not_email then
    raise exception 'This booking is marked "do not email": the adjuster would not get it' using errcode = '23514';
  end if;
  if v_to = 'adjuster' then
$n$);
select pg_temp.patch_fn('app.booking_email_send_pre6465(uuid, jsonb)'::regprocedure,
  $o$  perform app.ntf_emit(v_code, 'message', v_id, 'sent',$o$,
  $n$  if v_to = 'renter' then perform app.email_anyway_begin(p_by, b.id, p); end if;
  perform app.ntf_emit(v_code, 'message', v_id, 'sent',$n$);
select pg_temp.patch_fn('app.booking_email_send_pre6465(uuid, jsonb)'::regprocedure,
  $o$  return jsonb_build_object('id', v_id,$o$,
  $n$  v_problem := coalesce(current_setting('app.email_anyway', true), '');
  perform app.email_anyway_end();
  return jsonb_build_object('emailed', v_problem <> '' or not b.do_not_email, 'id', v_id,$n$);

-- the screens know the mark
select pg_temp.patch_fn('app.msg_context(uuid, text)'::regprocedure,
  $o$'total_cents', b.total_due_at_booking_cents)$o$, $n$'total_cents', b.total_due_at_booking_cents, 'do_not_email', b.do_not_email)$n$);
select pg_temp.patch_fn('app.booking_conversation_pre0900(uuid, jsonb)'::regprocedure,
  $o$'insurer_billed', app.booking_insurer_billed(b),$o$, $n$'insurer_billed', app.booking_insurer_billed(b), 'do_not_email', b.do_not_email,$n$);

-- ================================================================ 3. the replies that never went out
-- the last reply typed on a marked booking in the last 60 days that no email carried, and nothing reached the renter after it
create function app.replies_not_emailed(p_since timestamptz) returns table (booking_id uuid, booking_number text, last_at timestamptz, replies bigint)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select b.id, b.booking_number, max(m.occurred_at), count(*)
    from messages m join bookings b on b.id = m.booking_id
   where b.do_not_email and not coalesce(b.is_placeholder, false) and m.direction = 'outbound' and m.channel = 'portal' and m.sent_by is not null and m.related_table is null and m.occurred_at > p_since
     and not exists (select 1 from app_events e join notification_outbox o on o.event_id = e.id
                      where e.entity_id = m.id and e.code in ('renter_staff_message', 'insurance_staff_message') and o.audience = 'renter' and o.status = 'sent')
     and not exists (select 1 from notification_outbox o where o.booking_id = b.id and o.audience = 'renter' and o.status = 'sent'
                      and o.code in ('renter_staff_message', 'insurance_staff_message') and o.created_at > m.occurred_at)
     and not exists (select 1 from phone_threads t join phone_activity a on a.thread_id = t.id
                      where t.renter_id = b.renter_id and a.direction = 'out' and a.created_at > m.occurred_at)
   group by b.id, b.booking_number
$$;
revoke all on function app.replies_not_emailed(timestamptz) from public, anon, authenticated;
grant execute on function app.replies_not_emailed(timestamptz) to service_role;

select app.raise_task(p_type => 'renter_message', p_title => 'Our reply never reached the renter: ' || x.booking_number,
    p_detail => 'Our reply of ' || to_char(x.last_at at time zone 'America/Toronto', 'Mon FMDD') || ' stayed in their account, because this booking is marked "do not email". Open Messages, read it, and if it still matters write again and tick Email this reply anyway.',
    p_booking => x.booking_id, p_dedupe => 'reply_not_emailed:' || x.booking_id, p_queue => 'cs')
  from app.replies_not_emailed(now() - interval '60 days') x;

-- ================================================================ 4. the guide and the academy
-- GUIDES 7740 START (generated by supabase/seed/gen-guides.mjs from docs/guides/content; do not edit by hand)
select app.guide_release_section('admin', 'messages', 'chapter', 'what-you-found-in-the-car-and-tires', 'Every conversation that is yours in one place, like a phone''s messages: renters, owners, leads, numbers we do not know yet, live chats, and chats with your team. The list is on the left with the newest first; the chat is on the right. On a phone the list opens a chat full screen, with Back.

## Find a conversation

1. Open **Messages** (in the bar at the bottom of a phone, at the top of the menu on a computer). The number on it is how many conversations have something you have not read.
2. Type a name, a booking number, a car or a word in the search box at the top of the list. The chips narrow the list: **Unread**, **Waiting** (the customer wrote last, with how long), **Handed to me**, **Customers** and **Staff chats**.
3. Press **Pin** to keep a conversation at the top, **Mute** to stop its alerts.
4. An Admin sees every conversation. Customer service, Fleet and Finance see every customer; Sales see their leads and their bookings; field staff the bookings of their jobs.

## Answer

1. The reply goes back the way the person wrote: a text when they texted us, the portal and email when they wrote in the portal or by email, the chat for a live chat. Pick another way under Reply by when the person has more than one.
2. Type and press **Send**. **File** sends a photo or a PDF, **Voice** records a voice note (press **Stop** to send it). **Quick** fills in a ready reply with the renter''s name and booking.
3. Your message shows your name and position. Ticks show Sent, Delivered and Read.

## Staff notes and handing over

1. Tick Staff note (not sent) to write a note only staff see. It shows with a dashed yellow border and is never sent to the customer.
2. Press **Hand over**, choose who takes it and add a note for them. They get an alert, and a reminder when the customer waits 15 minutes for a reply.
3. Press **Details** to see the person beside the chat: their bookings with **Open**, **Payment link** and **Request documents**, and **Send an offer**.

## Chats with your team

1. Your team chats (customer service, Sales, Fleet, Finance, field, everyone) are already in your list.
2. Press **New** and pick a colleague to start a direct chat. An Admin can also make a named group.

## Search and Create at the top

1. The search box at the top of the menu finds pages, bookings, cars, owners and renters.
2. **Create** on the top bar starts the common tasks: **Send an offer**, **Add a rental**, **Record a payment** and **New message**.
', 'Messages', 'Read and answer every conversation, staff notes, hand over, quick replies, team and direct chats.',
  'Every conversation that is yours in one place, like a phone''s messages: renters, owners, leads, numbers we do not know yet, live chats, and chats with your team. The list is on the left with the newest first; the chat is on the right. On a phone the list opens a chat full screen, with Back.

## Find a conversation

1. Open **Messages** (in the bar at the bottom of a phone, at the top of the menu on a computer). The number on it is how many conversations have something you have not read.
2. Type a name, a booking number, a car or a word in the search box at the top of the list. The chips narrow the list: **Unread**, **Waiting** (the customer wrote last, with how long), **Handed to me**, **Customers** and **Staff chats**.
3. Press **Pin** to keep a conversation at the top, **Mute** to stop its alerts.
4. An Admin sees every conversation. Customer service, Fleet and Finance see every customer; Sales see their leads and their bookings; field staff the bookings of their jobs.

## Answer

1. The reply goes back the way the person wrote: a text when they texted us, the portal and email when they wrote in the portal or by email, the chat for a live chat. Pick another way under Reply by when the person has more than one. On a booking marked "do not email", a portal reply stays in the renter''s account: tick Email this reply anyway to email that one reply.
2. Type and press **Send**. **File** sends a photo or a PDF, **Voice** records a voice note (press **Stop** to send it). **Quick** fills in a ready reply with the renter''s name and booking.
3. Your message shows your name and position. Ticks show Sent, Delivered and Read.

## Staff notes and handing over

1. Tick Staff note (not sent) to write a note only staff see. It shows with a dashed yellow border and is never sent to the customer.
2. Press **Hand over**, choose who takes it and add a note for them. They get an alert, and a reminder when the customer waits 15 minutes for a reply.
3. Press **Details** to see the person beside the chat: their bookings with **Open**, **Payment link** and **Request documents**, and **Send an offer**.

## Chats with your team

1. Your team chats (customer service, Sales, Fleet, Finance, field, everyone) are already in your list.
2. Press **New** and pick a colleague to start a direct chat. An Admin can also make a named group.

## Search and Create at the top

1. The search box at the top of the menu finds pages, bookings, cars, owners and renters.
2. **Create** on the top bar starts the common tasks: **Send an offer**, **Add a rental**, **Record a payment** and **New message**.
',
  '<p class="gd-p">Every conversation that is yours in one place, like a phone&#39;s messages: renters, owners, leads, numbers we do not know yet, live chats, and chats with your team. The list is on the left with the newest first; the chat is on the right. On a phone the list opens a chat full screen, with Back.</p><section class="gd-task" id="messages-find-a-conversation" data-gd-task><h2 class="gd-h2">Find a conversation</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Messages</b> (in the bar at the bottom of a phone, at the top of the menu on a computer). The number on it is how many conversations have something you have not read.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Type a name, a booking number, a car or a word in the search box at the top of the list. The chips narrow the list: <b class="gd-ui">Unread</b>, <b class="gd-ui">Waiting</b> (the customer wrote last, with how long), <b class="gd-ui">Handed to me</b>, <b class="gd-ui">Customers</b> and <b class="gd-ui">Staff chats</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Pin</b> to keep a conversation at the top, <b class="gd-ui">Mute</b> to stop its alerts.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An Admin sees every conversation. Customer service, Fleet and Finance see every customer; Sales see their leads and their bookings; field staff the bookings of their jobs.</div></li></ol></div></section><section class="gd-task" id="messages-answer" data-gd-task><h2 class="gd-h2">Answer</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The reply goes back the way the person wrote: a text when they texted us, the portal and email when they wrote in the portal or by email, the chat for a live chat. Pick another way under Reply by when the person has more than one. On a booking marked &quot;do not email&quot;, a portal reply stays in the renter&#39;s account: tick Email this reply anyway to email that one reply.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Type and press <b class="gd-ui">Send</b>. <b class="gd-ui">File</b> sends a photo or a PDF, <b class="gd-ui">Voice</b> records a voice note (press <b class="gd-ui">Stop</b> to send it). <b class="gd-ui">Quick</b> fills in a ready reply with the renter&#39;s name and booking.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Your message shows your name and position. Ticks show Sent, Delivered and Read.</div></li></ol></div></section><section class="gd-task" id="messages-staff-notes-and-handing-over" data-gd-task><h2 class="gd-h2">Staff notes and handing over</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Tick Staff note (not sent) to write a note only staff see. It shows with a dashed yellow border and is never sent to the customer.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Hand over</b>, choose who takes it and add a note for them. They get an alert, and a reminder when the customer waits 15 minutes for a reply.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Details</b> to see the person beside the chat: their bookings with <b class="gd-ui">Open</b>, <b class="gd-ui">Payment link</b> and <b class="gd-ui">Request documents</b>, and <b class="gd-ui">Send an offer</b>.</div></li></ol></div></section><section class="gd-task" id="messages-chats-with-your-team" data-gd-task><h2 class="gd-h2">Chats with your team</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Your team chats (customer service, Sales, Fleet, Finance, field, everyone) are already in your list.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">New</b> and pick a colleague to start a direct chat. An Admin can also make a named group.</div></li></ol></div></section><section class="gd-task" id="messages-search-and-create-at-the-top" data-gd-task><h2 class="gd-h2">Search and Create at the top</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The search box at the top of the menu finds pages, bookings, cars, owners and renters.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Create</b> on the top bar starts the common tasks: <b class="gd-ui">Send an offer</b>, <b class="gd-ui">Add a rental</b>, <b class="gd-ui">Record a payment</b> and <b class="gd-ui">New message</b>.</div></li></ol></div></section>');
select app.guide_release_section('va', 'messages', 'chapter', 'what-you-found-in-the-car-and-tires', 'Every conversation that is yours in one place, like a phone''s messages: renters, owners, leads, numbers we do not know yet, live chats, and chats with your team. The list is on the left with the newest first; the chat is on the right. On a phone the list opens a chat full screen, with Back.

## Find a conversation

1. Open **Messages** (in the bar at the bottom of a phone, at the top of the menu on a computer). The number on it is how many conversations have something you have not read.
2. Type a name, a booking number, a car or a word in the search box at the top of the list. The chips narrow the list: **Unread**, **Waiting** (the customer wrote last, with how long), **Handed to me**, **Customers** and **Staff chats**.
3. Press **Pin** to keep a conversation at the top, **Mute** to stop its alerts.
4. An Admin sees every conversation. Customer service, Fleet and Finance see every customer; Sales see their leads and their bookings; field staff the bookings of their jobs.

## Answer

1. The reply goes back the way the person wrote: a text when they texted us, the portal and email when they wrote in the portal or by email, the chat for a live chat. Pick another way under Reply by when the person has more than one.
2. Type and press **Send**. **File** sends a photo or a PDF, **Voice** records a voice note (press **Stop** to send it). **Quick** fills in a ready reply with the renter''s name and booking.
3. Your message shows your name and position. Ticks show Sent, Delivered and Read.

## Staff notes and handing over

1. Tick Staff note (not sent) to write a note only staff see. It shows with a dashed yellow border and is never sent to the customer.
2. Press **Hand over**, choose who takes it and add a note for them. They get an alert, and a reminder when the customer waits 15 minutes for a reply.
3. Press **Details** to see the person beside the chat: their bookings with **Open**, **Payment link** and **Request documents**, and **Send an offer**.

## Chats with your team

1. Your team chats (customer service, Sales, Fleet, Finance, field, everyone) are already in your list.
2. Press **New** and pick a colleague to start a direct chat.

## Search and Create at the top

1. The search box at the top of the menu finds a booking by its number, the renter''s name or the plate, and the renters, cars and leads your role opens.
2. **Create** on the top bar starts the common tasks: **Send an offer**, **Add a rental**, **Record a payment** and **New message**; field staff also have **Upload a receipt**. A person with two staff functions (for example Sales and Field work) has one menu and one top bar with the pages of both, not two portals.
', 'Messages', 'Read and answer every conversation, staff notes, hand over, quick replies, team and direct chats.',
  'Every conversation that is yours in one place, like a phone''s messages: renters, owners, leads, numbers we do not know yet, live chats, and chats with your team. The list is on the left with the newest first; the chat is on the right. On a phone the list opens a chat full screen, with Back.

## Find a conversation

1. Open **Messages** (in the bar at the bottom of a phone, at the top of the menu on a computer). The number on it is how many conversations have something you have not read.
2. Type a name, a booking number, a car or a word in the search box at the top of the list. The chips narrow the list: **Unread**, **Waiting** (the customer wrote last, with how long), **Handed to me**, **Customers** and **Staff chats**.
3. Press **Pin** to keep a conversation at the top, **Mute** to stop its alerts.
4. An Admin sees every conversation. Customer service, Fleet and Finance see every customer; Sales see their leads and their bookings; field staff the bookings of their jobs.

## Answer

1. The reply goes back the way the person wrote: a text when they texted us, the portal and email when they wrote in the portal or by email, the chat for a live chat. Pick another way under Reply by when the person has more than one. On a booking marked "do not email", a portal reply stays in the renter''s account: tick Email this reply anyway to email that one reply.
2. Type and press **Send**. **File** sends a photo or a PDF, **Voice** records a voice note (press **Stop** to send it). **Quick** fills in a ready reply with the renter''s name and booking.
3. Your message shows your name and position. Ticks show Sent, Delivered and Read.

## Staff notes and handing over

1. Tick Staff note (not sent) to write a note only staff see. It shows with a dashed yellow border and is never sent to the customer.
2. Press **Hand over**, choose who takes it and add a note for them. They get an alert, and a reminder when the customer waits 15 minutes for a reply.
3. Press **Details** to see the person beside the chat: their bookings with **Open**, **Payment link** and **Request documents**, and **Send an offer**.

## Chats with your team

1. Your team chats (customer service, Sales, Fleet, Finance, field, everyone) are already in your list.
2. Press **New** and pick a colleague to start a direct chat.

## Search and Create at the top

1. The search box at the top of the menu finds a booking by its number, the renter''s name or the plate, and the renters, cars and leads your role opens.
2. **Create** on the top bar starts the common tasks: **Send an offer**, **Add a rental**, **Record a payment** and **New message**; field staff also have **Upload a receipt**. A person with two staff functions (for example Sales and Field work) has one menu and one top bar with the pages of both, not two portals.
',
  '<p class="gd-p">Every conversation that is yours in one place, like a phone&#39;s messages: renters, owners, leads, numbers we do not know yet, live chats, and chats with your team. The list is on the left with the newest first; the chat is on the right. On a phone the list opens a chat full screen, with Back.</p><section class="gd-task" id="messages-find-a-conversation" data-gd-task><h2 class="gd-h2">Find a conversation</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Messages</b> (in the bar at the bottom of a phone, at the top of the menu on a computer). The number on it is how many conversations have something you have not read.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Type a name, a booking number, a car or a word in the search box at the top of the list. The chips narrow the list: <b class="gd-ui">Unread</b>, <b class="gd-ui">Waiting</b> (the customer wrote last, with how long), <b class="gd-ui">Handed to me</b>, <b class="gd-ui">Customers</b> and <b class="gd-ui">Staff chats</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Pin</b> to keep a conversation at the top, <b class="gd-ui">Mute</b> to stop its alerts.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An Admin sees every conversation. Customer service, Fleet and Finance see every customer; Sales see their leads and their bookings; field staff the bookings of their jobs.</div></li></ol></div></section><section class="gd-task" id="messages-answer" data-gd-task><h2 class="gd-h2">Answer</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The reply goes back the way the person wrote: a text when they texted us, the portal and email when they wrote in the portal or by email, the chat for a live chat. Pick another way under Reply by when the person has more than one. On a booking marked &quot;do not email&quot;, a portal reply stays in the renter&#39;s account: tick Email this reply anyway to email that one reply.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Type and press <b class="gd-ui">Send</b>. <b class="gd-ui">File</b> sends a photo or a PDF, <b class="gd-ui">Voice</b> records a voice note (press <b class="gd-ui">Stop</b> to send it). <b class="gd-ui">Quick</b> fills in a ready reply with the renter&#39;s name and booking.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Your message shows your name and position. Ticks show Sent, Delivered and Read.</div></li></ol></div></section><section class="gd-task" id="messages-staff-notes-and-handing-over" data-gd-task><h2 class="gd-h2">Staff notes and handing over</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Tick Staff note (not sent) to write a note only staff see. It shows with a dashed yellow border and is never sent to the customer.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Hand over</b>, choose who takes it and add a note for them. They get an alert, and a reminder when the customer waits 15 minutes for a reply.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Details</b> to see the person beside the chat: their bookings with <b class="gd-ui">Open</b>, <b class="gd-ui">Payment link</b> and <b class="gd-ui">Request documents</b>, and <b class="gd-ui">Send an offer</b>.</div></li></ol></div></section><section class="gd-task" id="messages-chats-with-your-team" data-gd-task><h2 class="gd-h2">Chats with your team</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Your team chats (customer service, Sales, Fleet, Finance, field, everyone) are already in your list.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">New</b> and pick a colleague to start a direct chat.</div></li></ol></div></section><section class="gd-task" id="messages-search-and-create-at-the-top" data-gd-task><h2 class="gd-h2">Search and Create at the top</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The search box at the top of the menu finds a booking by its number, the renter&#39;s name or the plate, and the renters, cars and leads your role opens.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Create</b> on the top bar starts the common tasks: <b class="gd-ui">Send an offer</b>, <b class="gd-ui">Add a rental</b>, <b class="gd-ui">Record a payment</b> and <b class="gd-ui">New message</b>; field staff also have <b class="gd-ui">Upload a receipt</b>. A person with two staff functions (for example Sales and Field work) has one menu and one top bar with the pages of both, not two portals.</div></li></ol></div></section>');
-- GUIDES 7740 END
update academy_lessons l set updated_at = now(), scenes = l.scenes ||
  '[{"caption": "Do not email", "say": "Some bookings are marked do not email. Your reply then stays in the renter''s account. To send it by email too, tick Email this reply anyway before you press Send. It counts for that one reply."}]'::jsonb
  from academy_sections s where s.id = l.section_id and s.slug = 'r982-messages' and l.sort = 1;
