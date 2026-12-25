-- 7669 (REQ-1377, Dec 25: "License and self-approving stuff should be done by you every single time, or aka through the website").
-- The website approves a clear Ontario licence by itself; a person compares the face when the car is handed over (7627).
--   1. Both sides read, the back from its barcode, and app.licence_issue finds nothing wrong (expiry past the return, class, age, name, date of birth,
--      number): front and back are approved at the last read. verification_uploads.auto_approved_at says the website did it, and
--      reviewed_by stays empty, because no person did.
--   2. The selfie is never approved here, so no driver is verified by the website alone. A licence from outside Ontario, one let
--      go by staff, or a booking whose selfie a person has already decided waits for a person as before.
--   3. The booking or the driver changes later and the licence no longer fits (a longer rental, another name): the approval is
--      taken back, and the renter is asked or staff look, as for any other licence.
--   4. A website approval stays on its booking until a person has verified the driver there. A returning driver whose face a person
--      compared before is not asked for it again by the website; staff still look at the licence at the handover.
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

-- What the website goes by, for the approval and for keeping it: Ontario, nothing wrong, every line staff see says Pass, the back read
-- from its barcode (a back without one proves nothing), the printed front and the barcode the same card, and both dates of the front
-- read (a temporary paper is known by them).
create function app.licence_auto_fits(p_booking uuid, p_driver uuid) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  s record;
  fr licence_reads;
  bk licence_reads;
begin
  select * into s from app.id_review_set(p_booking, p_driver);
  select * into fr from licence_reads r where r.upload_id = s.front order by r.created_at desc limit 1;
  select * into bk from licence_reads r where r.upload_id = s.back order by r.created_at desc limit 1;
  if fr.quality is distinct from 'ok' or bk.quality is distinct from 'ok' or bk.source is distinct from 'barcode' then return false; end if;
  if not coalesce(app.licence_is_ontario(bk.issuer), false) or not coalesce(app.licence_is_ontario(coalesce(fr.issuer, bk.issuer)), false) then return false; end if;
  if fr.issued_on is null or fr.expires_on is null then return false; end if;
  if app.licence_issue(p_booking, p_driver) is not null or app.licence_all_pass(app.licence_checks(p_booking, p_driver)) is not true then return false; end if;
  return fr.expires_on is not distinct from bk.expires_on
     and fr.date_of_birth is not distinct from bk.date_of_birth
     and lower(regexp_replace(coalesce(fr.last_name, ''), '[^[:alnum:]]+', '', 'g')) = lower(regexp_replace(coalesce(bk.last_name, ''), '[^[:alnum:]]+', '', 'g'))
     and split_part(lower(btrim(regexp_replace(coalesce(fr.first_name, ''), '[^[:alnum:]]+', ' ', 'g'))), ' ', 1) = split_part(lower(btrim(regexp_replace(coalesce(bk.first_name, ''), '[^[:alnum:]]+', ' ', 'g'))), ' ', 1)
     and (fr.licence_class is null or bk.licence_class is null or upper(btrim(fr.licence_class)) = upper(btrim(bk.licence_class)));
end $$;

-- a person turned down a licence photo of this driver, on any booking
create function app.licence_refused(p_driver uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from verification_uploads u where u.driver_id = p_driver and u.kind in ('licence_front', 'licence_back') and u.status = 'rejected')
$$;

create function app.licence_auto_approve(p_booking uuid, p_driver uuid) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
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
  end if;
  return n > 0;
end $$;

-- the approval is taken back when the licence no longer fits the booking, also after a person matched the face early: the car is not
-- handed over yet, so staff look again
create function app.licence_auto_recheck(p_now timestamptz default now(), p_booking uuid default null, p_driver uuid default null) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  v jsonb;
  n integer := 0;
begin
  for r in select distinct u.booking_id, u.driver_id, b.status::text as status from verification_uploads u
             join bookings b on b.id = u.booking_id
             join booking_drivers d on d.booking_id = u.booking_id and d.driver_id = u.driver_id
            where u.status = 'approved' and u.auto_approved_at is not null and b.handed_over_at is null and (p_booking is null or b.id = p_booking) and (p_driver is null or u.driver_id = p_driver)
              and b.status::text in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed') and b.return_at > p_now loop
    begin   -- one booking that cannot be changed never stops the others
      v := app.licence_issue(r.booking_id, r.driver_id);
      -- a person refused a photo of this driver: never kept. Else a new photo still being read, or a side still to come, says nothing
      -- against the one approved; and it stays while it fits, or while staff let the licence go and nothing else is wrong
      continue when not app.licence_refused(r.driver_id) and (v ->> 'code' in ('waiting', 'missing') or v is null and (app.licence_let_go(r.booking_id, r.driver_id) or app.licence_auto_fits(r.booking_id, r.driver_id)));
      update verification_uploads set status = 'submitted', auto_approved_at = null, reviewed_at = null
       where booking_id = r.booking_id and driver_id = r.driver_id and status = 'approved' and auto_approved_at is not null;
      update booking_drivers set identity_verified_on = null where booking_id = r.booking_id and driver_id = r.driver_id and identity_verified_on is not null;
      perform app.log_booking_event(r.booking_id, 'verification', r.status, r.status, null,
        left('Licence approval taken back: ' || coalesce(v ->> 'why', 'the licence no longer passes every check'), 500), null, 'system',
        jsonb_build_object('driver_id', r.driver_id, 'code', coalesce(v ->> 'code', 'checks')));
      n := n + 1;
    exception when others then raise warning 'licence approval of one booking not checked again: %', sqlstate;
    end;
  end loop;
  return n;
end $$;

-- at once when the dates or the driver change, not at the next sweep
create function app.licence_auto_recheck_now() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_booking uuid := (to_jsonb(new) ->> tg_argv[0])::uuid;
begin
  if exists (select 1 from verification_uploads u where u.booking_id = v_booking and u.auto_approved_at is not null and u.status = 'approved') then
    perform app.licence_auto_recheck(now(), v_booking);
  end if;
  return null;
end $$;
create trigger z_licence_auto_recheck after update of pickup_at, return_at on bookings
  for each row when (old.pickup_at is distinct from new.pickup_at or old.return_at is distinct from new.return_at) execute function app.licence_auto_recheck_now('id');
create trigger z_licence_auto_recheck after update of full_name, date_of_birth on booking_drivers
  for each row when (old.full_name is distinct from new.full_name or old.date_of_birth is distinct from new.date_of_birth) execute function app.licence_auto_recheck_now('booking_id');

-- and when a person refuses a licence photo: the driver's website approvals on every other booking go too, and so does an approval of the
-- same file on a booking that reused it (licence_reuse), with the verification that stood on it
create function app.licence_refused_now() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record;
begin
  perform app.licence_auto_recheck(now(), null, new.driver_id);
  for r in update verification_uploads u set status = 'submitted', auto_approved_at = null, reviewed_by = null, reviewed_at = null
             from bookings b
            where b.id = u.booking_id and u.id <> new.id and u.driver_id = new.driver_id and u.document_id = new.document_id and u.status = 'approved'
              and b.handed_over_at is null and b.status::text in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed')
        returning u.booking_id, b.status::text as status loop
    update booking_drivers set identity_verified_on = null where booking_id = r.booking_id and driver_id = new.driver_id and identity_verified_on is not null;
    perform app.log_booking_event(r.booking_id, 'verification', r.status, r.status, null, 'Licence approval taken back: the same photo was refused on another booking', null, 'system',
      jsonb_build_object('driver_id', new.driver_id, 'code', 'refused'));
  end loop;
  return null;
end $$;
create trigger verification_uploads_z_refused after update of status on verification_uploads
  for each row when (new.status = 'rejected' and old.status <> 'rejected' and new.driver_id is not null and new.kind in ('licence_front', 'licence_back'))
  execute function app.licence_refused_now();

-- taking a verification back is no change of driver: the rule about drivers of 18 to 20 must not stop it
select pg_temp.patch_fn('app.guard_booking_driver()'::regprocedure, $o$begin
  select v.allows_18_to_20$o$, $n$begin
  if tg_op = 'UPDATE' and old.identity_verified_on is not null and new.identity_verified_on is null
     and new.age_band is not distinct from old.age_band and new.booking_id = old.booking_id and new.driver_id is not distinct from old.driver_id then return new; end if;   -- 7669
  select v.allows_18_to_20$n$);

-- a photo waiting on this booking is waiting: an approval on another booking stands in only for a photo that was never sent here (the
-- same file approved by a person elsewhere is approved here too, verification_upload_follow)
select pg_temp.patch_fn('app.booking_driver_verify_sync(uuid)'::regprocedure,
  $o$when u.status = 'rejected' then false else null end$o$, $n$else false end$n$);

-- a website approval counts for another booking of the driver only once a person verified the driver on the booking it was made for
select pg_temp.patch_fn('app.driver_licence_approved_for(uuid,uuid)'::regprocedure,
  $o$u.status = 'approved' and u.kind in$o$,
  $n$u.status = 'approved'
             and (u.auto_approved_at is null or exists (select 1 from booking_drivers x where x.booking_id = u.booking_id and x.driver_id = u.driver_id and x.identity_verified_on is not null))   -- 7669
             and u.kind in$n$);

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

-- 5. customer service calls the renter, also when the person at the handover may not approve it (7627 made that an Admin's)
select pg_temp.patch_fn('app.field_licence_approve_all(uuid,jsonb)'::regprocedure,
  $o$(v_refused -> 0 ->> 'message') || '. The renter is at the handover. Decide it: open the booking, Documents.',$o$,
  $n$replace(v_refused -> 0 ->> 'message', '. Only an Admin can allow it: call the office', '') || '. The renter is at the handover. Call them now: they send a licence that can be used, or add a main driver who has one. The car is not released with this licence.',$n$);
select pg_temp.patch_fn('app.field_licence_approve_all(uuid,jsonb)'::regprocedure,
  $o$p_queue => 'admin', p_dedupe => 'licence_exception:' || b.id || ':refused'$o$,
  $n$p_queue => 'cs', p_dedupe => 'licence_exception:' || b.id || ':refused'$n$);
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

revoke all on function app.licence_auto_fits(uuid, uuid), app.licence_auto_approve(uuid, uuid), app.licence_auto_recheck(timestamptz, uuid, uuid), app.licence_auto_recheck_now(), app.licence_refused(uuid), app.licence_refused_now() from public, anon, authenticated;
grant execute on function app.licence_auto_fits(uuid, uuid), app.licence_auto_approve(uuid, uuid), app.licence_auto_recheck(timestamptz, uuid, uuid), app.licence_auto_recheck_now(), app.licence_refused(uuid), app.licence_refused_now() to service_role;
