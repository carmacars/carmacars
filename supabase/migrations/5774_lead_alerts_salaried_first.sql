-- Dec 5 (Abbas): "customer service, as well as all VA staff that are on salary and not commission-based, should get alerted
-- instantly. Sales get alerted after." A new lead alerts at once: the Admins, customer service, Fleet and Finance (everyone
-- fully onboarded who has a function besides Sales: paid a salary), and whoever holds the lead. Sales (paid commission) follow
-- in the 5770 waves: managers at 10 minutes, the rest at 15. Owner leads now reach customer service, Fleet and Finance too.
-- No applied migration is edited: both lead_alert_users functions are patched in place.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5774: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- who can be told when nobody holds the lead: every function, not only Sales (and customer service for a renter lead)
select pg_temp.patch_fn('app.lead_alert_users_pre5770(text, jsonb)'::regprocedure,
  'when p_code = ''staff_owner_lead_new'' then array[''sales'']',
  'when p_code = ''staff_owner_lead_new'' then array[''cs'', ''fleet'', ''finance'', ''sales'']');
select pg_temp.patch_fn('app.lead_alert_users_pre5770(text, jsonb)'::regprocedure,
  'when p_code in (''staff_lead_new'', ''staff_request_unfinished'') then array[''cs'', ''sales'']',
  'when p_code in (''staff_lead_new'', ''staff_request_unfinished'') then array[''cs'', ''fleet'', ''finance'', ''sales'']');

-- the waves: salaried staff at once, Sales (commission only) in the waves
select pg_temp.patch_fn('app.lead_alert_users(text, jsonb)'::regprocedure,
  'app.user_va_has(x.user_id, ''sales'') and not app.user_va_has(x.user_id, ''cs'')',
  'app.user_va_has(x.user_id, ''sales'') and not app.user_va_has(x.user_id, ''cs'', ''fleet'', ''finance'')');
select pg_temp.patch_fn('app.lead_alert_users(text, jsonb)'::regprocedure,
  'or app.user_va_has(x.user_id, ''cs'') or not app.user_va_has(x.user_id, ''sales'')',
  'or app.user_va_has(x.user_id, ''cs'', ''fleet'', ''finance'') or not app.user_va_has(x.user_id, ''sales'')');
