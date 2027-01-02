-- REQ-1529: a live chat whose visitor left stays open as a follow-up by text or email, and nothing ever ended it. 28 stood under "Now" on
-- Admin > To do, the oldest since Nov 3. A week after the visitor left with no word from either side, the chat ends by itself and its To do with it.
-- Nothing is sent to the visitor: the follow-ups (REQ-1500) had that week. If they come back they start a new chat.
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '8027: % no longer holds: %', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.job_chat_auto_close(timestamptz)'::regprocedure, $o$  return format('closed %s, follow-ups %s', v_closed, v_follow);$o$, $n$  for c in select * from chat_conversations x
            where x.status <> 'closed' and x.followup_at < p_now - interval '7 days' and x.last_message_at < p_now - interval '7 days'
            order by x.followup_at
            limit 500
            for update skip locked
  loop
    update chat_conversations set status_before_close = c.status, status = 'closed', closed_at = p_now, closed_by = null, closed_reason = 'quiet_week',
           staff_typing_at = null, visitor_typing_at = null
     where id = c.id;
    perform app.chat_staff_note(c.id, 'Nobody wrote for a week: the chat ended by itself.');
    update tasks set status = 'cancelled', completed_at = p_now, completion_note = 'Nobody wrote for a week: the chat ended by itself'
     where status in ('open', 'in_progress', 'waiting') and (id in (c.task_id, c.followup_task_id)
        or related_table = 'chat_conversations' and related_id = c.id and task_type in ('chat_contact', 'live_chat_waiting'));
    v_closed := v_closed + 1;
  end loop;
  return format('closed %s, follow-ups %s', v_closed, v_follow);$n$);

-- Seen live on Jan 2: two alerts that a function writes by itself still opened a list. Each opens its own: the email that failed, the document to sign.
select pg_temp.patch_fn('app.outbox_mark_failed_pre0900(uuid,text,boolean,timestamptz)'::regprocedure, $o$Admin > Email can send it again.'$o$, $n$Open it to send it again.'$n$);
select pg_temp.patch_fn('app.outbox_mark_failed_pre0900(uuid,text,boolean,timestamptz)'::regprocedure, $o$'/admin/messages?status=failed'$o$, $n$'/admin/logs?tab=emails&id=' || o.id$n$);
select pg_temp.patch_fn('app.sign_request_create_0044(uuid,jsonb)'::regprocedure, $o$'/staff/field/sign' else '/staff/sign' end,$o$, $n$'/staff/field/sign' else '/staff/sign' end || '/' || r.id,$n$);
update public.notifications set url = replace(url, '/admin/messages?status=failed', '/admin/logs?tab=emails&id=' || entity_id)
 where code = 'staff_email_failed' and url like '%/admin/messages?status=failed' and entity_id is not null;
