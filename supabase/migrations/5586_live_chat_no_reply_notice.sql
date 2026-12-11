-- Abbas, Dec 4 19:36 (Toronto): "if a human doesn't respond in time, then they should be notified that they will get a
-- response over text or email if they give us that info." A live chat whose last visitor message has gone unanswered for
-- 5 minutes (a person has not replied, or the assistant is still working) gets one message the visitor reads, per
-- visitor message: with no phone or email on the chat it asks for one and says why; with one it says we will answer by
-- text or email. The chat's contact form already shows once the visitor wrote (REQ-687). The message never holds an
-- email address or a phone number (REQ-613). Runs every minute like the auto-close (0370).
alter table chat_conversations add column if not exists no_reply_notice_msg_id bigint not null default 0;
comment on column chat_conversations.no_reply_notice_msg_id is 'The visitor message the "we will answer by text or email" notice was written for (5586); one notice per message.';

create function app.job_chat_no_reply_notice(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app as $$
declare
  c chat_conversations;
  v_msg chat_messages;
  v_n integer := 0;
begin
  for c in select x.* from chat_conversations x
            where x.status <> 'closed' and x.followup_at is null and x.last_visitor_at is not null
              and x.last_visitor_at < p_now - interval '5 minutes'
            order by x.last_visitor_at
            limit 200
            for update skip locked
  loop
    select * into v_msg from chat_messages m where m.conversation_id = c.id and m.sender = 'visitor' order by m.id desc limit 1;
    if v_msg.id is null or v_msg.id <= c.no_reply_notice_msg_id then continue; end if;
    -- answered since: a person or the assistant wrote after the visitor
    if exists (select 1 from chat_messages m where m.conversation_id = c.id and m.id > v_msg.id and m.sender in ('staff', 'ai')) then continue; end if;
    insert into chat_messages (conversation_id, sender, body, meta)
    values (c.id, 'system',
      case when app.chat_has_contact(c)
        then 'Nobody has answered yet. We have your contact details, so we will answer you by text or email, even if you close this chat.'
        else 'Nobody has answered yet. Leave your phone number or email below and we will answer you by text or email, even if you close this chat.' end,
      '{"no_reply_notice": true}'::jsonb);
    update chat_conversations set no_reply_notice_msg_id = v_msg.id where id = c.id;
    v_n := v_n + 1;
  end loop;
  return format('notices %s', v_n);
end $$;
revoke all on function app.job_chat_no_reply_notice(timestamptz) from public, anon, authenticated;
grant execute on function app.job_chat_no_reply_notice(timestamptz) to service_role;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-chat-no-reply-notice', '* * * * *', 'select app.job_chat_no_reply_notice()');
  end if;
end $$;
