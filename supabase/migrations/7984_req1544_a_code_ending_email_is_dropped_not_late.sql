-- 7984 (REQ-1544, the owner, Jan 1 2027: "don't send 2 emails in 2 days"): the two warnings that a code ends stay inside the two days as well.
-- They are no use late, so they are dropped; every other marketing email still waits. 7978 let the last one through.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7984: the text to change is not once in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.outbox_claim_0018(integer, timestamptz)'::regprocedure,
  $o$'renter_recovery_request', 'renter_promo_expiry_1d')   -- they asked us for a car, or the code ends tomorrow$o$,
  $n$'renter_recovery_request')   -- answers to somebody who asked for a car$n$);
select pg_temp.patch_fn('app.outbox_claim_0018(integer, timestamptz)'::regprocedure,
  $o$set status = 'delayed', status_reason = 'another marketing email in the last 2 days',
             send_after = p_now + interval '12 hours' where o.id = r.id;$o$,
  $n$set status = case when r.code like 'renter_promo_expiry%' then 'skipped' else 'delayed' end, status_reason = 'another marketing email in the last 2 days',   -- 7984
             send_after = case when r.code like 'renter_promo_expiry%' then o.send_after else p_now + interval '12 hours' end where o.id = r.id;$n$);
