-- 5280 (r50 hotfix 2, REQ-157, Nov 28): e-sign partner rental agreements. SCHEMA_MARKER 5280.
--
-- The owner (Nov 28): "we need an e-sign section so that we can use our whole e-signature tool on rental agreements that are
-- provided to us from partners ... we should be able to add in their agreements and create an e-sign tool for it right
-- away by uploading their agreement, and it detects the fields to e-sign into. And if it doesn't detect it properly, we
-- should be able to adjust it."
--
-- Built on what exists, no second engine:
--   the file           a Company document of the new kind partner_rental_agreement (5060): the partner's PDF, filed in the
--                      private documents bucket, every version kept. Admins only, as every company document.
--   the fields         partner_agreements: one a company document, its partner (an owner of kind partner or program), what
--                      it applies to (all of that partner's cars, or chosen bookings), on or off, and the fields placed on
--                      the pages (signature, initials, date, name, text filled from the booking), each at a box in page
--                      fractions from the top left. The site detects them (the PDF's text layer in the Admin's browser;
--                      a scan: the vision model, purpose agreement_fields, never Gemini) and the Admin moves, adds,
--                      removes and relabels them.
--   a booking          booking_partner_agreements: when the rental agreement opens, each partner agreement due for the
--                      booking is copied beside it (agreements bucket, bookings/<booking>/partner-...pdf, a documents row the
--                      renter reads), with the fields as they were then. server_esign_signer lists it with the rental
--                      agreement, so the one signing session (code, reading, initials, consents, signature, IP address,
--                      place) covers both; app.record_signature marks it signed with the renter's record, and refuses when
--                      the session did not cover its SHA-256 (a page opened before it was added).
--   never without it   a partner agreement due for the booking whose copy could not be opened blocks the renter's
--                      signature (app.record_signature) with a clear message, and raises an Admin task
--                      (server_partner_open_failed); the signing page says so instead of the Sign button.
--   the signed copy    stamped by the server once the rental agreement is countersigned (the fields drawn on the partner's
--                      PDF, checked against its SHA-256, then the certificate of completion), filed once
--                      (server_attach_partner_signed). Its own pdf job (partner_signed_copy, 0077's retries and backoff,
--                      then an Admin task), so a failed stamp never breaks the rental agreement's signed copy.
--   emails             the renter's agreement to sign carries the partner PDF; the signed agreement email carries the signed
--                      copy and waits for it (up to two hours while the job retries; released as soon as it is filed).
--   who                Admins only write and read the partner agreements; the renter reads their own booking's rows and
--                      documents (renter_read). The door: admin_read partner_rental_agreement; admin_do partner_rental_save.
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
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5280: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the kind of company document
alter table company_documents drop constraint if exists company_documents_kind_check;
alter table company_documents add constraint company_documents_kind_check
  check (kind in ('shareholder_agreement', 'articles', 'franchise_agreement', 'insurance_policy', 'lease', 'partner_rental_agreement', 'other'));
alter function app.company_document_kinds() rename to company_document_kinds_pre5280;
create function app.company_document_kinds() returns table (key text, label text, sort_order integer)
language sql immutable set search_path = public, app, pg_temp as $$
  select * from app.company_document_kinds_pre5280() union all values ('partner_rental_agreement', 'Partner rental agreement', 55)
$$;
select pg_temp.copy_grants('app.company_document_kinds()'::regprocedure, 'app.company_document_kinds_pre5280()'::regprocedure);
select pg_temp.patch_fn('app.company_document_save(uuid, jsonb)'::regprocedure,
  'shareholder_agreement, articles, franchise_agreement, insurance_policy, lease or other',
  'shareholder_agreement, articles, franchise_agreement, insurance_policy, lease, partner_rental_agreement or other');

-- ================================================================ 2. tables
create table partner_agreements (
  id                   uuid primary key default gen_random_uuid(),
  company_document_id  uuid not null unique references company_documents (id) on delete cascade,
  version_id           uuid not null references company_document_versions (id),
  owner_id             uuid references owners (id),
  applies_to           text not null default 'all_cars' check (applies_to in ('all_cars', 'chosen_bookings')),
  active               boolean not null default false,
  fields               jsonb not null default '[]'::jsonb check (jsonb_typeof(fields) = 'array' and jsonb_array_length(fields) <= 200),
  pages                jsonb not null default '[]'::jsonb check (jsonb_typeof(pages) = 'array' and jsonb_array_length(pages) <= 60),
  detected_by          text not null default 'none' check (detected_by in ('text', 'vision', 'none')),
  created_by           uuid references users (id) on delete set null,
  updated_by           uuid references users (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  check (not active or owner_id is not null)
);
create index partner_agreements_version_idx on partner_agreements (version_id);
create index partner_agreements_owner_idx on partner_agreements (owner_id) where owner_id is not null;
create index partner_agreements_created_by_idx on partner_agreements (created_by) where created_by is not null;
create index partner_agreements_updated_by_idx on partner_agreements (updated_by) where updated_by is not null;
comment on table partner_agreements is 'REQ-157 (5280): a partner''s rental agreement (a company document of kind partner_rental_agreement) with its partner, what it applies to and the fields placed on its pages. Admins only.';

create table partner_agreement_bookings (
  agreement_id  uuid not null references partner_agreements (id) on delete cascade,
  booking_id    uuid not null references bookings (id) on delete cascade,
  added_by      uuid references users (id) on delete set null,
  added_at      timestamptz not null default now(),
  primary key (agreement_id, booking_id)
);
create index partner_agreement_bookings_booking_idx on partner_agreement_bookings (booking_id);
create index partner_agreement_bookings_added_by_idx on partner_agreement_bookings (added_by) where added_by is not null;
comment on table partner_agreement_bookings is 'REQ-157 (5280): the bookings an Admin chose for a partner agreement (beside, or instead of, all of the partner''s cars).';

create table booking_partner_agreements (
  id                    uuid primary key default gen_random_uuid(),
  booking_id            uuid not null references bookings (id) on delete cascade,
  rental_agreement_id   uuid not null references rental_agreements (id) on delete cascade,
  partner_agreement_id  uuid not null references partner_agreements (id),
  title                 text not null,
  fields                jsonb not null default '[]'::jsonb,
  pages                 jsonb not null default '[]'::jsonb,
  document_id           uuid not null references documents (id),
  document_sha256       text not null check (document_sha256 ~ '^[0-9a-f]{64}$'),
  status                text not null default 'open' check (status in ('open', 'signed', 'completed', 'superseded')),
  renter_signed_at      timestamptz,
  renter_record_id      uuid references signature_records (id),
  esign_session_id      uuid references esign_sessions (id),
  signed_document_id    uuid references documents (id),
  signed_sha256         text check (signed_sha256 is null or signed_sha256 ~ '^[0-9a-f]{64}$'),
  completed_at          timestamptz,
  superseded_at         timestamptz,
  created_by            uuid references users (id) on delete set null,
  created_at            timestamptz not null default now(),
  check (status not in ('signed', 'completed') or renter_signed_at is not null),
  check (status <> 'completed' or signed_document_id is not null),
  check (status <> 'superseded' or superseded_at is not null)
);
create unique index booking_partner_agreements_live on booking_partner_agreements (rental_agreement_id, partner_agreement_id) where status <> 'superseded';
create index booking_partner_agreements_booking_idx on booking_partner_agreements (booking_id);
create index booking_partner_agreements_partner_idx on booking_partner_agreements (partner_agreement_id);
create index booking_partner_agreements_document_idx on booking_partner_agreements (document_id);
create index booking_partner_agreements_signed_idx on booking_partner_agreements (signed_document_id) where signed_document_id is not null;
create index booking_partner_agreements_record_idx on booking_partner_agreements (renter_record_id) where renter_record_id is not null;
create index booking_partner_agreements_session_idx on booking_partner_agreements (esign_session_id) where esign_session_id is not null;
create index booking_partner_agreements_created_by_idx on booking_partner_agreements (created_by) where created_by is not null;
comment on table booking_partner_agreements is 'REQ-157 (5280): a partner agreement on one booking: the partner''s PDF copied beside the rental agreement, the fields as placed then, signed with the rental agreement''s signing session, and its signed copy.';

create trigger partner_agreements_updated before update on partner_agreements for each row execute function app.set_updated_at();
create trigger audit_partner_agreements after insert or update or delete on partner_agreements for each row execute function app.audit_row();
create trigger audit_partner_agreement_bookings after insert or update or delete on partner_agreement_bookings for each row execute function app.audit_row();
create trigger audit_booking_partner_agreements after insert or update or delete on booking_partner_agreements for each row execute function app.audit_row();

alter table partner_agreements enable row level security;
alter table partner_agreement_bookings enable row level security;
alter table booking_partner_agreements enable row level security;
create policy admin_all on partner_agreements for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy admin_all on partner_agreement_bookings for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy admin_all on booking_partner_agreements for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy renter_read on booking_partner_agreements for select to authenticated using (app.is_my_booking(booking_id));
revoke all on partner_agreements, partner_agreement_bookings, booking_partner_agreements from public, anon, authenticated;
grant select on partner_agreements, partner_agreement_bookings, booking_partner_agreements to authenticated;
grant all on partner_agreements, partner_agreement_bookings, booking_partner_agreements to service_role;

-- ================================================================ 3. the fields
-- Each field: {id, kind, page, x, y, w, h, label, source?, value?}. kind: signature, initials, date (the day the renter
-- signs), name (the renter's legal name), text (filled from the booking: source). The box is in fractions of the page from
-- its top left. Returns the cleaned list, or raises with the first problem.
create function app.partner_rental_fields_clean(p_fields jsonb, p_pages integer) returns jsonb
language plpgsql immutable set search_path = public, app, pg_temp as $$
declare
  f jsonb;
  v_out jsonb := '[]'::jsonb;
  n integer := 0;
  v_kind text; v_src text; v_page integer; x numeric; y numeric; w numeric; h numeric;
  v_ids text[] := '{}';
begin
  if jsonb_typeof(coalesce(p_fields, '[]'::jsonb)) <> 'array' then raise exception 'The fields are a list' using errcode = '22023'; end if;
  if jsonb_array_length(coalesce(p_fields, '[]'::jsonb)) > 200 then raise exception 'At most 200 fields on an agreement' using errcode = '22023'; end if;
  for f in select * from jsonb_array_elements(coalesce(p_fields, '[]'::jsonb)) loop
    n := n + 1;
    v_kind := f ->> 'kind';
    if v_kind is null or v_kind not in ('signature', 'initials', 'date', 'name', 'text') then
      raise exception 'Field %: the kind is signature, initials, date, name or text', n using errcode = '22023';
    end if;
    begin
      v_page := (f ->> 'page')::integer; x := (f ->> 'x')::numeric; y := (f ->> 'y')::numeric; w := (f ->> 'w')::numeric; h := (f ->> 'h')::numeric;
    exception when others then raise exception 'Field %: its page and box are numbers', n using errcode = '22023';
    end;
    if v_page is null or v_page < 1 or (p_pages > 0 and v_page > p_pages) then raise exception 'Field %: the page is not in the document', n using errcode = '22023'; end if;
    if x is null or y is null or w is null or h is null or x < 0 or y < 0 or w < 0.005 or h < 0.005 or x + w > 1.001 or y + h > 1.001 then
      raise exception 'Field %: the box is outside the page', n using errcode = '22023';
    end if;
    v_src := case when v_kind = 'text' then coalesce(nullif(f ->> 'source', ''), 'fixed') end;
    if v_src is not null and v_src not in ('booking_number', 'renter_email', 'renter_phone', 'renter_address', 'licence_number', 'car', 'plate', 'pickup', 'return', 'fixed') then
      raise exception 'Field %: fill it from the booking number, the renter''s email, phone, address or licence, the car, the plate, the pickup or return, or fixed text', n using errcode = '22023';
    end if;
    if char_length(coalesce(f ->> 'label', '')) > 80 or char_length(coalesce(f ->> 'value', '')) > 200 then
      raise exception 'Field %: keep the label under 80 and the text under 200 characters', n using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id', left(coalesce(nullif(f ->> 'id', ''), 'f' || n), 40), 'kind', v_kind, 'page', v_page,
      'x', round(x, 5), 'y', round(y, 5), 'w', round(w, 5), 'h', round(h, 5),
      'label', nullif(btrim(coalesce(f ->> 'label', '')), ''), 'source', v_src,
      'value', case when v_src = 'fixed' then nullif(btrim(coalesce(f ->> 'value', '')), '') end)));
    if (v_out -> -1 ->> 'id') = any (v_ids) then raise exception 'Field %: two fields share the id %', n, v_out -> -1 ->> 'id' using errcode = '22023'; end if;
    v_ids := v_ids || (v_out -> -1 ->> 'id');
  end loop;
  return v_out;
end $$;

-- the title the signing session lists for a partner agreement (the certificate prints it)
create function app.partner_rental_doc_title(p_title text) returns text
language sql immutable set search_path = public, app, pg_temp as $$ select left('Partner rental agreement: ' || coalesce(p_title, ''), 160) $$;

-- the partner agreements a booking signs: on, and either one of the partner's cars (all_cars) or chosen for the booking
create function app.partner_rental_due(p_booking uuid) returns setof partner_agreements
language sql stable security definer set search_path = public, app, pg_temp as $$
  select pa.* from partner_agreements pa
    join company_document_versions v on v.id = pa.version_id and v.path is not null and v.sha256 is not null
    join company_documents d on d.id = pa.company_document_id and d.archived_at is null
   where pa.active
     and ((pa.applies_to = 'all_cars' and pa.owner_id = (select x.owner_id from bookings b join vehicles x on x.id = b.vehicle_id where b.id = p_booking))
          or exists (select 1 from partner_agreement_bookings k where k.agreement_id = pa.id and k.booking_id = p_booking))
   order by pa.created_at, pa.id
$$;

-- ================================================================ 4. a booking's partner agreements
create function app.partner_rental_auth(p_booking uuid, p_by uuid) returns void
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_by is null or not (coalesce(app.is_booking_renter(p_booking, p_by), false) or app.user_is_staff(p_by)) then
    raise exception 'Only the renter of this booking, or staff, opens its agreements' using errcode = '42501';
  end if;
end $$;

-- What the server copies when the rental agreement opens: each partner agreement due (its file in the documents bucket and
-- its SHA-256), and, first, the open rows of agreements no longer due are set aside (an Admin turned one off).
create function public.server_partner_agreements_due(p_booking uuid, p_by uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a rental_agreements;
begin
  perform app.partner_rental_auth(p_booking, p_by);
  select * into a from rental_agreements where booking_id = p_booking and status in ('open', 'signed', 'completed') order by opened_at desc limit 1;
  if a.id is null or a.status <> 'open' then return '[]'::jsonb; end if;
  update booking_partner_agreements c set status = 'superseded', superseded_at = now()
   where c.rental_agreement_id = a.id and c.status = 'open' and c.partner_agreement_id not in (select x.id from app.partner_rental_due(p_booking) x);
  return coalesce((select jsonb_agg(jsonb_build_object('id', pa.id, 'title', d.title, 'bucket', v.bucket, 'path', v.path, 'sha256', v.sha256,
            'live', (select jsonb_build_object('status', c.status, 'sha256', c.document_sha256, 'same_fields', c.fields = pa.fields and c.pages = pa.pages)
                       from booking_partner_agreements c where c.rental_agreement_id = a.id and c.partner_agreement_id = pa.id and c.status <> 'superseded')))
     from app.partner_rental_due(p_booking) pa join company_document_versions v on v.id = pa.version_id join company_documents d on d.id = pa.company_document_id), '[]'::jsonb);
end $$;

-- The partner agreement copied for the open rental agreement (the server stored the file). The same file and fields return
-- the same row; a changed one replaces it while unsigned.
create function public.server_open_partner_agreement(p_booking uuid, p_by uuid, p_agreement uuid, p_storage_path text, p_sha256 text) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a rental_agreements;
  b bookings;
  pa partner_agreements;
  v company_document_versions;
  c booking_partner_agreements;
  v_sha text := lower(btrim(coalesce(p_sha256, '')));
  v_title text;
  v_doc uuid;
  v_id uuid;
begin
  perform app.partner_rental_auth(p_booking, p_by);
  select * into pa from app.partner_rental_due(p_booking) x where x.id = p_agreement;
  if pa.id is null then raise exception 'That partner agreement is not for this booking' using errcode = '23514'; end if;
  select * into v from company_document_versions where id = pa.version_id;
  if v_sha is distinct from v.sha256 then raise exception 'The partner agreement''s file changed: open it again' using errcode = '40001'; end if;
  if nullif(btrim(coalesce(p_storage_path, '')), '') is null or p_storage_path !~ ('^bookings/' || p_booking || '/partner-[0-9a-f-]+\.pdf$') then
    raise exception 'The partner agreement needs its file' using errcode = '22023';
  end if;
  select * into b from bookings where id = p_booking;
  select * into a from rental_agreements where booking_id = p_booking and status in ('open', 'signed', 'completed') order by opened_at desc limit 1 for update;
  if a.id is null then raise exception 'Booking % has no rental agreement open', b.booking_number using errcode = '23514'; end if;
  select * into c from booking_partner_agreements where rental_agreement_id = a.id and partner_agreement_id = pa.id and status <> 'superseded' for update;
  if c.id is not null and (c.status <> 'open' or (c.document_sha256 = v_sha and c.fields = pa.fields and c.pages = pa.pages)) then return c.id; end if;
  if a.status <> 'open' then return null; end if;   -- signed before it applied: nothing to add afterwards
  select title into v_title from company_documents where id = pa.company_document_id;
  if c.id is not null then
    update booking_partner_agreements set status = 'superseded', superseded_at = now() where id = c.id;
    if c.document_sha256 = v_sha then v_doc := c.document_id; end if;   -- only the fields moved: the same file
  end if;
  if v_doc is null then
    insert into documents (kind, title, storage_bucket, storage_path, mime_type, sha256, retention, uploaded_by, renter_id, booking_id)
    values ('rental_agreement', left(format('%s, booking %s', v_title, b.booking_number), 200), 'agreements', p_storage_path, 'application/pdf', v_sha,
            'records_7y', p_by, b.renter_id, p_booking)
    returning id into v_doc;
  end if;
  insert into booking_partner_agreements (booking_id, rental_agreement_id, partner_agreement_id, title, fields, pages, document_id, document_sha256, created_by)
  values (p_booking, a.id, pa.id, v_title, pa.fields, pa.pages, v_doc, v_sha, p_by)
  returning id into v_id;
  return v_id;
end $$;

-- The partner agreements of the booking's live rental agreement (open, signed or completed), with their files and the
-- renter's signature record.
create function public.server_booking_partner_agreements(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'status', c.status, 'title', c.title, 'fields', c.fields, 'pages', c.pages,
           'document_id', c.document_id, 'document_sha256', c.document_sha256, 'signed_document_id', c.signed_document_id,
           'renter_signed_at', c.renter_signed_at, 'esign_session_id', c.esign_session_id, 'agreement_number', a.agreement_number, 'agreement_status', a.status,
           'partner', (select coalesce(nullif(btrim(o.corporation_name), ''), o.legal_name) from partner_agreements pa join owners o on o.id = pa.owner_id where pa.id = c.partner_agreement_id),
           'document', (select jsonb_build_object('bucket', d.storage_bucket, 'path', d.storage_path) from documents d where d.id = c.document_id),
           'renter_record', (select jsonb_build_object('signer_name', s.signer_name, 'method', s.method, 'signed_at', s.signed_at, 'ip_address', host(s.ip_address),
                                                       'user_agent', s.user_agent, 'provider_signature', s.provider_signature, 'typed_name', s.typed_name)
                               from signature_records s where s.id = c.renter_record_id)) order by c.created_at), '[]'::jsonb)
    from booking_partner_agreements c join rental_agreements a on a.id = c.rental_agreement_id
   where c.booking_id = p_booking and c.status <> 'superseded'
     and a.id = (select x.id from rental_agreements x where x.booking_id = p_booking and x.status in ('open', 'signed', 'completed') order by x.opened_at desc limit 1)
$$;

-- The signed copy (stamped by the server once the rental agreement is countersigned). Filed once.
create function public.server_attach_partner_signed(p_row uuid, p_storage_path text, p_sha256 text) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  c booking_partner_agreements;
  b bookings;
  v_doc uuid;
begin
  select * into c from booking_partner_agreements where id = p_row for update;
  if c.id is null then raise exception 'That partner agreement is not there' using errcode = 'P0002'; end if;
  if c.status = 'completed' then return c.signed_document_id; end if;
  if c.status <> 'signed' then raise exception 'The partner agreement is filed signed once the renter has signed it' using errcode = '23514'; end if;
  if not exists (select 1 from rental_agreements a where a.id = c.rental_agreement_id and a.status = 'completed') then
    raise exception 'The partner agreement is filed signed once the rental agreement is countersigned' using errcode = '23514';
  end if;
  if coalesce(p_storage_path, '') !~ ('^bookings/' || c.booking_id || '/partner-[0-9a-z-]+-signed\.pdf$') or lower(btrim(coalesce(p_sha256, ''))) !~ '^[0-9a-f]{64}$' then
    raise exception 'The signed copy needs its file and its SHA-256' using errcode = '22023';
  end if;
  select * into b from bookings where id = c.booking_id;
  insert into documents (kind, title, storage_bucket, storage_path, mime_type, sha256, retention, renter_id, booking_id)
  values ('rental_agreement', left(format('%s, booking %s, signed', c.title, b.booking_number), 200), 'agreements', p_storage_path, 'application/pdf',
          lower(btrim(p_sha256)), 'records_7y', b.renter_id, b.id)
  returning id into v_doc;
  update booking_partner_agreements set status = 'completed', completed_at = now(), signed_document_id = v_doc, signed_sha256 = lower(btrim(p_sha256)) where id = c.id;
  -- the signed agreement email waited for it (outbox_wait_partner): it goes now when nothing else is still being stamped
  if not exists (select 1 from booking_partner_agreements x where x.rental_agreement_id = c.rental_agreement_id and x.status = 'signed') then
    update notification_outbox set send_after = now()
     where code = 'renter_agreement_signed' and entity = 'rental_agreement' and entity_id = c.rental_agreement_id and status = 'queued' and send_after > now();
  end if;
  return v_doc;
end $$;

-- the signed copy's own job (0077's queue: retries with backoff, then an Admin task)
alter table pdf_jobs drop constraint if exists pdf_jobs_kind_check;
alter table pdf_jobs add constraint pdf_jobs_kind_check
  check (kind in ('owner_signed_copy', 'sign_request_record', 'renter_signed_copy', 'amendment_signed_copy', 'partner_signed_copy'));

-- The partner agreements due for the booking's open rental agreement that have no copy beside it (their opening failed).
create function public.server_partner_missing(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(d.title order by pa.created_at), '[]'::jsonb)
    from app.partner_rental_due(p_booking) pa join company_documents d on d.id = pa.company_document_id
   where exists (select 1 from rental_agreements a where a.id = (select x.id from rental_agreements x where x.booking_id = p_booking and x.status in ('open', 'signed', 'completed') order by x.opened_at desc limit 1) and a.status = 'open')
     and not exists (select 1 from booking_partner_agreements c join rental_agreements a on a.id = c.rental_agreement_id
                      where c.partner_agreement_id = pa.id and c.booking_id = p_booking and c.status <> 'superseded' and a.status = 'open')
$$;

-- The server could not copy a partner agreement for a booking: an Admin task (one a booking), never a silent skip.
create function public.server_partner_open_failed(p_booking uuid, p_error text) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null then return null; end if;
  return app.raise_task(p_type => 'partner_agreement_failed', p_queue => 'admin', p_priority => 'high',
    p_title => format('Booking %s: the partner rental agreement could not be prepared', b.booking_number),
    p_detail => format('The renter cannot sign until it is: check the partner agreement in Admin > Company documents (its PDF and fields), then ask the renter to reload the signing page. Last error: %s', left(coalesce(p_error, 'unknown'), 500)),
    p_booking => b.id, p_related_table => 'bookings', p_related_id => b.id, p_dedupe => 'partner_agreement_failed:' || b.id);
end $$;

-- ================================================================ 5. one signing session for both
-- The renter's signing lists each open partner agreement with the rental agreement (and Blind Spot's): the session's
-- documents, the reading step and the certificate cover it.
alter function public.server_esign_signer(uuid, uuid, uuid) rename to server_esign_signer_pre5280;
alter function public.server_esign_signer_pre5280(uuid, uuid, uuid) set schema app;
create function public.server_esign_signer(p_booking uuid, p_user uuid, p_signer uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.server_esign_signer_pre5280(p_booking, p_user, p_signer);
begin
  if v is null or v ->> 'role' is distinct from 'renter' then return v; end if;
  return jsonb_set(v, '{documents}', coalesce(v -> 'documents', '[]'::jsonb) || coalesce((
    select jsonb_agg(jsonb_build_object('title', app.partner_rental_doc_title(c.title), 'sha256', c.document_sha256) order by c.created_at)
      from rental_agreement_signers g join booking_partner_agreements c on c.rental_agreement_id = g.agreement_id and c.status = 'open'
     where g.id = (v ->> 'signer_id')::uuid), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('public.server_esign_signer(uuid, uuid, uuid)'::regprocedure, 'app.server_esign_signer_pre5280(uuid, uuid, uuid)'::regprocedure);

-- The renter's signature (remote, in person, the app: every path records it here) signs each open partner agreement of the
-- rental agreement too, when the signing session that made it covered that agreement's SHA-256; otherwise nothing is
-- signed (the page was opened before the partner agreement was added: reload and sign again).
alter function app.record_signature(uuid, uuid, text, text, inet, text, text, text, jsonb) rename to record_signature_pre5280;
create function app.record_signature(p_request uuid, p_signer uuid, p_typed_name text, p_drawn_signature text,
                                     p_ip inet, p_user_agent text, p_consent_text text,
                                     p_document_sha256 text default null, p_consents jsonb default null)
returns uuid language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_rec uuid;
  g rental_agreement_signers;
  s esign_sessions;
  c booking_partner_agreements;
begin
  select * into g from rental_agreement_signers where id = p_signer;
  -- a partner agreement due for the booking without its copy: nothing is signed (the opening failed; an Admin was told).
  -- Checked before the signature is recorded, while the rental agreement is still open.
  if g.signer_role = 'renter' and jsonb_array_length(public.server_partner_missing((select a.booking_id from rental_agreements a where a.id = g.agreement_id))) > 0 then
    raise exception 'The partner rental agreement of this car is not ready to sign yet, so nothing was signed. Reload the page in a minute; CarmaCars has been told'
      using errcode = '40001';
  end if;
  v_rec := app.record_signature_pre5280(p_request, p_signer, p_typed_name, p_drawn_signature, p_ip, p_user_agent, p_consent_text, p_document_sha256, p_consents);
  if g.id is null or g.signer_role <> 'renter' then return v_rec; end if;
  select * into s from esign_sessions where context = 'rental_agreement' and signer_ref = p_signer and signature_record_id = v_rec order by signed_at desc nulls last limit 1;
  for c in select * from booking_partner_agreements where rental_agreement_id = g.agreement_id and status = 'open' order by created_at for update loop
    if s.id is null and coalesce((app.settings()).esign_strict, true) then
      raise exception 'Sign with the signing steps: the partner agreement is signed in the same session' using errcode = '23514';
    end if;
    if s.id is not null and not exists (select 1 from jsonb_array_elements(s.documents) d where lower(d ->> 'sha256') = c.document_sha256) then
      raise exception 'The partner rental agreement "%" was added since this page was opened. Reload the page and sign again', c.title using errcode = '40001';
    end if;
    update booking_partner_agreements set status = 'signed', renter_signed_at = now(), renter_record_id = v_rec, esign_session_id = s.id where id = c.id;
  end loop;
  return v_rec;
end $$;
select pg_temp.copy_grants('app.record_signature(uuid, uuid, text, text, inet, text, text, text, jsonb)'::regprocedure,
  'app.record_signature_pre5280(uuid, uuid, text, text, inet, text, text, text, jsonb)'::regprocedure);

-- The hand-over screen: the partner agreements beside the second agreement.
alter function app.in_person_signing(uuid, uuid) rename to in_person_signing_pre5280;
create function app.in_person_signing(p_by uuid, p_booking uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.in_person_signing_pre5280(p_by, p_booking);
begin
  return v || jsonb_build_object('partners', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'status', c.status, 'document_id', c.document_id,
      'document_sha256', c.document_sha256) order by c.created_at)
    from booking_partner_agreements c where c.rental_agreement_id = (v -> 'agreement' ->> 'id')::uuid and c.status <> 'superseded'), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('app.in_person_signing(uuid, uuid)'::regprocedure, 'app.in_person_signing_pre5280(uuid, uuid)'::regprocedure);

-- ================================================================ 6. the emails carry the partner agreement
alter function app.outbox_attachments(uuid) rename to outbox_attachments_pre5280;
create function app.outbox_attachments(p_outbox uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  o notification_outbox;
begin
  select * into o from notification_outbox where id = p_outbox;
  if o.id is null or o.entity is distinct from 'rental_agreement' or o.code not in ('renter_agreement_ready', 'renter_agreement_signed') then
    return app.outbox_attachments_pre5280(p_outbox);
  end if;
  return coalesce(app.outbox_attachments_pre5280(p_outbox), '[]'::jsonb) || coalesce((
    select jsonb_agg(jsonb_build_object('k', 'document', 'key', d.id::text, 'filename', d.title || '.pdf') order by c.created_at)
      from booking_partner_agreements c
      join documents d on d.id = case when o.code = 'renter_agreement_signed' then c.signed_document_id else c.document_id end
     where c.rental_agreement_id = o.entity_id
       and c.status = case when o.code = 'renter_agreement_signed' then 'completed' else 'open' end), '[]'::jsonb);
end $$;
select pg_temp.copy_grants('app.outbox_attachments(uuid)'::regprocedure, 'app.outbox_attachments_pre5280(uuid)'::regprocedure);

-- ... and the signed agreement email waits a few minutes for the signed copy (rendered right after the countersignature)
create function app.outbox_wait_partner() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.code = 'renter_agreement_signed' and new.entity = 'rental_agreement'
     and exists (select 1 from booking_partner_agreements c where c.rental_agreement_id = new.entity_id and c.status = 'signed') then
    new.send_after := greatest(coalesce(new.send_after, now()), now() + interval '2 hours');
  end if;
  return new;
end $$;
create trigger outbox_wait_partner before insert on notification_outbox for each row execute function app.outbox_wait_partner();

-- ================================================================ 7. the vision model: a scanned agreement's fields
alter function app.ai_purposes() rename to ai_purposes_pre5280;
create function app.ai_purposes() returns text[] language sql immutable set search_path = public, app, pg_temp as $$ select app.ai_purposes_pre5280() || array['agreement_fields'] $$;
alter function app.ai_kind(text) rename to ai_kind_pre5280;
create function app.ai_kind(p_purpose text) returns text language sql immutable set search_path = public, app, pg_temp as $$
  select case when p_purpose = 'agreement_fields' then 'vision' else app.ai_kind_pre5280(p_purpose) end $$;
-- a partner's contract is private: never sent to Gemini's free tier
alter function app.ai_private(text) rename to ai_private_pre5280;
create function app.ai_private(p_purpose text) returns boolean language sql immutable set search_path = public, app, pg_temp as $$
  select p_purpose = 'agreement_fields' or app.ai_private_pre5280(p_purpose) $$;
alter function app.ai_tier(text) rename to ai_tier_pre5280;
create function app.ai_tier(p_purpose text) returns text language sql immutable set search_path = public, app, pg_temp as $$
  select case when p_purpose = 'agreement_fields' then 'live' else app.ai_tier_pre5280(p_purpose) end $$;
alter function app.ai_feature_label(text) rename to ai_feature_label_pre5280;
create function app.ai_feature_label(p_purpose text) returns text language sql immutable set search_path = public, app, pg_temp as $$
  select case when p_purpose = 'agreement_fields' then 'Partner agreement fields (scans)' else app.ai_feature_label_pre5280(p_purpose) end $$;
-- the plain functions keep the grants they had (a caller runs them with its own rights)
select pg_temp.copy_grants('app.ai_purposes()'::regprocedure, 'app.ai_purposes_pre5280()'::regprocedure);
select pg_temp.copy_grants('app.ai_kind(text)'::regprocedure, 'app.ai_kind_pre5280(text)'::regprocedure);
select pg_temp.copy_grants('app.ai_private(text)'::regprocedure, 'app.ai_private_pre5280(text)'::regprocedure);
select pg_temp.copy_grants('app.ai_tier(text)'::regprocedure, 'app.ai_tier_pre5280(text)'::regprocedure);
select pg_temp.copy_grants('app.ai_feature_label(text)'::regprocedure, 'app.ai_feature_label_pre5280(text)'::regprocedure);

alter function app.ai_vision_gate(uuid, text) rename to ai_vision_gate_pre5280;
create function app.ai_vision_gate(p_by uuid, p_purpose text) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b jsonb;
  a jsonb;
begin
  if p_purpose is distinct from 'agreement_fields' then return app.ai_vision_gate_pre5280(p_by, p_purpose); end if;
  if not coalesce(app.user_is_admin(p_by), false) then raise exception 'Only an Admin sets up partner agreements' using errcode = '42501'; end if;
  b := app.ai_vision_budget();
  if not coalesce((b ->> 'enabled')::boolean, false) then
    return b || jsonb_build_object('allowed', false, 'reason', 'Reading with the vision model is off in Program settings: place the fields by hand');
  end if;
  if (b ->> 'used')::bigint >= (b ->> 'limit')::bigint or (b ->> 'all_used')::bigint >= (b ->> 'all_limit')::bigint then
    return b || jsonb_build_object('allowed', false, 'reason', 'Today''s allowance for the vision model is used up: place the fields by hand');
  end if;
  a := app.ai_allow(p_purpose, 600);
  if not (a ->> 'ok')::boolean then return b || jsonb_build_object('allowed', false, 'reason', a ->> 'message'); end if;
  return b || jsonb_build_object('allowed', true);
end $$;
select pg_temp.copy_grants('app.ai_vision_gate(uuid, text)'::regprocedure, 'app.ai_vision_gate_pre5280(uuid, text)'::regprocedure);

alter function app.ai_call_record(uuid, jsonb) rename to ai_call_record_pre5280;
create function app.ai_call_record(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid;
begin
  if p ->> 'purpose' is distinct from 'agreement_fields' then return app.ai_call_record_pre5280(p_by, p); end if;
  if not coalesce(app.user_is_admin(p_by), false) then raise exception 'Not permitted' using errcode = '42501'; end if;
  insert into provider_calls (provider, purpose, ok, error, duration_ms, cost_microusd, units, unit)
  values (left(coalesce(p ->> 'model', 'workers-ai'), 120), 'agreement_fields', coalesce((p ->> 'ok')::boolean, false),
          left(p ->> 'error', 500), greatest(coalesce((p ->> 'duration_ms')::integer, 0), 0), 0, greatest(coalesce((p ->> 'neurons')::integer, 0), 0), 'neurons')
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'budget', app.ai_vision_budget());
end $$;
select pg_temp.copy_grants('app.ai_call_record(uuid, jsonb)'::regprocedure, 'app.ai_call_record_pre5280(uuid, jsonb)'::regprocedure);

alter function app.ai_vision_budget(timestamptz) rename to ai_vision_budget_pre5280;
create function app.ai_vision_budget(p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.ai_vision_budget_pre5280(p_now) || jsonb_build_object('used',
    (select coalesce(sum(c.units), 0) from provider_calls c
      where c.unit = 'neurons' and c.purpose in ('toll_read', 'plate_detect', 'receipt_read', 'agreement_fields')
        and c.created_at >= app.local_midnight(app.local_date(p_now)) and c.created_at < app.local_midnight(app.local_date(p_now) + 1)))
$$;
select pg_temp.copy_grants('app.ai_vision_budget(timestamptz)'::regprocedure, 'app.ai_vision_budget_pre5280(timestamptz)'::regprocedure);

-- ================================================================ 8. Admin: read and save
create function app.partner_rental_json(p_user uuid, p_document uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  d company_documents;
  cur company_document_versions;
  pa partner_agreements;
begin
  perform app.assert_admin(p_user);
  select * into d from company_documents where id = p_document;
  if d.id is null or d.kind <> 'partner_rental_agreement' then raise exception 'No such partner agreement' using errcode = 'P0002'; end if;
  select * into cur from company_document_versions where document_id = d.id and version = d.current_version;
  select * into pa from partner_agreements where company_document_id = d.id;
  return jsonb_build_object('document_id', d.id, 'title', d.title, 'version_id', cur.id, 'version', cur.version, 'has_file', cur.path is not null,
    'agreement', case when pa.id is null then null else jsonb_build_object('id', pa.id, 'owner_id', pa.owner_id, 'applies_to', pa.applies_to, 'active', pa.active,
        'fields', pa.fields, 'pages', pa.pages, 'detected_by', pa.detected_by, 'version_id', pa.version_id, 'stale', pa.version_id is distinct from cur.id,
        'bookings', (select coalesce(jsonb_agg(b.booking_number order by b.booking_number), '[]'::jsonb) from partner_agreement_bookings k join bookings b on b.id = k.booking_id where k.agreement_id = pa.id),
        'counts', (select jsonb_build_object('open', count(*) filter (where c.status = 'open'), 'signed', count(*) filter (where c.status in ('signed', 'completed')))
                     from booking_partner_agreements c where c.partner_agreement_id = pa.id)) end,
    'partners', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', coalesce(nullif(btrim(o.corporation_name), ''), o.legal_name), 'kind', o.kind,
                    'cars', (select count(*) from vehicles v where v.owner_id = o.id)) order by o.kind desc, coalesce(nullif(btrim(o.corporation_name), ''), o.legal_name)), '[]'::jsonb)
                   from owners o where o.kind in ('partner', 'program') and o.status <> 'exited'));
end $$;

-- p: document, owner, applies_to, active, fields, pages, detected_by, bookings (booking numbers, for chosen_bookings).
-- The agreement always uses the document's current version: a new version saved here moves it there.
create function app.partner_rental_save(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  d company_documents;
  cur company_document_versions;
  pa partner_agreements;
  v_pages jsonb := coalesce(p -> 'pages', '[]'::jsonb);
  v_fields jsonb;
  v_owner uuid := nullif(p ->> 'owner', '')::uuid;
  v_applies text := coalesce(nullif(p ->> 'applies_to', ''), 'all_cars');
  v_active boolean := coalesce((p ->> 'active')::boolean, false);
  v_numbers text[];
  v_missing text[];
begin
  perform app.assert_admin(p_user);
  select * into d from company_documents where id = (p ->> 'document')::uuid for update;
  if d.id is null or d.kind <> 'partner_rental_agreement' then raise exception 'No such partner agreement' using errcode = 'P0002'; end if;
  select * into cur from company_document_versions where document_id = d.id and version = d.current_version;
  if cur.path is null or cur.sha256 is null or cur.file_kind <> 'pdf' then raise exception 'Upload the partner''s PDF first' using errcode = '23514'; end if;
  if jsonb_typeof(v_pages) <> 'array' or jsonb_array_length(v_pages) not between 1 and 60
     or exists (select 1 from jsonb_array_elements(v_pages) g where jsonb_typeof(g -> 'w') <> 'number' or jsonb_typeof(g -> 'h') <> 'number' or (g ->> 'w')::numeric <= 0 or (g ->> 'h')::numeric <= 0) then
    raise exception 'The page sizes of the PDF are missing: open it again' using errcode = '22023';
  end if;
  v_fields := app.partner_rental_fields_clean(p -> 'fields', jsonb_array_length(v_pages));
  if v_applies not in ('all_cars', 'chosen_bookings') then raise exception 'It applies to the partner''s cars or to chosen bookings' using errcode = '22023'; end if;
  if v_owner is not null and not exists (select 1 from owners o where o.id = v_owner and o.kind in ('partner', 'program')) then
    raise exception 'Choose the partner the agreement belongs to' using errcode = '22023';
  end if;
  if v_active and v_owner is null then raise exception 'Choose the partner before turning it on' using errcode = '23514'; end if;
  if v_active and not exists (select 1 from jsonb_array_elements(v_fields) f where f ->> 'kind' = 'signature') then
    raise exception 'Place at least one signature field before turning it on' using errcode = '23514';
  end if;
  if (p -> 'bookings') is not null and jsonb_typeof(p -> 'bookings') = 'array' then
    select coalesce(array_agg(distinct upper(btrim(x))), '{}') into v_numbers from jsonb_array_elements_text(p -> 'bookings') x where btrim(x) <> '';
    if array_length(v_numbers, 1) > 200 then raise exception 'At most 200 chosen bookings' using errcode = '22023'; end if;
    select coalesce(array_agg(n), '{}') into v_missing from unnest(v_numbers) n where not exists (select 1 from bookings b where b.booking_number = n);
    if array_length(v_missing, 1) > 0 then raise exception 'No booking %', array_to_string(v_missing, ', ') using errcode = '22023'; end if;
  end if;
  if v_active and v_applies = 'chosen_bookings'
     and (case when v_numbers is not null then coalesce(array_length(v_numbers, 1), 0) = 0
               else not exists (select 1 from partner_agreements x join partner_agreement_bookings k on k.agreement_id = x.id where x.company_document_id = d.id) end) then
    raise exception 'Choose the bookings it applies to' using errcode = '23514';
  end if;
  insert into partner_agreements (company_document_id, version_id, owner_id, applies_to, active, fields, pages, detected_by, created_by, updated_by)
  values (d.id, cur.id, v_owner, v_applies, v_active, v_fields, v_pages, coalesce(nullif(p ->> 'detected_by', ''), 'none'), p_user, p_user)
  on conflict (company_document_id) do update set version_id = excluded.version_id, owner_id = excluded.owner_id, applies_to = excluded.applies_to,
    active = excluded.active, fields = excluded.fields, pages = excluded.pages, detected_by = excluded.detected_by, updated_by = excluded.updated_by
  returning * into pa;
  if v_numbers is not null then
    delete from partner_agreement_bookings k where k.agreement_id = pa.id and k.booking_id not in (select b.id from bookings b where b.booking_number = any (v_numbers));
    insert into partner_agreement_bookings (agreement_id, booking_id, added_by)
    select pa.id, b.id, p_user from bookings b where b.booking_number = any (v_numbers) on conflict do nothing;
  end if;
  return jsonb_build_object('id', pa.id, 'active', pa.active, 'fields', jsonb_array_length(pa.fields), 'bookings', (select count(*) from partner_agreement_bookings k where k.agreement_id = pa.id));
end $$;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5280;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'admin_read' and p_name = 'partner_rental_agreement' then
    perform app.door_begin(p_user, p_aal);
    return app.partner_rental_json(p_user, (p ->> 'document')::uuid);
  elsif p_call = 'admin_do' and p_name = 'partner_rental_save' then
    perform app.door_begin(p_user, p_aal);
    return app.partner_rental_save(p_user, p);
  end if;
  return app.door_pre5280(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5280(uuid, text, text, text, jsonb)'::regprocedure);

-- ================================================================ 9. privileges: the server only
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'app' and (p.proname like 'partner\_rental\_%' or p.proname = 'outbox_wait_partner'
                                          or (p.proname like '%\_pre5280' and p.prosecdef)))
               or (n.nspname = 'public' and p.proname in ('server_partner_agreements_due', 'server_open_partner_agreement', 'server_booking_partner_agreements',
                                                          'server_attach_partner_signed', 'server_esign_signer', 'server_partner_missing', 'server_partner_open_failed')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
