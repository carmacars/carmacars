-- REQ-1497: a renter who lost their car is written to, also when the first agent run ended without writing (Dec 30: a Sales run took a
-- "Re-offer booking" To do, ended as done, sent nothing and left the To do open; the site never gives a To do to the same agent twice, so the
-- renter waited). A run that ended as done with the To do open and nothing sent is not the last one: 15 minutes later it is given out again,
-- three runs at most, and only for a To do of the last day. A run that wrote to the renter, or handed the To do to a person, stays the last one.
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7903: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$or app.agent_lead_todo(t.task_type) and t.task_type <> 'booking_request' /* 7876 */)$o$,
  $n$or app.agent_lead_todo(t.task_type) and t.task_type <> 'booking_request' /* 7876 */)
                         and not (t.task_type in ('booking_request', 'reoffer_booking') and t.created_at > p_now - interval '1 day'   -- 7903
                                  -- every run of this To do, of any agent: all ended as done, none in the last 15 minutes, none sent anything
                                  and not exists (select 1 from agent_escalations n where n.source = 'todo' and n.source_ref = t.id::text
                                                   and (n.status <> 'done' or n.finished_at is null or n.finished_at > p_now - interval '15 minutes'
                                                        or exists (select 1 from jsonb_array_elements(coalesce(n.actions, '[]'::jsonb)) a where a ->> 'ok' = 'true'
                                                                    and a ->> 'tool' in ('reply_message', 'send_text', 'create_offer', 'send_offer', 'revise_offer', 'decline_request'))))
                                  -- and nobody wrote to this renter since, in another run or by hand; a message that waits or is held counts as written
                                  and not exists (select 1 from messages m where m.renter_id = b.renter_id and m.direction = 'outbound' and m.sent_by is not null
                                                   and m.status <> 'failed' and m.created_at >= t.created_at)
                                  and not exists (select 1 from phone_outbox o where o.renter_id = b.renter_id and o.sent_by is not null
                                                   and o.status in ('queued', 'sending', 'sent', 'merged') and o.created_at >= t.created_at)
                                  and (select count(*) from agent_escalations n where n.source = 'todo' and n.source_ref = t.id::text) < 3)$n$);
