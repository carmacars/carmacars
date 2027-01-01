-- 7967 (REQ-1530; found in the live check of 7953 on Jan 1 2027). "We'll give you a call" opened an urgent To do for an Admin that nothing
-- ever closed: about 15 stood open, back to December 28, also where staff had called three minutes later or an agent had given the answer.
-- And a call that nobody made got no agent run, so the customer only waited.
--   1. Two hours without the call: an agent settles it in writing, and three hours later a second one tries. The To do stays for a person
--      who wants to call.
--   2. The To do closes by itself once somebody talked with them, a person wrote to them, or an agent answered after those two hours.
--   3. "Thank you I appreciate it" asks nothing, so the standard line after it is no fault.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7967: the text to change is not once in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.msg_closer(text)'::regprocedure, '|appreciate it|', '|appreciate it|i|really|');

select pg_temp.patch_fn('app.promise_kept(text,timestamptz,text,timestamptz)'::regprocedure, $o$    continue when i.dir <> 'out' or p_kind = 'call';$o$,
  $n$    continue when i.dir <> 'out' or (p_kind = 'call' and (not v_agent or i.at < p_at + app.promise_time('call')));   -- 7967: before that time they still wait for the call, and an automatic text is no answer$n$);
-- "call me, I have to cancel my booking" still needs the call
select pg_temp.patch_fn('app.promise_kept(text,timestamptz,text,timestamptz)'::regprocedure, $o$    if i.dir = 'in' and coalesce(i.body, '') ~* $o$,
  $n$    if i.dir = 'in' and (p_kind <> 'call' or coalesce(i.body, '') ~* '\m(never ?mind|no longer (need|want))\M|^\s*(stop|unsubscribe)\s*$') and coalesce(i.body, '') ~* $n$);
-- a person who ticks the To do off has called, also from a phone of their own
select pg_temp.patch_fn('app.promise_kept(text,timestamptz,text,timestamptz)'::regprocedure, $o$  for i in select q.dir,$o$, $n$  if p_kind = 'call' and exists (select 1 from tasks t where t.task_type = 'agent_call' and t.status not in ('open', 'in_progress', 'waiting') and t.completed_at > p_at and t.completed_at <= p_now
                                   and 't:' || split_part(t.dedupe_key, ':', 2) = any (v_keys) and coalesce(t.completion_note, '') not in ('Somebody called or answered them.', 'They no longer need the call.')) then return 'kept'; end if;
  for i in select q.dir,$n$);
-- asked again while the To do is open: the latest ask counts, so a call before it does not close it
select pg_temp.patch_fn('app.agent_call(text,jsonb,text)'::regprocedure, $o$  return jsonb_build_object('ok', v_id is not null, 'call', v_id);$o$,
  $n$  update tasks set created_at = now() where id = v_id and created_at < now() - interval '1 minute';   -- 7967
  return jsonb_build_object('ok', v_id is not null, 'call', v_id);$n$);

-- the To do of a promised call, closed when the customer has been spoken to or answered
create function app.agent_call_settle(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  with c as (
    select k.id, app.promise_kept(k.convo, k.created_at, 'call', p_now) as r from (
      select t.id, t.created_at, coalesce('r:' || t.renter_id, (select 'p:' || h.id from phone_threads h where h.number = split_part(t.dedupe_key, ':', 2) limit 1),
                                          (select substring(e.source_ref from '^[rlpco]:[0-9a-f-]{36}') from agent_escalations e where t.related_table = 'agent_escalations' and e.id = t.related_id)) as convo
        from tasks t where t.task_type = 'agent_call' and t.status in ('open', 'in_progress', 'waiting') offset 0) k
     where k.convo is not null offset 0)
  update tasks t set status = 'done', completed_at = p_now,
         completion_note = case c.r when 'kept' then 'Somebody called or answered them.' else 'They no longer need the call.' end
    from c where c.id = t.id and c.r is not null;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.agent_call_settle(timestamptz) from public, anon, authenticated;
grant execute on function app.agent_call_settle(timestamptz) to service_role;
update task_rules set auto_close_note = 'It closes by itself once somebody called or answered them' where task_type = 'agent_call';

select pg_temp.patch_fn('app.agent_promise_sweep(timestamptz)'::regprocedure, $o$  perform pg_advisory_xact_lock(7953);$o$, $n$  perform pg_advisory_xact_lock(7953);
  perform app.agent_call_settle(p_now);   -- 7967$n$);
select pg_temp.patch_fn('app.agent_promise_sweep(timestamptz)'::regprocedure, $o$    -- a call is a person's (its own To do is open already). One run a person a day.
    continue when x.what = 'call' or exists ($o$, $n$    -- One run a person a day.
    continue when exists ($n$);
-- asked in the evening or the night: a person has the morning to call
select pg_temp.patch_fn('app.agent_promise_sweep(timestamptz)'::regprocedure, $o$    continue when x.at + app.promise_time(x.what) > p_now;$o$, $n$    continue when x.at + app.promise_time(x.what) > p_now
      or (x.what = 'call' and v_hour < 11 and x.at < (app.local_date(p_now) + time '09:00') at time zone 'America/Toronto');$n$);
select pg_temp.patch_fn('app.agent_promise_sweep(timestamptz)'::regprocedure, $o$price that is.'
$o$, $n$price that is.'
                         when 'call' then 'the call was not made, and you cannot call. So settle in writing what they wanted to talk about: the answer, the price and the link, or the one question whose answer lets us finish. Say sorry once for the missed call, and do not say that we will call.'
$n$);
-- the second agent: also for a call. The list for an Admin stays without calls: each has its own To do.
select pg_temp.patch_fn('app.agent_promise_sweep(timestamptz)'::regprocedure, $o$f.state = 'open' and split_part(f.detail, ':', 1) <> 'call'
       and f.at$o$, $n$f.state = 'open'
       and f.at$n$);
