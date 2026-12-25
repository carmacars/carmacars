-- 7613 (REQ-1314, Dec 24 2026): a renter on a payment plan pays the payment that is due, not the whole rental.
-- The booking page asked a renter who pays monthly for everything still open ("Pay $4,068.00", the button too) when one
-- payment of $2,034.00 was due. The amounts do not change: the renter's own pay link may now ask for the part due by now
-- (app.renter_plan_due, 7612) instead. Without p_due_only the function does what it did. Nothing is charged here.
drop function public.renter_balance_payreq(uuid, uuid, text);
CREATE FUNCTION public.renter_balance_payreq(p_booking uuid, p_by uuid, p_token_sha256 text, p_due_only boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'pg_temp'
AS $function$
declare
  b bookings;
  v_open bigint;
  v_id uuid;
  v_due bigint;
begin
  perform app.assert_booking_renter(p_booking, p_by);
  select * into b from bookings where id = p_booking;
  if b.status::text not in ('confirmed', 'on_rent', 'returned') then raise exception 'Nothing to pay on this booking here' using errcode = '23514'; end if;
  v_open := app.payreq_part_max(b.id, 'balance');
  if p_due_only then
    v_due := app.renter_plan_due(b.id);   -- null without a payment plan: the whole balance, as before
    v_open := least(v_open, coalesce(v_due, v_open));
  end if;
  if v_open <= 0 then raise exception 'Nothing is owing on this booking' using errcode = '23514'; end if;
  if p_token_sha256 !~ '^[0-9a-f]{64}$' then raise exception 'The link token is missing' using errcode = '22023'; end if;
  update payment_requests set status = 'cancelled', last_error = coalesce(last_error, 'Replaced by a newer pay link')
   where booking_id = b.id and status = 'open' and kind = 'charge' and covers in ('rental', 'fees', 'balance');
  insert into payment_requests (booking_id, renter_id, kind, covers, amount_cents, reason, token_sha256, channel, expires_at, created_by)
  values (b.id, b.renter_id, 'charge', 'balance', v_open, case when v_due is not null then 'the payment due on your booking' else 'the balance of your booking' end, p_token_sha256, 'link', now() + interval '2 hours', p_by)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'kind', 'charge', 'covers', 'balance', 'amount_cents', v_open, 'booking_id', b.id, 'booking_number', b.booking_number,
    'renter', (select jsonb_build_object('id', r.id, 'legal_name', r.legal_name, 'email', coalesce(r.email, u.email), 'mobile', r.mobile,
                 'customer_id', (select sc.processor_customer_id from payment_methods pm join payment_method_secrets sc on sc.payment_method_id = pm.id
                                  where pm.renter_id = r.id and sc.processor_customer_id is not null order by pm.created_at desc limit 1))
                 from renters r left join users u on u.id = r.user_id where r.id = b.renter_id));
end $function$;
comment on function public.renter_balance_payreq(uuid, uuid, text, boolean) is 'The renter''s pay link for the open balance of the booking (0132); p_due_only (7613): only what the payment plan asks for by now.';
revoke all on function public.renter_balance_payreq(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.renter_balance_payreq(uuid, uuid, text, boolean) to service_role;
