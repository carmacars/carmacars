-- 7460 REQ-1310: the main driver of a request is never charged again as an additional driver.
--
-- Cause: the check for "the same driver is named twice" wanted the same full name, letter for letter apart from case, and
-- the same date of birth, against the renter as the database holds them. A renter whose name on file has a middle name, or
-- was typed twice ("First Middle Last Middle Last"), could add themselves: an additional driver fee and a second young
-- driver fee for one person. Now the names are compared as signatures are (app.person_names_match, 2910), against the name
-- on file and the name typed, with the date of birth; the same email, mobile or licence number is the same person too.
-- New requests only: no booking is read or changed.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7460: the text to change was not found once in %: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- p_add: one additional driver of a request; p_renter: the request's renter as typed; the rest: the renter as we hold them
create function app.is_main_driver(p_add jsonb, p_renter jsonb, p_name text, p_dob date, p_email text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  with a as (select nullif(btrim(p_add ->> 'date_of_birth'), '')::date as dob, lower(btrim(p_add ->> 'email')) as email,
                    right(regexp_replace(coalesce(p_add ->> 'mobile', ''), '\D', '', 'g'), 10) as mobile,
                    upper(regexp_replace(coalesce(p_add ->> 'licence_number', ''), '[^[:alnum:]]', '', 'g')) as licence)
  select coalesce((a.dob = p_dob and app.person_names_match(p_add ->> 'full_name', p_name)), false)
      or coalesce((a.dob = nullif(btrim(p_renter ->> 'date_of_birth'), '')::date and app.person_names_match(p_add ->> 'full_name', p_renter ->> 'full_name')), false)
      or coalesce(a.email <> '' and a.email in (lower(btrim(p_renter ->> 'email')), lower(p_email)), false)
      or (length(a.mobile) = 10 and a.mobile = right(regexp_replace(coalesce(p_renter ->> 'mobile', ''), '\D', '', 'g'), 10))
      or (a.licence <> '' and a.licence = upper(regexp_replace(coalesce(p_renter ->> 'licence_number', ''), '[^[:alnum:]]', '', 'g')))
    from a
$$;
revoke all on function app.is_main_driver(jsonb, jsonb, text, date, text) from public, anon, authenticated;
grant execute on function app.is_main_driver(jsonb, jsonb, text, date, text) to service_role;

select pg_temp.patch_fn('app.submit_booking_request_pre0066(jsonb, inet, text, uuid)'::regprocedure,
$o$    if (lower(regexp_replace(v_a_name, '\s+', ' ', 'g')) || '|' || v_a_dob) = any (v_names) then$o$,
$n$    if app.is_main_driver(a, p_request -> 'renter', v_name, v_dob, coalesce(u.email, v_email)) then
      raise exception 'The main driver is also named as an additional driver' using errcode = '22023';
    end if;
    if (lower(regexp_replace(v_a_name, '\s+', ' ', 'g')) || '|' || v_a_dob) = any (v_names) then$n$);

select pg_temp.patch_fn('app.request_refusal(text, text, jsonb)'::regprocedure,
$o$  elsif m ~* 'same driver is named twice' then$o$,
$n$  elsif m ~* 'main driver is also named' then
    v_code := 'driver_is_renter'; v_field := 'drivers';
    v_msg := 'One of the additional drivers is the main driver, who is already included, or has the main driver''s email. Remove them, or enter that driver''s own details.';
  elsif m ~* 'same driver is named twice' then$n$);
