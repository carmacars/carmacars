-- 6418 HOTFIX (REQ-881, found live Dec 12 00:00 UTC): the offers-expire job failed every 5 minutes with
-- 'Task type "offer_pickup_passed" has no rule: give the queue and the title'. 6408 raised that To do without a queue, so no offer could
-- expire. The To do now names its queue (customer service). SCHEMA_MARKER 6418.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6418: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.expire_offers(timestamptz)'::regprocedure,
  $o$perform app.raise_task(p_type => 'offer_pickup_passed',$o$,
  $n$perform app.raise_task(p_type => 'offer_pickup_passed', p_queue => 'cs',$n$);
