-- REQ-1434: a renter whose licence is from outside Ontario is moved to additional driver until an Ontario main driver is
-- added (release 0602). The rental agreement then listed the same person twice (renter and additional driver), and the
-- renter line said "Licence still needed: driver". One person is one signer; the renter line shows their own licence and
-- says why the booking still waits.
create or replace function app.renter_own_driver(p_booking uuid) returns uuid
    language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select from_driver_id from booking_primary_swaps where booking_id = p_booking and state in ('needed', 'resolved') order by created_at limit 1
$$;
revoke all on function app.renter_own_driver(uuid) from public;

-- the moved renter signs once, as the renter: that signature is also their acceptance as a driver (no car goes out while a
-- driver has not accepted)
create or replace function app.moved_renter_accept(p_booking uuid) returns void
    language sql security definer set search_path to 'public', 'app', 'pg_temp' as $$
  update booking_drivers d set signature_record_id = g.signature_record_id, accepted_at = g.signed_at
    from booking_primary_swaps w, rental_agreements a, rental_agreement_signers g
   where w.booking_id = p_booking and w.from_driver_id = d.driver_id and d.booking_id = p_booking and d.role = 'additional'
     and d.accepted_at is null and a.booking_id = p_booking and a.status <> 'voided' and g.agreement_id = a.id
     and g.signer_role = 'renter' and g.signed_at is not null and g.signature_record_id is not null
     -- the signature is this driver's own: the line names them, or names nobody and they are the renter first moved
     and (g.driver_id = d.driver_id or (g.driver_id is null and d.driver_id = app.renter_own_driver(p_booking)
          and exists (select 1 from bookings b where b.id = p_booking and b.owner_use_for is distinct from 'other')))
$$;
create or replace function app.moved_renter_accept_trg() returns trigger
    language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if tg_table_name = 'booking_primary_swaps' then perform app.moved_renter_accept(new.booking_id);
  else perform app.moved_renter_accept((select a.booking_id from rental_agreements a where a.id = new.agreement_id));
  end if;
  return null;
end $$;
revoke all on function app.moved_renter_accept(uuid), app.moved_renter_accept_trg() from public;

create or replace function app.agreement_signer_primary_swap() returns trigger
    language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  w booking_primary_swaps;
  v_booking uuid;
  v_bd uuid;
begin
  select booking_id into v_booking from rental_agreements where id = new.agreement_id;
  -- the moved renter already signs as the renter
  if new.signer_role = 'additional_driver' and exists (select 1 from booking_primary_swaps x
       where x.booking_id = v_booking and x.state = 'needed' and x.from_driver_id = new.driver_id and x.to_driver_id is null) then
    return null;
  end if;
  select * into w from booking_primary_swaps where booking_id = v_booking and state in ('needed', 'resolved') and to_driver_id is not null
   order by created_at desc limit 1;
  if w.id is null then return new; end if;
  if new.signer_role = 'renter' and new.driver_id is distinct from w.from_driver_id then
    select id into v_bd from booking_drivers where booking_id = v_booking and driver_id = w.from_driver_id;
    new.booking_driver_id := v_bd; new.driver_id := w.from_driver_id;
    if not exists (select 1 from rental_agreement_signers x where x.agreement_id = new.agreement_id and x.driver_id = w.to_driver_id) then
      insert into rental_agreement_signers (agreement_id, signer_role, booking_driver_id, driver_id, signer_name, signer_email, is_primary_driver)
      select new.agreement_id, 'additional_driver', bd.id, bd.driver_id, bd.full_name, dv.email, true
        from booking_drivers bd join drivers dv on dv.id = bd.driver_id where bd.booking_id = v_booking and bd.driver_id = w.to_driver_id;
    end if;
  elsif new.signer_role = 'additional_driver' and new.driver_id = w.from_driver_id then
    return null;
  elsif new.signer_role = 'additional_driver' and new.driver_id = w.to_driver_id then
    new.is_primary_driver := true;
    if exists (select 1 from rental_agreement_signers x where x.agreement_id = new.agreement_id and x.driver_id = w.to_driver_id) then return null; end if;
  end if;
  return new;
end $$;

-- the person is the main driver again (let go, undone, or an Ontario licence after all): their unsigned second line goes
create or replace function app.agreement_drop_second_line() returns trigger
    language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  delete from rental_agreement_signers g using rental_agreements a
   where g.agreement_id = a.id and a.booking_id = new.booking_id and a.status in ('open', 'signed')
     and g.signer_role = 'additional_driver' and not g.is_primary_driver and g.signed_at is null and g.driver_id = new.driver_id;
  if found then perform app.manual_agreement_complete(new.booking_id); end if;
  return null;
end $$;
revoke all on function app.agreement_drop_second_line() from public;

-- the same clean-up for the lines already made. Only where the renter has still to sign, so nothing is completed or sent
-- by this release: the agreement completes on its normal path when they sign.
do $$
declare r record;
begin
  delete from rental_agreement_signers g using rental_agreements a, booking_drivers d
   where g.agreement_id = a.id and a.status = 'open' and d.booking_id = a.booking_id and d.driver_id = g.driver_id
     and g.signer_role = 'additional_driver' and not g.is_primary_driver and g.signed_at is null
     and exists (select 1 from rental_agreement_signers x where x.agreement_id = a.id and x.signer_role = 'renter' and x.signed_at is null
                   and (x.driver_id is null or x.driver_id = g.driver_id))
     and (d.role = 'renter' or exists (select 1 from booking_primary_swaps w
            where w.booking_id = a.booking_id and w.state = 'needed' and w.from_driver_id = g.driver_id and w.to_driver_id is null));
  for r in select distinct booking_id from booking_primary_swaps loop
    begin perform app.moved_renter_accept(r.booking_id);
    exception when others then raise warning '7810 accept %: %', r.booking_id, sqlerrm; end;
  end loop;
exception when others then raise warning '7810 clean-up: %', sqlerrm;
end $$;

-- "Sign now on this device": the renter line shows the renter's own licence, and why the booking still waits
create or replace function app.in_person_signing_pre5280(p_by uuid, p_booking uuid) returns jsonb
    language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  b bookings;
  a rental_agreements;
  w booking_primary_swaps;
  v_own uuid;
begin
  if not app.user_may_handover(p_by) then raise exception 'Not permitted' using errcode = '42501'; end if;
  select * into b from bookings where id = p_booking;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  select * into a from rental_agreements where booking_id = b.id and status in ('open', 'signed', 'completed') order by opened_at desc limit 1;
  if app.agreement_period_to_make(b.id) is not null then a := null; end if;   -- 7786: the one there is for earlier days: prepare the next
  select * into w from booking_primary_swaps where booking_id = b.id and state = 'needed' and to_driver_id is null;
  -- an owner booking for someone else: the renter line is not a driver, so no one's licence is shown on it
  v_own := case when b.owner_use_for is distinct from 'other' then app.renter_own_driver(b.id) end;
  return jsonb_build_object(
    'booking_id', b.id, 'booking_number', b.booking_number, 'status', b.status, 'renter_user_id', (select r.user_id from renters r where r.id = b.renter_id),
    'renter_mobile', (select coalesce(r.mobile, u.phone) from renters r left join users u on u.id = r.user_id where r.id = b.renter_id),
    'renter_email', (select coalesce(r.email, u.email) from renters r left join users u on u.id = r.user_id where r.id = b.renter_id),
    'added', app.booking_added_live(b), 'paid_unsigned', app.booking_paid_unsigned(b), 'link_due', app.booking_link_due(b),
    'agreement', case when a.id is not null then jsonb_build_object('id', a.id, 'status', a.status, 'document_id', a.document_id, 'document_sha256', a.document_sha256,
                    'agreement_number', a.agreement_number) end,
    'companion', (select jsonb_build_object('status', c.status, 'document_id', c.document_id, 'document_sha256', c.document_sha256)
                    from rental_agreement_companions c where c.rental_agreement_id = a.id and c.status <> 'superseded' limit 1),
    'signers', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'role', g.signer_role, 'name', g.signer_name, 'signed_at', g.signed_at,
                     'driver_id', coalesce(g.driver_id, case when g.signer_role = 'renter' then v_own end),
                     'in_person', (select s.collected_in_person_by is not null from signature_records s where s.id = g.signature_record_id),
                     'outside_ontario', case when g.signer_role = 'renter' then w.issuer end,
                     'licence', app.licence_status(b.id, coalesce(g.driver_id, case when g.signer_role = 'renter' then v_own end)))
                   order by g.signer_role desc, g.signer_name)
                   from rental_agreement_signers g where g.agreement_id = a.id and g.signer_role in ('renter', 'additional_driver')), '[]'::jsonb));
end $$;

-- REQ-1437: a staff member or Admin confirmed the signer's name and saw the original licence while they signed in person.
-- That is the face match: the waiting licence and selfie photos are approved, with who and when. An expired licence, a
-- class, age, province or name problem still waits for a person; a photo still being read or that the reader could not use does not (the original
-- was seen). It never stops the signing.
create or replace function app.in_person_face_match(p_by uuid, p_booking uuid, p_driver uuid) returns integer
    language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  u record;
  n integer := 0;
  v_code text := app.licence_issue(p_booking, p_driver) ->> 'code';
  v_admin boolean := app.user_is_admin(p_by);
begin
  if p_driver is null or coalesce(v_code, '') not in ('', 'waiting', 'unread', 'front_photo', 'back_photo') then return 0; end if;
  -- licence_issue names only the first problem: nothing the site did read may be wrong
  if exists (select 1 from jsonb_array_elements(app.licence_checks(p_booking, p_driver)) c where c ->> 'ok' = 'false' and c ->> 'key' <> 'photo'
              and not (c ->> 'key' in ('expiry', 'ontario_primary') and app.licence_let_go(p_booking, p_driver))) then return 0; end if;
  -- licence_issue stops before its name and temporary-paper checks for those four: a name read on a photo of this driver
  -- must be theirs (first and last), no read may say someone else, and a temporary paper waits for a person
  if not exists (select 1 from licence_reads r join booking_drivers bd on bd.booking_id = r.booking_id and bd.driver_id = r.driver_id
                  where r.booking_id = p_booking and r.driver_id = p_driver and r.first_name is not null and r.last_name is not null)
     or exists (select 1 from licence_reads r join booking_drivers bd on bd.booking_id = r.booking_id and bd.driver_id = r.driver_id
                 cross join lateral (select ' ' || lower(btrim(regexp_replace(coalesce(bd.full_name, ''), '[^[:alnum:]]+', ' ', 'g'))) || ' ' as full_name) n
                 where r.booking_id = p_booking and r.driver_id = p_driver
                   and ((r.first_name is not null and position(' ' || split_part(lower(btrim(regexp_replace(r.first_name, '[^[:alnum:]]+', ' ', 'g'))), ' ', 1) || ' ' in n.full_name) = 0)
                     or (r.last_name is not null and position(' ' || lower(btrim(regexp_replace(r.last_name, '[^[:alnum:]]+', ' ', 'g'))) || ' ' in n.full_name) = 0)
                     or r.expires_on - r.issued_on < 100)) then return 0; end if;
  if not v_admin then
    perform set_config('app.field_as_cs', p_by::text, true);
    perform set_config('app.review_role', 'field', true);
  end if;
  for u in select x.id from app.doc_review_pending(p_booking, array['licence_front', 'licence_back', 'selfie']) x
             join verification_uploads w on w.id = x.id and w.driver_id = p_driver loop
    begin
      perform app.review_verification_upload(u.id, p_by, true, null);
      n := n + 1;
    exception when others then raise warning 'in_person_face_match %: %', u.id, sqlerrm;
    end;
  end loop;
  perform set_config('app.field_as_cs', '', true);
  perform set_config('app.review_role', '', true);
  if n > 0 then perform app.log_door_id(p_booking, p_by, 'match'); end if;
  return n;
end $$;
revoke all on function app.in_person_face_match(uuid, uuid, uuid) from public;

create or replace function app.sign_in_person(p_by uuid, p jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'app', 'pg_temp'
    AS $$
declare
  b bookings;
  a rental_agreements;
  g rental_agreement_signers;
  c rental_agreement_companions;
  v_rec uuid;
  v_id jsonb := coalesce(p -> 'identity', '{}'::jsonb);
  v_name text;
begin
  if not app.user_may_handover(p_by) then
    raise exception 'Only an Admin, Fleet, Sales, Customer service or field staff collect a signature in person' using errcode = '42501';
  end if;
  select * into b from bookings where id = (p ->> 'booking')::uuid;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if app.user_is_field(p_by) and not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'fleet', 'sales', 'cs'))
     and not exists (select 1 from field_jobs j where j.booking_id = b.id and j.assigned_to = p_by and j.status <> 'cancelled') then
    raise exception 'Collect a signature on a booking of one of your jobs' using errcode = '42501';
  end if;
  select * into g from rental_agreement_signers where id = (p ->> 'signer')::uuid;
  select * into a from rental_agreements where id = g.agreement_id;
  if g.id is null or a.booking_id is distinct from b.id or g.signer_role not in ('renter', 'additional_driver') then
    raise exception 'That signer is not on this booking''s agreement' using errcode = '22023';
  end if;
  if not coalesce((v_id ->> 'name_confirmed')::boolean, false) or not coalesce((v_id ->> 'licence_seen')::boolean, false) then
    raise exception 'Confirm the signer''s name and that you saw their original licence' using errcode = '23514';
  end if;
  if g.signer_role = 'renter' and a.status = 'open' then
    select * into c from rental_agreement_companions where rental_agreement_id = a.id and status = 'open' for update;
    if c.id is not null and lower(btrim(coalesce(p ->> 'companion_sha', ''))) is distinct from c.document_sha256 then
      raise exception 'The Blind Spot rental agreement changed since this page was opened. Reload the page and sign again' using errcode = '40001';
    end if;
  end if;
  perform set_config('app.in_person', jsonb_build_object('by', p_by, 'device', coalesce(nullif(btrim(p ->> 'device'), ''), p ->> 'user_agent'),
    'identity', jsonb_build_object('name_confirmed', true, 'licence_seen', true, 'licence_on_file', (app.licence_status(b.id, g.driver_id) ->> 'complete')::boolean))::text, true);
  v_rec := app.record_signature(a.signature_request_id, g.id, p ->> 'typed_name', p ->> 'drawn', nullif(p ->> 'ip', '')::inet, p ->> 'user_agent',
                                p ->> 'consent_text', p ->> 'sha', p -> 'consents');
  perform set_config('app.in_person', '', true);
  if c.id is not null then
    update rental_agreement_companions set status = 'signed', renter_signed_at = now(), renter_record_id = v_rec where id = c.id;
  end if;
  -- REQ-1437: the staff member saw the person and the original licence: that is the match, never asked for again
  -- only the person who signed: a line with no driver of its own (an owner booking for someone else) matches nobody
  perform app.in_person_face_match(p_by, b.id, coalesce(g.driver_id,
    case when g.signer_role = 'renter' and b.owner_use_for is distinct from 'other' then app.renter_own_driver(b.id) end));
  select full_name into v_name from users where id = p_by;
  perform app.log_booking_event(b.id, 'signed_in_person', b.status::text, b.status::text, null,
    format('%s signed in person, collected by %s', g.signer_name, coalesce(v_name, 'staff')), p_by, 'staff',
    jsonb_build_object('signer_id', g.id, 'signer_role', g.signer_role, 'signature_record_id', v_rec));
  return jsonb_build_object('signature_record_id', v_rec, 'signer_role', g.signer_role, 'agreement_status', (select status from rental_agreements where id = a.id));
end $$;

-- the triggers last: each one locks its table until the file ends
drop trigger if exists moved_renter_accept on public.rental_agreement_signers;
create trigger moved_renter_accept after update of signed_at on public.rental_agreement_signers for each row
  when (old.signed_at is null and new.signed_at is not null and new.signer_role = 'renter') execute function app.moved_renter_accept_trg();
drop trigger if exists moved_renter_accept on public.booking_primary_swaps;
create trigger moved_renter_accept after insert on public.booking_primary_swaps for each row execute function app.moved_renter_accept_trg();
drop trigger if exists agreement_drop_second_line on public.booking_drivers;
create trigger agreement_drop_second_line after update of role on public.booking_drivers for each row
  when (old.role = 'additional' and new.role = 'renter') execute function app.agreement_drop_second_line();
grant execute on function app.moved_renter_accept(uuid), app.moved_renter_accept_trg(), app.agreement_drop_second_line(), app.in_person_face_match(uuid, uuid, uuid), app.renter_own_driver(uuid) to service_role;
