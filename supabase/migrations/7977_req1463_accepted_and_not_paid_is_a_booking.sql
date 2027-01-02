-- 7977 (REQ-1463, Jan 1 2027): a renter who accepted an offer and had not paid yet was taken for somebody without a booking. Their text
-- or email then got the general assistant, which reads one message alone: "When is the Mustang available", then "Jan 9 to 11 for
-- example", was answered with other cars (CC-11142). A booking waiting for payment now counts, so an agent, who reads it all, answers.
set local check_function_bodies = off;
do $$
declare d text := pg_get_functiondef('app.inbound_ack(jsonb)'::regprocedure);
  a text := $o$'offer_sent', 'approved', 'confirmed', 'on_rent')$o$;
  n text := $o$'offer_sent', 'approved', 'tentative', 'pending_payment', 'confirmed', 'on_rent')$o$;
begin
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 2 then raise exception '7977: the live bookings are not in app.inbound_ack exactly twice'; end if;
  execute replace(d, a, n);
end $$;
