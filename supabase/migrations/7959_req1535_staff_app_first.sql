-- 7959 (REQ-1535, owner Jan 1 2027: "Staff should be getting messaged through their app or website, and the fallback should be WhatsApp and then text.
-- Texts are costly, so we should try to minimize how many texts we're sending."):
--   1. An automatic text to a staff member waits while the alert on their phone or browser is tried: 5 minutes when it is urgent, an hour for
--      paperwork that can wait, else 10 minutes. It starts after their quiet hours, like the alert. A person with no alert device waits for nothing.
--   2. When it is due and they opened the alert, it is not sent. Every other case sends it: nothing here can lose a message.
--   3. Typographic signs (curly quotes, long dashes, the one-sign ellipsis) make a text go out in parts of 67 letters in place of 153. They become plain.
--   4. The three automatic welcome texts (a form, a lead, a request) fit in one text each (they were two).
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

-- the staff member a text is for: an automatic one with an alert beside it (a code to sign in, or a text a person wrote, has none)
create function app.staff_text_person(o phone_outbox) returns uuid
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select u.id from users u
   where o.sent_by is null and u.status = 'active'
     and (u.id = o.user_id or (o.user_id is null and u.phone = o.to_number))
     and exists (select 1 from user_roles r where r.user_id = u.id and r.role::text in ('admin', 'va', 'field'))
     and (o.kind = 'staff' or (o.kind = 'notify' and exists (select 1 from notification_catalogue c where c.code = o.sms_kind and c.audience like 'staff%' and c.push_topic is not null)))
   order by u.created_at limit 1
$$;

create function app.staff_text_wait(p_kind text, p_urgent boolean) returns interval
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case when p_urgent or p_kind = 'not_back' or app.staff_notice_urgent(p_kind) then interval '5 minutes'
              when p_kind = 'handover_unfinished' then interval '60 minutes'
              else interval '10 minutes' end
$$;

create function app.tg_staff_app_first() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v_user uuid;
begin
  if new.status <> 'queued' or new.kind not in ('staff', 'notify') or new.sent_by is not null then return new; end if;
  v_user := app.staff_text_person(new);
  if v_user is not null and coalesce((app.settings()).push_enabled, true) and exists (select 1 from push_subscriptions p where p.user_id = v_user) then
    new.send_after := greatest(new.send_after, now()) + app.staff_text_wait(coalesce(new.sms_kind, ''), coalesce(new.urgent, false));
  end if;
  return new;
exception when others then
  raise warning 'app first: %', sqlerrm;   -- the text then goes at its own time
  return new;
end $$;
-- after the quiet hours and the person's own choices, before the time it is due is noted (send_latency)
create trigger phone_outbox_zzzz_app_first before insert on phone_outbox for each row execute function app.tg_staff_app_first();

-- they opened the alert about the same thing: the same event, or the same kind about the same booking
create function app.staff_text_seen(o phone_outbox) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (
    select 1 from notifications n left join app_events e on e.id = n.event_id
     where n.user_id = app.staff_text_person(o) and n.read_at is not null and n.created_at > o.created_at - interval '15 minutes'
       and (n.event_id = (select x.event_id from notification_outbox x where x.id = o.notification_id)
            or (coalesce(o.sms_kind, '') <> ''
                and (n.code in (o.sms_kind, 'staff_' || o.sms_kind) or e.payload ->> 'rule' in (o.sms_kind, 'booking_' || o.sms_kind))
                and (o.booking_id is null or o.booking_id = e.entity_id or o.booking_id::text = e.payload ->> 'booking_id'))))
$$;

select pg_temp.patch_fn('app.text_drop_reason(phone_outbox,timestamptz)'::regprocedure,
  $o$  return app.text_drop_reason_pre7573(o, p_now);$o$,
  $n$  if o.kind in ('staff', 'notify') and o.sent_by is null and app.staff_text_seen(o) then   -- 7959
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
