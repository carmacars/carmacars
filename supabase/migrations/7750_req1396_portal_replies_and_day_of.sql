-- 7750 (REQ-1396, Dec 25 2026): two renters with a pickup that morning wrote in their portal and waited 15 and 45 minutes.
--   1. app.comms_list (the connector's list_comms) left out portal messages, so whoever checked it saw no answer. It has them now (kind portal).
--   2. The agents' check left a renter's conversation alone for 12 hours after an agent handed it back, also when the renter wrote again. A renter
--      with a pickup or a return within 24 hours before or after now is due now: each new message gives one run, after a 2 minute
--      pause in their writing (10 before), first in the queue. After 6 runs in 24 hours the 12-hour rule holds again.
-- No applied migration is edited: the functions are patched from their live definition.
-- SCHEMA_MARKER 7750.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7750: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. list_comms
select pg_temp.patch_fn('app.comms_list(jsonb)'::regprocedure, $o$else array['call', 'sms', 'chat', 'email'] end$o$, $n$else array['call', 'sms', 'chat', 'email', 'portal'] end$n$);
select pg_temp.patch_fn('app.comms_list(jsonb)'::regprocedure, $o$k not in ('call', 'sms', 'chat', 'email')) then raise exception 'kinds: call, sms, chat or email'$o$,
  $n$k not in ('call', 'sms', 'chat', 'email', 'portal')) then raise exception 'kinds: call, sms, chat, email or portal'$n$);
select pg_temp.patch_fn('app.comms_list(jsonb)'::regprocedure, $o$    -- 6394 (REQ-999): the emails received at the company inboxes
$o$, $n$    -- 7750: what the renter and our team wrote in the renter's portal
    select ms.occurred_at, 'portal:' || ms.id, jsonb_build_object('kind', 'portal', 'id', ms.id, 'at', ms.occurred_at, 'channel', 'portal',
        'direction', case ms.direction when 'inbound' then 'in' else 'out' end,
        'sender', case when ms.direction = 'inbound' then 'renter' else coalesce(app.comms_staff_name(ms.sent_by), 'CarmaCars (automatic)') end,
        'subject', app.comms_redact(ms.subject), 'status', ms.status, 'body', app.comms_redact(left(ms.body, 4000)),
        'booking_number', (select b.booking_number from bookings b where b.id = ms.booking_id))
      from messages ms
     where 'portal' = any (v_kinds) and ms.channel = 'portal' and ms.owner_id is null
       and ms.related_table is distinct from 'tasks' and coalesce(ms.template_code, '') <> 'T7'   -- as app.msg_items_raw
       and (ms.renter_id = v_r or ms.booking_id = any (v_bks))
    union all
    -- 6394 (REQ-999): the emails received at the company inboxes
$n$);

-- 2. the booking of this renter that is due within a day, for the agent to read; null when none
create function app.renter_due_soon(p_renter uuid, p_now timestamptz) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select format('%s, %s %s', d.booking_number, d.what, to_char(d.at at time zone 'America/Toronto', 'Dy Mon FMDD FMHH12:MI a.m.')) from (
    select b.booking_number, t.what, t.at from bookings b
     cross join lateral (values ('pickup', b.pickup_at, b.status in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent', 'returned', 'closed')),
                                ('return', b.return_at, b.status in ('on_rent', 'returned', 'closed'))) t(what, at, counts)
     where b.renter_id = p_renter and t.counts) d
   where d.at between p_now - interval '24 hours' and p_now + interval '24 hours'
   order by abs(extract(epoch from d.at - p_now)) limit 1;
$$;
revoke all on function app.renter_due_soon(uuid, timestamptz) from public, anon, authenticated;
grant execute on function app.renter_due_soon(uuid, timestamptz) to service_role;

select pg_temp.patch_fn('app.agent_waits(uuid, timestamptz)'::regprocedure, $o$  ), w as materialized (
    select v.convo, v.kind, v.title, v.ref, v.waiting, app.convo_person(v.convo) as who,$o$,
$n$  ), w as materialized (   -- 7750: a renter due within a day waits since their last words, so each new message counts
    select v.convo, v.kind, v.title, v.ref, case when s.soon then coalesce(v.last_in, i.at, v.waiting) else v.waiting end as waiting, s.soon, app.convo_person(v.convo) as who,$n$);
select pg_temp.patch_fn('app.agent_waits(uuid, timestamptz)'::regprocedure, $o$where v.last_in is null and q.dir = 'in' order by q.at desc limit 1) i on true
$o$, $n$where v.last_in is null and q.dir = 'in' order by q.at desc limit 1) i on true
      cross join lateral (select case when v.kind = 'r' then app.renter_due_soon(split_part(v.convo, ':', 2)::uuid, p_now) is not null
                                       and (select count(*) from agent_escalations e where e.source = 'inbox' and e.source_ref like v.convo || '@%'
                                             and e.created_at > p_now - interval '24 hours') < 6 else false end as soon) s
$n$);
select pg_temp.patch_fn('app.agent_waits(uuid, timestamptz)'::regprocedure, $o$     where w.waiting < p_now - interval '10 minutes'
$o$, $n$     where w.waiting < p_now - case when w.soon then interval '2 minutes' else interval '10 minutes' end
$n$);
select pg_temp.patch_fn('app.agent_waits(uuid, timestamptz)'::regprocedure, $o$                              or (r.status = 'handed_back' and r.finished_at > p_now - interval '12 hours' and w.kind not in ('c', 'l', 'e'))))$o$,
$n$                              or (w.soon and r.created_at >= w.last_in)
                              or (r.status = 'handed_back' and r.finished_at > p_now - interval '12 hours' and w.kind not in ('c', 'l', 'e') and not w.soon)))$n$);

select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $o$  v_kind text;
begin$o$, $n$  v_kind text;
  v_due text;
begin$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $o$    v_id := app.agent_enqueue(v_role, 'inbox', v_ref,$o$, $n$    v_due := case when x.kind = 'r' then app.renter_due_soon(split_part(x.convo, ':', 2)::uuid, p_now) end;   -- 7750
    v_id := app.agent_enqueue(v_role, 'inbox', v_ref,$n$);
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure, $o$           || coalesce(E'\nThe same person also waits in ' || x.also || '. Read those too, then send one answer that covers everything.', ''), 4000),
      null, case when x.kind = 'r' and app.says_late_or_longer(x.said) then 1 when$o$, $n$           || coalesce(E'\nDue within a day: ' || v_due || '. They may be on their way: answer now, and promise a time or a person only when the booking shows it.', '')
           || coalesce(E'\nThe same person also waits in ' || x.also || '. Read those too, then send one answer that covers everything.', ''), 4000),
      null, case when v_due is not null or x.kind = 'r' and app.says_late_or_longer(x.said) then 1 when$n$);
