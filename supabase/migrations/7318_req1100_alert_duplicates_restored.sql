-- REQ-1223 (Dec 19): restored. 6693 was dropped by the Dec 14 revert b29a8f7e8 of train 4z11 and never re-landed.
-- REQ-1100 (owner Dec 12 15:04Z: "tell me what you can see that's an issue" in the alerts log): alerts that repeat or point nowhere.
--   3. No deposit-hold alerts (expires in 24/48 hours, not re-authorized) for a booking that is over, nor while cards are off.
--   1. A licence photo has two sides, so two uploads made two identical "Licence to review" alerts: one alert per booking per hour now.
--   2. A customer who writes three lines in a live chat made three "Live chat LC-1717: X wrote" alerts: one per chat per 10 minutes now
--      (the salesperson still hears at once, and again after a quiet 10 minutes; REQ-614).
set local check_function_bodies = off;
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7318: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.sa_licence_upload()'::regprocedure,
  $a$perform app.staff_alert('licence_review', 'verification_upload', new.id, 'new',$a$,
  $a$perform app.staff_alert('licence_review', 'booking', b.id, 'new:' || to_char(date_trunc('hour', now() at time zone 'America/Toronto'), 'YYYYMMDDHH24'),$a$);

select pg_temp.patch_fn('app.server_chat_visitor_message(text, text)'::regprocedure,
  $a$perform app.ntf_emit('sales_customer_message', 'chat_conversation', c.id, r ->> 'id',$a$,
  $a$perform app.ntf_emit('sales_customer_message', 'chat_conversation', c.id, floor(extract(epoch from now()) / 600)::bigint::text,$a$);

select pg_temp.patch_fn('app.drr_alerts(timestamptz)'::regprocedure,
  $a$if c.hold_expires_at > p_now and c.hold_expires_at <= p_now + interval '48 hours' then$a$,
  $a$if c.hold_expires_at > p_now and c.hold_expires_at <= p_now + interval '48 hours' and app.card_payments_on()
       and not exists (select 1 from bookings x where x.id = c.booking_id and x.status::text in ('returned', 'closed', 'cancelled', 'expired', 'declined', 'no_show')) then$a$);

select pg_temp.patch_fn('app.deposit_reauth_alert(uuid, text)'::regprocedure,
  $a$if b.id is null then return; end if;$a$,
  $a$if b.id is null or not app.card_payments_on() or b.status::text in ('returned', 'closed', 'cancelled', 'expired', 'declined', 'no_show') then return; end if;$a$);
