-- 7793 (REQ-1421, Dec 25 2026): a clear, valid licence passes by itself and nothing about the ID holds a pickup.
-- CC-11009: the licence passed in under a minute, but the selfie still showed "under review", so the renter and our
-- own replies treated the ID as unfinished. Also: a back whose barcode could not be read no longer waits for a person.
-- SCHEMA_MARKER 7793.

CREATE OR REPLACE FUNCTION app.licence_auto_fits(p_booking uuid, p_driver uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
declare
  s record;
  fr licence_reads;
  bk licence_reads;
begin
  select * into s from app.id_review_set(p_booking, p_driver);
  select * into fr from licence_reads r where r.upload_id = s.front order by r.created_at desc limit 1;
  select * into bk from licence_reads r where r.upload_id = s.back order by r.created_at desc limit 1;
  if fr.quality is distinct from 'ok' or bk.quality is distinct from 'ok' then return false; end if;
  -- 7793 (REQ-1421): a back whose barcode was not read is a sharp photo of a back and names nobody: the front then carries
  -- the licence, and licence_issue and licence_checks below test it against the driver (name, birth, Ontario number)
  -- such a back says nothing of a person: one that reads a name or a birth date may be the front sent twice
  if bk.source is distinct from 'barcode' and (bk.last_name is not null or bk.date_of_birth is not null or bk.licence_number is not null
     -- a province, class or expiry it does read must be the front's
     or (bk.issuer is not null and not app.licence_is_ontario(bk.issuer))
     or upper(btrim(bk.licence_class)) <> upper(btrim(fr.licence_class)) or bk.expires_on <> fr.expires_on) then return false; end if;
  if not coalesce(app.licence_is_ontario(coalesce(fr.issuer, case when bk.source = 'barcode' then bk.issuer end)), false)
     or (bk.source = 'barcode' and not coalesce(app.licence_is_ontario(bk.issuer), false)) then return false; end if;
  if fr.issued_on is null or fr.expires_on is null then return false; end if;
  if app.licence_issue(p_booking, p_driver) is not null or app.licence_all_pass(app.licence_checks(p_booking, p_driver)) is not true then return false; end if;
  return bk.source is distinct from 'barcode' or (
         fr.expires_on is not distinct from bk.expires_on
     and fr.date_of_birth is not distinct from bk.date_of_birth
     and lower(regexp_replace(coalesce(fr.last_name, ''), '[^[:alnum:]]+', '', 'g')) = lower(regexp_replace(coalesce(bk.last_name, ''), '[^[:alnum:]]+', '', 'g'))
     and split_part(lower(btrim(regexp_replace(coalesce(fr.first_name, ''), '[^[:alnum:]]+', ' ', 'g'))), ' ', 1) = split_part(lower(btrim(regexp_replace(coalesce(bk.first_name, ''), '[^[:alnum:]]+', ' ', 'g'))), ' ', 1)
     and (fr.licence_class is null or bk.licence_class is null or upper(btrim(fr.licence_class)) = upper(btrim(bk.licence_class))));
end $$;

CREATE OR REPLACE FUNCTION app.licence_auto_approve(p_booking uuid, p_driver uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
declare
  b bookings;
  s record;
  n integer;
begin
  if not (app.settings()).licence_auto_approve or not (app.settings()).booking_licence_selfie_required then return false; end if;
  select * into b from bookings where id = p_booking for update;
  if b.id is null or b.handed_over_at is not null or b.status::text not in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed') then return false; end if;
  if app.licence_let_go(b.id, p_driver)
     or exists (select 1 from booking_drivers d where d.booking_id = b.id and d.driver_id = p_driver and d.identity_verified_on is not null) then return false; end if;
  select * into s from app.id_review_set(b.id, p_driver);
  -- a person decided the selfie already: the face was compared with an earlier licence, so a person looks at this one too
  if s.front is null or s.back is null or exists (select 1 from verification_uploads u where u.id = s.selfie and u.status = 'approved') then return false; end if;
  if not exists (select 1 from verification_uploads u where u.id in (s.front, s.back) and u.status = 'submitted') then return false; end if;
  -- a person turned down a licence photo of this driver: from then on a person decides, also about a new photo
  if app.licence_refused(p_driver) then return false; end if;
  if not app.licence_auto_fits(b.id, p_driver) then return false; end if;
  update verification_uploads set status = 'approved', auto_approved_at = now(), reviewed_by = null, reviewed_at = now(), reject_reason = null
   where id in (s.front, s.back) and status = 'submitted';
  get diagnostics n = row_count;
  if n > 0 then
    perform app.log_booking_event(b.id, 'licence_auto_approved', b.status::text, b.status::text, null,
      'Licence approved by the website: every check passed. The face is compared at the handover', null, 'system', jsonb_build_object('driver_id', p_driver));
    perform app.licence_tell(b.id);   -- 7793 (REQ-1421): the renter is told at once
  end if;
  return n > 0;
end $$;

CREATE OR REPLACE FUNCTION app.renter_still_needed(p_booking uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
declare
  x jsonb := app.renter_still_needed_pre2920(p_booking);
  b bookings;
  s jsonb;
  i jsonb;
  v_items jsonb := '[]'::jsonb;
  v_need jsonb;
  v_kind text;
  v_driver text;
  v_labels text;
  v_sent text;
  u1 jsonb;
begin
  if x is null or jsonb_array_length(coalesce(x -> 'items', '[]'::jsonb)) = 0 then return x; end if;
  select * into b from bookings where id = p_booking;
  for i in select e from jsonb_array_elements(x -> 'items') e loop
    if i ->> 'key' = 'coverage' and i ->> 'status' <> 'done' then
      s := app.coverage_state(p_booking);
      v_need := coalesce(s -> 'needs', '[]'::jsonb);
      if s ->> 'proof_status' = 'rejected' then
        i := i || jsonb_build_object('action', jsonb_build_object('label', 'Send it again',
               'path', 'verify' || case when b.coverage_option = 1 then '?need=pink_slip#cov-pink_slip' else '#pt-cov' end));
      elsif jsonb_array_length(v_need) > 0 then
        select app.words_and(array_agg(n ->> 'label' order by o)) into v_labels from jsonb_array_elements(v_need) with ordinality q(n, o);
        v_kind := (select n ->> 'page_kind' from jsonb_array_elements(v_need) n where n ->> 'page_kind' is not null limit 1);
        -- the page already sent, said so: "We have your pink slip."
        v_sent := case when b.coverage_option = 1 and s ->> 'proof_status' = 'submitted' and jsonb_array_length(v_need) = 1 and v_kind is not null
                       then 'We have your ' || case v_kind when 'pink_slip' then 'OPCF 27 endorsement page' else 'pink slip' end || '. ' end;
        i := jsonb_build_object('key', 'coverage', 'status', 'missing',
          'label', case when b.coverage_option = 1 then 'Proof of coverage: send ' || v_labels else 'Proof of coverage: ' || v_labels end,
          'reason', coalesce(v_sent, '') || 'Still needed: ' || v_labels || '.',
          'action', jsonb_build_object('label', case v_kind when 'pink_slip' then 'Upload the pink slip' when 'endorsement' then 'Upload the OPCF 27 endorsement page'
                                                 else case when b.coverage_option = 2 then 'Confirm your card' else 'Add the policy details' end end,
                                       'path', 'verify' || case when v_kind is not null then '?need=' || v_kind || '#cov-' || v_kind else '#pt-cov' end));
      elsif coalesce((s ->> 'proof_waiting')::boolean, false) then
        i := i || jsonb_build_object('status', 'review', 'reason', null, 'action', null);
      end if;
    elsif i ->> 'key' like 'selfie:%' and i ->> 'status' = 'review'
          and app.sn_upload(p_booking, split_part(i ->> 'key', ':', 2)::uuid, 'licence_front') ->> 'status' = 'approved'
          and app.sn_upload(p_booking, split_part(i ->> 'key', ':', 2)::uuid, 'licence_back') ->> 'status' = 'approved' then
      -- 7793 (REQ-1421): the licence passed, so the selfie holds nothing: field staff match the face at the handover
      i := i || jsonb_build_object('status', 'done', 'reason', null, 'action', null);
    elsif i ->> 'key' like 'licence:%' and i ->> 'status' in ('missing', 'rejected') then
      v_driver := split_part(i ->> 'key', ':', 2);
      u1 := app.sn_upload(p_booking, v_driver::uuid, 'licence_front');
      v_kind := case when u1 is null or u1 ->> 'status' = 'rejected' then 'licence_front' else 'licence_back' end;
      i := i || jsonb_build_object('action', jsonb_build_object('label', i #>> '{action,label}', 'path', 'verify#up-' || v_kind || '-' || v_driver));
    elsif i ->> 'key' like 'selfie:%' and i ->> 'status' in ('missing', 'rejected') then
      i := i || jsonb_build_object('action', jsonb_build_object('label', i #>> '{action,label}', 'path', 'verify#up-selfie-' || split_part(i ->> 'key', ':', 2)));
    end if;
    v_items := v_items || i;
  end loop;
  return jsonb_build_object('items', v_items,
    'done', (select count(*) from jsonb_array_elements(v_items) y where y ->> 'status' = 'done'),
    'total', jsonb_array_length(v_items),
    'complete', not exists (select 1 from jsonb_array_elements(v_items) y where y ->> 'status' <> 'done'));
end $$;

CREATE OR REPLACE FUNCTION app.booking_readiness(p_booking uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
declare
  r jsonb := app.booking_readiness_pre4730(p_booking);
  d booking_drivers;
  s jsonb;
begin
  if r is null then return r; end if;
  select * into d from booking_drivers where booking_id = p_booking and role = 'renter' limit 1;
  if d.id is null then return r || jsonb_build_object('identity_state', 'missing'); end if;
  if d.identity_verified_on is not null then return r || jsonb_build_object('identity_state', 'verified'); end if;
  s := app.licence_status(p_booking, d.driver_id);
  return r || jsonb_build_object('identity_state',
    case when coalesce((s ->> 'verified')::boolean, false) then 'verified'
         when not exists (select 1 from jsonb_array_elements_text(s -> 'missing') m where m in ('licence front', 'licence back', 'selfie with the licence'))
              and ('submitted' in (s ->> 'licence_front', s ->> 'licence_back')
                   -- 7793 (REQ-1421): a selfie waiting beside a passed licence is nothing to check before the car
                   or (s ->> 'selfie' = 'submitted' and not (s ->> 'licence_front' = 'approved' and s ->> 'licence_back' = 'approved'))) then 'in_review'
         when not exists (select 1 from jsonb_array_elements_text(s -> 'missing') m where m in ('licence front', 'licence back', 'selfie with the licence')) then 'verified'
         else 'missing' end,
    'identity_missing', coalesce((select jsonb_agg(m) from jsonb_array_elements_text(s -> 'missing') m), '[]'::jsonb));
end $$;

-- 7793 (REQ-1421): "your licence is approved", once a booking, when no driver's licence is still waiting. A request
-- is not told (nothing is offered yet); it is told the moment the offer goes out.
CREATE OR REPLACE FUNCTION app.licence_tell(p_booking uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
declare b bookings;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null or b.handed_over_at is not null or b.status::text not in ('offered', 'tentative', 'pending_payment', 'confirmed') then return; end if;
  if not exists (select 1 from verification_uploads u where u.booking_id = b.id and u.status = 'approved' and u.auto_approved_at is not null)
     or exists (select 1 from booking_drivers d left join lateral app.id_review_set(b.id, d.driver_id) x on true
                 where d.booking_id = b.id and d.identity_verified_on is null
                   and (select count(*) from verification_uploads u where u.id in (x.front, x.back) and u.status = 'approved') < 2) then return; end if;
  perform app.emit_event('renter_licence_approved', 'booking', b.id,
    jsonb_build_object('booking_id', b.id, 'booking_number', b.booking_number, 'pickup_at', b.pickup_at), 'renter_licence_approved:' || b.id);
end $$;

CREATE OR REPLACE FUNCTION app.licence_tell_on_offer() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$ begin perform app.licence_tell(new.id); return null; end $$;
CREATE TRIGGER bookings_licence_tell AFTER UPDATE OF status ON bookings
  FOR EACH ROW WHEN (old.status::text = 'requested' and new.status::text <> 'requested') EXECUTE FUNCTION app.licence_tell_on_offer();

-- the notice: a copy of the identity notice's settings, with its own words
insert into notification_catalogue
select (jsonb_populate_record(c, jsonb_build_object('code', 'renter_licence_approved', 'subject', 'Your licence is approved',
         'preheader', 'We check it is you when we hand over the car.',
         'trigger_text', 'The website approves every driver''s licence on an offer or a booking (once per booking).',
         'html_file', 'templates/renter_licence_approved.html', 'text_file', 'templates/renter_licence_approved.txt'))).*
  from notification_catalogue c where c.code = 'renter_identity_approved';
insert into message_templates
select (jsonb_populate_record(t, jsonb_build_object('code', 'renter_licence_approved', 'purpose', 'Your licence is approved'))).*
  from message_templates t where t.code = 'renter_identity_approved';
insert into sms_templates
select (jsonb_populate_record(t, jsonb_build_object('code', 'renter_licence_approved', 'label', 'Licence: approved', 'sort_order', t.sort_order + 1,
         'body', 'CarmaCars: your licence is approved for booking {{booking_number}}. We check it is you when we hand over the car. {{link}}'))).*
  from sms_templates t where t.code = 'renter_identity_approved';

-- its link opens the same page as the identity notice
do $patch$
declare r record; n integer := 0;
begin
  for r in select p.oid, pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname = 'app' and p.prokind = 'f' and p.prosrc like '%when ''renter_identity_needed'', ''renter_identity_approved'', ''renter_booking_reminder'' then%' loop
    execute replace(r.def, 'when ''renter_identity_needed'', ''renter_identity_approved'', ''renter_booking_reminder'' then',
                    'when ''renter_identity_needed'', ''renter_identity_approved'', ''renter_licence_approved'', ''renter_booking_reminder'' then');
    n := n + 1;
  end loop;
  if n <> 1 then raise exception '7793: the notice link was found % times, not once', n; end if;
end $patch$;

-- run by the server only
revoke all on function app.licence_tell(uuid), app.licence_tell_on_offer() from public, anon, authenticated;
grant execute on function app.licence_tell(uuid), app.licence_tell_on_offer() to service_role;
