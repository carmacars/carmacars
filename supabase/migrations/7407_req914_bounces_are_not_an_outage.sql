-- 7407 (REQ-914 "It's a pretty frightening email to get."): on Dec 7 2026 six marketing emails went out and bounced, their addresses being on
-- Amazon's list of dead addresses, and the site check mailed "Site alert: Emails, 6 emails failed in the last hour". The sender was working.
-- A bounce or a complaint is about one address (app.outbox_record_bounce stops writing to it): the site check no longer counts it. An email our
-- sender could not send still counts, as does one that waits more than 15 minutes.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7407: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.uptime_internal_pre3410(timestamptz)',
  $o$from notification_outbox where status = 'failed' and updated_at > p_now - interval '1 hour';$o$,
  $o$from notification_outbox where status = 'failed' and updated_at > p_now - interval '1 hour'
     and coalesce(last_error, '') !~ '^(bounce|complaint)(:|$)';$o$);
