-- 6545 (REQ-1024; the owner, Dec 12: "how can it be instant when some of the stuff needs to be manually made like insurance slip and safety
-- certificate"). SCHEMA_MARKER 6545.
-- Rideshare and delivery documents (1303) are two parts. The agreement copy, the coverage letter and the vehicle letter stay instant (the
-- portal makes them from the booking). The insurance slip (pink slip) and the safety certificate are made by hand: a request now waits
-- for staff, the renter is told it takes 2 to 12 hours, staff get a To do and the alert, staff upload the files, and mark the request
-- ready, which emails the renter (renter_rideshare_docs_ready, 6546).
--   1. rideshare_doc_requests.status (waiting or ready), ready_at, ready_by. Requests made before this migration are ready.
--   2. rideshare_doc_files: the files staff upload for a request (insurance_slip, safety_certificate, other), each a documents row of the
--      booking and its renter (kind rideshare_document), so the renter's /account/documents/<id> link opens it.
--   3. app.rideshare_docs_file (staff upload one file) and app.rideshare_docs_ready (staff mark it ready: To do closed, renter emailed).
--   4. public.server_rideshare_docs_request raises the Fleet To do (rideshare_docs, due in 12 hours) next to the alert.
--   5. app.rideshare_docs_facts gives each request its status and files (the renter sees only a ready request's files).
--   6. app.door: ops_do rideshare_docs_file and rideshare_docs_ready; app.ops_upload_document opens these files for staff.
-- No applied migration is edited.
set local check_function_bodies = off;

alter type document_kind add value if not exists 'rideshare_document';

alter table rideshare_doc_requests
  add column status   text not null default 'waiting' check (status in ('waiting', 'ready')),
  add column ready_at timestamptz,
  add column ready_by uuid references users(id) on delete set null;
update rideshare_doc_requests set status = 'ready', ready_at = created_at;
comment on column rideshare_doc_requests.status is 'waiting: staff make the insurance slip and the safety certificate (2 to 12 hours); ready: uploaded and the renter emailed (6545).';

create table rideshare_doc_files (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references rideshare_doc_requests(id) on delete cascade,
  booking_id  uuid not null references bookings(id) on delete cascade,
  kind        text not null check (kind in ('insurance_slip', 'safety_certificate', 'other')),
  document_id uuid not null references documents(id),
  uploaded_by uuid references users(id) on delete set null,
  created_at  timestamptz not null default now()
);
comment on table rideshare_doc_files is 'The files staff upload for a rideshare documents request: the insurance slip, the safety certificate, anything else (6545).';
create index rideshare_doc_files_request on rideshare_doc_files (request_id, created_at);
create index rideshare_doc_files_booking on rideshare_doc_files (booking_id);
create index rideshare_doc_files_document on rideshare_doc_files (document_id);
create index rideshare_doc_files_uploaded_by on rideshare_doc_files (uploaded_by) where uploaded_by is not null;
create index rideshare_doc_requests_ready_by on rideshare_doc_requests (ready_by) where ready_by is not null;
alter table rideshare_doc_files enable row level security;
create policy admin_all on rideshare_doc_files for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_rideshare_doc_files after insert or update or delete on rideshare_doc_files for each row execute function app.audit_row();
revoke all on rideshare_doc_files from anon, authenticated;
grant select on rideshare_doc_files to authenticated;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('rideshare_docs', 'fleet', 'Make the rideshare documents', 'high', 'business_days', 1,
   'A renter asked for rideshare or delivery documents and was told 2 to 12 hours. Make the insurance slip and the safety certificate, upload each on the booking''s Rideshare documents page, then press Mark ready. The renter is emailed.')
on conflict (task_type) do nothing;

update staff_alert_rules set
  label = 'Rideshare documents to make',
  hint = 'A renter asked for rideshare or delivery documents (1303) and was told 2 to 12 hours. The portal made the agreement copy and the letters; make the insurance slip and the safety certificate, upload them, then mark the request ready (6545).'
 where rule = 'rideshare_docs_requested';

-- who may upload and mark ready: the Admins, Fleet and customer service (the same people who file a car's documents)
create function app.rideshare_docs_may(p_by uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.permit_may_file(p_by)
$$;

create function app.rideshare_kind_label(k text) returns text language sql immutable as $$
  select case k when 'insurance_slip' then 'Insurance slip' when 'safety_certificate' then 'Safety certificate' else 'Other document' end
$$;

-- the requests and the letters' facts, now with each request's status and files (the renter sees a request's files only once it is ready)
create or replace function app.rideshare_docs_facts(p_booking uuid, p_for_staff boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  s program_settings := app.settings();
  v vehicles;
  pol fleet_insurance_policies;
  v_card jsonb;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null then return null; end if;
  select * into v from vehicles where id = b.vehicle_id;
  select * into pol from fleet_insurance_policies where is_current limit 1;
  v_card := app.accident_card(b.id);
  return jsonb_build_object(
    'open', app.rideshare_docs_open(b), 'booking_id', b.id, 'booking_number', b.booking_number, 'status', b.status,
    'pickup_at', b.pickup_at, 'return_at', b.return_at, 'issued_at', now(),
    'company', jsonb_build_object('legal_name', s.company_legal_name, 'trade_name', s.company_trade_name, 'address', s.company_address,
                                  'phone', s.company_phone, 'email', s.company_email),
    'car', jsonb_build_object('year', v.year, 'make', v.make, 'model', v.model, 'colour', v.colour, 'plate', v.plate, 'vin', v.vin),
    'renter', (select r.legal_name from renters r where r.id = b.renter_id),
    'drivers', coalesce((select jsonb_agg(d.full_name order by bd.role <> 'renter', d.full_name) from booking_drivers bd join drivers d on d.id = bd.driver_id where bd.booking_id = b.id), '[]'::jsonb),
    'coverage', v_card -> 'coverage',
    'coverage_card', app.booking_coverage_card(b.id),
    'fleet_policy', case when pol.id is null then null else jsonb_build_object('insurer_name', pol.insurer_name, 'policy_number', pol.policy_number,
                      'effective_on', pol.effective_on, 'expires_on', pol.expires_on, 'named_insured', s.company_legal_name) end,
    'agreement_document_id', app.booking_contract_document(b.id),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'platforms', to_jsonb(q.platforms), 'other_platform', q.other_platform, 'created_at', q.created_at,
                                   'status', q.status, 'ready_at', q.ready_at,
                                   'labels', (select jsonb_agg(case when x = 'other' then coalesce(q.other_platform, 'Other') else app.rideshare_platform_label(x) end) from unnest(q.platforms) x),
                                   'files', case when q.status = 'ready' or p_for_staff then
                                      coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'label', app.rideshare_kind_label(f.kind), 'document_id', f.document_id, 'created_at', f.created_at) order by f.created_at)
                                                  from rideshare_doc_files f where f.request_id = q.id), '[]'::jsonb) else '[]'::jsonb end)
                                   order by q.created_at desc)
                           from rideshare_doc_requests q where q.booking_id = b.id), '[]'::jsonb));
end $$;

create or replace function public.server_rideshare_docs(p_by uuid, p_booking uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_by is null or not (app.is_booking_renter(p_booking, p_by) or app.user_is_staff(p_by)) then raise exception 'Not permitted' using errcode = '42501'; end if;
  return app.rideshare_docs_facts(p_booking, app.user_is_staff(p_by));
end $$;

create or replace function app.rideshare_docs_staff(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_id uuid;
begin
  if not app.user_is_staff(p_by) then raise exception 'Staff only' using errcode = '42501'; end if;
  select id into v_id from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
  if v_id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  return app.rideshare_docs_facts(v_id, true);
end $$;

-- the renter asks: the same as 1303, and now the request waits for staff: a Fleet To do (12 hours) next to the alert
create or replace function public.server_rideshare_docs_request(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_platforms text[];
  v_other text := nullif(btrim(coalesce(p ->> 'other', '')), '');
  q rideshare_doc_requests;
  v_labels text;
begin
  if p_by is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into b from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
  if b.id is null or not app.is_booking_renter(b.id, p_by) then raise exception 'Not permitted' using errcode = '42501'; end if;
  if not app.rideshare_docs_open(b) then raise exception 'Rideshare documents are made for a booked trip (from the offer you accepted until the return)' using errcode = '23514'; end if;
  select coalesce(array_agg(distinct x order by x), '{}') into v_platforms from jsonb_array_elements_text(coalesce(p -> 'platforms', '[]'::jsonb)) x;
  if cardinality(v_platforms) = 0 then raise exception 'Pick at least one platform' using errcode = '22023'; end if;
  if not v_platforms <@ array['uber', 'lyft', 'doordash', 'uber_eats', 'instacart', 'other'] then raise exception 'Pick the platforms from the list' using errcode = '22023'; end if;
  if 'other' = any (v_platforms) then
    if v_other is null or length(v_other) < 2 then raise exception 'Name the other platform' using errcode = '22023'; end if;
  else v_other := null; end if;
  select * into q from rideshare_doc_requests where booking_id = b.id and platforms = v_platforms and other_platform is not distinct from v_other
     and created_at > now() - interval '10 minutes' order by created_at desc limit 1;
  if q.id is not null then return jsonb_build_object('id', q.id, 'again', true); end if;
  insert into rideshare_doc_requests (booking_id, renter_id, platforms, other_platform, requested_by)
  values (b.id, b.renter_id, v_platforms, left(v_other, 80), p_by) returning * into q;
  select string_agg(case when x = 'other' then v_other else app.rideshare_platform_label(x) end, ', ') into v_labels from unnest(v_platforms) x;
  perform app.log_booking_event(b.id, 'rideshare_docs', b.status::text, b.status::text, null,
    format('The renter asked for rideshare documents for %s (insurance slip and safety certificate to make, 2 to 12 hours)', v_labels), p_by, 'renter', jsonb_build_object('request_id', q.id, 'platforms', to_jsonb(v_platforms)));
  perform app.raise_task(p_type => 'rideshare_docs', p_title => format('Rideshare documents for %s', b.booking_number),
    p_detail => format('For %s. Make the insurance slip and the safety certificate, upload each on the booking''s Rideshare documents page, then press Mark ready. The renter was told 2 to 12 hours.', v_labels),
    p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id, p_related_table => 'rideshare_doc_requests', p_related_id => q.id,
    p_due_at => now() + interval '12 hours', p_dedupe => 'rideshare_docs:' || q.id, p_created_by => p_by);
  perform app.staff_alert('rideshare_docs_requested', 'booking', b.id, q.id::text,
    left(format('Rideshare documents to make: %s', app.sa_booking_line(b)), 200),
    left(format('For %s. Make the insurance slip and the safety certificate within 12 hours, upload them on the booking, then mark the request ready.', v_labels), 240),
    app.sa_booking_paths(b));
  return jsonb_build_object('id', q.id, 'again', false);
end $$;

-- staff upload one file for a waiting request: p {request, kind, path, mime, sha256, file_name}
create function app.rideshare_docs_file(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  q rideshare_doc_requests;
  v_kind text := coalesce(p ->> 'kind', '');
  v_doc uuid;
  v_id uuid;
  v_labels text;
begin
  if not app.rideshare_docs_may(p_by) then raise exception 'An Admin, Fleet or customer service uploads the rideshare documents' using errcode = '42501'; end if;
  select * into q from rideshare_doc_requests where id::text = p ->> 'request' for update;
  if q.id is null then raise exception 'Request not found' using errcode = 'P0002'; end if;
  if v_kind not in ('insurance_slip', 'safety_certificate', 'other') then raise exception 'Choose the insurance slip, the safety certificate or other' using errcode = '22023'; end if;
  if coalesce(p ->> 'path', '') !~ '^rideshare/\d{4}/[0-9a-f-]{36}\.(jpg|png|pdf)$' then raise exception 'Unknown file' using errcode = '22023'; end if;
  select string_agg(case when x = 'other' then coalesce(q.other_platform, 'Other') else app.rideshare_platform_label(x) end, ', ') into v_labels from unnest(q.platforms) x;
  insert into documents (kind, title, storage_bucket, storage_path, mime_type, sha256, retention, uploaded_by, booking_id, renter_id)
  values ('rideshare_document', left(format('%s (%s)', app.rideshare_kind_label(v_kind), v_labels), 200), 'documents', p ->> 'path', nullif(p ->> 'mime', ''), nullif(p ->> 'sha256', ''),
          'records_7y', p_by, q.booking_id, q.renter_id)
  returning id into v_doc;
  insert into rideshare_doc_files (request_id, booking_id, kind, document_id, uploaded_by) values (q.id, q.booking_id, v_kind, v_doc, p_by) returning id into v_id;
  return jsonb_build_object('id', v_id, 'document_id', v_doc, 'kind', v_kind);
end $$;

-- staff mark a request ready: at least one file; the To do closes; the renter is emailed
create function app.rideshare_docs_ready(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  q rideshare_doc_requests;
  b bookings;
  v_labels text;
  v_docs text;
begin
  if not app.rideshare_docs_may(p_by) then raise exception 'An Admin, Fleet or customer service marks the rideshare documents ready' using errcode = '42501'; end if;
  select * into q from rideshare_doc_requests where id::text = p ->> 'request' for update;
  if q.id is null then raise exception 'Request not found' using errcode = 'P0002'; end if;
  if q.status = 'ready' then return jsonb_build_object('id', q.id, 'again', true); end if;
  select string_agg(distinct app.rideshare_kind_label(f.kind), ', ') into v_docs from rideshare_doc_files f where f.request_id = q.id;
  if v_docs is null then raise exception 'Upload at least one file first' using errcode = '23514'; end if;
  select * into b from bookings where id = q.booking_id;
  select string_agg(case when x = 'other' then coalesce(q.other_platform, 'Other') else app.rideshare_platform_label(x) end, ', ') into v_labels from unnest(q.platforms) x;
  update rideshare_doc_requests set status = 'ready', ready_at = now(), ready_by = p_by where id = q.id;
  update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = 'Marked ready (6545)'
   where related_table = 'rideshare_doc_requests' and related_id = q.id and task_type = 'rideshare_docs' and status in ('open', 'in_progress', 'waiting');
  perform app.log_booking_event(b.id, 'rideshare_docs', b.status::text, b.status::text, null,
    format('Rideshare documents ready for %s: %s', v_labels, v_docs), p_by, 'staff', jsonb_build_object('request_id', q.id));
  perform app.ntf_emit('renter_rideshare_docs_ready', 'booking', b.id, 'rideshare:' || q.id,
    jsonb_build_object('booking_id', b.id, 'renter_id', b.renter_id, 'booking_number', b.booking_number, 'platforms_text', v_labels, 'documents_text', v_docs));
  return jsonb_build_object('id', q.id, 'again', false);
end $$;

-- the staff file route opens a rideshare file too
create or replace function app.ops_upload_document(p_by uuid, p_document uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('bucket', d.storage_bucket, 'path', d.storage_path, 'mime_type', d.mime_type) from documents d
   where d.id = p_document and d.purged_at is null
     and ((app.expense_may_log(p_by) and exists (select 1 from expense_entry_photos ph where ph.document_id = d.id))
       or (app.permit_may_file(p_by) and exists (select 1 from permit_uploads u where u.document_id = d.id))
       or (app.rideshare_docs_may(p_by) and exists (select 1 from rideshare_doc_files f where f.document_id = d.id)))
$$;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6545;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'ops_do' and p_name in ('rideshare_docs_file', 'rideshare_docs_ready') then
    perform app.door_begin(p_user, p_aal);
    if p_name = 'rideshare_docs_file' then return app.rideshare_docs_file(p_user, p); end if;
    return app.rideshare_docs_ready(p_user, p);
  end if;
  return app.door_pre6545(p_user, p_aal, p_call, p_name, p);
end $$;

do $$
declare
  f record;
  g text;
begin
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.door_pre6545(uuid, text, text, text, jsonb)'::regprocedure, 'execute') then
      execute format('grant execute on function app.door(uuid, text, text, text, jsonb) to %I', g);
    end if;
  end loop;
  revoke all on function app.door(uuid, text, text, text, jsonb) from public;
  for f in select p.oid::regprocedure as sig from pg_proc p
            where p.pronamespace = 'app'::regnamespace
              and p.proname in ('rideshare_docs_may', 'rideshare_docs_file', 'rideshare_docs_ready', 'rideshare_docs_facts', 'rideshare_docs_staff', 'ops_upload_document', 'door_pre6545')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
  for f in select p.oid::regprocedure as sig from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname in ('server_rideshare_docs_request', 'server_rideshare_docs')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
grant execute on function app.rideshare_kind_label(text) to authenticated, service_role;
