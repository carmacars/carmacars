-- 7465 (REQ-1312, REQ-1313, Dec 24):
--   1. A returning renter was asked for the same licence photos on every new booking. The reuse of an earlier licence (0130) sat behind
--      the setting "licence before payment", which has been off since 3420, so it never ran again. It now runs whenever the licence is
--      required, as 0130 wrote it (same driver, both sides, not rejected, not deleted, valid past the return). What may stop an
--      acceptance does not change.
--   2. "Ask to reopen this offer" was refused ("not expired") between the minute the offer ended and the next run of the offers job.
--      The offers that are due are now ended first, with the job's own function.
-- No row is changed here: both act when a renter opens or asks.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7465: the text to change was not found in %', p_fn; end if;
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
