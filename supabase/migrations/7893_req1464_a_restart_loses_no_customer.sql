-- 7893 (REQ-1464, REQ-1478; Dec 28 2026)
--   1. A release restarts the agents' runner. The item it had in hand stayed "running" for 30 minutes, so a renter who had asked twice
--      waited behind it. A role works on one item at a time: when it asks for the next one, an item it took more than a minute ago is lost
--      and goes back in the queue at once (twice, then it fails, as before).
--   2. While the renter before still has the car, nobody is asked to "record the pickup, or mark a no-show" for the next renter.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7893: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.agent_op(text,text,jsonb,text)'::regprocedure,
  $o$where role = v_role and status = 'running' and claimed_at < now() - interval '30 minutes';$o$,
  $n$where role = v_role and status = 'running' and claimed_at < now() - interval '1 minute';   -- 7893$n$);
select pg_temp.patch_fn('app.agent_op_pre7293(text,text,jsonb,text)'::regprocedure,
  $o$where role = r.role and status = 'running' and claimed_at < now() - interval '30 minutes';$o$,
  $n$where role = r.role and status = 'running' and claimed_at < now() - interval '1 minute';   -- 7893$n$);

select pg_temp.patch_fn('app.notify_booking_staff_pre0540(timestamptz)'::regprocedure,
  $o$and b.pickup_at > p_now - interval '7 days' and b.return_at > p_now - interval '24 hours' loop$o$,
  $n$and b.pickup_at > p_now - interval '7 days' and b.return_at > p_now - interval '24 hours'
                and app.car_still_out(b.id, p_now) is null loop   -- 7893$n$);
select pg_temp.patch_fn('app.job_presumed_out(timestamptz)'::regprocedure,
  $o$and app.booking_pickup_unrecorded(b, p_now) loop$o$,
  $n$and app.booking_pickup_unrecorded(b, p_now) and app.car_still_out(b.id, p_now) is null loop   -- 7893$n$);
