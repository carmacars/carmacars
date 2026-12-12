-- REQ-1074 (Dec 12): the Admin's "Preview as" demo accounts (REQ-1003, web/src/features/view-as/demo.ts: the live checks'
-- verify-*@carmacars.ca staff and the sample owner) are never suspended for inactivity or missed townhalls. Nobody signs in
-- to them, so every lock job (5102 inactivity, 2863 and 6401 townhall) suspended them and every staff preview showed
-- "Access suspended" on the sign-in page. One guard on staff_profiles covers every lock path, today's and later ones:
-- a test account's lock is dropped before it is written (so no suspension email or alert either). Then the test
-- accounts locked today are reactivated.
create or replace function app.staff_test_never_locked() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.inactive_locked_at is not null and app.staff_is_test(new.user_id) then
    new.inactive_locked_at := null;
    new.lock_reason := null;
  end if;
  return new;
end $$;
revoke all on function app.staff_test_never_locked() from public;
grant execute on function app.staff_test_never_locked() to service_role;

drop trigger if exists staff_profiles_test_never_locked on staff_profiles;
create trigger staff_profiles_test_never_locked before insert or update of inactive_locked_at on staff_profiles
  for each row execute function app.staff_test_never_locked();

-- reactivate the demo accounts locked before this guard (the trigger clears the lock; last_seen_at so the next run
-- starts from today)
update staff_profiles sp set inactive_locked_at = null, lock_reason = null, last_seen_at = now()
 where sp.inactive_locked_at is not null and app.staff_is_test(sp.user_id);
