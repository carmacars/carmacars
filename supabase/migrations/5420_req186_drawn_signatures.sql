-- 5420 (REQ-186, Nov 29): every e-signature is drawn, carries the typed full name, the place, and a check against the
-- signature on the signer's ID; every completed rental agreement gets its signed PDF; the connector reads the right
-- agreement.
--
-- The owner (Nov 29 04:27): "meishya's pdf thing still doesnt show her actual signature but she mustve signed on the
-- website, everyone does... make sure everyone is actually signing out their name for the esignatures and it puts a
-- signature on the contract". (Nov 29 04:36): "every esignature must draw their signature and it must look similar to the
-- signature on their id and location and time and IP address and device all must be there".
--
-- Causes found:
-- 1. The connector (3870, app.comms_agreement_files) matched each agreement of get_agreement by its number only. A booking
--    keeps the same number (RA-20038) on every agreement opened again after a void, so "limit 1" read a voided one:
--    CC-10468's completed agreement showed signatures [] and signed_pdf null although the signed copy exists (the signed
--    agreement email of Nov 13 23:17 links it). Now each one is matched by its number and the time it was opened.
-- 2. Every corrected version of the agreement (web/src/server/agreements/versions.ts) printed "signature on the signed
--    original" in place of the renter's signature: the current PDF of a booking never showed it. Fixed in the web code.
-- 3. A signed copy job that ran before the agreement was completed returned without a copy and stayed "done"
--    (app.pdf_jobs_enqueue keeps done jobs done): no later run made it. app.job_signed_copies queues it again.
--
-- The signature (esign sessions, 0154 and 0193; every signing page uses them):
--   * drawn only: a typed signature is refused, whatever esign_typed_fallback says (the setting now covers initials only);
--   * the signer types their full name in its own field (esign_sessions.full_name), required before signing; a name that
--     differs from the name on file is kept and staff get a To do (the r48 rule, 2910: a real renter is never refused
--     for an accent or a middle name);
--   * the place: geolocation when the signer allows it, else the city of the IP address, labelled as such
--     (esign_sessions.ip_place, {source: 'ip', ip, city, region, country});
--   * the drawn signature is compared with the signature on the ID image of the signer's ID check (the vision model of
--     the licence reads, private providers only): esign_sessions.id_match (match, unsure, mismatch, no_id, not_checked)
--     and id_match_reason. A clear mismatch asks the signer to redraw once (server_esign_redraw); a mismatch or unsure
--     result after that is recorded and staff get a To do on the booking (signature_id_review).
-- No applied migration is edited: functions are patched from their live definitions.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '5420: the text to change was not found in %: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the session keeps the name, the place and the ID check
alter table esign_sessions
  add column if not exists full_name text,
  add column if not exists ip_place jsonb,
  add column if not exists id_match text check (id_match in ('match', 'unsure', 'mismatch', 'no_id', 'not_checked')),
  add column if not exists id_match_reason text,
  add column if not exists id_match_at timestamptz,
  add column if not exists redraw_asked_at timestamptz;
alter table esign_events drop constraint if exists esign_events_kind_check;
alter table esign_events add constraint esign_events_kind_check check (kind in ('started', 'code_sent', 'code_failed', 'code_verified', 'viewed', 'document_opened',
  'initial', 'initial_clear', 'consent', 'geolocation', 'signature', 'signed', 'full_name', 'redraw_asked'));
comment on column esign_sessions.full_name is 'The signer''s full name as they typed it, in its own field, before signing (5420, REQ-186).';
comment on column esign_sessions.ip_place is 'The place from the IP address when the signer did not share their location: {source: ip, ip, city, region, country} (5420).';
comment on column esign_sessions.id_match is 'The drawn signature against the signature on the signer''s ID image (5420): match, unsure, mismatch, no_id (no ID on file) or not_checked (the model did not answer). An opinion of a vision model, not a handwriting examination.';

-- ================================================================ 2. the signature step: drawn, the name, the place, the check
select pg_temp.patch_fn('public.server_esign_step(uuid, text, jsonb, text, text)',
$o$  if p_kind not in ('viewed', 'document_opened', 'initial', 'initial_clear', 'consent', 'geolocation', 'signature') then raise exception 'Unknown step' using errcode = '22023'; end if;$o$,
$n$  if p_kind not in ('viewed', 'document_opened', 'initial', 'initial_clear', 'consent', 'geolocation', 'signature', 'full_name') then raise exception 'Unknown step' using errcode = '22023'; end if;$n$);

select pg_temp.patch_fn('public.server_esign_step(uuid, text, jsonb, text, text)',
$o$  elsif p_kind = 'signature' then
    if d ->> 'method' = 'typed' and not coalesce((app.settings()).esign_typed_fallback, false) then
      raise exception 'Draw your signature in the box' using errcode = '22023';
    end if;
    if d ->> 'method' not in ('drawn', 'typed') or coalesce(d ->> 'path', '') = '' then raise exception 'Draw your signature in the box' using errcode = '22023'; end if;
    update esign_sessions set signature_method = d ->> 'method', signature_path = d ->> 'path', typed_fallback = d ->> 'method' = 'typed', updated_at = now() where id = s.id;
  end if;$o$,
$n$  elsif p_kind = 'full_name' then
    -- 5420: the full name, typed in its own field (the signature itself is always drawn)
    if length(btrim(coalesce(d ->> 'full_name', ''))) < 3 then raise exception 'Type your full name' using errcode = '22023'; end if;
    update esign_sessions set full_name = left(btrim(d ->> 'full_name'), 120), updated_at = now() where id = s.id;
    if not app.person_names_match(btrim(d ->> 'full_name'), s.signer_name) then
      perform app.raise_task(p_type => 'signature_name_review', p_title => 'Check a signature: the full name typed differs from the name on file',
        p_detail => format('%s typed "%s" as their full name when signing. Check it is the same person.', s.signer_name, left(btrim(d ->> 'full_name'), 120)),
        p_booking => s.booking_id, p_queue => 'cs', p_priority => 'normal', p_dedupe => 'signature_name_review:' || s.id::text);
    end if;
  elsif p_kind = 'signature' then
    -- 5420 (REQ-186): drawn only, whatever esign_typed_fallback says
    if d ->> 'method' is distinct from 'drawn' or coalesce(d ->> 'path', '') = '' then raise exception 'Draw your signature in the box' using errcode = '22023'; end if;
    if nullif(btrim(coalesce(d ->> 'full_name', '')), '') is not null then
      update esign_sessions set full_name = left(btrim(d ->> 'full_name'), 120) where id = s.id;
    end if;
    update esign_sessions set signature_method = 'drawn', signature_path = d ->> 'path', typed_fallback = false,
      -- the place: the signer's location when they shared it, else the IP address's city (always at least the address)
      ip_place = case when jsonb_typeof(d -> 'ip_place') = 'object' then (d -> 'ip_place') || jsonb_build_object('source', 'ip', 'ip', coalesce(nullif(p_ip, ''), host(s.ip_address)))
                      else coalesce(ip_place, jsonb_build_object('source', 'ip', 'ip', coalesce(nullif(p_ip, ''), host(s.ip_address)))) end,
      id_match = case when d ->> 'id_match' in ('match', 'unsure', 'mismatch', 'no_id', 'not_checked') then d ->> 'id_match' else 'not_checked' end,
      id_match_reason = left(coalesce(d ->> 'id_match_reason', case when d ->> 'id_match' is null then 'The comparison did not run' end), 300),
      id_match_at = now(), updated_at = now()
     where id = s.id;
    if d ->> 'id_match' in ('mismatch', 'unsure') then
      perform app.raise_task(p_type => 'signature_id_review', p_title => 'Check a signature against the ID',
        p_detail => format('%s signed with a drawn signature that the check found %s against the signature on their ID: %s. The signature is recorded; check it against the ID on file.',
                           s.signer_name, case d ->> 'id_match' when 'mismatch' then 'different' else 'unclear' end, left(coalesce(d ->> 'id_match_reason', 'no reason given'), 200)),
        p_booking => s.booking_id, p_queue => 'cs', p_priority => case when d ->> 'id_match' = 'mismatch' then 'high' else 'normal' end,
        p_dedupe => 'signature_id_review:' || s.id::text);
    end if;
  end if;$n$);

-- A clear mismatch asks the signer to draw again, once per session. True when this is the first ask.
create or replace function public.server_esign_redraw(p_session uuid, p_reason text, p_ip text default null, p_user_agent text default null) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s esign_sessions;
begin
  select * into s from esign_sessions where id = p_session for update;
  if s.id is null or s.signed_at is not null then raise exception 'This signing has ended: reload the page' using errcode = '23514'; end if;
  if s.redraw_asked_at is not null then return false; end if;
  update esign_sessions set redraw_asked_at = now(), updated_at = now() where id = s.id;
  insert into esign_events (session_id, kind, detail, ip_address, user_agent)
  values (s.id, 'redraw_asked', jsonb_build_object('reason', left(coalesce(p_reason, ''), 300)), nullif(p_ip, '')::inet, p_user_agent);
  return true;
end $$;
revoke all on function public.server_esign_redraw(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.server_esign_redraw(uuid, text, text, text) to service_role;

-- The ID image of a session's signer (the front of the newest ID check of their driver record), or null: staff,
-- owners and investors without a driver record have none.
create or replace function public.server_esign_id_image(p_session uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select (select jsonb_build_object('bucket', d.storage_bucket, 'path', d.storage_path)
            from identity_verifications iv join documents d on d.id = iv.id_front_document_id
           where iv.driver_id = coalesce(s.driver_id,
                   (select g.driver_id from rental_agreement_signers g where g.id = s.signer_ref),
                   (select x.id from drivers x where x.user_id = coalesce(s.signer_user_id, s.signer_ref) order by x.created_at desc limit 1))
             and iv.purged_at is null
           order by iv.created_at desc limit 1)
    from esign_sessions s where s.id = p_session
$$;
revoke all on function public.server_esign_id_image(uuid) from public, anon, authenticated;
grant execute on function public.server_esign_id_image(uuid) to service_role;

-- Ready to sign: drawn, and the full name typed.
select pg_temp.patch_fn('app.esign_is_ready(esign_sessions)',
$o$     and (s.signature_method = 'drawn' or (s.signature_method = 'typed' and s.typed_fallback and coalesce((app.settings()).esign_typed_fallback, false)))$o$,
$n$     and s.signature_method = 'drawn'
     and nullif(btrim(coalesce(s.full_name, '')), '') is not null$n$);

-- ================================================================ 3. the certificate: the name, the place, the ID check
select pg_temp.patch_fn('app.esign_cert_json(uuid)',
$o$           'typed_fallback', s.typed_fallback,$o$,
$n$           'typed_fallback', s.typed_fallback,
           'full_name', s.full_name, 'ip_place', s.ip_place, 'id_match', s.id_match, 'id_match_reason', s.id_match_reason,$n$);

-- ================================================================ 4. the connector reads the agreement it lists
create or replace function app.comms_agreement_files(v jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when jsonb_typeof(v -> 'agreements') <> 'array' then v else v || jsonb_build_object('agreements', (
    select coalesce(jsonb_agg(e || coalesce((select jsonb_build_object(
        'signed_pdf', app.comms_doc_file(sr.signed_document_id, g.agreement_number || '-signed.pdf'),
        'document_pdf', case when sr.signed_document_id is null then app.comms_doc_file(g.document_id, g.agreement_number || '.pdf') end,
        'document_sha256', g.document_sha256,
        'signatures', (select coalesce(jsonb_agg(jsonb_build_object('role', s.signer_role, 'name', s.signer_name, 'status', s.status, 'signed_at', s.signed_at, 'ip_address', s.ip_address,
                         'method', case when s.method in ('drawn', 'typed', 'automatic', 'paper') then s.method else 'electronic acceptance (click)' end,
                         'has_drawing', s.method = 'drawn' and s.provider_signature is not null,
                         'user_agent', left(s.user_agent, 200), 'typed_name', coalesce(es.full_name, s.typed_name),
                         'place', case when es.geo is not null then jsonb_build_object('source', 'device', 'lat', es.geo -> 'lat', 'lng', es.geo -> 'lng') else es.ip_place end,
                         'id_match', es.id_match, 'id_match_reason', es.id_match_reason,
                         'collected_in_person_by', app.comms_staff_name(s.collected_in_person_by))
                         order by s.signed_at nulls last, s.created_at), '[]'::jsonb)
                         from signature_records s
                         left join lateral (select x.* from esign_sessions x where x.id = s.esign_session_id or x.signature_record_id = s.id
                                             order by (x.id = s.esign_session_id) desc limit 1) es on true
                        where s.signature_request_id = g.signature_request_id))
      from rental_agreements g left join signature_requests sr on sr.id = g.signature_request_id
     -- 5420: a booking keeps its agreement number on every agreement opened again: the time it was opened tells them apart
     where g.agreement_number = e ->> 'agreement_number' and g.booking_id = app.comms_booking(v ->> 'booking')
       and (e ->> 'opened_at' is null or g.opened_at = (e ->> 'opened_at')::timestamptz)
     order by g.opened_at desc limit 1), '{}'::jsonb) order by o), '[]'::jsonb)
      from jsonb_array_elements(v -> 'agreements') with ordinality t(e, o))) end
$$;

-- ================================================================ 5. every completed agreement gets its signed PDF
-- A completed agreement with no signed copy 10 minutes after completion: its signed copy job is queued again (a job
-- that is done without a copy, or missing). A failed job is left alone: it has its Admin To do already.
create or replace function app.job_signed_copies() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  n integer := 0;
  r record;
begin
  for r in
    select a.booking_id, coalesce((select x.user_id from renters x where x.id = b.renter_id), b.created_by) as user_id
      from rental_agreements a join bookings b on b.id = a.booking_id join signature_requests q on q.id = a.signature_request_id
     where a.status = 'completed' and q.signed_document_id is null and a.completed_at < now() - interval '10 minutes'
       and not exists (select 1 from pdf_jobs j where j.kind = 'renter_signed_copy' and j.ref = a.booking_id and j.status <> 'done')
     order by a.completed_at desc limit 50
  loop
    continue when r.user_id is null;
    insert into pdf_jobs (kind, ref, user_id) values ('renter_signed_copy', r.booking_id, r.user_id)
    on conflict (kind, ref) do update set status = 'queued', attempts = 0, next_attempt_at = now(), last_error = null, done_at = null;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function app.job_signed_copies() from public, anon, authenticated;
grant execute on function app.job_signed_copies() to service_role;

do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron is not available here: the signed copy sweep is not scheduled';
    return;
  end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the signed copy sweep is not scheduled', sqlerrm;
    return;
  end;
  perform cron.schedule('carmacars-signed-copies', '7,37 * * * *', $q$select app.job_signed_copies()$q$);
end $$;
