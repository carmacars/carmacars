-- 7891 (REQ-1464, the owner, Dec 27): "There are still customers messaging and not getting responses... make sure the agents are working."
-- 1. An agent starts at most 12 runs an hour (Admin > Agents), from when a run cost up to a dollar. On a busy hour the waiting customers
--    stood behind that limit for up to 14 minutes. A person who waits (a message, a chat, a handed-over text, a request of our own people)
--    no longer counts for the limit and never waits for it. One conversation gets 20 runs in 24 hours, then one an hour: a phone that
--    answers every text by itself must not use up the day's money. To dos, follow-ups and daily rounds keep it. The day's money limit stays.
-- 2. A renter with an open request or an unpaid offer and no rental goes to the Sales agent: customer service has no tool to send an offer,
--    and promised one renter a link five times.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7891: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1.
create function app.agent_item_waits(p_source text) returns boolean
language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$ select p_source in ('inbox', 'chat', 'auto_reply', 'staff', 'whatsapp') $$;
revoke all on function app.agent_item_waits(text) from public, anon, authenticated;
grant execute on function app.agent_item_waits(text) to service_role;
create function app.agent_convo_rests(p_source text, p_ref text) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce(app.agent_item_waits(p_source) and count(*) >= 20 and max(e.claimed_at) > now() - interval '1 hour', false)
    from agent_escalations e where p_ref is not null and e.claimed_at > now() - interval '24 hours' and split_part(e.source_ref, '@', 1) = split_part(p_ref, '@', 1)
$$;
revoke all on function app.agent_convo_rests(text, text) from public, anon, authenticated;
grant execute on function app.agent_convo_rests(text, text) to service_role;
select pg_temp.patch_fn('app.agent_op_pre7293(text,text,jsonb,text)'::regprocedure,
  $q$where role = r.role and claimed_at > now() - interval '1 hour';
    if v_n >= r.max_per_hour then return jsonb_build_object('ok', true, 'item', null, 'why', 'hourly cap reached'); end if;
    select * into e from agent_escalations where role = r.role and status = 'queued' order by$q$,
  $q$where role = r.role and claimed_at > now() - interval '1 hour' and not app.agent_item_waits(source);   -- 7891
    select * into e from agent_escalations where role = r.role and status = 'queued' and (v_n < r.max_per_hour or app.agent_item_waits(source)) and not app.agent_convo_rests(source, source_ref) order by$q$);
select pg_temp.patch_fn('app.agent_op_pre7293(text,text,jsonb,text)'::regprocedure,
  $q$if e.id is null then return jsonb_build_object('ok', true, 'item', null); end if;$q$,
  $q$if e.id is null then return jsonb_build_object('ok', true, 'item', null) || case when v_n >= r.max_per_hour then jsonb_build_object('why', 'hourly cap reached') else '{}'::jsonb end; end if;$q$);

-- 2.
create function app.renter_wants_offer(p_renter uuid) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (select 1 from bookings b where b.renter_id = p_renter and b.status in ('requested', 'offered') and b.return_at > now())
     and not exists (select 1 from bookings b where b.renter_id = p_renter and (b.status in ('confirmed', 'on_rent') or (b.status in ('returned', 'closed') and b.return_at > now() - interval '7 days')))
$$;
revoke all on function app.renter_wants_offer(uuid) from public, anon, authenticated;
grant execute on function app.renter_wants_offer(uuid) to service_role;
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $q$when x.kind = 'l' or app.agent_role_for(coalesce(x.said, '')) = 'sales' then 'sales'$q$,
  $q$when x.kind = 'l' or app.agent_role_for(coalesce(x.said, '')) = 'sales' then 'sales'
                   when x.kind = 'r' and app.renter_wants_offer(split_part(x.convo, ':', 2)::uuid) then 'sales' /* 7891 */$q$);

-- 3. The owner, Dec 28: "I want you to get the agents to do it." One message that he asked for today, written by the agent from the booking's notes.
do $$
begin
  if exists (select 1 from bookings where booking_number = 'CC-10741') and exists (select 1 from agent_roles where role = 'cs' and enabled) then
    perform app.agent_enqueue('cs', 'staff', 'owner-ask:CC-10741', 'Write to the renter of CC-10741, as the owner asked today',
      'Read the notes of booking CC-10741 (get_booking): the first lines are what the owner wants now. Read the conversation, then send the renter one short, friendly text that asks exactly that. Name no amount again: our last text did. Agree no schedule and promise nothing.', null, 2);
  end if;
end $$;
