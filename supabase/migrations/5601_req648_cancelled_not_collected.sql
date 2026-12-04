-- 5601: REQ-648. The owner (Nov 13): "If a booking was canceled, then what do you mean you're showing it that it was not yet
-- collected?" Since 2781 a cancelled or no-show booking is on a statement only for the rental charge actually kept (what was
-- collected less what was refunded), but app.owner_statement_not_collected (1702) still compared the booking's Owner Revenue
-- lines with its payments, so the unpaid rental lines of the cancelled trip showed as "not yet collected". A cancelled or
-- no-show booking is now never counted there: its line is money already kept, nothing more is coming.
-- No applied migration is edited: the function is patched in place from its live definition (the patch refuses when the
-- text is not found).
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5601: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.owner_statement_not_collected(uuid)'::regprocedure,
  'from l join bookings bk on bk.id = l.booking_id',
  'from l join bookings bk on bk.id = l.booking_id and bk.status::text not in (''cancelled'', ''no_show'')');
