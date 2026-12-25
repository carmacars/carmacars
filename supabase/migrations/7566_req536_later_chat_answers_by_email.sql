-- 7566 (REQ-536): a visitor who left the site and gave an email address gets each real answer by email, not only the first one.
-- app.api_msg_reply_pre7333 (7293, 7423) sent the chat by email only for the first staff message after the visitor's last one. A holding
-- line ("a team member will follow up") used that one email, so the answer itself stood only in a chat they had closed (Dec 24: LC-1850).
-- Now a later answer goes by email too: at most three staff messages after the visitor's last one, and ten minutes apart.
-- No applied migration is edited: the function is patched from its live definition.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7566: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.api_msg_reply_pre7333(uuid, jsonb)'::regprocedure,
  $o$      if v_also is null and c.email is not null and (select count(*) from chat_messages m$o$,
  $n$      -- 7566: c is the row read before this answer, so transcript_sent_at is the email before it
      if v_also is null and c.email is not null and coalesce(c.transcript_sent_at < now() - interval '10 minutes', true) and (select count(*) from chat_messages m$n$);
select pg_temp.patch_fn('app.api_msg_reply_pre7333(uuid, jsonb)'::regprocedure, $o$'-infinity')) <= 1 then$o$, $n$'-infinity')) <= 3 then$n$);
