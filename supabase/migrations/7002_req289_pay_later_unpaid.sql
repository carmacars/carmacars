-- 7002 (REQ-289, owner Nov 26: "he's gonna pay credit card once we figure out a payment processor but he already took the
-- car"). An Admin's "Confirm pay later" (app.booking_pay_later, 5114; also Start the rental, pay later) confirms a booking
-- with nothing paid yet. The booking trigger still asked for a succeeded card payment before "confirmed" whenever the
-- rental is paid by card, so pay later failed with "A booking is confirmed only when payment succeeds" on exactly the
-- booking it is for (its test booking carried a payment from the test helper). The payment check now lets through the
-- update that booking_pay_later makes: pay_later_at set, inside its app.confirm_offline marker for this booking.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '7002: the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.booking_before_write()'::regprocedure,
  $o$if not app.override_skips(new.id, 'payment') then raise exception 'A booking is confirmed only when payment succeeds'$o$,
  $n$if not app.override_skips(new.id, 'payment')
           and not (new.pay_later_at is not null and coalesce(current_setting('app.confirm_offline', true), '') = new.id::text) then raise exception 'A booking is confirmed only when payment succeeds'$n$);
