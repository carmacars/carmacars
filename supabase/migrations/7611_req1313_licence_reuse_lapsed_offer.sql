-- 7611 (REQ-1312, REQ-1313, Dec 24):
--   1. A returning renter was asked for the same licence photos on every new booking. The reuse of an earlier licence (0130) sat behind
--      the setting "licence before payment", which has been off since 3420, so it never ran again. It now runs whenever the licence is
--      required, as 0130 wrote it (same driver, both sides, not rejected, not deleted, valid past the return). What may stop an
--      acceptance does not change. A booking that already had a licence photo of this driver, a rejected one included, reuses nothing:
--      a licence staff refused never comes back by itself.
--   2. "Ask to reopen this offer" was refused ("not expired") between the minute the offer ended and the next run of the offers job.
--      The offers that are due are now ended first, with the job's own function.
--   3. The page asks again when the answer to "is my file saved?" is lost on the way. The same file (the same storage key, by the same
--      person) is now registered once: the second ask gets the first answer, never a second document.
-- No row is changed here: both act when a renter opens or asks.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7611: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.licence_gate(uuid)'::regprocedure,
$o$or not coalesce((app.settings()).booking_licence_required, true)
     or not coalesce((app.settings()).booking_licence_before_payment, false) then$o$,
$n$or not coalesce((app.settings()).booking_licence_required, true) then$n$);
select pg_temp.patch_fn('app.licence_gate(uuid)'::regprocedure,
$o$  perform app.licence_reuse(b.id, v_driver, null);
$o$,
$n$  if b.status::text in ('requested', 'offered', 'pending_payment', 'confirmed') then perform app.licence_reuse(b.id, v_driver, null); end if;
  if not coalesce((app.settings()).booking_licence_before_payment, false) then return '{}'; end if;
$n$);

select pg_temp.patch_fn('public.server_renter_ask_reopen(text,uuid,timestamptz)'::regprocedure,
$o$  if b.status <> 'expired' then raise$o$,
$n$  if b.status = 'offered' and b.offer_expires_at <= now() then
    perform app.expire_offers();
    select * into b from bookings where id = b.id;
  end if;
  if b.status <> 'expired' then raise$n$);

select pg_temp.patch_fn('app.licence_reuse(uuid,uuid,uuid)'::regprocedure,
$o$ and x.kind in ('licence_front', 'licence_back')
               and x.status in ('submitted', 'approved')) then$o$,
$n$ and x.kind in ('licence_front', 'licence_back')) then$n$);

select pg_temp.patch_fn('public.renter_register_upload(uuid,uuid,text,text,text,text,text,uuid,jsonb)'::regprocedure,
$o$begin
  if p_kind = 'coverage_proof'$o$,
$n$begin
  perform pg_advisory_xact_lock(hashtextextended(p_storage_path, 7611));
  if exists (select 1 from documents d where d.booking_id = p_booking and d.storage_path = p_storage_path and d.uploaded_by = p_by) then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  if p_kind = 'coverage_proof'$n$);
select pg_temp.patch_fn('app.owner_register_document(uuid,uuid,text,text,text,text)'::regprocedure,
$o$begin
  if p_kind not in$o$,
$n$begin
  perform pg_advisory_xact_lock(hashtextextended(p_path, 7611));
  select d.id into v_id from documents d where d.vehicle_id = p_vehicle and d.storage_path = p_path and d.uploaded_by = p_by limit 1;
  if v_id is not null then return v_id; end if;
  if p_kind not in$n$);
select pg_temp.patch_fn('app.staff_document_register(uuid,jsonb)'::regprocedure,
$o$  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
$o$,
$n$  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  select d.id into v_doc from documents d where d.booking_id = b.id and d.storage_path = p ->> 'path' and d.uploaded_by = p_by limit 1;
  if v_doc is not null then return jsonb_build_object('ok', true, 'document_id', v_doc); end if;
$n$);
