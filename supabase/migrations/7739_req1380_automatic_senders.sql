-- 7739 (REQ-1380): the mailbox script now sends every label, not only the inbox (Dec 25). Two gaps showed at once: a no-reply
-- address with something before it or an underscore (testflight_no_reply@) was read as a person and became a lead, and the
-- companies whose accounts we use were not on the services list. SCHEMA_MARKER 7739.
do $$
declare
  d text := pg_get_functiondef('app.sender_is_automated(text, text)'::regprocedure);
  v_old text := '(no-?reply|do-?not-?reply|mailer-daemon';
  v_new text := '(([a-z0-9._+-]*[._+-])?(no[-_.]?reply|do[-_.]?not[-_.]?reply)([._-][a-z0-9._-]*)?|mailer-daemon';
begin
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception '7739: app.sender_is_automated is not the version this patch was written for'; end if;
  execute replace(d, v_old, v_new);
end $$;

insert into email_senders (pattern, name, kind) values
  ('google.com', 'Google', 'service'), ('apple.com', 'Apple', 'service'), ('cloudflare.com', 'Cloudflare', 'service'),
  ('github.com', 'GitHub', 'service'), ('amazonaws.com', 'AWS', 'service'), ('twilio.com', 'Twilio', 'service'),
  ('quo.com', 'Quo', 'service'), ('openphone.com', 'Quo', 'service'), ('ovhcloud.com', 'OVH', 'service'), ('ovh.com', 'OVH', 'service')
on conflict (pattern) do nothing;
