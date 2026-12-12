-- 6721 (REQ-1109, Abbas Dec 12): "Remove 6474471474 from Ariyan Davani and make that my phone number". And the cause of the
-- Sales call failures: a phone stored as "+(647) 555-1234" masks to a text the buttons cannot match.
--   1. Every phone is stored as E.164 on save (renters.mobile, drivers.mobile, leads.phone, owners.phone): the number is
--      normalised when it can be read as one (app.phone_e164), and left as typed when it cannot. Existing ones are backfilled.
--   2. A phone a person typed at sign-up but never verified (users.phone with no phone_verified_at) no longer makes comms
--      match that renter (6595 found a renter by it): only a verified sign-in phone does. Owner and staff numbers already win,
--      because the match tries them first and the account phone only helps an unknown or lead number.
--   3. update_renter (app.renter_contact_update) clearing a renter's phone also clears the account's unverified contact phone,
--      whatever number it holds, so a number moved to another person stops naming the old renter.
--   4. 647-447-1474 is removed from Ariyan Davani's account (renter c7642d83, user 980a8ddb): the unverified contact phone is
--      cleared (the users audit trigger keeps the old value).
-- No applied migration is edited: live definitions are patched in place.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6721: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. E.164 on save, and the backfill
create function app.phone_to_e164_trg() returns trigger
language plpgsql set search_path = public, app, pg_temp as $$
declare
  v_col text := tg_argv[0];
  v_old text := to_jsonb(new) ->> v_col;
  v_new text := app.phone_e164(v_old);
begin
  if v_old is not null and v_new is not null and v_new <> v_old then
    new := jsonb_populate_record(new, jsonb_build_object(v_col, v_new));
  end if;
  return new;
end $$;

create trigger a_renters_phone_e164 before insert or update of mobile on renters for each row execute function app.phone_to_e164_trg('mobile');
create trigger a_drivers_phone_e164 before insert or update of mobile on drivers for each row execute function app.phone_to_e164_trg('mobile');
create trigger a_leads_phone_e164 before insert or update of phone on leads for each row execute function app.phone_to_e164_trg('phone');
create trigger a_owners_phone_e164 before insert or update of phone on owners for each row execute function app.phone_to_e164_trg('phone');

update renters set mobile = app.phone_e164(mobile) where mobile is not null and app.phone_e164(mobile) is not null and mobile <> app.phone_e164(mobile);
update drivers set mobile = app.phone_e164(mobile) where mobile is not null and app.phone_e164(mobile) is not null and mobile <> app.phone_e164(mobile);
update leads set phone = app.phone_e164(phone) where phone is not null and app.phone_e164(phone) is not null and phone <> app.phone_e164(phone);
update owners set phone = app.phone_e164(phone) where phone is not null and app.phone_e164(phone) is not null and phone <> app.phone_e164(phone);

-- ================================================================ 2. an unverified account phone matches nobody
select pg_temp.patch_fn('app.phone_match(text)'::regprocedure,
  $o$where app.phone_e164(u.phone) = n and r.merged_into is null$o$,
  $n$where app.phone_e164(u.phone) = n and u.phone_verified_at is not null and r.merged_into is null$n$);

-- ================================================================ 3. clearing the phone clears the account's contact phone
select pg_temp.patch_fn('app.renter_contact_update(uuid,jsonb)'::regprocedure,
  $o$if v_old is not null and r.user_id is not null and not app.user_is_staff(r.user_id) then
      update users set phone = v_new where id = r.user_id and phone_verified_at is null and app.phone_e164(phone) = v_old and v_old is distinct from v_new;$o$,
  $n$if (v_old is not null or v_new is null) and r.user_id is not null and not app.user_is_staff(r.user_id) then
      update users set phone = v_new where id = r.user_id and phone_verified_at is null
         and (v_new is null or (app.phone_e164(phone) = v_old and v_old is distinct from v_new));$n$);

-- ================================================================ 4. Ariyan Davani's account no longer holds the number
update users u set phone = null
 where u.id::text like '980a8ddb%' and u.phone_verified_at is null and app.phone_e164(u.phone) = '+16474471474';
