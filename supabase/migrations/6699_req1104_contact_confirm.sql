-- 6699 (REQ-1104): everyone who leaves a phone number or an email on the site gets one short confirmation.
--
-- Owner, Dec 12: "Every time a phone number and email is put anywhere on our website, a text and an email should be sent".
-- The CASL-safe version: when a visitor leaves a mobile number and/or an email address (any form, the chat, the phone
-- number box, the discount game, a request, the app, which calls the same server), the contact they gave gets ONE short
-- branded text and/or email about what they asked for or were viewing, with STOP (text) and a stop link (email).
--   * at most once per person a day, across every form (contact_confirmations, one row a channel, contact and day);
--     the first-touch texts and emails of 5650 take the same slot, so nobody gets both on one day
--   * never to a number that texted STOP (phone_threads.opted_out_at, renters.sms_opt_out_at), an address that
--     unsubscribed or bounced (email_suppressions), staff, owners, test accounts (app.contact_confirm_internal),
--     the sign-up form and the owner application (each sends its own email), or a number outside Canada and the US (REQ-250)
--   * the text holds no phone number or address (REQ-613); the email is code, no AI
--   * Program settings contact_confirm_enabled turns it all off
-- Hooks: contact_captures (every typed contact: forms, chat, game, phone number box) and leads of kinds the first touch
-- does not cover (buyer, finance, detailing, bodyshop, auto_service and the other web forms).

set local check_function_bodies = off;

alter table program_settings add column if not exists contact_confirm_enabled boolean not null default true;
comment on column program_settings.contact_confirm_enabled is 'REQ-1104 (6699): a visitor who leaves a mobile number or an email gets one confirmation text and email a day.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

create table if not exists contact_confirmations (
  id         uuid primary key default gen_random_uuid(),
  channel    text not null check (channel in ('text', 'email')),
  contact    text not null check (length(contact) between 5 and 200),   -- +1 number or lower-case address
  sent_on    date not null default app.today(),
  source     text not null,
  created_at timestamptz not null default now(),
  unique (channel, contact, sent_on)
);
comment on table contact_confirmations is 'REQ-1104 (6699): the once-a-day registry of confirmation texts and emails (one row a channel, contact and day, across every form).';
alter table contact_confirmations enable row level security;
create policy admin_all on contact_confirmations for select to authenticated using (app.is_admin());
revoke all on contact_confirmations from public, anon, authenticated;
grant select on contact_confirmations to authenticated;
create trigger audit_contact_confirmations after insert or update or delete on contact_confirmations for each row execute function app.audit_row();
grant all on contact_confirmations to service_role;

-- staff, owners and test accounts (by account, by owner record and by the phone thread's own match)
create or replace function app.contact_confirm_internal(p_email text, p_phone text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.is_test_email(p_email)
      or exists (select 1 from users u
                  where (lower(u.email) = p_email or (p_phone is not null and app.phone_e164(u.phone) = p_phone))
                    and (u.is_test or exists (select 1 from user_roles r where r.user_id = u.id and r.role in ('admin', 'va', 'field', 'owner'))))
      or exists (select 1 from owners o where lower(o.email) = p_email or (p_phone is not null and app.phone_e164(o.phone) = p_phone))
      or (p_phone is not null and exists (select 1 from phone_threads t where t.number = p_phone and t.match_kind in ('staff', 'owner')))
$$;

-- the day's slot for one contact: true for the first caller of the day
create or replace function app.contact_confirm_claim(p_channel text, p_contact text, p_source text) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  insert into contact_confirmations (channel, contact, source) values (p_channel, p_contact, left(coalesce(p_source, 'site'), 60))
  on conflict (channel, contact, sent_on) do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- what the person asked for or was viewing, in words that read after "Thanks for"
create or replace function app.contact_confirm_what(p_form text, p_page text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_form
    when 'booking_request' then 'your booking request'
    when 'contact' then 'your message'
    when 'owner_application' then 'your interest in listing your car'
    when 'owner_lead' then 'your interest in listing your car'
    when 'chat' then 'chatting with us'
    when 'game' then 'playing our game'
    when 'phone_gate' then case when coalesce(p_page, '') like '/cars/%' then 'looking at one of our cars' else 'looking at our cars' end
    else 'getting in touch'
  end
$$;

create or replace function app.contact_confirm(p_name text, p_email text, p_phone text, p_source text, p_what text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  v_email text := app.capture_clean_email(p_email);
  v_to text := app.phone_e164(p_phone);
  v_first text := coalesce(nullif(initcap(split_part(btrim(coalesce(p_name, '')), ' ', 1)), ''), 'there');
  v_what text := coalesce(nullif(btrim(p_what), ''), 'getting in touch');
  v_token uuid;
  v_out jsonb := '{}'::jsonb;
  c notification_catalogue;
  o phone_outbox;
begin
  if not s.contact_confirm_enabled then return v_out; end if;
  -- Canada and the US only (REQ-250)
  if v_to is null or v_to !~ '^\+1[0-9]{10}$' then v_to := null; end if;
  if v_email is null and v_to is null then return v_out; end if;
  if app.contact_confirm_internal(v_email, v_to) then return v_out; end if;
  -- the email
  if v_email is not null and not app.email_suppressed(v_email, true) then
    select * into c from notification_catalogue where code = 'contact_confirm' and is_enabled;
    if c.code is not null and app.contact_confirm_claim('email', v_email, p_source) then
      v_token := gen_random_uuid();
      insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, dedupe_key, status, send_after, unsubscribe_token)
      values ('contact_confirm', 'transactional', coalesce(c.priority, 2), 'renter', v_email, nullif(btrim(p_name), ''), 'contact', null,
              jsonb_build_object('first_name', v_first, 'what', v_what,
                                 'unsubscribe_url', s.notify_base_url || s.notify_unsubscribe_path || '?token=' || v_token::text,
                                 'stop_url', s.notify_base_url || s.notify_unsubscribe_path || '?token=' || v_token::text),
              'contact-confirm:' || v_email || ':' || app.today(), 'queued', now(), v_token)
      on conflict (dedupe_key) do nothing;
      v_out := v_out || jsonb_build_object('email', true);
    end if;
  end if;
  -- the text
  if v_to is not null
     and not exists (select 1 from phone_threads t where t.number = v_to and t.opted_out_at is not null)
     and not exists (select 1 from renters r where app.phone_e164(r.mobile) = v_to and r.sms_opt_out_at is not null)
     and app.contact_confirm_claim('text', v_to, p_source) then
    o := app.phone_outbox_put(v_to,
      'Hi ' || v_first || ', it''s CarmaCars. Thanks for ' || v_what || '. A real person is on it and will be in touch if you asked us something. Save us as a contact: https://carmacars.ca/carmacars.vcf Reply STOP to opt out.',
      'staff', null, null, 'contact_confirm', null, 'contact-confirm:' || v_to || ':' || app.today(), now(), 'queued', null);
    v_out := v_out || jsonb_build_object('text', true);
  end if;
  return v_out;
exception when others then
  -- a failure here never stops the form
  raise warning 'contact_confirm: %', sqlerrm;
  return v_out;
end $$;

-- ================================================================ hooks
create or replace function app.contact_capture_confirm() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  -- the sign-up (its sign-in link goes out) and the owner application (its receipt owner_application_received goes out) send their own
  if new.form in ('signup', 'owner_application') then return new; end if;
  if tg_op = 'UPDATE' and new.email is not distinct from old.email and new.phone is not distinct from old.phone then return new; end if;
  perform app.contact_confirm(new.name, new.email, new.phone, 'capture:' || new.form, app.contact_confirm_what(new.form, new.page));
  return new;
end $$;
drop trigger if exists contact_captures_confirm on contact_captures;
create trigger contact_captures_confirm after insert or update of email, phone on contact_captures for each row execute function app.contact_capture_confirm();

-- the leads the first touch does not cover (it takes contact and owner_program): a form sent on the website
create or replace function app.lead_contact_confirm() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.source <> 'web' or new.status <> 'new' or new.kind in ('contact', 'owner_program') then return new; end if;
  perform app.contact_confirm(new.name, new.email, new.phone, 'lead:' || new.kind,
    case when new.kind = 'buyer' then 'your car search request' when new.kind = 'finance' then 'your financing request'
         when new.kind in ('detailing', 'bodyshop', 'auto_service') then 'your service request' else 'your request' end);
  return new;
end $$;
drop trigger if exists leads_contact_confirm on leads;
create trigger leads_contact_confirm after insert on leads for each row execute function app.lead_contact_confirm();

-- 5650's first touch (a contact or owner message sent on the website) and the request text take the same day slot:
-- the confirmation of a typed form already went, so the "we got your message" text and email wait for tomorrow
create or replace function app.lead_first_touch() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  c notification_catalogue;
  v_first text := coalesce(nullif(initcap(split_part(btrim(coalesce(new.name, '')), ' ', 1)), ''), 'there');
  v_to text;
  v_email text := lower(btrim(coalesce(new.email, '')));
  v_due timestamptz;
  o phone_outbox;
begin
  if new.kind not in ('contact', 'owner_program') or new.source <> 'web' or new.status <> 'new' or not s.lead_first_touch_enabled then return new; end if;
  if v_email like '%_@_%._%' and not app.contact_confirm_internal(v_email, null) and not app.email_suppressed(v_email, true)
     and app.contact_confirm_claim('email', v_email, 'lead:' || new.kind) then
    select * into c from notification_catalogue where code = 'lead_welcome';
    if c.code is not null then
      insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, dedupe_key, status, send_after)
      values ('lead_welcome', 'transactional', coalesce(c.priority, 2), 'renter', v_email, new.name, 'lead', new.id,
              jsonb_build_object('first_name', v_first), 'lead-welcome:' || new.id, 'queued', now())
      on conflict (dedupe_key) do nothing;
    end if;
  end if;
  v_to := app.phone_e164(new.phone);
  if v_to ~ '^\+1[0-9]{10}$' then
    v_due := now();
    -- the text only when the number's slot is free today; the missed call is not a text and always goes
    if not app.contact_confirm_internal(null, v_to) and app.contact_confirm_claim('text', v_to, 'lead:' || new.kind) then
      o := app.phone_outbox_put(v_to,
        'Hi ' || v_first || ', it''s CarmaCars. Thanks for reaching out, we got your message and a real person is on it now. Just reply here if you want to add anything. Save us as a contact: https://carmacars.ca/carmacars.vcf Reply STOP to opt out.',
        'staff', null, null, 'lead_welcome', null, 'lead-text:' || new.id, v_due, 'queued', null);
      if o.thread_id is not null then
        update phone_threads set lead_id = coalesce(lead_id, new.id), match_kind = case when match_kind = 'unknown' then 'lead' else match_kind end where id = o.thread_id;
      end if;
    end if;
    insert into lead_first_calls (lead_id, to_number, due_at) values (new.id, v_to, v_due) on conflict (lead_id) do nothing;
  end if;
  return new;
exception when others then
  raise warning 'lead_first_touch: %', sqlerrm;
  return new;
end $$;

-- a renter's booking request text (5650) takes the number's slot too; the missed call stays
create or replace function app.request_first_touch() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  v_to text;
  v_first text;
  v_due timestamptz;
  o phone_outbox;
begin
  if new.kind <> 'requested' or new.actor_type <> 'renter' or not (app.settings()).lead_first_touch_enabled then return new; end if;
  select rn.mobile, rn.legal_name, rn.id as renter_id into r from bookings b join renters rn on rn.id = b.renter_id where b.id = new.booking_id;
  v_to := app.phone_e164(r.mobile);
  if v_to is null or v_to !~ '^\+1[0-9]{10}$' then return new; end if;
  v_first := coalesce(nullif(initcap(split_part(btrim(coalesce(r.legal_name, '')), ' ', 1)), ''), 'there');
  v_due := now();
  if app.contact_confirm_claim('text', v_to, 'request') then
    o := app.phone_outbox_put(v_to,
      'Hi ' || v_first || ', it''s CarmaCars. We got your booking request and a real person is on it now. Just reply here if you have any questions. Save us as a contact: https://carmacars.ca/carmacars.vcf Reply STOP to opt out.',
      'booking', new.booking_id, r.renter_id, 'request_welcome', null, 'request-text:' || new.booking_id, v_due, 'queued', null);
    if o.id is null or o.status = 'skipped' then return new; end if;
  end if;
  insert into lead_first_calls (booking_id, to_number, due_at) values (new.booking_id, v_to, v_due) on conflict (booking_id) do nothing;
  return new;
exception when others then
  raise warning 'request_first_touch: %', sqlerrm;
  return new;
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('contact_confirm_internal', 'contact_confirm_claim', 'contact_confirm_what', 'contact_confirm',
                                                      'contact_capture_confirm', 'lead_contact_confirm', 'lead_first_touch', 'request_first_touch') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- CATALOGUE CC START (generated by supabase/seed/6699_gen_catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('contact_confirm', 'renter', '{}'::text[], 'transactional', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', 'We have your details, {{first_name}}', 'Thanks for getting in touch with CarmaCars.', 'Immediate', 'REQ-1104 (6699): a visitor leaves an email address anywhere on carmacars.ca or in the app (a form, the chat, the phone number box, the discount game, a request). Sent at once, at most once per address per day across every form, never to staff, owners, test accounts or an address that unsubscribed. The same person also gets a text when they gave a mobile number.', null, '/cars', '[{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"opening_hours","type":"string","global":true},{"name":"reply_time","type":"string","global":true},{"name":"stop_url","type":"url"},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true},{"name":"what","type":"string"}]'::jsonb, 'templates/contact_confirm.html', 'templates/contact_confirm.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE CC END
update notification_catalogue set no_text = true, hold_to_merge = false, priority = 2,
  emitted_by = 'app.contact_confirm (6699): a visitor leaves an email address on the site (REQ-1104)' where code = 'contact_confirm';
