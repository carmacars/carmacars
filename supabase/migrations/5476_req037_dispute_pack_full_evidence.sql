-- 5476 (R50 hotfix 2; REQ-037, REQ-301, REQ-290, REQ-186): the dispute evidence pack carries the signed rental agreement and
-- every evidence class the platform collects. SCHEMA_MARKER 5476.
--
-- The cause (owner, Nov 29 14:45: "it still isnt showing a signed rental agreement"): app.attach_signed_agreement (0019)
-- stores the signed copy as kind rental_agreement with the title 'Rental agreement RA-..., signed', but
-- public.server_dispute_evidence (0154) keeps only rental_agreement documents whose title starts with 'signed'
-- (d.title ilike 'signed%'), and app.dispute_pack_view (5350) checks the same title for its "The signed rental agreement"
-- line. No signed copy made by the e-sign flow ever matched, so the pack had no agreement and the checklist said not done.
--
-- From the live definitions (pg_get_functiondef on a database built from every migration):
--   public.server_dispute_evidence is wrapped (_pre5476) and adds, for web/src/features/disputes/pack-pdf.ts:
--     agreements   every signed or completed rental agreement and every signed version, each with its signed PDF (found
--                  by signature_requests.signed_document_id or agreement_versions.signed_*_document_id, never by title),
--                  the Blind Spot companion, and each signer from signature_records or agreement_version_signers with
--                  the signing session when there is one (drawing, full name, time, IP, place, device, ID match). A
--                  signature with no drawing on record says so: the PDF prints "accepted by click" only for that.
--     comms        every call (with transcript), text, chat and email from app.comms_list (3870, the connector's one
--                  implementation): all of them for a card dispute, else up to the handover (the pickup time when
--                  not handed over yet; REQ-301).
--     activity     the website sessions and events of the renter and the booking, 7 days before the pickup to 7
--                  days after the return.
--     tracker      the booking's trips and the readings during the rental (at most 300, evenly spaced).
--     invoice      the booking's invoice from app.comms_booking_invoice (3870).
--     card_charge  the disputed charge, else the booking's first card charge, for the card checks from Stripe.
--   app.dispute_pack_view: the signed agreement line finds the signed copy by its signature request.
-- No applied migration is edited. Re-run safe for the patch (it fails loudly if the text is not found).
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
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '5476: the text to change was not found in %: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. helpers
-- a stored document as the pack reads it (null when purged, removed or without a file)
create function app.dispute_doc(p_doc uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('id', d.id, 'kind', d.kind, 'title', d.title, 'bucket', d.storage_bucket, 'path', d.storage_path, 'sha256', d.sha256,
                            'created_at', d.created_at, 'mime', d.mime_type)
    from documents d where d.id = p_doc and d.purged_at is null and d.removed_at is null and d.storage_path is not null
$$;

-- one signer as the pack prints it: the record, and the signing session when there is one
create function app.dispute_signer(p_role text, p_name text, p_signed_at timestamptz, p_method text, p_drawing text, p_ip inet, p_ua text, p_typed text,
                                   p_in_person uuid, p_session uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('role', p_role, 'name', p_name, 'signed_at', coalesce(p_signed_at, es.signed_at),
    'method', case when p_method in ('drawn', 'typed', 'automatic', 'paper') then p_method when p_method is null and es.signature_method is not null then es.signature_method else 'click' end,
    'drawing', case when coalesce(p_method, es.signature_method) = 'drawn' then coalesce(nullif(p_drawing, ''), es.signature_path) end,
    'ip_address', coalesce(host(p_ip), host(es.ip_address)), 'user_agent', coalesce(p_ua, es.user_agent), 'full_name', coalesce(es.full_name, p_typed),
    'place', case when es.geo is not null then jsonb_build_object('source', 'device', 'lat', es.geo -> 'lat', 'lng', es.geo -> 'lng') else es.ip_place end,
    'id_match', es.id_match, 'id_match_reason', es.id_match_reason, 'collected_in_person_by', app.comms_staff_name(p_in_person),
    'session', case when es.id is not null then app.esign_cert_json(es.id) end)
    from (select 1) one left join esign_sessions es on es.id = p_session
$$;

-- ================================================================ 2. the evidence
alter function public.server_dispute_evidence(uuid) rename to server_dispute_evidence_pre5476;
create function public.server_dispute_evidence(p_pack uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := public.server_dispute_evidence_pre5476(p_pack);
  k dispute_packs;
  b bookings;
  r renters;
  v_full boolean;
  v_cut timestamptz;
  v_end timestamptz;
  v_from timestamptz;
  v_to timestamptz;
  v_page jsonb;
  v_cur text;
  v_comms jsonb := '[]'::jsonb;
  v_more boolean := false;
  v_agreements jsonb;
  v_points jsonb;
  v_n integer;
begin
  if v is null then return v; end if;
  select * into k from dispute_packs where id = p_pack;
  select * into b from bookings where id = k.booking_id;
  select * into r from renters where id = b.renter_id;
  -- REQ-301: the communications up to the car being received; for a card dispute, all of them
  v_full := k.dispute_id is not null or k.stripe_dispute_ref is not null;
  v_cut := case when v_full then null else coalesce(b.handed_over_at, b.pickup_at) end;
  v_end := coalesce(b.checked_in_at, least(now(), b.return_at + interval '7 days'));
  -- the website activity of the booking window: 7 days before the pickup to 7 days after the return
  v_from := b.pickup_at - interval '7 days';
  v_to := greatest(b.return_at, coalesce(b.checked_in_at, b.return_at)) + interval '7 days';
  loop
    v_page := app.comms_list(jsonb_build_object('booking', b.id::text, 'limit', 200)
                || case when v_cur is not null then jsonb_build_object('cursor', v_cur) else '{}'::jsonb end
                || case when v_cut is not null then jsonb_build_object('to', v_cut) else '{}'::jsonb end);
    v_comms := v_comms || coalesce(v_page -> 'items', '[]'::jsonb);
    v_cur := v_page ->> 'next_cursor';
    if v_cur is not null and jsonb_array_length(v_comms) >= 2000 then v_more := true; end if;
    exit when v_cur is null or v_more;
  end loop;

  select coalesce(jsonb_agg(x.j order by x.at nulls last, x.n), '[]'::jsonb) into v_agreements from (
    select a.completed_at at, 0 n, jsonb_build_object('kind', 'rental_agreement', 'number', a.agreement_number, 'status', a.status, 'template_version', a.template_version,
        'completed_at', a.completed_at, 'renter_signed_at', a.renter_signed_at, 'document_sha256', a.document_sha256,
        'signed_document', app.dispute_doc(sr.signed_document_id),
        'companion_document', (select app.dispute_doc(c.signed_document_id) from rental_agreement_companions c
                                where c.rental_agreement_id = a.id and c.status <> 'superseded' and c.signed_document_id is not null order by c.created_at desc limit 1),
        'signers', coalesce((select jsonb_agg(app.dispute_signer(s.signer_role, s.signer_name, s.signed_at, s.method, s.provider_signature, s.ip_address, s.user_agent, s.typed_name,
                                s.collected_in_person_by, es.id) order by s.signed_at nulls last, s.created_at)
                              from signature_records s
                              left join lateral (select x.id from esign_sessions x where x.id = s.esign_session_id or x.signature_record_id = s.id
                                                  order by (x.id = s.esign_session_id) desc limit 1) es on true
                             where s.signature_request_id = a.signature_request_id and s.status = 'signed'), '[]'::jsonb)) j
      from rental_agreements a left join signature_requests sr on sr.id = a.signature_request_id
     where a.booking_id = b.id and a.status in ('signed', 'completed')
    union all
    select v2.signed_at, v2.version_no, jsonb_build_object('kind', 'version', 'number', 'version ' || v2.version_no, 'version_no', v2.version_no, 'status', v2.status,
        'completed_at', v2.signed_at, 'document_sha256', v2.carmacars_sha256, 'changes', v2.changes,
        'signed_document', app.dispute_doc(v2.signed_carmacars_document_id), 'companion_document', app.dispute_doc(v2.signed_blindspot_document_id),
        'signers', coalesce((select jsonb_agg(app.dispute_signer(g.role, g.name, g.signed_at, g.method, g.signature_path, g.ip_address, g.user_agent, null, null, g.esign_session_id)
                                order by g.signed_at nulls last, g.created_at)
                              from agreement_version_signers g where g.version_id = v2.id and g.status = 'signed'), '[]'::jsonb))
      from agreement_versions v2
     where v2.booking_id = b.id and v2.status = 'signed' and (v2.signed_carmacars_document_id is not null or v2.version_no > 1)) x;

  select count(*) into v_n from tracker_points t
   where t.vehicle_id = b.vehicle_id and b.handed_over_at is not null and t.at between b.handed_over_at and v_end;
  select coalesce(jsonb_agg(jsonb_build_object('at', p.at, 'lat', p.lat_e6 / 1e6, 'lng', p.lng_e6 / 1e6, 'speed_kmh', p.speed_kmh, 'ignition', p.ignition, 'odometer_km', p.odometer_km)
                            order by p.at), '[]'::jsonb) into v_points
    from (select t.*, row_number() over (order by t.at) rn from tracker_points t
           where t.vehicle_id = b.vehicle_id and b.handed_over_at is not null and t.at between b.handed_over_at and v_end) p
   where v_n > 0 and ((p.rn - 1) % greatest(1, ceil(v_n / 300.0)::integer) = 0 or p.rn = v_n);

  return v || jsonb_build_object(
    'agreements', v_agreements,
    'comms', jsonb_build_object('full', v_full, 'cut_at', v_cut, 'more', v_more, 'items', v_comms),
    'activity', jsonb_build_object(
      'sessions', coalesce((select jsonb_agg(jsonb_build_object('started_at', s.started_at, 'last_seen_at', s.last_seen_at, 'city', s.city, 'region', s.region, 'country', s.country,
                              'device', s.device, 'via', s.via, 'referrer', s.referrer, 'landing_path', s.landing_path, 'page_views', s.page_views, 'identified_by', s.identified_by,
                              'lat', s.geo_lat, 'lng', s.geo_lng) order by s.started_at)
                             from visitor_sessions s
                            where (s.renter_id = b.renter_id or (r.user_id is not null and s.user_id = r.user_id) or s.current_booking_id = b.id
                                   or exists (select 1 from visitor_events e where e.session_id = s.id and e.booking_id = b.id))
                              and s.started_at between v_from and v_to), '[]'::jsonb),
      'events', coalesce((select jsonb_agg(jsonb_build_object('at', e.at, 'kind', e.kind, 'path', e.path) order by e.at, e.id) from (
                            select e.* from visitor_events e join visitor_sessions s on s.id = e.session_id
                             where (s.renter_id = b.renter_id or (r.user_id is not null and s.user_id = r.user_id) or s.current_booking_id = b.id or e.booking_id = b.id)
                               and e.at between v_from and v_to order by e.at, e.id limit 2000) e), '[]'::jsonb),
      'event_count', (select count(*) from visitor_events e join visitor_sessions s on s.id = e.session_id
                       where (s.renter_id = b.renter_id or (r.user_id is not null and s.user_id = r.user_id) or s.current_booking_id = b.id or e.booking_id = b.id) and e.at between v_from and v_to)),
    'tracker', jsonb_build_object(
      'trips', coalesce((select jsonb_agg(jsonb_build_object('started_at', t.started_at, 'ended_at', t.ended_at, 'km', t.km, 'max_speed_kmh', t.max_speed_kmh,
                           'start_lat', t.start_lat, 'start_lng', t.start_lng, 'end_lat', t.end_lat, 'end_lng', t.end_lng) order by t.started_at)
                          from tracker_trips t where t.booking_id = b.id), '[]'::jsonb),
      'points', v_points, 'point_count', v_n),
    'invoice', app.comms_booking_invoice(jsonb_build_object('booking', b.id::text)),
    'card_charge', coalesce(v #>> '{dispute,charge_id}',
                            (select pd.processor_charge_id from payments p join payment_processor_details pd on pd.payment_id = p.id
                              where p.booking_id = b.id and p.method = 'card' and p.kind = 'charge' and p.status = 'succeeded' and pd.processor_charge_id is not null
                              order by p.created_at limit 1)));
end $$;
select pg_temp.copy_grants('public.server_dispute_evidence(uuid)'::regprocedure, 'public.server_dispute_evidence_pre5476(uuid)'::regprocedure);

-- ================================================================ 3. the checklist finds the signed copy by its request
select pg_temp.patch_fn('app.dispute_pack_view(uuid, jsonb)'::regprocedure,
$o$d.kind = 'rental_agreement' and d.title ilike 'signed%' and d.purged_at is null);$o$,
$n$d.kind = 'rental_agreement' and d.purged_at is null
                         and (d.title ilike 'signed%' or d.id in (select sr.signed_document_id from rental_agreements a join signature_requests sr on sr.id = a.signature_request_id
                                                                    where a.booking_id = b.id and a.status in ('completed', 'signed'))));$n$);

-- ================================================================ 4. the grants: the server only
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'app' and p.proname in ('dispute_doc', 'dispute_signer'))
               or (n.nspname = 'public' and p.proname = 'server_dispute_evidence_pre5476') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
