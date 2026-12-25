-- 7552 (REQ-1339): Send to sign. Any PDF, sent for signature from any portal (Admin, staff, owner, partner).
-- What already existed: Admin > Company documents (5060, REQ-738 to 740): Admins only, and only an Admin can be a signer.
-- Now:
--   pdf_sign_documents  one PDF sent for signature: who sent it and from which portal, the stored file and its SHA-256, the
--                       places to fill (features/company-documents/pdf-layout.ts), its status. The file, the title and the
--                       places are frozen once it is sent.
--   pdf_sign_signers    its signers: name, email, role, the SHA-256 of their own link's token (the token itself is only in
--                       the email), and the facts of opening and signing (time, IP address, device, typed name, drawing).
--   Who sees what: an Admin sees all; every other sender only what they sent; a token only its own document and its own
--   places. A wrong, expired, used or voided token gets nothing, always the same answer.
--   A link is a key: the copy of an email or a text kept on file (messages, phone_activity, phone_threads, inbound_emails,
--   phone_outbox once it is old) never holds one, for these emails and for every other private link (app.redact_links).
--   The signed copy (every place filled, then the certificate) is a background job (pdf_jobs, pdf_sign_copy); it is kept as
--   a company_document row (Admins only under row security) and emailed to the sender and each signer.
-- Company documents are unchanged.
set local check_function_bodies = off;

create function pg_temp.door_add(p_branch text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || p_branch);
end $f$;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7552: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the records
create table pdf_sign_documents (
  id                 uuid primary key default gen_random_uuid(),
  title              text not null check (length(btrim(title)) between 3 and 120),
  portal             text not null check (portal in ('admin', 'staff', 'owner', 'partner')),
  sender_user_id     uuid not null references users (id),
  sender_label       text not null,
  status             text not null default 'draft' check (status in ('draft', 'sent', 'signed', 'voided')),
  storage_path       text not null unique,
  sha256             text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes         integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  pages              integer not null check (pages between 1 and 60),
  layout             text not null default '' check (length(layout) <= 2000),
  sent_at            timestamptz,
  completed_at       timestamptz,
  signed_document_id uuid references documents (id),
  voided_at          timestamptz,
  voided_by          uuid references users (id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index pdf_sign_documents_sender_idx on pdf_sign_documents (sender_user_id, created_at desc);
create index pdf_sign_documents_created_idx on pdf_sign_documents (created_at desc);
create index pdf_sign_documents_signed_document_id_fk on pdf_sign_documents (signed_document_id);
create index pdf_sign_documents_voided_by_fk on pdf_sign_documents (voided_by);
comment on table pdf_sign_documents is 'REQ-1339 (7552): a PDF sent for signature from Send to sign. Admins see all, a sender their own. The file, title and layout are frozen once sent.';

create table pdf_sign_signers (
  id              uuid primary key default gen_random_uuid(),
  document_id     uuid not null references pdf_sign_documents (id) on delete cascade,
  place           smallint not null check (place between 0 and 9),
  name            text not null check (length(btrim(name)) between 3 and 80),
  email           text not null check (email ~ '^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$'),
  role_label      text not null default 'Signer' check (length(role_label) between 1 and 60),
  status          text not null default 'waiting' check (status in ('waiting', 'signed')),
  token_hash      text unique,
  link_until      timestamptz,
  sent_count      integer not null default 0,
  last_sent_at    timestamptz,
  viewed_at       timestamptz,
  viewed_ip       text,
  viewed_device   text,
  signed_at       timestamptz,
  signed_ip       text,
  signed_device   text,
  typed_name      text,
  drawn_path      text,
  consent_text    text,
  document_sha256 text,
  answers         jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  unique (document_id, place),
  check (status = 'waiting' or (signed_at is not null and typed_name is not null and drawn_path is not null and document_sha256 is not null))
);
comment on table pdf_sign_signers is 'REQ-1339 (7552): the signers of a PDF sent for signature. token_hash is the SHA-256 of the token in their link, link_until when that link stops; a signed row never changes.';

alter table pdf_sign_documents enable row level security;
alter table pdf_sign_signers enable row level security;
create policy admin_all on pdf_sign_documents for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy admin_all on pdf_sign_signers for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on pdf_sign_documents, pdf_sign_signers from public, anon;

create function app.pdf_sign_freeze() returns trigger
language plpgsql set search_path = public, app, pg_temp as $$
begin
  if tg_table_name = 'pdf_sign_documents' then
    if new.storage_path <> old.storage_path or new.sha256 <> old.sha256 or new.pages <> old.pages or new.sender_user_id <> old.sender_user_id
       or (old.status <> 'draft' and (new.title <> old.title or new.layout <> old.layout or new.status = 'draft'))
       or (old.status in ('signed', 'voided') and new.status <> old.status) then
      raise exception 'This document was sent: its file, title and places can no longer change' using errcode = '55000';
    end if;
  elsif old.status = 'signed' or (tg_op = 'UPDATE' and new.document_id <> old.document_id) then
    raise exception 'A signature cannot be changed' using errcode = '55000';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function app.pdf_sign_freeze() from public, anon, authenticated;
create trigger pdf_sign_documents_freeze before update on pdf_sign_documents for each row execute function app.pdf_sign_freeze();
create trigger pdf_sign_signers_freeze before update or delete on pdf_sign_signers for each row execute function app.pdf_sign_freeze();
create trigger pdf_sign_documents_updated before update on pdf_sign_documents for each row execute function app.set_updated_at();
create trigger audit_pdf_sign_documents after insert or update or delete on pdf_sign_documents for each row execute function app.audit_row();
create trigger audit_pdf_sign_signers after insert or update or delete on pdf_sign_signers for each row execute function app.audit_row();

-- ================================================================ 2. what a sender reads
create function app.pdf_sign_get(p_user uuid, p_all boolean, p_id text) returns pdf_sign_documents
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare d pdf_sign_documents;
begin
  if coalesce(p_id, '') ~ '^[0-9a-f-]{36}$' then
    select * into d from pdf_sign_documents where id = p_id::uuid and (p_all or sender_user_id = p_user);
  end if;
  if d.id is null then raise exception 'Document not found' using errcode = 'P0002'; end if;
  return d;
end $$;

-- each signer's link has its own end (a reminder to one never revives another's): the last one still waiting
create function app.pdf_sign_until(p_document uuid) returns timestamptz
language sql stable security definer set search_path = public, app, pg_temp as $$
  select max(link_until) from pdf_sign_signers where document_id = p_document and status = 'waiting'
$$;
create function app.pdf_sign_state(d pdf_sign_documents) returns text
language sql stable set search_path = public, app, pg_temp as $$
  select case when d.status = 'sent' and app.pdf_sign_until(d.id) <= now() then 'expired' else d.status end
$$;

create function app.pdf_sign_read(p_user uuid, p_all boolean, p_name text, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare d pdf_sign_documents;
begin
  if p_name = 'pdf_sign_list' then
    return coalesce((select jsonb_agg(x.r order by x.created_at desc) from (
      select t.created_at, jsonb_build_object('id', t.id, 'title', t.title, 'status', app.pdf_sign_state(t), 'created_at', t.created_at, 'sent_at', t.sent_at,
        'completed_at', t.completed_at, 'expires_at', app.pdf_sign_until(t.id), 'has_copy', t.signed_document_id is not null,
        'sender', case when p_all then t.sender_label end, 'mine', t.sender_user_id = p_user,
        'signers', (select coalesce(jsonb_agg(jsonb_build_object('name', s.name, 'signed', s.status = 'signed') order by s.place), '[]'::jsonb) from pdf_sign_signers s where s.document_id = t.id)) as r
      from pdf_sign_documents t where (p_all or t.sender_user_id = p_user) and (t.status <> 'voided' or t.sent_at is not null) order by t.created_at desc limit 200) x), '[]'::jsonb);
  end if;
  d := app.pdf_sign_get(p_user, p_all, p ->> 'id');
  if p_name = 'pdf_sign_file' then
    -- for the server only: where the bytes are. The pages never get a storage path
    if p ->> 'what' = 'signed' then
      return (select jsonb_build_object('path', c.storage_path, 'sha256', c.sha256, 'title', d.title || ', signed') from documents c where c.id = d.signed_document_id and c.storage_path is not null);
    end if;
    return jsonb_build_object('path', d.storage_path, 'sha256', d.sha256, 'title', d.title);
  end if;
  return jsonb_build_object('id', d.id, 'title', d.title, 'status', app.pdf_sign_state(d), 'layout', d.layout, 'sha256', d.sha256, 'sender', d.sender_label, 'created_at', d.created_at,
    'sent_at', d.sent_at, 'expires_at', app.pdf_sign_until(d.id), 'pages', d.pages, 'completed_at', d.completed_at, 'voided_at', d.voided_at, 'has_copy', d.signed_document_id is not null,
    'signers', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'email', s.email, 'role_label', s.role_label, 'signed', s.status = 'signed',
      'expired', d.status = 'sent' and s.status = 'waiting' and s.link_until <= now(), 'sent_count', s.sent_count, 'last_sent_at', s.last_sent_at, 'viewed_at', s.viewed_at, 'signed_at', s.signed_at) order by s.place), '[]'::jsonb) from pdf_sign_signers s where s.document_id = d.id));
end $$;

-- ================================================================ 3. what a sender does
-- The words that go into an email to a person outside: plain, on one line, nothing an email program turns into a link: no
-- address with ://, no "name.word" (site.example/now), no IP address, no @. Characters that do not show are dropped first.
create function app.pdf_sign_plain(p_text text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select btrim(regexp_replace(regexp_replace(coalesce(p_text, ''), '[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]', '', 'g'), '[[:cntrl:][:space:]]+', ' ', 'g'))
$$;
create function app.pdf_sign_linky(p_text text) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(p_text, '') ~* '://|www\.|[<>{}@]|[[:alnum:]][.\u3002\uFF0E\uFF61\u2024][[:alpha:]]{2,}|[0-9]{1,3}(\.[0-9]{1,3}){3}'
$$;
create function app.pdf_sign_words(p_text text, p_what text) returns text
language plpgsql immutable set search_path = public, app, pg_temp as $$
declare v text := app.pdf_sign_plain(p_text);
begin
  if app.pdf_sign_linky(v) then raise exception 'Write the % without a link, a web address or brackets (put a space after a dot)', p_what using errcode = '22023'; end if;
  return v;
end $$;

create function app.pdf_sign_set_signers(p_document uuid, p_signers jsonb) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare j jsonb; n integer := 0; v_name text; v_email text;
begin
  if jsonb_typeof(p_signers) is distinct from 'array' or jsonb_array_length(p_signers) not between 1 and 10 then
    raise exception 'Name 1 to 10 signers' using errcode = '22023';
  end if;
  delete from pdf_sign_signers where document_id = p_document;
  for j in select value from jsonb_array_elements(p_signers) loop
    v_name := app.pdf_sign_words(j ->> 'name', 'signer''s name');
    v_email := lower(btrim(coalesce(j ->> 'email', '')));
    if length(v_name) not between 3 and 80 then raise exception 'Signer %: write the full name', n + 1 using errcode = '22023'; end if;
    if length(v_email) > 200 or v_email !~ '^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$' then raise exception 'Signer %: write a valid email', n + 1 using errcode = '22023'; end if;
    if exists (select 1 from pdf_sign_signers s where s.document_id = p_document and s.email = v_email and lower(s.name) = lower(v_name)) then
      raise exception '% is on the list twice', v_name using errcode = '22023';
    end if;
    insert into pdf_sign_signers (document_id, place, name, email, role_label)
    values (p_document, n, v_name, v_email, coalesce(nullif(left(app.pdf_sign_words(j ->> 'role_label', 'role'), 60), ''), 'Signer'));
    n := n + 1;
  end loop;
end $$;

-- These emails go to addresses the sender types, in our name: a sender who is not an Admin has a number of emails and of
-- different addresses in any 24 hours, reminders counted. p_signers are the ones about to be emailed.
create function app.pdf_sign_room(p_user uuid, p_signers uuid[]) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_mails integer; v_people integer; v_max_mails integer; v_max_people integer;
begin
  perform pg_advisory_xact_lock(hashtext('pdf_sign:' || p_user::text));
  select pdf_sign_daily_emails, pdf_sign_daily_recipients into v_max_mails, v_max_people from program_settings limit 1;
  select count(*), count(distinct x.a) into v_mails, v_people from (
    select lower(e.payload ->> 'to_email') a from pdf_sign_documents d join pdf_sign_signers s on s.document_id = d.id
      join app_events e on e.entity = 'pdf_sign_signer' and e.entity_id = s.id and e.code = 'pdf_sign_request' and e.created_at > now() - interval '1 day'
     where d.sender_user_id = p_user
    union all select lower(s.email) from pdf_sign_signers s where s.id = any (p_signers)) x;
  if v_mails > v_max_mails then raise exception 'You reached today''s limit of % emails to signers. Try again tomorrow or ask an Admin.', v_max_mails using errcode = '54000'; end if;
  if v_people > v_max_people then raise exception 'You reached today''s limit of % different signers. Try again tomorrow or ask an Admin.', v_max_people using errcode = '54000'; end if;
end $$;

-- One signer's link: a new token each time, so an earlier link stops working. Only its SHA-256 is kept here.
create function app.pdf_sign_send_link(p_signer uuid, p_reminder boolean) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s pdf_sign_signers;
  d pdf_sign_documents;
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_days integer := (select pdf_sign_link_days from program_settings limit 1);
begin
  update pdf_sign_signers set token_hash = encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), link_until = now() + make_interval(days => v_days), sent_count = sent_count + 1, last_sent_at = now() where id = p_signer returning * into s;
  select * into d from pdf_sign_documents where id = s.document_id;
  perform app.ntf_emit('pdf_sign_request', 'pdf_sign_signer', s.id, s.sent_count::text, jsonb_build_object('to_email', s.email, 'to_name', s.name, 'token', v_token,
    'doc_title', d.title, 'sender_name', d.sender_label, 'link_until', to_char(s.link_until at time zone 'America/Toronto', 'Mon FMDD, YYYY'), 'reminder_line', case when p_reminder then 'Reminder: ' else '' end));
end $$;

create function app.pdf_sign_do(p_user uuid, p_all boolean, p_portal text, p_name text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  d pdf_sign_documents;
  s record;
  v_label text;
  v_title text;
  v_max integer := (select pdf_sign_daily_limit from program_settings limit 1);
  v_to uuid[];
  n integer := 0;
begin
  if p_name = 'pdf_sign_create' then
    v_title := app.pdf_sign_words(p ->> 'title', 'title');
    if length(v_title) not between 3 and 120 then raise exception 'Give the document a title' using errcode = '22023'; end if;
    -- a sender who is not an Admin has a daily number of new documents: these emails go to people outside
    perform pg_advisory_xact_lock(hashtext('pdf_sign:' || p_user::text));
    if not p_all and (select count(*) from pdf_sign_documents where sender_user_id = p_user and created_at > now() - interval '1 day') >= v_max then
      raise exception 'You reached today''s limit of % documents. Try again tomorrow or ask an Admin.', v_max using errcode = '54000';
    end if;
    -- the sender's own name goes into the email too: the first of their names that is not a web address
    if p_portal in ('owner', 'partner') then
      select x.v into v_label from owners o left join partners pr on pr.owner_id = o.id
        cross join lateral (values (1, app.pdf_sign_plain(pr.business_name)), (2, app.pdf_sign_plain(o.corporation_name)), (3, app.pdf_sign_plain(o.legal_name))) x(n, v)
       where o.id = app.portal_owner_id(p_user) and x.v <> '' and not app.pdf_sign_linky(x.v) order by x.n limit 1;
      v_label := coalesce(v_label, 'An owner with CarmaCars');
    else
      select app.pdf_sign_plain(full_name) into v_label from users where id = p_user;
      v_label := case when coalesce(v_label, '') = '' or app.pdf_sign_linky(v_label) then 'CarmaCars staff' else v_label || ' at CarmaCars' end;
    end if;
    if coalesce(p ->> 'pages', '') !~ '^[0-9]{1,2}$' then raise exception 'The pages of the PDF could not be counted' using errcode = '22023'; end if;
    insert into pdf_sign_documents (title, portal, sender_user_id, sender_label, storage_path, sha256, size_bytes, pages)
    values (v_title, p_portal, p_user, left(v_label, 120), p ->> 'path', p ->> 'sha256', (p ->> 'size_bytes')::integer, (p ->> 'pages')::integer) returning * into d;
    perform app.pdf_sign_set_signers(d.id, p -> 'signers');
    return jsonb_build_object('id', d.id);
  end if;

  d := app.pdf_sign_get(p_user, p_all, p ->> 'id');
  select * into d from pdf_sign_documents where id = d.id for update;

  if p_name = 'pdf_sign_save' then
    if d.status <> 'draft' then raise exception 'This document was sent: void it and send a new one to change it' using errcode = '55000'; end if;
    if p ? 'signers' then perform app.pdf_sign_set_signers(d.id, p -> 'signers'); end if;
    if p ? 'layout' then
      if exists (select 1 from regexp_split_to_table(p ->> 'layout', ';') x where x <> '' and x !~ '^([sind],[0-9]{1,3}(,[01](\.[0-9]{1,6})?){4},[0-9]|t,[0-9]{1,3}(,[01](\.[0-9]{1,6})?){4},[0-9](,[A-Za-z0-9 /&()''.-]{1,40})?)$') then
        raise exception 'The places could not be read: place them again' using errcode = '22023';
      end if;
      if exists (select 1 from regexp_split_to_table(p ->> 'layout', ';') x where x <> '' and split_part(x, ',', 2)::integer not between 1 and d.pages) then
        raise exception 'A box is on a page that this PDF does not have (it has %): remove it', d.pages using errcode = '22023';
      end if;
      update pdf_sign_documents set layout = p ->> 'layout' where id = d.id;
    end if;
    return jsonb_build_object('id', d.id);
  elsif p_name = 'pdf_sign_send' then
    if d.status <> 'draft' then raise exception 'This document was already sent' using errcode = '55000'; end if;
    for s in select * from pdf_sign_signers where document_id = d.id order by place loop
      if not exists (select 1 from regexp_split_to_table(d.layout, ';') x where split_part(x, ',', 1) = 's' and split_part(x, ',', 7) = s.place::text) then
        raise exception '% has no place to sign: add a signature box', s.name using errcode = '22023';
      end if;
    end loop;
    if exists (select 1 from regexp_split_to_table(d.layout, ';') x where x <> '' and split_part(x, ',', 7)::integer >= (select count(*) from pdf_sign_signers where document_id = d.id)) then
      raise exception 'A box belongs to a signer who is not on the list' using errcode = '22023';
    end if;
    if not p_all then perform app.pdf_sign_room(p_user, (select array_agg(id) from pdf_sign_signers where document_id = d.id)); end if;
    update pdf_sign_documents set status = 'sent', sent_at = now() where id = d.id;
    for s in select id from pdf_sign_signers where document_id = d.id order by place loop perform app.pdf_sign_send_link(s.id, false); n := n + 1; end loop;
    return jsonb_build_object('id', d.id, 'sent', n);
  elsif p_name = 'pdf_sign_remind' then
    if d.status <> 'sent' then raise exception 'Nothing is waiting for a signature here' using errcode = '55000'; end if;
    -- one signer, or everyone still waiting. Each gets a new link with its own end; nobody else's link changes
    select array_agg(id order by place) into v_to from pdf_sign_signers where document_id = d.id and status = 'waiting' and id::text = coalesce(p ->> 'signer', id::text);
    if v_to is null then raise exception 'Nobody to remind' using errcode = '22023'; end if;
    if exists (select 1 from pdf_sign_signers where id = any (v_to) and last_sent_at > now() - interval '10 minutes') then
      raise exception 'The last email went out minutes ago. Wait 10 minutes, then remind.' using errcode = '54000';
    end if;
    if exists (select 1 from pdf_sign_signers where id = any (v_to) and sent_count >= 10) then
      raise exception 'This signer already got 10 emails. Call them, or void this and send a new one.' using errcode = '54000';
    end if;
    if not p_all then perform app.pdf_sign_room(p_user, v_to); end if;
    for s in select unnest(v_to) id loop perform app.pdf_sign_send_link(s.id, true); n := n + 1; end loop;
    return jsonb_build_object('id', d.id, 'sent', n);
  elsif p_name = 'pdf_sign_void' then
    if d.status not in ('draft', 'sent') then raise exception 'Only a document that is not signed by everyone can be voided' using errcode = '55000'; end if;
    update pdf_sign_documents set status = 'voided', voided_at = now(), voided_by = p_user where id = d.id;
    return jsonb_build_object('id', d.id);
  end if;
  raise exception 'Unknown action' using errcode = '22023';
end $$;

-- Anyone who files a car application gets the owner role at once (status lead): sending email in our name waits until we took
-- them on, and stops when they leave.
create function app.pdf_sign_owner_may(p_owner uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from owners o where o.id = p_owner and o.status = 'active' and not exists (select 1 from partners pr where pr.owner_id = o.id and pr.status <> 'active'))
$$;
-- Owners and partner rental companies: their own account is checked here (the staff door checks the others).
create function public.server_pdf_sign_read(p_by uuid, p_name text, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_owner uuid := app.portal_owner_id(p_by);
begin
  if p_name = 'pdf_sign_may' then return to_jsonb(app.pdf_sign_owner_may(v_owner)); end if;
  return app.pdf_sign_read(p_by, false, p_name, coalesce(p, '{}'::jsonb));
end $$;
create function public.server_pdf_sign_do(p_by uuid, p_name text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_owner uuid := app.portal_owner_id(p_by);
begin
  -- what they sent before stays readable, and they may still void it
  if p_name <> 'pdf_sign_void' and not app.pdf_sign_owner_may(v_owner) then
    raise exception 'Send to sign opens when your account is active' using errcode = '42501';
  end if;
  perform set_config('app.uid', p_by::text, true);
  return app.pdf_sign_do(p_by, false, case when (select kind from owners where id = v_owner) = 'partner' then 'partner' else 'owner' end, p_name, coalesce(p, '{}'::jsonb));
end $$;

-- ================================================================ 4. what a signer's link opens
-- Every reason a link does not work gives the same answer: nothing.
create function app.pdf_sign_by_token(p_token text, p_ip text) returns pdf_sign_signers
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare s pdf_sign_signers; v_max integer := (app.settings()).public_rate_limit_per_minute;
begin
  if coalesce(v_max, 0) > 0 and not app.rate_limit('pdf_sign:' || coalesce(nullif(p_ip, ''), 'unknown'), v_max, interval '1 minute') then
    raise exception 'Too many tries. Wait a minute and try again.' using errcode = '54000';
  end if;
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then return null; end if;
  select x.* into s from pdf_sign_signers x join pdf_sign_documents d on d.id = x.document_id
   where x.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') and x.status = 'waiting' and d.status = 'sent' and x.link_until > now();
  return s;
end $$;

create function public.server_pdf_sign_open(p_token text, p_ip text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare s pdf_sign_signers := app.pdf_sign_by_token(p_token, p_ip);
begin
  if s.id is null then return null; end if;
  -- this signer's own places only: another signer's name, email and places stay out of it
  return (select jsonb_build_object('title', d.title, 'sender', d.sender_label, 'name', s.name, 'role_label', s.role_label, 'expires_at', s.link_until, 'viewed', s.viewed_at is not null,
    'layout', coalesce((select string_agg(x.b, ';' order by x.o) from regexp_split_to_table(d.layout, ';') with ordinality x(b, o) where split_part(x.b, ',', 7) = s.place::text), ''), 'place', s.place)
    from pdf_sign_documents d where d.id = s.document_id);
end $$;

-- The signer opens the PDF: where its bytes are (for the server only), and the first time is kept.
create function public.server_pdf_sign_view(p_token text, p_ip text, p_device text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare s pdf_sign_signers := app.pdf_sign_by_token(p_token, p_ip);
begin
  if s.id is null then return null; end if;
  update pdf_sign_signers set viewed_at = now(), viewed_ip = left(p_ip, 80), viewed_device = left(p_device, 300) where id = s.id and viewed_at is null and status = 'waiting';
  return (select jsonb_build_object('path', d.storage_path, 'sha256', d.sha256) from pdf_sign_documents d where d.id = s.document_id);
end $$;

create function public.server_pdf_sign_sign(p_token text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s pdf_sign_signers := app.pdf_sign_by_token(p_token, p ->> 'ip');
  d pdf_sign_documents;
  v_name text := btrim(regexp_replace(coalesce(p ->> 'typed_name', ''), '\s+', ' ', 'g'));
  v_answers jsonb := '{}'::jsonb;
  v_box text; v_n integer := 0; v_text text;
begin
  if s.id is null then return null; end if;
  -- the document first, then the signer: two signers at the same moment take turns, so the last one always completes it
  select * into d from pdf_sign_documents where id = s.document_id for update;
  select * into s from pdf_sign_signers where id = s.id for update;
  if s.status <> 'waiting' or d.status <> 'sent' then return null; end if;
  if s.viewed_at is null then raise exception 'Read the document first' using errcode = '55000'; end if;
  if (p ->> 'document_sha256') is distinct from d.sha256 then raise exception 'The document changed after it was sent. Ask the sender for a new one.' using errcode = '55000'; end if;
  if length(v_name) not between 3 and 80 then raise exception 'Type your full legal name' using errcode = '22023'; end if;
  if coalesce(p ->> 'drawn_path', '') not like 'signatures/pdf-sign/%' then raise exception 'Draw your signature' using errcode = '22023'; end if;
  if length(coalesce(p ->> 'consent_text', '')) < 10 then raise exception 'Tick that you agree to sign electronically' using errcode = '22023'; end if;
  -- the text places of this signer, keyed by their number among this signer's places
  foreach v_box in array regexp_split_to_array(d.layout, ';') loop
    continue when split_part(v_box, ',', 7) <> s.place::text;
    if split_part(v_box, ',', 1) = 't' then
      v_text := btrim(regexp_replace(coalesce(p -> 'answers' ->> v_n::text, ''), '[[:cntrl:][:space:]]+', ' ', 'g'));
      if length(v_text) not between 1 and 200 then raise exception 'Fill in: %', coalesce(nullif(split_part(v_box, ',', 8), ''), 'every text field') using errcode = '22023'; end if;
      v_answers := v_answers || jsonb_build_object(v_n::text, v_text);
    end if;
    v_n := v_n + 1;
  end loop;
  update pdf_sign_signers set status = 'signed', signed_at = now(), signed_ip = left(p ->> 'ip', 80), signed_device = left(p ->> 'device', 300), typed_name = v_name,
    drawn_path = p ->> 'drawn_path', consent_text = left(p ->> 'consent_text', 500), document_sha256 = d.sha256, answers = v_answers where id = s.id;
  if not exists (select 1 from pdf_sign_signers where document_id = d.id and status <> 'signed') then
    update pdf_sign_documents set status = 'signed', completed_at = now() where id = d.id;
    perform app.pdf_jobs_enqueue(jsonb_build_array(jsonb_build_object('kind', 'pdf_sign_copy', 'ref', d.id)));
    return jsonb_build_object('signed', true, 'complete', true);
  end if;
  return jsonb_build_object('signed', true, 'complete', false);
end $$;

-- ================================================================ 5. the signed copy
create function public.server_pdf_sign_copy_facts(p_id uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('id', d.id, 'title', d.title, 'path', d.storage_path, 'sha256', d.sha256, 'layout', d.layout, 'pages', d.pages, 'completed_at', d.completed_at, 'done', d.signed_document_id is not null,
    'signers', (select jsonb_agg(jsonb_build_object('name', s.name, 'email', s.email, 'role_label', s.role_label, 'typed_name', s.typed_name, 'drawn_path', s.drawn_path, 'signed_at', s.signed_at, 'viewed_at', s.viewed_at,
      'ip', s.signed_ip, 'device', s.signed_device, 'sha256', s.document_sha256, 'answers', s.answers) order by s.place) from pdf_sign_signers s where s.document_id = d.id))
  from pdf_sign_documents d where d.id = p_id and d.status = 'signed'
$$;

create function public.server_pdf_sign_copy_attach(p_id uuid, p_path text, p_sha256 text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare d pdf_sign_documents; v_doc uuid; v_url text;
begin
  select * into d from pdf_sign_documents where id = p_id and status = 'signed' for update;
  if d.id is null then raise exception 'Not signed by everyone yet' using errcode = '55000'; end if;
  if d.signed_document_id is not null then return; end if;
  -- company_document: the one kind that staff who are not Admins never read (5060)
  insert into documents (kind, title, storage_bucket, storage_path, mime_type, sha256, uploaded_by)
  values ('company_document', d.title || ', signed', 'agreements', p_path, 'application/pdf', p_sha256, d.sender_user_id) returning id into v_doc;
  update pdf_sign_documents set signed_document_id = v_doc where id = d.id;
  perform app.ntf_emit('pdf_sign_completed', 'pdf_sign_document', d.id, 'done', jsonb_build_object('doc_title', d.title, 'sender_name', d.sender_label,
    'signed_on', to_char(d.completed_at at time zone 'America/Toronto', 'Mon FMDD, YYYY'), 'link_expiry', '7 days'));
  v_url := (app.settings()).notify_base_url || case d.portal when 'admin' then '/admin' when 'staff' then '/staff' else '/owner' end || '/send-to-sign/' || d.id;
  insert into notifications (user_id, code, title, body, url, entity, entity_id, dedupe_key)
  values (d.sender_user_id, 'pdf_sign_done', left('Signed by everyone: ' || d.title, 200), 'The signed copy with its certificate is ready.', v_url, 'pdf_sign_document', d.id, 'pdf_sign_done:' || d.id)
  on conflict (dedupe_key) do nothing;
end $$;

select pg_temp.patch_fn('app.pdf_job_already_done(pdf_jobs)', $a$    else false end$a$, $b$    when 'pdf_sign_copy' then exists (select 1 from pdf_sign_documents d where d.id = j.ref and d.signed_document_id is not null)
    else false end$b$);

-- ================================================================ 6. the emails: who gets them, the attached copy, its 7-day link
-- at the start of the function: which later change wrapped it last differs between the live database and a fresh one
select pg_temp.patch_fn('app.notification_recipients(app_events, notification_catalogue)', E'\nbegin\n', E'\nbegin\n' || $b$  if p_c.code = 'pdf_sign_request' then
    return query select 'partner'::text, null::uuid, p_event.payload ->> 'to_email', p_event.payload ->> 'to_name', null::uuid, null::uuid, true;
    return;
  end if;
  if p_c.code = 'pdf_sign_completed' then
    -- by address, each address once: the signers, then the sender
    return query select distinct on (lower(x.email)) 'partner'::text, null::uuid, x.email, x.name, null::uuid, null::uuid, true from (
      select s.email, s.name, s.place::integer as o from pdf_sign_signers s where s.document_id = p_event.entity_id
      union all select u.email::text, u.full_name, 99 from pdf_sign_documents d join users u on u.id = d.sender_user_id where d.id = p_event.entity_id and u.email is not null) x order by lower(x.email), x.o;
    return;
  end if;
$b$);
select pg_temp.patch_fn('app.outbox_attachments(uuid)', $a$  if o.id is null or o.entity is distinct from 'rental_agreement'$a$, $b$  if o.code = 'pdf_sign_completed' then
    return coalesce((select jsonb_build_array(jsonb_build_object('k', 'document', 'key', d.signed_document_id::text, 'filename', d.title || ', signed.pdf')) from pdf_sign_documents d where d.id = o.entity_id and d.signed_document_id is not null), '[]'::jsonb);
  end if;
  if o.id is null or o.entity is distinct from 'rental_agreement'$b$);
select pg_temp.patch_fn('app.outbox_file_refs(uuid)', $a$  if o.code = 'insurer_car_registration'$a$, $b$  if o.code = 'pdf_sign_completed' then
    return (select jsonb_build_object('supporting_document_url', jsonb_build_object('k', 'document', 'key', d.signed_document_id::text)) from pdf_sign_documents d where d.id = o.entity_id);
  end if;
  if o.code = 'insurer_car_registration'$b$);

-- CATALOGUE 7552 START (generated by supabase/seed/gen-catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('pdf_sign_request', 'partner', '{}'::text[], 'transactional', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', '{{reminder_line}}Document to sign: {{doc_title}}', 'Read the document and sign it with your own link.', 'When the sender presses Send, or Remind', 'REQ-1339 (7552): a PDF is sent for signature from Send to sign (Admin, staff, owner or partner). Each signer gets their own link; a reminder sends a new link and the earlier one stops working.', null, '/sign/document/{{token}}', '[{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"doc_title","type":"string"},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"link_until","type":"string"},{"name":"opening_hours","type":"string","global":true},{"name":"reminder_line","type":"string"},{"name":"reply_time","type":"string","global":true},{"name":"sender_name","type":"string"},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true},{"name":"token","type":"string"}]'::jsonb, 'templates/pdf_sign_request.html', 'templates/pdf_sign_request.txt'),
  ('pdf_sign_completed', 'partner', '{}'::text[], 'transactional', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', 'Signed by everyone: {{doc_title}}', 'Your signed copy is attached.', 'When the signed copy is ready, minutes after the last signature', 'REQ-1339 (7552): every signer of a PDF sent from Send to sign has signed. The signed copy with its certificate goes to the sender and to each signer, attached and as a 7-day link.', null, null, '[{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"doc_title","type":"string"},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"link_expiry","type":"string"},{"name":"opening_hours","type":"string","global":true},{"name":"reply_time","type":"string","global":true},{"name":"sender_name","type":"string"},{"name":"signed_on","type":"string"},{"name":"support_phone","type":"string","global":true},{"name":"supporting_document_url","type":"url"},{"name":"tiktok_url","type":"url","global":true}]'::jsonb, 'templates/pdf_sign_completed.html', 'templates/pdf_sign_completed.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 7552 END
update notification_catalogue set emitted_by = 'app.pdf_sign_send_link (7552)', push_topic = 'documents', always_send = true, hold_to_merge = false where code = 'pdf_sign_request';
update notification_catalogue set emitted_by = 'server_pdf_sign_copy_attach (7552)', push_topic = 'documents', always_send = true, hold_to_merge = false where code = 'pdf_sign_completed';
insert into notification_catalogue (code, audience, category, subject, preheader, link_path, has_email, priority, emitted_by, push_topic, pref_type)
values ('pdf_sign_done', 'partner', 'transactional', 'Signed by everyone: {{doc_title}}', 'The signed copy with its certificate is ready.', null, false, 2, 'server_pdf_sign_copy_attach (7552)', 'documents', 'receipts');
insert into notification_link_paths (key, path) values ('pdf_sign', '/sign/document/{{token}}') on conflict (key) do update set path = excluded.path;

-- ================================================================ 7. the staff door
select pg_temp.door_add($b$  if p_name like 'pdf_sign_%' and p_call in ('admin_read', 'va_read', 'field_read', 'admin_do', 'va_do', 'field_do') then
    -- 7552 (REQ-1339): an Admin's page reads all; staff only what they sent, once their onboarding is done
    if app.staff_is_member(p_user) and not app.staff_fully_onboarded(p_user) then raise exception 'Finish your onboarding first' using errcode = '42501'; end if;
    perform app.door_begin(p_user, p_aal);
    if p_call like 'admin%' then perform app.assert_admin(p_user);
    elsif not app.is_staff(p_user) then raise exception 'Staff only' using errcode = '42501'; end if;
    if p_call like '%_read' then
      if p_name not in ('pdf_sign_list', 'pdf_sign_one', 'pdf_sign_file') then raise exception 'Unknown read' using errcode = '22023'; end if;
      return app.pdf_sign_read(p_user, p_call = 'admin_read', p_name, coalesce(p, '{}'::jsonb) - '_va');
    end if;
    return app.pdf_sign_do(p_user, p_call = 'admin_do', case when p_call = 'admin_do' then 'admin' else 'staff' end, p_name, coalesce(p, '{}'::jsonb) - '_va');
  end if;
$b$);

do $$
declare f text;
begin
  foreach f in array array['app.pdf_sign_freeze()', 'app.pdf_sign_get(uuid, boolean, text)', 'app.pdf_sign_until(uuid)', 'app.pdf_sign_state(pdf_sign_documents)', 'app.pdf_sign_read(uuid, boolean, text, jsonb)', 'app.pdf_sign_plain(text)', 'app.pdf_sign_linky(text)', 'app.pdf_sign_words(text, text)', 'app.pdf_sign_room(uuid, uuid[])', 'app.pdf_sign_set_signers(uuid, jsonb)',
    'app.pdf_sign_send_link(uuid, boolean)', 'app.pdf_sign_do(uuid, boolean, text, text, jsonb)', 'app.pdf_sign_by_token(text, text)', 'app.pdf_sign_owner_may(uuid)', 'public.server_pdf_sign_read(uuid, text, jsonb)', 'public.server_pdf_sign_do(uuid, text, jsonb)',
    'public.server_pdf_sign_open(text, text)', 'public.server_pdf_sign_view(text, text, text)', 'public.server_pdf_sign_sign(text, jsonb)', 'public.server_pdf_sign_copy_facts(uuid)', 'public.server_pdf_sign_copy_attach(uuid, text, text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ================================================================ 8. a private link is never kept in a stored message
-- The copy of an email or a text shows staff what was said. A link that works for whoever holds it (sign, a signed copy, pay,
-- an invitation, a password, a confirmation) stays only in the email itself: before this, assistants with the cs, fleet or
-- finance function read /sign/ and /d/ links in messages.body and could sign as somebody else. Links behind a sign-in stay.
-- A private path counts only on our own site: an ordinary link elsewhere (ontario.ca/files/..) stays, and so does /files/..,
-- which asks for a sign-in. A key in the query counts on our site, and elsewhere only when it looks like a secret (16 or
-- more characters with a letter and a digit, so a video's ?t=1234567 stays).
-- p_ours: only links to our own site (text somebody else wrote, such as a reply that quotes our email).
create function app.redact_links(p_text text, p_ours boolean default false) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  c_rest constant text := '[A-Za-z0-9_.~%/?&=#+;:-]*';
  c_query constant text := '[A-Za-z0-9_.~%/-]*[?](?:[A-Za-z0-9_.~%/?&=#+;:-]*&(?:amp;)?)?(?:t|token|token_hash|key|sig|signature|access_token|refresh_token)=';
  -- our site: after https://, or a bare name such as carmacars.ca (never a folder inside another address)
  v_ours text;
  v_out text;
begin
  if p_text is null or position('/' in p_text) = 0 then return p_text; end if;
  v_ours := '(?<![A-Za-z0-9._-])(?:https?://)?(?:(?:[A-Za-z0-9-]+\.)*carmacars\.ca|' || replace(regexp_replace(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '^https?://|/.*$', '', 'g'), '.', '\.') || ')';
  v_out := regexp_replace(regexp_replace(p_text,
    v_ours || '/(?:sign/(?:agreement|document|driver|owner)|d|pay(?:/invoice)?|returned|partner-invite|partners/portal(?:/[A-Za-z0-9-]+)?|review|meet|careers/(?:book|interview|sales-yes)|call/i|gift-cards/card|api/[a-z-]+(?:/[a-z-]+)?)/[A-Za-z0-9_.~%-]{6,}' || c_rest,
    '(private link)', 'gi'),
    v_ours || '/' || c_query || '[A-Za-z0-9_.~%-]{6,}' || c_rest, '(private link)', 'gi');
  if not p_ours then
    v_out := regexp_replace(v_out,
      '(?:https?://[^/[:space:]]+|(?<![A-Za-z0-9/._-])(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})/' || c_query
        || '(?=[A-Za-z_.~%-]*[0-9])(?=[0-9_.~%-]*[A-Za-z])[A-Za-z0-9_.~%-]{16,}' || c_rest,
      '(private link)', 'gi');
  end if;
  return v_out;
end $$;

create function app.redact_links_trg() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if tg_table_name = 'messages' then new.body := app.redact_links(new.body);
  elsif tg_table_name = 'phone_activity' then new.body := app.redact_links(new.body, new.direction = 'in');
  elsif tg_table_name = 'phone_threads' then new.last_preview := app.redact_links(new.last_preview, new.last_direction is distinct from 'out');
  else new.body := app.redact_links(new.body, true); end if;
  return new;
end $$;
revoke all on function app.redact_links(text, boolean), app.redact_links_trg() from public, anon, authenticated;
grant execute on function app.redact_links(text, boolean), app.redact_links_trg() to service_role;

-- the texts queue needs the link until the text is sent, and compares a repeat for 10 minutes; after an hour it goes
select pg_temp.patch_fn('app.job_phone_housekeeping(timestamptz)', $a$  delete from phone_webhook_log where$a$, $b$  update phone_outbox set body = left(app.redact_links(body), 1600)
   where status not in ('queued', 'sending') and created_at < p_now - interval '1 hour' and created_at > p_now - interval '3 days' and body is distinct from app.redact_links(body);
  delete from phone_webhook_log where$b$);
select pg_temp.patch_fn('public.server_dispute_evidence_pre3192(uuid)', $a$left(po.body, 300)$a$, $b$left(app.redact_links(po.body), 300)$b$);

-- ================================================================ 9. tables that exist already, last
-- the private links already on file go (the copies only: every email and text itself was sent), then the triggers keep new ones out.
-- (the audit row of a changed email keeps the old text: the audit log is for Admins only)
update messages set body = app.redact_links(body) where related_table = 'notification_outbox' and body is distinct from app.redact_links(body);
update phone_activity set body = app.redact_links(body, direction = 'in') where kind = 'text' and body is distinct from app.redact_links(body, direction = 'in');
update phone_threads set last_preview = app.redact_links(last_preview, last_direction is distinct from 'out') where last_preview is distinct from app.redact_links(last_preview, last_direction is distinct from 'out');
update phone_outbox set body = app.redact_links(body) where status not in ('queued', 'sending') and created_at < now() - interval '1 hour' and body is distinct from app.redact_links(body);
update inbound_emails set body = app.redact_links(body, true) where body is distinct from app.redact_links(body, true);
create trigger inbound_emails_a_redact_links before insert or update of body on inbound_emails for each row when (new.body is not null) execute function app.redact_links_trg();
create trigger phone_threads_redact_links before insert or update of last_preview on phone_threads for each row when (new.last_preview is not null) execute function app.redact_links_trg();
create trigger phone_activity_redact_links before insert or update of body on phone_activity for each row when (new.kind = 'text' and new.body is not null) execute function app.redact_links_trg();
create trigger messages_redact_links before insert or update of body on messages for each row
  when (new.related_table = 'notification_outbox' and new.body is not null) execute function app.redact_links_trg();
-- an email sent while the first update ran
update messages set body = app.redact_links(body) where related_table = 'notification_outbox' and created_at > now() - interval '1 hour' and body is distinct from app.redact_links(body);

alter table program_settings
  add column pdf_sign_link_days integer not null default 14 check (pdf_sign_link_days between 1 and 90),
  add column pdf_sign_daily_limit integer not null default 20 check (pdf_sign_daily_limit between 1 and 200),
  add column pdf_sign_daily_emails integer not null default 40 check (pdf_sign_daily_emails between 1 and 500),
  add column pdf_sign_daily_recipients integer not null default 20 check (pdf_sign_daily_recipients between 1 and 500);
select set_config('app.settings_gen', gen_random_uuid()::text, true);
comment on column program_settings.pdf_sign_link_days is 'REQ-1339 (7552): days a signing link of Send to sign works; a reminder starts them again for the signer it goes to.';
comment on column program_settings.pdf_sign_daily_limit is 'REQ-1339 (7552): new Send to sign documents a day for a staff member, owner or partner (Admins have no limit).';
alter table pdf_jobs drop constraint pdf_jobs_kind_check;
alter table pdf_jobs add constraint pdf_jobs_kind_check check (kind in ('owner_signed_copy', 'sign_request_record', 'renter_signed_copy', 'amendment_signed_copy', 'partner_signed_copy', 'pdf_sign_copy'));
comment on column program_settings.pdf_sign_daily_emails is 'REQ-1339 (7552): emails to signers a day, reminders counted, for a staff member, owner or partner (Admins have no limit).';
comment on column program_settings.pdf_sign_daily_recipients is 'REQ-1339 (7552): different signer addresses a day for a staff member, owner or partner (Admins have no limit).';
