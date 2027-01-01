-- 7984 (REQ-1544, the owner Jan 1 2027: "don't send 2 emails in 2 days"). 7978 as merged let the last-day warning of a promo
-- code go inside the two days. A code's ending warning is marketing: inside the two days it is skipped, never sent late.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7984: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.outbox_claim_0018(integer, timestamptz)'::regprocedure,
  $o$r.code not in ('sales_form_follow_up', 'renter_recovery_request', 'renter_promo_expiry_1d')   -- they asked us for a car, or the code ends tomorrow$o$,
  $n$r.code not in ('sales_form_follow_up', 'renter_recovery_request')   -- answers to somebody who asked us for a car$n$);

select pg_temp.patch_fn('app.outbox_claim_0018(integer, timestamptz)'::regprocedure,
  $o$      update notification_outbox o set status = 'delayed', status_reason = 'another marketing email in the last 2 days',
             send_after = p_now + interval '12 hours' where o.id = r.id;$o$,
  $n$      update notification_outbox o set status = case when r.code like 'renter_promo_expiry%' then 'skipped' else 'delayed' end,
             status_reason = 'another marketing email in the last 2 days',
             send_after = case when r.code like 'renter_promo_expiry%' then o.send_after else p_now + interval '12 hours' end where o.id = r.id;$n$);
