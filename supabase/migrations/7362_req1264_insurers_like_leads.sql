-- 7362 (REQ-1264 to 1267, REQ-1235): insurance companies and their adjusters are treated like leads.
-- the owner, Dec 21: "every single insurance company should be saved as a contact as that company, so that when we're looking through
-- our calls, we can see which company to call very easily ... you should be opening the call helper every time we're on the phone
-- with insurance to open up the current active claims, so that we can take notes easily and see which ones to work on ... treating
-- them kind of like how you treat leads, in the sense that you update notes and stuff about profiles automatically with each
-- insurance company. And you should be keeping data for the approved rates previously with each insurance company and adjuster."
--   1. Every insurer phone (claims, billing) and adjuster phone is a Quo contact named as the company ("Intact Insurance") or as the
--      adjuster with the company ("Jane Doe (Intact Insurance)"): app.quo_people_v gets them, and a change marks them for the sync.
--   2. A call or text from such a number is a thread of that insurer (phone_threads.insurer_id, adjuster_id) and carries its name.
--   3. The caller pop-up (app.caller_live) shows an insurer call as kind "insurer", with the insurer's active claims (the adjuster's
--      own first), the rates authorized before (by class, per adjuster and per insurer) and the latest profile entries.
--   4. insurer_contact_log is the insurer's profile timeline: calls, texts and emails with them, authorizations, approvals, payments
--      and notes are written by triggers, with no one typing; staff add notes from the call or the claim (door insurer_note_add).
--   5. inbound_emails carry insurer_id and adjuster_id (REQ-1235), so an insurer's email opens that insurer's rentals.
-- No applied migration is edited: functions are wrapped (renamed, then redefined), never copied.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. columns
alter table phone_threads add column if not exists insurer_id uuid references insurers (id) on delete set null;
alter table phone_threads add column if not exists adjuster_id uuid references insurer_adjusters (id) on delete set null;
create index if not exists phone_threads_insurer_idx on phone_threads (insurer_id) where insurer_id is not null;
create index if not exists phone_threads_adjuster_idx on phone_threads (adjuster_id) where adjuster_id is not null;
alter table inbound_emails add column if not exists insurer_id uuid references insurers (id) on delete set null;
alter table inbound_emails add column if not exists adjuster_id uuid references insurer_adjusters (id) on delete set null;
create index if not exists inbound_emails_insurer_idx on inbound_emails (insurer_id, received_at desc) where insurer_id is not null;
create index if not exists inbound_emails_adjuster_idx on inbound_emails (adjuster_id) where adjuster_id is not null;
alter table insurers add column if not exists last_contact_at timestamptz;
alter table insurer_adjusters add column if not exists last_contact_at timestamptz;
comment on column phone_threads.insurer_id is 'REQ-1264 (7362): the insurance company whose phone this number is (an adjuster''s, or the claims or billing line). Set by app.phone_thread_for.';
comment on column inbound_emails.insurer_id is 'REQ-1235 (7362): the insurer the email came from (its adjuster''s address, or its claims or billing address). Set when the email is stored.';
comment on column insurers.last_contact_at is 'REQ-1265 (7362): the last call, text or email with this insurer, written by the insurer_contact_log triggers.';

-- ================================================================ 2. who owns a number
-- "416-555-0100 x123" is the number 416-555-0100: the extension is dropped
create function app.insurer_phone_e164(p text) returns text
language sql immutable as $$ select app.phone_e164(regexp_replace(coalesce(p, ''), '\s*(x|ext\.?|extension|#)\s*[0-9]+\s*$', '', 'i')) $$;

-- the insurer (and adjuster) a number belongs to: an adjuster's own phone first, then the insurer's claims or billing line
create function app.insurer_for_number(p_number text) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select q.j from (
    select 1 as r, a.updated_at as at, jsonb_build_object('insurer_id', i.id, 'adjuster_id', a.id, 'insurer', i.name, 'adjuster', coalesce(a.name, a.email),
             'label', coalesce(a.name, a.email) || ' (' || i.name || ')') as j
      from insurer_adjusters a join insurers i on i.id = a.insurer_id
     where a.is_active and i.is_active and app.phone_e164(p_number) is not null and app.insurer_phone_e164(a.phone) = app.phone_e164(p_number)
    union all
    select 2, i.updated_at, jsonb_build_object('insurer_id', i.id, 'adjuster_id', null, 'insurer', i.name, 'adjuster', null, 'label', i.name)
      from insurers i
     where i.is_active and app.phone_e164(p_number) is not null
       and app.phone_e164(p_number) in (app.insurer_phone_e164(i.claims_phone), app.insurer_phone_e164(i.billing_phone))) q
   order by q.r, q.at desc limit 1
$$;

-- ================================================================ 3. the Quo contacts
create or replace view app.quo_people_v as
  select app.phone_e164(u.phone) as n, 1 as rank, 'staff'::text as kind, u.id as ref_id, u.full_name as name, u.email::text as email,
         'CarmaCars'::text as company, 'CarmaCars staff'::text as role, u.updated_at as at
    from users u
   where u.phone is not null and u.status = 'active'
     and exists (select 1 from user_roles r where r.user_id = u.id and r.role in ('admin', 'va', 'field'))
  union all
  select app.phone_e164(r.mobile), 2, 'renter', r.id, r.legal_name, r.email::text, null, 'Renter', r.updated_at
    from renters r where r.mobile is not null and r.merged_into is null
  union all
  select app.phone_e164(d.mobile), 3, 'driver', d.id, d.full_name, d.email::text, null, 'Driver', d.updated_at
    from drivers d where d.mobile is not null
  union all
  select app.phone_e164(o.phone), 4, 'owner', o.id, coalesce(nullif(btrim(concat_ws(' ', o.first_name, o.last_name)), ''), o.legal_name),
         o.email::text, o.corporation_name, 'Owner', o.updated_at
    from owners o where o.phone is not null and not coalesce(o.is_test, false)
  union all
  select app.phone_e164(p.phone), 5, 'partner', p.id, coalesce(nullif(btrim(p.contact_name), ''), p.legal_name, p.business_name), p.email::text,
         p.business_name, 'Partner', p.updated_at
    from partners p where p.phone is not null
  union all
  select app.phone_e164(i.phone), 6, 'investor', i.id, i.legal_name, i.email::text, null, 'Investor', i.updated_at
    from investors i where i.phone is not null
  union all
  select app.phone_e164(x.phone), 7, 'referral_partner', x.id, coalesce(nullif(btrim(x.contact_name), ''), x.business_name), x.email::text,
         x.business_name, 'Referral partner', x.updated_at
    from referral_partners x where x.phone is not null
  union all
  select app.phone_e164(j.phone), 8, 'applicant', j.id, j.full_name, j.email::text, null, 'Job applicant', j.updated_at
    from job_applications j where j.phone is not null and j.purged_at is null
  union all
  select v.phone, 9, 'visitor', v.visitor_id, v.name, v.email, null, 'Website visitor', v.updated_at
    from visitor_names v where v.phone is not null
  union all
  select app.phone_e164(l.phone), 10, 'lead', l.id, l.name, l.email::text, l.business_name, 'Lead', l.updated_at
    from leads l where l.phone is not null
  union all
  select app.phone_e164(c.phone), 11, 'chauffeur', c.id, c.name, c.email::text, null, 'Chauffeur client', c.updated_at
    from chauffeur_requests c where c.phone is not null
  union all
  select app.phone_e164(c.phone), 12, 'chat', c.id, c.name, c.email::text, null, 'Live chat', coalesce(c.last_message_at, c.created_at)
    from chat_conversations c where c.phone is not null
  union all
  select app.phone_e164(g.phone), 13, 'game', g.id, g.first_name, g.email::text, null, 'Discount game', g.created_at
    from game_claims g where g.phone is not null
  union all
  select app.phone_e164(c.phone), 14, 'form', c.id, c.name, c.email::text, null, 'Website form', c.last_at
    from contact_captures c where c.phone is not null
  union all
  select app.phone_e164(u.phone), 15, 'account', u.id, u.full_name, u.email::text, null, 'Customer account', u.updated_at
    from users u where u.phone is not null and u.status = 'active'
  union all
  select app.insurer_phone_e164(i.claims_phone), 3, 'insurer', i.id, i.name, i.claims_email::text, i.name, 'Insurance company (claims)', i.updated_at
    from insurers i where i.claims_phone is not null and i.is_active
  union all
  select app.insurer_phone_e164(i.billing_phone), 3, 'insurer', i.id, i.name, i.billing_email::text, i.name, 'Insurance company (billing)', i.updated_at
    from insurers i where i.billing_phone is not null and i.is_active
  union all
  select app.insurer_phone_e164(a.phone), 3, 'insurer_adjuster', a.id, a.name || ' (' || i.name || ')', a.email::text, i.name, 'Insurance adjuster', a.updated_at
    from insurer_adjusters a join insurers i on i.id = a.insurer_id where a.phone is not null and a.name is not null and a.is_active and i.is_active;
comment on view app.quo_people_v is 'Quo contacts (0190, 7362): every person on the site with a phone number, as Quo should know them, insurance companies and their adjusters included; rank 1 (staff) is the strongest.';

create function app.insurer_quo_touch() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if tg_table_name = 'insurers' then
    if tg_op <> 'DELETE' then perform app.quo_contact_mark(app.insurer_phone_e164(new.claims_phone)); perform app.quo_contact_mark(app.insurer_phone_e164(new.billing_phone)); end if;
    if tg_op <> 'INSERT' then perform app.quo_contact_mark(app.insurer_phone_e164(old.claims_phone)); perform app.quo_contact_mark(app.insurer_phone_e164(old.billing_phone)); end if;
    -- a company renamed renames its adjusters' contacts too
    if tg_op = 'UPDATE' and new.name is distinct from old.name then
      perform app.quo_contact_mark(app.insurer_phone_e164(a.phone)) from insurer_adjusters a where a.insurer_id = new.id and a.phone is not null;
    end if;
  else
    if tg_op <> 'DELETE' then perform app.quo_contact_mark(app.insurer_phone_e164(new.phone)); end if;
    if tg_op <> 'INSERT' then perform app.quo_contact_mark(app.insurer_phone_e164(old.phone)); end if;
  end if;
  return null;
end $$;
create trigger insurer_quo_touch after insert or delete or update of name, claims_phone, billing_phone, claims_email, billing_email, is_active on insurers
  for each row execute function app.insurer_quo_touch();
create trigger insurer_adjuster_quo_touch after insert or delete or update of name, phone, email, is_active, insurer_id on insurer_adjusters
  for each row execute function app.insurer_quo_touch();

-- ================================================================ 4. a thread knows its insurer
alter function app.phone_thread_for(text) rename to phone_thread_for_pre7362;
create function app.phone_thread_for(p_number text) returns phone_threads
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  t phone_threads := app.phone_thread_for_pre7362(p_number);
  j jsonb := app.insurer_for_number(t.number);
begin
  if t.insurer_id is distinct from (j ->> 'insurer_id')::uuid or t.adjuster_id is distinct from (j ->> 'adjuster_id')::uuid then
    update phone_threads set insurer_id = (j ->> 'insurer_id')::uuid, adjuster_id = (j ->> 'adjuster_id')::uuid,
           name = case when match_kind = 'unknown' and j is not null then j ->> 'label' else name end
     where id = t.id returning * into t;
  end if;
  return t;
end $$;
select pg_temp.copy_grants('app.phone_thread_for(text)'::regprocedure, 'app.phone_thread_for_pre7362(text)'::regprocedure);
revoke all on function app.phone_thread_for_pre7362(text) from public, anon, authenticated;

-- an insurer or adjuster added or given a phone: its threads follow
create function app.insurer_threads_resync() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update phone_threads t set insurer_id = (x.j ->> 'insurer_id')::uuid, adjuster_id = (x.j ->> 'adjuster_id')::uuid,
         name = case when t.match_kind = 'unknown' and x.j is not null then x.j ->> 'label' else t.name end
    from (select pt.id, app.insurer_for_number(pt.number) as j from phone_threads pt) x
   where x.id = t.id and (t.insurer_id is distinct from (x.j ->> 'insurer_id')::uuid or t.adjuster_id is distinct from (x.j ->> 'adjuster_id')::uuid);
  return null;
end $$;
create trigger insurer_threads_resync after insert or update of name, claims_phone, billing_phone, is_active on insurers for each statement execute function app.insurer_threads_resync();
create trigger insurer_adjuster_threads_resync after insert or update of name, email, phone, is_active, insurer_id on insurer_adjusters for each statement execute function app.insurer_threads_resync();

-- ================================================================ 5. the profile timeline (written by triggers, never typed)
create table insurer_contact_log (
  id          uuid primary key default gen_random_uuid(),
  insurer_id  uuid not null references insurers (id) on delete cascade,
  adjuster_id uuid references insurer_adjusters (id) on delete set null,
  booking_id  uuid references bookings (id) on delete set null,
  kind        text not null check (kind in ('call', 'text', 'email', 'note', 'authorization', 'approval', 'payment')),
  auto        boolean not null default true,
  body        text not null check (char_length(btrim(body)) between 1 and 4000),
  source_id   uuid,
  created_by  uuid references users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index insurer_contact_log_source_key on insurer_contact_log (kind, source_id) where source_id is not null;
create index insurer_contact_log_insurer_idx on insurer_contact_log (insurer_id, created_at desc);
create index insurer_contact_log_adjuster_idx on insurer_contact_log (adjuster_id) where adjuster_id is not null;
create index insurer_contact_log_booking_idx on insurer_contact_log (booking_id) where booking_id is not null;
create index insurer_contact_log_created_by_idx on insurer_contact_log (created_by) where created_by is not null;
comment on table insurer_contact_log is 'REQ-1266 (7362): an insurance company''s profile timeline. Calls, texts and emails with them, rates authorized, approvals, payments and notes, written by triggers (auto) or by staff (notes). Read through app.insurer_call_card and app.insurer_billing.';
alter table insurer_contact_log enable row level security;
create policy admin_all on insurer_contact_log for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_insurer_contact_log after insert or update or delete on insurer_contact_log for each row execute function app.audit_row();
revoke all on insurer_contact_log from public, anon, authenticated;
grant all on insurer_contact_log to service_role;

create function app.insurer_log_contact(p_insurer uuid, p_adjuster uuid, p_booking uuid, p_kind text, p_body text, p_source uuid default null,
  p_auto boolean default true, p_by uuid default null, p_at timestamptz default now()) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_insurer is null or nullif(btrim(coalesce(p_body, '')), '') is null then return; end if;
  insert into insurer_contact_log (insurer_id, adjuster_id, booking_id, kind, auto, body, source_id, created_by, created_at)
  values (p_insurer, p_adjuster, p_booking, p_kind, p_auto, left(btrim(p_body), 4000), p_source, p_by, coalesce(p_at, now()))
  on conflict (kind, source_id) where source_id is not null do update set body = excluded.body, adjuster_id = coalesce(excluded.adjuster_id, insurer_contact_log.adjuster_id),
    booking_id = coalesce(excluded.booking_id, insurer_contact_log.booking_id), updated_at = now();
  if p_kind in ('call', 'text', 'email') then
    update insurers set last_contact_at = greatest(coalesce(last_contact_at, '-infinity'::timestamptz), coalesce(p_at, now())) where id = p_insurer;
    if p_adjuster is not null then
      update insurer_adjusters set last_contact_at = greatest(coalesce(last_contact_at, '-infinity'::timestamptz), coalesce(p_at, now())) where id = p_adjuster;
    end if;
  end if;
end $$;

-- the words of each kind of entry
create function app.insurer_phone_line(a phone_activity) returns text
language sql stable as $$
  select case a.kind
    when 'text' then case when a.direction = 'in' then 'Text from them' else 'We texted them' end || ': ' || left(regexp_replace(coalesce(a.body, ''), '\s+', ' ', 'g'), 200)
    else case when a.direction = 'in' then 'Call from them' else 'We called them' end
         || case when a.missed then ', missed'
                 when coalesce(a.duration_seconds, 0) > 0 then ', ' || (a.duration_seconds / 60) || ' min ' || lpad((a.duration_seconds % 60)::text, 2, '0') || ' s'
                 when a.ended_at is null then ', on now' else ', no answer' end end
$$;
create function app.insurer_auth_line(a insurer_authorizations, b bookings) returns text
language sql stable as $$
  select case a.kind when 'initial' then 'Authorized' when 'extension' then 'Extension authorized' else 'Authorization changed' end
         || ' $' || to_char(a.daily_rate_cents / 100.0, 'FM999990.00') || ' a day' || coalesce(' for ' || a.days || ' days', '') || ' on ' || b.booking_number
         || coalesce(', claim ' || nullif(b.insurer_claim_number, ''), '') || coalesce(', ' || nullif(a.vehicle, ''), '')
$$;

-- a call or text with an insurer's number
create function app.insurer_log_phone() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare t phone_threads;
begin
  if new.kind not in ('call', 'text') then return null; end if;
  select * into t from phone_threads where id = new.thread_id;
  if t.insurer_id is null then return null; end if;
  perform app.insurer_log_contact(t.insurer_id, t.adjuster_id, new.booking_id, new.kind, app.insurer_phone_line(new), new.id, true, null, new.started_at);
  return null;
end $$;
create trigger insurer_log_phone after insert or update of ended_at, answered_at, missed, duration_seconds, booking_id on phone_activity
  for each row execute function app.insurer_log_phone();

-- an email from an insurer's address
create function app.insurer_email_owner() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_from text := lower(btrim(coalesce(new.from_address, '')));
begin
  select a.id, a.insurer_id into new.adjuster_id, new.insurer_id from insurer_adjusters a where lower(a.email) = v_from and a.is_active limit 1;
  if new.insurer_id is null then
    select i.id into new.insurer_id from insurers i where i.is_active and v_from in (lower(coalesce(i.claims_email, '')), lower(coalesce(i.billing_email, ''))) limit 1;
  end if;
  return new;
end $$;
create trigger insurer_email_owner before insert on inbound_emails for each row execute function app.insurer_email_owner();
create function app.insurer_log_email() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.insurer_id is not null then
    perform app.insurer_log_contact(new.insurer_id, new.adjuster_id, new.booking_id, 'email', 'Email from them: ' || left(coalesce(nullif(btrim(new.subject), ''), '(no subject)'), 200), new.id, true, null, new.received_at);
  end if;
  return null;
end $$;
create trigger insurer_log_email after insert on inbound_emails for each row execute function app.insurer_log_email();

-- what an insurer authorized (the approved rate history), an approval and a payment of its invoice, a note on a claim
create function app.insurer_log_authorization() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings;
begin
  select * into b from bookings where id = new.booking_id;
  if b.insurer_id is not null and new.daily_rate_cents is not null then
    perform app.insurer_log_contact(b.insurer_id, b.insurer_adjuster_id, b.id, 'authorization', app.insurer_auth_line(new, b), new.id, true, new.created_by, new.created_at);
  end if;
  return null;
end $$;
create trigger insurer_log_authorization after insert on insurer_authorizations for each row execute function app.insurer_log_authorization();

create function app.insurer_log_invoice() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings;
begin
  select * into b from bookings where id = new.booking_id;
  if new.approved_cents is not null and new.approved_cents is distinct from old.approved_cents then
    perform app.insurer_log_contact(new.insurer_id, b.insurer_adjuster_id, b.id, 'approval',
      'Approved $' || to_char(new.approved_cents / 100.0, 'FM999,999,990.00') || ' on ' || new.invoice_number || ' (' || b.booking_number || ')', new.id, true, null, now());
  end if;
  if new.status = 'paid' and old.status is distinct from 'paid' then
    perform app.insurer_log_contact(new.insurer_id, b.insurer_adjuster_id, b.id, 'payment',
      'Paid $' || to_char(new.paid_cents / 100.0, 'FM999,999,990.00') || ' on ' || new.invoice_number || ' (' || b.booking_number || ')', new.id, true, null, now());
  end if;
  return null;
end $$;
create trigger insurer_log_invoice after update of approved_cents, status on insurer_invoices for each row execute function app.insurer_log_invoice();

create function app.insurer_log_note() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings;
begin
  select * into b from bookings where id = new.booking_id;
  if b.insurer_id is not null then
    perform app.insurer_log_contact(b.insurer_id, b.insurer_adjuster_id, b.id, 'note', b.booking_number || ': ' || new.body, new.id, false, new.created_by, new.created_at);
  end if;
  return null;
end $$;
create trigger insurer_log_note after insert on insurer_rental_notes for each row execute function app.insurer_log_note();

-- ================================================================ 6. the rates an insurer authorized before, by class (per adjuster when one is given)
create function app.insurer_rate_history(p_insurer uuid, p_adjuster uuid default null) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('class_code', g.class_code, 'class_label', (select vc.label from vehicle_classes vc where vc.code = g.class_code),
           'lines', g.n, 'bookings', g.bookings, 'min_rate_cents', g.lo, 'max_rate_cents', g.hi, 'last_rate_cents', g.last_rate, 'last_on', g.last_on)
           order by g.class_code nulls last), '[]'::jsonb)
    from (select coalesce(a.class_code, v.class::text) as class_code, count(*) as n, count(distinct a.booking_id) as bookings,
                 min(a.daily_rate_cents) as lo, max(a.daily_rate_cents) as hi, (array_agg(a.daily_rate_cents order by a.seq desc))[1] as last_rate,
                 max(coalesce(a.authorized_on, app.local_date(a.created_at))) as last_on
            from insurer_authorizations a join bookings bk on bk.id = a.booking_id left join vehicles v on v.id = bk.vehicle_id
           where bk.insurer_id = p_insurer and a.daily_rate_cents is not null and (p_adjuster is null or bk.insurer_adjuster_id = p_adjuster)
           group by 1) g
$$;

-- ================================================================ 7. what the call pop-up shows for an insurer
-- the active claims of an insurer: every insurer rental not paid or written off, the adjuster's own first (REQ-1265, REQ-1235)
create function app.insurer_active_claims(p_by uuid, p_insurer uuid, p_adjuster uuid, p_limit integer default 30) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(q.j order by q.mine desc, q.pickup_at desc), '[]'::jsonb)
    from (select (b.insurer_adjuster_id is not distinct from p_adjuster and p_adjuster is not null) as mine, b.pickup_at,
                 jsonb_build_object('booking_number', e ->> 'booking_number', 'claim_number', e ->> 'claim_number', 'renter', e ->> 'renter', 'car', e ->> 'car', 'plate', e ->> 'plate',
                   'pickup_at', e -> 'pickup_at', 'return_at', e -> 'return_at', 'stage', e ->> 'stage', 'adjuster', e ->> 'adjuster',
                   'mine', (b.insurer_adjuster_id is not distinct from p_adjuster and p_adjuster is not null),
                   'claim_status', b.insurer_claim_status, 'claim_status_at', b.insurer_claim_status_at, 'claim_status_note', b.insurer_claim_status_note,
                   'authorized_daily_rate_cents', b.insurer_authorized_daily_rate_cents, 'authorized_days', b.insurer_authorized_days,
                   'invoice_number', e ->> 'invoice_number', 'balance_cents', (e ->> 'balance_cents')::bigint,
                   'last_note', (select jsonb_build_object('body', n.body, 'at', n.created_at) from insurer_rental_notes n where n.booking_id = b.id order by n.created_at desc limit 1)) as j
            from jsonb_array_elements(app.insurer_rentals_json(p_by, jsonb_build_object('insurer', p_insurer::text, 'limit', 100)) -> 'rows') e
            join bookings b on b.id = (e ->> 'booking_id')::uuid
           where e ->> 'stage' not in ('paid', 'written_off')
           order by 1 desc, 2 desc limit greatest(p_limit, 1)) q
$$;

create function app.insurer_call_card(p_by uuid, p_insurer uuid, p_adjuster uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  i insurers;
  a insurer_adjusters;
  v_claims jsonb;
begin
  perform app.insurer_assert(p_by);
  select * into i from insurers where id = p_insurer;
  if i.id is null then return null; end if;
  if p_adjuster is not null then select * into a from insurer_adjusters where id = p_adjuster and insurer_id = p_insurer; end if;
  v_claims := app.insurer_active_claims(p_by, i.id, a.id, 30);
  return jsonb_build_object(
    'insurer', jsonb_build_object('id', i.id, 'name', i.name, 'claims_phone', i.claims_phone, 'billing_phone', i.billing_phone, 'claims_email', i.claims_email, 'notes', i.notes),
    'adjuster', case when a.id is not null then jsonb_build_object('id', a.id, 'name', a.name, 'email', a.email, 'phone', a.phone, 'notes', a.notes) end,
    'claims', v_claims,
    'rates', jsonb_build_object('adjuster', case when a.id is not null then app.insurer_rate_history(i.id, a.id) else '[]'::jsonb end, 'insurer', app.insurer_rate_history(i.id, null)),
    'log', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'auto', l.auto, 'body', l.body, 'at', l.created_at, 'booking_number', (select b2.booking_number from bookings b2 where b2.id = l.booking_id),
                'by', (select coalesce(u.full_name, u.email) from users u where u.id = l.created_by), 'mine', l.adjuster_id is not distinct from a.id and a.id is not null) order by l.created_at desc)
               from (select * from insurer_contact_log x where x.insurer_id = i.id order by x.created_at desc limit 12) l), '[]'::jsonb),
    'last_contact_at', coalesce(a.last_contact_at, i.last_contact_at));
end $$;

-- the pop-up read: an insurer's call is kind "insurer" with its card (the claims, the rates before, the profile entries)
alter function app.caller_live(uuid, jsonb) rename to caller_live_pre7362;
create function app.caller_live(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r jsonb := app.caller_live_pre7362(p_by, p);
begin
  if not app.insurer_rentals_may(p_by) then return r; end if;
  return r || jsonb_build_object('calls', coalesce((
    select jsonb_agg(case when t.insurer_id is not null
        then c || jsonb_build_object('kind', 'insurer', 'who', coalesce(app.insurer_for_number(t.number) ->> 'label', c ->> 'who'), 'insurer', app.insurer_call_card(p_by, t.insurer_id, t.adjuster_id))
        else c end order by o)
      from jsonb_array_elements(coalesce(r -> 'calls', '[]'::jsonb)) with ordinality x(c, o)
      left join phone_threads t on t.id = (c ->> 'thread_id')::uuid), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('app.caller_live(uuid, jsonb)'::regprocedure, 'app.caller_live_pre7362(uuid, jsonb)'::regprocedure);
revoke all on function app.caller_live_pre7362(uuid, jsonb) from public, anon, authenticated;

-- ================================================================ 8. a note from the call: on a claim (the rental's notes) or on the insurer's profile
-- p: body, booking_number (a claim) or insurer_id / adjuster_id (the profile), call_id (the call it was written during)
create function app.insurer_note_add(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_body text := btrim(coalesce(p ->> 'body', ''));
  v_ins uuid := nullif(p ->> 'insurer_id', '')::uuid;
  v_adj uuid := nullif(p ->> 'adjuster_id', '')::uuid;
  v_call uuid := nullif(p ->> 'call_id', '')::uuid;
  b bookings;
  n insurer_rental_notes;
  l insurer_contact_log;
begin
  perform app.insurer_assert(p_by);
  if v_body = '' then raise exception 'Write the note' using errcode = '22023'; end if;
  if char_length(v_body) > 2000 then raise exception 'Keep a note under 2,000 characters' using errcode = '22023'; end if;
  if nullif(p ->> 'booking_number', '') is not null then
    b := app.insurer_booking(p ->> 'booking_number');
    insert into insurer_rental_notes (booking_id, body, created_by) values (b.id, v_body, p_by) returning * into n;
    perform app.insurer_log(p_by, b.id, 'Note added' || case when v_call is not null then ' during a call' else '' end || ': ' || left(v_body, 200));
    return jsonb_build_object('ok', true, 'note', jsonb_build_object('id', n.id, 'body', n.body, 'at', n.created_at));
  end if;
  if v_ins is null and v_adj is not null then select a.insurer_id into v_ins from insurer_adjusters a where a.id = v_adj; end if;
  if v_ins is null then raise exception 'Choose the insurer or the claim the note is about' using errcode = '22023'; end if;
  insert into insurer_contact_log (insurer_id, adjuster_id, kind, auto, body, created_by)
  values (v_ins, (select a.id from insurer_adjusters a where a.id = v_adj and a.insurer_id = v_ins),
          'note', false, v_body || case when v_call is not null then ' (during a call)' else '' end, p_by) returning * into l;
  return jsonb_build_object('ok', true, 'note', jsonb_build_object('id', l.id, 'body', l.body, 'at', l.created_at));
end $$;

-- the door gains a branch in place (no new wrapper: each wrapper is a stack frame, and the assistant's Confirm runs the door
-- inside the door; 369 frames passed the 2 MB stack limit, fresh-eyes review Dec 13; 7111 did the same)
create function pg_temp.door_add(p_branch text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || p_branch);
end $f$;
select pg_temp.door_add($b$  if p_call in ('admin_do', 'va_do', 'ops_do') and p_name = 'insurer_note_add' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.insurer_note_add(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
$b$);

-- ================================================================ 9. the insurer page: the profile timeline and the rates by adjuster
alter function app.insurer_billing(uuid, jsonb) rename to insurer_billing_pre7362;
create function app.insurer_billing(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb := app.insurer_billing_pre7362(p_by, p);
  v_ins uuid := (x #>> '{insurer,id}')::uuid;
begin
  return x || jsonb_build_object(
    'contact_log', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'auto', l.auto, 'body', l.body, 'at', l.created_at,
        'adjuster', (select coalesce(a.name, a.email) from insurer_adjusters a where a.id = l.adjuster_id),
        'booking_number', (select b.booking_number from bookings b where b.id = l.booking_id),
        'by', (select coalesce(u.full_name, u.email) from users u where u.id = l.created_by)) order by l.created_at desc)
      from (select * from insurer_contact_log y where y.insurer_id = v_ins order by y.created_at desc limit 60) l), '[]'::jsonb),
    'adjuster_rates', coalesce((select jsonb_agg(jsonb_build_object('adjuster_id', a.id, 'adjuster', coalesce(a.name, a.email), 'phone', a.phone, 'last_contact_at', a.last_contact_at,
        'rates', app.insurer_rate_history(v_ins, a.id)) order by coalesce(a.name, a.email))
      from insurer_adjusters a where a.insurer_id = v_ins and a.is_active), '[]'::jsonb),
    'last_contact_at', (select i.last_contact_at from insurers i where i.id = v_ins));
end $$;
select pg_temp.copy_grants('app.insurer_billing(uuid, jsonb)'::regprocedure, 'app.insurer_billing_pre7362(uuid, jsonb)'::regprocedure);
revoke all on function app.insurer_billing_pre7362(uuid, jsonb) from public, anon, authenticated;

-- ================================================================ 10. the server's own functions
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any (array['insurer_phone_e164', 'insurer_for_number', 'insurer_quo_touch', 'insurer_threads_resync', 'insurer_log_contact',
              'insurer_phone_line', 'insurer_auth_line', 'insurer_log_phone', 'insurer_email_owner', 'insurer_log_email', 'insurer_log_authorization', 'insurer_log_invoice',
              'insurer_log_note', 'insurer_rate_history', 'insurer_active_claims', 'insurer_call_card', 'insurer_note_add'])
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- ================================================================ 11. what the site already knows
-- threads of insurer numbers
update phone_threads t set insurer_id = (x.j ->> 'insurer_id')::uuid, adjuster_id = (x.j ->> 'adjuster_id')::uuid,
       name = case when t.match_kind = 'unknown' and x.j is not null then x.j ->> 'label' else t.name end
  from (select pt.id, app.insurer_for_number(pt.number) as j from phone_threads pt) x
 where x.id = t.id and x.j is not null;
-- emails from insurer addresses (the last 180 days)
update inbound_emails e set adjuster_id = a.id, insurer_id = a.insurer_id
  from insurer_adjusters a where lower(a.email) = lower(e.from_address) and a.is_active and e.insurer_id is null and e.received_at > now() - interval '180 days';
update inbound_emails e set insurer_id = i.id
  from insurers i where i.is_active and lower(e.from_address) in (lower(coalesce(i.claims_email, '')), lower(coalesce(i.billing_email, ''))) and e.insurer_id is null and e.received_at > now() - interval '180 days';
-- the timeline from what was already said and done with them
insert into insurer_contact_log (insurer_id, adjuster_id, booking_id, kind, auto, body, source_id, created_at)
select t.insurer_id, t.adjuster_id, a.booking_id, a.kind, true, app.insurer_phone_line(a), a.id, a.started_at
  from phone_activity a join phone_threads t on t.id = a.thread_id where t.insurer_id is not null and a.started_at > now() - interval '180 days'
on conflict do nothing;
insert into insurer_contact_log (insurer_id, adjuster_id, booking_id, kind, auto, body, source_id, created_at)
select e.insurer_id, e.adjuster_id, e.booking_id, 'email', true, 'Email from them: ' || left(coalesce(nullif(btrim(e.subject), ''), '(no subject)'), 200), e.id, e.received_at
  from inbound_emails e where e.insurer_id is not null
on conflict do nothing;
insert into insurer_contact_log (insurer_id, adjuster_id, booking_id, kind, auto, body, source_id, created_by, created_at)
select b.insurer_id, b.insurer_adjuster_id, b.id, 'authorization', true, app.insurer_auth_line(a, b), a.id, a.created_by, a.created_at
  from insurer_authorizations a join bookings b on b.id = a.booking_id where b.insurer_id is not null and a.daily_rate_cents is not null
on conflict do nothing;
insert into insurer_contact_log (insurer_id, adjuster_id, booking_id, kind, auto, body, source_id, created_by, created_at)
select b.insurer_id, b.insurer_adjuster_id, b.id, 'note', false, b.booking_number || ': ' || n.body, n.id, n.created_by, n.created_at
  from insurer_rental_notes n join bookings b on b.id = n.booking_id where b.insurer_id is not null
on conflict do nothing;
update insurers i set last_contact_at = x.at from (select insurer_id, max(created_at) as at from insurer_contact_log where kind in ('call', 'text', 'email') group by 1) x where x.insurer_id = i.id;
update insurer_adjusters a set last_contact_at = x.at from (select adjuster_id, max(created_at) as at from insurer_contact_log where kind in ('call', 'text', 'email') and adjuster_id is not null group by 1) x where x.adjuster_id = a.id;
-- every insurer and adjuster number goes to Quo under its company name
select app.quo_contact_mark(app.insurer_phone_e164(x.p)) from (
  select claims_phone as p from insurers union all select billing_phone from insurers union all select phone from insurer_adjusters) x where x.p is not null;
