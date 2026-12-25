-- REQ-1276 and REQ-1399 (Dec 25): what the role agents take on.
-- Found: Customer service, Sales and Field each used their 20 To dos of the day on work they hand back, so the "keeping the car?" To dos
-- (extend_ask) never reached an agent.
--   1. extend_ask and next_rental skip the count of 20 a day and the 3 waiting per role; extend_ask ranks with live chats and leads
--      (priority 2), and so does a renter waiting for an answer, so the last $1 of the day is theirs (office-agent dayStep).
--   2. A To do type is bought less: after 3 runs with none finished (was 5), or 10 runs with under 15% finished in 14 days.
--   3. While the phone company refuses our texts, a missed call and an unknown number (no portal, no email) are not given to an agent:
--      there is no way to answer them. They stay in the queue and in Messages for a person.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7774: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$    v_ref := x.convo || '@' || floor(extract(epoch from x.waiting))::bigint;$o$,
  $n$    continue when x.kind = 'p' and app.quo_paused(p_now);   -- 7774: no way to answer them
    v_ref := x.convo || '@' || floor(extract(epoch from x.waiting))::bigint;$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$when x.kind in ('c', 'l') then 2 else 3 end);   -- 7672$o$, $n$when x.kind in ('c', 'l', 'r') then 2 else 3 end);   -- 7672, 7774$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$       and (t.task_type in ('deposit_review_sweep',$o$, $n$       and (t.task_type <> 'phone_missed_call' or not app.quo_paused(p_now))   -- 7774
       and (t.task_type in ('extend_ask', 'next_rental', 'deposit_review_sweep',$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$having count(*) >= 5 and count(*) filter (where e2.status = 'done') = 0))$o$,
  $n$having (count(*) >= 3 and count(*) filter (where e2.status = 'done') = 0)
                                    or (count(*) >= 10 and count(*) filter (where e2.status = 'done') * 100 < count(*) * 15)))   -- 7774$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$       and tr.to_role not in (select e3.role from agent_escalations e3 where e3.source = 'todo'
             and e3.created_at >= (date_trunc('day', p_now at time zone 'America/Toronto') at time zone 'America/Toronto') group by e3.role having count(*) >= 20)$o$,
  $n$       and (t.task_type in ('extend_ask', 'next_rental') or tr.to_role not in (select e3.role from agent_escalations e3 where e3.source = 'todo'
             and e3.created_at >= (date_trunc('day', p_now at time zone 'America/Toronto') at time zone 'America/Toronto') group by e3.role having count(*) >= 20))   -- 7774$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$    if coalesce((v_waits ->> v_role)::integer, 0) >= 3 then continue; end if;$o$,
  $n$    if coalesce((v_waits ->> v_role)::integer, 0) >= 3 and x.task_type not in ('extend_ask', 'next_rental') then continue; end if;$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$      null, case x.priority when 'urgent' then 2 when 'high' then 3 else 4 end);$o$,
  $n$      null, case when x.task_type = 'extend_ask' or x.priority = 'urgent' then 2 when x.priority = 'high' then 3 else 4 end);$n$);
