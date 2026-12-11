-- 6416 (REQ-944, Mahad doc 2 edit 2, Dec 11 2026): no minimum on a debit deposit.
-- "Remove the $1,000 minimum on debit deposits. Amount set per booking ... 0 = waived deposit."
-- app.booking_debit_deposit refused an amount below the booking's own deposit. Any amount of 0 or more is saved now; the reason is
-- still required and the change is audited. Empty still means the standard multiple.
create or replace function app.booking_debit_deposit(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
begin
  perform app.assert_admin(p_by);
  select * into b from bookings where id::text = p ->> 'booking_id' or booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) for update;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if v_amount is not null and v_amount < 0 then raise exception 'The debit deposit is 0 or more' using errcode = '22023'; end if;
  if v_reason is null then raise exception 'Give the reason' using errcode = '22023'; end if;
  update bookings set debit_deposit_cents = v_amount, updated_at = now() where id = b.id;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'booking_debit_deposit', 'bookings', b.id::text, jsonb_build_object('debit_deposit_cents', b.debit_deposit_cents),
          jsonb_build_object('debit_deposit_cents', v_amount, 'reason', v_reason));
  perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, null,
    format('Deposit with a debit or prepaid card: %s (%s)', coalesce(app.fmt_money(v_amount), 'the standard multiple'), v_reason), p_by, 'staff', null);
  select * into b from bookings where id = b.id;
  return jsonb_build_object('booking_id', b.id, 'debit_deposit_cents', app.debit_deposit_cents(b));
end $$;
