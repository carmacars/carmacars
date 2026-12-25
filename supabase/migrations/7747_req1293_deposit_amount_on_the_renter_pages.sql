-- 7747 (REQ-1293, after 7739): the renter's walkthrough and "Deposit still owed" (the car is out) said the credit card amount on a
-- booking with a debit card. Both now read the same amount as the hold, the link and the emails. No message is sent.
do $$
declare
  d text := pg_get_functiondef('app.deposit_pending_state(uuid)'::regprocedure);
  o text := $o$'amount_cents', x.amount_cents$o$;
begin
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception '7747: the amount is not once in app.deposit_pending_state'; end if;
  execute replace(d, o, $n$'amount_cents', (select app.deposit_card_amount(k) from bookings k where k.id = x.booking_id)$n$);
end $$;

create function public.server_deposit_amount(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.deposit_amount_said(b) from bookings b where b.id = p_booking
$$;
revoke all on function public.server_deposit_amount(uuid) from public, anon, authenticated;
grant execute on function public.server_deposit_amount(uuid) to service_role;
comment on function public.server_deposit_amount(uuid) is 'REQ-1293 (7747): the deposit to say on the renter''s pages (app.deposit_amount_said).';
