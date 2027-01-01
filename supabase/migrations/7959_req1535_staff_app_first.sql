-- 7959 (REQ-1535, owner Jan 1 2027: "Staff should be getting messaged through their app or website, and the fallback should be WhatsApp and then text.
-- Texts are costly, so we should try to minimize how many texts we're sending."):
--   1. An automatic text to a staff member waits while the alert on their phone or browser is tried: 5 minutes when it is urgent, an hour for
--      paperwork that can wait, else 10 minutes. It starts after their quiet hours, like the alert. A person with no alert device waits for nothing.
--   2. When it is due and they opened the alert, it is not sent. Every other case sends it: nothing here can lose a message.
--   3. Typographic signs (curly quotes, long dashes, the one-sign ellipsis) make a text go out in parts of 67 letters in place of 153. They become plain.
--   4. The three automatic welcome texts (a form, a lead, a request) fit in one text each (they were two).
--   5. The alert must ring first: field staff had no phone or browser alert for a car that is not back, a shift or a meeting (topic alerts),
--      and an office person who also does field work had none for their jobs (topic handovers). Both topics were not even on their list.
-- WhatsApp comes between the two with REQ-1536, once the number is connected.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7959: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- the staff member an automatic text of app.staff_text is for: each of those has an alert beside it. A text that stands in for an email (kind
-- notify) is not one: it has its own rule (app alerts instead of texts), may hold several notices in one, and an email takes over when it is skipped
create function app.staff_text_person(o phone_outbox) returns uuid
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select u.id from users u
   where o.sent_by is null and u.status = 'active'
     and (u.id = o.user_id or (o.user_id is null and u.phone = o.to_number))
     and exists (select 1 from user_roles r where r.user_id = u.id and r.role::text in ('admin', 'va', 'field'))
     and o.kind = 'staff' and coalesce(o.sms_kind, '') not in ('', 'contact_confirm', 'lead_welcome', 'request_welcome')
   order by u.created_at limit 1
$$;

create function app.staff_text_wait(p_kind text, p_urgent boolean) returns interval
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case when p_urgent or p_kind = 'not_back' or app.staff_notice_urgent(p_kind) then interval '5 minutes'
              when p_kind = 'handover_unfinished' then interval '60 minutes'
              else interval '10 minutes' end
$$;

-- a device of theirs that takes this kind of alert and has not been refusing them
create function app.staff_text_device(p_user uuid, p_kind text) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce((app.settings()).push_enabled, true) and exists (
    select 1 from push_subscriptions p
     where p.user_id = p_user and p.refusals = 0
       and coalesce((select r.topic from staff_alert_rules r where r.rule in (p_kind, 'booking_' || p_kind) and r.enabled order by r.rule limit 1),
                    (select c.push_topic from notification_catalogue c where c.code = 'staff_' || p_kind)) = any (coalesce(p.topics, app.push_topics(p_user))))
$$;

create function app.tg_staff_app_first() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v_user uuid;
begin
  if new.status <> 'queued' or new.kind <> 'staff' or new.sent_by is not null then return new; end if;
  v_user := app.staff_text_person(new);
  if v_user is not null and app.staff_text_device(v_user, new.sms_kind) then
    new.send_after := greatest(new.send_after, now()) + app.staff_text_wait(coalesce(new.sms_kind, ''), coalesce(new.urgent, false));
  end if;
  return new;
exception when others then
  raise warning 'app first: %', sqlerrm;   -- the text then goes at its own time
  return new;
end $$;
-- after the quiet hours and the person's own choices, before the time it is due is noted (send_latency)
create trigger phone_outbox_zzzz_app_first before insert on phone_outbox for each row execute function app.tg_staff_app_first();

-- they opened the alert of the same kind about the same booking (handover_unfinished has no booking: it is one a day for
-- each person; any other text without a booking just waits and goes)
create function app.staff_text_seen(o phone_outbox) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (
    select 1 from notifications n left join app_events e on e.id = n.event_id
     where n.user_id = app.staff_text_person(o) and n.read_at is not null and n.created_at > o.created_at - interval '15 minutes'
       and (n.code = 'staff_' || o.sms_kind or e.payload ->> 'rule' in (o.sms_kind, 'booking_' || o.sms_kind))
       and ((o.booking_id is null and o.sms_kind = 'handover_unfinished') or o.booking_id = e.entity_id or o.booking_id::text = e.payload ->> 'booking_id'))
$$;

select pg_temp.patch_fn('app.text_drop_reason(phone_outbox,timestamptz)'::regprocedure,
  $o$  return app.text_drop_reason_pre7573(o, p_now);$o$,
  $n$  if o.kind = 'staff' and o.sent_by is null and app.staff_text_seen(o) then   -- 7959
    return 'not sent: they opened the alert in the app or on the website';
  end if;
  return app.text_drop_reason_pre7573(o, p_now);$n$);

-- plain signs: one curly quote costs as much as a second text
create function app.text_plain(p text) returns text
language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  select replace(translate(p, chr(8216) || chr(8217) || chr(8218) || chr(8220) || chr(8221) || chr(8222) || chr(8208) || chr(8209) || chr(8210) || chr(8211) || chr(8212) || chr(8226) || chr(160) || chr(8239) || chr(8201) || chr(8203) || chr(8288) || chr(65279),
                            '''''''"""-----' || '-   '), chr(8230), '...')
$$;

create function app.tg_text_plain() returns trigger
language plpgsql set search_path to 'public', 'app', 'pg_temp' as $$
declare v text := app.text_plain(new.body);
begin
  if length(v) between 1 and 1600 then new.body := v; end if;
  return new;
end $$;
-- before every check that reads the words
create trigger a0_text_plain before insert on phone_outbox for each row execute function app.tg_text_plain();

select pg_temp.patch_fn('app.contact_confirm(text,text,text,text,text)'::regprocedure,
  $o$Any question? Just reply here. Save us as a contact: https://carmacars.ca/carmacars.vcf Reply STOP to opt out.'$o$,
  $n$Save us as a contact: carmacars.ca/carmacars.vcf Reply STOP to opt out.'$n$);
select pg_temp.patch_fn('app.lead_first_touch()'::regprocedure, $o$Save us as a contact: https://carmacars.ca/carmacars.vcf Reply STOP to opt out.'$o$, $n$Save us as a contact: carmacars.ca/carmacars.vcf Reply STOP to opt out.'$n$);
select pg_temp.patch_fn('app.request_first_touch()'::regprocedure,
  $o$Any question? Just reply here. Save us as a contact: https://carmacars.ca/carmacars.vcf Reply STOP to opt out.'$o$,
  $n$Save us as a contact: carmacars.ca/carmacars.vcf Reply STOP to opt out.'$n$);

-- 5. the topics
select pg_temp.patch_fn('app.push_default_topics(text)'::regprocedure, $o$array['handovers', 'payments']$o$, $n$array['handovers', 'payments', 'alerts']$n$);
select pg_temp.patch_fn('app.push_user_defaults(uuid)'::regprocedure, $o$then array['leads', 'visitors']::text[] else '{}'::text[] end$o$,
  $n$then array['leads', 'visitors']::text[] else '{}'::text[] end
         || case when app.push_role(p_user) = 'staff' and exists (select 1 from user_roles r where r.user_id = p_user and r.role::text = 'field') then array['handovers', 'payments']::text[] else '{}'::text[] end$n$);
-- a choice saved before could not hold a topic that was not on the list: it gets the one it missed, once
update push_preferences p set topics = p.topics || array['alerts'], updated_at = now()
 where app.push_role(p.user_id) = 'field' and not 'alerts' = any (p.topics);
update push_subscriptions p set topics = p.topics || array['alerts'] where p.topics is not null and app.push_role(p.user_id) = 'field' and not 'alerts' = any (p.topics);
update push_preferences p set topics = p.topics || array['handovers'], updated_at = now()
 where app.push_role(p.user_id) = 'staff' and not 'handovers' = any (p.topics) and exists (select 1 from user_roles r where r.user_id = p.user_id and r.role::text = 'field');
update push_subscriptions p set topics = p.topics || array['handovers']
 where p.topics is not null and app.push_role(p.user_id) = 'staff' and not 'handovers' = any (p.topics) and exists (select 1 from user_roles r where r.user_id = p.user_id and r.role::text = 'field');

-- the database's own helpers: nobody calls them from outside
revoke all on function app.staff_text_person(phone_outbox), app.staff_text_wait(text, boolean), app.staff_text_device(uuid, text), app.tg_staff_app_first(), app.staff_text_seen(phone_outbox) from public, anon, authenticated;
grant execute on function app.staff_text_person(phone_outbox), app.staff_text_wait(text, boolean), app.staff_text_device(uuid, text), app.tg_staff_app_first(), app.staff_text_seen(phone_outbox) to service_role;
