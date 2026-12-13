-- 7030 (REQ-556): a suspended or ended staff member sees why, as the Admin does.
-- The owner, Dec 2: "when staff accounts get suspended, it should say why". 5670 gave the Admin the reason (Settings > Staff);
-- the person themselves still read only "Your staff access is suspended" (the restore page said every suspension was for
-- inactivity, also a townhall one) or "No access" (an account an Admin ended).
--   1. app.staff_access_reason_words: the reason in plain words: no use of the portal for N days, the weekly townhalls missed
--      in a row, or the Admin's reason for ending the access (5670 end_reason; "No reason was recorded" when none).
--   2. public.server_staff_access_reason(user, token): for the website only (service role). By the person's own id (the No
--      access and My pay pages) or by the restore link's token (the restore page): {state locked or ended, reason, since}, or
--      null when the account is neither.
--   3. The suspension email carries the reason (merge value reason).
-- No applied migration is edited: the email trigger is patched in place (the patch refuses when the text is not found).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7030: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.staff_access_reason_words(p staff_profiles) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when not p.is_active then coalesce(nullif(btrim(p.end_reason), ''), 'No reason was recorded')
    when p.inactive_locked_at is null then null
    when p.lock_reason = 'townhall' then 'Weekly townhalls were missed in a row'
    else format('The staff portal was not used for %s days in a row', (app.settings()).staff_inactive_lock_days)
  end
$$;
revoke all on function app.staff_access_reason_words(staff_profiles) from public, anon, authenticated;
grant execute on function app.staff_access_reason_words(staff_profiles) to service_role;

create function public.server_staff_access_reason(p_user uuid default null, p_token uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare sp staff_profiles;
begin
  if p_user is not null then select * into sp from staff_profiles where user_id = p_user;
  elsif p_token is not null then select * into sp from staff_profiles where restore_token = p_token and inactive_locked_at is not null;
  end if;
  if sp.user_id is null or (sp.is_active and sp.inactive_locked_at is null) then return null; end if;
  return jsonb_build_object('state', case when sp.is_active then 'locked' else 'ended' end,
    'reason', app.staff_access_reason_words(sp),
    'since', case when sp.is_active then sp.inactive_locked_at::date else sp.ended_on end);
end $$;
revoke all on function public.server_staff_access_reason(uuid, uuid) from public, anon, authenticated;
grant execute on function public.server_staff_access_reason(uuid, uuid) to service_role;

select pg_temp.patch_fn('app.staff_suspension_mail()'::regprocedure,
  $o$'restore_url', rtrim(s.notify_base_url, '/') || '/staff-restore?t='$o$,
  $n$'reason', app.staff_access_reason_words(new), 'restore_url', rtrim(s.notify_base_url, '/') || '/staff-restore?t='$n$);
