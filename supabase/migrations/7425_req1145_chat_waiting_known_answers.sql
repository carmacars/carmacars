-- 7425 (REQ-1145): a website chat that waits for a person still answers what the site already knows.
-- Live, Dec 23 (LC-1841): a visitor asked for a person, then asked if a debit card works for the deposit. The assistant stays out of a
-- chat somebody was asked for, the office agent that held it did not come back, and the visitor left after 13 minutes with no answer.
--   1. app.server_chat_visitor_message also says facts_only: the chat waits for a person nobody has been yet, or an office agent holds it.
--      A chat a member of staff took stays theirs alone, as before (REQ-668).
--   2. app.server_chat_ai_reply keeps a reply sent with facts_only in such a chat. The chat keeps its status, so the person's To do stays.
-- The words come from the site's policies only (web/src/features/chat/agent.ts knownAnswer): no model, no price.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7425: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.chat_facts_only(c chat_conversations) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select c.status = 'waiting' or (c.status = 'human' and exists (select 1 from agent_roles r where r.user_id = c.assigned_to))
$$;
revoke all on function app.chat_facts_only(chat_conversations) from public, anon, authenticated;
grant execute on function app.chat_facts_only(chat_conversations) to service_role;

select pg_temp.patch_fn('app.server_chat_visitor_message(text, text)'::regprocedure,
  $o$'staff_replied', false,$o$, $n$'staff_replied', false, 'facts_only', v_on and app.chat_facts_only(c),$n$);
-- the automatic words answer nobody's To do: the chat still needs the person's reply, and stays on the list of leads with no answer
select pg_temp.patch_fn('app.chat_needs_reply(chat_conversations)'::regprocedure,
  $o$and m.sender in ('visitor', 'staff', 'ai')$o$, $n$and m.sender in ('visitor', 'staff', 'ai') and not coalesce((m.meta ->> 'waiting')::boolean, false)$n$);
select pg_temp.patch_fn('app.server_chat_ai_reply(text, jsonb)'::regprocedure,
  $o$if c.status <> 'ai' or$o$, $n$if (c.status <> 'ai' and not (coalesce((p ->> 'facts_only')::boolean, false) and app.chat_facts_only(c))) or$n$);

-- The list of leads with no answer (app.lead_unanswered, the urgent alert and the live check) also named people who only wrote "ok" or
-- "okay thanks", and a chat that closed itself with no phone or email to answer to. Neither is a lead waiting.
create function app.message_is_closing(p_body text) returns boolean
language sql immutable set search_path = pg_catalog as $$
  select lower(regexp_replace(coalesce(p_body, ''), '[^[:alnum:]]+', ' ', 'g')) ~
    '^ *((ok|okay|k|kk|alright|all right|great|perfect|cool|awesome|got it|sounds good|no problem|thanks|thank you|thank u|thx|ty|so much|a lot|very much|will do|bye|have a good (day|night|one)) *)+$'
$$;
revoke all on function app.message_is_closing(text) from public, anon, authenticated;
grant execute on function app.message_is_closing(text) to service_role;
select pg_temp.patch_fn('app.lead_unanswered(timestamptz, integer)'::regprocedure,
  $o$and not app.sender_is_automated(t.number, a.body)$o$, $n$and not app.sender_is_automated(t.number, a.body) and not app.message_is_closing(a.body)$n$);
select pg_temp.patch_fn('app.lead_unanswered(timestamptz, integer)'::regprocedure,
  $o$and not exists (select 1 from chat_messages r where r.conversation_id = c.id and r.sender in ('ai', 'staff') and r.at > m.at)$o$,
  $n$and not exists (select 1 from chat_messages r where r.conversation_id = c.id and r.sender in ('ai', 'staff') and r.at > m.at and not coalesce((r.meta ->> 'waiting')::boolean, false))
     and (c.status <> 'closed' or app.chat_has_contact(c))$n$);

-- the newest message that asks something: "ok thanks" after an unanswered question does not hide the question
select pg_temp.patch_fn('app.lead_unanswered(timestamptz, integer)'::regprocedure,
  $o$mm.sender = 'visitor' order by mm.id desc$o$, $n$mm.sender = 'visitor' and not app.message_is_closing(mm.body) order by mm.id desc$n$);
