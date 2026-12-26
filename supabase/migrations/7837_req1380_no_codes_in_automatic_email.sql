-- REQ-1380: 7834 lets an Admin read an automatic email. Emails kept before 7678, and ones that name the link far down, can
-- still hold a sign-in code or a reset link: their text is held back, whoever asks (the role agents are Admin logins too).
create function app.email_has_secret_words(p_subject text, p_body text) returns boolean
    language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select app.sender_is_automated(null, left(x.t, 500))
      or x.t ~* '\m(reset (your |the )?password|password reset|magic link|(sign|log)[- ]?in link|(verify|confirm) your (email|account|identity)|(recovery|verification|authentication|sign-?in|log-?in|one-?time|access) (codes?|pass(word|code)s?))\M'
    from (select concat_ws(' ', p_subject, p_body) as t) x
$$;
revoke all on function app.email_has_secret_words(text, text) from public;
grant execute on function app.email_has_secret_words(text, text) to service_role;
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7837: not exactly once in %: %', p_sig, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.api_msg_thread(uuid, jsonb)'::regprocedure, $o$'body', left(e.body, 8000)$o$,
  $n$'body', case when app.email_has_secret_words(e.subject, e.body) then 'Held back: this email has a sign-in code or link. Open it in the mailbox.' else left(e.body, 8000) end$n$);
