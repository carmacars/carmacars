-- 7669 (REQ-1377, Dec 25: "License and self-approving stuff should be done by you every single time, or aka through the website").
-- The website approves a clear Ontario licence by itself; a person compares the face when the car is handed over (7627).
--   1. Both sides read, and app.licence_issue finds nothing wrong (expiry past the return, class, age, name, date of birth,
--      number): front and back are approved at the last read. verification_uploads.auto_approved_at says the website did it, and
--      reviewed_by stays empty, because no person did.
--   2. The selfie is never approved here, so no driver is verified by the website alone. A licence from outside Ontario, one let
--      go by staff, or a booking whose selfie a person has already decided waits for a person as before.
--   3. The booking or the driver changes later and the licence no longer fits (a longer rental, another name): the approval is
--      taken back, and the renter is asked or staff look, as for any other licence.
--   4. A website approval stays on its booking: another booking of the driver has its own dates, so it gets its own check.
--   5. A licence that may not drive is not an Admin's question any more: customer service calls the renter. Only a face that does
--      not match stays with an Admin (7627).
-- The switch is the setting that was there since 0602 (Settings, Program settings): it is turned on here.
-- No applied migration is edited: functions are patched from their live text. SCHEMA_MARKER 7669.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7669: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

update program_settings set licence_auto_approve = true where not licence_auto_approve;

alter table verification_uploads add column auto_approved_at timestamptz;
comment on column verification_uploads.auto_approved_at is 'The website approved this licence photo by itself (REQ-1377): no person reviewed it';
alter table verification_uploads drop constraint verification_uploads_check2;
alter table verification_uploads add constraint verification_uploads_check2 check (status <> 'approved' or reviewed_by is not null or auto_approved_at is not null);
alter table verification_uploads add constraint verification_uploads_auto check (auto_approved_at is null or (status in ('approved', 'replaced') and kind in ('licence_front', 'licence_back')));

create function app.licence_auto_approve(p_booking uuid, p_driver uuid) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  s record;
  fr licence_reads;
  bk licence_reads;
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
  select * into fr from licence_reads r where r.upload_id = s.front order by r.created_at desc limit 1;
  select * into bk from licence_reads r where r.upload_id = s.back order by r.created_at desc limit 1;
  if bk.quality is distinct from 'ok' then return false; end if;
  -- the same province the checks go by: the barcode, else the front
  if not coalesce(app.licence_is_ontario(coalesce(case when bk.source = 'barcode' then bk.issuer end, fr.issuer)), false) then return false; end if;
  if app.licence_issue(b.id, p_driver) is not null then return false; end if;
  -- and every line staff see says Pass (front and back the same licence, also when the back was read without its barcode)
  if not app.licence_all_pass(app.licence_checks(b.id, p_driver)) then return false; end if;
  -- the printed front and the barcode say the same: licence_issue goes by the barcode, so a card whose front says otherwise is a person's to look at
  if bk.source = 'barcode' and (
       (fr.expires_on is distinct from bk.expires_on)
    or (fr.date_of_birth is distinct from bk.date_of_birth)
    or lower(regexp_replace(coalesce(fr.last_name, ''), '[^[:alnum:]]+', '', 'g')) <> lower(regexp_replace(coalesce(bk.last_name, ''), '[^[:alnum:]]+', '', 'g'))
    or split_part(lower(btrim(regexp_replace(coalesce(fr.first_name, ''), '[^[:alnum:]]+', ' ', 'g'))), ' ', 1) <> split_part(lower(btrim(regexp_replace(coalesce(bk.first_name, ''), '[^[:alnum:]]+', ' ', 'g'))), ' ', 1)
    or (fr.licence_class is not null and upper(btrim(fr.licence_class)) <> upper(btrim(coalesce(bk.licence_class, fr.licence_class))))) then return false; end if;
  update verification_uploads set status = 'approved', auto_approved_at = now(), reviewed_by = null, reviewed_at = now(), reject_reason = null
   where id in (s.front, s.back) and status = 'submitted';
  get diagnostics n = row_count;
  if n > 0 then
    perform app.log_booking_event(b.id, 'licence_auto_approved', b.status::text, b.status::text, null,
      'Licence approved by the website: every check passed. The face is compared at the handover', null, 'system', jsonb_build_object('driver_id', p_driver));
  end if;
  return n > 0;
end $$;

-- the approval is taken back when the licence no longer fits the booking
create function app.licence_auto_recheck(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  v jsonb;
  n integer := 0;
begin
  for r in select distinct u.booking_id, u.driver_id, b.status::text as status from verification_uploads u
             join bookings b on b.id = u.booking_id
             join booking_drivers d on d.booking_id = u.booking_id and d.driver_id = u.driver_id
            where u.status = 'approved' and u.auto_approved_at is not null and d.identity_verified_on is null and b.handed_over_at is null
              and b.status::text in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed') and b.return_at > p_now loop
    v := app.licence_issue(r.booking_id, r.driver_id);
    -- a new photo still being read, or a side still to come, says nothing against the one approved
    continue when v is null or v ->> 'code' in ('waiting', 'missing');
    update verification_uploads set status = 'submitted', auto_approved_at = null, reviewed_at = null
     where booking_id = r.booking_id and driver_id = r.driver_id and status = 'approved' and auto_approved_at is not null;
    perform app.log_booking_event(r.booking_id, 'verification', r.status, r.status, null, left('Licence approval taken back: ' || (v ->> 'why'), 500), null, 'system',
      jsonb_build_object('driver_id', r.driver_id, 'code', v ->> 'code'));
    n := n + 1;
  end loop;
  return n;
end $$;

-- 1. at each read
do $$
declare
  d text := pg_get_functiondef('app.licence_read_record(jsonb)'::regprocedure);
  a integer := position('  -- Approve automatically when every check passes (off by default)' in d);
  z integer := position('  return jsonb_build_object(''id'', r.id, ''quality''' in d);
begin
  if a = 0 or z <= a then raise exception '7669: the automatic approval was not found in licence_read_record'; end if;
  d := left(d, a - 1) || '  v_auto := app.licence_auto_approve(v_b, v_d);   -- 7669' || chr(10) || substr(d, z);
  execute replace(d, '  v_approver uuid;' || chr(10), '');
end $$;

-- and every sweep: what became clear or unclear without a new read (the driver's name corrected, the dates changed)
select pg_temp.patch_fn('app.licence_ask_sweep(timestamptz)'::regprocedure,
  $o$  for r in select b.id, b.booking_number, b.status::text as status$o$,
  $n$  perform app.licence_auto_recheck(p_now);   -- 7669
  for r in select b.id, b.booking_number, b.status::text as status$n$);
select pg_temp.patch_fn('app.licence_ask_sweep(timestamptz)'::regprocedure,
  $o$    continue when v is null;$o$,
  $n$    if v is null then perform app.licence_auto_approve(r.id, r.driver_id); continue; end if;   -- 7669$n$);

-- 2, 4. a website approval verifies nobody and does not travel to another booking
select pg_temp.patch_fn('app.verification_upload_follow()'::regprocedure,
  $o$or new.driver_id is null then return new; end if;$o$,
  $n$or new.driver_id is null or new.auto_approved_at is not null then return new; end if;   -- 7669$n$);
select pg_temp.patch_fn('app.verification_upload_verify_sync()'::regprocedure,
  $o$  if new.status = 'approved' and$o$,
  $n$  if new.auto_approved_at is null and new.status = 'approved' and$n$);
select pg_temp.patch_fn('app.licence_reuse(uuid,uuid,uuid)'::regprocedure,
  $o$u.kind, u.document_id, u.status, v_iv, coalesce(p_by, u.uploaded_by), now(), u.reviewed_by, u.reviewed_at)$o$,
  $n$u.kind, u.document_id, case when u.auto_approved_at is not null and (src.status <> 'verified' or src.verified_by is null) then 'submitted' else u.status end, v_iv, coalesce(p_by, u.uploaded_by), now(),
            case when u.auto_approved_at is not null then case when src.status = 'verified' then src.verified_by end else u.reviewed_by end, u.reviewed_at)   -- 7669: verified by a person at the handover$n$);

-- a person who sees something wrong rejects it, as any other photo
select pg_temp.patch_fn('app.review_verification_upload_pre0071(uuid,uuid,boolean,text)'::regprocedure,
  $o$  if u.status <> 'submitted' then$o$,
  $n$  if u.status <> 'submitted' and not (u.status = 'approved' and u.auto_approved_at is not null and p_approve is false) then   -- 7669$n$);
select pg_temp.patch_fn('app.review_verification_upload_pre0071(uuid,uuid,boolean,text)'::regprocedure,
  $o$         reviewed_by = p_by, reviewed_at = now()$o$, $n$         reviewed_by = p_by, reviewed_at = now(), auto_approved_at = null$n$);
select pg_temp.patch_fn(f, $o$'status', u.status, 'uploaded_at', u.uploaded_at,$o$, $n$'status', u.status, 'by_site', u.auto_approved_at is not null, 'uploaded_at', u.uploaded_at,$n$)
  from unnest(array['app.field_licence_read(uuid,jsonb)', 'app.doc_review_read_pre0169(uuid,jsonb)', 'app.sales_licence_read(uuid,jsonb)']::regprocedure[]) f;

-- 5. customer service calls the renter
select pg_temp.patch_fn('app.licence_ask_sweep(timestamptz)'::regprocedure,
  $o$p_title => format('%s: allow this licence or not?', r.booking_number)$o$,
  $n$p_title => format('%s: this licence cannot be used, call the renter', r.booking_number)$n$);
do $$
declare
  d text := pg_get_functiondef('app.licence_ask_sweep(timestamptz)'::regprocedure);
  a integer := position('p_detail => format(''%s. Driver: %s. Pickup %s. The renter was asked' in d);
  z integer := position('p_booking => r.id, p_vehicle => r.vehicle_id' in d);
begin
  if a = 0 or z <= a then raise exception '7669: the To do text was not found in licence_ask_sweep'; end if;
  d := left(d, a - 1) || $n$p_detail => format('%s. Driver: %s. Pickup %s. The renter was asked and nothing better came. Call them: they send a licence that can be used, or add a main driver who has one. The car is not released with this licence.', v ->> 'why', r.full_name, app.fmt_at(r.pickup_at)),
        $n$ || substr(d, z);
  if position($o$p_priority => 'urgent', p_queue => 'admin',$o$ in d) = 0 then raise exception '7669: the queue was not found in licence_ask_sweep'; end if;
  execute replace(d, $o$p_priority => 'urgent', p_queue => 'admin',$o$, $n$p_priority => 'urgent', p_queue => 'cs',$n$);
end $$;

-- who approved it, where staff read the ID check
select pg_temp.patch_fn('app.comms_id_check(uuid,uuid,jsonb)'::regprocedure,
  $o$'reviewed_by', app.comms_staff_name(u.reviewed_by),$o$,
  $n$'reviewed_by', case when u.auto_approved_at is not null then 'the website' else app.comms_staff_name(u.reviewed_by) end,$n$);

alter table program_settings alter column licence_auto_approve set default true;

revoke all on function app.licence_auto_approve(uuid, uuid), app.licence_auto_recheck(timestamptz) from public, anon, authenticated;
grant execute on function app.licence_auto_approve(uuid, uuid), app.licence_auto_recheck(timestamptz) to service_role;
