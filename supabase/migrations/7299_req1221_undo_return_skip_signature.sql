-- 7299 (REQ-1221; Dec 18 2026): an Admin undoes a return and skips the signature check (skip_signature true).
-- CC-10293: the renter has the car and paid, but never signed, so Undo the return was refused by the agreement guard
-- (app.booking_signature_guard). The guard already lets an applying Admin override that lists the check 'agreement'
-- through (app.override_skips, 0770). skip_signature opens exactly that one-shot override for this booking, for the
-- undo only, then marks it used. Admins only (booking_undo_return asserts it), a reason is required, logged in the
-- booking history and the audit log. Nothing is sent to the renter.

create function app.booking_undo_return_skip(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings := app.booking_by_ref(p ->> 'booking');
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  o_id uuid;
  r jsonb;
begin
  perform app.assert_admin(p_by);
  if b.id is null then raise exception 'No such booking' using errcode = 'P0002'; end if;
  if v_reason is null or length(v_reason) < 5 then raise exception 'Say why the return is undone (5 characters or more)' using errcode = '22023'; end if;
  insert into booking_overrides (booking_id, action, checks, reason, status, requested_by, decided_by, decided_at)
  values (b.id, 'pickup', array['agreement'], 'Undo the return without the signature: ' || v_reason, 'applying', p_by, p_by, now())
  returning id into o_id;
  perform set_config('app.booking_override', o_id::text, true);
  r := app.booking_undo_return(p_by, p - 'skip_signature');
  perform set_config('app.booking_override', '', true);
  update booking_overrides set status = 'used', used_at = now(), result = r where id = o_id;
  perform app.log_booking_event(b.id, 'handover_override', 'returned', 'on_rent', null,
    format('Back on rent without the renter''s signature (Admin): %s', v_reason), p_by, 'staff',
    jsonb_build_object('override_id', o_id, 'skipped', 'agreement'));
  return r || jsonb_build_object('signature_skipped', true);
end $$;
revoke all on function app.booking_undo_return_skip(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.booking_undo_return_skip(uuid, jsonb) to service_role;

-- the door: booking_undo_return with skip_signature true goes through the skip (a branch added at the top of the live
-- door, as 7112 did: the door is never renamed or wrapped)
create function pg_temp.door_add(p_branch text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || p_branch);
end $f$;
select pg_temp.door_add($b$  if p_call = 'admin_do' and p_name = 'booking_undo_return' and coalesce(p ->> 'skip_signature', '') = 'true' then
    perform app.door_begin(p_user, p_aal);
    return app.booking_undo_return_skip(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
$b$);
