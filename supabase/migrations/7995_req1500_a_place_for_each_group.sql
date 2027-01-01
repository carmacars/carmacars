-- 7995 (REQ-1500; seen live Jan 1 2027, 5:11 pm)
-- The Sales agent has eight follow-ups waiting at a time, and the queue took the groups in the order offer, request, expired, quiet, visit, form,
-- lead. With more than a hundred customers who went quiet, ten visits to the site were due all day and none was written to, and a lead of the night
-- before had nothing by the evening. Now each group has a place: the next one comes from the group with the fewest waiting, so a hundred of one
-- group never hold back another. In a group, who is due for 20 hours or more goes first, the longest wait before the others; then the newest.
-- The limits (eight waiting, 150 a day, the money of the agents, 9 am to 8 pm) stay. Which line a person gets (app.chase_rank) stays.
-- Tests: supabase/tests/99_r50h2_hotfix.sql (REQ-1500, a place for each group)
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7995: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.agent_chase(timestamptz)'::regprocedure, $o$for x in select c.* from app.chase_rows(p_now) c where c.state = 'due'$o$,
  $n$for x in with a as materialized (   -- 7995: everybody in the list, and who has a follow-up waiting now
             select r.*, exists (select 1 from agent_escalations e where e.source = 'routine' and e.source_ref like 'chase:%' and e.status in ('queued', 'running')
                                    and split_part(substr(e.source_ref, 7), '@', 1) = r.convo) as waits from app.chase_rows(p_now) r)
           select c.*, (select count(*) from a o where o.grp = c.grp and o.waits)
                       + row_number() over (partition by c.grp order by case when c.due_at < p_now - interval '20 hours' then c.due_at end nulls last, c.due_at desc) as turn
             from a c where c.state = 'due'$n$);
select pg_temp.patch_fn('app.agent_chase(timestamptz)'::regprocedure, 'order by app.chase_rank(c.grp), c.due_at desc limit v_room', 'order by turn, app.chase_rank(c.grp), c.due_at desc limit v_room');
