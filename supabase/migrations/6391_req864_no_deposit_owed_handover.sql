-- 6391 (REQ-864, Dec 11 2026): a booking with a $0 deposit can be given the Admin's deposit waiver, so its pickup can be
-- recorded. CC-10821 (deposit 0, paid, car with the renter since Dec 3) could not be recorded: the handover guard
-- (app.booking_app_before, 0019) keeps its rule that a car leaves only with a deposit taken or an Admin's waiver, even
-- when the deposit is 0, but app.deposit_waive (5575, the Admin screen and the connector's waive_deposit) refused a
-- booking whose deposit is 0 ("has no deposit to waive"). Now it records the whole-deposit waiver with the reason.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6391: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.deposit_waive(uuid,jsonb)'::regprocedure,
  $o$  if b.booking_type = 'owner' or coalesce(b.deposit_cents, 0) <= 0 then raise exception 'Booking % has no deposit to waive', b.booking_number using errcode = '23514'; end if;
  if b.status::text in ('cancelled', 'no_show', 'expired', 'declined') then
    raise exception 'Booking % is %: it has no deposit to waive', b.booking_number, b.status using errcode = '23514';
  end if;$o$,
  $n$  if b.booking_type = 'owner' then raise exception 'Booking % has no deposit to waive', b.booking_number using errcode = '23514'; end if;
  if b.status::text in ('cancelled', 'no_show', 'expired', 'declined') then
    raise exception 'Booking % is %: it has no deposit to waive', b.booking_number, b.status using errcode = '23514';
  end if;
  -- 6391: a $0 deposit still needs the Admin's waiver before the car is handed over (0019): record it as given
  if coalesce(b.deposit_cents, 0) <= 0 then
    update bookings set deposit_waived_at = now(), deposit_waived_by = p_by, deposit_waived_reason = left(v_note, 300) where id = b.id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (p_by, 'deposit_waive', 'bookings', b.id::text, jsonb_build_object('required_cents', 0), jsonb_build_object('waived_cents', 0, 'whole', true, 'reason', v_note));
    return jsonb_build_object('booking_number', b.booking_number, 'waived_cents', 0, 'whole', true, 'method', null,
      'required_before_cents', 0, 'taken_cents', 0, 'still_owed_cents', 0);
  end if;$n$);
