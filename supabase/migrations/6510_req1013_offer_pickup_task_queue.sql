-- 6510 (REQ-1013): hotfix for 6408. 6408 raises the task 'offer_pickup_passed' inside app.expire_offers without a queue, and that
-- task type has no task_rules row, so app.raise_task raised "Task type offer_pickup_passed has no rule" and the whole offers-expire
-- job failed every 5 minutes (no offer could expire). The call now names the queue (cs, the team that moves the dates).
-- SCHEMA_MARKER 6510.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6510: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.expire_offers(timestamptz)'::regprocedure,
  $o$p_title => format('Booking %s: the pickup time passed while the offer is still open', r.booking_number),$o$,
  $n$p_queue => 'cs',
        p_title => format('Booking %s: the pickup time passed while the offer is still open', r.booking_number),$n$);
