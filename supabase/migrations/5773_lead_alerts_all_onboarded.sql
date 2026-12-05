-- Dec 4 (Abbas): "Leads should alert anybody that's finished onboarding, not just the ones that are on duty."
-- When nobody holds a lead, the alert goes to every Admin and to everyone fully onboarded in the function (own or covered):
-- app.lead_on_duty is no longer asked. The 5770 waves (Sales after 10 or 15 minutes) still apply on top, as before.
-- No applied migration is edited: the 1153 function (renamed lead_alert_users_pre5770 by 5770) is patched in place.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5773: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.lead_alert_users_pre5770(text, jsonb)'::regprocedure,
  'and app.staff_fully_onboarded(u.id) and app.lead_on_duty(u.id)',
  'and app.staff_fully_onboarded(u.id)');
