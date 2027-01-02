-- REQ-1430: two faults the walk of one booking found in the database.
-- 1. The renter's "Tolls and tickets checked" tick came on when Finance signed the deposit review, while the
--    ticket search (REQ-1446) still held the deposit. It now needs both.
-- 2. The offer email of a renter who never confirmed their address sent them to a sign-in wall (they have no
--    password). app.send_offer already makes the one-time link (long rentals, item 21), but the email dropped
--    it: the payload held it only as "_url". The button's address is now a variable of the email.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '% does not hold once: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('public.server_renter_after_trip(uuid,uuid)',
  $o$'tolls_checked', (select r.finance_done_at is not null from deposit_reviews r where r.booking_id = b.id)),$o$,
  $n$'tolls_checked', (select r.finance_done_at is not null and app.tickets_clear(b.id) from deposit_reviews r where r.booking_id = b.id)),$n$);

select pg_temp.patch_fn('app.notification_payload_pre0154(text,app_events,jsonb)',
  $o$  return x;$o$,
  $n$  if p_code = 'renter_offer_ready' then
    x := coalesce(x, '{}'::jsonb) || jsonb_build_object('offer_url', coalesce(nullif(x ->> '_url', ''),
           (app.settings()).notify_base_url || '/account/bookings/' || (x ->> 'booking_number') || '/offer'));
  end if;
  return x;$n$);

update notification_catalogue set variables = variables || '[{"name": "offer_url", "type": "url"}]'::jsonb
 where code = 'renter_offer_ready' and not variables @> '[{"name": "offer_url"}]'::jsonb;

-- an offer email still waiting to go out has no value yet: the new template reads it
update notification_outbox set payload = payload || jsonb_build_object('offer_url',
         (app.settings()).notify_base_url || '/account/bookings/' || (payload ->> 'booking_number') || '/offer')
 where code = 'renter_offer_ready' and status in ('queued', 'held', 'failed') and not payload ? 'offer_url';
