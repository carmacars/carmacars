-- 6598 (REQ-933; Dec 12 2026): the caller pop-up shows a staff member only their own calls.
-- Abbas (Dec 7): "the calls that show up when you're signed into a portal are only showing up for the calls that you personally
-- are on. So as admin, I see all of the calls that I'm taking on QUO and I'm making outbound, but a regular staff member would only
-- see the calls that they are making themselves and they're getting to their extension."
-- Before: customer service saw every customer-service-lane call, Fleet its lane, and whoever the browsers ring saw all cs calls.
-- Now: an Admin sees every call; anyone else sees an incoming call only when they answered it (sent_by), and the calls they place
-- from the site (unchanged). A call to a staff extension rings that person's browser and is theirs once answered.
-- Read only; no data changes. SCHEMA_MARKER 6598.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6598: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.caller_live(uuid, jsonb)'::regprocedure,
$o$           and (v_admin or a.sent_by = p_by or (v_rings and l.lane = 'cs')
                or (l.lane = 'fleet' and (v_fleet or ((v_cs or v_rings) and (not v_duty or (a.answered_at is null and a.started_at < now() - interval '20 seconds')))))
                or (l.lane = 'cs' and v_cs))$o$,
$n$           and (v_admin or a.sent_by = p_by)$n$);
