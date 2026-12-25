-- 7678 (REQ-1380, Abbas Dec 25 2026): "there should be an automatic tool to look at emails through the website and match it
-- automatically. So it doesn't have to be done manually one by one."
--   1. email_senders: the suppliers and services we know, by domain or exact address. Staff add one from the Unmatched page.
--   2. app.inbound_email_store matches only on a certain sign: the sender's own address first, then one booking number, then one
--      claim number. A renter who names someone else's booking stays in their own conversation; a stranger who names a booking
--      goes on the booking but not in its renter's conversation, unless they carry the renter's name; two bookings match neither.
--   3. app.inbound_email_file says where each email went (filed_as) and does the one thing that follows: a known supplier's receipt
--      waits in Vendor invoices to sort (never filed, never paid), a failed or overdue payment is one Finance To do per sender.
--   4. app.email_lead_capture: an insurer, a supplier, an owner or a renter with a live booking makes no lead, and a person with an
--      open lead keeps that one. An insurer never gets an automatic answer (they know us under another name).
--   5. The Unmatched list leaves out emails that have a lead; what is left is one customer service To do that closes by itself.
--      Admins also see what was filed (suppliers, payment problems, system notices).
-- Nothing in an email is an instruction: no money moves and nobody is answered from here.
-- No applied migration is edited: live functions are redefined, patched or wrapped. The emails so far: 7680.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7678: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. the senders we know
create table email_senders (
  id         uuid primary key default gen_random_uuid(),
  pattern    text not null unique check (pattern = lower(btrim(pattern)) and pattern ~ '^([^@\s]+@)?[a-z0-9-]+(\.[a-z0-9-]+)+$' and char_length(pattern) <= 320),
  name       text not null check (char_length(btrim(name)) between 1 and 160),
  kind       text not null check (kind in ('vendor', 'service')),
  category   text references company_expense_categories (code),
  is_active  boolean not null default true,
  created_by uuid references users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index email_senders_created_by_idx on email_senders (created_by);
create index email_senders_category_idx on email_senders (category);
comment on table email_senders is 'Suppliers (vendor: their receipts wait in Vendor invoices to sort) and services (service: automatic mail) whose emails file themselves (7678, REQ-1380). pattern is a domain (its subdomains too) or one address.';
alter table email_senders enable row level security;
create policy admin_all on email_senders for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_email_senders after insert or update or delete on email_senders for each row execute function app.audit_row();
revoke all on email_senders from public, anon, authenticated;
grant all on email_senders to service_role;

insert into email_senders (pattern, name, kind, category) values
  ('homedepot.com', 'The Home Depot', 'vendor', 'field_supplies'),
  ('millersauto.com', 'Miller''s Auto Recycling', 'vendor', 'field_parts'),
  ('airwallex.com', 'Airwallex', 'service', null), ('torontohydro.com', 'Toronto Hydro', 'service', null),
  ('supabase.com', 'Supabase', 'service', null), ('keycafe.com', 'Keycafe', 'service', null),
  ('xcover.com', 'XCover', 'service', null), ('ontario.ca', 'Government of Ontario', 'service', null);

-- the exact address first, then the closest domain
create function app.email_sender_known(p_from text) returns email_senders
language sql stable security definer set search_path = public, app, pg_temp as $$
  select s.* from email_senders s, (select lower(btrim(coalesce(p_from, ''))) as a) x
   where s.is_active and (s.pattern = x.a or (position('@' in s.pattern) = 0 and (split_part(x.a, '@', 2) = s.pattern or split_part(x.a, '@', 2) like '%.' || s.pattern)))
   order by (s.pattern = x.a) desc, length(s.pattern) desc limit 1
$$;

-- the new words of an email: what it quotes is somebody else's
create function app.email_new_words(p_body text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select regexp_replace(coalesce(p_body, ''), E'\n(>|On [^\n]{0,160}wrote:|From: |-{2,} ?(Original|Forwarded) |_{5,}).*$', '')
$$;

create function app.email_is_bill(p_subject text, p_body text) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(p_subject, '') !~* '^\s*(re|fwd?|aw):'
     and concat_ws(' ', p_subject, app.email_new_words(p_body)) ~* '\m(receipt|invoice|sold to|amount (due|paid)|statement of account)\M'
$$;

-- p_body null: the subject alone. What follows an "if" or "unless" has not happened; an amount past due in the small print of a bill
-- counts only in the subject. A renter's own failed payment (it names a booking) is not our bill.
create function app.email_payment_problem(p_subject text, p_body text) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(p_subject, '') !~* '\mCC-\d{4,6}\M' and (
         coalesce(p_subject, '') ~* '\m(final notice|past[- ]due|overdue)\M'
      or x.t ~* '\m(payment|charge|card|invoice|bill|transaction)s? (has |have |was |is |could not be |couldn''t be )?(been )?(failed|declined|rejected|unsuccessful|not processed|processed because)\M'
      or x.t ~* '\m(failed|declined|unsuccessful|missed) (payment|charge)\M'
      or x.t ~* '\m(unable to|could not|couldn''t|cannot|can''t) (charge|collect|process) (your|the|a|this)\M[^.]{0,40}(payment|card|invoice)'
      or x.t ~* '\m(account|service|subscription)s? (will be|has been|have been|is) (suspended|terminated|paused|disabled|cancelled|canceled)\M')
    from (select regexp_replace(left(concat_ws(E'\n', p_subject, app.email_new_words(p_body)), 3000), '\m(if|unless|in case|when)\M[^.!?\n]*', '', 'gi') as t) x
$$;

-- a sign-in code or a reset link of a company account (the subject or the first lines say so, not a footer): the words are not kept
create function app.email_is_secret(p_from text, p_subject text, p_body text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select (app.sender_is_automated(null, x.t) or x.t ~* '\m(reset (your|the) password|password reset|magic link|sign-?in link|log-?in link|(verify|confirm) your (email|account|identity)|recovery code)\M')
     and not app.email_payment_problem(p_subject, null) and not app.email_is_bill(p_subject, p_body)
     and (app.sender_is_automated(lower(btrim(p_from)), null) or (app.email_sender_known(p_from)).id is not null
          or lower(btrim(p_from)) ~ '^(accounts?|login|sign-?in|auth|notify|hello|team|support|info|service)[a-z0-9._+-]*@')
    from (select left(concat_ws(' ', p_subject, p_body), 500) as t) x
$$;

-- ================================================================ 2. certain matches only
alter table inbound_emails add column filed_as text check (filed_as in ('renter', 'owner', 'booking', 'insurer', 'lead', 'vendor', 'payment_problem', 'system'));
alter table inbound_emails add column lead_id uuid references leads (id) on delete set null;
alter table inbound_emails add column vendor_invoice_id uuid references vendor_invoices (id) on delete set null;
create index inbound_emails_lead_idx on inbound_emails (lead_id) where lead_id is not null;
create index inbound_emails_vendor_invoice_idx on inbound_emails (vendor_invoice_id) where vendor_invoice_id is not null;
comment on column inbound_emails.filed_as is 'Where the email went by itself (7678, REQ-1380); empty: no certain match, it is on the Unmatched list.';

-- the one insurer rental whose claim number the words hold (6 letters or digits or more, as a whole word); two claims match neither
create function app.email_claim_booking(p_text text, p_at timestamptz) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  with hits as (
    select b.id, b.pickup_at, upper(regexp_replace(b.insurer_claim_number, '[^A-Za-z0-9]', '', 'g')) as claim
      from bookings b
     where length(regexp_replace(coalesce(b.insurer_claim_number, ''), '[^A-Za-z0-9]', '', 'g')) >= 6 and b.insurer_claim_number ~ '\d.*\d.*\d'   -- never 'pending'
       and p_text ~* ('(^|[^A-Za-z0-9])' || regexp_replace(regexp_replace(b.insurer_claim_number, '[^A-Za-z0-9]', '', 'g'), '(.)(?!$)', '\1[ -]?', 'g') || '($|[^A-Za-z0-9])'))
  select h.id from hits h where (select count(distinct x.claim) from hits x) = 1
   order by abs(extract(epoch from (p_at - h.pickup_at))) limit 1
$$;

create function app.email_from_insurer(p_from text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from insurer_adjusters a where lower(a.email) = lower(btrim(p_from)))
      or exists (select 1 from insurers i where lower(btrim(p_from)) in (lower(coalesce(i.claims_email, '')), lower(coalesce(i.billing_email, ''))))
      or (select x.insurer_id from app.insurer_for_email(p_from, null, null, false) x) is not null
$$;

-- p: {message_id, from, name?, to?, subject?, body?, received_at?, automated?}
create or replace function app.inbound_email_store(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_ref text := left(btrim(coalesce(p ->> 'message_id', '')), 300);
  v_from text := lower(left(btrim(coalesce(p ->> 'from', '')), 320));
  v_name text := left(nullif(btrim(coalesce(p ->> 'name', '')), ''), 200);
  v_subject text := left(app.comms_redact(nullif(btrim(coalesce(p ->> 'subject', '')), '')), 500);
  v_body text := left(app.comms_redact(nullif(btrim(coalesce(p ->> 'body', '')), '')), 20000);
  v_auto boolean := coalesce((p ->> 'automated')::boolean, false) or app.sender_is_automated(lower(btrim(coalesce(p ->> 'from', ''))), null);
  v_at timestamptz := coalesce(nullif(p ->> 'received_at', '')::timestamptz, now());
  v_text text := coalesce(v_subject, '') || ' ' || coalesce(v_body, '');
  v_named uuid[];
  v_b uuid;
  v_r uuid;
  v_o uuid;
  v_how text;
  v_id uuid;
  v_filed text;
begin
  if v_ref = '' then raise exception 'message_id: the email''s message id' using errcode = '22023'; end if;
  if v_from !~ '^[^@\s]+@[^@\s]+$' then raise exception 'from: the sender''s email address' using errcode = '22023'; end if;
  select e.id into v_id from inbound_emails e where e.message_id = v_ref;
  if v_id is not null then return jsonb_build_object('id', v_id, 'stored', false); end if;
  if not v_auto then
    v_named := array(select b.id from bookings b where b.booking_number in
      (select distinct upper(m[1]) from regexp_matches(v_text, '\m(CC-\d{4,6})\M', 'gi') m) order by b.pickup_at desc);
    v_r := app.comms_renter(v_from, null);
    if v_r is null then
      select o.id into v_o from owners o left join users u on u.id = o.user_id where lower(o.email) = v_from or lower(u.email) = v_from order by o.created_at limit 1;
    end if;
    if v_r is not null then
      -- the sender is known: only a booking of their own
      select b.id into v_b from bookings b where b.id = any (v_named) and b.renter_id = v_r order by array_position(v_named, b.id) limit 1;
      v_how := case when v_b is not null then 'booking_number' else 'renter_email' end;
      v_b := coalesce(v_b, app.phone_current_booking(v_r));
    elsif v_o is not null then
      v_how := 'owner_email';
    elsif cardinality(v_named) = 1 then
      v_b := v_named[1]; v_how := 'booking_number';
      -- the renter from another address: the name on the email is theirs. Anyone else is on the booking only.
      select b.renter_id into v_r from bookings b join renters r on r.id = b.renter_id
       where b.id = v_b and regexp_split_to_array(lower(btrim(r.legal_name)), '\s+') <@ regexp_split_to_array(lower(coalesce(v_name, '')), '\s+')
         and btrim(r.legal_name) ~ '\S\s+\S' and not app.email_from_insurer(v_from);
    elsif cardinality(v_named) = 0 then
      v_b := app.email_claim_booking(v_text, v_at);
      if v_b is not null then v_how := 'claim_number'; end if;
    end if;
  else
    -- an insurer's automatic notice (a payment, an approval) goes on its claim; any other machine's email is tied to nobody
    v_b := app.email_claim_booking(v_text, v_at);
    if v_b is not null and (select b.insurer_id is distinct from x.insurer_id from bookings b, app.insurer_for_email(v_from, null, v_b, true) x where b.id = v_b) then v_b := null; end if;
    if v_b is not null then v_how := 'claim_number'; end if;
  end if;
  if v_r is null and v_o is null and v_b is null and app.email_is_secret(v_from, v_subject, v_body) then
    v_auto := true;
    v_subject := regexp_replace(v_subject, '[0-9]{3}[- ]?[0-9]{1,5}', '***', 'g');
    v_body := '(A sign-in code or an account link: the words are not kept.)';
  end if;
  insert into inbound_emails (message_id, from_address, from_name, to_address, subject, body, received_at, automated, renter_id, owner_id, booking_id, match_how)
  values (v_ref, v_from, v_name, left(lower(nullif(btrim(coalesce(p ->> 'to', '')), '')), 320), v_subject, v_body, v_at, v_auto, v_r, v_o, v_b, v_how)
  on conflict (message_id) do nothing
  returning id into v_id;
  if v_id is not null then v_filed := app.inbound_email_file(v_id); end if;
  return jsonb_strip_nulls(jsonb_build_object('id', v_id, 'stored', v_id is not null, 'filed_as', v_filed)) ||
         jsonb_build_object('matched', v_how, 'booking_number', (select b.booking_number from bookings b where b.id = v_b));
end $$;

-- the services and suppliers list decides now (7322 held the domains in the function); a supplier's person who writes stays a person
create or replace function app.inbound_email_vendor_flag() returns trigger
language plpgsql set search_path = public, app, pg_temp as $$
declare s email_senders;
begin
  if not new.automated and new.renter_id is null and new.owner_id is null and new.booking_id is null then
    s := app.email_sender_known(new.from_address);
    if s.kind = 'service' or (s.kind = 'vendor' and (app.email_is_bill(new.subject, new.body) or app.email_payment_problem(new.subject, new.body))) then
      new.automated := true;
    end if;
  end if;
  return new;
end $$;

-- ================================================================ 3. where it went
insert into task_rules (task_type, queue, title, priority, due_kind, completion_rule, description, auto_close, auto_close_note) values
  ('email_unmatched', 'cs', 'File the emails that match nobody', 'normal', 'none', null,
   'Open Renters > Unmatched. Tie each email to its booking or renter, mark it a supplier, or not a customer.', 'expires', 'Closes by itself when every email has its place'),
  ('email_payment_problem', 'finance', 'A company bill was not paid', 'high', 'none', null,
   'An email says a payment of ours failed or is overdue. Check it by signing in to the company''s own website, never through a link in the email.', 'person', 'Only the company''s own website shows whether the bill is paid now')
on conflict (task_type) do nothing;

alter table vendor_invoices alter column submitted_by drop not null;
alter table vendor_invoices drop constraint vendor_invoices_source_check;
alter table vendor_invoices add constraint vendor_invoices_source_check check (source in ('connector', 'whatsapp', 'capture', 'admin', 'email') and (submitted_by is not null or source = 'email'));

create function app.inbound_email_file(p_id uuid) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  e inbound_emails;
  s email_senders;
  m jsonb;
  v_on date;
  v_as text;
  v_lead uuid;
  v_inv uuid;
begin
  select * into e from inbound_emails where id = p_id for update;
  if e.id is null then return null; end if;
  if e.vendor_invoice_id is not null then return e.filed_as; end if;
  if e.booking_id is not null and (e.insurer_id is not null or e.match_how = 'claim_number') then v_as := 'insurer';
  elsif e.renter_id is not null then v_as := 'renter';
  elsif e.owner_id is not null then v_as := 'owner';
  elsif e.booking_id is not null then v_as := 'booking';
  elsif not e.automated then
    v_lead := coalesce(e.lead_id, (select l.id from leads l where l.payload ->> 'message_id' = e.message_id and l.source = 'email' limit 1),
                       case when e.insurer_id is null then (select l.id from leads l where lower(btrim(l.email)) = lower(e.from_address)
                         and l.merged_into is null and l.status::text not in ('closed', 'converted', 'spam')
                         order by abs(extract(epoch from (l.created_at - e.received_at))) limit 1) end);
    if v_lead is not null then v_as := 'lead'; end if;
  else
    s := app.email_sender_known(e.from_address);
    if e.from_address ~ '@([a-z0-9-]+\.)*(interac\.ca|turo\.com)$' then v_as := 'system';
    elsif e.from_address !~ '@([a-z0-9-]+\.)*(carmacars\.ca|airwallex\.com)$'   -- our own notices, and the card company's about a renter's card
          and (app.email_payment_problem(e.subject, null) or (s.id is not null and not app.email_is_bill(e.subject, e.body) and app.email_payment_problem(e.subject, e.body))) then
      v_as := 'payment_problem';
      if e.received_at > now() - interval '14 days' then
        perform app.raise_task('email_payment_problem', left('A bill was not paid: ' || coalesce(s.name, split_part(e.from_address, '@', 2)), 200),
          left(format('%s wrote on %s: "%s". Sign in to their own website to check and pay it. Do not use a link or a phone number from the email.%s',
                 e.from_address, to_char(e.received_at at time zone 'America/Toronto', 'Mon FMDD'), coalesce(e.subject, '(no subject)'),
                 case when s.id is null then ' We do not know this sender, so it can also be a fake.' else '' end), 1000),
          p_related_table => 'inbound_emails', p_related_id => e.id,
          p_dedupe => 'email_payment_problem:' || coalesce(s.pattern, split_part(e.from_address, '@', 2)));
      end if;
    elsif s.kind = 'vendor' and app.email_is_bill(e.subject, e.body) then
      v_as := 'vendor';
      v_on := least((e.received_at at time zone 'America/Toronto')::date, app.today());
      m := app.vendor_invoice_match(jsonb_build_object('text', left(concat_ws(' ', e.subject, e.body), 6000), 'invoice_on', v_on));
      insert into vendor_invoices (source, submitted_by, vendor, invoice_on, category, match, vehicle_id, status, note)
      values ('email', null, s.name, v_on, coalesce(s.category, 'other'), m, (m ->> 'vehicle_id')::uuid, 'review', 'By email. Check that it is not logged already. No amount here: it is in the email.')
      returning id into v_inv;
      perform app.vendor_invoice_task_sync();
    else v_as := 'system'; end if;
  end if;
  update inbound_emails set filed_as = v_as, lead_id = coalesce(v_lead, lead_id), vendor_invoice_id = v_inv
   where id = e.id and (filed_as, lead_id, vendor_invoice_id) is distinct from (v_as, coalesce(v_lead, lead_id), v_inv);
  return v_as;
end $$;

-- the amounts and the file of an emailed receipt, read by the website from the message. p: {id, amount_cents?, hst_cents?, file?: {path, mime, sha256}}
create function app.email_vendor_invoice(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r vendor_invoices;
  v_sha text := nullif(p #>> '{file,sha256}', '');
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
  v_hst bigint := coalesce(nullif(p ->> 'hst_cents', '')::bigint, 0);
  v_doc uuid;
  v_on date;
begin
  select v.* into r from vendor_invoices v join inbound_emails e on e.vendor_invoice_id = v.id where e.id::text = p ->> 'id' for update of v;
  if r.id is null or r.status <> 'review' or r.document_id is not null then return jsonb_build_object('ok', false); end if;
  if v_sha is not null and exists (select 1 from vendor_invoices x where x.sha256 = v_sha and x.id <> r.id and x.status <> 'discarded') then
    if p #>> '{file,mime}' = 'application/pdf' then
      update vendor_invoices set status = 'discarded', note = 'This file was sent before', filed_at = now() where id = r.id;
      perform app.vendor_invoice_task_sync();
      return jsonb_build_object('ok', true, 'duplicate', true);
    end if;
    v_sha := null;   -- the same picture twice is a logo, not the same receipt
  end if;
  if v_sha is not null then
    if p #>> '{file,path}' !~ '^vendor-invoices/[0-9]{4}/[0-9a-f-]{36}\.(jpg|png|pdf)$' or coalesce(p #>> '{file,mime}', '') not in ('image/jpeg', 'image/png', 'application/pdf') then
      raise exception 'Unknown invoice file' using errcode = '22023';
    end if;
    insert into documents (kind, title, storage_bucket, storage_path, mime_type, sha256, retention)
    values ('receipt', left('Vendor invoice ' || r.vendor, 200), 'documents', p #>> '{file,path}', p #>> '{file,mime}', v_sha, 'records_7y') returning id into v_doc;
  end if;
  if v_amount is null or v_amount <= 0 or v_hst < 0 or v_hst > v_amount then v_amount := null; v_hst := 0; end if;
  select c.expense_on into v_on from company_expenses c
   where c.voided_at is null and v_amount is not null and c.amount_cents + c.hst_cents = v_amount + v_hst and c.expense_on between r.invoice_on - 10 and r.invoice_on + 10 limit 1;
  update vendor_invoices set amount_cents = v_amount, hst_cents = v_hst, document_id = v_doc, sha256 = v_sha,
         note = case when v_amount is not null and v_on is null then 'By email. Check that it is not logged already.' when v_on is not null then 'An expense of the same amount is logged on ' || to_char(v_on, 'Mon FMDD') || ': set this aside if it is the same one.' else note end
   where id = r.id;
  return jsonb_build_object('ok', true, 'used_file', v_doc is not null);
end $$;
create function public.server_email_vendor_invoice(p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.email_vendor_invoice(p) $$;

-- ================================================================ 4. leads: one a person, and never an insurer or a supplier
alter function app.email_lead_capture(jsonb) rename to email_lead_capture_pre7678;
create function app.email_lead_capture(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_from text := lower(btrim(coalesce(p ->> 'from', '')));
  v_kind text := app.email_lead_inbox_kind(p ->> 'inbox');
  v_ref text := left(coalesce(nullif(btrim(p ->> 'ref'), ''), v_from || '|' || coalesce(p ->> 'subject', '') || '|' || left(coalesce(p ->> 'body', ''), 200)), 300);
  e inbound_emails;
  l leads;
  v_r uuid;
  r jsonb;
begin
  -- the routed copy and the mailbox script bring the same email at about the same time
  perform pg_advisory_xact_lock(hashtext('email_lead:' || v_from));
  select * into e from inbound_emails where message_id = v_ref;
  -- quiet: no lead and no automatic answer either
  if e.insurer_id is not null or e.match_how = 'claim_number' or app.email_from_insurer(v_from) then return jsonb_build_object('ok', true, 'skipped', 'insurer', 'quiet', true); end if;
  if e.automated or (app.email_sender_known(v_from)).id is not null then return jsonb_build_object('ok', true, 'skipped', 'supplier or service', 'quiet', true); end if;
  if e.filed_as = 'booking' then return jsonb_build_object('ok', true, 'skipped', 'on a booking'); end if;
  if e.owner_id is not null then return jsonb_build_object('ok', true, 'skipped', 'an owner: in their conversation'); end if;
  v_r := coalesce(e.renter_id, app.comms_renter(v_from, null));
  if v_r is not null and v_kind = 'contact' and exists (select 1 from bookings b where b.renter_id = v_r and b.status::text in ('requested', 'offered', 'approved', 'pending_payment', 'confirmed', 'on_rent')) then
    return jsonb_build_object('ok', true, 'skipped', 'a renter with a booking: in their conversation');
  end if;
  select x.* into l from leads x
   where (x.source = 'email' and x.payload ->> 'message_id' = v_ref) or (lower(btrim(x.email)) = v_from and x.payload -> 'more_message_ids' ? v_ref) limit 1;
  if l.id is not null then return jsonb_build_object('ok', true, 'duplicate', true, 'lead_id', l.id); end if;
  select x.* into l from leads x
   where lower(btrim(x.email)) = v_from and x.merged_into is null and x.status::text not in ('closed', 'converted', 'spam')
     and (x.kind = 'owner_program') = (v_kind = 'owner_program') and x.created_at > now() - interval '60 days'
   order by x.created_at desc limit 1 for update;
  if l.id is not null and v_kind is not null then
    update leads set payload = payload || jsonb_build_object('more_message_ids', (select to_jsonb(array(select t from jsonb_array_elements_text(coalesce(l.payload -> 'more_message_ids', '[]'::jsonb)) t) || v_ref))) where id = l.id;
    update inbound_emails set lead_id = l.id, filed_as = 'lead' where id = e.id and filed_as is distinct from 'renter';
    begin
      perform app.raise_task(p_type => case when l.kind = 'owner_program' then 'owner_lead' else 'enquiry' end,
        p_detail => left(coalesce(l.name, 'Someone') || ' wrote again. ' || coalesce(p ->> 'subject', '') || E'\n\n' || coalesce(p ->> 'body', ''), 2000),
        p_related_table => 'leads', p_related_id => l.id, p_dedupe => 'lead:' || l.id);
      perform app.staff_alert('lead_email_replied', 'lead', l.id, 'reply:' || md5(v_ref), left(coalesce(nullif(btrim(l.name), ''), 'A lead') || ' wrote again', 140),
        left(coalesce(nullif(btrim(p ->> 'body'), ''), p ->> 'subject', ''), 240),
        jsonb_build_object('assigned_to', l.assigned_to, 'path_staff', '/staff/sales-leads/' || l.id, 'path_admin', '/admin/sales-leads/' || l.id));
    exception when others then raise warning 'follow-up alert not sent for %: %', l.id, sqlerrm;
    end;
    return jsonb_build_object('ok', true, 'lead_id', l.id, 'follow_up', true);
  end if;
  r := app.email_lead_capture_pre7678(p);
  -- the lead it made, not an older closed one of the same address
  update inbound_emails set lead_id = (r ->> 'lead_id')::uuid, filed_as = coalesce(filed_as, 'lead')
   where id = e.id and exists (select 1 from leads x where x.id::text = r ->> 'lead_id');
  return r;
end $$;
select pg_temp.copy_grants('app.email_lead_capture(jsonb)'::regprocedure, 'app.email_lead_capture_pre7678(jsonb)'::regprocedure);

-- an insurer or a supplier never gets the automatic email, whatever path brought theirs
select pg_temp.patch_fn('app.inbound_ack(jsonb)'::regprocedure,
$o$or v_email ~ '@([a-z0-9-]+\.)*(interac\.ca|turo\.com|airwallex\.com|quo\.com|openphone\.com)$' then$o$,
$n$or v_email ~ '@([a-z0-9-]+\.)*(interac\.ca|turo\.com|airwallex\.com|quo\.com|openphone\.com)$'
       or app.email_from_insurer(v_email) or (app.email_sender_known(v_email)).id is not null then$n$);
select pg_temp.patch_fn('app.email_no_answer(uuid)'::regprocedure,
$o$  if e.renter_id is not null then return$o$,
$n$  if (app.email_sender_known(e.from_address)).id is not null then return 'A supplier or a service: a person answers it'; end if;
  if e.renter_id is not null then return$n$);

-- ================================================================ 5. the list, its To do and what was filed
create function app.inbound_unmatched(p_since timestamptz) returns setof inbound_emails
language sql stable security definer set search_path = public, app, pg_temp as $$
  select e.* from inbound_emails e
   where e.renter_id is null and e.owner_id is null and e.booking_id is null and e.lead_id is null and not e.automated and e.received_at >= p_since
     and not exists (select 1 from comms_reviewed c join inbound_emails d on d.id = c.item_id where c.kind = 'email' and lower(d.from_address) = lower(e.from_address))
     and split_part(lower(e.from_address), '@', 2) not in ('indeedemail.com', 'indeed.com')
     and lower(e.from_address) not in (select lower(j.email) from job_applications j where j.email is not null)
     and lower(e.from_address) not in (select lower(u.email) from users u join user_roles r on r.user_id = u.id where r.role in ('admin', 'va', 'field') and u.email is not null)
$$;
select pg_temp.patch_fn('app.comms_unmatched_pre7363(uuid, jsonb)'::regprocedure, $o$        from inbound_emails e
       where e.renter_id is null and e.owner_id is null and e.booking_id is null and not e.automated and e.received_at >= v_since$o$,
$n$        from app.inbound_unmatched(v_since) e   -- 7678: also without the emails that have a lead
       where true$n$);

create function app.email_unmatched_sync() returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer := (select count(*) from app.inbound_unmatched(now() - interval '14 days'));
begin
  if n > 0 then
    perform app.raise_task('email_unmatched', null, 'Renters > Unmatched lists the emails with no certain match. Tie each to its booking or renter, mark it a supplier, or not a customer. The next ones from that sender then file themselves.',
      p_dedupe => 'email_unmatched');
  else
    update tasks set status = 'done', completed_at = now() where dedupe_key = 'email_unmatched' and status in ('open', 'in_progress', 'waiting');
  end if;
end $$;

alter function app.comms_unmatched(uuid, jsonb) rename to comms_unmatched_pre7678;
create function app.comms_unmatched(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb := app.comms_unmatched_pre7678(p_by, p);
begin
  if not (x ? 'threads') or not app.user_is_admin(p_by) then return x; end if;
  return x || jsonb_build_object('filed', coalesce((select jsonb_agg(f.j order by f.at desc) from (
    select e.received_at at, jsonb_build_object('id', e.id, 'from', e.from_address, 'name', coalesce((app.email_sender_known(e.from_address)).name, e.from_name), 'subject', e.subject,
             'received_at', e.received_at, 'filed_as', e.filed_as, 'booking_number', (select b.booking_number from bookings b where b.id = e.booking_id)) j
      from inbound_emails e
     where e.filed_as in ('vendor', 'payment_problem', 'system', 'insurer') and e.received_at >= now() - make_interval(days => (x ->> 'days')::integer)
       and e.from_address !~ '@([a-z0-9-]+\.)*(interac\.ca|turo\.com)$'
     order by (e.filed_as = 'system'), e.received_at desc limit 100) f), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('app.comms_unmatched(uuid, jsonb)'::regprocedure, 'app.comms_unmatched_pre7678(uuid, jsonb)'::regprocedure);

-- "A supplier": the sender is remembered, and their receipts so far go to Vendor invoices to sort
alter function app.comms_link(uuid, jsonb) rename to comms_link_pre7678;
create function app.comms_link(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_name text := nullif(left(btrim(coalesce(p ->> 'supplier', '')), 160), '');
  e inbound_emails;
  v_pattern text;
  x record;
  n integer := 0;
  r jsonb;
begin
  if v_name is null then
    r := app.comms_link_pre7678(p_by, p);
    if p ->> 'kind' = 'email' and not coalesce((p ->> 'dismiss')::boolean, false) then perform app.inbound_email_file((p ->> 'id')::uuid); end if;
    if p ->> 'kind' = 'email' then perform app.email_unmatched_sync(); end if;
    return r;
  end if;
  perform app.assert_phone_staff(p_by);
  if p ->> 'kind' is distinct from 'email' then raise exception 'Only an email''s sender can be a supplier' using errcode = '22023'; end if;
  select * into e from inbound_emails where id::text = p ->> 'id' for update;
  if e.id is null then raise exception 'That email is no longer kept' using errcode = 'P0002'; end if;
  if e.renter_id is not null or e.owner_id is not null or e.booking_id is not null then raise exception 'That email is tied to a renter, an owner or a booking' using errcode = '23514'; end if;
  if app.email_from_insurer(e.from_address) then raise exception 'That address is an insurance company''s: tie the email to its rental' using errcode = '23514'; end if;
  -- a personal mailbox counts for that one address only
  -- and so does a service that sends for many shops
  v_pattern := coalesce(app.email_company_domain(e.from_address), lower(e.from_address));
  if v_pattern in ('intuit.com', 'squareup.com', 'square.com', 'shopify.com', 'paypal.com', 'paypal.ca', 'waveapps.com', 'freshbooks.com', 'xero.com', 'amazonses.com', 'moneris.com', 'clover.com', 'lightspeedhq.com') then
    v_pattern := lower(e.from_address);
  end if;
  insert into email_senders (pattern, name, kind, category, created_by) values (v_pattern, v_name, 'vendor', 'other', p_by)
  on conflict (pattern) do update set name = excluded.name, is_active = true;
  insert into comms_reviewed (kind, item_id, reason, marked_by) values ('email', e.id, 'A supplier: ' || v_name, p_by) on conflict (kind, item_id) do nothing;
  for x in select i.id from inbound_emails i
            where i.renter_id is null and i.owner_id is null and i.booking_id is null and i.vendor_invoice_id is null and i.received_at > now() - interval '30 days'
              and (app.email_sender_known(i.from_address)).pattern = v_pattern and app.email_is_bill(i.subject, i.body) loop
    update inbound_emails set automated = true, lead_id = null where id = x.id;
    if app.inbound_email_file(x.id) = 'vendor' then n := n + 1; end if;
  end loop;
  perform app.email_unmatched_sync();
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_by, 'email_supplier', 'inbound_emails', e.id::text, jsonb_build_object('pattern', v_pattern, 'name', v_name, 'receipts', n));
  return jsonb_build_object('ok', true, 'kind', 'email', 'id', e.id, 'supplier', v_name, 'sender', v_pattern, 'receipts_to_sort', n);
end $$;
select pg_temp.copy_grants('app.comms_link(uuid, jsonb)'::regprocedure, 'app.comms_link_pre7678(uuid, jsonb)'::regprocedure);

-- the 15-minute job files what is new or has become known since
select pg_temp.patch_fn('app.job_comms_relink(timestamptz, integer)'::regprocedure,
$o$from (select ie2.id, (select b.id from bookings b
                           where length(regexp_replace(coalesce(b.insurer_claim_number, ''), '[^A-Za-z0-9]', '', 'g')) >= 6
                             and coalesce(ie2.subject, '') || ' ' || left(coalesce(ie2.body, ''), 20000)
                                 ~* ('(^|[^A-Za-z0-9])' || regexp_replace(regexp_replace(b.insurer_claim_number, '[^A-Za-z0-9]', '', 'g'), '(.)(?!$)', '\1[ -]?', 'g') || '($|[^A-Za-z0-9])')
                           order by abs(extract(epoch from (ie2.received_at - b.pickup_at))) limit 1) b$o$,
$n$from (select ie2.id, app.email_claim_booking(coalesce(ie2.subject, '') || ' ' || left(coalesce(ie2.body, ''), 20000), ie2.received_at) b$n$);
select pg_temp.patch_fn('app.job_comms_relink(timestamptz, integer)'::regprocedure,
$o$  return jsonb_build_object('rematched', n_rematch,$o$,
$n$  -- h. 7678: where each email went; one with no certain match is looked at again until it has one
  for e in select ie.id from inbound_emails ie where ie.filed_as is null and ie.received_at >= v_since loop
    perform app.inbound_email_file(e.id);
  end loop;
  -- tied since: a lead or a stranger who is now a renter or an owner
  update inbound_emails ie set filed_as = case when ie.insurer_id is not null and ie.booking_id is not null then 'insurer' when ie.renter_id is not null then 'renter' when ie.owner_id is not null then 'owner' else 'booking' end
   where ie.received_at >= v_since and ie.filed_as in ('lead', 'booking') and (ie.renter_id is not null or ie.owner_id is not null);
  perform app.email_unmatched_sync();

  return jsonb_build_object('rematched', n_rematch,$n$);

do $$
declare f regprocedure;
begin
  foreach f in array array['app.email_sender_known(text)', 'app.email_new_words(text)', 'app.email_is_bill(text, text)', 'app.email_payment_problem(text, text)', 'app.email_is_secret(text, text, text)',
    'app.email_claim_booking(text, timestamptz)', 'app.email_from_insurer(text)', 'app.inbound_email_file(uuid)', 'app.email_vendor_invoice(jsonb)', 'public.server_email_vendor_invoice(jsonb)',
    'app.inbound_unmatched(timestamptz)', 'app.email_unmatched_sync()', 'app.email_lead_capture_pre7678(jsonb)', 'app.comms_unmatched_pre7678(uuid, jsonb)', 'app.comms_link_pre7678(uuid, jsonb)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- a digest or alert to an agent's own login has no mailbox behind it: it bounced and hurt our sending name
select pg_temp.patch_fn('app.outbox_no_test_no_suppressed()'::regprocedure,
$o$    elsif coalesce(new.channel, 'email') in ('email', 'both') and app.email_suppressed($o$,
$n$    elsif new.to_address ~* '@([a-z0-9-]+\.)*invalid$' then
      new.status := 'suppressed'; new.status_reason := 'no mailbox: an agent''s login';
    elsif coalesce(new.channel, 'email') in ('email', 'both') and app.email_suppressed($n$);
