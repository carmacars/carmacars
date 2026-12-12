-- REQ-1093 (Abbas Dec 12 15:04Z: "tell me what you can see that's an issue" in the alerts log): two alerts that repeat for one event.
--   1. A licence photo has two sides, so two uploads made two identical "Licence to review" alerts: one alert per booking per hour now.
--   2. A customer who writes three lines in a live chat made three "Live chat LC-1717: X wrote" alerts: one per chat per 10 minutes now
--      (the salesperson still hears at once, and again after a quiet 10 minutes; REQ-614).
set local check_function_bodies = off;
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6678: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.sa_licence_upload()'::regprocedure,
  $a$perform app.staff_alert('licence_review', 'verification_upload', new.id, 'new',$a$,
  $a$perform app.staff_alert('licence_review', 'booking', b.id, 'new:' || to_char(date_trunc('hour', now() at time zone 'America/Toronto'), 'YYYYMMDDHH24'),$a$);

select pg_temp.patch_fn('app.server_chat_visitor_message(text, text)'::regprocedure,
  $a$perform app.ntf_emit('sales_customer_message', 'chat_conversation', c.id, r ->> 'id',$a$,
  $a$perform app.ntf_emit('sales_customer_message', 'chat_conversation', c.id, floor(extract(epoch from now()) / 600)::bigint::text,$a$);
