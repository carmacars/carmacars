-- 5690_req613_contact_guard.sql
-- REQ-613 (owner, Dec 4): "make sure that nobody in live chats or texts or anything is allowed to ever send an email or a
-- phone number to any customers." Correction Dec 4 11:10: the company's own phone number and email addresses are always
-- allowed (signatures, contact details); any other phone number or email address is blocked.
--
--   app.contact_leaks(text)   the phone numbers and email addresses in a text that are not the company's own. The company's:
--                             site_settings phone, whatsapp, roadside_phone, public_email, owners_email; program_settings
--                             company_phone, incident_line_phone, company_email; and any address at carmacars.ca.
--   Triggers (the one place every channel goes through, so no screen or route can skip it):
--     chat_messages    staff: refused with the reason. AI: the contact is replaced by "[contact removed]" and logged.
--     messages         outbound free text (no template) sent_by a person (email, text, WhatsApp, portal): refused. With no
--                      sender (an AI reply): scrubbed and logged. Messages made from a template are untouched.
--     phone_outbox     texts of staff: refused. Texts of the system with no person: scrubbed and logged.
--   contact_blocks       one row per blocked or removed contact (the value masked), for Admins. Refusals are logged by the
--                        website (server_log_contact_block) because a refused statement cannot keep its own log row.
-- No applied migration is edited.

create table if not exists contact_blocks (
  id        uuid primary key default gen_random_uuid(),
  at        timestamptz not null default now(),
  action    text not null check (action in ('blocked', 'removed')),
  kind      text not null check (kind in ('email', 'phone', 'unknown')),
  channel   text not null,
  masked    text,
  sender_id uuid references users (id) on delete set null,
  detail    text check (char_length(detail) <= 300)
);
create index if not exists contact_blocks_at_idx on contact_blocks (at desc);
alter table contact_blocks enable row level security;
create policy admin_all on contact_blocks for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_contact_blocks after insert or update or delete on contact_blocks for each row execute function app.audit_row();
comment on table contact_blocks is 'REQ-613 (5690): a phone number or email address that staff or the AI tried to send to a customer. The value is masked.';

create function app.contact_mask(p text) returns text language sql immutable as $$
  select case when p like '%@%' then left(split_part(p, '@', 1), 1) || '***@' || split_part(p, '@', 2)
              else left(regexp_replace(p, '[^0-9]', '', 'g'), 3) || '***' || right(regexp_replace(p, '[^0-9]', '', 'g'), 2) end
$$;

-- every phone number and email address in the text that is not the company's, as written
create function app.contact_leaks(p_body text) returns text[]
language plpgsql stable security definer set search_path = public, app as $$
declare
  s record; g record; v_out text[] := '{}'; v_phones text[] := '{}'; v_emails text[] := '{}'; m text;
begin
  if p_body is null or p_body = '' then return v_out; end if;
  select s1.phone, s1.whatsapp, s1.roadside_phone, s1.public_email, s1.owners_email into s from site_settings s1 limit 1;
  select p1.company_phone, p1.incident_line_phone, p1.company_email into g from program_settings p1 limit 1;
  v_phones := array_remove(array[app.phone_e164(s.phone), app.phone_e164(s.whatsapp), app.phone_e164(s.roadside_phone),
                                 app.phone_e164(g.company_phone), app.phone_e164(g.incident_line_phone)], null);
  v_emails := array_remove(array[lower(btrim(coalesce(s.public_email, ''))), lower(btrim(coalesce(s.owners_email, ''))),
                                 lower(btrim(coalesce(g.company_email, '')))], '');
  for m in select (regexp_matches(p_body, '([A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)+)', 'g'))[1] loop
    if lower(m) = any (v_emails) or lower(split_part(m, '@', 2)) = 'carmacars.ca' then continue; end if;
    v_out := v_out || m;
  end loop;
  for m in select (regexp_matches(p_body,
      '((?<![0-9A-Za-z\-$#.])(?:\+?1[ .\-]?)?\(?[2-9][0-9]{2}\)?[ .\-]?[2-9][0-9]{2}[ .\-]?[0-9]{4}(?![0-9])|(?<![0-9A-Za-z$#.])\+[0-9]{1,3}[ .\-]?[0-9]{2,4}[ .\-]?[0-9]{3,4}[ .\-]?[0-9]{3,4}(?![0-9]))', 'g'))[1] loop
    if app.phone_e164(m) = any (v_phones) then continue; end if;
    v_out := v_out || m;
  end loop;
  return v_out;
end $$;
revoke all on function app.contact_leaks(text) from public, anon, authenticated;
grant execute on function app.contact_leaks(text) to service_role;

-- the text with every leak replaced
create function app.contact_scrub(p_body text) returns text
language plpgsql stable security definer set search_path = public, app as $$
declare v_body text := p_body; m text;
begin
  foreach m in array app.contact_leaks(p_body) loop v_body := replace(v_body, m, '[contact removed]'); end loop;
  return v_body;
end $$;
revoke all on function app.contact_scrub(text) from public, anon, authenticated;
grant execute on function app.contact_scrub(text) to service_role;

create function app.contact_refuse(p_body text) returns void
language plpgsql stable set search_path = public, app as $$
declare v text[] := app.contact_leaks(p_body);
begin
  if coalesce(array_length(v, 1), 0) > 0 then
    raise exception 'Not sent: the message has % (%). Do not send a phone number or email address to a customer. Remove it and send again.',
      case when v[1] like '%@%' then 'an email address' else 'a phone number' end, app.contact_mask(v[1]) using errcode = 'P0001';
  end if;
end $$;

create function app.contact_log_removed(p_channel text, p_body text, p_sender uuid) returns void
language plpgsql security definer set search_path = public, app as $$
declare m text;
begin
  foreach m in array app.contact_leaks(p_body) loop
    insert into contact_blocks (action, kind, channel, masked, sender_id) values ('removed', case when m like '%@%' then 'email' else 'phone' end, p_channel, app.contact_mask(m), p_sender);
  end loop;
end $$;

revoke all on function app.contact_log_removed(text, text, uuid) from public, anon, authenticated;
grant execute on function app.contact_log_removed(text, text, uuid) to service_role;

create function app.tg_contact_chat() returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if new.sender = 'staff' then perform app.contact_refuse(new.body);
  elsif new.sender = 'ai' and coalesce(array_length(app.contact_leaks(new.body), 1), 0) > 0 then
    perform app.contact_log_removed('chat', new.body, null); new.body := app.contact_scrub(new.body);
  end if;
  return new;
end $$;
create trigger chat_messages_a1_contact before insert on chat_messages for each row execute function app.tg_contact_chat();

create function app.tg_contact_messages() returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if new.direction <> 'outbound' or new.channel not in ('email', 'sms', 'whatsapp', 'portal') then return new; end if;
  -- a template (the system's own message) and an email from the insurer address (kept as email: to an adjuster; the renter's
  -- copy is a portal message, which is checked) are not checked
  if new.template_code is not null or (new.channel = 'email' and lower(coalesce(new.from_address, '')) like '%blindspot%') then return new; end if;
  if new.sent_by is not null then perform app.contact_refuse(coalesce(new.subject, '') || ' ' || coalesce(new.body, ''));
  elsif new.channel in ('sms', 'whatsapp') and coalesce(array_length(app.contact_leaks(new.body), 1), 0) > 0 then
    perform app.contact_log_removed(new.channel, new.body, null); new.body := app.contact_scrub(new.body);
  end if;
  return new;
end $$;
create trigger messages_a1_contact before insert on messages for each row execute function app.tg_contact_messages();

create function app.tg_contact_phone_outbox() returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if new.kind <> 'staff' then return new; end if;
  if new.sent_by is not null then perform app.contact_refuse(new.body);
  elsif coalesce(array_length(app.contact_leaks(new.body), 1), 0) > 0
        -- a text to our own team (an alert with the renter's phone, REQ-0970) is not a text to a customer
        and not exists (select 1 from users u where app.phone_e164(u.phone) = app.phone_e164(new.to_number)
                          and (exists (select 1 from staff_profiles sp where sp.user_id = u.id) or exists (select 1 from user_roles ur where ur.user_id = u.id and ur.role = 'admin'))) then
    perform app.contact_log_removed('sms', new.body, null); new.body := app.contact_scrub(new.body);
  end if;
  return new;
end $$;
create trigger phone_outbox_a1_contact before insert on phone_outbox for each row execute function app.tg_contact_phone_outbox();

-- the website logs a refusal it caught (a refused statement cannot keep its own log row)
create function public.server_log_contact_block(p_by uuid, p_channel text, p_detail text) returns void
language sql security definer set search_path = public, app as $$
  insert into contact_blocks (action, kind, channel, masked, sender_id, detail)
  values ('blocked', case when p_detail like '%an email address%' then 'email' when p_detail like '%a phone number%' then 'phone' else 'unknown' end,
          left(coalesce(p_channel, 'unknown'), 60), substring(p_detail from '\(([^)]*)\)'), p_by, left(p_detail, 300))
$$;
revoke all on function public.server_log_contact_block(uuid, text, text) from public, anon, authenticated;
grant execute on function public.server_log_contact_block(uuid, text, text) to service_role;
