-- 5650 (REQ-691): every new lead gets an email, a text and a very short missed call at once.
--
-- Owner, Dec 1: "All leads should get emailed and texted as soon as they come in and it should sound very human. It would also
-- be nice to add something where every lead that comes in gets a very quick missed call from our business phone."
--
-- A new lead (public.leads, kind contact or owner_program: the website's contact and owner forms) gets, from the moment it is saved:
--   1. an email (lead_welcome) when it has an email address,
--   2. a text from the CarmaCars number (phone_outbox, sent by the texts job at once) when it has a phone number,
--   3. a missed call: lead_first_calls, rung for a few seconds from the business number by the texts job (web/src/server/twilio-call.ts
--      runLeadFirstCalls) and hung up. No voicemail, nobody is asked to answer.
-- A renter's booking request (booking_events kind requested, made by the renter) already gets the email renter_request_received; it
-- gets the text and the missed call the same way. Insurer leads and insurer renters never get any of it: those people must never
-- hear from CarmaCars (2310: phone_outbox_put refuses a contactless renter; no kind insurer here).
-- No quiet hours (owner, Dec 4: "The quiet hours don't matter"): the text and the call go out at once, day or night. Program settings lead_first_touch_enabled turns all
-- three off. Once per lead (the dedupe keys), never to a lead marked spam. The text names CarmaCars, says Reply STOP, and holds
-- no phone number or email address (REQ-613). It links the contact card https://carmacars.ca/carmacars.vcf (REQ-549: the logo on a
-- red background and the name CarmaCars.ca, once saved).

set local check_function_bodies = off;

alter table program_settings add column if not exists lead_first_touch_enabled boolean not null default true;
comment on column program_settings.lead_first_touch_enabled is 'REQ-691 (5650): a new contact lead gets an email, a text and a missed call at once.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

create table if not exists lead_first_calls (
  id         uuid primary key default gen_random_uuid(),
  lead_id    uuid unique references leads (id) on delete cascade,
  booking_id uuid unique references bookings (id) on delete cascade,
  to_number  text not null,
  status     text not null default 'queued' check (status in ('queued', 'calling', 'called', 'failed', 'skipped')),
  due_at     timestamptz not null default now(),
  call_sid   text,
  error      text,
  created_at timestamptz not null default now(),
  done_at    timestamptz
);
create index if not exists lead_first_calls_due_idx on lead_first_calls (due_at) where status = 'queued';
comment on table lead_first_calls is 'REQ-691 (5650): the very short missed call each new contact lead gets from the business number (one row a lead or a booking request).';
alter table lead_first_calls enable row level security;
create policy admin_all on lead_first_calls for select to authenticated using (app.is_admin());
revoke all on lead_first_calls from public, anon, authenticated;
grant select on lead_first_calls to authenticated;
create trigger audit_lead_first_calls after insert or update or delete on lead_first_calls for each row execute function app.audit_row();
revoke all on lead_first_calls from public, anon, authenticated;
grant all on lead_first_calls to service_role;

create or replace function app.lead_first_touch() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  c notification_catalogue;
  v_first text := coalesce(nullif(initcap(split_part(btrim(coalesce(new.name, '')), ' ', 1)), ''), 'there');
  v_to text;
  v_due timestamptz;
  o phone_outbox;
begin
  if new.kind not in ('contact', 'owner_program') or new.status <> 'new' or not s.lead_first_touch_enabled then return new; end if;
  -- 1. the email
  if new.email is not null and btrim(new.email) like '%_@_%._%' then
    select * into c from notification_catalogue where code = 'lead_welcome';
    if c.code is not null then
      insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, dedupe_key, status, send_after)
      values ('lead_welcome', 'transactional', coalesce(c.priority, 2), 'renter', lower(btrim(new.email)), new.name, 'lead', new.id,
              jsonb_build_object('first_name', v_first), 'lead-welcome:' || new.id, 'queued', now())
      on conflict (dedupe_key) do nothing;
    end if;
  end if;
  -- 2. the text and 3. the missed call
  v_to := app.phone_e164(new.phone);
  -- Canada and the US only (REQ-250): nothing goes to an international number
  if v_to ~ '^\+1[0-9]{10}$' then
    v_due := now();
    o := app.phone_outbox_put(v_to,
      'Hi ' || v_first || ', it''s CarmaCars. Thanks for reaching out, we got your message and a real person is on it now. Just reply here if you want to add anything. Save us as a contact: https://carmacars.ca/carmacars.vcf Reply STOP to opt out.',
      'staff', null, null, 'lead_welcome', null, 'lead-text:' || new.id, v_due, 'queued', null);
    if o.thread_id is not null then
      update phone_threads set lead_id = coalesce(lead_id, new.id), match_kind = case when match_kind = 'unknown' then 'lead' else match_kind end where id = o.thread_id;
    end if;
    insert into lead_first_calls (lead_id, to_number, due_at) values (new.id, v_to, v_due) on conflict (lead_id) do nothing;
  end if;
  return new;
exception when others then
  -- a failure here never stops the lead from being saved
  raise warning 'lead_first_touch: %', sqlerrm;
  return new;
end $$;

drop trigger if exists leads_first_touch on leads;
create trigger leads_first_touch after insert on leads for each row execute function app.lead_first_touch();

-- a renter's booking request: the text and the missed call (the email is renter_request_received, 0023)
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
  o := app.phone_outbox_put(v_to,
    'Hi ' || v_first || ', it''s CarmaCars. We got your booking request and a real person is on it now. Just reply here if you have any questions. Save us as a contact: https://carmacars.ca/carmacars.vcf Reply STOP to opt out.',
    'booking', new.booking_id, r.renter_id, 'request_welcome', null, 'request-text:' || new.booking_id, v_due, 'queued', null);
  -- a refused text (an insurer's renter) means no call either
  if o.id is not null and o.status <> 'skipped' then
    insert into lead_first_calls (booking_id, to_number, due_at) values (new.booking_id, v_to, v_due) on conflict (booking_id) do nothing;
  end if;
  return new;
exception when others then
  raise warning 'request_first_touch: %', sqlerrm;
  return new;
end $$;

drop trigger if exists booking_events_first_touch on booking_events;
create trigger booking_events_first_touch after insert on booking_events for each row execute function app.request_first_touch();

-- the texts job: the calls due (claimed once), and the result of each
create or replace function public.server_lead_calls_due(p_limit integer default 5) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb;
begin
  with due as (
    select f.id from lead_first_calls f left join leads l on l.id = f.lead_id
     where f.status = 'queued' and f.due_at <= now() and f.created_at > now() - interval '1 day' and coalesce(l.status, 'new') <> 'spam'
       and (app.settings()).lead_first_touch_enabled and (f.lead_id is not null or f.booking_id is not null)
     order by f.due_at limit greatest(1, least(coalesce(p_limit, 5), 20)) for update of f skip locked),
  mark as (update lead_first_calls f set status = 'calling' from due where f.id = due.id returning f.id, f.to_number)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'to', to_number)), '[]'::jsonb) into v from mark;
  -- a call older than a day is never made late
  update lead_first_calls set status = 'skipped', error = 'too late', done_at = now() where status = 'queued' and created_at <= now() - interval '1 day';
  return v;
end $$;

create or replace function public.server_lead_call_done(p jsonb) returns void
language sql security definer set search_path = public, app, pg_temp as $$
  update lead_first_calls set status = case when nullif(p ->> 'error', '') is null then 'called' else 'failed' end,
         call_sid = nullif(p ->> 'call_sid', ''), error = left(nullif(p ->> 'error', ''), 300), done_at = now()
   where id = nullif(p ->> 'id', '')::uuid
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'app' and p.proname in ('lead_first_touch', 'request_first_touch')) or (n.nspname = 'public' and p.proname in ('server_lead_calls_due', 'server_lead_call_done')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- CATALOGUE 5650 START (generated by supabase/seed/5650_gen_catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('lead_welcome', 'renter', '{}'::text[], 'transactional', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', 'Got your message, {{first_name}}', 'A real person on our team is reading it now.', 'Immediate', 'REQ-691 (5650): a person sends a message on carmacars.ca (a new contact lead with an email address). Sent at once, once per lead, in plain human words. The same lead also gets a text (when it has a phone number) and a very short missed call from the business line.', null, '/cars', '[{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"opening_hours","type":"string","global":true},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true}]'::jsonb, 'templates/lead_welcome.html', 'templates/lead_welcome.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 5650 END
update notification_catalogue set no_text = true, hold_to_merge = false, priority = 2,
  emitted_by = 'app.lead_first_touch (5650): a new contact lead with an email address (REQ-691)' where code = 'lead_welcome';
