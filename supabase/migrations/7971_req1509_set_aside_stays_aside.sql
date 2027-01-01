-- REQ-1509: two ways a non-customer still reached Sales after 7913 (email sweep, Jan 1).
-- (1) A sender whose lead had been set aside got a new lead with their next email: any earlier lead, spam too, let them past.
-- (2) A software pitch read as a rental ask: "I made a demo for car rental businesses".
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7903: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.email_lead_capture(jsonb)'::regprocedure, $o$where lower(btrim(x.email)) = v_from) then$o$,
  $n$where lower(btrim(x.email)) = v_from and x.status::text <> 'spam') then   -- 7971$n$);

-- "rental businesses", "rental software": words about our trade, not a rental
select pg_temp.patch_fn('app.email_wants_us(text,text)'::regprocedure, $o$(rent|renting|rental|reserve|lease)\M'$o$,
  $n$(rent|renting|rental|reserve|lease)\M(?!\s+(businesses|companies|agencies|industry|software|platform))'$n$);

select pg_temp.patch_fn('app.email_wants_us(text,text)'::regprocedure, $o$(rental|rentals|for rent|to rent|available|availability)\M'$o$,
  $n$(rental|rentals|for rent|to rent|available|availability)\M(?!\s+(businesses|companies|agencies|industry|software|platform))'$n$);

-- one email from the sweep: a renter's insurance claim letter, sent from an address we did not have. It goes on their booking.
update inbound_emails e set lead_id = null, filed_as = 'renter', renter_id = b.renter_id, booking_id = b.id
  from bookings b
 where b.booking_number = 'CC-11073' and e.lead_id = '5d4221e3-379c-428d-91c3-b07b5975d106';
