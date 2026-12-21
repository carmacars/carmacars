-- 6010 (REQ-142: the site never names a WhatsApp group by its old name; tests: supabase/tests/99_whatsapp_group_names.sql).
-- The Team chat follow-up (5673, 5676) said "the CarmaCars Team WhatsApp group" in its alert title and rule hint. Both now say
-- "the Team group". No applied migration is edited: the function is replaced with its own definition, the hint updated.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6010: the text to change was not found in %', p_sig; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.job_team_chat_followups(timestamptz)'::regprocedure,
  $o$'Join the CarmaCars Team WhatsApp group'$o$, $n$'Join the Team group on WhatsApp'$n$);

update staff_alert_rules set hint = 'You are not in the Team group on WhatsApp. Join it before the deadline or your staff access ends.'
 where rule = 'team_chat_followup' and hint like '%CarmaCars Team%';
