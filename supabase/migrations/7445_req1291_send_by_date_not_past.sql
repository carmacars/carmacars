-- 7445 (REQ-1291): the first licence messages (Dec 24) asked for a new photo "by Wed, Dec 23", a day that had passed: verify_by is
-- the pickup less 24 hours, also when the pickup is sooner than that. It is now the pickup time in that case.
-- app.ntf_booking_pre0681 is the innermost body; the later wrappers do not set verify_by. SCHEMA_MARKER 7445.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7445: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.ntf_booking_pre0681(uuid)'::regprocedure,
  $o$'verify_by', app.fmt_at(b.pickup_at - make_interval(hours => coalesce(s.verification_due_hours_before_pickup, 24))),$o$,
  $n$'verify_by', app.fmt_at(case when b.pickup_at - make_interval(hours => coalesce(s.verification_due_hours_before_pickup, 24)) > now()
                                  then b.pickup_at - make_interval(hours => coalesce(s.verification_due_hours_before_pickup, 24)) else b.pickup_at end),$n$);
